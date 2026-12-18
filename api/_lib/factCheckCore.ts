/**
 * Shared Backend Core for COMPASS Hybrid AI Fact-Checker (/api/fact-check).
 * Uses Gemini 3.5 Flash-Lite (thinking_level: minimal) with strict palliative oncology guardrails.
 */
import { GoogleGenAI } from '@google/genai';
import {
  FALLBACK_GEMINI_MODEL,
  getActiveGeminiModel,
  pickFastThinkingLevel,
} from './triageCore.js';

export const MAX_FACT_QUERY_CHARS = 300;
export const MIN_FACT_QUERY_CHARS = 3;
export const FACT_CHECK_TIMEOUT_MS = 14_000;

export const VALID_FACT_BADGES = new Set([
  'FAKTA',
  'MITOS',
  'PERLU KONSULTASI DOKTER',
]);

export const FACT_CHECK_CAUTION_NOTE =
  'Ringkasan ini dihasilkan oleh Gemini AI sebagai orientasi edukasi klinis (bukan pengganti konsultasi dokter).';

export const FACT_CHECK_SYSTEM_INSTRUCTION = `Anda adalah Asisten Cek Fakta Edukasi Perawatan Paliatif & Onkologi Rumah (COMPASS) untuk keluarga pasien kanker di Indonesia.
ATURAN KLINIS MUTLAK (WAJIB DIPATUHI):
1. BUKAN DIAGNOSIS & BUKAN RESEP: DILARANG menegakkan diagnosis, meresepkan obat, atau menghitung/mengubah dosis obat/opioid/suplemen.
2. JANGAN HENTIKAN TERAPI MEDIS: DILARANG menyarankan penghentian kemoterapi, radioterapi, atau obat resep dokter demi pengobatan alternatif/herbal.
3. KLASIFIKASI STATUS YANG JUJUR:
   - "FAKTA": didukung konsensus medis onkologi/paliatif (WHO, NCCN, ESMO, Kemenkes RI).
   - "MITOS": klaim keliru atau berbahaya secara ilmiah (mis. gula wajib dihentikan total hingga pasien lemas, morfin selalu bikin kecanduan pada nyeri kanker, ramuan herbal menyembuhkan kanker tanpa terapi medis).
   - "PERLU KONSULTASI DOKTER": topik yang jawabannya bergantung kondisi individual pasien (mis. interaksi herbal/suplemen tertentu dengan obat kemoterapi spesifik, dosis nutrisi khusus dengan komorbid ginjal/diabetes).
4. BAHASA AWAM, RINGKAS & EMPATIK: Gunakan Bahasa Indonesia sehari-hari yang hangat, tenang, dan sangat mudah dipahami oleh orang tua atau keluarga awam. HINDARI istilah medis rumit (seperti sitokin, CYP450, farmakokinetik, hepatotoksik, peristaltik, dispnea, dll.) — jelaskan dengan kalimat sederhana yang langsung dimengerti.
5. SELALU sertakan langkah aman di rumah (safe_alternative) dan 1 kalimat pertanyaan siap-pakai untuk dokter (suggested_doctor_question).`;

export const FACT_CHECK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    status_badge: {
      type: 'string',
      enum: ['FAKTA', 'MITOS', 'PERLU KONSULTASI DOKTER'],
    },
    claim_text: { type: 'string' },
    summary: { type: 'string' },
    clinical_reason: { type: 'string' },
    safe_alternative: { type: 'string' },
    suggested_doctor_question: { type: 'string' },
  },
  required: [
    'status_badge',
    'claim_text',
    'summary',
    'clinical_reason',
    'safe_alternative',
    'suggested_doctor_question',
  ],
};

export interface ValidatedFactCheckRequest {
  query: string;
}

export type FactCheckValidationResult =
  | { ok: true; data: ValidatedFactCheckRequest }
  | { ok: false; status: number; error: string };

