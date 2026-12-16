import Dexie, { type Table } from 'dexie';
import type {
  ConsultationNote,
  ContentManifest,
  EsasLog,
  FactCheckArticle,
  FactChecksPayload,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
  TriageSession,
} from '../types/clinical';
import { subtractDaysDateKey } from '../utils/dateUtils';

export class TeduhPaliatifDB extends Dexie {
  patient_profile!: Table<PatientProfile, 'primary'>;
  esas_logs!: Table<EsasLog, string>;
  med_schedules!: Table<MedicationSchedule, string>;
  med_events!: Table<MedicationEvent, string>;
  triage_sessions!: Table<TriageSession, string>;
  consultation_notes!: Table<ConsultationNote, string>;
  fact_checks!: Table<FactCheckArticle, string>;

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

const MANIFEST_STORAGE_KEY = 'compass_clinical_manifest_version';

/**
 * Hydrates ONLY static clinical reference articles (`fact_checks.json`) and checks `content_manifest.json`.
 * User medical data is strictly created via Auth + Patient Onboarding or pulled from Supabase Cloud!
 */
export async function initializeCompassDatabase(): Promise<{
  manifest: ContentManifest | null;
}> {
  let manifest: ContentManifest | null = null;
  try {
    const manifestRes = await fetch('/clinical/content_manifest.json');
    if (manifestRes.ok) {
      manifest = (await manifestRes.json()) as ContentManifest;
    }
  } catch {
    // Offline gracefully uses cached IndexedDB fact_checks
  }

  const factCount = await db.fact_checks.count();
  const storedVersion =
    typeof localStorage !== 'undefined' ? localStorage.getItem(MANIFEST_STORAGE_KEY) : null;
  const shouldSyncFacts =
    factCount === 0 || (manifest && storedVersion !== manifest.resources.fact_checks.version);

  if (shouldSyncFacts) {
    try {
      const fcRes = await fetch('/clinical/fact_checks.json');
      if (fcRes.ok) {
        const payload = (await fcRes.json()) as FactChecksPayload;
        if (Array.isArray(payload.articles) && payload.articles.length > 0) {
          await db.fact_checks.bulkPut(payload.articles);
          if (manifest && typeof localStorage !== 'undefined') {
            localStorage.setItem(MANIFEST_STORAGE_KEY, manifest.resources.fact_checks.version);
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
 * Clears all local personal/medical tables on Logout (keeping static fact_checks intact).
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
    ],
    async () => {
      await Promise.all([
        db.patient_profile.clear(),
        db.esas_logs.clear(),
        db.med_schedules.clear(),
        db.med_events.clear(),
        db.triage_sessions.clear(),
        db.consultation_notes.clear(),
      ]);
    }
  );
}

/**
 * Optional helper in Pengaturan to populate 6 previous days of sample ESAS-R history for Doctor Brief chart testing.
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
      log_id: `sample-esas-${dateKey}-${Date.now().toString(36).slice(-4)}`,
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
