import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 8787);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'http://localhost:5173';

// Note: Using gemini-4-hydrogen (substituting deprecated gemini-2.5-flash per current Gemini API spec)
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

// Security Headers & Strict Origin CORS (Never wildcard '*')
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'self' https://generativelanguage.googleapis.com; frame-ancestors 'none';"
  );

  const origin = req.headers.origin;
  if (origin && origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Payload size strictly capped at 2MB to protect memory & enforce <1MB audio limit
app.use(express.json({ limit: '2mb' }));

// Sliding-window in-memory Rate Limiter (Max 15 requests / minute / IP, zero PII logged)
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

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    model: GEMINI_MODEL,
    apiKeyConfigured: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here'
    ),
    ephemeralAudio: true,
  });
});

app.post('/api/triage', async (req: Request, res: Response) => {
  const clientIp = req.ip || 'local';
  if (isRateLimited(clientIp)) {
    res.status(429).json({
      error: 'Terlalu banyak permintaan dalam 1 menit. Sistem beralih ke mesin triase lokal.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    // Return 503 so frontend cleanly and immediately runs deterministic offline fallback
    res.status(503).json({
      error: 'GEMINI_API_KEY belum dikonfigurasi di server proxy. Menggunakan aturan lokal.',
    });
    return;
  }

  const { text, audioBase64, audioMimeType, rescueCount24h } = req.body ?? {};
  const cleanText = typeof text === 'string' ? text.slice(0, 2000).trim() : '';
  const safeRescueCount =
    typeof rescueCount24h === 'number' && Number.isFinite(rescueCount24h)
      ? Math.max(0, Math.min(50, Math.floor(rescueCount24h)))
      : 0;

  if (!cleanText && typeof audioBase64 !== 'string') {
    res.status(400).json({ error: 'Input teks atau rekaman suara diperlukan.' });
    return;
  }

  const contentParts: Array<
    | { type: 'text'; text: string }
    | { type: 'audio'; data: string; mime_type: string }
  > = [];

  if (typeof audioBase64 === 'string' && audioBase64.length > 0) {
    // Enforce < 1MB raw audio (~1.37MB Base64)
    if (audioBase64.length > 1_450_000) {
      res.status(413).json({ error: 'Ukuran audio melebihi batas 1 MB.' });
      return;
    }
    const baseMime =
      typeof audioMimeType === 'string' && ALLOWED_AUDIO_MIMES.has(audioMimeType.toLowerCase())
        ? audioMimeType.split(';')[0]
        : 'audio/webm';

    contentParts.push({
      type: 'audio',
      data: audioBase64,
      mime_type: baseMime,
    });
  }

  const contextPrompt = [
    cleanText
      ? `Keluhan yang disampaikan keluarga/pasien: "${cleanText}".`
      : 'Transkripsikan rekaman suara keluhan keluarga pasien ini ke dalam field transcript, lalu lakukan triase berpagar klinis.',
    `Konteks catatan lokal: jumlah penggunaan obat ekstra (rescue dose) dalam 24 jam terakhir = ${safeRescueCount} kali (jika >= 3 kali tanpa tanda RED, minimal set urgency_level = "YELLOW").`,
  ].join('\n');

  contentParts.push({
    type: 'text',
    text: contextPrompt,
  });

  try {
    const ai = new GoogleGenAI({ apiKey });

    // Ephemeral interaction: store: false ensures zero server retention of medical audio/text
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: CLINICAL_SYSTEM_INSTRUCTION,
      store: false,
      input: contentParts,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: TRIAGE_JSON_SCHEMA,
      },
    });

    const rawJson = interaction.output_text;
    if (!rawJson) {
      res.status(502).json({ error: 'Respons kosong dari layanan AI.' });
      return;
    }

    const parsed = JSON.parse(rawJson);
    res.status(200).json(parsed);
  } catch {
    // Never log or echo user medical payload / API key on error
    res.status(502).json({
      error: 'Layanan triase AI tidak merespons tepat waktu. Beralih ke triase lokal.',
    });
  }
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`[COMPASS Proxy] Listening securely on http://localhost:${PORT} (Model: ${GEMINI_MODEL}, Ephemeral Audio: ON)`);
  });
}

export default app;
