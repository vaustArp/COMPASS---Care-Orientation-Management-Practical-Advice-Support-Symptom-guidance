import type {
  DetectedSymptomKey,
  StructuredTriageResponse,
  TriageSession,
} from '../types/clinical';
import { db } from '../db/database';
import { saveTriageSessionLocalAndCloud } from './cloudSync';
import { getTimeBlock } from '../utils/dateUtils';

export const SYMPTOM_LABELS: Record<DetectedSymptomKey, string> = {
  nyeri_mendadak: 'Nyeri Mendadak',
  sesak_napas: 'Sesak Napas',
  mual_muntah: 'Mual & Muntah',
  delirium: 'Delirium / Gelisah',
  demam_infeksi: 'Demam / Infeksi',
  lainnya: 'Keluhan Umum Paliatif',
};

const RED_FLAG_PATTERNS: Array<{ keyword: string; label: string; symptom?: DetectedSymptomKey }> = [
  { keyword: 'biru', label: 'Bibir/jari tampak kebiruan (sianosis)', symptom: 'sesak_napas' },
  { keyword: 'sianosis', label: 'Tanda sianosis (kekurangan oksigen akut)', symptom: 'sesak_napas' },
  { keyword: 'nyeri dada', label: 'Nyeri dada akut', symptom: 'nyeri_mendadak' },
  { keyword: 'pingsan', label: 'Penurunan kesadaran / pingsan', symptom: 'delirium' },
  { keyword: 'tidak sadar', label: 'Pasien tidak sadar / sulit dibangunkan', symptom: 'delirium' },
  { keyword: 'sulit dibangunkan', label: 'Penurunan kesadaran akut', symptom: 'delirium' },
  { keyword: 'kejang', label: 'Kejang akut', symptom: 'delirium' },
  { keyword: 'muntah darah', label: 'Muntah bercampur darah segar', symptom: 'mual_muntah' },
  { keyword: 'muntah hitam', label: 'Muntah berwarna hitam pekat (seperti kopi)', symptom: 'mual_muntah' },
  { keyword: 'seperti kopi', label: 'Muntah hitam seperti bubuk kopi', symptom: 'mual_muntah' },
  { keyword: 'kemo', label: 'Keluhan akut / risiko demam neutropenia pasca-kemoterapi', symptom: 'demam_infeksi' },
  { keyword: 'kemoterapi', label: 'Keluhan akut pada pasien sedang/baru kemoterapi', symptom: 'demam_infeksi' },
  { keyword: 'tidak bisa bicara', label: 'Sesak berat hingga tidak mampu bicara 2–3 kata', symptom: 'sesak_napas' },
  { keyword: '2 kata', label: 'Tidak sanggup mengucapkan 2–3 kata per napas', symptom: 'sesak_napas' },
  { keyword: '3 kata', label: 'Tidak sanggup mengucapkan 2–3 kata per napas', symptom: 'sesak_napas' },
  { keyword: 'kaki lemah', label: 'Kelemahan tungkai mendadak (curiga kompresi saraf tulang belakang)', symptom: 'nyeri_mendadak' },
  { keyword: 'lumpuh', label: 'Kelemahan anggota gerak mendadak', symptom: 'nyeri_mendadak' },
  { keyword: 'perut papan', label: 'Perut keras seperti papan', symptom: 'nyeri_mendadak' },
  { keyword: 'spo2 8', label: 'Saturasi oksigen (SpO2) < 90%', symptom: 'sesak_napas' },
  { keyword: 'melukai diri', label: 'Delirium agresif berisiko cedera', symptom: 'delirium' },
];

const YELLOW_KEYWORDS: string[] = [
  'skala 7',
  'skala 8',
  'skala 9',
  'skala 10',
  '3x',
  '3 kali',
  'tiga kali',
  'morfin',
  'morpin',
  'nyeri berat',
  'nyeri hebat',
  '12 jam',
  '24 jam',
  '48 jam',
  'dimuntahkan',
  'halusinasi',
  'nanah',
  'pekat',
];

