import type { MedicationSchedule } from '../types/clinical';

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatIcsLocalDateTime(date: Date, hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = String(Number.parseInt(hStr ?? '8', 10) || 0).padStart(2, '0');
  const m = String(Number.parseInt(mStr ?? '0', 10) || 0).padStart(2, '0');
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}T${h}${m}00`;
}

function formatIcsUtcStamp(date: Date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Generates an RFC 5545 iCalendar (.ics) string for all active medication schedules
 * with daily recurrence (RRULE:FREQ=DAILY) and dual native VALARM triggers (-10m & 0m).
 * Once imported into iOS Apple Calendar or Android Google Calendar, alarms ring natively
 * even when the smartphone is locked, browser is closed, and completely offline.
 */
export function buildMedicationCalendarIcs(
  schedules: MedicationSchedule[],
  patientNickname: string,
  baseDate: Date = new Date()
): string {
  const active = schedules.filter((s) => s.active_flag);
  if (active.length === 0) {
    throw new Error('Belum ada jadwal obat aktif untuk dipasang ke alarm kalender HP.');
  }

  const dtStamp = formatIcsUtcStamp(baseDate);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//COMPASS Paliatif//Medication Alarm ID//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`Jadwal Obat ${patientNickname}`)}`,
  ];

  for (const sched of active) {
    const dtStart = formatIcsLocalDateTime(baseDate, sched.time_hhmm);
    // 15-minute event window with proper midnight rollover (RFC 5545 compliant DTEND > DTSTART)
    const [hNum, mNum] = sched.time_hhmm.split(':').map((v) => Number.parseInt(v, 10) || 0);
    const endDate = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      hNum,
      mNum + 15,
      0,
      0
    );
    const endHH = String(endDate.getHours()).padStart(2, '0');
    const endMM = String(endDate.getMinutes()).padStart(2, '0');
    const dtEnd = formatIcsLocalDateTime(endDate, `${endHH}:${endMM}`);

    const summary = escapeIcsText(`Obat ${patientNickname}: ${sched.med_name}`);
    const description = escapeIcsText(
      `${sched.dose_label}. Peringatan COMPASS: Jangan menggandakan dosis sendiri bila terlewat > 30 menit.`
    );

    lines.push(
      'BEGIN:VEVENT',
      `UID:compass-${sched.schedule_id}@compass-paliatif.local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      'RRULE:FREQ=DAILY',
      `SUMMARY:${summary}`,
      `DESCRIPTION:${description}`,
      // Exact-time native locked-screen alarm
      'BEGIN:VALARM',
      'TRIGGER:PT0M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${summary}`,
      'END:VALARM',
      // 10-minute preparation reminder
      'BEGIN:VALARM',
      'TRIGGER:-PT10M',
      'ACTION:DISPLAY',
      `DESCRIPTION:10 menit lagi: ${summary}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * Triggers native iOS Safari / Android Chrome calendar import (.ics) so locked-screen
 * OS alarms are registered without storing any PII on external servers.
 */
export function downloadMedicationAlarmIcs(
  schedules: MedicationSchedule[],
  patientNickname: string
): void {
  const icsContent = buildMedicationCalendarIcs(schedules, patientNickname);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'compass-alarm-obat-harian.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}
