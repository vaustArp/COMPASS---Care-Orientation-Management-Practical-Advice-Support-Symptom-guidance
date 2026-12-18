import Dexie, { type Table } from 'dexie';
import type {
  ConsultationNote,
  ContentManifest,
  DecisionTree,
  DecisionTreesPayload,
  EsasLog,
  FactCheckArticle,
  FactChecksPayload,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
  TriageSession,
} from '../types/clinical';
import { subtractDaysDateKey } from '../utils/dateUtils';
import { generateEntityId } from '../utils/idUtils';
import { CAREGIVER_ROSTER_STORAGE_KEY } from '../services/caregiverRoster';
import { GIVER_NAME_STORAGE_KEY } from '../services/handoffLog';

export type SyncDeletableTable =
  | 'compass_esas_logs'
  | 'compass_med_schedules'
  | 'compass_med_events'
  | 'compass_triage_sessions'
  | 'compass_consultation_notes';

export type SyncDeletableIdColumn =
  | 'log_id'
  | 'schedule_id'
  | 'med_event_id'
  | 'session_id'
  | 'note_id';

export interface PendingSyncDeletion {
  key: string; // `${table}:${record_id}`
  table: SyncDeletableTable;
  id_column: SyncDeletableIdColumn;
  record_id: string;
  deleted_at: string;
}

export const EDUCATION_CHECKLIST_STORAGE_KEY = 'compass_microguide_checks_v2';
export const EDUCATION_ZARIT_STORAGE_KEY = 'compass_zarit4_scores_v2';
export const APP_TOUR_STORAGE_KEY = 'compass_guided_tour_v1';

export class TeduhPaliatifDB extends Dexie {
  patient_profile!: Table<PatientProfile, 'primary'>;
  esas_logs!: Table<EsasLog, string>;
  med_schedules!: Table<MedicationSchedule, string>;
  med_events!: Table<MedicationEvent, string>;
  triage_sessions!: Table<TriageSession, string>;
  consultation_notes!: Table<ConsultationNote, string>;
  fact_checks!: Table<FactCheckArticle, string>;
  decision_trees!: Table<DecisionTree, string>;
  sync_deletions!: Table<PendingSyncDeletion, string>;

  constructor() {
    super('TeduhPaliatifDB');
    this.version(1).stores({
      patient_profile: 'id',
      esas_logs: 'log_id, date_key, timestamp, time_block',
      med_schedules: 'schedule_id, time_hhmm, category, active_flag',
      med_events: 'med_event_id, date_key, timestamp, schedule_id, med_type, status',
      triage_sessions: 'session_id, timestamp, urgency_result, time_block',
      consultation_notes: 'note_id, created_at, is_discussed',
      fact_checks: 'article_id, category, status_badge',
    });
    this.version(2).stores({
      decision_trees: 'tree_id',
      sync_deletions: 'key, table, deleted_at',
    });
  }
}

export const db = new TeduhPaliatifDB();

/**
 * Neutral empty profile fallback while waiting for authentication / onboarding.
 * NOTE: Does NOT pre-seed any dummy patient like "Ibu Siti" for new users.
 */
export const DEFAULT_PATIENT_PROFILE: PatientProfile = {
  id: 'primary',
  account_role: 'caregiver',
  nickname: 'Pasien',
  patient_age: '',
  relationship: '',
  caregiver_name: 'Pengguna',
  notif_enabled: true,
  dark_mode_2am: false,
  top_3_symptoms: ['pain', 'sob', 'tired'],
  emergency_contacts: [
    {
      id: 'ec-igd',
      role: 'IGD 119',
      name: 'Ambulans & Gawat Darurat Nasional',
      phone: '119',
    },
  ],
  onboarding_completed: false,
  updated_at: new Date().toISOString(),
};

const FACT_MANIFEST_VERSION_KEY = 'compass_clinical_manifest_version';
const TREE_MANIFEST_VERSION_KEY = 'compass_clinical_trees_version';

/**
 * Hydrates ONLY static clinical reference bundles (`fact_checks.json` and `decision_trees.json`)
 * and checks `content_manifest.json` so both work 100% offline.
 * User medical data is strictly created via Auth + Patient Onboarding or pulled from Supabase Cloud!
 */
