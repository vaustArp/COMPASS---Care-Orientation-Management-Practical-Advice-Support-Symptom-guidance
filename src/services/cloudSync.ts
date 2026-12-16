import {
  db,
  type PendingSyncDeletion,
  type SyncDeletableIdColumn,
  type SyncDeletableTable,
} from '../db/database';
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
  partialError?: boolean;
  onboardingCompleted: boolean;
  restoredCounts: {
    esasLogs: number;
    medSchedules: number;
    medEvents: number;
    triageSessions: number;
    consultationNotes: number;
  };
}

export interface CloudPushResult {
  ok: boolean;
  schemaMissing?: boolean;
  failedTables?: string[];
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

function isDeviceOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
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

async function recordPendingDeletion(
  table: SyncDeletableTable,
  idColumn: SyncDeletableIdColumn,
  recordId: string
): Promise<PendingSyncDeletion> {
  const entry: PendingSyncDeletion = {
    key: `${table}:${recordId}`,
    table,
    id_column: idColumn,
    record_id: recordId,
    deleted_at: new Date().toISOString(),
  };
  await db.sync_deletions.put(entry);
  return entry;
}

async function clearPendingDeletion(table: SyncDeletableTable, recordId: string): Promise<void> {
  await db.sync_deletions.delete(`${table}:${recordId}`);
}

/**
 * Flushes all queued offline deletions (tombstones) to Supabase before pulling or pushing
 * so deleted records are never resurrected as zombies upon reconnection.
 */
export async function flushPendingDeletionsToCloud(
  explicitUserId?: string
): Promise<{ flushed: number; remaining: number; schemaMissing: boolean }> {
  const userId = explicitUserId ?? (await getActiveUserId());
  const pending = await db.sync_deletions.toArray();
  if (!supabase || !userId || !isDeviceOnline() || pending.length === 0) {
    return { flushed: 0, remaining: pending.length, schemaMissing: false };
  }

  let flushed = 0;
  let schemaMissing = false;

  for (const item of pending) {
    try {
      const { error } = await supabase
        .from(item.table)
        .delete()
        .eq(item.id_column, item.record_id)
        .eq('user_id', userId);

      if (error) {
        if (isMissingTableError(error)) {
          schemaMissing = true;
          break;
        }
        continue;
      }

      await db.sync_deletions.delete(item.key);
      flushed += 1;
    } catch {
      // Keep tombstone queued for next reconnect
    }
  }

  const remaining = await db.sync_deletions.count();
  return { flushed, remaining, schemaMissing };
}

/**
 * Safe wrapper for background cloud writes so network hiccups never create unhandled rejections.
 */
async function safeCloudExecute(fn: () => PromiseLike<{ error: { code?: string; message?: string } | null }>): Promise<boolean> {
  if (!isDeviceOnline()) return false;
  try {
    const { error } = await fn();
    return !error;
  } catch {
    return false;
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

  if (!supabase || !isDeviceOnline()) {
    const localProf = await db.patient_profile.get('primary');
    return {
      synced: false,
      schemaMissing: false,
      onboardingCompleted: Boolean(localProf?.onboarding_completed),
      restoredCounts: emptyCounts,
    };
  }

  // 1. Flush any offline deletions BEFORE pulling cloud state
  const flushRes = await flushPendingDeletionsToCloud(userId);
  if (flushRes.schemaMissing) {
    const localProf = await db.patient_profile.get('primary');
    return {
      synced: false,
      schemaMissing: true,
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
    const localProf = await db.patient_profile.get('primary');
    return {
      synced: false,
      schemaMissing: isMissingTableError(profileRes.error),
      onboardingCompleted: Boolean(localProf?.onboarding_completed),
      restoredCounts: emptyCounts,
    };
  }

  // Brand-new account with no profile row in cloud yet -> requires Onboarding
  // (unless local device already completed onboarding offline, in which case keep local & push!)
  const localProfileBeforePull = await db.patient_profile.get('primary');
  if (!profileRes.data) {
    if (localProfileBeforePull?.onboarding_completed) {
      void pushAllLocalDataToCloud(userId);
      return {
        synced: true,
        schemaMissing: false,
        onboardingCompleted: true,
        restoredCounts: emptyCounts,
      };
    }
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

  const anyMissingSchema = [esasRes, schedRes, eventsRes, triageRes, notesRes].some((r) =>
    isMissingTableError(r.error)
  );
  if (anyMissingSchema) {
    return {
      synced: false,
      schemaMissing: true,
      onboardingCompleted: Boolean(localProfileBeforePull?.onboarding_completed),
      restoredCounts: emptyCounts,
    };
  }

  const partialError = [esasRes, schedRes, eventsRes, triageRes, notesRes].some(
    (r) => Boolean(r.error)
  );

  // Exclude any IDs that still have un-flushed tombstones locally
  const remainingTombstones = new Set((await db.sync_deletions.toArray()).map((d) => d.key));

  const row = profileRes.data as Record<string, unknown>;
  const cloudProfile: PatientProfile = {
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

  // Preserve newer local offline profile edits if local updated_at > cloud updated_at
  const localIsNewer = Boolean(
    localProfileBeforePull?.onboarding_completed &&
      localProfileBeforePull.updated_at &&
      cloudProfile.updated_at &&
      Date.parse(localProfileBeforePull.updated_at) > Date.parse(cloudProfile.updated_at)
  );
  const hydratedProfile = localIsNewer && localProfileBeforePull ? localProfileBeforePull : cloudProfile;

  const esasLogs: EsasLog[] = (esasRes.error ? [] : esasRes.data ?? [])
    .filter((r: Record<string, unknown>) => !remainingTombstones.has(`compass_esas_logs:${String(r.log_id)}`))
    .map((r: Record<string, unknown>) => ({
      log_id: String(r.log_id),
      timestamp: String(r.timestamp),
      date_key: String(r.date_key),
      filled_by: (r.filled_by as EsasLog['filled_by']) || 'Keluarga',
      scores: r.scores as EsasLog['scores'],
      other_label: String(r.other_label || ''),
      notes: String(r.notes || ''),
      time_block: (r.time_block as EsasLog['time_block']) || 'Pagi',
    }));

  const medSchedules: MedicationSchedule[] = (schedRes.error ? [] : schedRes.data ?? [])
    .filter(
      (r: Record<string, unknown>) =>
        !remainingTombstones.has(`compass_med_schedules:${String(r.schedule_id)}`)
    )
    .map((r: Record<string, unknown>) => ({
      schedule_id: String(r.schedule_id),
      med_name: String(r.med_name),
      dose_label: String(r.dose_label),
      category: (r.category as MedicationSchedule['category']) || 'Rutin',
      time_hhmm: String(r.time_hhmm),
      active_flag: r.active_flag !== false,
      created_at: String(r.created_at || new Date().toISOString()),
    }));

  const medEvents: MedicationEvent[] = (eventsRes.error ? [] : eventsRes.data ?? [])
    .filter(
      (r: Record<string, unknown>) =>
        !remainingTombstones.has(`compass_med_events:${String(r.med_event_id)}`)
    )
    .map((r: Record<string, unknown>) => ({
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
    }));

  const triageSessions: TriageSession[] = (triageRes.error ? [] : triageRes.data ?? [])
    .filter(
      (r: Record<string, unknown>) =>
        !remainingTombstones.has(`compass_triage_sessions:${String(r.session_id)}`)
    )
    .map((r: Record<string, unknown>) => ({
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
    }));

  const consultationNotes: ConsultationNote[] = (notesRes.error ? [] : notesRes.data ?? [])
    .filter(
      (r: Record<string, unknown>) =>
        !remainingTombstones.has(`compass_consultation_notes:${String(r.note_id)}`)
    )
    .map((r: Record<string, unknown>) => ({
      note_id: String(r.note_id),
      created_at: String(r.created_at),
      question_text: String(r.question_text),
      is_discussed: Boolean(r.is_discussed),
      doctor_feedback: String(r.doctor_feedback || ''),
    }));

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

  if (localIsNewer) {
    void pushAllLocalDataToCloud(userId);
  }

  return {
    synced: !partialError,
    schemaMissing: false,
    partialError,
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
 * Pushes all current local IndexedDB records (and queued offline deletions) to Supabase Cloud.
 */
export async function pushAllLocalDataToCloud(explicitUserId?: string): Promise<CloudPushResult> {
  const userId = explicitUserId ?? (await getActiveUserId());
  if (!supabase || !userId || !isDeviceOnline()) {
    return { ok: false };
  }

  const flushRes = await flushPendingDeletionsToCloud(userId);
  if (flushRes.schemaMissing) {
    return { ok: false, schemaMissing: true };
  }

  const [profile, esasLogs, medSchedules, medEvents, triageSessions, notes] = await Promise.all([
    db.patient_profile.get('primary'),
    db.esas_logs.toArray(),
    db.med_schedules.toArray(),
    db.med_events.toArray(),
    db.triage_sessions.toArray(),
    db.consultation_notes.toArray(),
  ]);

  const failedTables: string[] = [];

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
    if (error) {
      if (isMissingTableError(error)) {
        return { ok: false, schemaMissing: true };
      }
      failedTables.push('compass_profiles');
    }
  }

  const tableJobs: Array<{ name: string; run: () => PromiseLike<{ error: { code?: string; message?: string } | null }> }> =
    [];

  if (esasLogs.length > 0) {
    tableJobs.push({
      name: 'compass_esas_logs',
      run: () =>
        supabase!
          .from('compass_esas_logs')
          .upsert(esasLogs.map((l) => ({ ...l, user_id: userId }))),
    });
  }
  if (medSchedules.length > 0) {
    tableJobs.push({
      name: 'compass_med_schedules',
      run: () =>
        supabase!
          .from('compass_med_schedules')
          .upsert(medSchedules.map((s) => ({ ...s, user_id: userId }))),
    });
  }
  if (medEvents.length > 0) {
    tableJobs.push({
      name: 'compass_med_events',
      run: () =>
        supabase!
          .from('compass_med_events')
          .upsert(medEvents.map((e) => ({ ...e, user_id: userId }))),
    });
  }
  if (triageSessions.length > 0) {
    tableJobs.push({
      name: 'compass_triage_sessions',
      run: () =>
        supabase!
          .from('compass_triage_sessions')
          .upsert(triageSessions.map((t) => ({ ...t, user_id: userId }))),
    });
  }
  if (notes.length > 0) {
    tableJobs.push({
      name: 'compass_consultation_notes',
      run: () =>
        supabase!
          .from('compass_consultation_notes')
          .upsert(notes.map((n) => ({ ...n, user_id: userId }))),
    });
  }

  const results = await Promise.all(
    tableJobs.map(async (job) => {
      try {
        const { error } = await job.run();
        return { name: job.name, error };
      } catch {
        return { name: job.name, error: { message: 'network_error' } };
      }
    })
  );

  for (const r of results) {
    if (r.error) {
      if (isMissingTableError(r.error)) {
        return { ok: false, schemaMissing: true };
      }
      failedTables.push(r.name);
    }
  }

  return {
    ok: failedTables.length === 0 && flushRes.remaining === 0,
    failedTables: failedTables.length > 0 ? failedTables : undefined,
  };
}

/**
 * Clears all care logs/schedules/events/triage/notes locally AND reconciles deletions with Cloud.
 * Queues tombstones when offline so deleted logs never resurrect later.
 */
export async function clearAllUserLogsLocalAndCloud(): Promise<{ cloudCleared: boolean }> {
  const [esasLogs, medSchedules, medEvents, triageSessions, notes] = await Promise.all([
    db.esas_logs.toArray(),
    db.med_schedules.toArray(),
    db.med_events.toArray(),
    db.triage_sessions.toArray(),
    db.consultation_notes.toArray(),
  ]);

  const nowIso = new Date().toISOString();
  const tombstones: PendingSyncDeletion[] = [
    ...esasLogs.map((l) => ({
      key: `compass_esas_logs:${l.log_id}`,
      table: 'compass_esas_logs' as const,
      id_column: 'log_id' as const,
      record_id: l.log_id,
      deleted_at: nowIso,
    })),
    ...medSchedules.map((s) => ({
      key: `compass_med_schedules:${s.schedule_id}`,
      table: 'compass_med_schedules' as const,
      id_column: 'schedule_id' as const,
      record_id: s.schedule_id,
      deleted_at: nowIso,
    })),
    ...medEvents.map((e) => ({
      key: `compass_med_events:${e.med_event_id}`,
      table: 'compass_med_events' as const,
      id_column: 'med_event_id' as const,
      record_id: e.med_event_id,
      deleted_at: nowIso,
    })),
    ...triageSessions.map((t) => ({
      key: `compass_triage_sessions:${t.session_id}`,
      table: 'compass_triage_sessions' as const,
      id_column: 'session_id' as const,
      record_id: t.session_id,
      deleted_at: nowIso,
    })),
    ...notes.map((n) => ({
      key: `compass_consultation_notes:${n.note_id}`,
      table: 'compass_consultation_notes' as const,
      id_column: 'note_id' as const,
      record_id: n.note_id,
      deleted_at: nowIso,
    })),
  ];

  await db.transaction(
    'rw',
    [
      db.esas_logs,
      db.med_schedules,
      db.med_events,
      db.triage_sessions,
      db.consultation_notes,
      db.sync_deletions,
    ],
    async () => {
      await Promise.all([
        db.esas_logs.clear(),
        db.med_schedules.clear(),
        db.med_events.clear(),
        db.triage_sessions.clear(),
        db.consultation_notes.clear(),
      ]);
      if (tombstones.length > 0) {
        await db.sync_deletions.bulkPut(tombstones);
      }
    }
  );

  const userId = await getActiveUserId();
  if (!supabase || !userId || !isDeviceOnline()) {
    return { cloudCleared: false };
  }

  const tables: SyncDeletableTable[] = [
    'compass_esas_logs',
    'compass_med_schedules',
    'compass_med_events',
    'compass_triage_sessions',
    'compass_consultation_notes',
  ];

  const deleteResults = await Promise.all(
    tables.map((t) => safeCloudExecute(() => supabase!.from(t).delete().eq('user_id', userId)))
  );

  const allSucceeded = deleteResults.every(Boolean);
  if (allSucceeded) {
    await db.sync_deletions.clear();
  }
  return { cloudCleared: allSucceeded };
}

/**
 * Replaces Cloud child tables cleanly after an encrypted backup restore so stale remote rows
 * from before the backup do not merge back on next sign-in.
 */
export async function replaceCloudDataAfterBackupImport(): Promise<CloudPushResult> {
  const userId = await getActiveUserId();
  if (!supabase || !userId || !isDeviceOnline()) {
    return { ok: false };
  }

  const tables: SyncDeletableTable[] = [
    'compass_esas_logs',
    'compass_med_schedules',
    'compass_med_events',
    'compass_triage_sessions',
    'compass_consultation_notes',
  ];

  await Promise.all(
    tables.map((t) => safeCloudExecute(() => supabase!.from(t).delete().eq('user_id', userId)))
  );
  await db.sync_deletions.clear();

  return pushAllLocalDataToCloud(userId);
}

// ============================================================================
// GRANULAR LOCAL-FIRST + BACKGROUND CLOUD SYNC MUTATIONS
// ============================================================================

export async function saveProfileLocalAndCloud(profile: PatientProfile): Promise<void> {
  await db.patient_profile.put(profile);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_profiles').upsert({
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
    })
  );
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
  await clearPendingDeletion('compass_esas_logs', entry.log_id);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_esas_logs').upsert({ ...entry, user_id: userId })
  );
}

export async function deleteEsasLogLocalAndCloud(logId: string): Promise<void> {
  await db.esas_logs.delete(logId);
  await recordPendingDeletion('compass_esas_logs', 'log_id', logId);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  const ok = await safeCloudExecute(() =>
    supabase!.from('compass_esas_logs').delete().eq('log_id', logId).eq('user_id', userId)
  );
  if (ok) {
    await clearPendingDeletion('compass_esas_logs', logId);
  }
}

export async function saveMedScheduleLocalAndCloud(sched: MedicationSchedule): Promise<void> {
  await db.med_schedules.put(sched);
  await clearPendingDeletion('compass_med_schedules', sched.schedule_id);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_med_schedules').upsert({ ...sched, user_id: userId })
  );
}

export async function deleteMedScheduleLocalAndCloud(scheduleId: string): Promise<void> {
  await db.med_schedules.delete(scheduleId);
  await recordPendingDeletion('compass_med_schedules', 'schedule_id', scheduleId);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  const ok = await safeCloudExecute(() =>
    supabase!
      .from('compass_med_schedules')
      .delete()
      .eq('schedule_id', scheduleId)
      .eq('user_id', userId)
  );
  if (ok) {
    await clearPendingDeletion('compass_med_schedules', scheduleId);
  }
}

export async function saveMedEventLocalAndCloud(ev: MedicationEvent): Promise<void> {
  await db.med_events.put(ev);
  await clearPendingDeletion('compass_med_events', ev.med_event_id);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_med_events').upsert({ ...ev, user_id: userId })
  );
}

