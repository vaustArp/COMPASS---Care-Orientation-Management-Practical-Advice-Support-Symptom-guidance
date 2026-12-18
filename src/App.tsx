import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Session } from '@supabase/supabase-js';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  ClipboardList,
  HeartHandshake,
  Home,
  Loader2,
  PhoneCall,
} from 'lucide-react';
import {
  clearLocalUserData,
  db,
  DEFAULT_PATIENT_PROFILE,
  initializeCompassDatabase,
} from './db/database';
import type {
  ContentManifest,
  DetectedSymptomKey,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
} from './types/clinical';
import { supabase } from './services/supabaseClient';
import {
  pullUserDataFromCloud,
  pushAllLocalDataToCloud,
  saveMedEventLocalAndCloud,
  saveProfileLocalAndCloud,
  updateProfileFieldsLocalAndCloud,
} from './services/cloudSync';
import {
  calculateScheduleStatus,
  playSoftMedicationChime,
  triggerNativeMedicationNotification,
} from './services/medicationEngine';
import {
  isNativeCapacitorApp,
  scheduleTestNativeAlarm5s,
  syncNativeMedicationAlarms,
} from './services/nativeAlarm';
import { runClinicalAnalytics } from './services/analyticsEngine';
import { recordMedGiver, setDeviceGiverName } from './services/handoffLog';
import { parseCaregiverDisplay, upsertCaregiverPreset } from './services/caregiverRoster';
import { getLocalDateKey } from './utils/dateUtils';
import { generateEntityId } from './utils/idUtils';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingScreen } from './components/OnboardingScreen';
import { HomeTab } from './components/HomeTab';
import { TriageTab } from './components/TriageTab';
import { JournalTab, type JournalSubTab } from './components/JournalTab';
import { EducationTab } from './components/EducationTab';
import { CaregiverTab } from './components/CaregiverTab';
import { HeadsUpMedBanner } from './components/HeadsUpMedBanner';
import { SettingsModal } from './components/SettingsModal';
import {
  InstallAppSheet,
  type BeforeInstallPromptEvent,
} from './components/InstallAppSheet';
import { FirstRunDisclaimerModal } from './components/FirstRunDisclaimerModal';
import { APP_TOUR_STORAGE_KEY, AppTourOverlay } from './components/AppTourOverlay';
import { DoctorBriefPrintSheet } from './components/DoctorBriefPrintSheet';

type MainTab = 'home' | 'triage' | 'journal' | 'education' | 'caregiver';

const CONSENT_STORAGE_KEY = 'compass_prototype_consent_v2';

function checkIsStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.DEV) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('standalone') === '1') return true;
  }
  const iosStandalone = Boolean(
    (window.navigator as unknown as { standalone?: boolean }).standalone
  );
  const displayModeStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  return iosStandalone || displayModeStandalone;
}

function checkInitialConsent(): boolean {
  if (typeof window === 'undefined') return true;
  if (import.meta.env.DEV) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('skip_consent') === '1') return true;
  }
  try {
    return localStorage.getItem(CONSENT_STORAGE_KEY) === 'accepted';
  } catch {
    return false;
  }
}

