-- ============================================================================
-- COMPASS v2.0 — Supabase PostgreSQL Schema & Strict Row Level Security (RLS)
-- Cara Pakai: Buka Supabase Dashboard -> SQL Editor -> New Query -> Paste -> Run
-- ============================================================================

-- 1. Profil Akun & Pasien (1 baris per user login)
CREATE TABLE IF NOT EXISTS public.compass_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  account_role TEXT NOT NULL DEFAULT 'caregiver' CHECK (account_role IN ('patient_self', 'caregiver')),
  nickname TEXT NOT NULL,
  patient_age TEXT NOT NULL DEFAULT '',
  relationship TEXT NOT NULL DEFAULT '',
  caregiver_name TEXT NOT NULL,
  notif_enabled BOOLEAN NOT NULL DEFAULT true,
  dark_mode_2am BOOLEAN NOT NULL DEFAULT false,
  top_3_symptoms JSONB NOT NULL DEFAULT '["pain","sob","tired"]'::jsonb,
  emergency_contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Log Gejala Harian (ESAS-R)
CREATE TABLE IF NOT EXISTS public.compass_esas_logs (
  log_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  timestamp TIMESTAMPTZ NOT NULL,
  date_key TEXT NOT NULL,
  filled_by TEXT NOT NULL CHECK (filled_by IN ('Keluarga', 'Pasien', 'Dibantu Nakes')),
  scores JSONB NOT NULL,
  other_label TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  time_block TEXT NOT NULL CHECK (time_block IN ('Pagi', 'Siang', 'Sore', 'Malam'))
);
CREATE INDEX IF NOT EXISTS idx_compass_esas_user_date ON public.compass_esas_logs(user_id, date_key);

