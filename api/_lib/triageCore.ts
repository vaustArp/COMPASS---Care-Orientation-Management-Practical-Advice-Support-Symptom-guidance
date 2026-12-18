/**
 * Shared Backend Core for COMPASS Hybrid Triage Proxy.
 * Single source of truth used by both Vercel Serverless (`api/triage.ts`)
 * and local Express dev server (`server/index.ts`).
 */
import type { IncomingHttpHeaders } from 'node:http';
import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.6-flash';
export const MAX_AUDIO_BASE64_CHARS = 1_450_000; // ~1 MB raw binary
export const MAX_TEXT_CHARS = 2000;
export const GEMINI_TIMEOUT_MS = 18_000;

export function getActiveGeminiModel(): string {
  const override = process.env.GEMINI_MODEL?.trim();
  return override && override.length > 0 ? override : GEMINI_MODEL;
}

/**
 * Selects the lowest-latency thinking_level supported by the target Gemini model.
 * - Gemini 3.5 Flash-Lite / 3.6 Flash / 3.1 Flash-Lite support 'minimal' (near-zero thinking delay).
 * - Gemini 4 models, 3.8 Flash, and Pro/2.5 models support 'low' as their minimum level.
 */
export function pickFastThinkingLevel(model: string): 'minimal' | 'low' {
  const m = model.toLowerCase();
  if (
    m.startsWith('gemini-4-') ||
    m.includes('3.8-flash') ||
    m.startsWith('gemini-2.5-') ||
    m.includes('-pro')
  ) {
    return 'low';
  }
  return 'minimal';
}

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/m4a',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/flac',
  'audio/opus',
]);

const AUDIO_MIME_ALIASES: Record<string, string> = {
  'audio/mp4': 'audio/m4a',
  'audio/x-m4a': 'audio/m4a',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/x-aac': 'audio/aac',
};

/**
 * Normalizes browser MediaRecorder MIME strings (e.g. "audio/mp4;codecs=mp4a.40.2",
 * "audio/webm; codecs=opus") into canonical MIME types accepted by Gemini Interactions API.
 * Returns null if the base MIME type is unsupported.
 */
export function normalizeAudioMimeType(rawMime: string): string | null {
  const base = rawMime.trim().toLowerCase().split(';')[0].trim();
  if (!base) return 'audio/webm';
  const mapped = AUDIO_MIME_ALIASES[base] ?? base;
  return ALLOWED_AUDIO_MIMES.has(mapped) ? mapped : null;
}

export const VALID_URGENCY_LEVELS = new Set(['RED', 'YELLOW', 'GREEN']);
export const VALID_SYMPTOM_KEYS = new Set([
  'nyeri_mendadak',
  'sesak_napas',
  'mual_muntah',
  'delirium',
  'demam_infeksi',
  'lainnya',
]);

export const CLINICAL_SYSTEM_INSTRUCTION = `Anda adalah Mesin Triase Pendamping Perawatan Paliatif Kanker di Rumah (COMPASS) untuk keluarga pasien di Indonesia.
ATURAN KLINIS MUTLAK (WAJIB DIPATUHI):
1. RED-FLAG-FIRST: Prioritaskan deteksi tanda bahaya darurat: nyeri dada tipikal, bibir/jari biru (sianosis), tidak mampu mengucapkan 2-3 kata per napas, SpO2 < 90%, henti napas, penurunan kesadaran/pingsan, kelemahan mendadak kedua kaki atau inkontinensia akut, perut keras seperti papan, demam >= 38,0 C pada pasien sedang/baru kemoterapi (risiko neutropenia), menggigil hebat, muntah darah atau hitam seperti kopi, kejang, cedera kepala, trauma berat/anggota tubuh terputus/amputasi, perdarahan hebat, patah tulang, keracunan/overdosis, atau gelisah berisiko melukai diri. Jika ADA satu saja Red Flag -> set urgency_level = "RED" dan langsung arahkan ke IGD / 119 TANPA menunda dengan pertanyaan lanjutan.
2. NO DIAGNOSIS: DILARANG menegakkan diagnosis penyakit atau komplikasi medis baru. Fokus hanya pada orientasi triase gejala dan langkah perawatan nyaman di rumah.
3. NO DOSAGE CALCULATION: DILARANG menghitung, menaikkan, menurunkan, atau menentukan dosis obat maupun titrasi morfin/opioid. Selalu rujuk ke "sesuai aturan pada etiket resep dokter".
4. NO OVERDOSE / DOUBLE-DOSE ADVICE: Selalu ingatkan "Jangan menggandakan dosis sendiri" dalam avoid_actions bila relevan dengan obat.
5. Gunakan Bahasa Indonesia yang tenang, empatik, ringkas, dan jelas bagi anggota keluarga yang sedang cemas.`;

