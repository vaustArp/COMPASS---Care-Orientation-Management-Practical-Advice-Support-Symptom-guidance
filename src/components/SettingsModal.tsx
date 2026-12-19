import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { ContentManifest, PatientProfile } from '../types/clinical';
import { seedHistoricalSampleData } from '../db/database';
import {
  clearAllUserLogsLocalAndCloud,
  pushAllLocalDataToCloud,
  replaceCloudDataAfterBackupImport,
  updateProfileFieldsLocalAndCloud,
} from '../services/cloudSync';
import {
  exportEncryptedDatabase,
  importEncryptedDatabase,
} from '../services/cryptoBackup';
import { getLocalDateKey } from '../utils/dateUtils';

const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024; // 5 MB safety limit

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: PatientProfile;
  userEmail: string | null;
  schemaMissing: boolean;
  manifest: ContentManifest | null;
  onSignOut: () => void;
  onShowToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  profile,
  userEmail,
  schemaMissing,
  manifest,
  onSignOut,
  onShowToast,
}) => {
  const [nickname, setNickname] = useState(profile.nickname);
  const [caregiverName, setCaregiverName] = useState(profile.caregiver_name);

  const [exportPin, setExportPin] = useState('');
  const [importPin, setImportPin] = useState('');
  const [selectedBackupText, setSelectedBackupText] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [cryptoMessage, setCryptoMessage] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNickname(profile.nickname);
    setCaregiverName(profile.caregiver_name);
  }, [profile.nickname, profile.caregiver_name]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const todayKey = getLocalDateKey();
  const expiryDate = manifest?.review_expiry_date ?? '2027-11-30';
  const isClinicalExpired = todayKey > expiryDate;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProfileFieldsLocalAndCloud({
      nickname: nickname.trim() || 'Pasien',
      caregiver_name: caregiverName.trim() || 'Pengguna',
    });
    onShowToast('Profil pasien & pengurus tersimpan ke akun.');
  };

  const handleManualCloudSync = async () => {
    setIsSyncingCloud(true);
    try {
      const res = await pushAllLocalDataToCloud();
      if (res.schemaMissing) {
        onShowToast('Tabel Supabase belum dibuat. Jalankan supabase/schema.sql di SQL Editor.');
      } else if (res.ok) {
        onShowToast('Seluruh data berhasil disinkronkan ke database Cloud.');
      } else {
        onShowToast('Sedang offline — data tersimpan lokal & otomatis sinkron saat online.');
      }
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleExportEncrypted = async (e: React.FormEvent, preferNativeShare = false) => {
    e.preventDefault();
    setCryptoMessage(null);
    setIsBusy(true);
    try {
      const encryptedJson = await exportEncryptedDatabase(exportPin);
      const filename = `compass-backup-${todayKey}.teduh.enc.json`;
      const blob = new Blob([encryptedJson], { type: 'application/json' });

      if (preferNativeShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const fileObj = new File([blob], filename, { type: 'application/json' });
        if (navigator.canShare?.({ files: [fileObj] })) {
          try {
            await navigator.share({
              title: `Backup Terenkripsi COMPASS (${todayKey})`,
              text: 'File estafet jaga keluarga COMPASS (terenkripsi AES-GCM 256-bit).',
              files: [fileObj],
            });
            setCryptoMessage({
              type: 'ok',
              text: 'Backup terenkripsi berhasil dibagikan melalui menu Share HP Anda.',
            });
            setExportPin('');
            return;
          } catch {
            // Fall through to standard download
          }
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setCryptoMessage({
        type: 'ok',
        text: 'Backup terenkripsi AES-GCM 256-bit berhasil disimpan ke HP (.teduh.enc.json).',
      });
      setExportPin('');
    } catch (err) {
      setCryptoMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengekspor backup.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setSelectedBackupText(null);
      setSelectedFileName('');
      setCryptoMessage({
        type: 'err',
        text: 'Ukuran file backup melebihi batas 5 MB. Pilih file .teduh.enc.json yang valid.',
      });
      return;
    }
    setSelectedFileName(file.name);
    const text = await file.text();
    setSelectedBackupText(text);
    setCryptoMessage(null);
  };

  const handleImportEncrypted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBackupText) {
      setCryptoMessage({
        type: 'err',
        text: 'Pilih file .teduh.enc.json terlebih dahulu.',
      });
      return;
    }
    setCryptoMessage(null);
    setIsBusy(true);
    try {
      const res = await importEncryptedDatabase(selectedBackupText, importPin);
      await replaceCloudDataAfterBackupImport();
      setCryptoMessage({
        type: 'ok',
        text: `Data berhasil dipulihkan & disinkronkan (${res.restoredCounts.esas_logs} log ESAS-R, ${res.restoredCounts.med_schedules} jadwal obat).`,
      });
      setImportPin('');
      onShowToast('Data dipulihkan dari backup terenkripsi.');
    } catch (err) {
      setCryptoMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mendekripsi backup.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleClearLogsOnly = async () => {
    const res = await clearAllUserLogsLocalAndCloud();
    setConfirmClearLogs(false);
    onShowToast(
      res.cloudCleared
        ? 'Seluruh catatan lokal dan cloud berhasil dibersihkan.'
        : 'Catatan lokal dibersihkan (penghapusan cloud akan disinkronkan saat online).'
    );
  };

  const handleSeed6DaysHistory = async () => {
    await seedHistoricalSampleData(false);
    await pushAllLocalDataToCloud();
    onShowToast('Riwayat contoh 6 hari lalu dimuat & disinkronkan.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Akun, Sinkronisasi Cloud, dan Backup"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="compass-backdrop-enter no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-xs overscroll-contain"
    >
      <div className="compass-sheet-enter compass-surface-elevated pb-safe-sheet sheet-scroll max-h-[88dvh] w-full max-w-[430px] rounded-t-[28px] px-4 pt-3 shadow-2xl">
        <div className="sticky top-0 z-10 -mx-4 bg-[var(--bg-surface-elevated)] px-4 pt-0.5">
          <div className="mx-auto mb-2.5 h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-600" />

          <div className="flex items-center justify-between border-b border-slate-200/70 pb-3">
            <h2 className="text-base font-extrabold compass-heading">
              Akun, Cloud Sync & Pengaturan
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela pengaturan"
              className="compass-subtle inline-flex min-h-11 min-w-11 items-center justify-center rounded-full compass-ink"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="mt-3.5 space-y-4">
          {/* 0. Cloud Account & Sync Card */}
          <div className="rounded-2xl border border-[#D8ECFF] bg-[#EFF7FF] p-3.5 dark:border-sky-800/60 dark:bg-sky-950/45">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#0b6e99] dark:text-sky-300">
                  <Cloud className="h-4 w-4 shrink-0" />
                  <span>Akun Cloud COMPASS</span>
                </p>
                <p className="mt-0.5 truncate text-xs font-semibold compass-ink">
                  {userEmail || 'Sesi Lokal'}
                </p>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 active:scale-95"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar
              </button>
            </div>

            {schemaMissing && (
              <p className="mt-2.5 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-950">
                {import.meta.env.DEV ? (
                  <>
                    <strong>Langkah Setup 1x (Dev):</strong> Buka Supabase Dashboard &rarr;{' '}
                    <strong>SQL Editor</strong> &rarr; jalankan isi file{' '}
                    <code>supabase/schema.sql</code> agar tabel penyimpanan cloud aktif.
                  </>
                ) : (
                  <>
                    <strong>Sinkronisasi Cloud Belum Aktif:</strong> Data Anda tetap tersimpan aman secara lokal di perangkat ini. Anda dapat membuat cadangan terenkripsi kapan saja di bawah.
                  </>
                )}
              </p>
            )}

            <button
              type="button"
              disabled={isSyncingCloud}
              onClick={handleManualCloudSync}
              className="compass-btn-ocean mt-2.5 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
              <span>{isSyncingCloud ? 'Menyinkronkan...' : 'Sinkronkan Data ke Cloud Sekarang'}</span>
            </button>
          </div>

          {/* 1. Patient & Caregiver Profile */}
          <form onSubmit={handleSaveProfile} className="compass-subtle space-y-3 rounded-2xl p-3.5">
            <h3 className="text-xs font-extrabold compass-ink">
              Profil Pasien ({profile.account_role === 'patient_self' ? 'Pasien Mandiri' : 'Didampingi Keluarga'})
            </h3>
            <div className="space-y-2.5">
              <div>
                <label htmlFor="prof-nick" className="block text-[11px] font-bold compass-ink">
                  Nama Panggilan & Usia Pasien
                </label>
                <input
                  id="prof-nick"
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="prof-cg" className="block text-[11px] font-bold compass-ink">
                  Nama Pengurus / Caregiver
                </label>
                <input
                  id="prof-cg"
                  type="text"
                  value={caregiverName}
                  onChange={(e) => setCaregiverName(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
                />
              </div>
            </div>

            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-xs font-semibold compass-ink">
              <input
                type="checkbox"
                checked={profile.notif_enabled}
                onChange={(e) =>
                  updateProfileFieldsLocalAndCloud({
                    notif_enabled: e.target.checked,
                  })
                }
                className="h-5 w-5 accent-[#0b6e99]"
              />
              <span>Aktifkan Lonceng Pengingat Jadwal Obat</span>
            </label>

            <button
              type="submit"
              className="compass-btn-ocean min-h-11 w-full rounded-[12px] px-4 py-2.5 text-xs font-extrabold text-white"
            >
              Simpan Perubahan Profil
            </button>
          </form>

          {/* 2. AES-GCM 256-bit Encrypted Backup & Restore */}
          <div className="compass-subtle space-y-3 rounded-2xl p-3.5">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 shrink-0 text-[#0b6e99]" />
              <h3 className="text-xs font-extrabold compass-ink">
                Backup Offline Terenkripsi (AES-GCM 256-bit)
              </h3>
            </div>
            <p className="text-xs compass-ink-secondary">
              Cadangan ekstra berbentuk file <code>.teduh.enc.json</code> ber-PIN untuk berbagi ke anggota keluarga lain saat offline.
            </p>

            {cryptoMessage && (
              <div
                role="alert"
                className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-semibold ${
                  cryptoMessage.type === 'ok'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-rose-300 bg-rose-50 text-rose-950'
                }`}
              >
                {cryptoMessage.type === 'ok' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                )}
                <span>{cryptoMessage.text}</span>
              </div>
            )}

            <form onSubmit={(e) => handleExportEncrypted(e, false)} className="space-y-2">
              <input
                type="password"
                minLength={6}
                required
                value={exportPin}
                onChange={(e) => setExportPin(e.target.value)}
                placeholder="Buat PIN Enkripsi (min. 6 karakter)"
                aria-label="PIN enkripsi untuk ekspor backup"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  disabled={isBusy}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0b6e99] px-3 py-2 text-xs font-extrabold text-white active:scale-[0.98]"
                >
                  <Download className="h-4 w-4" />
                  Unduh File
                </button>
                <button
                  type="button"
                  disabled={isBusy || exportPin.trim().length < 6}
                  onClick={(e) => handleExportEncrypted(e as unknown as React.FormEvent, true)}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#D8ECFF] bg-[#EFF7FF] px-3 py-2 text-xs font-extrabold text-[#0b6e99] active:scale-[0.98] disabled:opacity-50"
                >
                  <Share2 className="h-4 w-4" />
                  Kirim ke HP Lain
                </button>
              </div>
            </form>

            <form onSubmit={handleImportEncrypted} className="space-y-2 border-t border-slate-200/70 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Pilih File .teduh.enc.json
                </button>
                <span className="truncate text-xs compass-ink-muted">
                  {selectedFileName || 'Belum dipilih'}
                </span>
              </div>

              <input
                type="password"
                minLength={6}
                required
                value={importPin}
                onChange={(e) => setImportPin(e.target.value)}
                placeholder="Masukkan PIN Dekripsi"
                aria-label="PIN dekripsi untuk impor backup"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
              />
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white active:scale-[0.98]"
              >
                <Upload className="h-4 w-4" />
                Pulihkan Data
              </button>
            </form>
          </div>

          {/* 3. Manajemen Data & Dev Seeder */}
          <div className="compass-subtle space-y-2.5 rounded-2xl p-3.5">
            <h3 className="text-xs font-extrabold compass-ink">Manajemen Data Perawatan</h3>
            {confirmClearLogs ? (
              <div className="compass-panel-reveal rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950">
                <p className="font-bold">
                  Yakin ingin menghapus seluruh log ESAS-R, jadwal obat, sesi triase, dan agenda?
                </p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  Tindakan ini tidak dapat dibatalkan. Buat backup terenkripsi dulu bila masih diperlukan.
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleClearLogsOnly()}
                    className="min-h-10 rounded-xl bg-rose-600 px-3 py-2 text-xs font-extrabold text-white"
                  >
                    Ya, Hapus Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearLogs(false)}
                    className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : (
              <div className={`grid gap-2 ${import.meta.env.DEV ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {import.meta.env.DEV && (
                  <button
                    type="button"
                    onClick={handleSeed6DaysHistory}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#D8ECFF] bg-[#EFF7FF] px-2.5 py-2 text-xs font-bold text-[#0b6e99]"
                  >
                    <Database className="h-3.5 w-3.5 shrink-0" />
                    Contoh 6 Hari (Dev)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmClearLogs(true)}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-bold text-rose-800"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  Bersihkan Semua Catatan
                </button>
              </div>
            )}
          </div>

          {/* 4. Clinical Governance Footer */}
          <div
            className={`rounded-2xl border p-3.5 text-xs ${
              isClinicalExpired
                ? 'border-amber-400 bg-amber-50 text-amber-950'
                : 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
            }`}
          >
            <div className="flex items-center gap-2 font-extrabold">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Tata Kelola Konten Klinis</span>
            </div>
            <p className="mt-1">
              Versi: <strong>{manifest?.clinical_version ?? '2026.12-ID-PAL-v2'}</strong>
            </p>
            <p className="mt-0.5 text-[11px]">
              Penelaah: {manifest?.clinical_reviewer ?? 'Tim Konsensus Paliatif Onkologi COMPASS'}
            </p>
            <p className="mt-0.5 text-[11px]">
              Berlaku s/d: <strong>{expiryDate}</strong>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