export function validateFactCheckRequestBody(body: unknown): FactCheckValidationResult {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Payload permintaan harus berupa objek JSON.' };
  }
  const raw = body as Record<string, unknown>;
  const query = typeof raw.query === 'string' ? raw.query.replace(/\s+/g, ' ').trim() : '';

  if (query.length < MIN_FACT_QUERY_CHARS) {
    return {
      ok: false,
      status: 400,
      error: 'Ketik minimal 3 karakter pertanyaan atau klaim yang ingin diperiksa.',
    };
  }
  if (query.length > MAX_FACT_QUERY_CHARS) {
    return {
      ok: false,
      status: 400,
      error: `Pertanyaan maksimal ${MAX_FACT_QUERY_CHARS} karakter.`,
    };
  }

  return { ok: true, data: { query } };
}

export interface NormalizedFactCheckPayload {
  status_badge: 'FAKTA' | 'MITOS' | 'PERLU KONSULTASI DOKTER';
  claim_text: string;
  summary: string;
  clinical_reason: string;
  safe_alternative: string;
  suggested_doctor_question: string;
  caution_note: string;
}

export function validateAndSanitizeFactCheckOutput(
  raw: unknown,
  originalQuery: string
): NormalizedFactCheckPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.status_badge !== 'string' || !VALID_FACT_BADGES.has(obj.status_badge)) {
    return null;
  }
  if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
    return null;
  }

  const statusBadge = obj.status_badge as NormalizedFactCheckPayload['status_badge'];
  const claimText =
    typeof obj.claim_text === 'string' && obj.claim_text.trim()
      ? obj.claim_text.trim()
      : originalQuery;
  const summary = obj.summary.trim();
  const clinicalReason =
    typeof obj.clinical_reason === 'string' && obj.clinical_reason.trim()
      ? obj.clinical_reason.trim()
      : 'Evaluasi ini merujuk pada prinsip keselamatan perawatan paliatif onkologi dan tetap perlu disesuaikan dengan kondisi klinis pasien.';

  let safeAlternative =
    typeof obj.safe_alternative === 'string' && obj.safe_alternative.trim()
      ? obj.safe_alternative.trim()
      : 'Diskusikan klaim ini dengan dokter onkologi atau tim paliatif sebelum mengubah pola makan, herbal, atau jadwal obat pasien.';

  if (!/(dokter|medis|paliatif|resep)/i.test(safeAlternative)) {
    safeAlternative = `${safeAlternative} Selalu konfirmasikan terlebih dahulu dengan dokter/tim paliatif sebelum mengubah obat atau terapi rutin.`;
  }

  const suggestedQuestion =
    typeof obj.suggested_doctor_question === 'string' && obj.suggested_doctor_question.trim()
      ? obj.suggested_doctor_question.trim()
      : `Dok, mohon penjelasan medis mengenai keamanan dan kebenaran informasi: "${originalQuery}" untuk kondisi pasien saat ini.`;

  return {
    status_badge: statusBadge,
    claim_text: claimText,
    summary,
    clinical_reason: clinicalReason,
    safe_alternative: safeAlternative,
    suggested_doctor_question: suggestedQuestion,
    caution_note: FACT_CHECK_CAUTION_NOTE,
  };
}

export async function invokeGeminiFactCheck(
  apiKey: string,
  req: ValidatedFactCheckRequest,
  timeoutMs = FACT_CHECK_TIMEOUT_MS
): Promise<NormalizedFactCheckPayload> {
  const ai = new GoogleGenAI({ apiKey });

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error('GEMINI_TIMEOUT'));
    }, timeoutMs);
  });

  const promptText = `Periksa klaim atau pertanyaan perawatan paliatif/kanker berikut dari keluarga pasien di Indonesia:\n"${req.query}"\n\nBerikan jawaban terstruktur yang aman secara klinis, ringkas, empatik, dan mudah dipahami.`;

  const primaryModel = getActiveGeminiModel();
  const runModelCall = (targetModel: string) =>
    ai.interactions.create({
      model: targetModel,
      system_instruction: FACT_CHECK_SYSTEM_INSTRUCTION,
      store: false,
      input: [{ type: 'text', text: promptText }],
      generation_config: {
        thinking_level: pickFastThinkingLevel(targetModel),
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: FACT_CHECK_JSON_SCHEMA,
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
    const normalized = validateAndSanitizeFactCheckOutput(parsed, req.query);
    if (!normalized) {
      throw new Error('INVALID_AI_SCHEMA');
    }

    return normalized;
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}
