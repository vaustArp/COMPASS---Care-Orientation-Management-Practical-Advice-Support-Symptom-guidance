import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  MessageSquarePlus,
  Plus,
  Printer,
  Send,
  Share2,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  ConsultationNote,
  DetectedSymptomKey,
  EsasLog,
  EsasScores,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
} from '../types/clinical';
import {
  deleteConsultationNoteLocalAndCloud,
  deleteEsasLogLocalAndCloud,
  deleteMedScheduleLocalAndCloud,
  saveConsultationNoteLocalAndCloud,
  saveEsasLogLocalAndCloud,
  saveMedEventLocalAndCloud,
  saveMedScheduleLocalAndCloud,
  updateConsultationNoteLocalAndCloud,
  updateMedEventLocalAndCloud,
} from '../services/cloudSync';
import {
  ESAS_DIMENSIONS,
  generateWhatsAppBriefText,
  type FullClinicalAnalytics,
} from '../services/analyticsEngine';
import { recordMedGiver } from '../services/handoffLog';
import {
  playSoftMedicationChime,
  type EvaluatedScheduleStatus,
} from '../services/medicationEngine';
import { formatDateTimeID, getLocalDateKey, getTimeBlock } from '../utils/dateUtils';
import { generateEntityId, sanitizePhoneForWhatsApp } from '../utils/idUtils';
import { DoctorBriefPrintSheet } from './DoctorBriefPrintSheet';

export type JournalSubTab = 'esas' | 'meds' | 'notes' | 'brief';

interface JournalTabProps {
  activeSubTab: JournalSubTab;
  onChangeSubTab: (sub: JournalSubTab) => void;
  profile: PatientProfile;
  isStandalone: boolean;
  isNativeApp?: boolean;
  onOpenInstallSheet: () => void;
  onSyncCalendarAlarm: () => void;
  onTestNativeAlarm?: () => void;
  esasLogs: EsasLog[];
  evaluatedSchedules: EvaluatedScheduleStatus[];
  medEvents: MedicationEvent[];
  consultationNotes: ConsultationNote[];
  analytics: FullClinicalAnalytics;
  rangeDays: 7 | 14 | 30;
  onChangeRangeDays: (d: 7 | 14 | 30) => void;
  onMarkMedTaken: (schedule: MedicationSchedule) => void;
  onSnoozeMed15m: (schedule: MedicationSchedule) => void;
  onNavigateToTree: (treeId: DetectedSymptomKey) => void;
  onShowToast: (msg: string) => void;
}

const INITIAL_SCORES: EsasScores = {
  pain: 0,
  tired: 0,
  drowsy: 0,
  nausea: 0,
  appetite: 0,
  sob: 0,
  depression: 0,
  anxiety: 0,
  wellbeing: 0,
  other_score: 0,
};

