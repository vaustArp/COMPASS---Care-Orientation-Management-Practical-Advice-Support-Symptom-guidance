// Strict Clinical & Database Types for COMPASS (TeduhPaliatifDB v1)

export type TimeBlock = 'Pagi' | 'Siang' | 'Sore' | 'Malam';
export type UrgencyLevel = 'RED' | 'YELLOW' | 'GREEN';
export type DetectedSymptomKey =
  | 'nyeri_mendadak'
  | 'sesak_napas'
  | 'mual_muntah'
  | 'delirium'
  | 'demam_infeksi'
  | 'lainnya';

export interface EmergencyContact {
  id: string;
  role: string; // "Dokter Onkologi" | "Tim Paliatif" | "IGD 119" | custom
  name: string;
  phone: string;
}

// 1. Profil Pasien & Kontak Darurat
export type AccountRole = 'patient_self' | 'caregiver';

export interface PatientProfile {
  id: 'primary'; // singleton locally per active signed-in session
  account_role?: AccountRole;
  nickname: string; // e.g., "Bapak Hendra (64 thn)" or user's own name if patient_self
  patient_age?: string;
  relationship?: string; // "Diri Sendiri (Pasien)" | "Anak" | "Pasangan" | etc.
  caregiver_name: string;
  notif_enabled: boolean;
  dark_mode_2am: boolean;
  top_3_symptoms: Array<keyof EsasScores>; // default: ['pain', 'sob', 'tired']
  emergency_contacts: EmergencyContact[];
  onboarding_completed?: boolean;
  updated_at: string; // ISO 8601
}

export interface EsasScores {
  pain: number;       // 0-10 Nyeri
  tired: number;      // 0-10 Lelah / Kurang Tenaga
  drowsy: number;     // 0-10 Mengantuk
  nausea: number;     // 0-10 Mual
  appetite: number;   // 0-10 Kurang Nafsu Makan
  sob: number;        // 0-10 Sesak Napas
  depression: number; // 0-10 Sedih / Murung
  anxiety: number;    // 0-10 Cemas / Gelisah
  wellbeing: number;  // 0-10 Kebugaran Umum (0=Sangat Baik, 10=Sangat Buruk)
  other_score: number;// 0-10 Gejala Tambahan
}

// 2. Log Gejala Harian (Adaptasi ESAS-R Indonesia)
export interface EsasLog {
  log_id: string; // UUID / timestamp-based
  timestamp: string; // ISO 8601
  date_key: string; // "YYYY-MM-DD" (local timezone, indexed for Empty State check)
  filled_by: 'Keluarga' | 'Pasien' | 'Dibantu Nakes';
  scores: EsasScores;
  other_label: string;
  notes: string;
  time_block: TimeBlock;
}

// 3. Jadwal Obat Rutin Terjadwal (Scheduled Meds)
export interface MedicationSchedule {
  schedule_id: string;
  med_name: string;
  dose_label: string; // e.g., "1 tablet utuh, jangan digerus (Sesuai Resep)"
  category: 'Rutin' | 'Pendukung';
  time_hhmm: string; // "08:00", "20:00" (24h WIB)
  active_flag: boolean;
  created_at: string;
}

// 4. Kejadian Konsumsi Obat (Rutin & Rescue Dose)
export interface MedicationEvent {
  med_event_id: string;
  timestamp: string; // ISO 8601
  date_key: string; // "YYYY-MM-DD"
  schedule_id: string | null; // null jika bertipe 'rescue'
  med_name: string;
  med_type: 'scheduled' | 'rescue';
  status: 'taken' | 'snoozed' | 'missed';
  snoozed_until: number | null; // epoch ms
  // Khusus med_type === 'rescue':
  symptom_target?: 'Nyeri' | 'Sesak' | 'Mual' | 'Lainnya';
  pre_score?: number; // 1-10
  post_score_60m?: number | null; // 0-10
  post_recorded_at?: string | null;
}

