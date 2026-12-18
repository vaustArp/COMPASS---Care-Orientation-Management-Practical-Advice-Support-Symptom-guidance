import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runClinicalAnalytics } from '../src/services/analyticsEngine';
import {
  countTrailingSevereDays,
  dismissAlertForToday,
  evaluateEscalationAlerts,
  isAlertDismissed,
} from '../src/services/escalationAlerts';
import {
  buildHandoffEntries,
  buildHandoffSummaryText,
  getDeviceGiverName,
  loadGiverMap,
  minutesSinceLastRescue,
  pruneGiverMap,
  recordMedGiver,
  setDeviceGiverName,
} from '../src/services/handoffLog';
import { getLocalDateKey, subtractDaysDateKey } from '../src/utils/dateUtils';
import type {
  EsasLog,
  EsasScores,
  MedicationEvent,
  TriageSession,
} from '../src/types/clinical';

// "Sekarang" tetap agar tes deterministik
const NOW = new Date(2026, 11, 18, 12, 0, 0);

const ZERO_SCORES: EsasScores = {
  pain: 0,
  tired: 0,
  drowsy: 0,
  nausea: 0,
  appetite: 0,
  sob: 0,
  depression: 0,
  anxiety: 0,
  wellbeing: 0,
  other_score: 0,
};

