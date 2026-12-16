import { db } from '../db/database';
import { supabase } from './supabaseClient';
import type {
  ConsultationNote,
  EsasLog,
  MedicationEvent,
  MedicationSchedule,
  PatientProfile,
  TriageSession,
} from '../types/clinical';

export interface CloudPullResult {
  synced: boolean;
  schemaMissing: boolean;
  onboardingCompleted: boolean;
  restoredCounts: {
    esasLogs: number;
    medSchedules: number;
    medEvents: number;
    triageSessions: number;
    consultationNotes: number;
  };
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

async function getActiveUserId(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Pulls all medical care records owned by `userId` from Supabase (protected by RLS)
 * and restores local IndexedDB (`TeduhPaliatifDB`) — e.g. after login on a new phone or cleared browser cache.
 */
export async function pullUserDataFromCloud(userId: string): Promise<CloudPullResult> {
  const emptyCounts = {
    esasLogs: 0,
    medSchedules: 0,
    medEvents: 0,
    triageSessions: 0,
    consultationNotes: 0,
  };

  if (!supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const localProf = await db.patient_profile.get('primary');
    return {
      synced: false,
      schemaMissing: false,
      onboardingCompleted: Boolean(localProf?.onboarding_completed),
      restoredCounts: emptyCounts,
    };
  }

  const profileRes = await supabase
    .from('compass_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (profileRes.error) {
    if (isMissingTableError(profileRes.error)) {
      const localProf = await db.patient_profile.get('primary');
      return {
        synced: false,
        schemaMissing: true,
        onboardingCompleted: Boolean(localProf?.onboarding_completed),
        restoredCounts: emptyCounts,
      };
    }
    const localProf = await db.patient_profile.get('primary');
    return {
      synced: false,
      schemaMissing: false,
      onboardingCompleted: Boolean(localProf?.onboarding_completed),
      restoredCounts: emptyCounts,
    };
  }

  // Brand-new account with no profile row in cloud yet -> requires Onboarding!
  if (!profileRes.data) {
    return {
      synced: true,
      schemaMissing: false,
      onboardingCompleted: false,
      restoredCounts: emptyCounts,
    };
  }

  const [esasRes, schedRes, eventsRes, triageRes, notesRes] = await Promise.all([
    supabase.from('compass_esas_logs').select('*').eq('user_id', userId),
    supabase.from('compass_med_schedules').select('*').eq('user_id', userId),
    supabase.from('compass_med_events').select('*').eq('user_id', userId),
    supabase.from('compass_triage_sessions').select('*').eq('user_id', userId),
    supabase.from('compass_consultation_notes').select('*').eq('user_id', userId),
  ]);

  const row = profileRes.data as Record<string, unknown>;
  const hydratedProfile: PatientProfile = {
    id: 'primary',
    account_role: (row.account_role as PatientProfile['account_role']) || 'caregiver',
    nickname: String(row.nickname || 'Pasien'),
    patient_age: String(row.patient_age || ''),
    relationship: String(row.relationship || ''),
    caregiver_name: String(row.caregiver_name || 'Pengguna'),
    notif_enabled: row.notif_enabled !== false,
    dark_mode_2am: Boolean(row.dark_mode_2am),
    top_3_symptoms: Array.isArray(row.top_3_symptoms)
      ? (row.top_3_symptoms as PatientProfile['top_3_symptoms'])
      : ['pain', 'sob', 'tired'],
    emergency_contacts: Array.isArray(row.emergency_contacts)
      ? (row.emergency_contacts as PatientProfile['emergency_contacts'])
      : [{ id: 'ec-igd', role: 'IGD 119', name: 'Ambulans Darurat Nasional', phone: '119' }],
    onboarding_completed: Boolean(row.onboarding_completed),
    updated_at: String(row.updated_at || new Date().toISOString()),
  };

  const esasLogs: EsasLog[] = (esasRes.data ?? []).map((r: Record<string, unknown>) => ({
    log_id: String(r.log_id),
    timestamp: String(r.timestamp),
    date_key: String(r.date_key),
    filled_by: (r.filled_by as EsasLog['filled_by']) || 'Keluarga',
    scores: r.scores as EsasLog['scores'],
    other_label: String(r.other_label || ''),
    notes: String(r.notes || ''),
    time_block: (r.time_block as EsasLog['time_block']) || 'Pagi',
  }));

  const medSchedules: MedicationSchedule[] = (schedRes.data ?? []).map(
    (r: Record<string, unknown>) => ({
      schedule_id: String(r.schedule_id),
      med_name: String(r.med_name),
      dose_label: String(r.dose_label),
      category: (r.category as MedicationSchedule['category']) || 'Rutin',
      time_hhmm: String(r.time_hhmm),
      active_flag: r.active_flag !== false,
      created_at: String(r.created_at || new Date().toISOString()),
    })
  );

  const medEvents: MedicationEvent[] = (eventsRes.data ?? []).map(
    (r: Record<string, unknown>) => ({
      med_event_id: String(r.med_event_id),
      timestamp: String(r.timestamp),
      date_key: String(r.date_key),
      schedule_id: r.schedule_id ? String(r.schedule_id) : null,
      med_name: String(r.med_name),
      med_type: (r.med_type as MedicationEvent['med_type']) || 'scheduled',
      status: (r.status as MedicationEvent['status']) || 'taken',
      snoozed_until: typeof r.snoozed_until === 'number' ? r.snoozed_until : null,
      symptom_target: r.symptom_target as MedicationEvent['symptom_target'],
      pre_score: typeof r.pre_score === 'number' ? r.pre_score : undefined,
      post_score_60m: typeof r.post_score_60m === 'number' ? r.post_score_60m : null,
      post_recorded_at: r.post_recorded_at ? String(r.post_recorded_at) : null,
    })
  );

  const triageSessions: TriageSession[] = (triageRes.data ?? []).map(
    (r: Record<string, unknown>) => ({
      session_id: String(r.session_id),
      timestamp: String(r.timestamp),
      source: (r.source as TriageSession['source']) || 'offline_local',
      tree_id: r.tree_id ? String(r.tree_id) : null,
      symptom_label: String(r.symptom_label),
      urgency_result: (r.urgency_result as TriageSession['urgency_result']) || 'GREEN',
      headline: String(r.headline),
      transcript_or_path: Array.isArray(r.transcript_or_path)
        ? (r.transcript_or_path as string[])
        : [],
      reassess_outcome: r.reassess_outcome ? String(r.reassess_outcome) : undefined,
      time_block: (r.time_block as TriageSession['time_block']) || 'Pagi',
    })
  );

  const consultationNotes: ConsultationNote[] = (notesRes.data ?? []).map(
    (r: Record<string, unknown>) => ({
      note_id: String(r.note_id),
      created_at: String(r.created_at),
      question_text: String(r.question_text),
      is_discussed: Boolean(r.is_discussed),
      doctor_feedback: String(r.doctor_feedback || ''),
    })
  );

  await db.transaction(
    'rw',
    [
      db.patient_profile,
      db.esas_logs,
      db.med_schedules,
      db.med_events,
      db.triage_sessions,
      db.consultation_notes,
    ],
    async () => {
      await db.patient_profile.put(hydratedProfile);
      if (esasLogs.length > 0) await db.esas_logs.bulkPut(esasLogs);
      if (medSchedules.length > 0) await db.med_schedules.bulkPut(medSchedules);
      if (medEvents.length > 0) await db.med_events.bulkPut(medEvents);
      if (triageSessions.length > 0) await db.triage_sessions.bulkPut(triageSessions);
      if (consultationNotes.length > 0) await db.consultation_notes.bulkPut(consultationNotes);
    }
  );

  return {
    synced: true,
    schemaMissing: false,
    onboardingCompleted: Boolean(hydratedProfile.onboarding_completed),
    restoredCounts: {
      esasLogs: esasLogs.length,
      medSchedules: medSchedules.length,
      medEvents: medEvents.length,
      triageSessions: triageSessions.length,
      consultationNotes: consultationNotes.length,
    },
  };
}

/**
 * Pushes all current local IndexedDB records to Supabase Cloud (used when reconnecting online or manual sync).
 */
export async function pushAllLocalDataToCloud(
  explicitUserId?: string
): Promise<{ ok: boolean; schemaMissing?: boolean }> {
  const userId = explicitUserId ?? (await getActiveUserId());
  if (!supabase || !userId || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { ok: false };
  }

  const [profile, esasLogs, medSchedules, medEvents, triageSessions, notes] = await Promise.all([
    db.patient_profile.get('primary'),
    db.esas_logs.toArray(),
    db.med_schedules.toArray(),
    db.med_events.toArray(),
    db.triage_sessions.toArray(),
    db.consultation_notes.toArray(),
  ]);

  if (profile && profile.onboarding_completed) {
    const { error } = await supabase.from('compass_profiles').upsert({
      user_id: userId,
      account_role: profile.account_role || 'caregiver',
      nickname: profile.nickname,
      patient_age: profile.patient_age || '',
      relationship: profile.relationship || '',
      caregiver_name: profile.caregiver_name,
      notif_enabled: profile.notif_enabled,
      dark_mode_2am: profile.dark_mode_2am,
      top_3_symptoms: profile.top_3_symptoms,
      emergency_contacts: profile.emergency_contacts,
      onboarding_completed: Boolean(profile.onboarding_completed),
      updated_at: profile.updated_at,
    });
    if (error && isMissingTableError(error)) {
      return { ok: false, schemaMissing: true };
    }
  }

  await Promise.all([
    esasLogs.length > 0
      ? supabase
          .from('compass_esas_logs')
          .upsert(esasLogs.map((l) => ({ ...l, user_id: userId })))
      : Promise.resolve(),
    medSchedules.length > 0
      ? supabase
          .from('compass_med_schedules')
          .upsert(medSchedules.map((s) => ({ ...s, user_id: userId })))
      : Promise.resolve(),
    medEvents.length > 0
      ? supabase
          .from('compass_med_events')
          .upsert(medEvents.map((e) => ({ ...e, user_id: userId })))
      : Promise.resolve(),
    triageSessions.length > 0
      ? supabase
          .from('compass_triage_sessions')
          .upsert(triageSessions.map((t) => ({ ...t, user_id: userId })))
      : Promise.resolve(),
    notes.length > 0
      ? supabase
          .from('compass_consultation_notes')
          .upsert(notes.map((n) => ({ ...n, user_id: userId })))
      : Promise.resolve(),
  ]);

  return { ok: true };
}

// ============================================================================
// GRANULAR LOCAL-FIRST + BACKGROUND CLOUD SYNC MUTATIONS
// ============================================================================

export async function saveProfileLocalAndCloud(profile: PatientProfile): Promise<void> {
  await db.patient_profile.put(profile);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_profiles').upsert({
    user_id: userId,
    account_role: profile.account_role || 'caregiver',
    nickname: profile.nickname,
    patient_age: profile.patient_age || '',
    relationship: profile.relationship || '',
    caregiver_name: profile.caregiver_name,
    notif_enabled: profile.notif_enabled,
    dark_mode_2am: profile.dark_mode_2am,
    top_3_symptoms: profile.top_3_symptoms,
    emergency_contacts: profile.emergency_contacts,
    onboarding_completed: Boolean(profile.onboarding_completed),
    updated_at: profile.updated_at,
  });
}

