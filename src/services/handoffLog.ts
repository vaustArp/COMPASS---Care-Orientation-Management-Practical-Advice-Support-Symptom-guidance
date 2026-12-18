import { supabase } from './supabaseClient';
import type { EsasLog, MedicationEvent } from '../types/clinical';

/**
 * Log Serah-Terima Pendamping (fitur tambahan, berdiri sendiri).
 *
 * Tujuan: mencatat SIAPA yang memberi obat, supaya pendamping bergantian bisa
 * saling melihat dan menghindari dosis ganda.
 *
 * Prinsip keamanan:
 * - TIDAK mengubah tabel/kolom/sinkronisasi yang sudah ada. Nama pemberi disimpan
 *   terpisah: lokal (localStorage) dan, bila tersedia, di tabel cloud BARU
 *   `compass_med_givers` (lihat supabase/handoff_givers.sql).
 * - Semua operasi bersifat best-effort: gagal = diam, tidak pernah melempar error
 *   ke alur pencatatan obat yang sudah ada.
 */

export const GIVER_NAME_STORAGE_KEY = 'compass_device_giver_name_v1';
export const GIVER_MAP_STORAGE_KEY = 'compass_med_givers_v1';
const GIVER_TABLE = 'compass_med_givers';
const MAX_GIVER_NAME_LENGTH = 30;
const MAX_GIVER_MAP_ENTRIES = 500;

export interface GiverRecord {
  name: string;
  at: string; // ISO 8601
}
export type GiverMap = Record<string, GiverRecord>;

// Bila tabel cloud belum dibuat, berhenti mencoba selama sesi ini.
let cloudGiversUnavailable = false;

// ---------------------------------------------------------------------------
// Penyimpanan lokal (aman terhadap mode privat / penyimpanan dibatasi)
// ---------------------------------------------------------------------------

function sanitizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_GIVER_NAME_LENGTH);
}

export function getDeviceGiverName(fallback: string = ''): string {
  if (typeof localStorage === 'undefined') return sanitizeName(fallback);
  try {
    const stored = localStorage.getItem(GIVER_NAME_STORAGE_KEY);
    return sanitizeName(stored ?? '') || sanitizeName(fallback);
  } catch {
    return sanitizeName(fallback);
  }
}

export function setDeviceGiverName(name: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(GIVER_NAME_STORAGE_KEY, sanitizeName(name));
  } catch {
    // abaikan
  }
}