function makeLog(daysAgo: number, scores: Partial<EsasScores>): EsasLog {
  const d = new Date(NOW);
  d.setDate(d.getDate() - daysAgo);
  return {
    log_id: `log-${daysAgo}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: d.toISOString(),
    date_key: subtractDaysDateKey(daysAgo, NOW),
    filled_by: 'Keluarga',
    scores: { ...ZERO_SCORES, ...scores },
    other_label: '',
    notes: '',
    time_block: 'Siang',
  };
}

function makeRescue(minutesAgo: number, id: string, extra?: Partial<MedicationEvent>): MedicationEvent {
  const d = new Date(NOW.getTime() - minutesAgo * 60_000);
  return {
    med_event_id: id,
    timestamp: d.toISOString(),
    date_key: getLocalDateKey(d),
    schedule_id: null,
    med_name: 'Morfin tetes',
    med_type: 'rescue',
    status: 'taken',
    snoozed_until: null,
    symptom_target: 'Nyeri',
    pre_score: 7,
    post_score_60m: null,
    post_recorded_at: null,
    ...extra,
  };
}

function analyticsFor(params: {
  esasLogs?: EsasLog[];
  medEvents?: MedicationEvent[];
  triageSessions?: TriageSession[];
}) {
  return runClinicalAnalytics({
    rangeDays: 7,
    esasLogs: params.esasLogs ?? [],
    medSchedules: [],
    medEvents: params.medEvents ?? [],
    triageSessions: params.triageSessions ?? [],
    nowDate: NOW,
  });
}

// localStorage di memori (lingkungan tes = Node)
function stubLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
}

describe('Peringatan Eskalasi', () => {
  it('tidak ada peringatan bila belum ada data', () => {
    expect(evaluateEscalationAlerts(analyticsFor({}), NOW)).toEqual([]);
  });

  it('obat ekstra >= 3x dalam 24 jam menjadi URGENT', () => {
    const events = [
      makeRescue(30, 'r1'),
      makeRescue(200, 'r2'),
      makeRescue(400, 'r3'),
    ];
    const alerts = evaluateEscalationAlerts(analyticsFor({ medEvents: events }), NOW);
    const alert = alerts.find((a) => a.id === 'rescue_overuse');
    expect(alert?.severity).toBe('URGENT');
    expect(alert?.detail).toContain('3x');
  });

  it('nyeri >= 7 selama 3 hari berturut-turut = URGENT, 2 hari = ATTENTION', () => {
    const three = [makeLog(0, { pain: 8 }), makeLog(1, { pain: 7 }), makeLog(2, { pain: 9 })];
    const urgent = evaluateEscalationAlerts(analyticsFor({ esasLogs: three }), NOW);
    expect(urgent.find((a) => a.id === 'streak_pain')?.severity).toBe('URGENT');

    const two = [makeLog(0, { pain: 8 }), makeLog(1, { pain: 7 }), makeLog(2, { pain: 2 })];
    const attention = evaluateEscalationAlerts(analyticsFor({ esasLogs: two }), NOW);
    expect(attention.find((a) => a.id === 'streak_pain')?.severity).toBe('ATTENTION');
  });

  it('gejala non-prioritas (mis. mual) berat 3 hari hanya ATTENTION', () => {
    const logs = [makeLog(0, { nausea: 8 }), makeLog(1, { nausea: 8 }), makeLog(2, { nausea: 8 })];
    const alerts = evaluateEscalationAlerts(analyticsFor({ esasLogs: logs }), NOW);
    expect(alerts.find((a) => a.id === 'streak_nausea')?.severity).toBe('ATTENTION');
  });

  it('countTrailingSevereDays: hari ini kosong tidak memutus, hari lain kosong memutus', () => {
    expect(countTrailingSevereDays([2, 7, 7, 7, null])).toBe(3);
    expect(countTrailingSevereDays([7, null, 7, 7])).toBe(2);
    expect(countTrailingSevereDays([null, null, null])).toBe(0);
    expect(countTrailingSevereDays([7, 7, 3])).toBe(0);
  });

  it('triase RED dalam 24 jam = URGENT, lebih lama dari itu diabaikan', () => {
    const recent: TriageSession = {
      session_id: 's1',
      timestamp: new Date(NOW.getTime() - 2 * 3_600_000).toISOString(),
      source: 'offline_local',
      tree_id: null,
      symptom_label: 'Sesak',
      urgency_result: 'RED',
      headline: 'Sesak berat',
      transcript_or_path: [],
      time_block: 'Pagi',
    };
    const old: TriageSession = {
      ...recent,
      session_id: 's2',
      timestamp: new Date(NOW.getTime() - 30 * 3_600_000).toISOString(),
    };

    const withRecent = evaluateEscalationAlerts(analyticsFor({ triageSessions: [recent] }), NOW);
    expect(withRecent.find((a) => a.id === 'triage_red_24h')?.severity).toBe('URGENT');

    const withOld = evaluateEscalationAlerts(analyticsFor({ triageSessions: [old] }), NOW);
    expect(withOld.find((a) => a.id === 'triage_red_24h')).toBeUndefined();
  });

  it('URGENT diurutkan sebelum ATTENTION', () => {
    const logs = [makeLog(0, { nausea: 8, pain: 8 }), makeLog(1, { nausea: 8, pain: 8 }), makeLog(2, { nausea: 8, pain: 8 })];
    const alerts = evaluateEscalationAlerts(analyticsFor({ esasLogs: logs }), NOW);
    const firstAttention = alerts.findIndex((a) => a.severity === 'ATTENTION');
    const lastUrgent = alerts.map((a) => a.severity).lastIndexOf('URGENT');
    expect(lastUrgent).toBeLessThan(firstAttention);
  });

  describe('tutup untuk hari ini', () => {
    beforeEach(stubLocalStorage);
    afterEach(() => vi.unstubAllGlobals());

    it('tersembunyi sepanjang hari, muncul lagi esok hari atau bila tingkatnya naik', () => {
      const attention = { id: 'streak_pain', severity: 'ATTENTION' as const, title: 't', detail: 'd' };
      const urgent = { ...attention, severity: 'URGENT' as const };

      expect(isAlertDismissed(attention, '2026-12-18')).toBe(false);
      dismissAlertForToday(attention, '2026-12-18');
      expect(isAlertDismissed(attention, '2026-12-18')).toBe(true);
      expect(isAlertDismissed(urgent, '2026-12-18')).toBe(false); // naik tingkat -> tampil lagi
      expect(isAlertDismissed(attention, '2026-12-19')).toBe(false); // hari berikutnya
    });
  });

  it('tidak error bila localStorage tidak tersedia', () => {
    vi.stubGlobal('localStorage', undefined);
    const a = { id: 'x', severity: 'URGENT' as const, title: 't', detail: 'd' };
    expect(() => dismissAlertForToday(a, '2026-12-18')).not.toThrow();
    expect(isAlertDismissed(a, '2026-12-18')).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('Serah-Terima Pendamping', () => {
  beforeEach(stubLocalStorage);
  afterEach(() => vi.unstubAllGlobals());

  const scheduled = (minutesAgo: number, id: string, status: MedicationEvent['status'] = 'taken'): MedicationEvent => ({
    med_event_id: id,
    timestamp: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(),
    date_key: getLocalDateKey(new Date(NOW.getTime() - minutesAgo * 60_000)),
    schedule_id: 'sch-1',
    med_name: 'Parasetamol',
    med_type: 'scheduled',
    status,
    snoozed_until: null,
  });

  it('hanya memuat obat yang diminum dalam 24 jam, terbaru dulu, dengan nama pemberi', () => {
    const events = [
      scheduled(600, 'a'),
      scheduled(60, 'b'),
      scheduled(30, 'snoozed-1', 'snoozed'),
      scheduled(25 * 60, 'old'),
    ];
    const entries = buildHandoffEntries(events, { b: { name: 'Ani', at: '' } }, NOW);
    expect(entries.map((e) => e.id)).toEqual(['b', 'a']);
    expect(entries[0].giver).toBe('Ani');
    expect(entries[1].giver).toBeNull();
  });

  it('minutesSinceLastRescue menghitung menit sejak obat ekstra terakhir', () => {
    const entries = buildHandoffEntries(
      [scheduled(10, 's'), makeRescue(45, 'r')],
      {},
      NOW
    );
    const res = minutesSinceLastRescue(entries, NOW);
    expect(res?.entry.id).toBe('r');
    expect(res?.minutesAgo).toBe(45);
    expect(minutesSinceLastRescue([], NOW)).toBeNull();
  });

  it('ringkasan memuat pemberi, penanda "belum tercatat", dan skor terakhir', () => {
    const entries = buildHandoffEntries(
      [scheduled(60, 'b'), makeRescue(20, 'r')],
      { b: { name: 'Ani', at: '' } },
      NOW
    );
    const text = buildHandoffSummaryText({
      patientNickname: 'Bapak Hendra',
      entries,
      latestEsas: makeLog(0, { pain: 6, sob: 2 }),
      nowDate: NOW,
    });
    expect(text).toContain('Bapak Hendra');
    expect(text).toContain('oleh Ani');
    expect(text).toContain('pemberi belum tercatat');
    expect(text).toContain('Obat ekstra terakhir');
    expect(text).toContain('Nyeri 6');
    expect(text).toContain('bukan diagnosis');
  });

  it('recordMedGiver menyimpan lokal, mengabaikan non-"taken", dan tidak pernah error', async () => {
    setDeviceGiverName('  Budi   ');
    expect(getDeviceGiverName()).toBe('Budi');

    await expect(recordMedGiver(scheduled(5, 'ev-1'), 'Cadangan')).resolves.toBeUndefined();
    expect(loadGiverMap()['ev-1']?.name).toBe('Budi');

    await recordMedGiver(scheduled(5, 'ev-2', 'snoozed'), 'Cadangan');
    expect(loadGiverMap()['ev-2']).toBeUndefined();
  });

  it('nama cadangan dari profil dipakai bila nama perangkat belum diatur', async () => {
    await recordMedGiver(scheduled(5, 'ev-3'), 'Siti');
    expect(loadGiverMap()['ev-3']?.name).toBe('Siti');
  });

  it('pruneGiverMap membuang entri milik kejadian yang sudah tidak ada', async () => {
    await recordMedGiver(scheduled(5, 'keep'), 'Siti');
    await recordMedGiver(scheduled(6, 'gone'), 'Siti');
    pruneGiverMap(new Set(['keep']));
    expect(Object.keys(loadGiverMap())).toEqual(['keep']);
  });

  it('semua fungsi aman bila localStorage tidak tersedia', async () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadGiverMap()).toEqual({});
    expect(() => setDeviceGiverName('X')).not.toThrow();
    await expect(recordMedGiver(scheduled(5, 'ev-9'), 'Siti')).resolves.toBeUndefined();
  });
});
