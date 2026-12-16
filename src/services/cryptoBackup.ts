import type {
  ConsultationNote,
  EsasLog,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
  TriageSession,
} from '../types/clinical';
import { db } from '../db/database';

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const LEGACY_PBKDF2_ITERATIONS = 100_000;
const MIN_PBKDF2_ITERATIONS = 100_000;
const MAX_PBKDF2_ITERATIONS = 2_000_000;

export interface EncryptedBackupEnvelope {
  version: 2;
  app: 'COMPASS_TEDUH_PALIATIF';
  exported_at: string;
  iterations?: number; // PBKDF2-HMAC-SHA256 iterations (default 600k for new exports, 100k legacy)
  salt: string; // Base64 16 bytes
  iv: string;   // Base64 12 bytes
  ciphertext: string; // Base64 AES-GCM 256-bit
}

export interface PlainBackupPayload {
  schema_version: 1;
  patient_profile: PatientProfile[];
  esas_logs: EsasLog[];
  med_schedules: MedicationSchedule[];
  med_events: MedicationEvent[];
  triage_sessions: TriageSession[];
  consultation_notes: ConsultationNote[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts an arbitrary backup payload object with AES-GCM 256-bit (PBKDF2 SHA-256, 600k iterations per OWASP).
 */
export async function encryptBackupPayload(
  payload: PlainBackupPayload,
  passphrase: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<EncryptedBackupEnvelope> {
  if (!passphrase || passphrase.trim().length < 6) {
    throw new Error('PIN atau kata sandi backup wajib minimal 6 karakter.');
  }

  const safeIterations = Math.max(
    MIN_PBKDF2_ITERATIONS,
    Math.min(MAX_PBKDF2_ITERATIONS, Math.floor(iterations))
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesGcmKey(passphrase, salt, safeIterations);

  const encoder = new TextEncoder();
  const encodedJson = encoder.encode(JSON.stringify(payload));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encodedJson
  );

  return {
    version: 2,
    app: 'COMPASS_TEDUH_PALIATIF',
    exported_at: new Date().toISOString(),
    iterations: safeIterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
  };
}

/**
 * Validates the decrypted JSON object strictly before overwriting IndexedDB.
 */
export function validateBackupSchema(data: unknown): data is PlainBackupPayload {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  if (candidate.schema_version !== 1) return false;

  const requiredArrays = [
    'patient_profile',
    'esas_logs',
    'med_schedules',
    'med_events',
    'triage_sessions',
    'consultation_notes',
  ];

  for (const field of requiredArrays) {
    if (!Array.isArray(candidate[field])) return false;
  }

  // Validate singleton profile structure if present
  const profiles = candidate.patient_profile as Array<Record<string, unknown>>;
  if (profiles.length > 0 && typeof profiles[0]?.nickname !== 'string') {
    return false;
  }

  return true;
}

/**
 * Decrypts and validates a .teduh.enc.json envelope.
 * Throws a user-friendly Indonesian message if PIN is wrong or file is tampered.
 */
export async function decryptBackupEnvelope(
  envelopeRaw: unknown,
  passphrase: string
): Promise<PlainBackupPayload> {
  if (!passphrase || passphrase.trim().length < 6) {
    throw new Error('Masukkan PIN / kata sandi minimal 6 karakter.');
  }

  if (!envelopeRaw || typeof envelopeRaw !== 'object') {
    throw new Error('Format file backup tidak dikenali. Gunakan file .teduh.enc.json yang valid.');
  }

  const env = envelopeRaw as Partial<EncryptedBackupEnvelope>;
  if (
    env.version !== 2 ||
    typeof env.salt !== 'string' ||
    typeof env.iv !== 'string' ||
    typeof env.ciphertext !== 'string'
  ) {
    throw new Error('Struktur file backup tidak sesuai versi 2 (.teduh.enc.json).');
  }

  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;

  try {
    salt = base64ToBytes(env.salt);
    iv = base64ToBytes(env.iv);
    ciphertext = base64ToBytes(env.ciphertext);
  } catch {
    throw new Error('File backup rusak (Base64 tidak valid).');
  }

  const envelopeIterations =
    typeof env.iterations === 'number' && Number.isFinite(env.iterations)
      ? Math.floor(env.iterations)
      : LEGACY_PBKDF2_ITERATIONS;

  if (envelopeIterations < MIN_PBKDF2_ITERATIONS || envelopeIterations > MAX_PBKDF2_ITERATIONS) {
    throw new Error('Parameter enkripsi pada file backup berada di luar batas keamanan.');
  }

  const key = await deriveAesGcmKey(passphrase, salt, envelopeIterations);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
  } catch {
    throw new Error(
      'PIN / kata sandi salah atau file backup telah berubah. Data di perangkat Anda tetap aman dan tidak ditimpa.'
    );
  }

  let parsed: unknown;
  try {
    const decoder = new TextDecoder();
    parsed = JSON.parse(decoder.decode(decryptedBuffer));
  } catch {
    throw new Error('Isi data hasil dekripsi tidak valid.');
  }

  if (!validateBackupSchema(parsed)) {
    throw new Error('Skema database pada file backup tidak lolos validasi keamanan.');
  }

  return parsed;
}

/**
 * Exports entire IndexedDB into an AES-GCM 256-bit encrypted JSON string.
 */
export async function exportEncryptedDatabase(passphrase: string): Promise<string> {
  const [
    patient_profile,
    esas_logs,
    med_schedules,
    med_events,
    triage_sessions,
    consultation_notes,
  ] = await Promise.all([
    db.patient_profile.toArray(),
    db.esas_logs.toArray(),
    db.med_schedules.toArray(),
    db.med_events.toArray(),
    db.triage_sessions.toArray(),
    db.consultation_notes.toArray(),
  ]);

  const payload: PlainBackupPayload = {
    schema_version: 1,
    patient_profile,
    esas_logs,
    med_schedules,
    med_events,
    triage_sessions,
    consultation_notes,
  };

  const envelope = await encryptBackupPayload(payload, passphrase);
  return JSON.stringify(envelope, null, 2);
}

/**
 * Decrypts, validates schema, and atomically restores IndexedDB tables.
 */
export async function importEncryptedDatabase(
  jsonText: string,
  passphrase: string
): Promise<{ restoredCounts: Record<string, number> }> {
  let rawEnvelope: unknown;
  try {
    rawEnvelope = JSON.parse(jsonText);
  } catch {
    throw new Error('File yang dipilih bukan JSON yang valid.');
  }

  const payload = await decryptBackupEnvelope(rawEnvelope, passphrase);

  await db.transaction(
    'rw',
    [
      db.patient_profile,
      db.esas_logs,
      db.med_schedules,
      db.med_events,
      db.triage_sessions,
      db.consultation_notes,
    ],
    async () => {
      await Promise.all([
        db.patient_profile.clear(),
        db.esas_logs.clear(),
        db.med_schedules.clear(),
        db.med_events.clear(),
        db.triage_sessions.clear(),
        db.consultation_notes.clear(),
      ]);

      if (payload.patient_profile.length > 0) {
        await db.patient_profile.bulkPut(payload.patient_profile);
      }
      if (payload.esas_logs.length > 0) {
        await db.esas_logs.bulkPut(payload.esas_logs);
      }
      if (payload.med_schedules.length > 0) {
        await db.med_schedules.bulkPut(payload.med_schedules);
      }
      if (payload.med_events.length > 0) {
        await db.med_events.bulkPut(payload.med_events);
      }
      if (payload.triage_sessions.length > 0) {
        await db.triage_sessions.bulkPut(payload.triage_sessions);
      }
      if (payload.consultation_notes.length > 0) {
        await db.consultation_notes.bulkPut(payload.consultation_notes);
      }
    }
  );

  return {
    restoredCounts: {
      esas_logs: payload.esas_logs.length,
      med_schedules: payload.med_schedules.length,
      med_events: payload.med_events.length,
      triage_sessions: payload.triage_sessions.length,
      consultation_notes: payload.consultation_notes.length,
    },
  };
}
