import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  Download,
  X,
} from 'lucide-react';

import { APP_TOUR_STORAGE_KEY } from '../db/database';

export { APP_TOUR_STORAGE_KEY };

export interface TourStepDefinition {
  id: string;
  selector: string;
  title: string;
  description: string;
  isFixedTarget?: boolean;
  isInstallStep?: boolean;
}

export function buildAppTourSteps(isStandalone: boolean): TourStepDefinition[] {
  const steps: TourStepDefinition[] = [
    {
      id: 'symptoms',
      selector: '[data-tour="symptoms"]',
      title: 'Kalau Pasien Tiba-Tiba Mengeluh',
      description:
        'Ketuk salah satu tombol ini (Nyeri, Sesak, Mual, Gelisah, Demam) untuk panduan langkah tenang di rumah & cek tanda bahaya darurat—bisa dipakai walau tanpa internet.',
    },
    {
      id: 'nav-triage',
      selector: '[data-tour="nav-triage"]',
      title: 'Bisa Cerita Pakai Suara',
      description:
        'Tidak perlu repot mengetik. Buka menu Tanggap lalu ketuk tombol mikrofon untuk langsung menceritakan keluhan pasien dengan suara.',
      isFixedTarget: true,
    },
    {
      id: 'nav-journal',
      selector: '[data-tour="nav-journal"]',
      title: 'Catat Keluhan & Jadwal Obat',
      description:
        'Buka Jurnal untuk mencatat kondisi harian dan jam minum obat. Nanti otomatis menjadi ringkasan rapi untuk dibawa kontrol ke dokter.',
      isFixedTarget: true,
    },
    {
      id: 'search',
      selector: '[data-tour="search"]',
      title: 'Cek Mitos, Obat, atau Herbal',
      description:
        'Bingung soal pantangan makan, herbal, atau morfin? Ketik pertanyaan Anda di sini atau buka menu Pustaka untuk cek mana fakta medis dan mana mitos.',
    },
    {
      id: 'nav-caregiver',
      selector: '[data-tour="nav-caregiver"]',
      title: 'Ganti Perawat Saat Giliran Jaga',
      description:
        'Jika bergantian merawat dengan anggota keluarga lain, buka menu Perawat untuk mengganti pengurus aktif, ubah data pasien, atau memutar ulang panduan ini kapan saja.',
      isFixedTarget: true,
    },
  ];

  if (!isStandalone) {
    steps.push({
      id: 'install',
      selector: '[data-tour="install"]',
      title: 'Pasang COMPASS di Layar Utama HP',
      description:
        'Ketuk tombol Pasang ini agar ikon COMPASS ada di layar utama HP seperti aplikasi biasa—lebih mudah dibuka dan bisa mengaktifkan alarm obat saat HP terkunci.',
      isInstallStep: true,
    });
  }

  return steps;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface AppTourOverlayProps {
  isOpen: boolean;
  isStandalone: boolean;
  onComplete: () => void;
  onOpenInstallSheet?: () => void;
}

export const AppTourOverlay: React.FC<AppTourOverlayProps> = ({
  isOpen,
  isStandalone,
  onComplete,
  onOpenInstallSheet,
}) => {
  const steps = useMemo(() => buildAppTourSteps(isStandalone), [isStandalone]);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [cardHeight, setCardHeight] = useState<number>(280);
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const [viewportH, setViewportH] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 700
  );

  // Reset to first step whenever reopened
  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
    }
  }, [isOpen]);

  const currentStep = steps[Math.min(stepIndex, steps.length - 1)];

  const measureTarget = useCallback(() => {
    if (!isOpen || !currentStep) return;
    setViewportH(window.innerHeight);
    if (cardRef.current) {
      const h = Math.ceil(cardRef.current.getBoundingClientRect().height);
      if (h > 0) setCardHeight(h);
    }
    const el = document.querySelector(currentStep.selector);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      setRect(null);
      return;
    }
    const pad = currentStep.isFixedTarget ? 4 : 6;
    setRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: r.height + pad * 2,
    });
  }, [isOpen, currentStep]);

  useEffect(() => {
    if (!isOpen || !currentStep) return;

    const el = document.querySelector(currentStep.selector);
    if (el && !currentStep.isFixedTarget) {
      if (currentStep.id === 'install' || currentStep.id === 'search' || currentStep.id === 'symptoms') {
        window.scrollTo(0, 0);
      } else {
        el.scrollIntoView({ behavior: 'auto', block: 'center' });
      }
    }

    // Immediate measure + next-frame measure so spotlight & card height lock cleanly
    measureTarget();
    const rafId = window.requestAnimationFrame(measureTarget);
    const t1 = window.setTimeout(measureTarget, 120);

    const onViewportChange = () => measureTarget();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onComplete();
      }
    };

    window.addEventListener('scroll', onViewportChange, { passive: true });
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, currentStep, measureTarget, onComplete]);

  if (!isOpen || !currentStep) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  // Smart card placement: below spotlight when target is in top half, above when in bottom half
  const targetCenterY = rect ? rect.top + rect.height / 2 : viewportH * 0.5;
  const placeBelow = rect ? targetCenterY < viewportH * 0.48 : false;
  const safeMaxTop = Math.max(12, viewportH - cardHeight - 14);
  const safeMaxBottom = Math.max(12, viewportH - cardHeight - 14);

  const cardPositionStyle: React.CSSProperties = rect
    ? placeBelow
      ? {
          top: Math.min(safeMaxTop, Math.max(12, rect.top + rect.height + 12)),
        }
      : {
          bottom: Math.min(safeMaxBottom, Math.max(12, viewportH - rect.top + 12)),
        }
    : {
        top: '50%',
        transform: 'translate(-50%, -50%)',
      };

  const handleFinish = () => {
    window.scrollTo(0, 0);
    onComplete();
  };

  const handleOpenInstallFromTour = () => {
    window.scrollTo(0, 0);
    onComplete();
    onOpenInstallSheet?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Panduan penggunaan COMPASS langkah ${stepIndex + 1} dari ${steps.length}`}
      className="no-print fixed inset-0 z-[60]"
    >
      {/* Dimmed backdrop when no target rect is available */}
      {!rect && <div className="fixed inset-0 bg-slate-950/68 backdrop-blur-[1px]" />}

      {/* Glowing Spotlight Cutout around active target */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[20px] transition-all duration-200 ease-out"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            boxShadow:
              '0 0 0 9999px rgba(10, 20, 36, 0.70), 0 0 0 3px #38bdf8, 0 0 24px rgba(56, 189, 248, 0.45)',
          }}
        />
      )}

      {/* Non-scroll-locking interaction shield over background so stray taps don't click behind */}
      <div className="fixed inset-0 bg-transparent" aria-hidden="true" />

      {/* Coachmark Guide Card (Large readable text for all ages) */}
      <div
        ref={cardRef}
        className="compass-surface sheet-scroll fixed left-1/2 z-[62] max-h-[calc(100dvh-24px)] w-[calc(100%-1.75rem)] max-w-[396px] -translate-x-1/2 rounded-[26px] border-2 border-[#38bdf8]/70 p-4 shadow-2xl transition-all duration-200 ease-out"
        style={cardPositionStyle}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D8ECFF] bg-[#EFF7FF] px-3 py-1 text-[11px] font-extrabold text-[#0b6e99] dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            Langkah {stepIndex + 1} dari {steps.length}
          </span>

          <button
            type="button"
            onClick={handleFinish}
            aria-label="Lewati panduan penggunaan aplikasi"
            className="inline-flex min-h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-bold compass-ink-muted hover:text-slate-900 dark:hover:text-white"
          >
            <span>Lewati</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <h2 className="mt-3 text-[17px] font-extrabold leading-snug compass-heading">
          {currentStep.title}
        </h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed compass-ink-secondary">
          {currentStep.description}
        </p>

        {/* Progress Dots */}
        <div className="mt-3.5 flex items-center gap-1.5" aria-hidden="true">
          {steps.map((s, idx) => (
            <span
              key={s.id}
              className={`h-1.5 rounded-full transition-all ${
                idx === stepIndex
                  ? 'w-6 bg-[#0b6e99] dark:bg-sky-400'
                  : idx < stepIndex
                    ? 'w-2 bg-sky-400/80'
                    : 'w-2 bg-slate-300 dark:bg-slate-600'
              }`}
            />
          ))}
        </div>

        {/* Optional 1-tap shortcut on final Install step */}
        {currentStep.isInstallStep && onOpenInstallSheet && (
          <button
            type="button"
            onClick={handleOpenInstallFromTour}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#D8ECFF] bg-[#EFF7FF] px-4 py-2 text-xs font-extrabold text-[#0b6e99] active:scale-[0.99] dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Lihat Cara Pasang di HP Sekarang
          </button>
        )}

        {/* Primary Thumb-Friendly Controls */}
        <div className="mt-3.5 flex items-center gap-2">
          {!isFirst && (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="compass-subtle inline-flex min-h-12 items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold compass-ink active:scale-[0.98]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Kembali
            </button>
          )}

          {!isLast ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#0b6e99] px-4 py-2.5 text-sm font-extrabold text-white shadow-xs active:scale-[0.99]"
            >
              <span>Lanjut</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-xs active:scale-[0.99]"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Selesai, Mulai Pakai</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
