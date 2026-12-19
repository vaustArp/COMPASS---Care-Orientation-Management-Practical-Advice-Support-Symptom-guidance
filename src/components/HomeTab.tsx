import React, { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Clock,
  Moon,
  Plus,
  Search,
  Settings,
  Smartphone,
  Sun,
} from 'lucide-react';
import type {
  DetectedSymptomKey,
  MedicationSchedule,
  PatientProfile,
} from '../types/clinical';
import type { EvaluatedScheduleStatus } from '../services/medicationEngine';
import type { FullClinicalAnalytics } from '../services/analyticsEngine';
import { EscalationAlertCard } from './EscalationAlertCard';
import { HandoffCard } from './HandoffCard';
import {
  DuotoneBreathIcon,
  DuotoneCalmMindIcon,
  DuotoneDoctorBriefIcon,
  DuotoneFeverIcon,
  DuotoneJournalChartIcon,
  DuotoneNauseaIcon,
  DuotonePainIcon,
  DuotonePillClockIcon,
  DuotoneVoiceTriageIcon,
} from './DuotoneIcons';

interface HomeTabProps {
  profile: PatientProfile;
  isOnline: boolean;
  isStandalone: boolean;
  analytics: FullClinicalAnalytics;
  evaluatedSchedules: EvaluatedScheduleStatus[];
  onToggleNightMode: () => void;
  onOpenSettings: () => void;
  onOpenInstallSheet: () => void;
  onSyncCalendarAlarm: () => void;
  onNavigateToTriageVoice: () => void;
  onNavigateToTree: (treeId: DetectedSymptomKey) => void;
  onNavigateToEsasForm: () => void;
  onNavigateToMeds: () => void;
  onNavigateToBrief: () => void;
  onQuickSearchFact: (query: string) => void;
  onMarkMedTaken: (schedule: MedicationSchedule) => void;
  onSnoozeMed15m: (schedule: MedicationSchedule) => void;
}

const ONE_TAP_SYMPTOMS: Array<{
  id: DetectedSymptomKey;
  shortTitle: string;
  pastelBg: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'nyeri_mendadak',
    shortTitle: 'Nyeri',
    pastelBg: 'bg-white dark:bg-[#4d0218]/45',
    Icon: DuotonePainIcon,
  },
  {
    id: 'sesak_napas',
    shortTitle: 'Sesak',
    pastelBg: 'bg-[#EFF7FF] dark:bg-[#052f4a]/45',
    Icon: DuotoneBreathIcon,
  },
  {
    id: 'mual_muntah',
    shortTitle: 'Mual',
    pastelBg: 'bg-[#FFF8EC] dark:bg-[#461901]/45',
    Icon: DuotoneNauseaIcon,
  },
  {
    id: 'delirium',
    shortTitle: 'Gelisah',
    pastelBg: 'bg-[#F4F2FF] dark:bg-[#2f0d68]/45',
    Icon: DuotoneCalmMindIcon,
  },
  {
    id: 'demam_infeksi',
    shortTitle: 'Demam',
    pastelBg: 'bg-[#EEFBF4] dark:bg-[#002c22]/45',
    Icon: DuotoneFeverIcon,
  },
];