export function loadGiverMap(): GiverMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(GIVER_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: GiverMap = {};
    for (const [id, rec] of Object.entries(parsed as Record<string, unknown>)) {
      const r = rec as Partial<GiverRecord> | null;
      if (r && typeof r.name === 'string' && typeof r.at === 'string') {
        clean[id] = { name: r.name, at: r.at };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveGiverMap(map: GiverMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    // Batasi ukuran: simpan entri terbaru saja
    const entries = Object.entries(map);
    const trimmed =
      entries.length > MAX_GIVER_MAP_ENTRIES
        ? Object.fromEntries(
            entries.sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).slice(0, MAX_GIVER_MAP_ENTRIES)
          )
        : map;
    localStorage.setItem(GIVER_MAP_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // abaikan
  }
}

/**
 * Hapus entri milik kejadian obat yang sudah tidak ada di perangkat
 * (mis. setelah logout / hapus log), sehingga data tidak menumpuk
 * dan tidak bocor ke akun lain di HP bersama.
 */
export function pruneGiverMap(validEventIds: Set<string>): void {
  const map = loadGiverMap();
  let changed = false;
  for (const id of Object.keys(map)) {
    if (!validEventIds.has(id)) {
      delete map[id];
      changed = true;
    }
  }
  if (changed) saveGiverMap(map);
}

// ---------------------------------------------------------------------------
// Pencatatan pemberi obat (dipanggil setelah event obat tersimpan)
// ---------------------------------------------------------------------------

async function getActiveUserId(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

function isMissingTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

/**
 * Catat siapa yang memberi obat. TIDAK PERNAH melempar error (aman dipanggil
 * dengan `void recordMedGiver(...)` setelah penyimpanan event yang sudah ada).
 */
export async function recordMedGiver(
  ev: MedicationEvent,
  fallbackName: string = ''
): Promise<void> {
  try {
    const name = getDeviceGiverName(fallbackName);
    if (!name || ev.status !== 'taken') return;

    const record: GiverRecord = { name, at: new Date().toISOString() };
    const map = loadGiverMap();
    map[ev.med_event_id] = record;
    saveGiverMap(map);

    if (!supabase || cloudGiversUnavailable) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const userId = await getActiveUserId();
    if (!userId) return;

    const { error } = await supabase.from(GIVER_TABLE).upsert({
      med_event_id: ev.med_event_id,
      user_id: userId,
      given_by: name,
      recorded_at: record.at,
    });
    if (error && isMissingTable(error)) cloudGiversUnavailable = true;
  } catch {
    // best-effort: abaikan
  }
}

/**
 * Unggah semua nama pemberi yang tersimpan lokal (mis. dicatat saat offline).
 * Best-effort, tidak pernah melempar error.
 */
export async function pushMedGivers(): Promise<void> {
  try {
    if (!supabase || cloudGiversUnavailable) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const userId = await getActiveUserId();
    if (!userId) return;

    const rows = Object.entries(loadGiverMap()).map(([id, rec]) => ({
      med_event_id: id,
      user_id: userId,
      given_by: rec.name,
      recorded_at: rec.at || new Date().toISOString(),
    }));
    if (rows.length === 0) return;

    const { error } = await supabase.from(GIVER_TABLE).upsert(rows);
    if (error && isMissingTable(error)) cloudGiversUnavailable = true;
  } catch {
    // best-effort: abaikan
  }
}

/**
 * Tarik nama pemberi dari cloud (untuk melihat catatan dari HP pendamping lain).
 * Mengembalikan jumlah entri yang digabung, atau -1 bila cloud tidak tersedia.
 */
export async function pullMedGivers(): Promise<number> {
  try {
    if (!supabase || cloudGiversUnavailable) return -1;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return -1;
    const userId = await getActiveUserId();
    if (!userId) return -1;

    const { data, error } = await supabase
      .from(GIVER_TABLE)
      .select('med_event_id, given_by, recorded_at')
      .eq('user_id', userId);

    if (error) {
      if (isMissingTable(error)) cloudGiversUnavailable = true;
      return -1;
    }

    const map = loadGiverMap();
    let merged = 0;
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const id = typeof row.med_event_id === 'string' ? row.med_event_id : null;
      const name = typeof row.given_by === 'string' ? sanitizeName(row.given_by) : '';
      if (!id || !name) continue;
      map[id] = { name, at: typeof row.recorded_at === 'string' ? row.recorded_at : '' };
      merged += 1;
    }
    saveGiverMap(map);
    return merged;
  } catch {
    return -1;
  }
}

// ---------------------------------------------------------------------------
// Fungsi murni untuk tampilan & ringkasan (mudah diuji)
// ---------------------------------------------------------------------------

export interface HandoffEntry {
  id: string;
  timestamp: string;
  medName: string;
  kind: 'Rutin' | 'Ekstra';
  giver: string | null;
}

/** "HH:MM" lokal, selaras format jam yang sudah dipakai aplikasi. */
export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Pemberian obat yang sudah DIMINUM dalam `windowHours` terakhir, terbaru dulu.
 */
export function buildHandoffEntries(
  events: MedicationEvent[],
  giverMap: GiverMap,
  nowDate: Date = new Date(),
  windowHours: number = 24
): HandoffEntry[] {
  const cutoffIso = new Date(nowDate.getTime() - windowHours * 60 * 60 * 1000).toISOString();
  return events
    .filter((e) => e.status === 'taken' && e.timestamp >= cutoffIso)
    .sort((a, b) => (a.timestamp > b.timestamp ? -1 : 1))
    .map((e) => ({
      id: e.med_event_id,
      timestamp: e.timestamp,
      medName: e.med_name,
      kind: e.med_type === 'rescue' ? ('Ekstra' as const) : ('Rutin' as const),
      giver: giverMap[e.med_event_id]?.name ?? null,
    }));
}

/** Menit sejak obat ekstra terakhir diberikan (null bila belum ada). */
export function minutesSinceLastRescue(
  entries: HandoffEntry[],
  nowDate: Date = new Date()
): { entry: HandoffEntry; minutesAgo: number } | null {
  const last = entries.find((e) => e.kind === 'Ekstra');
  if (!last) return null;
  const diffMs = nowDate.getTime() - new Date(last.timestamp).getTime();
  return { entry: last, minutesAgo: Math.max(0, Math.floor(diffMs / 60_000)) };
}

/** Teks serah-terima untuk dibagikan lewat WhatsApp / disalin. */
export function buildHandoffSummaryText(params: {
  patientNickname: string;
  entries: HandoffEntry[];
  latestEsas: EsasLog | null;
  nowDate?: Date;
}): string {
  const { patientNickname, entries, latestEsas } = params;
  const nowDate = params.nowDate ?? new Date();
  const lines: string[] = [];

  lines.push('*SERAH-TERIMA PENDAMPING (COMPASS)*');
  lines.push(`Pasien: *${patientNickname}*`);
  lines.push(`Dibuat pukul ${formatClock(nowDate.toISOString())}`);
  lines.push('');
  lines.push('*Obat diberikan 24 jam terakhir:*');
  if (entries.length === 0) {
    lines.push('• Belum ada pemberian obat tercatat');
  } else {
    for (const e of entries) {
      lines.push(
        `• ${formatClock(e.timestamp)} ${e.medName} (${e.kind}) — ${e.giver ? `oleh ${e.giver}` : 'pemberi belum tercatat'}`
      );
    }
  }

  const rescue = minutesSinceLastRescue(entries, nowDate);
  if (rescue) {
    lines.push('');
    lines.push(
      `Obat ekstra terakhir: ${rescue.entry.medName} pukul ${formatClock(rescue.entry.timestamp)} (${rescue.minutesAgo} menit lalu). Sesuaikan jeda dengan aturan dokter.`
    );
  }

  if (latestEsas) {
    const s = latestEsas.scores;
    lines.push('');
    lines.push(
      `*Skor gejala terakhir (${formatClock(latestEsas.timestamp)}):* Nyeri ${s.pain}, Sesak ${s.sob}, Lelah ${s.tired}, Mual ${s.nausea} (skala 0-10)`
    );
    if (latestEsas.notes.trim()) {
      lines.push(`Catatan: ${latestEsas.notes.trim()}`);
    }
  }

  lines.push('');
  lines.push('_Dibuat otomatis di perangkat melalui COMPASS (bukan diagnosis)._');
  return lines.join('\n');
}
