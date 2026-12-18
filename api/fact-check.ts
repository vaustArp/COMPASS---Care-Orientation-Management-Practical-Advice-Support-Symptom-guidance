/**
 * Vercel Node.js Serverless Function for COMPASS Hybrid AI Fact-Checker (/api/fact-check).
 * - Uses GEMINI_API_KEY strictly on server-side (never exposed to browser).
 * - Enforces Supabase Bearer JWT verification + rate limiting.
 * - Uses ephemeral `store: false` and strict palliative clinical guardrails.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  checkRateLimit,
  extractClientIp,
  SlidingWindowRateLimiter,
  verifyTriageAuthHeader,
} from './_lib/triageCore.js';
import {
  invokeGeminiFactCheck,
  validateFactCheckRequestBody,
} from './_lib/factCheckCore.js';

const fallbackLimiter = new SlidingWindowRateLimiter(60_000, 20, 5_000);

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
      if (raw.length > 32_000) {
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

  const authCheck = await verifyTriageAuthHeader(req.headers.authorization);
  if (!authCheck.authorized) {
    sendJson(res, 401, {
      code: 'AUTH_REQUIRED',
      error: authCheck.error ?? 'Sesi akun diperlukan untuk Cek Fakta AI.',
    });
    return;
  }

  const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
  const rateLimitKey = authCheck.userId ? `fc:u:${authCheck.userId}` : `fc:ip:${clientIp}`;
  if (await checkRateLimit(rateLimitKey, fallbackLimiter, 60, 20)) {
    sendJson(res, 429, {
      code: 'RATE_LIMITED',
      error: 'Terlalu banyak pencarian AI dalam 1 menit. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    sendJson(res, 503, {
      code: 'API_KEY_MISSING',
      error: 'GEMINI_API_KEY belum aktif di server. Gunakan pustaka lokal atau Agenda Dokter.',
    });
    return;
  }

  let body: unknown;
  try {
    body = await parseRequestBody(req);
  } catch {
    sendJson(res, 400, { error: 'Format payload permintaan tidak valid.' });
    return;
  }

  const validation = validateFactCheckRequestBody(body);
  if (!validation.ok) {
    sendJson(res, validation.status, { error: validation.error });
    return;
  }

  try {
    const normalized = await invokeGeminiFactCheck(apiKey, validation.data);
    sendJson(res, 200, normalized);
  } catch (err) {
    const isTimeout = err instanceof Error && err.message === 'GEMINI_TIMEOUT';
    const upstreamStatus =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : undefined;
    console.error('[api/fact-check] Gemini call failed', {
      code: isTimeout ? 'GEMINI_TIMEOUT' : 'GEMINI_UPSTREAM_ERROR',
      upstreamStatus: upstreamStatus ?? null,
      errName: err instanceof Error ? err.name : 'UnknownError',
    });
    sendJson(res, isTimeout ? 504 : 502, {
      code: isTimeout ? 'GEMINI_TIMEOUT' : 'GEMINI_UPSTREAM_ERROR',
      upstreamStatus: upstreamStatus ?? null,
      error: isTimeout
        ? 'Layanan Cek Fakta AI sedang lambat merespons. Anda bisa langsung simpan pertanyaan ke Agenda Dokter.'
        : 'Layanan Cek Fakta AI sedang terkendala. Silakan coba lagi atau simpan ke Agenda Dokter.',
    });
  }
}