export const HomeTab: React.FC<HomeTabProps> = ({
  profile,
  isOnline,
  isStandalone,
  analytics,
  evaluatedSchedules,
  onToggleNightMode,
  onOpenSettings,
  onOpenInstallSheet,
  onSyncCalendarAlarm,
  onNavigateToTriageVoice,
  onNavigateToTree,
  onNavigateToEsasForm,
  onNavigateToMeds,
  onNavigateToBrief,
  onQuickSearchFact,
  onMarkMedTaken,
  onSnoozeMed15m,
}) => {
  const [searchText, setSearchText] = useState('');

  const overdueSchedules = evaluatedSchedules.filter((s) => s.status === 'OVERDUE_30');
  const isNight = profile.dark_mode_2am;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onQuickSearchFact(searchText.trim());
  };

  return (
    <div className="pb-4">
      {/* FULL-BLEED SCENIC HERO HEADER (Clean, Calm, Uncluttered) */}
      <section className="relative">
        <div className="pt-safe-top relative overflow-hidden rounded-b-[26px] px-4 pb-11">
          <img
            src="/assets/compass-hero.jpg"
            alt=""
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-[72%_48%] transition ${
              isNight
                ? 'saturate-[0.65] brightness-[0.55] contrast-[0.95]'
                : 'saturate-[0.76] brightness-[1.06] contrast-[0.94]'
            }`}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: isNight
                ? 'linear-gradient(180deg, rgba(17, 15, 26, 0.55) 0%, #110f1a 100%)'
                : 'linear-gradient(180deg, rgba(251, 246, 238, 0.55) 0%, #fbf6ee 100%)',
            }}
          />

          {/* Top Bar: Quiet Patient Pill + Clean Icon Actions */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#1d293d] backdrop-blur-xs dark:bg-[#1d1a2a] dark:text-[#f1f5f9]">
              <span
                className={`h-2 w-2 rounded-full ${
                  isOnline ? 'bg-[#00bc7d]' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              <span className="max-w-[155px] truncate">{profile.nickname}</span>
            </div>

            <div className="flex items-center gap-1.5">
              {!isStandalone && (
                <button
                  type="button"
                  data-tour="install"
                  onClick={onOpenInstallSheet}
                  aria-label="Pasang aplikasi COMPASS ke layar utama HP"
                  className="compass-btn-ink inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/92 px-3 py-2 text-xs font-bold text-[#0b6e99] backdrop-blur-xs dark:bg-[#1d1a2a] dark:text-[#74d4ff]"
                >
                  <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Pasang</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleNightMode}
                aria-label={isNight ? 'Matikan Mode Malam 2 AM' : 'Aktifkan Mode Malam 2 AM'}
                className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full transition active:scale-95 ${
                  isNight
                    ? 'bg-[#ffb900] text-[#110f1a]'
                    : 'bg-white/92 text-slate-700'
                }`}
              >
                {isNight ? (
                  <Sun key="sun" className="compass-theme-icon h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon key="moon" className="compass-theme-icon h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Pengaturan Profil dan Backup Enkripsi"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/92 text-slate-700 active:scale-95 dark:bg-[#1d1a2a] dark:text-[#f1f5f9]"
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="relative z-10 mt-4 flex items-center gap-3">
            <img
              src="/assets/compass-logo-icon.png"
              alt="Logo COMPASS"
              className="h-12 w-12 shrink-0 rounded-[15px]"
            />
            <div className="min-w-0">
              <h1 className="font-brand compass-brand-title text-[26px] font-black leading-[26px] tracking-[-0.39px]">
                COMPASS
              </h1>
              <p
                className={`mt-1 max-w-[235px] text-[12px] leading-[16.5px] ${
                  isNight
                    ? 'font-normal text-[#cad5e2]'
                    : 'font-subtitle font-medium text-[#004e74]'
                }`}
              >
                Pendamping perawatan nyaman & pemantau gejala harian di rumah.
              </p>
            </div>
          </div>
        </div>

        {/* Floating Search Pill */}
        <div
          data-tour="search"
          className="compass-surface relative z-20 -mt-5 mx-3.5 rounded-[16px] px-2.5 py-1"
        >
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <Search className="ml-1.5 h-4 w-4 shrink-0 compass-ink-muted" aria-hidden="true" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Cek mitos morfin, herbal, nutrisi..."
              aria-label="Cari cek fakta obat, herbal, atau nutrisi paliatif"
              className="min-h-10 w-full bg-transparent text-[13px] compass-ink placeholder:text-[#90a1b9] focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-9 shrink-0 rounded-[12px] bg-gradient-to-b from-[#0e7198] to-[#129285] px-3.5 text-xs font-bold text-white active:scale-95 dark:bg-none dark:bg-[#024a70]/60 dark:text-[#b8e6fe]"
            >
              Cari
            </button>
          </form>
        </div>
      </section>

      {/* MAIN CONTENT STACK (Calm Tactile Hierarchy with Subtle Non-Blocking Stagger) */}
      <div className="compass-stagger mt-3.5 space-y-3.5 px-3.5">
        {/* 1. BANTUAN GEJALA CEPAT (5 Soft-Pastel Duotone Squircles) */}
        <section
          data-tour="symptoms"
          aria-label="Bantuan cepat 5 gejala offline"
          className="compass-surface rounded-[22px] px-3.5 py-3.5"
        >
          <div className="mb-2.5 flex items-center justify-between px-0.5">
            <h2 className="text-[13.5px] font-extrabold compass-heading">Bantuan Cepat Gejala</h2>
            <span className="rounded-[6px] bg-[#f1f5f9] px-2 py-0.5 text-[10px] font-semibold text-[#45556c] dark:bg-[#2a2639] dark:text-[#cad5e2]">
              Tanpa Internet
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {ONE_TAP_SYMPTOMS.map(({ id, shortTitle, pastelBg, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onNavigateToTree(id)}
                className="compass-icon-tile flex min-h-19 flex-col items-center justify-start gap-1.5 rounded-2xl py-1 text-center"
              >
                <span
                  className={`compass-tile-icon compass-icon-outline flex h-12 w-12 items-center justify-center rounded-[16px] ${pastelBg}`}
                >
                  <Icon className="h-8 w-8" />
                </span>
                <span className="text-[11px] font-semibold leading-tight compass-ink">
                  {shortTitle}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* 2. REDESIGNED COMPACT OVERDUE NOTICE CARD (Exact Figma 14:93 / 23:55) */}
        {overdueSchedules.length > 0 && (
          <button
            type="button"
            onClick={onNavigateToMeds}
            aria-label="Peringatan jadwal obat terlewat — buka jadwal obat"
            className="compass-surface-elevated compass-card-press flex w-full flex-col gap-2.5 rounded-[16px] px-4 py-3.5 text-left"
          >
            <div className="flex w-full items-center gap-1.5">
              <span
                className="compass-dot-pulse h-[7px] w-[7px] shrink-0 rounded-full bg-[#d9233f] dark:bg-[#ff6b81]"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 text-[10px] font-bold tracking-[0.06em] text-[#d9233f] dark:text-[#ff6b81]">
                TERLEWAT · {overdueSchedules[0].schedule.time_hhmm}
              </span>
              <span className="shrink-0 whitespace-nowrap text-[11px] font-medium text-[#64748b] dark:text-[#a9a4be]">
                {overdueSchedules.length} jadwal &gt; 30 menit
              </span>
            </div>

            <div className="flex w-full items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-extrabold leading-snug text-[#1e1b2e] dark:text-[#f4f1fa]">
                  {overdueSchedules[0].schedule.med_name.replace(/\s*\(Sesuai Resep\)/i, '')}
                </p>
                <p className="mt-0.5 truncate text-[12px] font-normal text-[#64748b] dark:text-[#a9a4be]">
                  Sesuai resep · belum ditandai
                </p>
              </div>
              <span className="shrink-0 rounded-[10px] bg-gradient-to-t from-[#129087] to-[#0e7397] px-3 py-[7px] text-[12px] font-bold text-white">
                Buka jadwal
              </span>
            </div>

            <div className="w-full border-t border-[#e2e8f0] pt-2.5 dark:border-[#332f45]">
              <p className="text-[12px] font-bold text-[#a3122c] dark:text-[#ff8fa0]">
                Jangan menggandakan dosis sendiri.
              </p>
            </div>
          </button>
        )}

        {overdueSchedules.length === 0 && analytics.priorityFlags.length > 0 && (
          <button
            type="button"
            onClick={onNavigateToBrief}
            className="flex w-full items-center justify-between gap-2.5 rounded-[20px] border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-left text-amber-950 active:scale-[0.99] dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <div>
                <p className="text-xs font-bold">Perhatian untuk Kontrol Dokter</p>
                <p className="mt-0.5 text-[11px] opacity-90">{analytics.priorityFlags[0]}</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
          </button>
        )}

        {/* 2b. PERINGATAN ESKALASI (tambahan: bertingkat, bisa ditutup per hari, tombol hubungi tim) */}
        <EscalationAlertCard
          analytics={analytics}
          profile={profile}
          onNavigateToBrief={onNavigateToBrief}
        />

        {/* 3. SINGLE HERO FEATURE CARD: RINGKASAN HARI INI (Strict PRD 5.1 Empty State) */}
        <section
          aria-label="Ringkasan Gejala Hari Ini"
          className="compass-wave-card relative overflow-hidden rounded-[24px] p-4"
        >
          {/* Subtle decorative wave curve */}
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

          {analytics.todayComparison === null ? (
            <div className="relative z-10 space-y-3">
              <div>
                <p className="text-[11px] font-semibold text-[#dff2fe]/85">Ringkasan Hari Ini</p>
                <h2 className="compass-summary-title mt-0.5 text-[17px] font-extrabold leading-snug">
                  Belum Ada Catatan Gejala Hari Ini
                </h2>
                <p className="mt-1 text-[11px] leading-relaxed text-white/90">
                  Catat keluhan harian agar perkembangan pasien terekam rapi.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateToEsasForm}
                className="compass-outline-ink inline-flex min-h-11 w-full items-center justify-center rounded-[12px] bg-white px-4 py-2.5 text-xs font-extrabold text-[#0b6e99] active:scale-[0.99]"
              >
                + Masukkan Laporan Hari Ini
              </button>
            </div>
          ) : (
            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-[#dff2fe]/85">Ringkasan Hari Ini</p>
                  <h2 className="compass-summary-title text-[17px] font-extrabold leading-snug">
                    Pemantauan Gejala Utama
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToEsasForm}
                  className="compass-outline-ink inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#0b6e99] active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Catat
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 divide-x divide-white/20 rounded-2xl bg-white/14 py-2.5 backdrop-blur-xs">
                {analytics.todayComparison.map((metric) => (
                  <div key={metric.key} className="px-3">
                    <p className="text-[11px] text-sky-100">{metric.label}</p>
                    <div className="mt-0.5 flex items-baseline gap-1">
                      <span className="text-lg font-extrabold text-white">{metric.todayScore}</span>
                      <span className="text-[10px] text-sky-100/90">/10</span>
                    </div>
                    <span className="mt-0.5 inline-block text-[10px] font-semibold text-sky-100">
                      {metric.deltaBadge}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 4. LAYANAN UTAMA (3 Outlined Tactile Tiles — Custom Figma SVG Icons) */}
        <section aria-label="Layanan utama pendampingan" className="compass-surface rounded-[22px] p-3.5">
          <h2 className="mb-2.5 px-0.5 text-[13.5px] font-extrabold compass-heading">Layanan Pendamping</h2>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onNavigateToTriageVoice}
              className="compass-hover-lift compass-icon-tile compass-icon-outline flex min-h-22 flex-col justify-between rounded-[16px] bg-[#F3F9FD] p-3 text-left dark:bg-[#052f4a]/40"
            >
              <span className="compass-tile-icon inline-flex">
                <DuotoneVoiceTriageIcon className="h-8 w-8" />
              </span>
              <p className="mt-2.5 text-xs font-extrabold leading-snug compass-heading">Lapor Keluhan</p>
            </button>

            <button
              type="button"
              onClick={onNavigateToEsasForm}
              className="compass-hover-lift compass-icon-tile compass-icon-outline flex min-h-22 flex-col justify-between rounded-[16px] bg-[#F1FAF8] p-3 text-left dark:bg-[#022f2e]/40"
            >
              <span className="compass-tile-icon inline-flex">
                <DuotoneJournalChartIcon className="h-8 w-8" />
              </span>
              <p className="mt-2.5 text-xs font-extrabold leading-snug compass-heading">Jurnal Harian</p>
            </button>

            <button
              type="button"
              onClick={onNavigateToBrief}
              className="compass-hover-lift compass-icon-tile compass-icon-outline flex min-h-22 flex-col justify-between rounded-[16px] bg-[#F3F9FD] p-3 text-left dark:bg-[#052f4a]/40"
            >
              <span className="compass-tile-icon inline-flex">
                <DuotoneDoctorBriefIcon className="h-8 w-8" />
              </span>
              <p className="mt-2.5 text-xs font-extrabold leading-snug compass-heading">Laporan Konsultasi</p>
            </button>
          </div>
        </section>

        {/* 5. JADWAL OBAT & PENGINGAT LAYAR HP (Ocean-Dew Focal Card) */}
        <section className="compass-surface-mist rounded-[22px] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="compass-icon-outline flex h-10 w-10 shrink-0 items-center justify-center rounded-[16px] bg-[#EFF7FF] dark:bg-[#052f4a]/50">
                <DuotonePillClockIcon className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-[13.5px] font-extrabold compass-heading">Jadwal Obat Hari Ini</h2>
                <p className="text-[11px] compass-ink-secondary">
                  {analytics.adherence.doneTodayCount}/{analytics.adherence.activeSchedulesCount} selesai · Obat tambahan 24j: {analytics.rescue.countLast24h}x
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onNavigateToMeds}
              className="inline-flex min-h-10 items-center gap-0.5 rounded-xl px-2 text-xs font-bold text-[#0b6e99] dark:text-[#74d4ff]"
            >
              <span>Kelola</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* In-App Screen & Browser Notification Reminder Card */}
          <div className="compass-inner-callout mt-3 rounded-[16px] p-3.5">
            <div className="space-y-2.5">
              <div>
                <p className="text-xs font-extrabold compass-heading">
                  Pengingat Obat di Layar HP
                </p>
                <p className="mt-0.5 text-[11.5px] leading-snug compass-ink-secondary">
                  Spanduk &amp; lonceng muncul otomatis saat jam minum obat tiba.
                </p>
              </div>
              <button
                type="button"
                onClick={onSyncCalendarAlarm}
                className="compass-btn-ocean inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-2 text-xs font-bold text-white"
              >
                <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                {profile.notif_enabled ? 'Uji & Pastikan Pengingat Aktif' : 'Aktifkan Pengingat & Lonceng'}
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {evaluatedSchedules.length === 0 ? (
              <div className="compass-subtle rounded-[16px] p-4 text-center">
                <p className="text-xs font-extrabold compass-heading">
                  Belum Ada Jadwal Obat Tercatat
                </p>
                <p className="mt-0.5 text-[11px] compass-ink-secondary">
                  Catat jadwal obat sesuai resep dokter agar pengingat aktif.
                </p>
                <button
                  type="button"
                  onClick={onNavigateToMeds}
                  className="compass-btn-ink mt-2.5 inline-flex min-h-10 items-center gap-1 rounded-[12px] bg-[#EFF7FF] px-3.5 py-1.5 text-xs font-bold text-[#0b6e99] dark:bg-[#052f4a]/60 dark:text-[#b8e6fe]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Jadwal Obat
                </button>
              </div>
            ) : (
              evaluatedSchedules.map((item) => {
              const { schedule, status, remainingSnoozeMinutes, guardrailWarning } = item;
              return (
                <div
                  key={schedule.schedule_id}
                  className={`rounded-[16px] p-3 ${
                    status === 'OVERDUE_30'
                      ? 'compass-outline-ink bg-[#FFF5F6] text-[#1e1b2e] dark:bg-[#4d0218]/50 dark:text-[#ffe4e6]'
                      : 'compass-subtle'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold">{schedule.time_hhmm}</span>
                      <span className="text-xs font-bold truncate max-w-[175px]">
                        {schedule.med_name}
                      </span>
                    </div>
                    <span
                      key={status}
                      className={`compass-badge-pop shrink-0 rounded-[6px] px-2 py-0.5 text-[10px] font-bold transition-colors duration-180 ${
                        status === 'DONE'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200'
                          : status === 'OVERDUE_30'
                            ? 'bg-[#ec003f] text-white'
                            : status === 'DUE'
                              ? 'bg-[#0b6e99] text-white'
                              : status === 'SNOOZED'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-slate-200/80 text-slate-600 dark:bg-[#2a2639] dark:text-[#cbd5e1]'
                      }`}
                    >
                      {status === 'DONE' && 'Selesai'}
                      {status === 'OVERDUE_30' && 'Terlewat'}
                      {status === 'DUE' && 'Waktunya'}
                      {status === 'SNOOZED' && `Tunda ${remainingSnoozeMinutes}m`}
                      {status === 'SOON' && 'Segera'}
                      {status === 'UPCOMING' && 'Terjadwal'}
                    </span>
                  </div>

                  <p className="mt-0.5 text-[11px] opacity-80">{schedule.dose_label}</p>

                  {guardrailWarning && (
                    <p className="mt-1.5 text-[11px] font-bold text-[#c70036] dark:text-[#ffa1ad]">
                      • {guardrailWarning}
                    </p>
                  )}

                  {status !== 'DONE' && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onMarkMedTaken(schedule)}
                        className="compass-btn-emerald inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Sudah Diminum
                      </button>
                      <button
                        type="button"
                        onClick={() => onSnoozeMed15m(schedule)}
                        aria-label={`Tunda 15 menit untuk ${schedule.med_name}`}
                        className="compass-btn-ink inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[12px] bg-white px-3 py-1.5 text-xs font-semibold text-[#314158] dark:bg-[#2a2639] dark:text-[#e2e8f0]"
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Tunda 15 mnt
                      </button>
                    </div>
                  )}
                </div>
              );
            })
            )}
          </div>
        </section>

        {/* 6. SERAH-TERIMA PENDAMPING (tambahan: siapa memberi obat, kapan) */}
        <HandoffCard profile={profile} />
      </div>
    </div>
  );
};
