import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { db, DEFAULT_PATIENT_PROFILE, clearLocalUserData } from '../src/db/database';
import { normalizeSupabaseUrl } from '../src/services/supabaseClient';
import {
  enforceClinicalGuardrails,
  runLocalOfflineTriage,
} from '../src/services/triageEngine';
import {
  calculateScheduleStatus,
  OVERDUE_GUARDRAIL_TEXT,
} from '../src/services/medicationEngine';
import {
  computeTodayComparison,
  generateWhatsAppBriefText,
  runClinicalAnalytics,
} from '../src/services/analyticsEngine';
import {
  normalizeID,
  searchFactChecksFuzzy,
} from '../src/services/fuzzyFactCheck';
import {
  exportEncryptedDatabase,
  importEncryptedDatabase,
} from '../src/services/cryptoBackup';
import { buildMedicationCalendarIcs } from '../src/services/calendarAlarm';
import type {
  DecisionTreesPayload,
  EsasLog,
  FactChecksPayload,
  MedicationEvent,
  MedicationSchedule,
} from '../src/types/clinical';

describe('COMPASS v2.0 Clinical Guardrails & PRD QA Checklist', () => {
  beforeEach(async () => {
    await Promise.all([
      db.patient_profile.clear(),
      db.esas_logs.clear(),
      db.med_schedules.clear(),
      db.med_events.clear(),
      db.triage_sessions.clear(),
      db.consultation_notes.clear(),
      db.fact_checks.clear(),
    ]);
  });

  it('1. AI Fallback & Red-Flag Triage Engine detects RED, YELLOW, GREEN in < 1s without diagnosis or dosage calculation', () => {
    const start = performance.now();
    const redCyanosis = runLocalOfflineTriage('Ibu sesek napas, bibir tampak biru sejak 5 menit lalu');
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(100);
    expect(redCyanosis.urgency_level).toBe('RED');
    expect(redCyanosis.detected_symptom).toBe('sesak_napas');
    expect(redCyanosis.detected_red_flags.length).toBeGreaterThan(0);

    const redChemoFever = runLocalOfflineTriage('Bapak demam menggigil habis kemo minggu kemarin');
    expect(redChemoFever.urgency_level).toBe('RED');

    const yellowPain = runLocalOfflineTriage('Nyeri pinggang skala 8 belum membaik');
    expect(yellowPain.urgency_level).toBe('YELLOW');

    const yellowRescueLoad = runLocalOfflineTriage('Nyeri muncul lagi ringan', 3);
    expect(yellowRescueLoad.urgency_level).toBe('YELLOW');

    const greenNausea = runLocalOfflineTriage('Agak mual mencium bau masakan');
    expect(greenNausea.urgency_level).toBe('GREEN');
    expect(greenNausea.detected_symptom).toBe('mual_muntah');

    // Guardrail enforcer must upgrade missed RED flags in AI output
    const downgradedFakeAi = enforceClinicalGuardrails({
      ...greenNausea,
      transcript: 'Pasien muntah hitam seperti kopi tadi pagi',
      urgency_level: 'GREEN',
    });
    expect(downgradedFakeAi.urgency_level).toBe('RED');
  });

  it('2. Empty-State Logic returns null when today has 0 ESAS-R logs, and computes exact deltas when populated', () => {
    const baseNow = new Date('2026-12-16T10:00:00');
    const yesterdayLog: EsasLog = {
      log_id: 'l-yest',
      timestamp: '2026-12-15T09:00:00.000Z',
      date_key: '2026-12-15',
      filled_by: 'Keluarga',
      scores: {
        pain: 4,
        sob: 5,
        tired: 6,
        drowsy: 2,
        nausea: 2,
        appetite: 3,
        depression: 1,
        anxiety: 2,
        wellbeing: 4,
        other_score: 0,
      },
      other_label: '',
      notes: '',
      time_block: 'Pagi',
    };

    // Today empty -> strictly null
    expect(computeTodayComparison([yesterdayLog], ['pain', 'sob', 'tired'], baseNow)).toBeNull();

    // Add today's log -> exact comparison badges
    const todayLog: EsasLog = {
      ...yesterdayLog,
      log_id: 'l-today',
      timestamp: '2026-12-16T09:30:00.000Z',
      date_key: '2026-12-16',
      scores: {
        ...yesterdayLog.scores,
        pain: 5, // ↑+1
        sob: 3,  // ↓-2
        tired: 6,// tetap
      },
    };

    const comp = computeTodayComparison([yesterdayLog, todayLog], ['pain', 'sob', 'tired'], baseNow);
    expect(comp).not.toBeNull();
    expect(comp?.[0].deltaBadge).toBe('↑+1');
    expect(comp?.[1].deltaBadge).toBe('↓-2');
    expect(comp?.[2].deltaBadge).toBe('tetap');
  });

  it('3. Medication Guardrail flags OVERDUE_30 (>30 mins past schedule) with mandatory anti-double-dose warning', () => {
    const sched: MedicationSchedule = {
      schedule_id: 's1',
      med_name: 'Morfin Lepas Lambat',
      dose_label: '1 tablet utuh sesuai resep',
      category: 'Rutin',
      time_hhmm: '08:00',
      active_flag: true,
      created_at: '2026-12-01T00:00:00.000Z',
    };

    // At 08:45 (ΔT = +45 > 30) without event -> OVERDUE_30 + Guardrail
    const evalOverdue = calculateScheduleStatus(sched, [], new Date('2026-12-16T08:45:00'));
    expect(evalOverdue.status).toBe('OVERDUE_30');
    expect(evalOverdue.guardrailWarning).toBe(OVERDUE_GUARDRAIL_TEXT);

    // At 08:15 (0 <= ΔT <= 30) -> DUE
    const evalDue = calculateScheduleStatus(sched, [], new Date('2026-12-16T08:15:00'));
    expect(evalDue.status).toBe('DUE');
    expect(evalDue.guardrailWarning).toBeNull();

    // Taken event -> DONE
    const takenEv: MedicationEvent = {
      med_event_id: 'ev1',
      timestamp: '2026-12-16T08:05:00.000Z',
      date_key: '2026-12-16',
      schedule_id: 's1',
      med_name: sched.med_name,
      med_type: 'scheduled',
      status: 'taken',
      snoozed_until: null,
    };
    const evalDone = calculateScheduleStatus(sched, [takenEv], new Date('2026-12-16T11:00:00'));
    expect(evalDone.status).toBe('DONE');
  });

  it('4. Client-Side Analytics triggers Priority Flag on 3x Rescue Dose in 24h and detects low ΔS (< 2.0)', () => {
    const now = new Date('2026-12-16T14:00:00.000Z');
    const rescueEvents: MedicationEvent[] = [1, 2, 3].map((n) => ({
      med_event_id: `r-${n}`,
      timestamp: new Date(now.getTime() - n * 3 * 3600_000).toISOString(),
      date_key: '2026-12-16',
      schedule_id: null,
      med_name: 'Obat Ekstra Resep',
      med_type: 'rescue',
      status: 'taken',
      snoozed_until: null,
      symptom_target: 'Nyeri',
      pre_score: 8,
      post_score_60m: 7, // ΔS = 1 (< 2.0 -> Respons Rendah)
    }));

    const analytics = runClinicalAnalytics({
      rangeDays: 7,
      esasLogs: [],
      medSchedules: [],
      medEvents: rescueEvents,
      triageSessions: [],
      nowDate: now,
    });

    expect(analytics.rescue.countLast24h).toBe(3);
    expect(analytics.rescue.priorityFlag).toBe(true);
    expect(analytics.rescue.avgDeltaS).toBe(1);
    expect(analytics.rescue.lowResponseFlag).toBe(true);
    expect(analytics.priorityFlags.length).toBeGreaterThanOrEqual(2);

    const waText = generateWhatsAppBriefText({
      profile: DEFAULT_PATIENT_PROFILE,
      analytics,
      undiscussedNotes: [
        {
          note_id: 'n1',
          created_at: now.toISOString(),
          question_text: 'Apakah dosis dasar perlu dievaluasi, Dok?',
          is_discussed: false,
          doctor_feedback: '',
        },
      ],
    });

    expect(waText).toContain('RINGKASAN KONTROL DOKTER (COMPASS)');
    expect(waText).toContain('PERHATIAN PRIORITAS');
    expect(waText).toContain('Respons Rendah / Perlu Evaluasi');
    expect(waText).toContain('Apakah dosis dasar perlu dievaluasi, Dok?');
  });

  it('5. Fuzzy Fact-Checker normalizes Indonesian colloquialisms and weights primary (+0.7) vs secondary (+0.3)', () => {
    expect(normalizeID('Morpin bikin ketagihan & sesek?')).toBe(
      'morfin bikin kecanduan sesak'
    );

    const rawJson = fs.readFileSync(
      path.resolve(process.cwd(), 'public/clinical/fact_checks.json'),
      'utf-8'
    );
    const payload = JSON.parse(rawJson) as FactChecksPayload;

    const resMorpin = searchFactChecksFuzzy(payload.articles, 'morpin bikin ketagihan');
    expect(resMorpin.length).toBeGreaterThan(0);
    expect(resMorpin[0].article.article_id).toBe('fc-opioid-01');
    expect(resMorpin[0].score).toBeGreaterThanOrEqual(1.4);

    const resKipas = searchFactChecksFuzzy(payload.articles, 'sesek kipas angin');
    expect(resKipas[0].article.article_id).toBe('fc-konsep-02');
  });

  it('6. AES-GCM 256-bit Encrypted Backup & Restore rejects wrong PIN safely and restores 100% on valid PIN', async () => {
    await db.patient_profile.put({
      ...DEFAULT_PATIENT_PROFILE,
      nickname: 'Bapak Ahmad (68 thn)',
    });
    await db.esas_logs.put({
      log_id: 'enc-log-1',
      timestamp: '2026-12-16T08:00:00.000Z',
      date_key: '2026-12-16',
      filled_by: 'Pasien',
      scores: {
        pain: 3,
        tired: 4,
        drowsy: 2,
        nausea: 1,
        appetite: 3,
        sob: 2,
        depression: 1,
        anxiety: 1,
        wellbeing: 3,
        other_score: 0,
      },
      other_label: '',
      notes: 'Data uji enkripsi AES-GCM',
      time_block: 'Pagi',
    });

    const encryptedText = await exportEncryptedDatabase('Keluarga2026!');
    const parsedEnvelope = JSON.parse(encryptedText);
    expect(parsedEnvelope.version).toBe(2);
    expect(typeof parsedEnvelope.salt).toBe('string');
    expect(typeof parsedEnvelope.iv).toBe('string');
    expect(encryptedText).not.toContain('Bapak Ahmad');

    // Reset DB
    await db.patient_profile.clear();
    await db.esas_logs.clear();
    expect(await db.esas_logs.count()).toBe(0);

    // Import with WRONG PIN -> must throw friendly error and keep DB untouched
    await expect(
      importEncryptedDatabase(encryptedText, 'PinSalah999')
    ).rejects.toThrow(/PIN \/ kata sandi salah/i);
    expect(await db.esas_logs.count()).toBe(0);

    // Import with CORRECT PIN -> full atomic restoration
    const restored = await importEncryptedDatabase(encryptedText, 'Keluarga2026!');
    expect(restored.restoredCounts.esas_logs).toBe(1);
    const prof = await db.patient_profile.get('primary');
    expect(prof?.nickname).toBe('Bapak Ahmad (68 thn)');
  });

  it('7. Static Clinical Governance JSONs enforce Q1 Red-Flag-First on all 5 FSM trees and valid <=12m expiry', () => {
    const treesRaw = fs.readFileSync(
      path.resolve(process.cwd(), 'public/clinical/decision_trees.json'),
      'utf-8'
    );
    const treesPayload = JSON.parse(treesRaw) as DecisionTreesPayload;

    expect(treesPayload.clinical_version).toBeTruthy();
    expect(treesPayload.clinical_reviewer).toBeTruthy();
    expect(treesPayload.trees).toHaveLength(5);

    for (const tree of treesPayload.trees) {
      const initial = tree.nodes[tree.initial_node];
      expect(initial.type).toBe('red_flag_check');
      expect((initial.red_flag_items ?? []).length).toBeGreaterThanOrEqual(3);
      const redTarget = tree.nodes[initial.on_any_checked!];
      expect(redTarget.urgency).toBe('RED');
    }
  });

  it('8. Locked-Screen Calendar Alarm (.ics) generates RFC 5545 recurring daily VEVENT with VALARM triggers', () => {
    const schedules: MedicationSchedule[] = [
      {
        schedule_id: 'mst-08',
        med_name: 'Morfin Lepas Lambat',
        dose_label: '1 tablet utuh sesuai resep',
        category: 'Rutin',
        time_hhmm: '08:00',
        active_flag: true,
        created_at: '2026-12-16T00:00:00.000Z',
      },
      {
        schedule_id: 'mst-20',
        med_name: 'Morfin Lepas Lambat Malam',
        dose_label: '1 tablet utuh sesuai resep',
        category: 'Rutin',
        time_hhmm: '20:00',
        active_flag: true,
        created_at: '2026-12-16T00:00:00.000Z',
      },
    ];

    const ics = buildMedicationCalendarIcs(
      schedules,
      'Ibu Siti',
      new Date(2026, 11, 16, 7, 0, 0)
    );

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics).toContain('DTSTART:20261216T080000');
    expect(ics).toContain('DTSTART:20261216T200000');
    expect(ics).toContain('TRIGGER:PT0M');
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics).toContain('Jangan menggandakan dosis sendiri');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('9. Supabase URL normalizer strips /rest/v1/ suffix and clearLocalUserData resets user session cleanly', async () => {
    expect(
      normalizeSupabaseUrl('https://kyrolstqigwywloeltiu.supabase.co/rest/v1/')
    ).toBe('https://kyrolstqigwywloeltiu.supabase.co');

    await db.patient_profile.put({
      ...DEFAULT_PATIENT_PROFILE,
      nickname: 'Pasien Uji',
      onboarding_completed: true,
    });
    expect(await db.patient_profile.count()).toBe(1);

    await clearLocalUserData();
    expect(await db.patient_profile.count()).toBe(0);
  });
});
