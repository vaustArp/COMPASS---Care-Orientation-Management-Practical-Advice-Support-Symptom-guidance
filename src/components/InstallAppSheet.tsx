import React, { useEffect } from 'react';
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallAppSheetProps {
  isOpen: boolean;
  onClose: () => void;
  deferredPrompt: BeforeInstallPromptEvent | null;
  onTriggerAndroidInstall: () => void;
  isStandalone: boolean;
}

function detectSmartphoneOS(): 'ios' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  if (/Android/i.test(ua)) {
    return 'android';
  }
  return 'other';
}

export const InstallAppSheet: React.FC<InstallAppSheetProps> = ({
  isOpen,
  onClose,
  deferredPrompt,
  onTriggerAndroidInstall,
  isStandalone,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const os = detectSmartphoneOS();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pasang Aplikasi COMPASS di Smartphone iOS & Android"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs overscroll-contain"
    >
      <div className="compass-surface pb-safe-sheet sheet-scroll max-h-[88dvh] w-full max-w-[430px] rounded-t-[28px] px-5 pt-3 shadow-2xl">
        <div className="sticky top-0 z-10 -mx-5 bg-[var(--bg-surface)] px-5 pb-3 pt-1">
          <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-600" />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-600 to-teal-500 text-white">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold compass-ink">
                  Pasang COMPASS di Layar Utama
                </h2>
                <p className="text-xs compass-ink-secondary">
                  Akses 1-ketuk penuh layar di iPhone (iOS) & Android
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panduan pasang aplikasi"
              className="compass-subtle inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full compass-ink"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {isStandalone ? (
          <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs font-bold text-emerald-950">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>COMPASS sudah berjalan dalam mode Aplikasi Smartphone Penuh (Standalone).</span>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {deferredPrompt && (
              <button
                type="button"
                onClick={onTriggerAndroidInstall}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-sky-700 px-4 py-3 text-sm font-extrabold text-white shadow-md hover:bg-sky-800"
              >
                <Download className="h-4 w-4" />
                Pasang Aplikasi Sekarang (Android / Chrome)
              </button>
            )}

            {/* iOS Safari Guide */}
            <div
              className={`rounded-2xl border p-3.5 text-xs ${
                os === 'ios'
                  ? 'border-sky-400 bg-sky-50/95 text-slate-900'
                  : 'compass-subtle compass-ink'
              }`}
            >
              <p className="font-extrabold">
                Pengguna iPhone / iOS (Safari):
              </p>
              <ol className="mt-2 space-y-1.5 pl-4 list-decimal leading-relaxed">
                <li>
                  Ketuk ikon <strong>Bagikan (Share)</strong>{' '}
                  <Share className="inline h-3.5 w-3.5 text-sky-700" /> pada bilah bawah Safari.
                </li>
                <li>
                  Gulir menu ke bawah lalu pilih{' '}
                  <strong>&ldquo;Tambah ke Layar Utama&rdquo; (Add to Home Screen)</strong>{' '}
                  <PlusSquare className="inline h-3.5 w-3.5 text-sky-700" />.
                </li>
                <li>
                  Ketuk <strong>Tambah</strong> di pojok kanan atas — ikon COMPASS siap dibuka tanpa koneksi internet.
                </li>
              </ol>
            </div>

            {/* Android Chrome Guide */}
            <div
              className={`rounded-2xl border p-3.5 text-xs ${
                os === 'android'
                  ? 'border-emerald-400 bg-emerald-50/95 text-slate-900'
                  : 'compass-subtle compass-ink'
              }`}
            >
              <p className="font-extrabold">
                Pengguna Android (Chrome / Edge):
              </p>
              <ol className="mt-2 space-y-1.5 pl-4 list-decimal leading-relaxed">
                <li>
                  Ketuk tombol <strong>Pasang Aplikasi</strong> di atas, atau buka menu titik tiga{' '}
                  <strong>(⋮)</strong> di kanan atas Chrome.
                </li>
                <li>
                  Pilih <strong>&ldquo;Instal aplikasi&rdquo;</strong> atau{' '}
                  <strong>&ldquo;Tambahkan ke layar utama&rdquo;</strong>.
                </li>
              </ol>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
