import React, { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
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
  isNativeApp?: boolean;
  analytics: FullClinicalAnalytics;
  evaluatedSchedules: EvaluatedScheduleStatus[];
  onToggleNightMode: () => void;
  onOpenSettings: () => void;
  onOpenInstallSheet: () => void;
  onSyncCalendarAlarm: () => void;
  onTestNativeAlarm?: () => void;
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
    pastelBg: 'bg-[#FFF1F3] border-[#FFD9DF] dark:bg-rose-950/45 dark:border-rose-800/60',
    Icon: DuotonePainIcon,
  },
  {
    id: 'sesak_napas',
    shortTitle: 'Sesak',
    pastelBg: 'bg-[#EFF7FF] border-[#D8ECFF] dark:bg-sky-950/45 dark:border-sky-800/60',
    Icon: DuotoneBreathIcon,
  },
  {
    id: 'mual_muntah',
    shortTitle: 'Mual',
    pastelBg: 'bg-[#FFF8EC] border-[#FDE7C0] dark:bg-amber-950/45 dark:border-amber-800/60',
    Icon: DuotoneNauseaIcon,
  },
  {
    id: 'delirium',
    shortTitle: 'Gelisah',
    pastelBg: 'bg-[#F4F2FF] border-[#E3DEFF] dark:bg-violet-950/45 dark:border-violet-800/60',
    Icon: DuotoneCalmMindIcon,
  },
  {
    id: 'demam_infeksi',
    shortTitle: 'Demam',
    pastelBg: 'bg-[#EEFBF4] border-[#D1F4E1] dark:bg-emerald-950/45 dark:border-emerald-800/60',
    Icon: DuotoneFeverIcon,
  },
];

