import type {
  ConsultationNote,
  EsasLog,
  EsasScores,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
  TimeBlock,
  TriageSession,
} from '../types/clinical';
import { calculateScheduleStatus } from './medicationEngine';
import { getLocalDateKey, subtractDaysDateKey } from '../utils/dateUtils';

export const ESAS_DIMENSIONS: Array<{
  key: keyof EsasScores;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  { key: 'pain', label: 'Nyeri', shortLabel: 'Nyeri', color: '#E11D48' },
  { key: 'sob', label: 'Sesak Napas', shortLabel: 'Sesak', color: '#0284C7' },
  { key: 'tired', label: 'Kelelahan / Lemas', shortLabel: 'Lelah', color: '#D97706' },
  { key: 'nausea', label: 'Mual', shortLabel: 'Mual', color: '#0D9488' },
  { key: 'drowsy', label: 'Mengantuk', shortLabel: 'Kantuk', color: '#6366F1' },
  { key: 'appetite', label: 'Kurang Nafsu Makan', shortLabel: 'Nafsu Makan', color: '#10B981' },
  { key: 'anxiety', label: 'Cemas / Gelisah', shortLabel: 'Cemas', color: '#8B5CF6' },
  { key: 'depression', label: 'Sedih / Murung', shortLabel: 'Sedih', color: '#3B82F6' },
  { key: 'wellbeing', label: 'Gangguan Kebugaran Umum', shortLabel: 'Kebugaran', color: '#475569' },
];

export interface DailyDimensionPoint {
  dateKey: string;
  peak: number | null;
  avg: number | null;
}

export interface DimensionAnalytics {
  key: keyof EsasScores;
  label: string;
  shortLabel: string;
  color: string;
  windowAvg: number | null;
  windowPeak: number | null;
  deteriorationFlag: boolean;
  deteriorationReason: string | null;
  dailySeries: DailyDimensionPoint[];
}

export interface RescueAnalytics {
  countLast24h: number;
  totalInWindow: number;
  consecutive2DaysGe3: boolean;
  priorityFlag: boolean;
  priorityReason: string | null;
  evaluatedDeltaCount: number;
  avgDeltaS: number | null;
  lowResponseFlag: boolean;
}

export interface TemporalBlockStat {
  block: TimeBlock;
  count: number;
  percentage: number;
}

export interface AdherenceAnalytics {
  activeSchedulesCount: number;
  doneTodayCount: number;
  overdueTodayCount: number;
  adherenceTodayPercent: number | null;
  windowTakenCount: number;
  windowExpectedCount: number;
  adherenceWindowPercent: number | null;
}

export interface OtherSymptomAnalytics {
  label: string;
  windowAvg: number;
  windowPeak: number;
}

export interface TodayComparisonMetric {
  key: keyof EsasScores;
  label: string;
  todayScore: number;
  deltaFromYesterday: number | null;
  deltaBadge: string; // "↑+1", "↓-2", "tetap", "baru"
}

export interface FullClinicalAnalytics {
  rangeDays: 7 | 14 | 30;
  startDateKey: string;
  endDateKey: string;
  dimensions: DimensionAnalytics[];
  otherSymptom: OtherSymptomAnalytics | null;
  top3Dimensions: DimensionAnalytics[];
  deterioratingDimensions: DimensionAnalytics[];
  rescue: RescueAnalytics;
  temporalDistribution: TemporalBlockStat[];
  dominantTimeBlock: TemporalBlockStat | null;
  adherence: AdherenceAnalytics;
  urgentTriageSessions: TriageSession[];
  todayComparison: TodayComparisonMetric[] | null;
  priorityFlags: string[];
}

function mean(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sum = nums.reduce((acc, v) => acc + v, 0);
  return Number((sum / nums.length).toFixed(1));
}