export async function initializeCompassDatabase(): Promise<{
  manifest: ContentManifest | null;
}> {
  let manifest: ContentManifest | null = null;
  try {
    const manifestRes = await fetch('/clinical/content_manifest.json', {
      cache: 'no-cache',
    });
    if (manifestRes.ok) {
      manifest = (await manifestRes.json()) as ContentManifest;
    }
  } catch {
    // Offline gracefully uses cached IndexedDB fact_checks & decision_trees
  }

  const [factCount, treeCount] = await Promise.all([
    db.fact_checks.count(),
    db.decision_trees.count(),
  ]);

  const storedFactVersion =
    typeof localStorage !== 'undefined' ? localStorage.getItem(FACT_MANIFEST_VERSION_KEY) : null;
  const shouldSyncFacts =
    factCount === 0 || (manifest && storedFactVersion !== manifest.resources.fact_checks.version);

  if (shouldSyncFacts) {
    try {
      const fcRes = await fetch('/clinical/fact_checks.json');
      if (fcRes.ok) {
        const payload = (await fcRes.json()) as FactChecksPayload;
        if (Array.isArray(payload.articles) && payload.articles.length > 0) {
          await db.fact_checks.bulkPut(payload.articles);
          if (manifest && typeof localStorage !== 'undefined') {
            localStorage.setItem(FACT_MANIFEST_VERSION_KEY, manifest.resources.fact_checks.version);
          }
        }
      }
    } catch {
      // Silent fallback if offline
    }
  }

  const storedTreeVersion =
    typeof localStorage !== 'undefined' ? localStorage.getItem(TREE_MANIFEST_VERSION_KEY) : null;
  const shouldSyncTrees =
    treeCount === 0 || (manifest && storedTreeVersion !== manifest.resources.decision_trees.version);

  if (shouldSyncTrees) {
    try {
      const treeRes = await fetch('/clinical/decision_trees.json');
      if (treeRes.ok) {
        const payload = (await treeRes.json()) as DecisionTreesPayload;
        if (Array.isArray(payload.trees) && payload.trees.length > 0) {
          await db.decision_trees.bulkPut(payload.trees);
          if (manifest && typeof localStorage !== 'undefined') {
            localStorage.setItem(
              TREE_MANIFEST_VERSION_KEY,
              manifest.resources.decision_trees.version
            );
          }
        }
      }
    } catch {
      // Silent fallback if offline
    }
  }

  return { manifest };
}

/**
 * Clears personal localStorage state (caregiver micro-guide checks & Zarit scores)
 * so switching accounts on a shared family device never leaks prior answers.
 */
export function clearEducationLocalStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(EDUCATION_CHECKLIST_STORAGE_KEY);
    localStorage.removeItem(EDUCATION_ZARIT_STORAGE_KEY);
    localStorage.removeItem(CAREGIVER_ROSTER_STORAGE_KEY);
    localStorage.removeItem(GIVER_NAME_STORAGE_KEY);
    localStorage.removeItem(APP_TOUR_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Clears all local personal/medical tables on Logout (keeping static fact_checks & decision_trees intact).
 */
export async function clearLocalUserData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.patient_profile,
      db.esas_logs,
      db.med_schedules,
      db.med_events,
      db.triage_sessions,
      db.consultation_notes,
      db.sync_deletions,
    ],
    async () => {
      await Promise.all([
        db.patient_profile.clear(),
        db.esas_logs.clear(),
        db.med_schedules.clear(),
        db.med_events.clear(),
        db.triage_sessions.clear(),
        db.consultation_notes.clear(),
        db.sync_deletions.clear(),
      ]);
    }
  );
  clearEducationLocalStorage();
}

/**
 * Optional DEV-only helper to populate 6 previous days of sample ESAS-R history for Doctor Brief chart testing.
 */
export async function seedHistoricalSampleData(includeToday = false): Promise<EsasLog[]> {
  const base = new Date();
  const sampleDays = [6, 5, 4, 3, 2, 1, ...(includeToday ? [0] : [])];
  const logs: EsasLog[] = sampleDays.map((daysAgo, idx) => {
    const d = new Date(base);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(idx % 2 === 0 ? 22 : 9, 15, 0, 0);
    const dateKey = subtractDaysDateKey(daysAgo, base);
    const painTrend = Math.min(8, 3 + Math.floor(idx * 0.8));
    const sobTrend = Math.min(7, 2 + Math.floor(idx * 0.6));
    return {
      log_id: generateEntityId(`sample-esas-${dateKey}`),
      timestamp: d.toISOString(),
      date_key: dateKey,
      filled_by: 'Keluarga',
      scores: {
        pain: painTrend,
        tired: 5 + (idx % 2),
        drowsy: 3,
        nausea: 2 + (idx % 3),
        appetite: 5,
        sob: sobTrend,
        depression: 2,
        anxiety: 3 + (idx % 2),
        wellbeing: 4 + Math.floor(idx * 0.4),
        other_score: 2,
      },
      other_label: 'Sembelit ringan',
      notes:
        daysAgo <= 2
          ? 'Nyeri terasa meningkat menjelang malam hari sebelum jadwal obat malam.'
          : 'Kondisi pagi cukup tenang setelah sarapan.',
      time_block: idx % 2 === 0 ? 'Malam' : 'Pagi',
    };
  });

  await db.esas_logs.bulkPut(logs);
  return logs;
}