export async function updateProfileFieldsLocalAndCloud(
  patch: Partial<PatientProfile>
): Promise<void> {
  const updatedPatch = { ...patch, updated_at: new Date().toISOString() };
  await db.patient_profile.update('primary', updatedPatch);
  const full = await db.patient_profile.get('primary');
  if (full) {
    await saveProfileLocalAndCloud(full);
  }
}

export async function saveEsasLogLocalAndCloud(entry: EsasLog): Promise<void> {
  await db.esas_logs.put(entry);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_esas_logs').upsert({ ...entry, user_id: userId });
}

export async function deleteEsasLogLocalAndCloud(logId: string): Promise<void> {
  await db.esas_logs.delete(logId);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_esas_logs').delete().eq('log_id', logId).eq('user_id', userId);
}

export async function saveMedScheduleLocalAndCloud(sched: MedicationSchedule): Promise<void> {
  await db.med_schedules.put(sched);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_med_schedules').upsert({ ...sched, user_id: userId });
}

export async function deleteMedScheduleLocalAndCloud(scheduleId: string): Promise<void> {
  await db.med_schedules.delete(scheduleId);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase
    .from('compass_med_schedules')
    .delete()
    .eq('schedule_id', scheduleId)
    .eq('user_id', userId);
}

export async function saveMedEventLocalAndCloud(ev: MedicationEvent): Promise<void> {
  await db.med_events.put(ev);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_med_events').upsert({ ...ev, user_id: userId });
}