export const TRIAGE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    transcript: { type: 'string' },
    urgency_level: { type: 'string', enum: ['RED', 'YELLOW', 'GREEN'] },
    detected_symptom: {
      type: 'string',
      enum: [
        'nyeri_mendadak',
        'sesak_napas',
        'mual_muntah',
        'delirium',
        'demam_infeksi',
        'lainnya',
      ],
    },
    calming_message: { type: 'string' },
    headline: { type: 'string' },
    detected_red_flags: { type: 'array', items: { type: 'string' } },
    immediate_actions: { type: 'array', items: { type: 'string' } },
    avoid_actions: { type: 'array', items: { type: 'string' } },
    escalate_trigger: { type: 'string' },
    reassess_minutes: { type: ['integer', 'null'] },
  },
  required: [
    'transcript',
    'urgency_level',
    'detected_symptom',
    'calming_message',
    'headline',
    'detected_red_flags',
    'immediate_actions',
    'avoid_actions',
    'escalate_trigger',
  ],
};

export interface ValidatedTriageRequest {
  text: string;
  audioBase64: string;
  audioMimeType: string;
  rescueCount24h: number;
}

export type ValidationResult =
  | { ok: true; data: ValidatedTriageRequest }
  | { ok: false; status: number; error: string };

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Strictly validates triage request payload, audio MIME type, and Base64 payload bounds.
 */
export function validateTriageRequestBody(body: unknown): ValidationResult {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Payload permintaan harus berupa objek JSON.' };
  }

  const raw = body as Record<string, unknown>;
  const text = typeof raw.text === 'string' ? raw.text.slice(0, MAX_TEXT_CHARS).trim() : '';
  const audioBase64 = typeof raw.audioBase64 === 'string' ? raw.audioBase64.trim() : '';
  const rawMime = typeof raw.audioMimeType === 'string' ? raw.audioMimeType.trim().toLowerCase() : '';
  const rescueCount24h =
    typeof raw.rescueCount24h === 'number' && Number.isFinite(raw.rescueCount24h)
      ? Math.max(0, Math.min(50, Math.floor(raw.rescueCount24h)))
      : 0;

  if (!text && !audioBase64) {
    return { ok: false, status: 400, error: 'Input teks atau rekaman suara diperlukan.' };
  }

  let normalizedMime = '';
  if (audioBase64) {
    if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
      return { ok: false, status: 413, error: 'Ukuran audio melebihi batas 1 MB.' };
    }
    if (!BASE64_PATTERN.test(audioBase64)) {
      return { ok: false, status: 400, error: 'Format Base64 audio tidak valid.' };
    }
    const resolvedMime = normalizeAudioMimeType(rawMime);
    if (!resolvedMime) {
      return { ok: false, status: 400, error: 'Format MIME audio tidak didukung.' };
    }
    normalizedMime = resolvedMime;
  }

  return {
    ok: true,
    data: {
      text,
      audioBase64,
      audioMimeType: normalizedMime,
      rescueCount24h,
    },
  };
}

export interface NormalizedTriagePayload {
  transcript: string;
  urgency_level: 'RED' | 'YELLOW' | 'GREEN';
  detected_symptom:
    | 'nyeri_mendadak'
    | 'sesak_napas'
    | 'mual_muntah'
    | 'delirium'
    | 'demam_infeksi'
    | 'lainnya';
  calming_message: string;
  headline: string;
  detected_red_flags: string[];
  immediate_actions: string[];
  avoid_actions: string[];
  escalate_trigger: string;
  reassess_minutes: number | null;
}

/**
 * Validates and sanitizes raw parsed JSON from Gemini before returning HTTP 200 to clients.
 * Also enforces server-side clinical guardrails (rescue >= 3x -> min YELLOW, dosage avoidance note).
 */
