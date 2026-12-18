/**
 * Vercel Node.js Serverless Function for COMPASS Hybrid Triage Proxy (/api/triage).
 * - Protects GEMINI_API_KEY strictly in Vercel Environment Variables.
 * - Uses shared clinical core (`./_lib/triageCore`) with ephemeral `store: false`.
 * - Verifies Supabase Bearer JWT when Supabase is configured to prevent quota abuse.
 * - Supports Upstash Redis distributed rate limiting with bounded in-memory fallback.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  checkRateLimit,
  extractClientIp,
  invokeGeminiTriage,
  SlidingWindowRateLimiter,
  validateTriageRequestBody,
  verifyTriageAuthHeader,
} from './_lib/triageCore.js';

const fallbackLimiter = new SlidingWindowRateLimiter(60_000, 15, 5_000);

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

async function parseRequestBody(req: VercelLikeReq): Promise<unknown> {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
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
        resolve(raw ? JSON.parse(raw) : {});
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
  res.setHeader('Cache-Control', 'no-store');

  // Strict origin check: allow same-host Vercel deployments or explicit ALLOWED_ORIGIN
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  const configuredOrigin = process.env.ALLOWED_ORIGIN;
  const isSameHostOrigin = Boolean(origin && host && origin.endsWith(`://${host}`));
  const isNativeCapacitorOrigin =
    origin === 'https://localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'http://localhost';

  if (origin && (origin === configuredOrigin || isSameHostOrigin || isNativeCapacitorOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  // Verify authenticated user when Supabase Auth is configured
  const authCheck = await verifyTriageAuthHeader(req.headers.authorization);
  if (!authCheck.authorized) {
    sendJson(res, 401, {
      code: 'AUTH_REQUIRED',
      error: authCheck.error ?? 'Autentikasi diperlukan. Beralih ke triase lokal.',
    });
    return;
  }

  // Rate limit by authenticated userId when present, else by canonical client IP
  const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
  const rateLimitKey = authCheck.userId ? `u:${authCheck.userId}` : `ip:${clientIp}`;
  if (await checkRateLimit(rateLimitKey, fallbackLimiter)) {
    sendJson(res, 429, {
      code: 'RATE_LIMITED',
      error: 'Terlalu banyak permintaan dalam 1 menit. Sistem beralih ke mesin triase lokal.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    sendJson(res, 503, {
      code: 'API_KEY_MISSING',
      error: 'GEMINI_API_KEY belum disetel di Vercel Environment Variables. Menggunakan triase lokal.',
    });
    return;
  }

  let body: unknown;
  try {
    body = await parseRequestBody(req);
  } catch {
    sendJson(res, 400, { error: 'Format payload tidak valid atau melebihi batas 2 MB.' });
    return;
  }

  const validation = validateTriageRequestBody(body);
  if (!validation.ok) {
    sendJson(res, validation.status, { error: validation.error });
    return;
  }

  try {
    const normalized = await invokeGeminiTriage(apiKey, validation.data);
    sendJson(res, 200, normalized);
  } catch (err) {
    const isTimeout = err instanceof Error && err.message === 'GEMINI_TIMEOUT';
    const upstreamStatus =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : undefined;
    // Log strictly non-PII diagnostic metadata to Vercel Function Logs
    console.error('[api/triage] Gemini call failed', {
      code: isTimeout ? 'GEMINI_TIMEOUT' : 'GEMINI_UPSTREAM_ERROR',
      upstreamStatus: upstreamStatus ?? null,
      errName: err instanceof Error ? err.name : 'UnknownError',
    });
    sendJson(res, isTimeout ? 504 : 502, {
      code: isTimeout ? 'GEMINI_TIMEOUT' : 'GEMINI_UPSTREAM_ERROR',
      upstreamStatus: upstreamStatus ?? null,
      error: isTimeout
        ? 'Layanan AI tidak merespons tepat waktu. Beralih ke triase lokal.'
        : 'Layanan AI sedang terkendala saat memproses permintaan. Beralih ke triase lokal.',
    });
  }
}
