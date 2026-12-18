import type { AccountRole, PatientProfile } from '../types/clinical';

export const CAREGIVER_ROSTER_STORAGE_KEY = 'compass_caregiver_roster_v1';
const MAX_ROSTER_ENTRIES = 8;

export interface CaregiverPreset {
  id: string;
  name: string;
  relationship: string;
  account_role: AccountRole;
  last_used_at: string;
}

export const RELATIONSHIP_PRESETS: string[] = [
  'Anak',
  'Adik',
  'Kakak',
  'Pasangan',
  'Saudara / Kerabat',
  'Perawat / Pendamping',
];

function cleanText(raw: string, maxLen = 40): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Parses formatted caregiver_name such as "Farros (Anak)" or "Ibu Siti (Mandiri)"
 * into clean name + relationship components.
 */
export function parseCaregiverDisplay(
  caregiverName: string,
  fallbackRelationship = ''
): { name: string; relationship: string } {
  const trimmed = cleanText(caregiverName || '', 60);
  const match = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (match) {
    return {
      name: cleanText(match[1]),
      relationship: cleanText(match[2]),
    };
  }
  return {
    name: trimmed || 'Pengguna',
    relationship: cleanText(fallbackRelationship || ''),
  };
}

/**
 * Formats caregiver name + relationship consistently with OnboardingScreen.
 */
export function formatCaregiverDisplay(
  name: string,
  relationship: string,
  role: AccountRole
): string {
  const safeName = cleanText(name) || 'Pengguna';
  if (role === 'patient_self') {
    return `${safeName} (Mandiri)`;
  }
  const safeRel = cleanText(relationship);
  return safeRel ? `${safeName} (${safeRel})` : safeName;
}

/**
 * Parses formatted patient nickname like "Ibu Siti (62 thn)" without duplicating age suffixes on re-save.
 */
export function parsePatientNickname(
  nickname: string,
  storedAge = ''
): { baseName: string; age: string } {
  const trimmed = cleanText(nickname || '', 60);
  const match = trimmed.match(/^(.+?)\s*\((\d{1,3})\s*thn\)\s*$/i);
  if (match) {
    return {
      baseName: cleanText(match[1]),
      age: match[2],
    };
  }
  const digitsAge = (storedAge || '').replace(/[^0-9]/g, '').slice(0, 3);
  return {
    baseName: trimmed || 'Pasien',
    age: digitsAge,
  };
}

export function formatPatientNickname(baseName: string, age: string): string {
  const safeName = cleanText(baseName) || 'Pasien';
  const cleanAge = age.trim().replace(/[^0-9]/g, '').slice(0, 3);
  return cleanAge ? `${safeName} (${cleanAge} thn)` : safeName;
}

function makePresetKey(name: string, relationship: string, role: AccountRole): string {
  return `${role}:${name.toLowerCase()}:${relationship.toLowerCase()}`;
}

function saveRawRoster(items: CaregiverPreset[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      CAREGIVER_ROSTER_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_ROSTER_ENTRIES))
    );
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function clearCaregiverRosterStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CAREGIVER_ROSTER_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Loads the quick-switch caregiver roster and ensures the currently active profile caregiver
 * is always included so users can switch back in 1 tap.
 */
export function loadCaregiverRoster(currentProfile?: PatientProfile): CaregiverPreset[] {
  let stored: CaregiverPreset[] = [];
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(CAREGIVER_ROSTER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          stored = parsed.filter(
            (item): item is CaregiverPreset =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as CaregiverPreset).id === 'string' &&
              typeof (item as CaregiverPreset).name === 'string' &&
              typeof (item as CaregiverPreset).relationship === 'string' &&
              ((item as CaregiverPreset).account_role === 'caregiver' ||
                (item as CaregiverPreset).account_role === 'patient_self')
          );
        }
      }
    } catch {
      stored = [];
    }
  }

  if (currentProfile && currentProfile.caregiver_name.trim()) {
    const parsed = parseCaregiverDisplay(
      currentProfile.caregiver_name,
      currentProfile.relationship
    );
    const role: AccountRole = currentProfile.account_role ?? 'caregiver';
    const rel =
      role === 'patient_self' ? 'Pasien Mandiri' : parsed.relationship || 'Pendamping';
    const currentKey = makePresetKey(parsed.name, rel, role);
    const exists = stored.some(
      (p) => makePresetKey(p.name, p.relationship, p.account_role) === currentKey
    );
    if (!exists && parsed.name.toLowerCase() !== 'pengguna') {
      const seeded: CaregiverPreset = {
        id: `cg-${Date.now().toString(36)}`,
        name: parsed.name,
        relationship: rel,
        account_role: role,
        last_used_at: currentProfile.updated_at || new Date().toISOString(),
      };
      stored = [seeded, ...stored].slice(0, MAX_ROSTER_ENTRIES);
      saveRawRoster(stored);
    }
  }

  return stored;
}

/**
 * Inserts or promotes a caregiver preset to the front of the quick-switch roster.
 */
export function upsertCaregiverPreset(input: {
  name: string;
  relationship: string;
  account_role: AccountRole;
}): CaregiverPreset[] {
  const safeName = cleanText(input.name);
  if (!safeName) return loadCaregiverRoster();

  const safeRel =
    input.account_role === 'patient_self'
      ? 'Pasien Mandiri'
      : cleanText(input.relationship) || 'Pendamping';
  const targetKey = makePresetKey(safeName, safeRel, input.account_role);

  const current = loadCaregiverRoster();
  const existing = current.find(
    (p) => makePresetKey(p.name, p.relationship, p.account_role) === targetKey
  );
  const filtered = current.filter(
    (p) => makePresetKey(p.name, p.relationship, p.account_role) !== targetKey
  );

  const nextEntry: CaregiverPreset = {
    id: existing?.id ?? `cg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: safeName,
    relationship: safeRel,
    account_role: input.account_role,
    last_used_at: new Date().toISOString(),
  };

  const nextList = [nextEntry, ...filtered].slice(0, MAX_ROSTER_ENTRIES);
  saveRawRoster(nextList);
  return nextList;
}

export function removeCaregiverPreset(id: string): CaregiverPreset[] {
  const current = loadCaregiverRoster();
  const nextList = current.filter((p) => p.id !== id);
  saveRawRoster(nextList);
  return nextList;
}
