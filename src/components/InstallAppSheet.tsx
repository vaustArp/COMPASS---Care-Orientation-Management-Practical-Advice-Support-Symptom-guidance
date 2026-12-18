import React, { useEffect } from 'react';
import { BellRing, CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { ANDROID_APK_DOWNLOAD_URL } from '../services/nativeAlarm';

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
  isNativeApp?: boolean;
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
  isNativeApp = false,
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
      <div className="compass-sheet-enter compass-surface pb-safe-sheet sheet-scroll max-h-[88dvh] w-full max-w-[430px] rounded-t-[28px] px-5 pt-3 shadow-2xl">
        <div className="sticky top-0 z-10 -mx-5 bg-[var(--bg-surface)] px-5 pb-3 pt-1">
          <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-600" />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/compass-logo-icon.png"
                alt="Ikon Aplikasi COMPASS"
                className="h-11 w-11 shrink-0 rounded-2xl shadow-xs"
              />
              <div>
                <h2 className="text-base font-extrabold compass-heading">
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

        {isNativeApp ? (
          <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs font-bold text-emerald-950">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>Aplikasi Android COMPASS sudah terpasang dengan Alarm Layar Terkunci Offline.</span>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {/* Primary Android Native APK Download Card */}
            <div
              className={`rounded-2xl border p-3.5 text-xs ${
                os !== 'ios'
                  ? 'border-[#0b6e99]/40 bg-[#F3F9FD] text-slate-900 dark:border-sky-700 dark:bg-sky-950/50 dark:text-slate-100'
                  : 'compass-subtle compass-ink'
              }`}
            >
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-[#0b6e99] dark:text-sky-300" />
                <p className="font-extrabold compass-heading">
                  Aplikasi Android (.apk) — Alarm Offline
                </p>
              </div>
              <p className="mt-1 text-[11.5px] leading-snug compass-ink-secondary">
                Alarm obat berbunyi langsung di HP meski layar terkunci dan tanpa internet.
              </p>

              <a
                href={ANDROID_APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0b6e99] px-4 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-[#08597d]"
              >
                <Download className="h-4 w-4" />
                Download Aplikasi Android (.apk)
              </a>

              <ol className="mt-2.5 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed compass-ink-secondary">
                <li>Ketuk tombol di atas untuk mengunduh <strong>COMPASS-Android.apk</strong>.</li>
                <li>Buka file yang terunduh, lalu izinkan pemasangan dari Chrome bila diminta.</li>
                <li>Ketuk <strong>Install</strong> — buka COMPASS &amp; aktifkan alarm obat 1 ketuk.</li>
              </ol>
            </div>

            {deferredPrompt && !isStandalone && (
              <button
                type="button"
                onClick={onTriggerAndroidInstall}
                className="compass-subtle inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold compass-heading"
              >
                <BellRing className="h-3.5 w-3.5" />
                Atau Tambah Pintasan Web (Tanpa APK)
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
              <p className="font-extrabold compass-heading">
                Pengguna iPhone / iOS (Safari):
              </p>
              <ol className="mt-2 space-y-1.5 pl-4 list-decimal leading-relaxed">
                <li>
                  Ketuk ikon <strong>Bagikan (Share)</strong>{' '}
                  <Share className="inline h-3.5 w-3.5 text-sky-700" /> pada bilah bawah Safari.
                </li>
                <li>
                  Pilih <strong>&ldquo;Tambah ke Layar Utama&rdquo;</strong>{' '}
                  <PlusSquare className="inline h-3.5 w-3.5 text-sky-700" />, lalu ketuk{' '}
                  <strong>Tambah</strong>.
                </li>
              </ol>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