export function computeTodayComparison(
  allEsasLogs: EsasLog[],
  topKeys: Array<keyof EsasScores> = ['pain', 'sob', 'tired'],
  nowDate: Date = new Date()
): TodayComparisonMetric[] | null {
  const todayKey = getLocalDateKey(nowDate);
  const todayLogs = allEsasLogs
    .filter((l) => l.date_key === todayKey)
    .sort((a, b) => (a.timestamp > b.timestamp ? -1 : 1));

  if (todayLogs.length === 0) {
    return null; // Strict Empty State per PRD Section 5.1
  }

  const latestToday = todayLogs[0];
  const previousLogs = allEsasLogs
    .filter((l) => l.date_key < todayKey)
    .sort((a, b) => (a.timestamp > b.timestamp ? -1 : 1));
  const latestPrev = previousLogs[0] ?? null;

  return topKeys.slice(0, 3).map((key) => {
    const meta = ESAS_DIMENSIONS.find((d) => d.key === key) ?? {
      key,
      label: String(key),
      shortLabel: String(key),
      color: '#0284C7',
    };
    const todayScore = latestToday.scores[key] ?? 0;
    if (!latestPrev) {
      return {
        key,
        label: meta.shortLabel,
        todayScore,
        deltaFromYesterday: null,
        deltaBadge: 'log awal',
      };
    }

    const prevScore = latestPrev.scores[key] ?? 0;
    const diff = todayScore - prevScore;
    let deltaBadge = 'tetap';
    if (diff > 0) deltaBadge = `↑+${diff}`;
    else if (diff < 0) deltaBadge = `↓${diff}`;

    return {
      key,
      label: meta.shortLabel,
      todayScore,
      deltaFromYesterday: diff,
      deltaBadge,
    };
  });
}

/**
 * Runs all 4 Client-Side Clinical Analytics Engines locally over D in {7, 14, 30} days.
 */