function checkInitialTourSeen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(APP_TOUR_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

export function App() {
  // Auth & Cloud Hydration State
  const [session, setSession] = useState<Session | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(Boolean(supabase));
  const [hydratingCloud, setHydratingCloud] = useState<boolean>(false);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [emergencyOfflineMode, setEmergencyOfflineMode] = useState<boolean>(false);
  const hydratedUserIdRef = useRef<string | null>(null);

  // Main Navigation State
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [triageMode, setTriageMode] = useState<'hybrid' | 'fsm'>('hybrid');
  const [targetTreeId, setTargetTreeId] = useState<DetectedSymptomKey | null>(null);
  const [journalSubTab, setJournalSubTab] = useState<JournalSubTab>('esas');
  const [factSearchQuery, setFactSearchQuery] = useState('');
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => checkIsStandalonePwa());
  const [hasAcceptedConsent, setHasAcceptedConsent] = useState<boolean>(() =>
    checkInitialConsent()
  );
  const [hasSeenTour, setHasSeenTour] = useState<boolean>(() => checkInitialTourSeen());
  const [isTourOpen, setIsTourOpen] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstallSheetOpen, setIsInstallSheetOpen] = useState(false);

  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [manifest, setManifest] = useState<ContentManifest | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [dueBannerQueue, setDueBannerQueue] = useState<MedicationSchedule[]>([]);
  const dueBannerSchedule = dueBannerQueue[0] ?? null;

  const dismissBannerSchedule = (scheduleId: string) => {
    setDueBannerQueue((prev) => prev.filter((s) => s.schedule_id !== scheduleId));
  };

  const notifiedTodayRef = useRef<Set<string>>(new Set());

  const storedProfile = useLiveQuery(() => db.patient_profile.get('primary'), []);
  const profile = storedProfile ?? DEFAULT_PATIENT_PROFILE;
  const isOnboardingCompleted = Boolean(storedProfile?.onboarding_completed);

  const esasLogs = useLiveQuery(
    () => db.esas_logs.orderBy('timestamp').reverse().toArray(),
    [],
    []
  );
  const medSchedules = useLiveQuery(
    () => db.med_schedules.orderBy('time_hhmm').toArray(),
    [],
    []
  );
  const medEvents = useLiveQuery(() => db.med_events.toArray(), [], []);
  const triageSessions = useLiveQuery(
    () => db.triage_sessions.orderBy('timestamp').reverse().toArray(),
    [],
    []
  );
  const consultationNotes = useLiveQuery(
    () => db.consultation_notes.orderBy('created_at').reverse().toArray(),
    [],
    []
  );
  const factArticles = useLiveQuery(() => db.fact_checks.toArray(), [], []);

  const isNativeApp = isNativeCapacitorApp();
  const isStandaloneEffective = isStandalone || isNativeApp;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3400);
  };

  useEffect(() => {
    initializeCompassDatabase().then(({ manifest: loadedManifest }) => {
      if (loadedManifest) setManifest(loadedManifest);
    });
  }, []);

  // Supabase Session Watcher & Cloud Data Recovery
  useEffect(() => {
    if (!supabase) {
      setAuthChecking(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthChecking(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthChecking(false);
      if (!nextSession) {
        hydratedUserIdRef.current = null;
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  // Pull user care history from Supabase Cloud upon sign-in (recovers data when browser cache is wiped!)
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId || hydratedUserIdRef.current === userId) return;

    hydratedUserIdRef.current = userId;
    setHydratingCloud(true);
    pullUserDataFromCloud(userId)
      .then((res) => {
        setSchemaMissing(res.schemaMissing);
        const totalRestored =
          res.restoredCounts.esasLogs +
          res.restoredCounts.medSchedules +
          res.restoredCounts.triageSessions;
        if (res.partialError) {
          showToast('Sebagian data cloud gagal dimuat. Menggunakan catatan lokal yang tersedia.');
        } else if (res.onboardingCompleted && totalRestored > 0) {
          showToast(`Data perawatan Anda berhasil dipulihkan dari akun.`);
        }
      })
      .finally(() => {
        setHydratingCloud(false);
      });
  }, [session?.user?.id]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-night',
      profile.dark_mode_2am ? 'true' : 'false'
    );
  }, [profile.dark_mode_2am]);

  useEffect(() => {
    const onUp = () => {
      setIsOnline(true);
      if (session?.user?.id) {
        void pushAllLocalDataToCloud(session.user.id);
      }
    };
    const onDown = () => setIsOnline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsStandalone(true);
      setDeferredInstallPrompt(null);
      setIsInstallSheetOpen(false);
    };

    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [session?.user?.id]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, journalSubTab, emergencyOfflineMode]);

  // Automatically launch interactive 1st-time guided tour right after Onboarding lands on Beranda
  useEffect(() => {
    if (
      !isOnboardingCompleted ||
      !hasAcceptedConsent ||
      hasSeenTour ||
      activeTab !== 'home' ||
      isSettingsOpen ||
      isInstallSheetOpen
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setIsTourOpen(true);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [
    isOnboardingCompleted,
    hasAcceptedConsent,
    hasSeenTour,
    activeTab,
    isSettingsOpen,
    isInstallSheetOpen,
  ]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowTick(new Date());
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const todayKey = getLocalDateKey(nowTick);
  const todayEvents = useMemo(
    () => medEvents.filter((e) => e.date_key === todayKey),
    [medEvents, todayKey]
  );

  const evaluatedSchedules = useMemo(
    () =>
      medSchedules
        .filter((s) => s.active_flag)
        .map((s) => calculateScheduleStatus(s, todayEvents, nowTick)),
    [medSchedules, todayEvents, nowTick]
  );

  useEffect(() => {
    if (!isOnboardingCompleted || !profile.notif_enabled) return;

    const newlyDue: MedicationSchedule[] = [];

    for (const item of evaluatedSchedules) {
      if (item.status === 'DONE' || item.status === 'SNOOZED') continue;

      const scheduleKey = `${todayKey}-${item.schedule.schedule_id}`;
      // Trigger within 0..5 min window so brief tab sleep never drops an exact-minute reminder
      const isWithinDueWindow = item.status === 'DUE' && item.deltaMinutes >= 0 && item.deltaMinutes <= 5;

      const expiredSnooze = todayEvents.find(
        (ev) =>
          ev.schedule_id === item.schedule.schedule_id &&
          ev.status === 'snoozed' &&
          typeof ev.snoozed_until === 'number' &&
          ev.snoozed_until <= nowTick.getTime() &&
          nowTick.getTime() - ev.snoozed_until < 5 * 60_000
      );

      const snoozeKey = expiredSnooze
        ? `${scheduleKey}-snooze-${expiredSnooze.snoozed_until}`
        : null;

      if (snoozeKey && !notifiedTodayRef.current.has(snoozeKey)) {
        notifiedTodayRef.current.add(snoozeKey);
        newlyDue.push(item.schedule);
      } else if (isWithinDueWindow && !notifiedTodayRef.current.has(scheduleKey)) {
        notifiedTodayRef.current.add(scheduleKey);
        newlyDue.push(item.schedule);
      }
    }

    if (newlyDue.length > 0) {
      setDueBannerQueue((prev) => {
        const existingIds = new Set(prev.map((s) => s.schedule_id));
        const additions = newlyDue.filter((s) => !existingIds.has(s.schedule_id));
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
      playSoftMedicationChime();
      for (const sched of newlyDue) {
        triggerNativeMedicationNotification(sched.med_name, sched.dose_label);
      }
    }
  }, [
    evaluatedSchedules,
    isOnboardingCompleted,
    nowTick,
    profile.notif_enabled,
    todayEvents,
    todayKey,
  ]);

  const analytics = useMemo(
    () =>
      runClinicalAnalytics({
        rangeDays,
        esasLogs,
        medSchedules,
        medEvents,
        triageSessions,
        topKeys: profile.top_3_symptoms,
        nowDate: nowTick,
      }),
    [rangeDays, esasLogs, medSchedules, medEvents, triageSessions, profile.top_3_symptoms, nowTick]
  );

  const triggerHaptic = () => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore on iOS Safari
      }
    }
  };

  const handleAcceptConsent = () => {
    triggerHaptic();
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, 'accepted');
    } catch {
      // Ignore storage restrictions
    }
    setHasAcceptedConsent(true);
  };

  const handleCompleteTour = () => {
    triggerHaptic();
    try {
      localStorage.setItem(APP_TOUR_STORAGE_KEY, 'done');
    } catch {
      // Ignore storage restrictions
    }
    setHasSeenTour(true);
    setIsTourOpen(false);
  };

  const handleReplayTour = () => {
    triggerHaptic();
    setActiveTab('home');
    window.scrollTo(0, 0);
    window.setTimeout(() => {
      setIsTourOpen(true);
    }, 180);
  };

  const handleCompleteOnboarding = async (newProfile: PatientProfile) => {
    await saveProfileLocalAndCloud(newProfile);
    setDeviceGiverName(newProfile.caregiver_name);
    const parsedCg = parseCaregiverDisplay(newProfile.caregiver_name, newProfile.relationship);
    upsertCaregiverPreset({
      name: parsedCg.name,
      relationship: newProfile.relationship || parsedCg.relationship,
      account_role: newProfile.account_role ?? 'caregiver',
    });
    const syncCheck = await pushAllLocalDataToCloud();
    if (syncCheck.schemaMissing) {
      setSchemaMissing(true);
    }
    showToast(`Profil ${newProfile.nickname} siap didampingi.`);
  };

  const handleSignOut = async () => {
    triggerHaptic();
    setIsSettingsOpen(false);
    setIsTourOpen(false);
    if (supabase) {
      await supabase.auth.signOut();
    }
    await clearLocalUserData();
    document.documentElement.setAttribute('data-night', 'false');
    setHasSeenTour(false);
    setSession(null);
    setActiveTab('home');
  };

  // Auto-sync native OS medication alarms whenever schedules change inside the Android APK
  useEffect(() => {
    if (!isNativeApp || !profile.notif_enabled) return;
    void syncNativeMedicationAlarms(medSchedules, profile.nickname);
  }, [isNativeApp, medSchedules, profile.nickname, profile.notif_enabled]);

  const handleSyncCalendarAlarm = async () => {
    triggerHaptic();
    if (!isNativeApp) {
      setIsInstallSheetOpen(true);
      showToast('Download & pasang aplikasi Android (.apk) agar alarm bunyi saat HP terkunci.');
      return;
    }
    try {
      const res = await syncNativeMedicationAlarms(medSchedules, profile.nickname);
      showToast(res.message);
    } catch {
      showToast('Gagal mengaktifkan alarm HP. Periksa izin notifikasi COMPASS di Pengaturan.');
    }
  };

  const handleTestNativeAlarm = async () => {
    triggerHaptic();
    try {
      const res = await scheduleTestNativeAlarm5s(profile.nickname);
      showToast(res.message);
    } catch {
      showToast('Gagal menjadwalkan uji alarm. Periksa izin notifikasi COMPASS.');
    }
  };

  const handleMarkMedTaken = async (schedule: MedicationSchedule) => {
    triggerHaptic();
    const now = new Date();
    const ev: MedicationEvent = {
      med_event_id: generateEntityId('medev'),
      timestamp: now.toISOString(),
      date_key: getLocalDateKey(now),
      schedule_id: schedule.schedule_id,
      med_name: schedule.med_name,
      med_type: 'scheduled',
      status: 'taken',
      snoozed_until: null,
    };
    await saveMedEventLocalAndCloud(ev);
    void recordMedGiver(ev, profile.caregiver_name); // tambahan: catat siapa pemberi (aman, tidak melempar error)
    dismissBannerSchedule(schedule.schedule_id);
    setNowTick(new Date());
    showToast(`${schedule.med_name} ditandai sudah diminum.`);
  };

  const handleSnoozeMed15m = async (schedule: MedicationSchedule) => {
    triggerHaptic();
    const now = new Date();
    const snoozeTarget = now.getTime() + 15 * 60_000;
    const ev: MedicationEvent = {
      med_event_id: generateEntityId('snooze'),
      timestamp: now.toISOString(),
      date_key: getLocalDateKey(now),
      schedule_id: schedule.schedule_id,
      med_name: schedule.med_name,
      med_type: 'scheduled',
      status: 'snoozed',
      snoozed_until: snoozeTarget,
    };
    await saveMedEventLocalAndCloud(ev);
    dismissBannerSchedule(schedule.schedule_id);
    setNowTick(new Date());
    showToast(`Pengingat ${schedule.med_name} ditunda 15 menit.`);
  };

  const handleToggleNightMode = async () => {
    triggerHaptic();
    const next = !profile.dark_mode_2am;
    await updateProfileFieldsLocalAndCloud({
      dark_mode_2am: next,
    });
    showToast(
      next
        ? 'Mode Malam 2 AM aktif (cahaya teduh ramah mata).'
        : 'Mode Siang Cerah aktif.'
    );
  };

  const handleAndroidInstall = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredInstallPrompt(null);
      setIsInstallSheetOpen(false);
      showToast('COMPASS sedang dipasang ke layar utama HP Anda.');
    }
  };

  const undiscussedNotes = useMemo(
    () => consultationNotes.filter((n) => !n.is_discussed),
    [consultationNotes]
  );

  // 1. Initial Auth Session Check / Cloud Hydration Loader
  if (authChecking || hydratingCloud) {
    return (
      <div className="smartphone-shell flex min-h-[100dvh] flex-col items-center justify-center gap-3.5 px-6 text-center">
        <img
          src="/assets/compass-logo-icon.png"
          alt="Logo COMPASS"
          className="h-16 w-16 rounded-[20px] shadow-md animate-pulse"
        />
        <div className="flex items-center gap-2 text-xs font-bold compass-ink">
          <Loader2 className="h-4 w-4 animate-spin text-[#0b6e99]" />
          <span>
            {hydratingCloud
              ? 'Memulihkan data perawatan dari akun...'
              : 'Memeriksa sesi akun COMPASS...'}
          </span>
        </div>
      </div>
    );
  }

  // 2. Authentication Gate with Immediate Offline Emergency Triage Escape Hatch
  if (supabase && !session) {
    if (emergencyOfflineMode) {
      return (
        <div className="smartphone-shell min-h-[100dvh] px-3.5 pt-safe-top pb-8">
          <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-950">
            <button
              type="button"
              onClick={() => setEmergencyOfflineMode(false)}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-white px-3 text-xs font-bold text-slate-800 border border-slate-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Masuk Akun
            </button>
            <a
              href="tel:119"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-extrabold text-white"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Darurat 119
            </a>
          </div>
          <TriageTab
            profile={DEFAULT_PATIENT_PROFILE}
            recentSessions={triageSessions}
            initialMode="fsm"
            initialTreeId={null}
            onClearInitialTree={() => {}}
          />
          <FirstRunDisclaimerModal
            isOpen={!hasAcceptedConsent}
            onAccept={handleAcceptConsent}
          />
        </div>
      );
    }

    return (
      <>
        <AuthScreen
          onOpenEmergencyOffline={() => {
            triggerHaptic();
            setEmergencyOfflineMode(true);
          }}
        />
        <FirstRunDisclaimerModal
          isOpen={!hasAcceptedConsent}
          onAccept={handleAcceptConsent}
        />
      </>
    );
  }

  // 3. First-Time Patient Onboarding Gate (Patient Self vs Caregiver)
  if (!isOnboardingCompleted) {
    const userEmail = session?.user?.email ?? '';
    const metaName =
      (session?.user?.user_metadata?.full_name as string | undefined) ?? '';
    return (
      <>
        <OnboardingScreen
          userEmail={userEmail}
          userFullName={metaName}
          onComplete={handleCompleteOnboarding}
          onSignOut={handleSignOut}
        />
        <FirstRunDisclaimerModal
          isOpen={!hasAcceptedConsent}
          onAccept={handleAcceptConsent}
        />
      </>
    );
  }

  const navItems: Array<{
    id: MainTab;
    label: string;
    Icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'home', label: 'Beranda', Icon: Home },
    { id: 'triage', label: 'Tanggap', Icon: Activity },
    { id: 'journal', label: 'Jurnal', Icon: ClipboardList },
    { id: 'education', label: 'Pustaka', Icon: BookOpen },
    { id: 'caregiver', label: 'Perawat', Icon: HeartHandshake },
  ];

  // 4. Main Authenticated & Onboarded Smartphone Application
  return (
    <>
      <div className="print-only-brief">
        <DoctorBriefPrintSheet
          profile={profile}
          analytics={analytics}
          undiscussedNotes={undiscussedNotes}
        />
      </div>

      <div className="no-print smartphone-shell">
        <HeadsUpMedBanner
          dueSchedule={dueBannerSchedule}
          onMarkTaken={handleMarkMedTaken}
          onSnooze15m={handleSnoozeMed15m}
          onDismiss={() => {
            if (dueBannerSchedule) {
              dismissBannerSchedule(dueBannerSchedule.schedule_id);
            }
          }}
        />

        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="compass-toast-enter pointer-events-none fixed bottom-22 left-1/2 z-50 w-[calc(100%-2rem)] max-w-[390px] -translate-x-1/2 rounded-2xl bg-slate-900/94 px-4 py-3 text-center text-xs font-semibold text-white shadow-xl backdrop-blur-xs"
          >
            {toastMessage}
          </div>
        )}

        <main className="main-scroll-pad min-h-[100dvh] w-full">
          {activeTab === 'home' && (
            <div key="tab-home" className="compass-view-enter">
            <HomeTab
              profile={profile}
              isOnline={isOnline}
              isStandalone={isStandaloneEffective}
              isNativeApp={isNativeApp}
              analytics={analytics}
              evaluatedSchedules={evaluatedSchedules}
              onToggleNightMode={handleToggleNightMode}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenInstallSheet={() => setIsInstallSheetOpen(true)}
              onSyncCalendarAlarm={() => void handleSyncCalendarAlarm()}
              onTestNativeAlarm={() => void handleTestNativeAlarm()}
              onNavigateToTriageVoice={() => {
                setTriageMode('hybrid');
                setActiveTab('triage');
              }}
              onNavigateToTree={(treeId) => {
                setTriageMode('fsm');
                setTargetTreeId(treeId);
                setActiveTab('triage');
              }}
              onNavigateToEsasForm={() => {
                setJournalSubTab('esas');
                setActiveTab('journal');
              }}
              onNavigateToMeds={() => {
                setJournalSubTab('meds');
                setActiveTab('journal');
              }}
              onNavigateToBrief={() => {
                setJournalSubTab('brief');
                setActiveTab('journal');
              }}
              onQuickSearchFact={(q) => {
                setFactSearchQuery(q);
                setActiveTab('education');
              }}
              onMarkMedTaken={handleMarkMedTaken}
              onSnoozeMed15m={handleSnoozeMed15m}
            />
            </div>
          )}

          {activeTab === 'triage' && (
            <div key="tab-triage" className="compass-view-enter pt-safe-top px-3.5">
              <TriageTab
                profile={profile}
                recentSessions={triageSessions}
                initialMode={triageMode}
                initialTreeId={targetTreeId}
                onClearInitialTree={() => setTargetTreeId(null)}
              />
            </div>
          )}

          {activeTab === 'journal' && (
            <div key="tab-journal" className="compass-view-enter pt-safe-top px-3.5">
              <JournalTab
                activeSubTab={journalSubTab}
                onChangeSubTab={setJournalSubTab}
                profile={profile}
                isStandalone={isStandaloneEffective}
                isNativeApp={isNativeApp}
                onOpenInstallSheet={() => setIsInstallSheetOpen(true)}
                onSyncCalendarAlarm={() => void handleSyncCalendarAlarm()}
                onTestNativeAlarm={() => void handleTestNativeAlarm()}
                esasLogs={esasLogs}
                evaluatedSchedules={evaluatedSchedules}
                medEvents={medEvents}
                consultationNotes={consultationNotes}
                analytics={analytics}
                rangeDays={rangeDays}
                onChangeRangeDays={setRangeDays}
                onMarkMedTaken={handleMarkMedTaken}
                onSnoozeMed15m={handleSnoozeMed15m}
                onNavigateToTree={(treeId) => {
                  setTriageMode('fsm');
                  setTargetTreeId(treeId);
                  setActiveTab('triage');
                }}
                onShowToast={showToast}
              />
            </div>
          )}

          {activeTab === 'education' && (
            <div key="tab-education" className="compass-view-enter pt-safe-top px-3.5">
              <EducationTab
                profile={profile}
                articles={factArticles}
                initialSearchQuery={factSearchQuery}
                onClearInitialQuery={() => setFactSearchQuery('')}
                onShowToast={showToast}
              />
            </div>
          )}

          {activeTab === 'caregiver' && (
            <div key="tab-caregiver" className="compass-view-enter pt-safe-top px-3.5">
              <CaregiverTab
                profile={profile}
                userEmail={session?.user?.email ?? null}
                isOnline={isOnline}
                onToggleNightMode={handleToggleNightMode}
                onOpenSettings={() => setIsSettingsOpen(true)}
                onReplayTour={handleReplayTour}
                onSignOut={handleSignOut}
                onShowToast={showToast}
              />
            </div>
          )}
        </main>

        <nav
          aria-label="Navigasi bawah smartphone"
          className="compass-surface pb-safe-nav fixed bottom-0 left-1/2 z-40 w-full max-w-[430px] -translate-x-1/2 border-t px-1.5 pt-1.5 backdrop-blur-lg"
        >
          <div className="grid grid-cols-5 gap-0.5">
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-tour={`nav-${id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    triggerHaptic();
                    setActiveTab(id);
                  }}
                  className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-1 text-[10.5px] font-bold ${
                    active
                      ? 'text-[#0b6e99] dark:text-sky-300'
                      : 'compass-ink-muted'
                  }`}
                >
                  <span
                    className={`flex h-7 w-10 items-center justify-center rounded-full transition-[background-color,transform] duration-180 ${
                      active ? 'bg-[#E6F3FB] scale-105 dark:bg-sky-400/20' : 'scale-100'
                    }`}
                  >
                    <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                  </span>
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          profile={profile}
          userEmail={session?.user?.email ?? null}
          schemaMissing={schemaMissing}
          manifest={manifest}
          onSignOut={handleSignOut}
          onShowToast={showToast}
        />

        <InstallAppSheet
          isOpen={isInstallSheetOpen}
          onClose={() => setIsInstallSheetOpen(false)}
          deferredPrompt={deferredInstallPrompt}
          onTriggerAndroidInstall={handleAndroidInstall}
          isStandalone={isStandaloneEffective}
          isNativeApp={isNativeApp}
        />

        <FirstRunDisclaimerModal
          isOpen={!hasAcceptedConsent}
          onAccept={handleAcceptConsent}
        />

        <AppTourOverlay
          isOpen={isTourOpen}
          isStandalone={isStandaloneEffective}
          onComplete={handleCompleteTour}
          onOpenInstallSheet={() => setIsInstallSheetOpen(true)}
        />
      </div>
    </>
  );
}

export default App;
