import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { MedicationSchedule } from '../types/clinical';

interface CompassSpeechPluginContract {
  listen(options?: {
    language?: string;
    prompt?: string;
  }): Promise<{ text: string; cancelled?: boolean }>;
}

const CompassSpeech = registerPlugin<CompassSpeechPluginContract>('CompassSpeech');

/**
 * Permanent GitHub Releases direct download URL for the latest auto-built Android APK.
 * Every push to `main` automatically rebuilds & updates this asset via GitHub Actions.
 */
export const ANDROID_APK_DOWNLOAD_URL =
  'https://github.com/vaustArp/COMPASS---Care-Orientation-Management-Practical-Advice-Support-Symptom-guidance/releases/latest/download/COMPASS-Android.apk';

const DEFAULT_PRODUCTION_API_ORIGIN = 'https://compass-care-orientation-management.vercel.app';
const ALARM_CHANNEL_ID = 'compass_med_alarm_ring_v2';
const ALARM_SOUND_FILE = 'compass_alarm_ring.wav';
const ALARM_ID_BASE = 10_000;
const TEST_ALARM_ID = 9_999;

export function isNativeCapacitorApp(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Resolves `/api/...` routes so they work seamlessly both on the Vercel web app
 * (relative path) and inside the installed Capacitor Android APK (absolute HTTPS origin).
 */
export function resolveApiUrl(path: string): string {
  if (!isNativeCapacitorApp()) return path;
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  const origin = (envBase || DEFAULT_PRODUCTION_API_ORIGIN).trim().replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${normalizedPath}`;
}

function stableNumericId(scheduleId: string, fallbackIndex: number): number {
  let hash = 0;
  for (let i = 0; i < scheduleId.length; i++) {
    hash = (hash * 31 + scheduleId.charCodeAt(i)) % 8_000;
  }
  return ALARM_ID_BASE + ((Math.abs(hash) + fallbackIndex) % 8_999);
}

function parseHourMinute(hhmm: string): { hour: number; minute: number } {
  const [hStr, mStr] = hhmm.split(':');
  const hour = Math.max(0, Math.min(23, Number.parseInt(hStr ?? '8', 10) || 0));
  const minute = Math.max(0, Math.min(59, Number.parseInt(mStr ?? '0', 10) || 0));
  return { hour, minute };
}

async function ensureAlarmChannelAndPermission(): Promise<{ granted: boolean; message?: string }> {
  // MainActivity.java pre-creates `compass_med_alarm_ring_v2` with AudioAttributes.USAGE_ALARM
  // and bundled `compass_alarm_ring.wav`. Only create via JS fallback if missing.
  try {
    const existing = await LocalNotifications.listChannels();
    const hasNativeAlarmChannel = existing.channels.some((ch) => ch.id === ALARM_CHANNEL_ID);
    if (!hasNativeAlarmChannel) {
      await LocalNotifications.createChannel({
        id: ALARM_CHANNEL_ID,
        name: 'Alarm Obat COMPASS (Dering Alarm)',
        description: 'Pengingat jadwal minum obat berbunyi keras di layar terkunci',
        importance: 5,
        visibility: 1,
        sound: ALARM_SOUND_FILE,
        vibration: true,
        lights: true,
        lightColor: '#0b6e99',
      });
    }
  } catch {
    // Channel creation is Android-only; safe to ignore on iOS
  }

  const current = await LocalNotifications.checkPermissions();
  if (current.display === 'granted') {
    return { granted: true };
  }

  const requested = await LocalNotifications.requestPermissions();
  if (requested.display === 'granted') {
    return { granted: true };
  }

  return {
    granted: false,
    message:
      'Izin notifikasi belum aktif. Aktifkan izin Notifikasi COMPASS di Pengaturan HP agar alarm bisa berbunyi.',
  };
}

export interface NativeAlarmSyncResult {
  ok: boolean;
  scheduledCount: number;
  message: string;
}

/**
 * Registers 100% offline, daily recurring native OS alarms directly in Android/iOS
 * via Capacitor LocalNotifications — no Google Calendar or .ics file required.
 */
export async function syncNativeMedicationAlarms(
  schedules: MedicationSchedule[],
  patientNickname: string
): Promise<NativeAlarmSyncResult> {
  if (!isNativeCapacitorApp()) {
    return {
      ok: false,
      scheduledCount: 0,
      message: 'Pasang aplikasi Android COMPASS (.apk) untuk mengaktifkan alarm layar terkunci.',
    };
  }

  const perm = await ensureAlarmChannelAndPermission();
  if (!perm.granted) {
    return {
      ok: false,
      scheduledCount: 0,
      message: perm.message ?? 'Izin notifikasi alarm belum diberikan.',
    };
  }

  // Clear previously registered COMPASS medication alarms to prevent stale duplicates
  try {
    const pending = await LocalNotifications.getPending();
    const compassIds = pending.notifications
      .filter((n) => n.id >= ALARM_ID_BASE && n.id < ALARM_ID_BASE + 10_000)
      .map((n) => ({ id: n.id }));
    if (compassIds.length > 0) {
      await LocalNotifications.cancel({ notifications: compassIds });
    }
  } catch {
    // Continue scheduling even if getPending fails on older OEM builds
  }

  const active = schedules.filter((s) => s.active_flag);
  if (active.length === 0) {
    return {
      ok: true,
      scheduledCount: 0,
      message: 'Belum ada jadwal obat aktif. Tambahkan jadwal obat di Jurnal terlebih dahulu.',
    };
  }

  const notifications = active.map((sched, idx) => {
    const { hour, minute } = parseHourMinute(sched.time_hhmm);
    return {
      id: stableNumericId(sched.schedule_id, idx),
      channelId: ALARM_CHANNEL_ID,
      sound: ALARM_SOUND_FILE,
      title: `Waktunya Obat (${sched.time_hhmm}) — ${patientNickname}`,
      body: `${sched.med_name} · ${sched.dose_label}`,
      schedule: {
        on: { hour, minute },
        repeats: true,
        allowWhileIdle: true,
      },
      extra: {
        schedule_id: sched.schedule_id,
      },
    };
  });

  await LocalNotifications.schedule({ notifications });

  return {
    ok: true,
    scheduledCount: notifications.length,
    message: `${notifications.length} alarm obat harian aktif langsung di HP (tetap bunyi saat layar terkunci & offline).`,
  };
}

/**
 * Schedules a 5-second test alarm so the caregiver can lock their phone screen
 * and immediately verify that native locked-screen alarms ring cleanly.
 */
export async function scheduleTestNativeAlarm5s(
  patientNickname: string
): Promise<{ ok: boolean; message: string }> {
  if (!isNativeCapacitorApp()) {
    return {
      ok: false,
      message: 'Uji alarm layar terkunci tersedia di aplikasi Android COMPASS (.apk).',
    };
  }

  const perm = await ensureAlarmChannelAndPermission();
  if (!perm.granted) {
    return {
      ok: false,
      message: perm.message ?? 'Izin notifikasi belum aktif.',
    };
  }

  const fireAt = new Date(Date.now() + 5_000);
  await LocalNotifications.schedule({
    notifications: [
      {
        id: TEST_ALARM_ID,
        channelId: ALARM_CHANNEL_ID,
        sound: ALARM_SOUND_FILE,
        title: `Uji Alarm COMPASS — ${patientNickname}`,
        body: 'Dering alarm obat COMPASS aktif! Pengingat tetap bunyi meski HP terkunci & offline.',
        schedule: {
          at: fireAt,
          allowWhileIdle: true,
        },
      },
    ],
  });

  return {
    ok: true,
    message: 'Uji alarm dijadwalkan 5 detik lagi — silakan kunci layar HP untuk mengetes bunyinya.',
  };
}

/**
 * Invokes Android's native Speech Recognizer (id-ID) via CompassSpeechPlugin
 * with automatic runtime RECORD_AUDIO permission prompting.
 */
export async function startNativeAndroidSpeech(): Promise<{
  ok: boolean;
  text?: string;
  cancelled?: boolean;
  error?: string;
}> {
  if (!isNativeCapacitorApp()) {
    return { ok: false, error: 'Bukan aplikasi Android.' };
  }
  try {
    const res = await CompassSpeech.listen({
      language: 'id-ID',
      prompt: 'Ceritakan keluhan pasien...',
    });
    return {
      ok: true,
      text: (res.text ?? '').trim(),
      cancelled: Boolean(res.cancelled),
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Izin mikrofon belum diberikan. Aktifkan izin Mikrofon COMPASS di Pengaturan HP.',
    };
  }
}