export function runClinicalAnalytics(params: {
  rangeDays: 7 | 14 | 30;
  esasLogs: EsasLog[];
  medSchedules: MedicationSchedule[];
  medEvents: MedicationEvent[];
  triageSessions: TriageSession[];
  topKeys?: Array<keyof EsasScores>;
  nowDate?: Date;
}): FullClinicalAnalytics {
  const nowDate = params.nowDate ?? new Date();
  const endDateKey = getLocalDateKey(nowDate);
  const startDateKey = subtractDaysDateKey(params.rangeDays - 1, nowDate);

  // Build ordered date keys in window
  const dateKeysInWindow: string[] = [];
  for (let i = params.rangeDays - 1; i >= 0; i--) {
    dateKeysInWindow.push(subtractDaysDateKey(i, nowDate));
  }

  const windowEsas = params.esasLogs.filter(
    (l) => l.date_key >= startDateKey && l.date_key <= endDateKey
  );

  // Recent 3 days vs previous 4 days boundaries for Engine 1 Deterioration Detection
  const last3StartKey = subtractDaysDateKey(2, nowDate); // today, yesterday, 2 days ago
  const prev4StartKey = subtractDaysDateKey(6, nowDate); // 3..6 days ago
  const prev4EndKey = subtractDaysDateKey(3, nowDate);

  const last3Logs = params.esasLogs.filter(
    (l) => l.date_key >= last3StartKey && l.date_key <= endDateKey
  );
  const prev4Logs = params.esasLogs.filter(
    (l) => l.date_key >= prev4StartKey && l.date_key <= prev4EndKey
  );

  // ENGINE 1: Trend & Deterioration Detection
  const dimensions: DimensionAnalytics[] = ESAS_DIMENSIONS.map((dim) => {
    const allScores = windowEsas.map((l) => l.scores[dim.key]);
    const windowAvg = mean(allScores);
    const windowPeak = allScores.length > 0 ? Math.max(...allScores) : null;

    const dailySeries: DailyDimensionPoint[] = dateKeysInWindow.map((dk) => {
      const dayScores = windowEsas.filter((l) => l.date_key === dk).map((l) => l.scores[dim.key]);
      return {
        dateKey: dk,
        peak: dayScores.length > 0 ? Math.max(...dayScores) : null,
        avg: mean(dayScores),
      };
    });

    // Criterion 1: Skor Berat Berulang (>= 7 at least 2 times in last 3 days)
    const severeCountLast3 = last3Logs.filter((l) => l.scores[dim.key] >= 7).length;
    const repeatedSevere = severeCountLast3 >= 2;

    // Criterion 2: Tren Naik Klinis (Mean_last3 - Mean_prev4 >= 2.0)
    const avgLast3 = mean(last3Logs.map((l) => l.scores[dim.key]));
    const avgPrev4 = mean(prev4Logs.map((l) => l.scores[dim.key]));
    const risingTrendDiff =
      avgLast3 !== null && avgPrev4 !== null ? Number((avgLast3 - avgPrev4).toFixed(1)) : null;
    const risingTrend = risingTrendDiff !== null && risingTrendDiff >= 2.0;

    let deteriorationReason: string | null = null;
    if (repeatedSevere) {
      deteriorationReason = `${dim.label}: skor berat (≥7) tercatat ${severeCountLast3}x dalam 3 hari terakhir`;
    } else if (risingTrend) {
      deteriorationReason = `${dim.label}: tren naik +${risingTrendDiff} poin dibanding 4 hari sebelumnya`;
    }

    return {
      key: dim.key,
      label: dim.label,
      shortLabel: dim.shortLabel,
      color: dim.color,
      windowAvg,
      windowPeak,
      deteriorationFlag: repeatedSevere || risingTrend,
      deteriorationReason,
      dailySeries,
    };
  });

  // Top 3 Dominant Symptoms (sorted by windowAvg desc, fallback to Pain, SOB, Tired)
  const sortedByBurden = [...dimensions].sort(
    (a, b) => (b.windowAvg ?? -1) - (a.windowAvg ?? -1)
  );
  const hasAnyEsas = windowEsas.length > 0;
  const top3Dimensions = hasAnyEsas
    ? sortedByBurden.slice(0, 3)
    : dimensions.slice(0, 3);

  const deterioratingDimensions = dimensions.filter((d) => d.deteriorationFlag);

  // 10th ESAS-R Dimension ("Gejala Tambahan" e.g. Sembelit / Konstipasi)
  const otherEntries = windowEsas.filter((l) => (l.scores.other_score ?? 0) > 0);
  const otherSymptom: OtherSymptomAnalytics | null =
    otherEntries.length > 0
      ? {
          label:
            otherEntries.find((l) => l.other_label.trim())?.other_label.trim() ||
            'Gejala Tambahan',
          windowAvg: mean(otherEntries.map((l) => l.scores.other_score)) ?? 0,
          windowPeak: Math.max(...otherEntries.map((l) => l.scores.other_score)),
        }
      : null;

  // ENGINE 2: Breakthrough Load & Rescue Effectiveness (ΔS)
  const cutoff24hIso = new Date(nowDate.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const allRescueEvents = params.medEvents.filter(
    (ev) => ev.med_type === 'rescue' && ev.status === 'taken'
  );
  const countLast24h = allRescueEvents.filter((ev) => ev.timestamp >= cutoff24hIso).length;

  const windowRescueEvents = allRescueEvents.filter(
    (ev) => ev.date_key >= startDateKey && ev.date_key <= endDateKey
  );

  // Check >= 3x/day for 2 consecutive days
  let consecutive2DaysGe3 = false;
  for (let i = 1; i < dateKeysInWindow.length; i++) {
    const cPrev = windowRescueEvents.filter((e) => e.date_key === dateKeysInWindow[i - 1]).length;
    const cCurr = windowRescueEvents.filter((e) => e.date_key === dateKeysInWindow[i]).length;
    if (cPrev >= 3 && cCurr >= 3) {
      consecutive2DaysGe3 = true;
      break;
    }
  }

  const rescuePriorityFlag = countLast24h >= 3 || consecutive2DaysGe3;
  let rescuePriorityReason: string | null = null;
  if (countLast24h >= 3) {
    rescuePriorityReason = `Penggunaan rescue dose ${countLast24h}x dalam 24 jam terakhir — perlu evaluasi dosis obat dasar oleh dokter`;
  } else if (consecutive2DaysGe3) {
    rescuePriorityReason =
      'Rescue dose ≥ 3x/hari selama 2 hari berturut-turut — perlu evaluasi jadwal obat dasar';
  }

  const deltas: number[] = windowRescueEvents
    .filter(
      (ev) =>
        typeof ev.pre_score === 'number' &&
        typeof ev.post_score_60m === 'number' &&
        ev.post_score_60m !== null
    )
    .map((ev) => (ev.pre_score as number) - (ev.post_score_60m as number));

  const avgDeltaS = mean(deltas);
  const lowResponseFlag = avgDeltaS !== null && avgDeltaS < 2.0;

  const rescue: RescueAnalytics = {
    countLast24h,
    totalInWindow: windowRescueEvents.length,
    consecutive2DaysGe3,
    priorityFlag: rescuePriorityFlag,
    priorityReason: rescuePriorityReason,
    evaluatedDeltaCount: deltas.length,
    avgDeltaS,
    lowResponseFlag,
  };

  // ENGINE 3: Temporal Patterning (4 Blok Waktu)
  const blocks: TimeBlock[] = ['Pagi', 'Siang', 'Sore', 'Malam'];
  const blockCounts: Record<TimeBlock, number> = {
    Pagi: 0,
    Siang: 0,
    Sore: 0,
    Malam: 0,
  };

  for (const log of windowEsas) {
    const hasModerateSevere = Object.values(log.scores).some((s) => s >= 5);
    if (hasModerateSevere) {
      blockCounts[log.time_block] = (blockCounts[log.time_block] ?? 0) + 1;
    }
  }

  const windowStartIso = new Date(`${startDateKey}T00:00:00`).toISOString();
  const windowTriage = params.triageSessions.filter((t) => t.timestamp >= windowStartIso);
  for (const trg of windowTriage) {
    if (trg.urgency_result === 'RED' || trg.urgency_result === 'YELLOW') {
      blockCounts[trg.time_block] = (blockCounts[trg.time_block] ?? 0) + 1;
    }
  }

  const totalTemporalEvents = Object.values(blockCounts).reduce((a, b) => a + b, 0);
  const temporalDistribution: TemporalBlockStat[] = blocks.map((block) => ({
    block,
    count: blockCounts[block],
    percentage:
      totalTemporalEvents > 0
        ? Math.round((blockCounts[block] / totalTemporalEvents) * 100)
        : 0,
  }));

  const dominantCandidate = [...temporalDistribution].sort((a, b) => b.count - a.count)[0];
  const dominantTimeBlock =
    dominantCandidate && dominantCandidate.count > 0 ? dominantCandidate : null;

  // ENGINE 4: Medication Adherence Engine (Today + Selected Range Window)
  const activeSchedules = params.medSchedules.filter((s) => s.active_flag);
  const todayEvents = params.medEvents.filter((e) => e.date_key === endDateKey);
  const evaluatedToday = activeSchedules.map((s) =>
    calculateScheduleStatus(s, todayEvents, nowDate)
  );
  const doneTodayCount = evaluatedToday.filter((e) => e.status === 'DONE').length;
  const overdueTodayCount = evaluatedToday.filter((e) => e.status === 'OVERDUE_30').length;
  const adherenceTodayPercent =
    activeSchedules.length > 0
      ? Math.round((doneTodayCount / activeSchedules.length) * 100)
      : null;

  let windowExpectedCount = 0;
  let windowTakenCount = 0;
  const takenScheduledKeys = new Set(
    params.medEvents
      .filter(
        (ev) =>
          ev.med_type === 'scheduled' &&
          ev.status === 'taken' &&
          ev.schedule_id &&
          ev.date_key >= startDateKey &&
          ev.date_key <= endDateKey
      )
      .map((ev) => `${ev.date_key}:${ev.schedule_id}`)
  );

  for (const sched of activeSchedules) {
    const createdDate = new Date(sched.created_at);
    const createdKey = Number.isNaN(createdDate.getTime())
      ? startDateKey
      : getLocalDateKey(createdDate);
    for (const dk of dateKeysInWindow) {
      if (dk < createdKey) continue;
      windowExpectedCount += 1;
      if (takenScheduledKeys.has(`${dk}:${sched.schedule_id}`)) {
        windowTakenCount += 1;
      }
    }
  }
  const adherenceWindowPercent =
    windowExpectedCount > 0 ? Math.round((windowTakenCount / windowExpectedCount) * 100) : null;

  const urgentTriageSessions = windowTriage
    .filter((t) => t.urgency_result === 'RED' || t.urgency_result === 'YELLOW')
    .sort((a, b) => (a.timestamp > b.timestamp ? -1 : 1));

  const priorityFlags: string[] = [];
  if (rescue.priorityReason) {
    priorityFlags.push(rescue.priorityReason);
  }
  if (rescue.lowResponseFlag) {
    priorityFlags.push(
      `Respons rata-rata obat ekstra rendah (ΔS = ${rescue.avgDeltaS} poin < 2.0) — Perlu Evaluasi`
    );
  }
  for (const det of deterioratingDimensions) {
    if (det.deteriorationReason) {
      priorityFlags.push(det.deteriorationReason);
    }
  }
  if (urgentTriageSessions.some((t) => t.urgency_result === 'RED')) {
    priorityFlags.push('Terdapat riwayat triase tanda bahaya (RED) dalam periode pemantauan');
  }

  return {
    rangeDays: params.rangeDays,
    startDateKey,
    endDateKey,
    dimensions,
    otherSymptom,
    top3Dimensions,
    deterioratingDimensions,
    rescue,
    temporalDistribution,
    dominantTimeBlock,
    adherence: {
      activeSchedulesCount: activeSchedules.length,
      doneTodayCount,
      overdueTodayCount,
      adherenceTodayPercent,
      windowTakenCount,
      windowExpectedCount,
      adherenceWindowPercent,
    },
    urgentTriageSessions,
    todayComparison: computeTodayComparison(
      params.esasLogs,
      params.topKeys && params.topKeys.length > 0 ? params.topKeys : ['pain', 'sob', 'tired'],
      nowDate
    ),
    priorityFlags,
  };
}

/**
 * Generates clean, well-structured WhatsApp Plaintext Summary (Blocks A, B, C, D)
 * per PRD Section 6.5.
 */
export function generateWhatsAppBriefText(params: {
  profile: PatientProfile;
  analytics: FullClinicalAnalytics;
  undiscussedNotes: ConsultationNote[];
}): string {
  const { profile, analytics, undiscussedNotes } = params;
  const lines: string[] = [];

  lines.push(`*RINGKASAN KONTROL DOKTER (COMPASS)*`);
  lines.push(`Pasien: *${profile.nickname}*`);
  lines.push(`Pendamping: ${profile.caregiver_name}`);
  lines.push(`Periode: ${analytics.startDateKey} s/d ${analytics.endDateKey} (${analytics.rangeDays} Hari)`);
  const adherenceText =
    analytics.adherence.activeSchedulesCount > 0
      ? `Hari ini ${analytics.adherence.adherenceTodayPercent}% (${analytics.adherence.doneTodayCount}/${analytics.adherence.activeSchedulesCount} jadwal, Terlewat >30m: ${analytics.adherence.overdueTodayCount})` +
        (analytics.adherence.adherenceWindowPercent !== null
          ? ` | Periode ${analytics.rangeDays} Hr: ${analytics.adherence.adherenceWindowPercent}% (${analytics.adherence.windowTakenCount}/${analytics.adherence.windowExpectedCount})`
          : '')
      : 'Belum ada jadwal obat rutin tercatat';
  lines.push(`Kepatuhan Obat: ${adherenceText}`);

  if (analytics.priorityFlags.length > 0) {
    lines.push('');
    lines.push(`*PERHATIAN PRIORITAS (PRIORITY FLAGS):*`);
    analytics.priorityFlags.forEach((flag) => lines.push(`• ${flag}`));
  }

  lines.push('');
  lines.push(`*RINGKASAN GEJALA ESAS-R (Rata-rata | Puncak):*`);
  analytics.dimensions.forEach((d) => {
    if (d.windowAvg !== null) {
      lines.push(
        `• ${d.shortLabel}: Rata ${d.windowAvg}/10 | Puncak ${d.windowPeak}/10${d.deteriorationFlag ? ' [Perburukan]' : ''}`
      );
    }
  });
  if (analytics.otherSymptom) {
    lines.push(
      `• ${analytics.otherSymptom.label}: Rata ${analytics.otherSymptom.windowAvg}/10 | Puncak ${analytics.otherSymptom.windowPeak}/10`
    );
  }

  if (analytics.dominantTimeBlock) {
    lines.push(
      `Pola Waktu Gejala Berat Dominan: *${analytics.dominantTimeBlock.block}* (${analytics.dominantTimeBlock.percentage}%)`
    );
  }

  lines.push('');
  lines.push(`*OBAT EKSTRA (RESCUE DOSE) & TRIASE:*`);
  lines.push(
    `• Frekuensi Rescue: ${analytics.rescue.totalInWindow}x (${analytics.rangeDays} hr) | 24 Jam Terakhir: ${analytics.rescue.countLast24h}x`
  );
  lines.push(
    `• Rata-rata Penurunan Gejala 60m (ΔS): ${
      analytics.rescue.avgDeltaS !== null
        ? `${analytics.rescue.avgDeltaS} poin${analytics.rescue.lowResponseFlag ? ' (Respons Rendah / Perlu Evaluasi)' : ' (Respons Memadai)'}`
        : 'Belum ada data evaluasi 60m'
    }`
  );
  if (analytics.urgentTriageSessions.length > 0) {
    lines.push(`• Log Triase Penting: ${analytics.urgentTriageSessions.length} kejadian`);
    analytics.urgentTriageSessions.slice(0, 3).forEach((t) => {
      lines.push(`  - [${t.urgency_result}] ${t.symptom_label}: ${t.headline}`);
    });
  }

  if (undiscussedNotes.length > 0) {
    lines.push('');
    lines.push(`*AGENDA PERTANYAAN KELUARGA:*`);
    undiscussedNotes.forEach((n, idx) => {
      lines.push(`${idx + 1}. ${n.question_text}`);
    });
  }

  lines.push('');
  lines.push(`_Dibuat otomatis secara lokal di perangkat melalui COMPASS (Tanpa Diagnosis AI)._`);
  return lines.join('\n');
}
