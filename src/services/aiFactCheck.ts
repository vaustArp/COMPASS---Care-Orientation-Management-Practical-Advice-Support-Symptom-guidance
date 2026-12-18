import { supabase } from './supabaseClient';
import { resolveApiUrl } from './nativeAlarm';

export interface AiFactCheckResult {
  query: string;
  status_badge: 'FAKTA' | 'MITOS' | 'PERLU KONSULTASI DOKTER';
  claim_text: string;
  summary: string;
  clinical_reason: string;
  safe_alternative: string;
  suggested_doctor_question: string;
  caution_note: string;
  generated_at: string;
}

export type AiFactCheckResponse =
  | { ok: true; data: AiFactCheckResult; fromCache: boolean }
  | { ok: false; error: string };

const CACHE_STORAGE_KEY = 'compass_ai_fact_cache_v1';
const MAX_CACHE_ENTRIES = 20;

function normalizeCacheKey(query: string): string {
  return query.toLowerCase().replace(/\s+/g, ' ').trim();
}

function readCacheMap(): Record<string, AiFactCheckResult> {
  if (typeof sessionStorage === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, AiFactCheckResult>;
  } catch {
    return {};
  }
}

function writeCacheEntry(key: string, entry: AiFactCheckResult): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const map = readCacheMap();
    map[key] = entry;
    const entries = Object.entries(map);
    const trimmed =
      entries.length > MAX_CACHE_ENTRIES
        ? Object.fromEntries(
            entries
              .sort((a, b) => (a[1].generated_at < b[1].generated_at ? 1 : -1))
              .slice(0, MAX_CACHE_ENTRIES)
          )
        : map;
    sessionStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

/**
 * Queries `/api/fact-check` (Gemini 3.5 Flash-Lite with palliative clinical guardrails)
 * with session-level caching and clear Indonesian offline/error handling.
 */
export async function requestAiFactCheck(rawQuery: string): Promise<AiFactCheckResponse> {
  const query = rawQuery.replace(/\s+/g, ' ').trim();
  if (query.length < 3) {
    return {
      ok: false,
      error: 'Ketik minimal 3 karakter pertanyaan atau klaim yang ingin diperiksa.',
    };
  }

  const cacheKey = normalizeCacheKey(query);
  const cached = readCacheMap()[cacheKey];
  if (cached) {
    return { ok: true, data: cached, fromCache: true };
  }

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
  if (!isOnline) {
    return {
      ok: false,
      error:
        'Perangkat sedang offline. Anda tetap bisa membaca pustaka lokal atau memasukkan pertanyaan ini ke Agenda Dokter.',
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 16_000);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        headers.Authorization = `Bearer ${data.session.access_token}`;
      }
    }

    const res = await fetch(resolveApiUrl('/api/fact-check'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ query }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let serverMsg = '';
      try {
        const body = (await res.json()) as { error?: string };
        if (typeof body?.error === 'string') serverMsg = body.error;
      } catch {
        // Non-JSON response
      }
      if (res.status === 503) {
        return {
          ok: false,
          error:
            serverMsg ||
            'Layanan Cek Fakta AI belum aktif di server. Simpan pertanyaan ke Agenda Dokter untuk dibahas saat kontrol.',
        };
      }
      if (res.status === 401) {
        return {
          ok: false,
          error:
            serverMsg ||
            'Sesi akun perlu diperbarui — coba muat ulang halaman lalu ulangi pencarian AI.',
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          error:
            serverMsg || 'Terlalu banyak pencarian dalam 1 menit. Tunggu sebentar lalu coba lagi.',
        };
      }
      return {
        ok: false,
        error:
          serverMsg ||
          'Layanan Cek Fakta AI sedang terkendala. Silakan coba lagi atau masukkan ke Agenda Dokter.',
      };
    }

    const payload = (await res.json()) as Omit<AiFactCheckResult, 'query' | 'generated_at'>;
    if (!payload || typeof payload.summary !== 'string' || !payload.status_badge) {
      return {
        ok: false,
        error: 'Format jawaban AI tidak valid. Silakan coba lagi atau masukkan ke Agenda Dokter.',
      };
    }

    const result: AiFactCheckResult = {
      ...payload,
      query,
      generated_at: new Date().toISOString(),
    };
    writeCacheEntry(cacheKey, result);
    return { ok: true, data: result, fromCache: false };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Koneksi ke Cek Fakta AI melebihi batas waktu. Coba lagi sebentar atau simpan ke Agenda Dokter.'
        : 'Tidak dapat terhubung ke layanan Cek Fakta AI. Periksa internet Anda atau simpan ke Agenda Dokter.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
