import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Phone, X } from 'lucide-react';
import type { PatientProfile } from '../types/clinical';
import type { FullClinicalAnalytics } from '../services/analyticsEngine';
import {
  dismissAlertForToday,
  evaluateEscalationAlerts,
  isAlertDismissed,
  type EscalationAlert,
} from '../services/escalationAlerts';
import { getLocalDateKey } from '../utils/dateUtils';
import { sanitizePhoneForTel } from '../utils/idUtils';

interface EscalationAlertCardProps {
  analytics: FullClinicalAnalytics;
  profile: PatientProfile;
  onNavigateToBrief: () => void;
}

const MAX_VISIBLE_ALERTS = 3;

/**
 * Kontak pertama yang BUKAN 119 (mis. dokter / tim paliatif) untuk tombol "Hubungi".
 * Nomor dibersihkan agar aman dipakai pada tautan tel:.
 */
function pickTeamContact(profile: PatientProfile): { label: string; tel: string } | null {
  const contact = (profile.emergency_contacts ?? []).find((c) => {
    const digits = (c.phone ?? '').replace(/\D/g, '');
    return digits.length > 0 && digits !== '119';
  });
  if (!contact) return null;
  const tel = sanitizePhoneForTel(contact.phone);
  if (!tel) return null;
  return { label: contact.role || contact.name || 'Tim Perawatan', tel };
}

export const EscalationAlertCard: React.FC<EscalationAlertCardProps> = ({
  analytics,
  profile,
  onNavigateToBrief,
}) => {
  // Hanya untuk memicu render ulang setelah "Tutup hari ini" ditekan
  const [, setDismissTick] = useState(0);

  const todayKey = getLocalDateKey(new Date());
  const allAlerts = useMemo(() => evaluateEscalationAlerts(analytics), [analytics]);

  // Penyaringan murah, dihitung ulang tiap render agar status "ditutup" selalu terbaru
  const visibleAlerts = allAlerts
    .filter((a) => !isAlertDismissed(a, todayKey))
    .slice(0, MAX_VISIBLE_ALERTS);

  if (visibleAlerts.length === 0) return null;

  const teamContact = pickTeamContact(profile);
  const hasUrgent = visibleAlerts.some((a) => a.severity === 'URGENT');

  const handleDismiss = (alert: EscalationAlert) => {
    dismissAlertForToday(alert, todayKey);
    setDismissTick((n) => n + 1);
  };

  return (
    <section aria-label="Peringatan eskalasi perawatan" className="space-y-2.5">
      {visibleAlerts.map((alert) => {
        const urgent = alert.severity === 'URGENT';
        return (
          <div
            key={`${alert.id}:${alert.severity}`}
            role="region"
            aria-label={alert.title}
            className={`rounded-[20px] border p-3.5 ${
              urgent
                ? 'border-[#FECDD3] bg-[#FFF5F6] text-slate-900 dark:border-rose-800/80 dark:bg-rose-950/55 dark:text-rose-100'
                : 'border-[#FDE68A] bg-[#FFFBEB] text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-100'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  urgent
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/80 dark:text-rose-200'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/70 dark:text-amber-200'
                }`}
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      urgent ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
                    }`}
                  >
                    {urgent ? 'Segera Hubungi Tim' : 'Perlu Perhatian'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDismiss(alert)}
                    aria-label={`Tutup peringatan ${alert.title} untuk hari ini`}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg px-1.5 text-[10px] font-semibold opacity-70 active:scale-95"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    Tutup hari ini
                  </button>
                </div>

                <p className="mt-1.5 text-xs font-extrabold">{alert.title}</p>
                <p className="mt-0.5 text-[11px] leading-snug opacity-90">{alert.detail}</p>

                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {teamContact ? (
                    <a
                      href={`tel:${teamContact.tel}`}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white active:scale-[0.98] ${
                        urgent ? 'bg-rose-600' : 'bg-[#0b6e99]'
                      }`}
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="truncate">Hubungi {teamContact.label}</span>
                    </a>
                  ) : (
                    <span className="flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[10px] leading-tight text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      Tambahkan kontak dokter di Pengaturan
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onNavigateToBrief}
                    className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Ringkasan Dokter
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      <p className="px-1 text-[10px] leading-snug compass-ink-secondary">
        Ini saran otomatis dari catatan Anda, bukan diagnosis.
        {hasUrgent && ' Jika sesak berat atau nyeri tidak tertahankan, hubungi 119.'}
      </p>
    </section>
  );
};