export function validateAndSanitizeAiOutput(
  raw: unknown,
  fallbackTranscript: string,
  rescueCount24h: number
): NormalizedTriagePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.urgency_level !== 'string' || !VALID_URGENCY_LEVELS.has(obj.urgency_level)) {
    return null;
  }
  if (typeof obj.headline !== 'string' || !obj.headline.trim()) {
    return null;
  }

  const toStringList = (val: unknown): string[] =>
    Array.isArray(val)
      ? val
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];

  let urgency = obj.urgency_level as 'RED' | 'YELLOW' | 'GREEN';
  const detectedSymptom =
    typeof obj.detected_symptom === 'string' && VALID_SYMPTOM_KEYS.has(obj.detected_symptom)
      ? (obj.detected_symptom as NormalizedTriagePayload['detected_symptom'])
      : 'lainnya';

  const transcript =
    typeof obj.transcript === 'string' && obj.transcript.trim()
      ? obj.transcript.trim()
      : fallbackTranscript;
  let headline = obj.headline.trim();
  let calmingMessage =
    typeof obj.calming_message === 'string' && obj.calming_message.trim()
      ? obj.calming_message.trim()
      : 'Tetap tenang mendampingi pasien dan ikuti langkah aman berikut.';

  const detectedRedFlags = toStringList(obj.detected_red_flags);
  const immediateActions = toStringList(obj.immediate_actions);
  const avoidActions = toStringList(obj.avoid_actions);
  const escalateTrigger =
    typeof obj.escalate_trigger === 'string' && obj.escalate_trigger.trim()
      ? obj.escalate_trigger.trim()
      : 'Segera ke IGD / hubungi 119 bila muncul tanda bahaya darurat.';

  // Server-side guardrail: >= 3 rescue doses in 24h cannot remain GREEN
  if (rescueCount24h >= 3 && urgency === 'GREEN') {
    urgency = 'YELLOW';
    headline = `Frekuensi Obat Ekstra ${rescueCount24h}x/24 Jam — ${headline}`;
    calmingMessage = `Tercatat penggunaan rescue dose ${rescueCount24h}x dalam 24 jam terakhir. Disarankan menghubungi dokter dalam 2–12 jam. ${calmingMessage}`;
  }

  // Server-side guardrail: always preserve anti-double-dose / no-self-titration warning
  const hasDosageWarning = avoidActions.some((a) => /(dosis|ganda|opioid|morfin|resep)/i.test(a));
  if (!hasDosageWarning) {
    avoidActions.push('JANGAN menggandakan atau mengubah dosis obat sendiri tanpa instruksi dokter.');
  }

  const rawReassess = obj.reassess_minutes;
  const reassessMinutes =
    urgency === 'RED'
      ? null
      : typeof rawReassess === 'number' && Number.isFinite(rawReassess) && rawReassess > 0
        ? Math.min(240, Math.round(rawReassess))
        : 60;

  return {
    transcript,
    urgency_level: urgency,
    detected_symptom: detectedSymptom,
    calming_message: calmingMessage,
    headline,
    detected_red_flags: detectedRedFlags,
    immediate_actions:
      immediateActions.length > 0
        ? immediateActions
        : ['Dampingi pasien dalam posisi nyaman dan pantau perubahan gejala.'],
    avoid_actions: avoidActions,
    escalate_trigger: escalateTrigger,
    reassess_minutes: reassessMinutes,
  };
}

/**
 * Extracts client IP safely, preferring Vercel / reverse-proxy canonical headers over spoofable chains.
 */
export function extractClientIp(
  headers: IncomingHttpHeaders,
  remoteAddress?: string | null
): string {
  const vercelFwd = headers['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
    return vercelFwd.split(',')[0].trim();
  }
  const realIp = headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  const forwardedFor = headers['x-forwarded-for'];
  if (Array.isArray(forwardedFor) && forwardedFor[0]) {
    return forwardedFor[0].trim();
  }
  if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
    return forwardedFor.split(',')[0].trim();
  }
  return remoteAddress || 'unknown-client';
}

/**
 * Bounded in-memory sliding-window rate limiter with stale bucket eviction.
 */
export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxKeys: number;

  constructor(windowMs = 60_000, maxRequests = 15, maxKeys = 5_000) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.maxKeys = maxKeys;
  }

  check(key: string, now = Date.now()): boolean {
    if (this.buckets.size >= this.maxKeys && !this.buckets.has(key)) {
      this.prune(now);
    }

    const recent = (this.buckets.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.maxRequests) {
      this.buckets.set(key, recent);
      return true; // rate limited
    }
    recent.push(now);
    this.buckets.set(key, recent);
    return false;
  }

  private prune(now: number): void {
    for (const [k, timestamps] of this.buckets.entries()) {
      const active = timestamps.filter((t) => now - t < this.windowMs);
      if (active.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, active);
      }
    }
    if (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey) this.buckets.delete(oldestKey);
    }
  }
}

/**
 * Distributed rate limiter using Upstash Redis REST API when configured in Vercel env
 * (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`), gracefully falling back to
 * bounded in-memory sliding window when not configured.
 */