-- 3. Jadwal Obat Rutin & Pendukung
CREATE TABLE IF NOT EXISTS public.compass_med_schedules (
  schedule_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  med_name TEXT NOT NULL,
  dose_label TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Rutin', 'Pendukung')),
  time_hhmm TEXT NOT NULL,
  active_flag BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_compass_med_sched_user ON public.compass_med_schedules(user_id);

-- 4. Riwayat Konsumsi Obat (Rutin & Rescue Dose)
CREATE TABLE IF NOT EXISTS public.compass_med_events (
  med_event_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  timestamp TIMESTAMPTZ NOT NULL,
  date_key TEXT NOT NULL,
  schedule_id TEXT,
  med_name TEXT NOT NULL,
  med_type TEXT NOT NULL CHECK (med_type IN ('scheduled', 'rescue')),
  status TEXT NOT NULL CHECK (status IN ('taken', 'snoozed', 'missed')),
  snoozed_until BIGINT,
  symptom_target TEXT,
  pre_score INTEGER CHECK (pre_score IS NULL OR (pre_score >= 0 AND pre_score <= 10)),
  post_score_60m INTEGER CHECK (post_score_60m IS NULL OR (post_score_60m >= 0 AND post_score_60m <= 10)),
  post_recorded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_compass_med_ev_user_date ON public.compass_med_events(user_id, date_key);

-- 5. Riwayat Sesi Triase (Hybrid AI & Offline FSM)
CREATE TABLE IF NOT EXISTS public.compass_triage_sessions (
  session_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  timestamp TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('gemini_voice', 'gemini_text', 'offline_local', 'fsm_deterministic')),
  tree_id TEXT,
  symptom_label TEXT NOT NULL,
  urgency_result TEXT NOT NULL CHECK (urgency_result IN ('RED', 'YELLOW', 'GREEN')),
  headline TEXT NOT NULL,
  transcript_or_path JSONB NOT NULL DEFAULT '[]'::jsonb,
  reassess_outcome TEXT,
  time_block TEXT NOT NULL CHECK (time_block IN ('Pagi', 'Siang', 'Sore', 'Malam'))
);
CREATE INDEX IF NOT EXISTS idx_compass_triage_user ON public.compass_triage_sessions(user_id);

-- 6. Agenda Pertanyaan Kontrol Dokter
CREATE TABLE IF NOT EXISTS public.compass_consultation_notes (
  note_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  question_text TEXT NOT NULL,
  is_discussed BOOLEAN NOT NULL DEFAULT false,
  doctor_feedback TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_compass_notes_user ON public.compass_consultation_notes(user_id);

-- ============================================================================
-- AKTIFKAN ROW LEVEL SECURITY (RLS) KETAT DI SELURUH TABEL
-- ============================================================================

ALTER TABLE public.compass_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compass_esas_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compass_med_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compass_med_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compass_triage_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compass_consultation_notes ENABLE ROW LEVEL SECURITY;

-- Policies: compass_profiles
DROP POLICY IF EXISTS "profiles_select_own" ON public.compass_profiles;
CREATE POLICY "profiles_select_own" ON public.compass_profiles FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "profiles_insert_own" ON public.compass_profiles;
CREATE POLICY "profiles_insert_own" ON public.compass_profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "profiles_update_own" ON public.compass_profiles;
CREATE POLICY "profiles_update_own" ON public.compass_profiles FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "profiles_delete_own" ON public.compass_profiles;
CREATE POLICY "profiles_delete_own" ON public.compass_profiles FOR DELETE USING (auth.uid() = user_id);

-- Policies: compass_esas_logs
DROP POLICY IF EXISTS "esas_select_own" ON public.compass_esas_logs;
CREATE POLICY "esas_select_own" ON public.compass_esas_logs FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "esas_insert_own" ON public.compass_esas_logs;
CREATE POLICY "esas_insert_own" ON public.compass_esas_logs FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "esas_update_own" ON public.compass_esas_logs;
CREATE POLICY "esas_update_own" ON public.compass_esas_logs FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "esas_delete_own" ON public.compass_esas_logs;
CREATE POLICY "esas_delete_own" ON public.compass_esas_logs FOR DELETE USING (auth.uid() = user_id);

-- Policies: compass_med_schedules
DROP POLICY IF EXISTS "med_sched_select_own" ON public.compass_med_schedules;
CREATE POLICY "med_sched_select_own" ON public.compass_med_schedules FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_sched_insert_own" ON public.compass_med_schedules;
CREATE POLICY "med_sched_insert_own" ON public.compass_med_schedules FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_sched_update_own" ON public.compass_med_schedules;
CREATE POLICY "med_sched_update_own" ON public.compass_med_schedules FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_sched_delete_own" ON public.compass_med_schedules;
CREATE POLICY "med_sched_delete_own" ON public.compass_med_schedules FOR DELETE USING (auth.uid() = user_id);

-- Policies: compass_med_events
DROP POLICY IF EXISTS "med_ev_select_own" ON public.compass_med_events;
CREATE POLICY "med_ev_select_own" ON public.compass_med_events FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_ev_insert_own" ON public.compass_med_events;
CREATE POLICY "med_ev_insert_own" ON public.compass_med_events FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_ev_update_own" ON public.compass_med_events;
CREATE POLICY "med_ev_update_own" ON public.compass_med_events FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_ev_delete_own" ON public.compass_med_events;
CREATE POLICY "med_ev_delete_own" ON public.compass_med_events FOR DELETE USING (auth.uid() = user_id);

-- Policies: compass_triage_sessions
DROP POLICY IF EXISTS "triage_select_own" ON public.compass_triage_sessions;
CREATE POLICY "triage_select_own" ON public.compass_triage_sessions FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "triage_insert_own" ON public.compass_triage_sessions;
CREATE POLICY "triage_insert_own" ON public.compass_triage_sessions FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "triage_update_own" ON public.compass_triage_sessions;
CREATE POLICY "triage_update_own" ON public.compass_triage_sessions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "triage_delete_own" ON public.compass_triage_sessions;
CREATE POLICY "triage_delete_own" ON public.compass_triage_sessions FOR DELETE USING (auth.uid() = user_id);

-- Policies: compass_consultation_notes
DROP POLICY IF EXISTS "notes_select_own" ON public.compass_consultation_notes;
CREATE POLICY "notes_select_own" ON public.compass_consultation_notes FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "notes_insert_own" ON public.compass_consultation_notes;
CREATE POLICY "notes_insert_own" ON public.compass_consultation_notes FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "notes_update_own" ON public.compass_consultation_notes;
CREATE POLICY "notes_update_own" ON public.compass_consultation_notes FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "notes_delete_own" ON public.compass_consultation_notes;
CREATE POLICY "notes_delete_own" ON public.compass_consultation_notes FOR DELETE USING (auth.uid() = user_id);