export async function updateMedEventLocalAndCloud(
  medEventId: string,
  patch: Partial<MedicationEvent>
): Promise<void> {
  await db.med_events.update(medEventId, patch);
  const full = await db.med_events.get(medEventId);
  const userId = await getActiveUserId();
  if (!supabase || !userId || !full) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_med_events').upsert({ ...full, user_id: userId })
  );
}

export async function saveTriageSessionLocalAndCloud(session: TriageSession): Promise<void> {
  await db.triage_sessions.put(session);
  await clearPendingDeletion('compass_triage_sessions', session.session_id);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_triage_sessions').upsert({ ...session, user_id: userId })
  );
}

export async function updateTriageSessionLocalAndCloud(
  sessionId: string,
  patch: Partial<TriageSession>
): Promise<void> {
  await db.triage_sessions.update(sessionId, patch);
  const full = await db.triage_sessions.get(sessionId);
  const userId = await getActiveUserId();
  if (!supabase || !userId || !full) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_triage_sessions').upsert({ ...full, user_id: userId })
  );
}

export async function saveConsultationNoteLocalAndCloud(note: ConsultationNote): Promise<void> {
  await db.consultation_notes.put(note);
  await clearPendingDeletion('compass_consultation_notes', note.note_id);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_consultation_notes').upsert({ ...note, user_id: userId })
  );
}

export async function updateConsultationNoteLocalAndCloud(
  noteId: string,
  patch: Partial<ConsultationNote>
): Promise<void> {
  await db.consultation_notes.update(noteId, patch);
  const full = await db.consultation_notes.get(noteId);
  const userId = await getActiveUserId();
  if (!supabase || !userId || !full) return;
  void safeCloudExecute(() =>
    supabase!.from('compass_consultation_notes').upsert({ ...full, user_id: userId })
  );
}

export async function deleteConsultationNoteLocalAndCloud(noteId: string): Promise<void> {
  await db.consultation_notes.delete(noteId);
  await recordPendingDeletion('compass_consultation_notes', 'note_id', noteId);
  const userId = await getActiveUserId();
  if (!supabase || !userId) return;
  const ok = await safeCloudExecute(() =>
    supabase!
      .from('compass_consultation_notes')
      .delete()
      .eq('note_id', noteId)
      .eq('user_id', userId)
  );
  if (ok) {
    await clearPendingDeletion('compass_consultation_notes', noteId);
  }
}
