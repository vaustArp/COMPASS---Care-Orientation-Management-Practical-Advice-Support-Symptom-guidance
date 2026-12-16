/**
 * Generates collision-resistant IDs (UUID v4 where supported) for local & cloud tables.
 */
export function generateEntityId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

/**
 * Sanitizes phone numbers before injecting into `tel:` href attributes.
 */
export function sanitizePhoneForTel(rawPhone: string): string {
  return rawPhone.replace(/[^0-9+*#-]/g, '');
}

/**
 * Sanitizes Indonesian phone numbers for `https://wa.me/<digits>` links.
 */
export function sanitizePhoneForWhatsApp(rawPhone: string): string {
  return rawPhone.replace(/[^0-9]/g, '').replace(/^0/, '62');
}