export async function checkRateLimit(
  clientKey: string,
  fallbackLimiter: SlidingWindowRateLimiter,
  windowSec = 60,
  maxRequests = 15
): Promise<boolean> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, '');
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    const redisKey = `compass:rl:triage:${clientKey}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['EXPIRE', redisKey, windowSec, 'NX'],
        ]),
        signal: controller.signal,
      });
      if (res.ok) {
        const results = (await res.json()) as Array<{ result?: number }>;
        const count = Number(results?.[0]?.result ?? 0);
        if (Number.isFinite(count) && count > 0) {
          return count > maxRequests;
        }
      }
    } catch {
      // Fall back to in-memory limiter if Upstash is temporarily unreachable
    } finally {
      clearTimeout(timer);
    }
  }

  return fallbackLimiter.check(clientKey);
}

export interface AuthVerificationResult {
  authorized: boolean;
  userId?: string;
  error?: string;
}

/**
 * Verifies Supabase JWT Bearer token when Supabase Auth is configured on the server.
 * Prevents unauthenticated third parties from abusing GEMINI_API_KEY quota.
 * - Enforced automatically when SUPABASE_URL (or VITE_SUPABASE_URL) and ANON key are set,
 *   unless explicitly disabled via `REQUIRE_TRIAGE_AUTH=false`.
 * - Skipped cleanly in local/offline-only deployments without Supabase configured.
 */
export async function verifyTriageAuthHeader(
  authHeader: string | undefined,
  fetchFn: typeof fetch = fetch
): Promise<AuthVerificationResult> {
  if (process.env.REQUIRE_TRIAGE_AUTH === 'false') {
    return { authorized: true };
  }

  const rawSupabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const supabaseUrl = rawSupabaseUrl.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  const supabaseAnonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseAnonKey || supabaseUrl.includes('your-project-ref')) {
    // Supabase not configured -> local standalone deployment mode
    return { authorized: true };
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      authorized: false,
      error: 'Sesi akun diperlukan untuk triase AI. Beralih ke mesin triase lokal.',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      authorized: false,
      error: 'Token autentikasi kosong. Beralih ke mesin triase lokal.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetchFn(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        authorized: false,
        error: 'Sesi akun tidak valid atau kedaluwarsa. Beralih ke mesin triase lokal.',
      };
    }
    const user = (await res.json()) as { id?: string };
    return { authorized: true, userId: user?.id };
  } catch {
    return {
      authorized: false,
      error: 'Gagal memverifikasi sesi akun tepat waktu. Beralih ke mesin triase lokal.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls Gemini with ephemeral `store: false` and a strict server-side timeout
 * so serverless platforms never hit unhandled gateway timeouts.
 */
export async function invokeGeminiTriage(
  apiKey: string,
  req: ValidatedTriageRequest,
  timeoutMs = GEMINI_TIMEOUT_MS
): Promise<NormalizedTriagePayload> {
  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'audio'; data: string; mime_type: string }
  > = [];

  if (req.audioBase64) {
    parts.push({
      type: 'audio',
      data: req.audioBase64,
      mime_type: req.audioMimeType,
    });
  }

  parts.push({
    type: 'text',
    text: [
      req.text
        ? `Keluhan yang disampaikan keluarga/pasien: "${req.text}".`
        : 'Transkripsikan rekaman suara keluhan keluarga pasien ini ke dalam field transcript, lalu lakukan triase berpagar klinis.',
      `Konteks catatan lokal: jumlah penggunaan obat ekstra (rescue dose) dalam 24 jam terakhir = ${req.rescueCount24h} kali (jika >= 3 kali tanpa tanda RED, minimal set urgency_level = "YELLOW").`,
    ].join('\n'),
  });

  const ai = new GoogleGenAI({ apiKey });

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error('GEMINI_TIMEOUT'));
    }, timeoutMs);
  });

  const primaryModel = getActiveGeminiModel();
  const runModelCall = (targetModel: string) =>
    ai.interactions.create({
      model: targetModel,
      system_instruction: CLINICAL_SYSTEM_INSTRUCTION,
      store: false,
      input: parts,
      generation_config: {
        thinking_level: pickFastThinkingLevel(targetModel),
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: TRIAGE_JSON_SCHEMA,
      },
    });

  try {
    let interaction;
    try {
      interaction = await Promise.race([runModelCall(primaryModel), timeoutPromise]);
    } catch (primaryErr) {
      const status = (primaryErr as { status?: number })?.status;
      const canFallback =
        primaryModel !== FALLBACK_GEMINI_MODEL && (status === 404 || status === 400);
      if (!canFallback) throw primaryErr;
      interaction = await Promise.race([runModelCall(FALLBACK_GEMINI_MODEL), timeoutPromise]);
    }

    const rawJson = interaction.output_text;
    if (!rawJson) {
      throw new Error('EMPTY_AI_RESPONSE');
    }

    const parsed: unknown = JSON.parse(rawJson);
    const normalized = validateAndSanitizeAiOutput(
      parsed,
      req.text || 'Rekaman suara keluhan pasien',
      req.rescueCount24h
    );

    if (!normalized) {
      throw new Error('INVALID_AI_SCHEMA');
    }

    return normalized;
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}