export const HomeTab: React.FC<HomeTabProps> = ({
  profile,
  isOnline,
  isStandalone,
  isNativeApp = false,
  analytics,
  evaluatedSchedules,
  onToggleNightMode,
  onOpenSettings,
  onOpenInstallSheet,
  onSyncCalendarAlarm,
  onTestNativeAlarm,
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
                ? 'linear-gradient(108deg, rgba(11, 18, 30, 0.94) 0%, rgba(15, 27, 45, 0.84) 54%, rgba(11, 18, 30, 0.62) 100%)'
                : 'linear-gradient(108deg, rgba(244, 249, 255, 0.96) 0%, rgba(242, 248, 255, 0.88) 46%, rgba(235, 246, 252, 0.44) 76%, rgba(11, 110, 153, 0.14) 100%)',
            }}
          />

          {/* Top Bar: Quiet Patient Pill + Clean Icon Actions */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs backdrop-blur-xs dark:bg-slate-900/85 dark:text-slate-100">
              <span
                className={`h-2 w-2 rounded-full ${
                  isOnline ? 'bg-emerald-500' : 'bg-amber-500'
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
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/92 px-3 py-2 text-xs font-bold text-[#0b6e99] shadow-2xs backdrop-blur-xs active:scale-95 dark:bg-slate-900/85 dark:text-sky-300"
                >
                  <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Pasang</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleNightMode}
                aria-label={isNight ? 'Matikan Mode Malam 2 AM' : 'Aktifkan Mode Malam 2 AM'}
                className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full shadow-2xs transition active:scale-95 ${
                  isNight
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/92 text-slate-700'
                }`}
              >
                {isNight ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Pengaturan Profil dan Backup Enkripsi"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/92 text-slate-700 shadow-2xs active:scale-95 dark:bg-slate-900/85 dark:text-slate-200"
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="relative z-10 mt-4 flex items-center gap-3">
            <img
              src="/assets/compass-logo-icon.png"
              alt="Logo COMPASS"
              className="h-12 w-12 shrink-0 rounded-[15px] shadow-sm ring-2 ring-white/80 dark:ring-slate-700/80"
            />
            <div className="min-w-0">
              <h1 className="font-brand compass-brand-title text-[26px] font-extrabold leading-none">
                COMPASS
              </h1>
              <p
                className={`mt-1 max-w-[235px] text-xs leading-snug ${
                  isNight ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                Pendamping perawatan nyaman & pemantau gejala harian di rumah.
              </p>
            </div>
          </div>
        </div>

        {/* Floating White Search Pill */}
        <div
          data-tour="search"
          className="compass-surface relative z-20 -mt-5 mx-3.5 rounded-2xl px-2.5 py-1"
        >
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <Search className="ml-1.5 h-4 w-4 shrink-0 compass-ink-muted" aria-hidden="true" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Cek mitos morfin, herbal, nutrisi..."
              aria-label="Cari cek fakta obat, herbal, atau nutrisi paliatif"
              className="min-h-10 w-full bg-transparent text-sm compass-ink placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-9 shrink-0 rounded-xl bg-[#EFF7FF] px-3.5 text-xs font-bold text-[#0b6e99] active:scale-95 dark:bg-sky-900/60 dark:text-sky-200"
            >
              Cari
            </button>
          </form>
        </div>
      </section>

      {/* MAIN CONTENT STACK (Calm White & Soft Pastel Hierarchy) */}
      <div className="mt-3.5 space-y-3.5 px-3.5">
        {/* 1. BANTUAN GEJALA CEPAT (5 Soft-Pastel Duotone Squircles) */}
        <section
          data-tour="symptoms"
          aria-label="Bantuan cepat 5 gejala offline"
          className="compass-surface rounded-[22px] px-3.5 py-3.5"
        >
          <div className="mb-2.5 flex items-center justify-between px-0.5">
            <h2 className="text-[13.5px] font-extrabold compass-heading">Bantuan Cepat Gejala</h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Tanpa Internet
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {ONE_TAP_SYMPTOMS.map(({ id, shortTitle, pastelBg, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onNavigateToTree(id)}
                className="flex min-h-19 flex-col items-center justify-start gap-1.5 rounded-2xl py-1 text-center transition active:scale-95"
              >
                <span
                  className={`flex h-12 w-12 items-center justify-center rounded-[16px] border ${pastelBg}`}
                >
                  <Icon className="h-6 w-6" />
                </span>
                <span className="text-[11px] font-semibold leading-tight compass-ink">
                  {shortTitle}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* 2. COMPACT NOTICE STRIP (Shown only when clinical attention is needed) */}
        {overdueSchedules.length > 0 && (
          <button
            type="button"
            onClick={onNavigateToMeds}
            aria-label="Peringatan jadwal obat terlewat — buka jadwal obat"
            className="flex w-full items-start gap-3 rounded-[20px] border border-[#FECDD3] bg-[#FFF5F6] p-3.5 text-left text-slate-900 active:scale-[0.99] dark:border-rose-800/80 dark:bg-rose-950/55 dark:text-rose-100"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-900/80 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  Terlewat
                </span>
                <span className="text-[11px] font-medium text-rose-800 dark:text-rose-200">
                  {overdueSchedules.length} jadwal &gt; 30 menit
                </span>
              </div>
              <p className="mt-1 text-xs font-extrabold text-rose-950 dark:text-white">
                Jangan menggandakan dosis sendiri
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-rose-200/90">
                {overdueSchedules[0].schedule.med_name} ({overdueSchedules[0].schedule.time_hhmm}) belum ditandai.
              </p>
            </div>
            <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-rose-600 opacity-75" aria-hidden="true" />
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
                <p className="text-[11px] font-semibold text-sky-100/85">Ringkasan Hari Ini</p>
                <h2 className="compass-wave-title mt-0.5 text-[17px] font-extrabold leading-snug">
                  Belum Ada Catatan Gejala Hari Ini
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-white/90">
                  Catat keluhan harian agar perkembangan pasien terekam rapi.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateToEsasForm}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-[#0b6e99] shadow-xs active:scale-[0.99]"
              >
                + Masukkan Laporan Hari Ini
              </button>
            </div>
          ) : (
            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-sky-100/85">Ringkasan Hari Ini</p>
                  <h2 className="compass-wave-title text-[17px] font-extrabold leading-snug">
                    Pemantauan Gejala Utama
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToEsasForm}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#0b6e99] active:scale-95"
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

        {/* 4. LAYANAN UTAMA (3 Unified Ocean-Mist Tiles — Clean Labels Only) */}
        <section aria-label="Layanan utama pendampingan" className="compass-surface rounded-[22px] p-3.5">
          <h2 className="mb-2.5 px-0.5 text-[13.5px] font-extrabold compass-heading">Layanan Pendamping</h2>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onNavigateToTriageVoice}
              className="compass-hover-lift flex min-h-22 flex-col justify-between rounded-2xl border border-[#D8E9F6] bg-[#F3F9FD] p-3 text-left dark:border-sky-800/60 dark:bg-sky-950/40"
            >
              <DuotoneVoiceTriageIcon className="h-7 w-7" />
              <p className="mt-2.5 text-xs font-extrabold leading-snug compass-heading">Lapor Keluhan</p>
            </button>

            <button
              type="button"
              onClick={onNavigateToEsasForm}
              className="compass-hover-lift flex min-h-22 flex-col justify-between rounded-2xl border border-[#D3EAE5] bg-[#F1FAF8] p-3 text-left dark:border-teal-800/60 dark:bg-teal-950/40"
            >
              <DuotoneJournalChartIcon className="h-7 w-7" />
              <p className="mt-2.5 text-xs font-extrabold leading-snug compass-heading">Jurnal Harian</p>
            </button>

            <button
              type="button"
              onClick={onNavigateToBrief}
              className="compass-hover-lift flex min-h-22 flex-col justify-between rounded-2xl border border-[#D8E9F6] bg-[#F3F9FD] p-3 text-left dark:border-sky-800/60 dark:bg-sky-950/40"
            >
              <DuotoneDoctorBriefIcon className="h-7 w-7" />
              <p className="mt-2.5 text-xs font-extrabold leading-snug compass-heading">Laporan Konsultasi</p>
            </button>
          </div>
        </section>

        {/* 5. JADWAL OBAT & ALARM LAYAR TERKUNCI (Ocean-Dew Focal Card) */}
        <section className="compass-surface-mist rounded-[22px] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EFF7FF] border border-[#D8ECFF] dark:bg-sky-950/50 dark:border-sky-800/60">
                <DuotonePillClockIcon className="h-6 w-6" />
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
              className="inline-flex min-h-10 items-center gap-0.5 rounded-xl px-2 text-xs font-bold text-[#0b6e99] dark:text-sky-300"
            >
              <span>Kelola</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Native APK Locked-Screen Alarm Card */}
          <div className="mt-3 rounded-2xl border border-[#D8ECFF] bg-[#F4F9FF] p-3 dark:border-sky-800/60 dark:bg-sky-950/40">
            {!isNativeApp ? (
              <div className="flex items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold compass-heading">
                    Alarm Obat Saat HP Terkunci
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug compass-ink-secondary">
                    Download aplikasi Android (.apk) agar alarm aktif saat terkunci.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenInstallSheet}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#0b6e99] px-3 py-2 text-[11px] font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh APK
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold compass-heading">
                      Alarm Obat Layar Terkunci
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug compass-ink-secondary">
                      Bunyi langsung dari COMPASS meski HP terkunci &amp; offline.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSyncCalendarAlarm}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white"
                  >
                    <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                    Aktifkan
                  </button>
                </div>
                {onTestNativeAlarm && (
                  <button
                    type="button"
                    onClick={onTestNativeAlarm}
                    className="compass-subtle inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold compass-heading"
                  >
                    Uji Bunyi Alarm (5 Detik — Kunci Layar HP)
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 space-y-2">
            {evaluatedSchedules.length === 0 ? (
              <div className="compass-subtle rounded-2xl p-4 text-center">
                <p className="text-xs font-extrabold compass-heading">
                  Belum Ada Jadwal Obat Tercatat
                </p>
                <p className="mt-0.5 text-[11px] compass-ink-secondary">
                  Catat jadwal obat sesuai resep dokter agar pengingat aktif.
                </p>
                <button
                  type="button"
                  onClick={onNavigateToMeds}
                  className="mt-2.5 inline-flex min-h-10 items-center gap-1 rounded-xl bg-[#EFF7FF] px-3.5 py-1.5 text-xs font-bold text-[#0b6e99] border border-[#D8ECFF]"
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
                  className={`rounded-2xl border p-3 ${
                    status === 'OVERDUE_30'
                      ? 'border-[#FECDD3] bg-[#FFF5F6] text-slate-900 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-100'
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
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        status === 'DONE'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200'
                          : status === 'OVERDUE_30'
                            ? 'bg-rose-600 text-white'
                            : status === 'DUE'
                              ? 'bg-[#0b6e99] text-white'
                              : status === 'SNOOZED'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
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
                    <p className="mt-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      • {guardrailWarning}
                    </p>
                  )}

                  {status !== 'DONE' && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onMarkMedTaken(schedule)}
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white active:scale-[0.98]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Sudah Diminum
                      </button>
                      <button
                        type="button"
                        onClick={() => onSnoozeMed15m(schedule)}
                        aria-label={`Tunda 15 menit untuk ${schedule.med_name}`}
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
