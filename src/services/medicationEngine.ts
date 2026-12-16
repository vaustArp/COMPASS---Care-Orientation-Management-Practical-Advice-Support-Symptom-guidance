import type {
  MedicationEvent,
  MedicationSchedule,
  MedRealtimeStatus,
} from '../types/clinical';
import { getMinutesSinceMidnight, parseHHMMToMinutes } from '../utils/dateUtils';

export const OVERDUE_GUARDRAIL_TEXT = 'Jangan menggandakan dosis sendiri';

export interface EvaluatedScheduleStatus {
  schedule: MedicationSchedule;
  status: MedRealtimeStatus;
  deltaMinutes: number;
  remainingSnoozeMinutes: number | null;
  takenAtIso: string | null;
  guardrailWarning: string | null;
}

/**
 * Real-time schedule status calculation per PRD Section 5.2:
 * ΔT = T_now - T_sched
 * - Taken today -> DONE
 * - snoozed_until > now -> SNOOZED (remaining minutes)
 * - ΔT > 30 -> OVERDUE_30 (+ mandatory Guardrail Warning: "Jangan menggandakan dosis sendiri")
 * - 0 <= ΔT <= 30 -> DUE
 * - -30 <= ΔT < 0 -> SOON
 * - Otherwise -> UPCOMING
 */
export function calculateScheduleStatus(
  schedule: MedicationSchedule,
  todayEvents: MedicationEvent[],
  nowDate: Date = new Date()
): EvaluatedScheduleStatus {
  const tNow = getMinutesSinceMidnight(nowDate);
  const tSched = parseHHMMToMinutes(schedule.time_hhmm);
  const deltaMinutes = tNow - tSched;

  const matchingEvents = todayEvents
    .filter((ev) => ev.med_type === 'scheduled' && ev.schedule_id === schedule.schedule_id)
    .sort((a, b) => (a.timestamp > b.timestamp ? -1 : 1));

  const takenEvent = matchingEvents.find((ev) => ev.status === 'taken');
  if (takenEvent) {
    return {
      schedule,
      status: 'DONE',
      deltaMinutes,
      remainingSnoozeMinutes: null,
      takenAtIso: takenEvent.timestamp,
      guardrailWarning: null,
    };
  }

  const latestEvent = matchingEvents[0];
  if (
    latestEvent &&
    latestEvent.status === 'snoozed' &&
    typeof latestEvent.snoozed_until === 'number' &&
    latestEvent.snoozed_until > nowDate.getTime()
  ) {
    const remainingMs = latestEvent.snoozed_until - nowDate.getTime();
    return {
      schedule,
      status: 'SNOOZED',
      deltaMinutes,
      remainingSnoozeMinutes: Math.max(1, Math.ceil(remainingMs / 60_000)),
      takenAtIso: null,
      guardrailWarning: null,
    };
  }

  if (deltaMinutes > 30) {
    return {
      schedule,
      status: 'OVERDUE_30',
      deltaMinutes,
      remainingSnoozeMinutes: null,
      takenAtIso: null,
      guardrailWarning: OVERDUE_GUARDRAIL_TEXT,
    };
  }

  if (deltaMinutes >= 0 && deltaMinutes <= 30) {
    return {
      schedule,
      status: 'DUE',
      deltaMinutes,
      remainingSnoozeMinutes: null,
      takenAtIso: null,
      guardrailWarning: null,
    };
  }

  if (deltaMinutes >= -30 && deltaMinutes < 0) {
    return {
      schedule,
      status: 'SOON',
      deltaMinutes,
      remainingSnoozeMinutes: null,
      takenAtIso: null,
      guardrailWarning: null,
    };
  }

  return {
    schedule,
    status: 'UPCOMING',
    deltaMinutes,
    remainingSnoozeMinutes: null,
    takenAtIso: null,
    guardrailWarning: null,
  };
}

/**
 * Synthesizes a soft, comforting sine-wave triad chime (C5 - E5 - G5) via Web Audio API.
 */
export function playSoftMedicationChime(): boolean {
  if (typeof window === 'undefined') return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
    const now = ctx.currentTime;

    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + index * 0.16);

      gain.gain.setValueAtTime(0.001, now + index * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.11, now + index * 0.16 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + index * 0.16 + 0.95);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + index * 0.16);
      osc.stop(now + index * 0.16 + 1.0);
    });
    return true;
  } catch {
    return false;
  }
}

export function triggerNativeMedicationNotification(medName: string, doseLabel: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(`Waktunya Obat: ${medName}`, {
        body: `${doseLabel} — Buka COMPASS untuk menandai diminum atau tunda 15 menit.`,
        icon: '/compass-icon.svg',
        tag: `compass-med-${medName}`,
      });
    } catch {
      // Ignore on browsers restricting direct Notification constructor in SW mode
    }
  }
}
