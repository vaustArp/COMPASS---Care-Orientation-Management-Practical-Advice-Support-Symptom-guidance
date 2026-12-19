import React from 'react';
import { BellRing, CheckCircle2, Clock } from 'lucide-react';
import type { MedicationSchedule } from '../types/clinical';

interface HeadsUpMedBannerProps {
  dueSchedule: MedicationSchedule | null;
  onMarkTaken: (schedule: MedicationSchedule) => void;
  onSnooze15m: (schedule: MedicationSchedule) => void;
  onDismiss: () => void;
}

export const HeadsUpMedBanner: React.FC<HeadsUpMedBannerProps> = ({
  dueSchedule,
  onMarkTaken,
  onSnooze15m,
  onDismiss,
}) => {
  if (!dueSchedule) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      className="compass-surface-elevated compass-banner-enter no-print fixed top-3 left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[406px] -translate-x-1/2 rounded-[16px] p-3.5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-gradient-to-br from-[#00a6f4] to-[#00bba7] text-white">
          <BellRing className="compass-bell-ring h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-full bg-[#dff2fe] px-2.5 py-0.5 text-[11px] font-bold text-[#024a70]">
              Waktunya Obat · {dueSchedule.time_hhmm}
            </span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup spanduk pengingat sementara"
              className="min-h-8 px-2 text-xs font-semibold compass-ink-muted"
            >
              Tutup
            </button>
          </div>
          <p className="mt-1 text-sm font-extrabold compass-ink">{dueSchedule.med_name}</p>
          <p className="text-xs compass-ink-secondary">{dueSchedule.dose_label}</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onMarkTaken(dueSchedule)}
              className="compass-btn-emerald inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[12px] px-3 py-2 text-xs font-extrabold text-white"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Diminum
            </button>
            <button
              type="button"
              onClick={() => onSnooze15m(dueSchedule)}
              className="compass-btn-ink inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[12px] bg-[#f1f5f9] px-3 py-2 text-xs font-bold text-[#1d293d]"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              Tunda 15m
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
