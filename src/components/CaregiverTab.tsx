import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Cloud,
  Compass,
  HeartHandshake,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AccountRole, PatientProfile } from '../types/clinical';
import {
  pushAllLocalDataToCloud,
  updateProfileFieldsLocalAndCloud,
} from '../services/cloudSync';
import { setDeviceGiverName } from '../services/handoffLog';
import {
  formatCaregiverDisplay,
  formatPatientNickname,
  loadCaregiverRoster,
  parseCaregiverDisplay,
  parsePatientNickname,
  RELATIONSHIP_PRESETS,
  removeCaregiverPreset,
  upsertCaregiverPreset,
  type CaregiverPreset,
} from '../services/caregiverRoster';

interface CaregiverTabProps {
  profile: PatientProfile;
  userEmail: string | null;
  isOnline: boolean;
  onToggleNightMode: () => void;
  onOpenSettings: () => void;
  onReplayTour?: () => void;
  onSignOut: () => void;
  onShowToast: (msg: string) => void;
}

export const CaregiverTab: React.FC<CaregiverTabProps> = ({
  profile,
  userEmail,
  isOnline,
  onToggleNightMode,
  onOpenSettings,
  onReplayTour,
  onSignOut,
  onShowToast,
}) => {
  const activeCaregiver = parseCaregiverDisplay(profile.caregiver_name, profile.relationship);
  const activePatient = parsePatientNickname(profile.nickname, profile.patient_age);

  const [roster, setRoster] = useState<CaregiverPreset[]>(() => loadCaregiverRoster(profile));

  // Form state: Ganti / Tambah Pengurus (Estafet Jaga)
  const [newCaregiverName, setNewCaregiverName] = useState(activeCaregiver.name);
  const [selectedRel, setSelectedRel] = useState(() => {
    if (profile.account_role === 'patient_self') return 'Anak';
    return RELATIONSHIP_PRESETS.includes(activeCaregiver.relationship)
      ? activeCaregiver.relationship
      : activeCaregiver.relationship
        ? 'Lainnya'
        : 'Anak';
  });
  const [customRel, setCustomRel] = useState(() =>
    profile.account_role !== 'patient_self' &&
    activeCaregiver.relationship &&
    !RELATIONSHIP_PRESETS.includes(activeCaregiver.relationship)
      ? activeCaregiver.relationship
      : ''
  );
  const [isSavingCaregiver, setIsSavingCaregiver] = useState(false);

  // Form state: Data Pasien & Peran Akun
  const [accountRole, setAccountRole] = useState<AccountRole>(profile.account_role ?? 'caregiver');
  const [patientBaseName, setPatientBaseName] = useState(activePatient.baseName);
  const [patientAge, setPatientAge] = useState(activePatient.age);
  const [isSavingPatient, setIsSavingPatient] = useState(false);

  // Utility states
  const [isSyncing, setIsSyncing] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    const cg = parseCaregiverDisplay(profile.caregiver_name, profile.relationship);
    const pat = parsePatientNickname(profile.nickname, profile.patient_age);
    setRoster(loadCaregiverRoster(profile));
    setNewCaregiverName(cg.name);
    setAccountRole(profile.account_role ?? 'caregiver');
    setPatientBaseName(pat.baseName);
    setPatientAge(pat.age);
    if (profile.account_role === 'caregiver' && cg.relationship) {
      if (RELATIONSHIP_PRESETS.includes(cg.relationship)) {
        setSelectedRel(cg.relationship);
        setCustomRel('');
      } else {
        setSelectedRel('Lainnya');
        setCustomRel(cg.relationship);
      }
    }
  }, [profile]);

  const applyCaregiverSwitch = async (params: {
    name: string;
    relationship: string;
    role: AccountRole;
  }) => {
    const formattedCaregiver = formatCaregiverDisplay(
      params.name,
      params.relationship,
      params.role
    );
    const cleanRel =
      params.role === 'patient_self'
        ? 'Pasien Mandiri'
        : params.relationship.trim() || 'Pendamping';

    await updateProfileFieldsLocalAndCloud({
      account_role: params.role,
      caregiver_name: formattedCaregiver,
      relationship: cleanRel,
    });
    // Selaraskan otomatis nama pemberi obat di kartu Serah-Terima Pendamping
    setDeviceGiverName(formattedCaregiver);
    const updatedRoster = upsertCaregiverPreset({
      name: params.name,
      relationship: cleanRel,
      account_role: params.role,
    });
    setRoster(updatedRoster);
    onShowToast(
      `Pengurus aktif diganti ke ${formattedCaregiver}. Pemberian obat berikutnya tercatat atas nama ini.`
    );
  };

  const handleQuickSwitchPreset = async (preset: CaregiverPreset) => {
    setIsSavingCaregiver(true);
    try {
      await applyCaregiverSwitch({
        name: preset.name,
        relationship: preset.relationship,
        role: preset.account_role,
      });
    } finally {
      setIsSavingCaregiver(false);
    }
  };

  const handleSubmitCaregiverChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCaregiverName.trim();
    if (!cleanName) {
      onShowToast('Isi nama pengurus yang sedang merawat terlebih dahulu.');
      return;
    }
    const finalRel =
      selectedRel === 'Lainnya' ? customRel.trim() || 'Pendamping' : selectedRel;

    setIsSavingCaregiver(true);
    try {
      await applyCaregiverSwitch({
        name: cleanName,
        relationship: finalRel,
        role: 'caregiver',
      });
    } finally {
      setIsSavingCaregiver(false);
    }
  };

  const handleRemovePreset = (id: string) => {
    setRoster(removeCaregiverPreset(id));
    onShowToast('Nama dihapus dari daftar ganti cepat.');
  };

  const handleSavePatientDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = patientBaseName.trim();
    if (!cleanName) {
      onShowToast('Nama panggilan pasien tidak boleh kosong.');
      return;
    }

    setIsSavingPatient(true);
    try {
      const cleanAge = patientAge.trim().replace(/[^0-9]/g, '').slice(0, 3);
      const nextNickname = formatPatientNickname(cleanName, cleanAge);

      if (accountRole === 'patient_self') {
        const selfCaregiverLabel = formatCaregiverDisplay(cleanName, 'Pasien Mandiri', 'patient_self');
        await updateProfileFieldsLocalAndCloud({
          account_role: 'patient_self',
          nickname: nextNickname,
          patient_age: cleanAge,
          relationship: 'Pasien Mandiri',
          caregiver_name: selfCaregiverLabel,
        });
        setDeviceGiverName(selfCaregiverLabel);
        setRoster(
          upsertCaregiverPreset({
            name: cleanName,
            relationship: 'Pasien Mandiri',
            account_role: 'patient_self',
          })
        );
      } else {
        const keepRel =
          profile.relationship && profile.relationship !== 'Pasien Mandiri'
            ? profile.relationship
            : 'Anak';
        const keepCgName =
          profile.account_role === 'patient_self'
            ? formatCaregiverDisplay(activeCaregiver.name, keepRel, 'caregiver')
            : profile.caregiver_name;
        await updateProfileFieldsLocalAndCloud({
          account_role: 'caregiver',
          nickname: nextNickname,
          patient_age: cleanAge,
          relationship: keepRel,
          caregiver_name: keepCgName,
        });
      }

      onShowToast(`Data pasien ${nextNickname} berhasil diperbarui & disinkronkan.`);
    } finally {
      setIsSavingPatient(false);
    }
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const res = await pushAllLocalDataToCloud();
      if (res.ok) {
        onShowToast('Seluruh profil & catatan perawatan tersinkron ke Cloud.');
      } else {
        onShowToast('Sedang offline — perubahan tersimpan aman di perangkat ini.');
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const isPresetActive = (preset: CaregiverPreset): boolean => {
    const formatted = formatCaregiverDisplay(
      preset.name,
      preset.relationship,
      preset.account_role
    );
    return (
      formatted.toLowerCase() === profile.caregiver_name.trim().toLowerCase() &&
      preset.account_role === profile.account_role
    );
  };

  return (
    <div className="space-y-4 pb-6">
      {/* 1. HERO ACTIVE CARE IDENTITY CARD */}
      <section
        aria-label="Identitas perawat dan pasien aktif"
        className="compass-wave-card relative overflow-hidden rounded-[26px] p-4.5"
      >
        <svg
          viewBox="0 0 400 120"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 -bottom-6 h-28 w-64 opacity-15"
        >
          <path
            d="M0 90C90 40 170 115 270 55C330 20 370 35 400 20V120H0V90Z"
            fill="white"
          />
        </svg>

        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/18 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-xs">
              <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
              {profile.account_role === 'patient_self'
                ? 'Mode Pasien Mandiri'
                : 'Mode Keluarga / Perawat'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold text-sky-100">
              <span
                className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-300' : 'bg-amber-300'}`}
                aria-hidden="true"
              />
              {isOnline ? 'Cloud Siap' : 'Mode Offline'}
            </span>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-white/14 p-3 backdrop-blur-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-100/90">
                Pengurus Aktif
              </p>
              <p className="mt-1 text-sm font-extrabold leading-snug text-white">
                {profile.caregiver_name}
              </p>
            </div>
            <div className="rounded-2xl bg-white/14 p-3 backdrop-blur-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-100/90">
                Pasien Dirawat
              </p>
              <p className="mt-1 text-sm font-extrabold leading-snug text-white">
                {profile.nickname}
              </p>
            </div>
          </div>

          <p className="mt-2.5 truncate text-[11px] text-sky-100/90">
            Akun: <strong className="text-white">{userEmail || 'Sesi Lokal Perangkat'}</strong>
          </p>
        </div>
      </section>

      {/* 2. GANTI PENGURUS / ESTAFET JAGA KELUARGA */}
      <section className="compass-surface rounded-[24px] p-4">
        <div className="flex items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#D8ECFF] bg-[#EFF7FF] text-[#0b6e99] dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-extrabold compass-ink">
              Ganti Perawat / Estafet Jaga
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed compass-ink-secondary">
              Tukar pengurus aktif saat giliran jaga berubah. Riwayat gejala & obat sebelumnya tetap aman; obat berikutnya tercatat atas nama pengurus baru.
            </p>
          </div>
        </div>

        {/* Quick-Switch Caregiver Roster */}
        {roster.length > 0 && (
          <div className="mt-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wide compass-ink-muted">
              Ganti Cepat (1 Ketuk)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {roster.map((preset) => {
                const active = isPresetActive(preset);
                return (
                  <div
                    key={preset.id}
                    className={`inline-flex items-center rounded-2xl border transition ${
                      active
                        ? 'border-[#0b6e99] bg-[#EFF7FF] text-[#0b6e99] dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-200'
                        : 'compass-subtle compass-ink'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isSavingCaregiver || active}
                      onClick={() => void handleQuickSwitchPreset(preset)}
                      className="inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-xs font-bold active:scale-[0.98] disabled:cursor-default"
                    >
                      {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      <span>
                        {preset.name}{' '}
                        <span className="font-medium opacity-80">({preset.relationship})</span>
                      </span>
                    </button>
                    {!active && (
                      <button
                        type="button"
                        onClick={() => handleRemovePreset(preset.id)}
                        aria-label={`Hapus ${preset.name} dari daftar cepat`}
                        className="inline-flex min-h-10 min-w-8 items-center justify-center pr-2 opacity-55 hover:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Form Ganti / Tambah Pengurus */}
        <form
          onSubmit={handleSubmitCaregiverChange}
          className="compass-subtle mt-4 space-y-3 rounded-2xl p-3.5"
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold compass-ink">
            <UserPlus className="h-4 w-4 text-[#0b6e99]" aria-hidden="true" />
            <span>Atur atau Tambah Pengurus Baru</span>
          </div>

          <div>
            <label htmlFor="cg-switch-name" className="block text-[11px] font-bold compass-ink">
              Nama Pengurus / Anggota Keluarga
            </label>
            <input
              id="cg-switch-name"
              type="text"
              required
              maxLength={35}
              value={newCaregiverName}
              onChange={(e) => setNewCaregiverName(e.target.value)}
              placeholder="Contoh: Marsinah atau Farros"
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
            />
          </div>

          <div>
            <span className="block text-[11px] font-bold compass-ink">
              Hubungan dengan Pasien
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {[...RELATIONSHIP_PRESETS, 'Lainnya'].map((rel) => (
                <button
                  key={rel}
                  type="button"
                  onClick={() => setSelectedRel(rel)}
                  className={`min-h-9 rounded-xl border px-3 py-1 text-xs font-bold transition active:scale-95 ${
                    selectedRel === rel
                      ? 'border-[#0b6e99] bg-[#0b6e99] text-white'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {rel}
                </button>
              ))}
            </div>

            {selectedRel === 'Lainnya' && (
              <input
                type="text"
                maxLength={25}
                value={customRel}
                onChange={(e) => setCustomRel(e.target.value)}
                placeholder="Tulis hubungan (mis. Menantu, Keponakan, Tetangga)"
                aria-label="Hubungan khusus dengan pasien"
                className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={isSavingCaregiver}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0b6e99] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-[0.99] disabled:opacity-60"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            <span>
              {isSavingCaregiver ? 'Menyimpan...' : 'Aktifkan Pengurus Ini Sekarang'}
            </span>
          </button>
        </form>
      </section>

      {/* 3. DATA PASIEN YANG DIRAWAT & PERAN AKUN */}
      <section className="compass-surface rounded-[24px] p-4">
        <div className="flex items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#D1F4E1] bg-[#EEFBF4] text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
            <UserCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-extrabold compass-ink">
              Data Pasien & Peran Akun
            </h2>
            <p className="mt-0.5 text-xs compass-ink-secondary">
              Perbarui nama panggilan, usia pasien, atau ganti mode pendampingan kapan saja.
            </p>
          </div>
        </div>

        <form onSubmit={handleSavePatientDetails} className="mt-3.5 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAccountRole('caregiver')}
              className={`min-h-11 rounded-2xl border px-3 py-2 text-xs font-bold transition active:scale-[0.98] ${
                accountRole === 'caregiver'
                  ? 'border-[#0b6e99] bg-[#EFF7FF] text-[#0b6e99] dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-200'
                  : 'compass-subtle compass-ink-secondary'
              }`}
            >
              Didampingi Keluarga
            </button>
            <button
              type="button"
              onClick={() => setAccountRole('patient_self')}
              className={`min-h-11 rounded-2xl border px-3 py-2 text-xs font-bold transition active:scale-[0.98] ${
                accountRole === 'patient_self'
                  ? 'border-emerald-600 bg-[#EEFBF4] text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'compass-subtle compass-ink-secondary'
              }`}
            >
              Pasien Mandiri
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label htmlFor="pat-edit-name" className="block text-[11px] font-bold compass-ink">
                Nama Panggilan Pasien
              </label>
              <input
                id="pat-edit-name"
                type="text"
                required
                maxLength={40}
                value={patientBaseName}
                onChange={(e) => setPatientBaseName(e.target.value)}
                placeholder="Contoh: Ibu Siti"
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="pat-edit-age" className="block text-[11px] font-bold compass-ink">
                Usia (Thn)
              </label>
              <input
                id="pat-edit-age"
                type="number"
                min={1}
                max={120}
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                placeholder="62"
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSavingPatient}
            className="min-h-11 w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-[0.99] disabled:opacity-60"
          >
            {isSavingPatient ? 'Menyimpan...' : 'Simpan Data Pasien'}
          </button>
        </form>
      </section>

      {/* 4. PREFERENSI, CLOUD SYNC, BACKUP & AKUN */}
      <section className="compass-surface space-y-2.5 rounded-[24px] p-4">
        <h2 className="text-sm font-extrabold compass-ink">
          Preferensi, Cadangan & Akun
        </h2>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleNightMode}
            className="compass-subtle inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold compass-ink active:scale-[0.98]"
          >
            {profile.dark_mode_2am ? (
              <>
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
                Mode Siang
              </>
            ) : (
              <>
                <Moon className="h-4 w-4 text-[#0b6e99]" aria-hidden="true" />
                Mode Malam 2 AM
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateProfileFieldsLocalAndCloud({
                notif_enabled: !profile.notif_enabled,
              }).then(() =>
                onShowToast(
                  !profile.notif_enabled
                    ? 'Lonceng pengingat jadwal obat diaktifkan.'
                    : 'Lonceng pengingat jadwal obat dimatikan.'
                )
              )
            }
            className="compass-subtle inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold compass-ink active:scale-[0.98]"
          >
            <Bell
              className={`h-4 w-4 ${profile.notif_enabled ? 'text-emerald-600' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            {profile.notif_enabled ? 'Pengingat: Aktif' : 'Pengingat: Mati'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void handleManualSync()}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#D8ECFF] bg-[#EFF7FF] px-3 py-2 text-xs font-bold text-[#0b6e99] active:scale-[0.98] disabled:opacity-60 dark:border-sky-800/60 dark:bg-sky-950/45 dark:text-sky-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isSyncing ? 'Menyinkronkan...' : 'Sinkron Cloud'}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="compass-subtle inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold compass-ink active:scale-[0.98]"
          >
            <Settings className="h-3.5 w-3.5 text-[#0b6e99]" aria-hidden="true" />
            Backup & Hapus Data
          </button>
        </div>

        {onReplayTour && (
          <button
            type="button"
            onClick={onReplayTour}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#D8ECFF] bg-[#F4F9FF] px-4 py-2 text-xs font-extrabold text-[#0b6e99] active:scale-[0.98] dark:border-sky-800/60 dark:bg-sky-950/45 dark:text-sky-200"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>Putar Ulang Panduan Cara Pakai Aplikasi</span>
          </button>
        )}

        <div className="border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
          {confirmLogout ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-950">
              <p className="font-bold">Keluar dari akun {userEmail || 'ini'}?</p>
              <p className="mt-0.5 text-[11px] opacity-85">
                Data Anda tetap aman di Cloud dan akan pulih kembali saat masuk lagi.
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-10 rounded-xl bg-rose-600 px-3 py-2 text-xs font-extrabold text-white"
                >
                  Ya, Keluar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                >
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2 text-xs font-bold text-rose-700 active:scale-[0.98] dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Keluar Akun ({userEmail ? userEmail.split('@')[0] : 'Sesi Lokal'})</span>
            </button>
          )}
        </div>

        <p className="flex items-center justify-center gap-1.5 pt-1 text-[11px] compass-ink-muted">
          <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Data terisolasi per akun · Otomatis tersinkron saat online</span>
        </p>
      </section>
    </div>
  );
};