export async function updateMedEventLocalAndCloud(
  medEventId: string,
  patch: Partial<MedicationEvent>
): Promise<void> {
  await db.med_events.update(medEventId, patch);
  const full = await db.med_events.get(medEventId);
  const userId = await getActiveUserId();
  if (!supabase || !userId || !full) return;
  void supabase.from('compass_med_events').upsert({ ...full, user_id: userId });
}

export async function saveTriageSessionLocalAndCloud(session: TriageSession): Promise<void> {
  await db.triage_sessions.put(session);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_triage_sessions').upsert({ ...session, user_id: userId });
}

export async function updateTriageSessionLocalAndCloud(
  sessionId: string,
  patch: Partial<TriageSession>
): Promise<void> {
  await db.triage_sessions.update(sessionId, patch);
  const full = await db.triage_sessions.get(sessionId);
  const userId = await getActiveUserId();
  if (!supabase || !userId || !full) return;
  void supabase.from('compass_triage_sessions').upsert({ ...full, user_id: userId });
}

export async function saveConsultationNoteLocalAndCloud(note: ConsultationNote): Promise<void> {
  await db.consultation_notes.put(note);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase.from('compass_consultation_notes').upsert({ ...note, user_id: userId });
}

export async function updateConsultationNoteLocalAndCloud(
  noteId: string,
  patch: Partial<ConsultationNote>
): Promise<void> {
  await db.consultation_notes.update(noteId, patch);
  const full = await db.consultation_notes.get(noteId);
  const userId = await getActiveUserId();
  if (!supabase || !userId || !full) return;
  void supabase.from('compass_consultation_notes').upsert({ ...full, user_id: userId });
}

export async function deleteConsultationNoteLocalAndCloud(noteId: string): Promise<void> {
  await db.consultation_notes.delete(noteId);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void supabase
    .from('compass_consultation_notes')
    .delete()
    .eq('note_id', noteId)
    .eq('user_id', userId);
}