// 5. Riwayat Sesi Triase (Gemini AI & Offline FSM)
export interface TriageSession {
  session_id: string;
  timestamp: string;
  source: 'gemini_voice' | 'gemini_text' | 'offline_local' | 'fsm_deterministic';
  tree_id: string | null;
  symptom_label: string;
  urgency_result: UrgencyLevel;
  headline: string;
  transcript_or_path: string[]; // transkrip suara atau jejak node FSM
  reassess_outcome?: string;
  time_block: TimeBlock;
}

// 6. Agenda Pertanyaan Kontrol Dokter
export interface ConsultationNote {
  note_id: string;
  created_at: string;
  question_text: string;
  is_discussed: boolean;
  doctor_feedback: string;
}

// 7. Cache Cek Fakta Lokal (Static JSON Hydrated)
export interface FactCheckArticle {
  article_id: string;
  category: 'Morfin & Opioid' | 'Herbal & Alternatif' | 'Nutrisi & Pantangan' | 'Konsep Paliatif';
  status_badge: 'FAKTA' | 'MITOS' | 'RISIKO';
  claim_text: string;
  synonyms: string[];
  summary: string; // maks 3 kalimat
  clinical_reason: string;
  safe_alternative: string;
  references: string[];
  clinical_reviewer: string;
  last_reviewed: string; // "YYYY-MM-DD"
  review_expiry_date: string; // maks +12 bulan
}

// Strict Gemini / Offline Triage Output Contract
export interface StructuredTriageResponse {
  transcript: string;
  urgency_level: UrgencyLevel;
  detected_symptom: DetectedSymptomKey;
  calming_message: string;
  headline: string;
  detected_red_flags: string[];
  immediate_actions: string[];
  avoid_actions: string[];
  escalate_trigger: string;
  reassess_minutes: number | null;
}

// Deterministic FSM Types
export interface FsmNodeOption {
  label: string;
  next_node: string;
  recorded_pre_score?: number;
}

export interface FsmNode {
  node_id: string;
  type: 'red_flag_check' | 'question' | 'outcome' | 'reassess_score';
  question?: string;
  helper_note?: string;
  red_flag_items?: string[];
  on_any_checked?: string;
  on_none_checked?: string;
  auto_rescue_24h_threshold?: number;
  auto_rescue_exceeded_target?: string;
  options?: FsmNodeOption[];
  // Outcome fields
  urgency?: UrgencyLevel;
  headline?: string;
  calming_message?: string;
  timer_minutes?: number;
  enable_breathing_pacer?: boolean;
  reassess_node?: string;
  immediate_actions?: string[];
  avoid_actions?: string[];
  escalate_trigger?: string;
  // Reassess score fields
  min_drop_required?: number;
  max_safe_post_score?: number;
  escalate_outcome?: string;
  resolved_outcome?: string;
}

export interface DecisionTree {
  tree_id: DetectedSymptomKey;
  symptom_label: string;
  short_desc: string;
  icon: string;
  accent: string;
  initial_node: string;
  nodes: Record<string, FsmNode>;
}

export interface DecisionTreesPayload {
  clinical_version: string;
  clinical_reviewer: string;
  last_reviewed: string;
  review_expiry_date: string;
  trees: DecisionTree[];
}

export interface FactChecksPayload {
  clinical_version: string;
  clinical_reviewer: string;
  last_reviewed: string;
  review_expiry_date: string;
  articles: FactCheckArticle[];
}

export interface ContentManifest {
  manifest_version: string;
  clinical_version: string;
  clinical_reviewer: string;
  last_reviewed: string;
  review_expiry_date: string;
  resources: {
    decision_trees: { path: string; version: string; count: number };
    fact_checks: { path: string; version: string; count: number };
  };
}

export type MedRealtimeStatus =
  | 'DONE'
  | 'SNOOZED'
  | 'OVERDUE_30'
  | 'DUE'
  | 'SOON'
  | 'UPCOMING';
