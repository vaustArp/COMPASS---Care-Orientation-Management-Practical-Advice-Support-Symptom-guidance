import type { TimeBlock } from '../types/clinical';

/**
 * Returns YYYY-MM-DD in the user's local timezone (indexed for Empty State checks).
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Classifies hour into 4 temporal blocks per PRD Section 6.3:
 * Pagi: 05:00–10:59 | Siang: 11:00–16:59 | Sore: 17:00–20:59 | Malam: 21:00–04:59
 */
export function getTimeBlock(date: Date = new Date()): TimeBlock {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 10) return 'Pagi';
  if (hour >= 11 && hour <= 16) return 'Siang';
  if (hour >= 17 && hour <= 20) return 'Sore';
  return 'Malam';
}

/**
 * Converts "HH:MM" to minutes since 00:00.
 */
export function parseHHMMToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number.parseInt(hStr ?? '0', 10);
  const m = Number.parseInt(mStr ?? '0', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

/**
 * Current local "HH:MM" string.
 */
export function getCurrentHHMM(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Returns minutes since 00:00 for a Date object.
 */
export function getMinutesSinceMidnight(date: Date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes();
}

/**
 * Formats ISO date string into readable Indonesian date/time.
 */
export function formatDateTimeID(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShortID(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function subtractDaysDateKey(daysAgo: number, baseDate: Date = new Date()): string {
  const copy = new Date(baseDate);
  copy.setDate(copy.getDate() - daysAgo);
  return getLocalDateKey(copy);
}
