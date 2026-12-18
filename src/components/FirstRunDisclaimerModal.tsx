import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface FirstRunDisclaimerModalProps {
  isOpen: boolean;
  onAccept: () => void;
}

export const FirstRunDisclaimerModal: React.FC<FirstRunDisclaimerModalProps> = ({
  isOpen,
  onAccept,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Persetujuan Pagar Keamanan Klinis & Prototipe Uji Internal"
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-xs overscroll-contain"
    >
      <div className="compass-surface pb-safe-sheet sheet-scroll max-h-[90dvh] w-full max-w-[430px] rounded-t-[26px] px-5 pt-3.5 shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-600" />

        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EFF7FF] px-3 py-1 text-[11px] font-bold text-[#0b6e99] border border-[#D8ECFF] dark:bg-sky-950/60 dark:border-sky-800 dark:text-sky-200">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Prototipe Uji Internal · Pra-Validasi Klinis</span>
        </div>

        <h2 className="mt-2.5 text-base font-extrabold compass-ink">
          Selamat Datang di COMPASS
        </h2>
        <p className="mt-1 text-xs leading-relaxed compass-ink-secondary">
          Aplikasi pendamping keluarga untuk pencatatan gejala harian dan orientasi perawatan paliatif di rumah. Sebelum memulai, mohon pahami 3 batas keamanan ini:
        </p>

        <ul className="mt-3 space-y-2 rounded-2xl border border-[#E6EEF6] bg-[#F8FAFD] p-3.5 text-xs leading-relaxed compass-ink dark:border-slate-700 dark:bg-slate-800/60">
          <li>
            <strong>1. Bukan Alat Diagnosis:</strong> COMPASS tidak menegakkan diagnosis medis baru dan tidak menggantikan penilaian dokter.
          </li>
          <li>
            <strong>2. Tanpa Hitung / Ubah Dosis:</strong> Jangan pernah menaikkan atau menggandakan dosis obat/opioid sendiri di luar etiket resep dokter.
          </li>
          <li>
            <strong>3. Darurat Langsung ke IGD / 119:</strong> Bila muncul tanda bahaya (sesak berat, bibir biru, penurunan kesadaran, kejang, demam pasca-kemo), segera menuju IGD.
          </li>
        </ul>

        <button
          type="button"
          onClick={onAccept}
          className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-[#0b6e99] px-4 py-3 text-xs font-extrabold text-white shadow-xs active:scale-[0.99]"
        >
          Saya Mengerti, Mulai Gunakan COMPASS
        </button>
      </div>
    </div>
  );
};
