/**
 * Vercel Node.js Serverless Function for COMPASS Hybrid Triage Proxy (/api/triage).
 * - Protects GEMINI_API_KEY strictly in Vercel Environment Variables.
 * - Uses gemini-4-hydrogen with store: false (Zero-PII ephemeral audio & text processing).
 * - Enforces sliding-window IP rate limiting (15 req/min), strict MIME & payload validation, and clinical JSON schema.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';

const GEMINI_MODEL = 'gemini-4-hydrogen';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
]);

const rateLimitBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 15;

function isRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const recent = (rateLimitBuckets.get(ipKey) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateLimitBuckets.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  rateLimitBuckets.set(ipKey, recent);
  return false;
}

const CLINICAL_SYSTEM_INSTRUCTION = `Anda adalah Mesin Triase Pendamping Perawatan Paliatif Kanker di Rumah (COMPASS) untuk keluarga pasien di Indonesia.
ATURAN KLINIS MUTLAK (WAJIB DIPATUHI):
1. RED-FLAG-FIRST: Prioritaskan deteksi tanda bahaya darurat: nyeri dada tipikal, bibir/jari biru (sianosis), tidak mampu mengucapkan 2-3 kata per napas, SpO2 < 90%, penurunan kesadaran/pingsan, kelemahan mendadak kedua kaki atau inkontinensia akut, perut keras seperti papan, demam >= 38,0 C pada pasien sedang/baru kemoterapi (risiko neutropenia), menggigil hebat, muntah darah atau hitam seperti kopi, kejang, cedera kepala, atau gelisah berisiko melukai diri. Jika ADA satu saja Red Flag -> set urgency_level = "RED" dan langsung arahkan ke IGD / 119 TANPA menunda dengan pertanyaan lanjutan.
2. NO DIAGNOSIS: DILARANG menegakkan diagnosis penyakit atau komplikasi medis baru. Fokus hanya pada orientasi triase gejala dan langkah perawatan nyaman di rumah.
3. NO DOSAGE CALCULATION: DILARANG menghitung, menaikkan, menurunkan, atau menentukan dosis obat maupun titrasi morfin/opioid. Selalu rujuk ke "sesuai aturan pada etiket resep dokter".
4. NO OVERDOSE / DOUBLE-DOSE ADVICE: Selalu ingatkan "Jangan menggandakan dosis sendiri" dalam avoid_actions bila relevan dengan obat.
5. Gunakan Bahasa Indonesia yang tenang, empatik, ringkas, dan jelas bagi anggota keluarga yang sedang cemas.`;

const TRIAGE_JSON_SCHEMA = {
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

type VercelLikeReq = IncomingMessage & {
  body?: unknown;
};

type VercelLikeRes = ServerResponse & {
  status?: (code: number) => VercelLikeRes;
  json?: (payload: unknown) => void;
};

function sendJson(res: VercelLikeRes, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function parseRequestBody(req: VercelLikeReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body) as Record<string, unknown>;
  }

  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk: Buffer | string) => {
      raw += chunk.toString();
      if (raw.length > 2_100_000) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(req: VercelLikeReq, res: VercelLikeRes): Promise<void> {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Strict origin check: allow same-host Vercel deployments or explicit ALLOWED_ORIGIN
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  const configuredOrigin = process.env.ALLOWED_ORIGIN;
  const isSameHostOrigin = Boolean(origin && host && origin.endsWith(`://${host}`));

  if (origin && (origin === configuredOrigin || isSameHostOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const forwardedFor = req.headers['x-forwarded-for'];
  const clientIp = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : typeof forwardedFor === 'string'
      ? forwardedFor.split(',')[0].trim()
      : 'vercel-client';

  if (isRateLimited(clientIp)) {
    sendJson(res, 429, {
      error: 'Terlalu banyak permintaan dalam 1 menit. Sistem beralih ke mesin triase lokal.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    sendJson(res, 503, {
      error: 'GEMINI_API_KEY belum disetel di Vercel Environment Variables. Menggunakan triase lokal.',
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await parseRequestBody(req);
  } catch {
    sendJson(res, 400, { error: 'Format payload tidak valid atau melebihi batas 2 MB.' });
    return;
  }

  const text = typeof body.text === 'string' ? body.text.slice(0, 2000).trim() : '';
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
  const audioMimeType = typeof body.audioMimeType === 'string' ? body.audioMimeType : '';
  const rescueCount24h =
    typeof body.rescueCount24h === 'number' && Number.isFinite(body.rescueCount24h)
      ? Math.max(0, Math.min(50, Math.floor(body.rescueCount24h)))
      : 0;

  if (!text && !audioBase64) {
    sendJson(res, 400, { error: 'Input teks atau rekaman suara diperlukan.' });
    return;
  }

  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'audio'; data: string; mime_type: string }
  > = [];

  if (audioBase64) {
    if (audioBase64.length > 1_450_000) {
      sendJson(res, 413, { error: 'Ukuran audio melebihi batas 1 MB.' });
      return;
    }
    const baseMime = ALLOWED_AUDIO_MIMES.has(audioMimeType.toLowerCase())
      ? audioMimeType.split(';')[0]
      : 'audio/mp4';

    parts.push({
      type: 'audio',
      data: audioBase64,
      mime_type: baseMime,
    });
  }

  parts.push({
    type: 'text',
    text: [
      text
        ? `Keluhan yang disampaikan keluarga/pasien: "${text}".`
        : 'Transkripsikan rekaman suara keluhan keluarga pasien ini ke dalam field transcript, lalu lakukan triase berpagar klinis.',
      `Konteks catatan lokal: jumlah penggunaan obat ekstra (rescue dose) dalam 24 jam terakhir = ${rescueCount24h} kali (jika >= 3 kali tanpa tanda RED, minimal set urgency_level = "YELLOW").`,
    ].join('\n'),
  });

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: CLINICAL_SYSTEM_INSTRUCTION,
      store: false,
      input: parts,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: TRIAGE_JSON_SCHEMA,
      },
    });

    const rawJson = interaction.output_text;
    if (!rawJson) {
      sendJson(res, 502, { error: 'Respons kosong dari layanan AI.' });
      return;
    }

    sendJson(res, 200, JSON.parse(rawJson));
  } catch {
    sendJson(res, 502, {
      error: 'Layanan AI tidak merespons tepat waktu. Beralih ke triase lokal.',
    });
  }
}
