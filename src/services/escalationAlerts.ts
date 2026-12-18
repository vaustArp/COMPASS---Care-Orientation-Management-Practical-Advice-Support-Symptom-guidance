import type { EsasScores } from '../types/clinical';
import type { FullClinicalAnalytics } from './analyticsEngine';

/**
 * Peringatan Eskalasi (fitur tambahan, berdiri sendiri).
 *
 * File ini HANYA membaca hasil `runClinicalAnalytics` yang sudah ada dan
 * mengubahnya menjadi daftar peringatan bertingkat. Tidak menulis ke database,
 * tidak memanggil jaringan, dan tidak mengubah modul lain.
 *
 * Catatan klinis: semua teks berupa SARAN untuk menghubungi tenaga medis,
 * bukan diagnosis. Ambang batas sebaiknya divalidasi tenaga paliatif.
 */

export type AlertSeverity = 'URGENT' | 'ATTENTION';

export interface EscalationAlert {
  id: string; // stabil, dipakai untuk "tutup untuk hari ini"
  severity: AlertSeverity;
  title: string;
  detail: string;
}

// Gejala yang dianggap lebih mendesak bila skor berat berulang.
const PRIORITY_KEYS: Array<keyof EsasScores> = ['pain', 'sob'];

// Skor "berat" pada ESAS-R (selaras dengan analyticsEngine: >= 7).
const SEVERE_SCORE = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Hitung berapa hari BERTURUT-TURUT (mundur dari hari ini) skor puncak >= 7.
 * Hari ini boleh kosong (belum diisi) tanpa memutus rangkaian; hari lain yang
 * kosong memutus rangkaian.
 */
export function countTrailingSevereDays(
  dailyPeaks: Array<number | null>,
  threshold: number = SEVERE_SCORE
): number {
  let streak = 0;
  for (let i = dailyPeaks.length - 1; i >= 0; i--) {
    const peak = dailyPeaks[i];
    const isToday = i === dailyPeaks.length - 1;
    if (peak === null) {
      if (isToday) continue; // hari ini belum diisi, lanjut cek kemarin
      break;
    }
    if (peak >= threshold) streak += 1;
    else break;
  }
  return streak;
}

/**
 * Evaluasi seluruh aturan. Hasil diurutkan: URGENT dulu, lalu ATTENTION.
 */