export const JournalTab: React.FC<JournalTabProps> = ({
  activeSubTab,
  onChangeSubTab,
  profile,
  isNativeApp = false,
  onOpenInstallSheet,
  onSyncCalendarAlarm,
  onTestNativeAlarm,
  esasLogs,
  evaluatedSchedules,
  medEvents,
  consultationNotes,
  analytics,
  rangeDays,
  onChangeRangeDays,
  onMarkMedTaken,
  onSnoozeMed15m,
  onNavigateToTree,
  onShowToast,
}) => {
  // ESAS-R Form State
  const [scores, setScores] = useState<EsasScores>(INITIAL_SCORES);
  const [filledBy, setFilledBy] = useState<EsasLog['filled_by']>('Keluarga');
  const [otherLabel, setOtherLabel] = useState('Sembelit / Konstipasi');
  const [notes, setNotes] = useState('');
  const [severeAlertSymptom, setSevereAlertSymptom] = useState<DetectedSymptomKey | null>(null);

  // Add Scheduled Med Form State
  const [showAddSchedule, setShowAddSchedule] = useState(false);
  const [newMedName, setNewMedName] = useState('');
  const [newDoseLabel, setNewDoseLabel] = useState('');
  const [newMedCategory, setNewMedCategory] = useState<'Rutin' | 'Pendukung'>('Rutin');
  const [newMedTime, setNewMedTime] = useState('12:00');

  // Rescue Dose Form State
  const [rescueMedName, setRescueMedName] = useState('Obat Tambahan Sesuai Resep');
  const [rescueTarget, setRescueTarget] = useState<'Nyeri' | 'Sesak' | 'Mual' | 'Lainnya'>('Nyeri');
  const [rescuePreScore, setRescuePreScore] = useState<number>(7);
  const [postScoreDrafts, setPostScoreDrafts] = useState<Record<string, number>>({});

  // Agenda Consultation Note State
  const [newQuestion, setNewQuestion] = useState('');
  const questionInputRef = useRef<HTMLInputElement | null>(null);
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const feedbackTimersRef = useRef<Record<string, number>>({});
  const [pendingDeleteKey, setPendingDeleteKey] = useState<string | null>(null);

  useEffect(() => {
    const timers = feedbackTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const handleFeedbackChange = (noteId: string, value: string) => {
    setFeedbackDrafts((prev) => ({ ...prev, [noteId]: value }));
    const existingTimer = feedbackTimersRef.current[noteId];
    if (existingTimer) window.clearTimeout(existingTimer);
    feedbackTimersRef.current[noteId] = window.setTimeout(() => {
      void updateConsultationNoteLocalAndCloud(noteId, { doctor_feedback: value });
      delete feedbackTimersRef.current[noteId];
    }, 600);
  };

  const handleFeedbackBlur = (noteId: string) => {
    const existingTimer = feedbackTimersRef.current[noteId];
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      delete feedbackTimersRef.current[noteId];
    }
    if (noteId in feedbackDrafts) {
      void updateConsultationNoteLocalAndCloud(noteId, {
        doctor_feedback: feedbackDrafts[noteId],
      });
    }
  };

  const handleSaveEsas = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date();
    const entry: EsasLog = {
      log_id: generateEntityId('esas'),
      timestamp: now.toISOString(),
      date_key: getLocalDateKey(now),
      filled_by: filledBy,
      scores: { ...scores },
      other_label: otherLabel.trim() || 'Gejala Lain',
      notes: notes.trim(),
      time_block: getTimeBlock(now),
    };

    await saveEsasLogLocalAndCloud(entry);
    onShowToast('Catatan keluhan hari ini tersimpan.');

    if (scores.sob >= 7) {
      setSevereAlertSymptom('sesak_napas');
    } else if (scores.pain >= 7) {
      setSevereAlertSymptom('nyeri_mendadak');
    } else if (scores.nausea >= 7) {
      setSevereAlertSymptom('mual_muntah');
    } else {
      setSevereAlertSymptom(null);
    }
    setScores({ ...INITIAL_SCORES });
    setNotes('');
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMedName.trim() || !newMedTime) return;
    const sched: MedicationSchedule = {
      schedule_id: generateEntityId('sched'),
      med_name: newMedName.trim(),
      dose_label:
        newDoseLabel.trim() || 'Sesuai aturan pakai pada etiket resep dokter (Jangan ubah dosis)',
      category: newMedCategory,
      time_hhmm: newMedTime,
      active_flag: true,
      created_at: new Date().toISOString(),
    };
    await saveMedScheduleLocalAndCloud(sched);
    setNewMedName('');
    setNewDoseLabel('');
    setShowAddSchedule(false);
    onShowToast('Jadwal obat baru berhasil ditambahkan.');
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    await deleteMedScheduleLocalAndCloud(scheduleId);
    setPendingDeleteKey(null);
    onShowToast('Jadwal obat dihapus.');
  };

  const handleLogRescueDose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescueMedName.trim()) return;
    const now = new Date();
    const event: MedicationEvent = {
      med_event_id: generateEntityId('rescue'),
      timestamp: now.toISOString(),
      date_key: getLocalDateKey(now),
      schedule_id: null,
      med_name: rescueMedName.trim(),
      med_type: 'rescue',
      status: 'taken',
      snoozed_until: null,
      symptom_target: rescueTarget,
      pre_score: rescuePreScore,
      post_score_60m: null,
      post_recorded_at: null,
    };
    await saveMedEventLocalAndCloud(event);
    void recordMedGiver(event, profile.caregiver_name); // tambahan: catat siapa pemberi (aman, tidak melempar error)
    onShowToast('Pemberian obat tambahan tercatat. Cek kembali kondisi pasien dalam 60 menit.');
  };

  const handleSavePost60mScore = async (medEventId: string, displayedDefaultVal: number) => {
    const val = postScoreDrafts[medEventId] ?? displayedDefaultVal;
    await updateMedEventLocalAndCloud(medEventId, {
      post_score_60m: val,
      post_recorded_at: new Date().toISOString(),
    });
    setPostScoreDrafts((prev) => {
      const next = { ...prev };
      delete next[medEventId];
      return next;
    });
    onShowToast(`Skor evaluasi 60 menit (${val}/10) tersimpan.`);
  };

  const handleAddConsultationNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim()) {
      onShowToast('Tulis pertanyaan untuk dokter terlebih dahulu.');
      questionInputRef.current?.focus();
      return;
    }
    const note: ConsultationNote = {
      note_id: generateEntityId('note'),
      created_at: new Date().toISOString(),
      question_text: newQuestion.trim(),
      is_discussed: false,
      doctor_feedback: '',
    };
    await saveConsultationNoteLocalAndCloud(note);
    setNewQuestion('');
    onShowToast('Pertanyaan ditambahkan ke Agenda Kontrol Dokter.');
  };

  const handleRequestBrowserNotif = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      onShowToast('Browser perangkat ini menggunakan spanduk pengingat dalam aplikasi.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      onShowToast('Notifikasi pengingat obat browser diaktifkan.');
    } else {
      onShowToast('Izin notifikasi browser ditolak; alarm dalam aplikasi tetap aktif.');
    }
  };

  const undiscussedNotes = consultationNotes.filter((n) => !n.is_discussed);
  const rescueEvents = medEvents
    .filter((e) => e.med_type === 'rescue')
    .sort((a, b) => (a.timestamp > b.timestamp ? -1 : 1));

  const handleCopyWhatsApp = async () => {
    const text = generateWhatsAppBriefText({
      profile,
      analytics,
      undiscussedNotes,
    });
    try {
      await navigator.clipboard.writeText(text);
      onShowToast('Ringkasan WhatsApp berhasil disalin ke papan klip.');
    } catch {
      onShowToast('Gagal menyalin otomatis. Gunakan tombol Kirim WA.');
    }
  };

  const handleNativeShareBrief = async () => {
    const text = generateWhatsAppBriefText({
      profile,
      analytics,
      undiscussedNotes,
    });
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Ringkasan Kontrol COMPASS - ${profile.nickname}`,
          text,
        });
        return;
      } catch {
        // User cancelled share sheet or unavailable
      }
    }
    await handleCopyWhatsApp();
  };

  const handleSendWhatsApp = () => {
    const text = generateWhatsAppBriefText({
      profile,
      analytics,
      undiscussedNotes,
    });
    const doctorContact = profile.emergency_contacts.find(
      (c) => c.role.toLowerCase().includes('dokter') || c.role.toLowerCase().includes('paliatif')
    );
    const cleanPhone = doctorContact ? sanitizePhoneForWhatsApp(doctorContact.phone) : '';
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Sub-Navigation Pills */}
      <div className="compass-surface rounded-3xl p-4">
        <h1 className="text-xl font-extrabold compass-heading">Jurnal Harian, Obat & Laporan Dokter</h1>
        <p className="text-xs compass-ink-secondary">
          Catat keluhan harian, jadwal obat, dan ringkasan untuk kontrol dokter
        </p>

        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'esas', label: 'Keluhan Harian' },
              { id: 'meds', label: 'Jadwal & Obat' },
              { id: 'notes', label: `Agenda (${undiscussedNotes.length})` },
              { id: 'brief', label: 'Laporan Konsultasi' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeSubTab(tab.id)}
              className={`min-h-11 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                activeSubTab === tab.id
                  ? 'bg-sky-700 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB 1: ESAS-R FORM */}
      {activeSubTab === 'esas' && (
        <section key="journal-esas" className="compass-view-enter compass-surface-mist rounded-3xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold compass-heading">
                Catatan Keluhan Harian
              </h2>
              <p className="text-xs compass-ink-secondary">
                0 = Tidak ada keluhan · 10 = Keluhan paling berat
              </p>
            </div>
          </div>

          {severeAlertSymptom && (
            <div className="mt-3 rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-rose-950">
              <p className="text-xs font-extrabold">
                Skor keluhan cukup berat (≥7) baru saja tercatat. Apakah Anda butuh panduan langkah penanganan sekarang?
              </p>
              <button
                type="button"
                onClick={() => onNavigateToTree(severeAlertSymptom)}
                className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700"
              >
                Buka Panduan Keluhan
              </button>
            </div>
          )}

          <form onSubmit={handleSaveEsas} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-bold compass-ink">Diisi Oleh</label>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {(['Keluarga', 'Pasien', 'Dibantu Nakes'] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setFilledBy(role)}
                    className={`min-h-11 rounded-xl border px-2.5 py-2 text-xs font-bold ${
                      filledBy === role
                        ? 'border-sky-600 bg-sky-700 text-white'
                        : 'compass-subtle compass-ink'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {ESAS_DIMENSIONS.map((dim) => {
                const val = scores[dim.key];
                const badgeClass =
                  val >= 7
                    ? 'bg-rose-600 text-white'
                    : val >= 4
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-emerald-600 text-white';

                return (
                  <div key={dim.key} className="compass-subtle rounded-2xl p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`slider-${dim.key}`}
                        className="text-xs font-bold compass-ink"
                      >
                        {dim.label}
                      </label>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${badgeClass}`}
                      >
                        {val}/10
                      </span>
                    </div>
                    <input
                      id={`slider-${dim.key}`}
                      type="range"
                      min={0}
                      max={10}
                      step={1}
                      value={val}
                      onChange={(e) =>
                        setScores((prev) => ({
                          ...prev,
                          [dim.key]: Number(e.target.value),
                        }))
                      }
                      className="compass-slider mt-2.5 w-full"
                    />
                  </div>
                );
              })}

              {/* 10th ESAS-R Dimension: Gejala Lainnya */}
              <div className="compass-subtle rounded-2xl p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={otherLabel}
                    onChange={(e) => setOtherLabel(e.target.value)}
                    aria-label="Nama gejala tambahan"
                    placeholder="Gejala tambahan (mis. Sembelit)"
                    className="w-full border-b border-slate-300 bg-transparent text-xs font-bold compass-ink focus:outline-none"
                  />
                  <span className="shrink-0 rounded-full bg-slate-700 px-2.5 py-0.5 text-xs font-extrabold text-white">
                    {scores.other_score}/10
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={1}
                  value={scores.other_score}
                  aria-label="Skor gejala tambahan"
                  onChange={(e) =>
                    setScores((prev) => ({
                      ...prev,
                      other_score: Number(e.target.value),
                    }))
                  }
                  className="compass-slider mt-2.5 w-full"
                />
              </div>
            </div>

            <div>
              <label htmlFor="esas-notes" className="block text-xs font-bold compass-ink">
                Catatan Konteks Singkat (Opsional)
              </label>
              <textarea
                id="esas-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Nyeri muncul setelah duduk lama, atau pasien tidur cukup nyenyak siang ini..."
                className="compass-subtle mt-1.5 w-full rounded-2xl p-3 text-xs compass-ink"
              />
            </div>

            <button
              type="submit"
              className="min-h-12 w-full rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700"
            >
              Simpan Catatan Hari Ini
            </button>
          </form>

          {/* Recent ESAS Logs */}
          {esasLogs.length > 0 && (
            <div className="mt-6 border-t border-slate-200/70 pt-4">
              <h3 className="text-xs font-extrabold compass-heading">
                Riwayat Catatan Terbaru ({esasLogs.length})
              </h3>
              <div className="mt-2.5 space-y-2">
                {esasLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.log_id}
                    className="compass-subtle flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold compass-ink">
                        {log.date_key} ({log.time_block}) · oleh {log.filled_by}
                      </p>
                      <p className="mt-0.5 compass-ink-secondary">
                        Nyeri: <strong>{log.scores.pain}</strong> · Sesak:{' '}
                        <strong>{log.scores.sob}</strong> · Lelah:{' '}
                        <strong>{log.scores.tired}</strong> · Mual:{' '}
                        <strong>{log.scores.nausea}</strong>
                        {log.notes ? ` — "${log.notes}"` : ''}
                      </p>
                    </div>
                    {pendingDeleteKey === `esas:${log.log_id}` ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteEsasLogLocalAndCloud(log.log_id);
                            setPendingDeleteKey(null);
                            onShowToast('Catatan keluhan dihapus.');
                          }}
                          className="min-h-9 rounded-lg bg-rose-600 px-2.5 text-[11px] font-bold text-white"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteKey(null)}
                          className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteKey(`esas:${log.log_id}`)}
                        aria-label={`Hapus catatan ESAS ${log.date_key}`}
                        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 2: SCHEDULED MEDS & RESCUE DOSE */}
      {activeSubTab === 'meds' && (
        <div className="space-y-4">
          {/* Scheduled Medications */}
          <section className="compass-view-enter compass-surface-mist rounded-3xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold compass-heading">
                  Jadwal Obat Rutin & Pendukung
                </h2>
                <p className="text-xs compass-ink-secondary">
                  Pantau jadwal minum obat pasien sesuai resep dokter
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playSoftMedicationChime();
                    onShowToast('Memutar bunyi lonceng lembut pengingat obat (C5-E5-G5).');
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#D8ECFF] bg-[#EFF7FF] px-3 py-2 text-xs font-bold text-[#0b6e99]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Uji Lonceng
                </button>
                <button
                  type="button"
                  onClick={handleRequestBrowserNotif}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  <Bell className="h-3.5 w-3.5" />
                  Izin Notif
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddSchedule((v) => !v)}
                  className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[#0b6e99] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Jadwal
                </button>
              </div>
            </div>

            {/* Native APK Locked-Screen Alarm Activation Card */}
            <div className="mt-3.5 rounded-2xl border border-[#D8ECFF] bg-[#F4F9FF] p-3.5 dark:border-sky-800/60 dark:bg-sky-950/40">
              {!isNativeApp ? (
                <div className="space-y-2">
                  <p className="text-xs font-bold compass-heading">
                    Aktifkan Alarm Obat Saat HP Terkunci
                  </p>
                  <p className="text-xs leading-relaxed compass-ink-secondary">
                    Download aplikasi Android COMPASS (.apk) agar alarm berbunyi langsung saat terkunci.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenInstallSheet}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0b6e99] px-4 py-2.5 text-xs font-bold text-white"
                  >
                    Download Aplikasi Android (.apk)
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs font-bold compass-heading">
                    Alarm Obat Layar Terkunci (Offline)
                  </p>
                  <p className="text-xs leading-relaxed compass-ink-secondary">
                    Aktifkan alarm harian langsung di HP agar tetap bunyi meski layar terkunci.
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={onSyncCalendarAlarm}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white"
                    >
                      <Bell className="h-4 w-4" />
                      Aktifkan Semua Alarm
                    </button>
                    {onTestNativeAlarm && (
                      <button
                        type="button"
                        onClick={onTestNativeAlarm}
                        className="compass-subtle inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold compass-heading"
                      >
                        Uji Alarm (5 Detik)
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {showAddSchedule && (
              <form
                onSubmit={handleAddSchedule}
                className="compass-subtle mt-3.5 space-y-3 rounded-2xl p-4"
              >
                <p className="text-xs font-bold text-sky-800">
                  Salin nama obat dan aturan pakai persis sesuai etiket resep dokter.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="med-name-in" className="block text-xs font-bold compass-ink">
                      Nama Obat Resep
                    </label>
                    <input
                      id="med-name-in"
                      type="text"
                      required
                      value={newMedName}
                      onChange={(e) => setNewMedName(e.target.value)}
                      placeholder="Contoh: Morfin Lepas Lambat / Laktulosa"
                      className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="med-time-in" className="block text-xs font-bold compass-ink">
                        Jam (24j)
                      </label>
                      <input
                        id="med-time-in"
                        type="time"
                        required
                        value={newMedTime}
                        onChange={(e) => setNewMedTime(e.target.value)}
                        className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="med-cat-in" className="block text-xs font-bold compass-ink">
                        Kategori
                      </label>
                      <select
                        id="med-cat-in"
                        value={newMedCategory}
                        onChange={(e) =>
                          setNewMedCategory(e.target.value as 'Rutin' | 'Pendukung')
                        }
                        className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2 text-xs text-slate-900"
                      >
                        <option value="Rutin">Rutin</option>
                        <option value="Pendukung">Pendukung</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div>
                  <label htmlFor="med-dose-in" className="block text-xs font-bold compass-ink">
                    Catatan Etiket Resep
                  </label>
                  <input
                    id="med-dose-in"
                    type="text"
                    value={newDoseLabel}
                    onChange={(e) => setNewDoseLabel(e.target.value)}
                    placeholder="Contoh: 1 tablet utuh sesudah makan, jangan digerus (Sesuai Resep)"
                    className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-11 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white"
                >
                  Simpan Jadwal Obat
                </button>
              </form>
            )}

            <div className="mt-4 space-y-2.5">
              {evaluatedSchedules.length === 0 ? (
                <div className="compass-subtle rounded-2xl p-5 text-center">
                  <p className="text-xs font-bold compass-ink">
                    Belum Ada Jadwal Obat Rutin
                  </p>
                  <p className="mt-1 text-xs compass-ink-secondary">
                    Ketuk <strong>+ Tambah Jadwal</strong> untuk mencatat jadwal obat sesuai resep dokter.
                  </p>
                </div>
              ) : (
                evaluatedSchedules.map((item) => {
                const { schedule, status, remainingSnoozeMinutes, guardrailWarning } = item;
                return (
                  <div
                    key={schedule.schedule_id}
                    className={`rounded-2xl border p-3.5 ${
                      status === 'OVERDUE_30'
                        ? 'border-rose-400 bg-rose-50 text-slate-950'
                        : 'compass-subtle'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-extrabold">{schedule.time_hhmm}</span>
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              {schedule.category}
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                              status === 'DONE'
                                ? 'bg-emerald-600 text-white'
                                : status === 'OVERDUE_30'
                                  ? 'bg-rose-600 text-white'
                                  : status === 'DUE'
                                    ? 'bg-sky-600 text-white'
                                    : 'bg-amber-100 text-amber-950'
                            }`}
                          >
                            {status === 'DONE' && 'Sudah Diminum'}
                            {status === 'OVERDUE_30' && 'Terlewat'}
                            {status === 'DUE' && 'Waktunya Minum'}
                            {status === 'SNOOZED' && `Ditunda (${remainingSnoozeMinutes} mnt)`}
                            {status === 'SOON' && 'Segera (<30 mnt)'}
                            {status === 'UPCOMING' && 'Terjadwal'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold leading-snug">{schedule.med_name}</p>
                        <p className="mt-0.5 text-xs leading-snug opacity-80">{schedule.dose_label}</p>
                        {guardrailWarning && (
                          <p className="mt-2 flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-100 px-3 py-1.5 text-xs font-extrabold text-rose-900">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>{guardrailWarning}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {status !== 'DONE' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onMarkMedTaken(schedule)}
                              className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Diminum
                            </button>
                            <button
                              type="button"
                              onClick={() => onSnoozeMed15m(schedule)}
                              className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                            >
                              <Clock className="h-3.5 w-3.5" />
                              15 mnt
                            </button>
                          </>
                        )}
                        {pendingDeleteKey === `sched:${schedule.schedule_id}` ? (
                          <div className="ml-auto flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteSchedule(schedule.schedule_id)}
                              className="min-h-10 rounded-xl bg-rose-600 px-2.5 text-[11px] font-bold text-white"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteKey(null)}
                              className="min-h-10 rounded-xl border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteKey(`sched:${schedule.schedule_id}`)}
                            aria-label={`Hapus jadwal ${schedule.med_name}`}
                            className="ml-auto inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-rose-600 hover:bg-rose-100/60"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
              )}
            </div>
          </section>

          {/* Rescue Dose Logger & 60-Minute Evaluation */}
          <section className="compass-surface rounded-3xl p-4 sm:p-5">
            <h2 className="text-base font-extrabold compass-heading">
              Pencatat Obat Tambahan & Kondisi 60 Menit
            </h2>
            <p className="text-xs compass-ink-secondary">
              Catat obat tambahan sesuai resep untuk memantau kondisi pasien.
            </p>

            {analytics.rescue.priorityFlag && (
              <div className="mt-3 rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-xs font-extrabold text-rose-950">
                Perhatian untuk Dokter: {analytics.rescue.priorityReason}
              </div>
            )}

            <form onSubmit={handleLogRescueDose} className="compass-subtle mt-3.5 space-y-3 rounded-2xl p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="rescue-name" className="block text-xs font-bold compass-ink">
                    Nama Obat Tambahan (Sesuai Resep)
                  </label>
                  <input
                    id="rescue-name"
                    type="text"
                    required
                    value={rescueMedName}
                    onChange={(e) => setRescueMedName(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="rescue-target" className="block text-xs font-bold compass-ink">
                    Keluhan Sasaran
                  </label>
                  <select
                    id="rescue-target"
                    value={rescueTarget}
                    onChange={(e) =>
                      setRescueTarget(e.target.value as 'Nyeri' | 'Sesak' | 'Mual' | 'Lainnya')
                    }
                    className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                  >
                    <option value="Nyeri">Nyeri</option>
                    <option value="Sesak">Sesak</option>
                    <option value="Mual">Mual</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-bold compass-ink">
                  <label htmlFor="rescue-pre-slider">Skor Keluhan Sebelum Obat (1–10)</label>
                  <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-white">
                    {rescuePreScore}/10
                  </span>
                </div>
                <input
                  id="rescue-pre-slider"
                  type="range"
                  min={1}
                  max={10}
                  value={rescuePreScore}
                  onChange={(e) => setRescuePreScore(Number(e.target.value))}
                  className="compass-slider mt-2 w-full"
                />
              </div>

              <button
                type="submit"
                className="min-h-12 w-full rounded-2xl bg-sky-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-sky-800"
              >
                + Catat Pemberian Obat Tambahan
              </button>
            </form>

            {rescueEvents.length > 0 && (
              <div className="mt-4 space-y-2.5">
                <h3 className="text-xs font-extrabold compass-heading">
                  Riwayat Obat Tambahan & Cek 60 Menit ({rescueEvents.length})
                </h3>
                {rescueEvents.slice(0, 6).map((ev) => {
                  const hasPost = typeof ev.post_score_60m === 'number';
                  const draftVal = postScoreDrafts[ev.med_event_id] ?? Math.max(0, (ev.pre_score ?? 6) - 3);
                  const delta =
                    hasPost && typeof ev.pre_score === 'number'
                      ? ev.pre_score - (ev.post_score_60m as number)
                      : null;

                  return (
                    <div key={ev.med_event_id} className="compass-subtle rounded-2xl p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold compass-ink">
                            {ev.symptom_target ?? 'Nyeri'} · {ev.med_name}
                          </span>
                          <span className="ml-2 compass-ink-muted">
                            ({formatDateTimeID(ev.timestamp)})
                          </span>
                        </div>
                        <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-bold text-slate-800">
                          Skor Awal: {ev.pre_score}/10
                        </span>
                      </div>

                      {hasPost ? (
                        <p className="mt-1.5 font-semibold text-emerald-700">
                          Skor 60 Menit Kemudian: {ev.post_score_60m}/10 · Turun{' '}
                          <strong>{delta} poin</strong>{' '}
                          {delta !== null && delta < 2 ? '(Belum Banyak Membaik)' : '(Membaik)'}
                        </p>
                      ) : (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-2.5 text-slate-900">
                          <label
                            htmlFor={`post-60m-${ev.med_event_id}`}
                            className="text-[11px] font-bold"
                          >
                            Skor setelah 60 mnt: {draftVal}/10
                          </label>
                          <input
                            id={`post-60m-${ev.med_event_id}`}
                            type="range"
                            min={0}
                            max={10}
                            value={draftVal}
                            onChange={(e) =>
                              setPostScoreDrafts((prev) => ({
                                ...prev,
                                [ev.med_event_id]: Number(e.target.value),
                              }))
                            }
                            className="compass-slider flex-1 min-w-[110px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePost60mScore(ev.med_event_id, draftVal)}
                            className="min-h-10 rounded-xl bg-sky-700 px-3 py-1.5 text-[11px] font-bold text-white"
                          >
                            Simpan Skor
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB 3: CONSULTATION NOTES AGENDA */}
      {activeSubTab === 'notes' && (
        <section key="journal-notes" className="compass-view-enter compass-surface-mist rounded-3xl p-4 sm:p-5">
          <h2 className="text-base font-extrabold compass-heading">
            Agenda Pertanyaan Kontrol Dokter
          </h2>
          <p className="text-xs compass-ink-secondary">
            Pertanyaan yang belum selesai dibahas otomatis masuk ke Laporan Konsultasi Dokter.
          </p>

          <form onSubmit={handleAddConsultationNote} className="mt-3.5 flex flex-col gap-2 sm:flex-row">
            <input
              ref={questionInputRef}
              type="text"
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="Tulis pertanyaan untuk dokter onkologi / tim paliatif..."
              aria-label="Tulis pertanyaan baru untuk dokter"
              className="compass-subtle min-h-12 flex-1 rounded-2xl px-3.5 text-xs compass-ink"
            />
            <button
              type="submit"
              className="inline-flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-sky-700 px-4 py-2.5 text-xs font-extrabold text-white"
            >
              <MessageSquarePlus className="h-4 w-4" />
              Tambah Agenda
            </button>
          </form>

          <div className="mt-4 space-y-2.5">
            {consultationNotes.map((note) => (
              <div
                key={note.note_id}
                className="compass-subtle flex items-start justify-between gap-3 rounded-2xl p-3.5"
              >
                <button
                  type="button"
                  onClick={() =>
                    updateConsultationNoteLocalAndCloud(note.note_id, {
                      is_discussed: !note.is_discussed,
                    })
                  }
                  aria-label={`Tandai pertanyaan ${note.is_discussed ? 'belum' : 'sudah'} dibahas`}
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                    note.is_discussed
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-400 bg-white'
                  }`}
                >
                  {note.is_discussed && <Check className="h-4 w-4" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-xs font-bold leading-relaxed ${
                      note.is_discussed ? 'line-through compass-ink-muted' : 'compass-ink'
                    }`}
                  >
                    {note.question_text}
                  </p>
                  <input
                    type="text"
                    value={feedbackDrafts[note.note_id] ?? note.doctor_feedback}
                    onChange={(e) => handleFeedbackChange(note.note_id, e.target.value)}
                    onBlur={() => handleFeedbackBlur(note.note_id)}
                    placeholder="Catatan jawaban dokter saat kontrol..."
                    aria-label="Catatan jawaban dokter"
                    className="mt-1.5 w-full border-b border-slate-300/70 bg-transparent py-1 text-[11px] compass-ink-secondary focus:outline-none"
                  />
                </div>
                {pendingDeleteKey === `note:${note.note_id}` ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteConsultationNoteLocalAndCloud(note.note_id);
                        setPendingDeleteKey(null);
                        onShowToast('Pertanyaan dihapus.');
                      }}
                      className="min-h-9 rounded-lg bg-rose-600 px-2.5 text-[11px] font-bold text-white"
                    >
                      Hapus
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteKey(null)}
                      className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteKey(`note:${note.note_id}`)}
                    aria-label="Hapus pertanyaan agenda"
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SUB-TAB 4: CLIENT-SIDE ANALYTICS & 1-PAGE DOCTOR VISIT BRIEF */}
      {activeSubTab === 'brief' && (
        <div key="journal-brief" className="compass-view-enter space-y-4">
          <section className="compass-surface-mist rounded-3xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold compass-heading">
                  Laporan Konsultasi Dokter (PDF & WhatsApp)
                </h2>
                <p className="text-xs compass-ink-secondary">
                  Ringkasan perkembangan keluhan & obat untuk dibawa saat kontrol
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                {([7, 14, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onChangeRangeDays(d)}
                    className={`min-h-10 rounded-lg px-3 py-1.5 text-xs font-bold ${
                      rangeDays === d
                        ? 'bg-sky-700 text-white'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {d} Hari
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-sky-700 px-3 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-[0.98]"
              >
                <Printer className="h-4 w-4 shrink-0" />
                Simpan PDF (A4)
              </button>
              <button
                type="button"
                onClick={handleSendWhatsApp}
                className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-3 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-[0.98]"
              >
                <Send className="h-4 w-4 shrink-0" />
                Kirim WhatsApp
              </button>
              <button
                type="button"
                onClick={handleNativeShareBrief}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-extrabold text-sky-900 active:scale-[0.98]"
              >
                <Share2 className="h-4 w-4 shrink-0" />
                Bagikan (iOS/Android)
              </button>
              <button
                type="button"
                onClick={handleCopyWhatsApp}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 active:scale-[0.98]"
              >
                <ClipboardCopy className="h-4 w-4 shrink-0" />
                Salin Teks WA
              </button>
            </div>
          </section>

          <DoctorBriefPrintSheet
            profile={profile}
            analytics={analytics}
            undiscussedNotes={undiscussedNotes}
          />
        </div>
      )}
    </div>
  );
};