function normalizeTriageInput(input: string): string {
  return input
    .toLowerCase()
    .replace(/\bmorpin\b/g, 'morfin')
    .replace(/\bsesek\b/g, 'sesak')
    .replace(/\bngos[\s-]*ngosan\b/g, 'sesak')
    .replace(/\bngilu\b/g, 'nyeri')
    .replace(/\bkelojotan\b/g, 'kejang')
    .replace(/\bitem\b/g, 'hitam')
    .replace(/\bpanas tinggi\b/g, 'demam 38')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectSymptomCategory(normalized: string): DetectedSymptomKey {
  if (/(sesak|napas|nafas|oksigen|spo2|biru|sianosis|ngos)/.test(normalized)) {
    return 'sesak_napas';
  }
  if (/(mual|muntah|enek|perut|cairan|dehidrasi)/.test(normalized)) {
    return 'mual_muntah';
  }
  if (/(bingung|gelisah|melantur|halusinasi|ngaco|delirium|tidur|kejang|pingsan|sadar)/.test(normalized)) {
    return 'delirium';
  }
  if (/(demam|panas|suhu|38|menggigil|infeksi|nanah|kemo)/.test(normalized)) {
    return 'demam_infeksi';
  }
  if (/(nyeri|sakit|pegal|morfin|opioid|rescue|dada|tulang)/.test(normalized)) {
    return 'nyeri_mendadak';
  }
  return 'lainnya';
}

function getSafeGreenProtocol(symptom: DetectedSymptomKey): {
  headline: string;
  calming_message: string;
  immediate_actions: string[];
  avoid_actions: string[];
  escalate_trigger: string;
  reassess_minutes: number | null;
} {
  switch (symptom) {
    case 'sesak_napas':
      return {
        headline: 'Protokol Pereda Sesak di Rumah (Semi-Fowler & Kipas Wajah 20 Menit)',
        calming_message:
          'Tidak terdeteksi tanda sianosis atau gawat napas akut. Dampingi pasien dengan tenang dan bantu atur posisi napas.',
        immediate_actions: [
          'Posisikan pasien duduk setengah bersandar (semi-Fowler 45°) ditopang bantal nyaman.',
          'Longgarkan pakaian sekitar leher dan dada; pastikan sirkulasi udara kamar sejuk.',
          'Arahkan kipas angin lembut ke area pipi dan hidung berjarak ±15–20 cm.',
          'Pandu Pursed-Lip Breathing: tarik napas lewat hidung 2 detik, embuskan lewat bibir mencucu 4 detik.',
        ],
        avoid_actions: [
          'JANGAN membaringkan pasien rata telentang.',
          'JANGAN menaikkan aliran tabung oksigen atau dosis obat sendiri di luar resep dokter.',
        ],
        escalate_trigger:
          'Hubungi dokter bila sesak tidak membaik setelah 20 menit; segera ke IGD / 119 bila bibir membiru atau tak sanggup ucap 2–3 kata.',
        reassess_minutes: 20,
      };
    case 'mual_muntah':
      return {
        headline: 'Protokol Istirahat Lambung & Hidrasi Bertahap di Rumah',
        calming_message:
          'Tidak terdeteksi muntah darah atau tanda dehidrasi gawat. Berikan cairan perlahan agar lambung lebih tenang.',
        immediate_actions: [
          'Tunda makanan padat selama 1–2 jam; berikan cairan bening sejuk 1–2 sendok tiap 10 menit.',
          'Jauhkan aroma masakan menyengat atau parfum dari kamar pasien.',
          'Pertahankan posisi duduk bersandar 30–45 menit setelah minum dan cek obat antimual sesuai resep.',
        ],
        avoid_actions: [
          'JANGAN memaksa pasien makan porsi besar sekaligus.',
          'JANGAN menggandakan dosis sendiri bila ada obat yang dicurigai dimuntahkan.',
        ],
        escalate_trigger:
          'Kontak dokter jika muntah > 12 jam atau obat rutin keluar; segera ke IGD bila muntah darah/hitam seperti kopi.',
        reassess_minutes: 60,
      };
    case 'delirium':
      return {
        headline: 'Protokol Orientasi Lembut & Kamar Tenang di Rumah',
        calming_message:
          'Tidak ditemukan tanda bahaya neurologis akut. Suasana tenang dan suara familiar keluarga sangat membantu pasien.',
        immediate_actions: [
          'Nyalakan pencahayaan kamar hangat yang teduh (tidak gelap total dan tidak menyilaukan).',
          'Gunakan suara pelan dengan kalimat pendek sederhana; validasi perasaan pasien tanpa mendebat halusinasi.',
          'Periksa kenyamanan fisik dasar: apakah pasien menahan nyeri, haus, popok basah, atau ingin BAK/BAB.',
        ],
        avoid_actions: [
          'JANGAN memarahi atau mendebat isi halusinasi pasien.',
          'JANGAN memberikan obat penenang/tidur tanpa resep dokter.',
        ],
        escalate_trigger:
          'Hubungi dokter bila kebingungan baru muncul < 24 jam atau tidak tidur > 48 jam; ke IGD bila kejang, demam tinggi, atau sesak berat.',
        reassess_minutes: 60,
      };
    case 'demam_infeksi':
      return {
        headline: 'Protokol Kompres Hangat & Pemantauan Suhu Tiap 2 Jam',
        calming_message:
          'Tidak terdeteksi riwayat kemoterapi baru maupun tanda sepsis. Bantu turunkan suhu secara nyaman.',
        immediate_actions: [
          'Gunakan kompres AIR HANGAT (suam-suam kuku) di dahi atau lipat ketiak.',
          'Kenakan pakaian tipis menyerap keringat dan bantu minum cairan sedikit-sedikit tapi sering.',
          'Ukur ulang suhu dengan termometer setiap 2 jam dan catat di Jurnal.',
        ],
        avoid_actions: [
          'DILARANG mengompres dengan air es/dingin atau alkohol.',
          'JANGAN memulai antibiotik tanpa resep dokter atau menggandakan obat penurun panas sendiri.',
        ],
        escalate_trigger:
          'Segera ke IGD bila pasien sedang/baru kemoterapi dan suhu ≥ 38,0°C, atau bila muncul menggigil hebat dan linglung.',
        reassess_minutes: 120,
      };
    case 'nyeri_mendadak':
    default:
      return {
        headline: 'Protokol Nyaman Pereda Nyeri di Rumah & Evaluasi 60 Menit',
        calming_message:
          'Tidak ditemukan tanda bahaya darurat. Mari bantu pasien berada di posisi paling nyaman dan evaluasi kembali dalam 60 menit.',
        immediate_actions: [
          'Jika dokter meresepkan obat nyeri ekstra (rescue dose), berikan sesuai aturan resep dan catat di Pelacak Obat.',
          'Topang area tubuh yang pegal/nyeri menggunakan bantal lembut dan kompres hangat aman.',
          'Evaluasi ulang skor nyeri pasien 60 menit kemudian.',
        ],
        avoid_actions: [
          'JANGAN menghitung, menaikkan, atau menggandakan dosis obat nyeri/opioid sendiri.',
          'JANGAN menggerus tablet nyeri lepas lambat.',
        ],
        escalate_trigger:
          'Kontak dokter bila dalam 60 menit penurunan nyeri < 2 poin atau tetap ≥ 7; segera ke IGD bila muncul nyeri dada, lumpuh kaki, atau penurunan kesadaran.',
        reassess_minutes: 60,
      };
  }
}

/**
 * Deterministic Local Offline Triage Rule Engine (< 1ms execution).
 * Strict Red-Flag-First evaluation + strict non-goals (No Diagnosis, No Dosage Calculation).
 */
export function runLocalOfflineTriage(
  rawInput: string,
  rescueCount24h = 0
): StructuredTriageResponse {
  const cleanTranscript = rawInput.trim() || 'Keluhan suara/teks tanpa detail spesifik';
  const normalized = normalizeTriageInput(cleanTranscript);

  const matchedRedFlags: string[] = [];
  let redSymptomOverride: DetectedSymptomKey | undefined;

  for (const rule of RED_FLAG_PATTERNS) {
    if (normalized.includes(rule.keyword)) {
      if (!matchedRedFlags.includes(rule.label)) {
        matchedRedFlags.push(rule.label);
      }
      if (!redSymptomOverride && rule.symptom) {
        redSymptomOverride = rule.symptom;
      }
    }
  }

  const detectedSymptom = redSymptomOverride ?? detectSymptomCategory(normalized);

  // 1. RED FLAG ESCALATION (Immediate IGD / 119 without delay)
  if (matchedRedFlags.length > 0) {
    return {
      transcript: cleanTranscript,
      urgency_level: 'RED',
      detected_symptom: detectedSymptom,
      calming_message:
        'Tarik napas, tetap tenang mendampingi pasien. Sistem mendeteksi tanda bahaya yang memerlukan penanganan langsung di IGD.',
      headline: 'Tanda Bahaya Darurat Terdeteksi — Segera ke IGD / Hubungi 119',
      detected_red_flags: matchedRedFlags,
      immediate_actions: [
        'Segera hubungi ambulans 119 atau bawa pasien ke IGD rumah sakit rujukan sekarang.',
        detectedSymptom === 'sesak_napas'
          ? 'Dudukkan pasien bersandar 45 derajat dan longgarkan pakaian selama perjalanan/menunggu bantuan.'
          : 'Jaga jalan napas dan posisi tubuh pasien tetap aman serta nyaman selama menuju IGD.',
        'Bawa daftar obat rutin (termasuk jam terakhir konsumsi obat nyeri/kemoterapi) untuk tim dokter IGD.',
      ],
      avoid_actions: [
        'JANGAN menunda keberangkatan ke IGD atau mencoba menaikkan dosis obat sendiri di rumah.',
        'JANGAN menggandakan dosis obat atau menggerus tablet lepas lambat.',
      ],
      escalate_trigger: 'Eskalasi darurat langsung aktif: segera menuju IGD / panggil 119.',
      reassess_minutes: null,
    };
  }

  // 2. YELLOW CHECK (Keywords OR Rescue Dose >= 3x in 24h)
  const matchedYellow = YELLOW_KEYWORDS.filter((kw) => normalized.includes(kw));
  if (matchedYellow.length > 0 || rescueCount24h >= 3) {
    const rescueWarning =
      rescueCount24h >= 3
        ? `Tercatat penggunaan rescue dose ${rescueCount24h}x dalam 24 jam terakhir.`
        : 'Keluhan intensitas sedang-berat memerlukan arahan tim medis.';

    return {
      transcript: cleanTranscript,
      urgency_level: 'YELLOW',
      detected_symptom: detectedSymptom,
      calming_message: `Anda tidak sendirian. ${rescueWarning} Mari hubungi dokter/perawat paliatif hari ini agar pasien mendapat penyesuaian terapi yang aman.`,
      headline:
        rescueCount24h >= 3
          ? 'Frekuensi Obat Ekstra ≥ 3x/24 Jam — Kontak Dokter dalam 2–12 Jam'
          : `Perlu Konsultasi Dokter (2–12 Jam) untuk ${SYMPTOM_LABELS[detectedSymptom]}`,
      detected_red_flags: [],
      immediate_actions: [
        'Hubungi Dokter Onkologi atau Perawat Paliatif dalam 2–12 jam dan bagikan ringkasan Doctor Visit Brief.',
        'Terapkan posisi istirahat paling nyaman dan berikan hanya obat yang memang sudah tertulis di resep dokter.',
        'Pantau ketat perubahan gejala selama 60 menit ke depan dan catat skor pada Jurnal ESAS-R.',
      ],
      avoid_actions: [
        'JANGAN menghitung atau menaikkan dosis obat/opioid sendiri di luar instruksi resep.',
        'JANGAN menggandakan dosis sendiri meskipun keluhan masih terasa.',
      ],
      escalate_trigger:
        'Segera beralih ke IGD / 119 jika muncul bibir biru, nyeri dada, muntah darah/hitam, kejang, demam pasca-kemo, atau penurunan kesadaran.',
      reassess_minutes: 60,
    };
  }

  // 3. SAFE GREEN HOME CARE PROTOCOL
  const green = getSafeGreenProtocol(detectedSymptom);
  return {
    transcript: cleanTranscript,
    urgency_level: 'GREEN',
    detected_symptom: detectedSymptom,
    calming_message: green.calming_message,
    headline: green.headline,
    detected_red_flags: [],
    immediate_actions: green.immediate_actions,
    avoid_actions: green.avoid_actions,
    escalate_trigger: green.escalate_trigger,
    reassess_minutes: green.reassess_minutes,
  };
}

/**
 * Counts rescue medication events in the last 24 hours from IndexedDB.
 */
export async function getRescueCountLast24Hours(nowMs: number = Date.now()): Promise<number> {
  const cutoffIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  const events = await db.med_events
    .where('med_type')
    .equals('rescue')
    .filter((ev) => ev.status === 'taken' && ev.timestamp >= cutoffIso)
    .count();
  return events;
}

/**
 * Enforces client-side Clinical Guardrails even on AI proxy responses:
 * - Re-scans transcript for missed Red Flags (never downgrade safety!)
 * - Ensures avoidance of self-dosage modification is always explicit.
 */
export function enforceClinicalGuardrails(
  aiResult: StructuredTriageResponse
): StructuredTriageResponse {
  const localCheck = runLocalOfflineTriage(aiResult.transcript || '');
  if (localCheck.urgency_level === 'RED' && aiResult.urgency_level !== 'RED') {
    return localCheck;
  }

  const hasDosageGuardrail = aiResult.avoid_actions.some((a) =>
    /(dosis|ganda|opioid|morfin|resep)/i.test(a)
  );
  const safeAvoid = hasDosageGuardrail
    ? aiResult.avoid_actions
    : [
        ...aiResult.avoid_actions,
        'JANGAN mengubah atau menggandakan dosis obat sendiri tanpa instruksi dokter.',
      ];

  return {
    ...aiResult,
    avoid_actions: safeAvoid,
    reassess_minutes:
      aiResult.urgency_level === 'RED' ? null : (aiResult.reassess_minutes ?? 60),
  };
}

export interface HybridTriageInput {
  text: string;
  audioBase64?: string;
  audioMimeType?: string;
}

export interface HybridTriageOutcome {
  result: StructuredTriageResponse;
  source: TriageSession['source'];
  usedFallback: boolean;
  session: TriageSession;
}

/**
 * Executes Hybrid Triage (Network-Only Gemini Proxy with 8000ms timeout -> Auto-Fallback Offline Engine)
 * and persists the session automatically to IndexedDB `triage_sessions`.
 */
export async function submitHybridTriage(
  input: HybridTriageInput
): Promise<HybridTriageOutcome> {
  const rescueCount24h = await getRescueCountLast24Hours();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;

  let result: StructuredTriageResponse | null = null;
  let source: TriageSession['source'] = 'offline_local';
  let usedFallback = false;

  if (isOnline && (input.text.trim().length > 0 || input.audioBase64)) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('/api/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: input.text.trim(),
          audioBase64: input.audioBase64,
          audioMimeType: input.audioMimeType,
          rescueCount24h,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as StructuredTriageResponse;
      if (
        !data ||
        typeof data.headline !== 'string' ||
        !['RED', 'YELLOW', 'GREEN'].includes(data.urgency_level)
      ) {
        throw new Error('Invalid schema from triage proxy');
      }

      result = enforceClinicalGuardrails(data);
      source = input.audioBase64 ? 'gemini_voice' : 'gemini_text';
    } catch {
      usedFallback = true;
      result = runLocalOfflineTriage(
        input.text.trim() || 'Rekaman suara keluhan (mode offline fallback)',
        rescueCount24h
      );
      source = 'offline_local';
    } finally {
      clearTimeout(timeoutId);
    }
  } else {
    usedFallback = !isOnline;
    result = runLocalOfflineTriage(input.text, rescueCount24h);
    source = 'offline_local';
  }

  const now = new Date();
  const session: TriageSession = {
    session_id: `trg-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now.toISOString(),
    source,
    tree_id: result.detected_symptom,
    symptom_label: SYMPTOM_LABELS[result.detected_symptom] ?? 'Keluhan Paliatif',
    urgency_result: result.urgency_level,
    headline: result.headline,
    transcript_or_path: [result.transcript],
    time_block: getTimeBlock(now),
  };

  await saveTriageSessionLocalAndCloud(session);

  return { result, source, usedFallback, session };
}

/**
 * Hands-free Indonesian Voice Readout via window.speechSynthesis.
 */
export function speakTriageGuidance(res: StructuredTriageResponse): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  window.speechSynthesis.cancel();
  const actionList = res.immediate_actions.map((a, idx) => `Langkah ${idx + 1}: ${a}`).join('. ');
  const avoidText =
    res.avoid_actions.length > 0 ? `Perhatian: ${res.avoid_actions[0]}` : '';
  const textToRead = `${res.headline}. ${res.calming_message}. ${actionList}. ${avoidText}`;

  const utterance = new SpeechSynthesisUtterance(textToRead);
  utterance.lang = 'id-ID';
  utterance.rate = 0.96;
  utterance.pitch = 1.0;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeakingGuidance(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
