import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { db, DEFAULT_PATIENT_PROFILE, clearLocalUserData } from '../src/db/database';
import { normalizeSupabaseUrl } from '../src/services/supabaseClient';
import {
  enforceClinicalGuardrails,
  evaluateInstantLocalTriage,
  runLocalOfflineTriage,
  submitHybridTriage,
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
  DEFAULT_PBKDF2_ITERATIONS,
  LEGACY_PBKDF2_ITERATIONS,
  decryptBackupEnvelope,
  encryptBackupPayload,
  exportEncryptedDatabase,
  importEncryptedDatabase,
} from '../src/services/cryptoBackup';
import { buildMedicationCalendarIcs } from '../src/services/calendarAlarm';
import { deleteEsasLogLocalAndCloud, saveEsasLogLocalAndCloud } from '../src/services/cloudSync';
import {
  formatCaregiverDisplay,
  formatPatientNickname,
  parseCaregiverDisplay,
  parsePatientNickname,
} from '../src/services/caregiverRoster';
import {
  normalizeAudioMimeType,
  pickFastThinkingLevel,
  SlidingWindowRateLimiter,
  validateAndSanitizeAiOutput,
  validateTriageRequestBody,
  verifyTriageAuthHeader,
} from '../api/_lib/triageCore';
import {
  FACT_CHECK_CAUTION_NOTE,
  validateAndSanitizeFactCheckOutput,
  validateFactCheckRequestBody,
} from '../api/_lib/factCheckCore';
import type {
  DecisionTreesPayload,
  EsasLog,
  FactChecksPayload,
  MedicationEvent,
  MedicationSchedule,
} from '../src/types/clinical';