export function evaluateEscalationAlerts(
  analytics: FullClinicalAnalytics,
  nowDate: Date = new Date()
): EscalationAlert[] {
  const alerts: EscalationAlert[] = [];
  const coveredKeys = new Set<string>();

  // Aturan 1: obat ekstra (rescue dose) terlalu sering dipakai
  const { rescue } = analytics;
  if (rescue.countLast24h >= 3) {
    alerts.push({
      id: 'rescue_overuse',
      severity: 'URGENT',
      title: 'Obat ekstra sering dipakai',
      detail: `Obat ekstra dipakai ${rescue.countLast24h}x dalam 24 jam terakhir. Sebaiknya hubungi dokter atau tim paliatif hari ini untuk mengevaluasi obat dasar.`,
    });
  } else if (rescue.consecutive2DaysGe3) {
    alerts.push({
      id: 'rescue_overuse',
      severity: 'URGENT',
      title: 'Obat ekstra sering dipakai',
      detail:
        'Obat ekstra dipakai 3x atau lebih per hari selama 2 hari berturut-turut. Sebaiknya hubungi dokter atau tim paliatif hari ini.',
    });
  }

  // Aturan 2: respons obat ekstra rendah (minimal 2 data evaluasi 60 menit)
  if (rescue.lowResponseFlag && rescue.evaluatedDeltaCount >= 2 && rescue.avgDeltaS !== null) {
    alerts.push({
      id: 'rescue_low_response',
      severity: 'ATTENTION',
      title: 'Obat ekstra kurang menurunkan gejala',
      detail: `Rata-rata penurunan skor 60 menit hanya ${rescue.avgDeltaS} poin. Bawa catatan ini ke dokter untuk dievaluasi.`,
    });
  }

  // Aturan 3: skor berat (>= 7) berturut-turut per gejala
  for (const dim of analytics.dimensions) {
    const streak = countTrailingSevereDays(dim.dailySeries.map((p) => p.peak));
    const isPriority = PRIORITY_KEYS.includes(dim.key);

    if (isPriority && streak >= 3) {
      alerts.push({
        id: `streak_${dim.key}`,
        severity: 'URGENT',
        title: `${dim.shortLabel} berat ${streak} hari berturut-turut`,
        detail: `Skor ${dim.shortLabel.toLowerCase()} 7 atau lebih selama ${streak} hari berturut-turut. Sebaiknya hubungi tim perawatan hari ini.`,
      });
      coveredKeys.add(dim.key);
    } else if (isPriority && streak === 2) {
      alerts.push({
        id: `streak_${dim.key}`,
        severity: 'ATTENTION',
        title: `${dim.shortLabel} berat 2 hari berturut-turut`,
        detail: `Skor ${dim.shortLabel.toLowerCase()} 7 atau lebih selama 2 hari. Pantau terus dan siapkan untuk dibahas dengan dokter.`,
      });
      coveredKeys.add(dim.key);
    } else if (!isPriority && streak >= 3) {
      alerts.push({
        id: `streak_${dim.key}`,
        severity: 'ATTENTION',
        title: `${dim.shortLabel} berat ${streak} hari berturut-turut`,
        detail: `Skor ${dim.shortLabel.toLowerCase()} 7 atau lebih selama ${streak} hari. Catat dan bahas dengan dokter.`,
      });
      coveredKeys.add(dim.key);
    }
  }

  // Aturan 4: tren naik klinis (dari mesin yang sudah ada), tanpa duplikat aturan 3
  for (const dim of analytics.deterioratingDimensions) {
    if (coveredKeys.has(dim.key) || !dim.deteriorationReason) continue;
    alerts.push({
      id: `trend_${dim.key}`,
      severity: 'ATTENTION',
      title: `${dim.shortLabel} cenderung memburuk`,
      detail: dim.deteriorationReason,
    });
  }

  // Aturan 5: triase tanda bahaya (RED) dalam 24 jam terakhir
  const cutoffIso = new Date(nowDate.getTime() - DAY_MS).toISOString();
  const recentRed = analytics.urgentTriageSessions.filter(
    (t) => t.urgency_result === 'RED' && t.timestamp >= cutoffIso
  );
  if (recentRed.length > 0) {
    alerts.push({
      id: 'triage_red_24h',
      severity: 'URGENT',
      title: 'Ada triase tanda bahaya (merah)',
      detail: `${recentRed.length} kejadian triase merah dalam 24 jam terakhir. Pastikan tim perawatan sudah mengetahuinya.`,
    });
  }

  // URGENT dulu, urutan lain dipertahankan
  return [...alerts].sort((a, b) => {
    if (a.severity === b.severity) return 0;
    return a.severity === 'URGENT' ? -1 : 1;
  });
}

// ---------------------------------------------------------------------------
// "Tutup untuk hari ini" — disimpan lokal per perangkat, otomatis reset tiap hari.
// Peringatan muncul lagi bila tingkat keparahannya naik (ATTENTION -> URGENT).
// ---------------------------------------------------------------------------

export const ESCALATION_DISMISS_STORAGE_KEY = 'compass_escalation_dismissed_v1';

interface DismissState {
  dateKey: string;
  items: string[]; // `${alertId}:${severity}`
}

function readDismissState(dateKey: string): DismissState {
  const empty: DismissState = { dateKey, items: [] };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(ESCALATION_DISMISS_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DismissState>;
    if (parsed.dateKey !== dateKey || !Array.isArray(parsed.items)) return empty;
    return { dateKey, items: parsed.items.filter((i): i is string => typeof i === 'string') };
  } catch {
    return empty;
  }
}

export function isAlertDismissed(alert: EscalationAlert, dateKey: string): boolean {
  return readDismissState(dateKey).items.includes(`${alert.id}:${alert.severity}`);
}

export function dismissAlertForToday(alert: EscalationAlert, dateKey: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const state = readDismissState(dateKey);
    const item = `${alert.id}:${alert.severity}`;
    if (!state.items.includes(item)) state.items.push(item);
    localStorage.setItem(ESCALATION_DISMISS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Penyimpanan dibatasi (mis. mode privat): abaikan, peringatan tetap tampil
  }
}
