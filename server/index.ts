import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import {
  checkRateLimit,
  extractClientIp,
  GEMINI_MODEL,
  invokeGeminiTriage,
  SlidingWindowRateLimiter,
  validateTriageRequestBody,
  verifyTriageAuthHeader,
} from '../api/_lib/triageCore.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 8787);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'http://localhost:5173';
const fallbackLimiter = new SlidingWindowRateLimiter(60_000, 15, 5_000);

// Security Headers & Strict Origin CORS (Never wildcard '*')
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store');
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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Payload size strictly capped at 2MB to protect memory & enforce <1MB audio limit
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    model: GEMINI_MODEL,
    apiKeyConfigured: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here'
    ),
    ephemeralAudio: true,
    authEnforced: Boolean(
      process.env.REQUIRE_TRIAGE_AUTH !== 'false' &&
        (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) &&
        (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)
    ),
  });
});

app.post('/api/triage', async (req: Request, res: Response) => {
  const authCheck = await verifyTriageAuthHeader(req.headers.authorization);
  if (!authCheck.authorized) {
    res.status(401).json({
      error: authCheck.error ?? 'Autentikasi diperlukan. Beralih ke triase lokal.',
    });
    return;
  }

  const clientIp = extractClientIp(req.headers, req.ip || req.socket?.remoteAddress);
  const rateLimitKey = authCheck.userId ? `u:${authCheck.userId}` : `ip:${clientIp}`;
  if (await checkRateLimit(rateLimitKey, fallbackLimiter)) {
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

  const validation = validateTriageRequestBody(req.body);
  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error });
    return;
  }

  try {
    const normalized = await invokeGeminiTriage(apiKey, validation.data);
    res.status(200).json(normalized);
  } catch (err) {
    const isTimeout = err instanceof Error && err.message === 'GEMINI_TIMEOUT';
    // Never log or echo user medical payload / API key on error
    res.status(isTimeout ? 504 : 502).json({
      error: 'Layanan triase AI tidak merespons tepat waktu. Beralih ke triase lokal.',
    });
  }
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(
      `[COMPASS Proxy] Listening securely on http://localhost:${PORT} (Model: ${GEMINI_MODEL}, Ephemeral Audio: ON)`
    );
  });
}

export default app;