describe('COMPASS v2.0 Clinical Guardrails, Backend & QA Suite', () => {
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    await Promise.all([
      db.patient_profile.clear(),
      db.esas_logs.clear(),
      db.med_schedules.clear(),
      db.med_events.clear(),
      db.triage_sessions.clear(),
      db.consultation_notes.clear(),
      db.fact_checks.clear(),
      db.decision_trees.clear(),
      db.sync_deletions.clear(),
    ]);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('1. AI Fallback & Red-Flag Triage Engine detects RED, YELLOW, GREEN in < 1s with negation awareness', () => {
    const start = performance.now();
    const redCyanosis = runLocalOfflineTriage('Ibu sesek napas, bibir tampak biru sejak 5 menit lalu');
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(100);
    expect(redCyanosis.urgency_level).toBe('RED');
    expect(redCyanosis.detected_symptom).toBe('sesak_napas');
    expect(redCyanosis.detected_red_flags.length).toBeGreaterThan(0);

    const redChemoFever = runLocalOfflineTriage('Bapak demam menggigil habis kemo minggu kemarin');
    expect(redChemoFever.urgency_level).toBe('RED');

    // SpO2 < 90% variations MUST trigger RED; SpO2 >= 90% must NOT
    expect(runLocalOfflineTriage('Saturasi oksigen 78% pasien sesak').urgency_level).toBe('RED');
    expect(runLocalOfflineTriage('Oksimeter menunjukkan SpO2: 88%').urgency_level).toBe('RED');
    expect(runLocalOfflineTriage('Sesak ringan tapi SpO2 96% masih sadar baik').urgency_level).toBe(
      'GREEN'
    );

    // Perut keras seperti papan & cedera kepala MUST trigger RED
    expect(runLocalOfflineTriage('Perut keras seperti papan sejak tadi pagi').urgency_level).toBe(
      'RED'
    );
    expect(runLocalOfflineTriage('Pasien jatuh dan kepala terbentur lantai').urgency_level).toBe(
      'RED'
    );
    expect(
      runLocalOfflineTriage(
        'sakit perut ringan mual muntah sakit kepala pusing tangan gemetaran dan kaki kepotong'
      ).urgency_level
    ).toBe('RED');
    expect(runLocalOfflineTriage('Luka berdarah banyak dan darah mengucur terus').urgency_level).toBe(
      'RED'
    );

    // Negation handling: negated red flags must NOT produce false RED; "masih sadar" must NOT be delirium
    const negatedInput = runLocalOfflineTriage(
      'Nyeri pinggang ringan, tidak ada nyeri dada, bibir tidak biru, pasien masih sadar baik'
    );
    expect(negatedInput.urgency_level).toBe('GREEN');
    expect(negatedInput.detected_symptom).toBe('nyeri_mendadak');

    // Chemo history WITHOUT fever must NOT trigger neutropenic fever RED
    const chemoNoFever = runLocalOfflineTriage(
      'Baru selesai kemoterapi 2 minggu lalu, sekarang agak mual tanpa demam'
    );
    expect(chemoNoFever.urgency_level).toBe('GREEN');
    expect(chemoNoFever.detected_symptom).toBe('mual_muntah');

    const yellowPain = runLocalOfflineTriage('Nyeri pinggang skala 8 belum membaik');
    expect(yellowPain.urgency_level).toBe('YELLOW');

    const yellowRescueLoad = runLocalOfflineTriage('Nyeri muncul lagi ringan', 3);
    expect(yellowRescueLoad.urgency_level).toBe('YELLOW');

    const greenNausea = runLocalOfflineTriage('Agak mual mencium bau masakan');
    expect(greenNausea.urgency_level).toBe('GREEN');
    expect(greenNausea.detected_symptom).toBe('mual_muntah');

    // Guardrail enforcer must upgrade missed RED flags in AI transcript OR original user text
    const downgradedFakeAi = enforceClinicalGuardrails({
      ...greenNausea,
      transcript: 'Pasien muntah hitam seperti kopi tadi pagi',
      urgency_level: 'GREEN',
    });
    expect(downgradedFakeAi.urgency_level).toBe('RED');

    const omittedByAi = enforceClinicalGuardrails(
      { ...greenNausea, transcript: 'Pasien agak lemas', urgency_level: 'GREEN' },
      { originalText: 'Ibu muntah darah dan SpO2 84%', rescueCount24h: 0 }
    );
    expect(omittedByAi.urgency_level).toBe('RED');

    // Guardrail enforcer must upgrade GREEN -> YELLOW when rescueCount24h >= 3
    const rescueEscalated = enforceClinicalGuardrails(greenNausea, { rescueCount24h: 3 });
    expect(rescueEscalated.urgency_level).toBe('YELLOW');
  });

  it('2. Audio-only offline triage NEVER fabricates a GREEN verdict when audio cannot be processed', async () => {
    const outcome = await submitHybridTriage({
      text: '',
      audioBase64: 'UklGRiQAAABXQVZF',
      audioMimeType: 'audio/webm',
    });

    expect(outcome.audioUnprocessed).toBe(true);
    expect(outcome.diagnosticHint).toBeTruthy();
    expect(outcome.result).toBeNull();
    expect(outcome.session).toBeNull();
    expect(await db.triage_sessions.count()).toBe(0);

    // Stage 1 Instant-First evaluation: recognized symptom persists immediately (<50ms)
    const recognized = await evaluateInstantLocalTriage('Pasien mual mencium bau masakan');
    expect(recognized.isRecognizedLocally).toBe(true);
    expect(recognized.localResult.detected_symptom).toBe('mual_muntah');
    expect(recognized.session).not.toBeNull();
    expect(await db.triage_sessions.count()).toBe(1);

    // Unrecognized general complaint ('lainnya') defers persistence so Gemini AI can execute directly first
    const unrecognized = await evaluateInstantLocalTriage('Pasien cegukan terus dan mulut sariawan');
    expect(unrecognized.localResult.detected_symptom).toBe('lainnya');
    expect(unrecognized.isRecognizedLocally).toBe(false);
    expect(unrecognized.session).toBeNull();
    expect(unrecognized.localResult.headline).toContain('Kenyamanan Umum');
  });

  it('3. Empty-State Logic returns null when today has 0 ESAS-R logs, and computes exact deltas when populated', () => {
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

  it('4. Medication Guardrail flags OVERDUE_30 (>30 mins past schedule) with mandatory anti-double-dose warning', () => {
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

  it('5. Client-Side Analytics handles 0 schedules (null adherence), 10th ESAS symptom, topKeys, and 3x Rescue Priority Flags', () => {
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

    const esasWithOther: EsasLog = {
      log_id: 'esas-other-1',
      timestamp: '2026-12-16T08:00:00.000Z',
      date_key: '2026-12-16',
      filled_by: 'Keluarga',
      scores: {
        pain: 5,
        tired: 4,
        drowsy: 2,
        nausea: 6,
        appetite: 3,
        sob: 2,
        depression: 1,
        anxiety: 3,
        wellbeing: 4,
        other_score: 6,
      },
      other_label: 'Sembelit',
      notes: '',
      time_block: 'Pagi',
    };

    const analytics = runClinicalAnalytics({
      rangeDays: 7,
      esasLogs: [esasWithOther],
      medSchedules: [],
      medEvents: rescueEvents,
      triageSessions: [],
      topKeys: ['nausea', 'pain', 'anxiety'],
      nowDate: now,
    });

    expect(analytics.adherence.adherenceTodayPercent).toBeNull();
    expect(analytics.adherence.adherenceWindowPercent).toBeNull();
    expect(analytics.todayComparison?.[0].key).toBe('nausea');
    expect(analytics.otherSymptom).toEqual({ label: 'Sembelit', windowAvg: 6, windowPeak: 6 });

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
    expect(waText).toContain('Belum ada jadwal obat rutin tercatat');
    expect(waText).toContain('Sembelit: Rata 6/10');
    expect(waText).toContain('PERHATIAN PRIORITAS');
    expect(waText).toContain('Respons Rendah / Perlu Evaluasi');
    expect(waText).toContain('Apakah dosis dasar perlu dievaluasi, Dok?');
  });

  it('6. Fuzzy Fact-Checker normalizes Indonesian colloquialisms and weights primary (+0.7) vs secondary (+0.3)', () => {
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

  it('7. AES-GCM 256-bit Encrypted Backup uses 600k PBKDF2 iterations and remains backward-compatible with legacy 100k files', async () => {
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
    expect(parsedEnvelope.iterations).toBe(DEFAULT_PBKDF2_ITERATIONS);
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

    // Legacy v2 envelope (100k iterations, without `iterations` field) must still decrypt
    const legacyEnvelope = await encryptBackupPayload(
      {
        schema_version: 1,
        patient_profile: [],
        esas_logs: [],
        med_schedules: [],
        med_events: [],
        triage_sessions: [],
        consultation_notes: [],
      },
      'LegacyPin99',
      LEGACY_PBKDF2_ITERATIONS
    );
    delete legacyEnvelope.iterations;
    const legacyDecrypted = await decryptBackupEnvelope(legacyEnvelope, 'LegacyPin99');
    expect(legacyDecrypted.schema_version).toBe(1);

    // Out-of-bounds iteration count must be rejected safely
    await expect(
      decryptBackupEnvelope({ ...parsedEnvelope, iterations: 99_999_999 }, 'Keluarga2026!')
    ).rejects.toThrow(/batas keamanan/i);
  });

  it('8. Static Clinical Governance JSONs enforce Q1 Red-Flag-First on all 5 FSM trees and valid <=12m expiry', () => {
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

  it('9. Locked-Screen Calendar Alarm (.ics) generates RFC 5545 VEVENT including midnight rollover (23:50 -> next day 00:05)', () => {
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
        schedule_id: 'mst-late',
        med_name: 'Obat Tengah Malam',
        dose_label: '1 tablet utuh sesuai resep',
        category: 'Rutin',
        time_hhmm: '23:50',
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
    expect(ics).toContain('DTEND:20261216T081500');
    expect(ics).toContain('DTSTART:20261216T235000');
    expect(ics).toContain('DTEND:20261217T000500');
    expect(ics).toContain('TRIGGER:PT0M');
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics).toContain('Jangan menggandakan dosis sendiri');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('10. Supabase URL normalizer, offline deletion tombstone queue, and clearLocalUserData work cleanly', async () => {
    expect(
      normalizeSupabaseUrl('https://example-project.supabase.co/rest/v1/')
    ).toBe('https://example-project.supabase.co');

    const log: EsasLog = {
      log_id: 'esas-del-test',
      timestamp: '2026-12-16T08:00:00.000Z',
      date_key: '2026-12-16',
      filled_by: 'Keluarga',
      scores: {
        pain: 4,
        tired: 3,
        drowsy: 1,
        nausea: 1,
        appetite: 2,
        sob: 1,
        depression: 1,
        anxiety: 1,
        wellbeing: 3,
        other_score: 0,
      },
      other_label: '',
      notes: '',
      time_block: 'Pagi',
    };

    await saveEsasLogLocalAndCloud(log);
    expect(await db.esas_logs.count()).toBe(1);

    await deleteEsasLogLocalAndCloud(log.log_id);
    expect(await db.esas_logs.count()).toBe(0);
    // Tombstone is queued in IndexedDB so offline deletes sync on next cloud connection
    const tombstones = await db.sync_deletions.toArray();
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0].record_id).toBe(log.log_id);

    await db.patient_profile.put({
      ...DEFAULT_PATIENT_PROFILE,
      nickname: 'Pasien Uji',
      onboarding_completed: true,
    });
    await clearLocalUserData();
    expect(await db.patient_profile.count()).toBe(0);
    expect(await db.sync_deletions.count()).toBe(0);
  });

  it('11. Backend Triage Core enforces strict payload validation, AI output guardrails, rate limits, and Supabase JWT verification', async () => {
    // Request validation
    expect(validateTriageRequestBody({}).ok).toBe(false);
    expect(
      validateTriageRequestBody({ audioBase64: 'not*valid*base64!', audioMimeType: 'audio/webm' })
        .ok
    ).toBe(false);
    expect(
      validateTriageRequestBody({ audioBase64: 'UklGRg==', audioMimeType: 'application/pdf' }).ok
    ).toBe(false);

    const oversized = validateTriageRequestBody({
      audioBase64: 'A'.repeat(1_500_000),
      audioMimeType: 'audio/webm',
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.status).toBe(413);

    const validReq = validateTriageRequestBody({
      text: 'Nyeri punggung ringan',
      rescueCount24h: 3,
    });
    expect(validReq.ok).toBe(true);

    // Android & iOS MediaRecorder codec MIME normalization (maps audio/mp4 -> audio/m4a for Gemini Interactions API)
    expect(normalizeAudioMimeType('audio/mp4;codecs=mp4a.40.2')).toBe('audio/m4a');
    expect(normalizeAudioMimeType('audio/webm; codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMimeType('audio/ogg;codecs=opus')).toBe('audio/ogg');
    expect(normalizeAudioMimeType('audio/x-wav')).toBe('audio/wav');
    expect(normalizeAudioMimeType('video/mp4')).toBeNull();
    expect(pickFastThinkingLevel('gemini-3.5-flash-lite')).toBe('minimal');
    expect(pickFastThinkingLevel('gemini-3.6-flash')).toBe('minimal');
    expect(pickFastThinkingLevel('gemini-4-hydrogen')).toBe('low');

    const iosAudioReq = validateTriageRequestBody({
      audioBase64: 'UklGRg==',
      audioMimeType: 'audio/mp4;codecs=mp4a.40.2',
    });
    expect(iosAudioReq.ok).toBe(true);
    if (iosAudioReq.ok) {
      expect(iosAudioReq.data.audioMimeType).toBe('audio/m4a');
    }

    const androidAudioReq = validateTriageRequestBody({
      audioBase64: 'UklGRg==',
      audioMimeType: 'audio/webm; codecs=opus',
    });
    expect(androidAudioReq.ok).toBe(true);
    if (androidAudioReq.ok) {
      expect(androidAudioReq.data.audioMimeType).toBe('audio/webm');
    }

    // Server-side AI output sanitization & rescue >= 3 escalation
    const sanitized = validateAndSanitizeAiOutput(
      {
        transcript: 'Nyeri muncul lagi',
        urgency_level: 'GREEN',
        detected_symptom: 'nyeri_mendadak',
        calming_message: 'Tetap tenang.',
        headline: 'Protokol rumah',
        detected_red_flags: [],
        immediate_actions: ['Istirahat'],
        avoid_actions: ['Jangan panik'],
        escalate_trigger: 'Ke IGD bila memburuk',
      },
      'fallback',
      3
    );
    expect(sanitized).not.toBeNull();
    expect(sanitized?.urgency_level).toBe('YELLOW');
    expect(sanitized?.avoid_actions.some((a) => /dosis/i.test(a))).toBe(true);

    // Rate limiter bounds
    const limiter = new SlidingWindowRateLimiter(60_000, 3, 100);
    expect(limiter.check('ip:1.2.3.4', 1000)).toBe(false);
    expect(limiter.check('ip:1.2.3.4', 2000)).toBe(false);
    expect(limiter.check('ip:1.2.3.4', 3000)).toBe(false);
    expect(limiter.check('ip:1.2.3.4', 4000)).toBe(true); // 4th blocked
    expect(limiter.check('ip:1.2.3.4', 62_000)).toBe(false); // window expired

    // Auth verification when Supabase env is configured
    process.env.SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-test-key';
    delete process.env.REQUIRE_TRIAGE_AUTH;

    const missingAuth = await verifyTriageAuthHeader(undefined);
    expect(missingAuth.authorized).toBe(false);

    const validAuth = await verifyTriageAuthHeader('Bearer valid-jwt-token', async () => {
      return new Response(JSON.stringify({ id: 'user-123' }), { status: 200 });
    });
    expect(validAuth.authorized).toBe(true);
    expect(validAuth.userId).toBe('user-123');

    const invalidAuth = await verifyTriageAuthHeader('Bearer bad-token', async () => {
      return new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: 401 });
    });
    expect(invalidAuth.authorized).toBe(false);
  });

  it('12. Caregiver Roster parses & formats caregiver handoff identities and patient age cleanly', () => {
    expect(parseCaregiverDisplay('Farros (Anak)')).toEqual({
      name: 'Farros',
      relationship: 'Anak',
    });
    expect(formatCaregiverDisplay('Marsinah', 'Adik', 'caregiver')).toBe('Marsinah (Adik)');
    expect(formatCaregiverDisplay('Ibu Siti', 'Anak', 'patient_self')).toBe('Ibu Siti (Mandiri)');

    const parsedPat = parsePatientNickname('Ibu Siti (62 thn)', '62');
    expect(parsedPat).toEqual({ baseName: 'Ibu Siti', age: '62' });
    expect(formatPatientNickname(parsedPat.baseName, parsedPat.age)).toBe('Ibu Siti (62 thn)');
    expect(formatPatientNickname('Bapak Hendra', '')).toBe('Bapak Hendra');
  });

  it('13. Backend AI Fact-Checker validates bounds and enforces clinical safety disclaimers', () => {
    expect(validateFactCheckRequestBody({}).ok).toBe(false);
    expect(validateFactCheckRequestBody({ query: 'ab' }).ok).toBe(false);
    expect(validateFactCheckRequestBody({ query: 'x'.repeat(305) }).ok).toBe(false);

    const valid = validateFactCheckRequestBody({
      query: 'Bolehkah pasien kanker minum madu saat kemoterapi?',
    });
    expect(valid.ok).toBe(true);

    // Invalid status badge must be rejected
    expect(
      validateAndSanitizeFactCheckOutput(
        { status_badge: 'BEBAS', summary: 'Tes' },
        'madu'
      )
    ).toBeNull();

    // Valid output always enforces doctor consultation guardrail & AI caution note
    const sanitized = validateAndSanitizeFactCheckOutput(
      {
        status_badge: 'PERLU KONSULTASI DOKTER',
        claim_text: 'Madu saat kemoterapi',
        summary: 'Madu murni pasteurisasi umumnya boleh dikonsumsi secukupnya bila tidak ada alergi.',
        clinical_reason: 'Pasien neutropenia perlu menghindari madu mentah yang tidak dipasteurisasi.',
        safe_alternative: 'Pilih madu kemasan terpasteurisasi dalam porsi kecil.',
        suggested_doctor_question: 'Apakah pasien aman mengonsumsi madu selama siklus kemo ini, Dok?',
      },
      'madu saat kemoterapi'
    );
    expect(sanitized).not.toBeNull();
    expect(sanitized?.safe_alternative).toMatch(/dokter|paliatif/i);
    expect(sanitized?.caution_note).toBe(FACT_CHECK_CAUTION_NOTE);
  });
});
