import type {
  DetectedSymptomKey,
  StructuredTriageResponse,
  TriageSession,
} from '../types/clinical';
import { db } from '../db/database';
import {
  saveTriageSessionLocalAndCloud,
  updateTriageSessionLocalAndCloud,
} from './cloudSync';
import { supabase } from './supabaseClient';
import { resolveApiUrl } from './nativeAlarm';
import { getTimeBlock } from '../utils/dateUtils';
import { generateEntityId } from '../utils/idUtils';

export const SYMPTOM_LABELS: Record<DetectedSymptomKey, string> = {
  nyeri_mendadak: 'Nyeri Mendadak',
  sesak_napas: 'Sesak Napas',
  mual_muntah: 'Mual & Muntah',
  delirium: 'Delirium / Gelisah',
  demam_infeksi: 'Demam / Infeksi',
  lainnya: 'Keluhan Umum Paliatif',
};

interface RedFlagRule {
  pattern: RegExp;
  label: string;
  symptom: DetectedSymptomKey;
  checkNegation: boolean;
}

const NEGATION_WORD_RE = /^(?:tidak|tak|bukan|tanpa|belum|nggak|enggak|gak|ga|nihil)$/;
const CLAUSE_BOUNDARY_RE = /[.,;!?]|\b(?:tapi|tetapi|namun|melainkan|sedangkan)\b/g;

function isNegatedBefore(text: string, matchIndex: number): boolean {
  const before = text.slice(0, matchIndex);
  let clauseStart = 0;
  CLAUSE_BOUNDARY_RE.lastIndex = 0;
  let boundaryMatch: RegExpExecArray | null;
  while ((boundaryMatch = CLAUSE_BOUNDARY_RE.exec(before)) !== null) {
    clauseStart = boundaryMatch.index + boundaryMatch[0].length;
  }

  const clausePrefix = before.slice(clauseStart).trim();
  if (!clausePrefix) return false;

  const words = clausePrefix.split(/\s+/).slice(-3);
  return words.some((w) => NEGATION_WORD_RE.test(w.replace(/[^a-z]/g, '')));
}

function hasAffirmativeMatch(text: string, pattern: RegExp, checkNegation: boolean): boolean {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (!checkNegation || !isNegatedBefore(text, match.index)) {
      return true;
    }
    if (match[0].length === 0) {
      re.lastIndex += 1;
    }
  }
  return false;
}

const RED_FLAG_RULES: RedFlagRule[] = [
  {
    pattern: /\b(?:biru|kebiruan|membiru|sianosis)\b/,
    label: 'Bibir/jari tampak kebiruan (sianosis)',
    symptom: 'sesak_napas',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:nyeri\s+dada|sakit\s+dada|dada\s+(?:nyeri|sakit|tertekan|seperti\s+ditekan|terhimpit))\b/,
    label: 'Nyeri dada akut',
    symptom: 'nyeri_mendadak',
    checkNegation: true,
  },
  {
    pattern: /\b(?:pingsan|koma|kolaps)\b/,
    label: 'Penurunan kesadaran / pingsan',
    symptom: 'delirium',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:tidak|tak|nggak|gak)\s+(?:sadar|sadarkan\s+diri|merespons|merespon)\b|\b(?:sulit|susah)\s+dibangunkan\b|\bpenurunan\s+kesadaran\b/,
    label: 'Pasien tidak sadar / sulit dibangunkan',
    symptom: 'delirium',
    checkNegation: false,
  },
  {
    pattern: /\b(?:kejang|kelojotan)\b/,
    label: 'Kejang akut',
    symptom: 'delirium',
    checkNegation: true,
  },
  {
    pattern: /\bmuntah\s+(?:\w+\s+){0,2}darah\b/,
    label: 'Muntah bercampur darah segar',
    symptom: 'mual_muntah',
    checkNegation: true,
  },
  {
    pattern: /\b(?:muntah\s+(?:\w+\s+){0,2}(?:hitam|kehitaman)|seperti\s+(?:bubuk\s+)?kopi)\b/,
    label: 'Muntah berwarna hitam pekat (seperti kopi)',
    symptom: 'mual_muntah',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:tidak|tak|gak|nggak|sulit|susah)\s+(?:bisa|mampu|sanggup)\s+(?:bicara|berbicara|ngomong|ucap|mengucapkan)\b|\b(?:2|3|dua|tiga)\s*kata\b/,
    label: 'Sesak berat hingga tidak mampu bicara 2–3 kata per napas',
    symptom: 'sesak_napas',
    checkNegation: false,
  },
  {
    pattern:
      /\b(?:kaki\s+(?:\w+\s+){0,2}(?:lemah|lumpuh|mati\s+rasa)|(?:kelemahan|lumpuh)\s+(?:\w+\s+){0,2}(?:kaki|tungkai|separuh)|lumpuh|inkontinensia)\b/,
    label: 'Kelemahan tungkai mendadak / curiga kompresi saraf tulang belakang',
    symptom: 'nyeri_mendadak',
    checkNegation: true,
  },
  {
    pattern: /\b(?:tidak|tak|gak|nggak)\s+(?:bisa|mampu)\s+menahan\s+(?:bab|bak|kencing)\b/,
    label: 'Inkontinensia akut (tidak bisa menahan BAB/BAK)',
    symptom: 'nyeri_mendadak',
    checkNegation: false,
  },
  {
    pattern: /\bperut\s+(?:\w+\s+){0,3}(?:keras|papan)\b/,
    label: 'Perut keras seperti papan',
    symptom: 'nyeri_mendadak',
    checkNegation: true,
  },
  {
    pattern: /\b(?:menggigil\s+(?:hebat|keras|parah|tak\s+terkendali)|hipotensi)\b/,
    label: 'Menggigil hebat / tanda risiko sepsis atau hipotensi',
    symptom: 'demam_infeksi',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:cedera\s+kepala|benturan\s+kepala|kepala\s+(?:terbentur|terantuk|berdarah))\b/,
    label: 'Riwayat jatuh / cedera kepala akut',
    symptom: 'delirium',
    checkNegation: true,
  },
  {
    pattern: /\b(?:melukai\s+diri|menyakiti\s+diri|mengamuk|agresif\s+(?:hebat|berbahaya)|bunuh\s+diri)\b/,
    label: 'Risiko melukai diri atau kondisi perilaku darurat',
    symptom: 'delirium',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:kepotong|terpotong|terputus|amputasi|(?:kaki|tangan|jari|lengan|tubuh)\s+(?:\w+\s+){0,2}(?:putus|terputus|kepotong|terpotong)|putus\s+(?:kaki|tangan|jari))\b/,
    label: 'Cedera berat / anggota tubuh terputus (darurat trauma)',
    symptom: 'nyeri_mendadak',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:perdarahan\s+(?:hebat|berat|aktif|banyak|deras)|pendarahan\s+(?:hebat|berat|aktif|banyak|deras)|berdarah\s+(?:banyak|hebat|deras|parah|terus)|darah\s+(?:mengucur|mengalir\s+deras|tidak\s+berhenti)|luka\s+(?:parah|robek\s+besar|terbuka\s+lebar|tusuk|tembak)|patah\s+tulang)\b/,
    label: 'Perdarahan berat atau cedera fisik serius',
    symptom: 'nyeri_mendadak',
    checkNegation: true,
  },
  {
    pattern:
      /\b(?:henti\s+napas|tidak\s+bernapas|tak\s+bernapas|napas\s+berhenti|henti\s+jantung|jantung\s+berhenti|keracunan|overdosis)\b/,
    label: 'Kegawatdaruratan mengancam nyawa (henti napas / keracunan / overdosis)',
    symptom: 'sesak_napas',
    checkNegation: false,
  },
];

const CHEMO_PATTERN = /\b(?:kemo|kemoterapi)\b/;
const FEVER_SIGN_PATTERN =
  /\b(?:demam|panas|menggigil|meriang)\b|\b(?:suhu\s*(?:[:=]|tinggi)?\s*)?(?:3[89]|4[0-2])(?:[.,]\d)?\s*(?:°|derajat|c\b)/;

const SPO2_VALUE_RE =
  /\b(?:spo2|saturasi(?:\s+oksigen)?|oksimeter|oximeter|oksigen)\s*(?:[:=<>]|di\s*bawah|kurang\s*dari|turun(?:\s+ke)?|tinggal|cuma|hanya)?\s*(\d{2,3})\s*%?/g;
const SPO2_EXPLICIT_LOW_RE =
  /\b(?:spo2|saturasi(?:\s+oksigen)?)\s*(?:<\s*90|di\s*bawah\s*90|kurang\s*dari\s*90)\b/;

function detectLowSpo2(normalized: string): string | null {
  SPO2_VALUE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SPO2_VALUE_RE.exec(normalized)) !== null) {
    if (isNegatedBefore(normalized, match.index)) continue;
    const value = Number.parseInt(match[1], 10);
    if (Number.isFinite(value) && value >= 40 && value < 90) {
      return `Saturasi oksigen (SpO2) rendah (${value}% < 90%)`;
    }
  }
  if (hasAffirmativeMatch(normalized, SPO2_EXPLICIT_LOW_RE, true)) {
    return 'Saturasi oksigen (SpO2) < 90%';
  }
  return null;
}

const YELLOW_PATTERNS: Array<{ pattern: RegExp; checkNegation: boolean }> = [
  { pattern: /\bskala\s*(?:7|8|9|10)\b/, checkNegation: true },
  { pattern: /\b(?:3x|3\s*kali|tiga\s*kali)\b/, checkNegation: true },
  { pattern: /\b(?:morfin|opioid)\b/, checkNegation: true },
  { pattern: /\bnyeri\s+(?:berat|hebat)\b/, checkNegation: true },
  { pattern: /\b(?:12|24|48)\s*jam\b/, checkNegation: true },
  { pattern: /\b(?:dimuntahkan|halusinasi|nanah|pekat)\b/, checkNegation: true },
];

function normalizeTriageInput(input: string): string {
  return input
    .toLowerCase()
    .replace(/\bmorpin\b/g, 'morfin')
    .replace(/\bsesek\b/g, 'sesak')
    .replace(/\bnafas\b/g, 'napas')
    .replace(/\bngos[\s-]*ngosan\b/g, 'sesak')
    .replace(/\bngilu\b/g, 'nyeri')
    .replace(/\bkelojotan\b/g, 'kejang')
    .replace(/\bitem\b/g, 'hitam')
    .replace(/\bpanas\s+tinggi\b/g, 'demam 38 derajat')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectSymptomCategory(normalized: string): DetectedSymptomKey {
  if (
    hasAffirmativeMatch(
      normalized,
      /\b(?:sesak|napas|oksigen|spo2|saturasi|biru|kebiruan|membiru|sianosis|ngos)\b/,
      true
    )
  ) {
    return 'sesak_napas';
  }
  if (
    hasAffirmativeMatch(
      normalized,
      /\b(?:mual|muntah|enek|perut|cairan|dehidrasi)\b/,
      true
    )
  ) {
    return 'mual_muntah';
  }
  if (
    hasAffirmativeMatch(
      normalized,
      /\b(?:bingung|gelisah|melantur|halusinasi|ngaco|delirium|kejang|pingsan)\b/,
      true
    ) ||
    /\b(?:sulit\s+dibangunkan|(?:tidak|tak|penurunan)\s+(?:sadar|kesadaran))\b/.test(normalized)
  ) {
    return 'delirium';
  }
  if (
    hasAffirmativeMatch(
      normalized,
      /\b(?:demam|panas|suhu|38|39|menggigil|meriang|infeksi|nanah)\b/,
      true
    )
  ) {
    return 'demam_infeksi';
  }
  if (
    hasAffirmativeMatch(
      normalized,
      /\b(?:nyeri|sakit|pegal|morfin|opioid|rescue|dada|tulang)\b/,
      true
    )
  ) {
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
    case 'lainnya':
    default:
      return {
        headline: 'Panduan Kenyamanan Umum di Rumah & Observasi Gejala',
        calming_message:
          'Tidak terdeteksi tanda bahaya darurat akut dari keluhan yang disampaikan. Bantu pasien beristirahat nyaman sambil memantau perkembangan keluhan.',
        immediate_actions: [
          'Bantu pasien berada di posisi istirahat paling nyaman di ruangan yang tenang dengan sirkulasi udara baik.',
          'Bila pasien sadar penuh dan tidak mual hebat, tawarkan minum air sedikit-sedikit agar tetap nyaman.',
          'Catat waktu munculnya keluhan pada Jurnal ESAS-R serta tambahkan ke Agenda Pertanyaan Dokter untuk dibahas saat kontrol.',
        ],
        avoid_actions: [
          'JANGAN menambah, menggandakan, atau memulai obat baru tanpa instruksi dokter.',
          'JANGAN menggerus tablet obat lepas lambat tanpa petunjuk apoteker/dokter.',
        ],
        escalate_trigger:
          'Hubungi tim medis bila keluhan menetap/memberat; segera ke IGD / panggil 119 bila muncul sesak berat, bibir biru, nyeri dada, muntah darah/hitam, kejang, demam pasca-kemo, atau penurunan kesadaran.',
        reassess_minutes: 60,
      };
  }
}

/**
 * Deterministic Local Offline Triage Rule Engine (< 1ms execution).
 * Strict Red-Flag-First evaluation with negation awareness + strict non-goals (No Diagnosis, No Dosage Calculation).
 */
export function runLocalOfflineTriage(
  rawInput: string,
  rescueCount24h = 0
): StructuredTriageResponse {
  const cleanTranscript = rawInput.trim() || 'Keluhan teks tanpa detail spesifik';
  const normalized = normalizeTriageInput(cleanTranscript);

  const matchedRedFlags: string[] = [];
  let redSymptomOverride: DetectedSymptomKey | undefined;

  const pushRedFlag = (label: string, symptom: DetectedSymptomKey) => {
    if (!matchedRedFlags.includes(label)) {
      matchedRedFlags.push(label);
    }
    if (!redSymptomOverride) {
      redSymptomOverride = symptom;
    }
  };

  // Check SpO2 < 90% numerically & explicitly
  const lowSpo2Label = detectLowSpo2(normalized);
  if (lowSpo2Label) {
    pushRedFlag(lowSpo2Label, 'sesak_napas');
  }

  // Check Neutropenic Fever (chemo + fever/chills, both affirmative)
  if (
    hasAffirmativeMatch(normalized, CHEMO_PATTERN, true) &&
    hasAffirmativeMatch(normalized, FEVER_SIGN_PATTERN, true)
  ) {
    pushRedFlag(
      'Demam/menggigil pada pasien sedang/baru kemoterapi (risiko neutropenia darurat)',
      'demam_infeksi'
    );
  }

  // Check remaining Red Flag rules with negation awareness
  for (const rule of RED_FLAG_RULES) {
    if (hasAffirmativeMatch(normalized, rule.pattern, rule.checkNegation)) {
      pushRedFlag(rule.label, rule.symptom);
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
  const hasYellowMatch = YELLOW_PATTERNS.some((rule) =>
    hasAffirmativeMatch(normalized, rule.pattern, rule.checkNegation)
  );
  if (hasYellowMatch || rescueCount24h >= 3) {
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

export interface GuardrailOptions {
  originalText?: string;
  rescueCount24h?: number;
}

/**
 * Enforces client-side Clinical Guardrails even on AI proxy responses:
 * - Re-scans BOTH AI transcript and original user text for missed Red Flags (never downgrade safety!)
 * - Enforces YELLOW minimum when rescueCount24h >= 3.
 * - Defensively normalizes arrays and ensures avoidance of self-dosage modification is always explicit.
 */
export function enforceClinicalGuardrails(
  aiResult: StructuredTriageResponse,
  options: GuardrailOptions = {}
): StructuredTriageResponse {
  const rescueCount24h = options.rescueCount24h ?? 0;
  const combinedText = [aiResult.transcript || '', options.originalText || '']
    .map((s) => s.trim())
    .filter(Boolean)
    .join('. ');

  const localCheck = runLocalOfflineTriage(combinedText, rescueCount24h);
  if (localCheck.urgency_level === 'RED' && aiResult.urgency_level !== 'RED') {
    return {
      ...localCheck,
      transcript: aiResult.transcript || options.originalText || localCheck.transcript,
    };
  }

  const rawImmediate = Array.isArray(aiResult.immediate_actions)
    ? aiResult.immediate_actions.filter((a) => typeof a === 'string' && a.trim().length > 0)
    : [];
  const rawAvoid = Array.isArray(aiResult.avoid_actions)
    ? aiResult.avoid_actions.filter((a) => typeof a === 'string' && a.trim().length > 0)
    : [];
  const rawRedFlags = Array.isArray(aiResult.detected_red_flags)
    ? aiResult.detected_red_flags.filter((r) => typeof r === 'string' && r.trim().length > 0)
    : [];

  let urgency = aiResult.urgency_level;
  let headline = aiResult.headline;
  let calmingMessage = aiResult.calming_message;

  if (rescueCount24h >= 3 && urgency === 'GREEN') {
    urgency = 'YELLOW';
    headline = `Frekuensi Obat Ekstra ${rescueCount24h}x/24 Jam — ${headline}`;
    calmingMessage = `Tercatat penggunaan obat ekstra (rescue dose) ${rescueCount24h}x dalam 24 jam terakhir sehingga disarankan menghubungi dokter dalam 2–12 jam. ${calmingMessage}`;
  }

  const hasDosageGuardrail = rawAvoid.some((a) =>
    /(dosis|ganda|opioid|morfin|resep)/i.test(a)
  );
  const safeAvoid = hasDosageGuardrail
    ? rawAvoid
    : [
        ...rawAvoid,
        'JANGAN mengubah atau menggandakan dosis obat sendiri tanpa instruksi dokter.',
      ];

  return {
    ...aiResult,
    urgency_level: urgency,
    headline,
    calming_message: calmingMessage,
    detected_red_flags: rawRedFlags,
    immediate_actions:
      rawImmediate.length > 0 ? rawImmediate : localCheck.immediate_actions,
    avoid_actions: safeAvoid,
    reassess_minutes: urgency === 'RED' ? null : (aiResult.reassess_minutes ?? 60),
  };
}

export interface HybridTriageInput {
  text: string;
  audioBase64?: string;
  audioMimeType?: string;
}

export interface HybridTriageOutcome {
  result: StructuredTriageResponse | null;
  source: TriageSession['source'];
  usedFallback: boolean;
  audioUnprocessed?: boolean;
  diagnosticHint?: string;
  session: TriageSession | null;
}

function buildDiagnosticHint(status?: number, code?: string, upstreamStatus?: number | null): string {
  if (code === 'TIMEOUT') {
    return 'Koneksi ke server AI melebihi batas waktu (timeout 25 detik).';
  }
  if (status === 503 || code === 'API_KEY_MISSING') {
    return 'Kunci layanan AI belum aktif di server (HTTP 503).';
  }
  if (status === 401 || code === 'AUTH_REQUIRED') {
    return 'Sesi akun perlu diperbarui — coba muat ulang halaman atau masuk ulang (HTTP 401).';
  }
  if (status === 429 || code === 'RATE_LIMITED') {
    return 'Permintaan sementara dibatasi — tunggu sebentar lalu coba lagi (HTTP 429).';
  }
  if (status === 413) {
    return 'Ukuran rekaman audio melebihi batas 1 MB — coba rekam lebih singkat (HTTP 413).';
  }
  if (status === 400) {
    return 'Format rekaman audio perangkat belum dikenali server (HTTP 400).';
  }
  if (status === 504 || code === 'GEMINI_TIMEOUT') {
    return 'Server AI terlalu lama merespons (HTTP 504).';
  }
  if (status === 502 || code === 'GEMINI_UPSTREAM_ERROR') {
    return upstreamStatus
      ? `Layanan AI Gemini mengembalikan kendala (HTTP 502 · kode ${upstreamStatus}).`
      : 'Layanan AI Gemini sedang terkendala atau menolak permintaan (HTTP 502).';
  }
  if (status) {
    return `Server triase mengembalikan kode HTTP ${status}.`;
  }
  return 'Koneksi ke server triase terputus atau tidak terjangkau.';
}

/**
 * Executes Hybrid Triage (Network-Only Gemini Proxy with 8000ms timeout -> Auto-Fallback Offline Engine)
 * and persists the session automatically to IndexedDB `triage_sessions`.
 *
 * CLINICAL SAFETY RULE:
 * If the user submitted ONLY an audio recording (empty text) and the device is offline or the AI proxy fails,
 * we NEVER fabricate a GREEN ("safe") verdict for unheard audio. Instead we return `audioUnprocessed: true`
 * so the UI directs the caregiver immediately to the offline 5-symptom Red-Flag checklist or text input.
 */
export async function submitHybridTriage(
  input: HybridTriageInput
): Promise<HybridTriageOutcome> {
  const rescueCount24h = await getRescueCountLast24Hours();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
  const trimmedText = input.text.trim();
  const hasAudio = Boolean(input.audioBase64);

  let result: StructuredTriageResponse | null = null;
  let source: TriageSession['source'] = 'offline_local';
  let usedFallback = false;

  if (isOnline && (trimmedText.length > 0 || hasAudio)) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25_000);
    let failureHint: string | undefined;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) {
          headers.Authorization = `Bearer ${data.session.access_token}`;
        }
      }

      const response = await fetch(resolveApiUrl('/api/triage'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: trimmedText,
          audioBase64: input.audioBase64,
          audioMimeType: input.audioMimeType,
          rescueCount24h,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errPayload: { code?: string; upstreamStatus?: number | null } | null = null;
        try {
          errPayload = (await response.json()) as { code?: string; upstreamStatus?: number | null };
        } catch {
          // Non-JSON error body
        }
        failureHint = buildDiagnosticHint(
          response.status,
          errPayload?.code,
          errPayload?.upstreamStatus
        );
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as StructuredTriageResponse;
      if (
        !data ||
        typeof data.headline !== 'string' ||
        !['RED', 'YELLOW', 'GREEN'].includes(data.urgency_level)
      ) {
        failureHint = 'Format respons server AI tidak valid.';
        throw new Error('Invalid schema from triage proxy');
      }

      result = enforceClinicalGuardrails(data, {
        originalText: trimmedText,
        rescueCount24h,
      });
      source = hasAudio ? 'gemini_voice' : 'gemini_text';
    } catch (err) {
      usedFallback = true;
      if (!failureHint) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        failureHint = buildDiagnosticHint(undefined, isAbort ? 'TIMEOUT' : undefined);
      }
      if (!trimmedText && hasAudio) {
        return {
          result: null,
          source: 'offline_local',
          usedFallback: true,
          audioUnprocessed: true,
          diagnosticHint: failureHint,
          session: null,
        };
      }
      result = runLocalOfflineTriage(trimmedText, rescueCount24h);
      source = 'offline_local';
    } finally {
      clearTimeout(timeoutId);
    }
  } else {
    usedFallback = !isOnline;
    if (!trimmedText && hasAudio) {
      return {
        result: null,
        source: 'offline_local',
        usedFallback: true,
        audioUnprocessed: true,
        diagnosticHint: 'Perangkat sedang offline (tidak terhubung internet).',
        session: null,
      };
    }
    result = runLocalOfflineTriage(trimmedText, rescueCount24h);
    source = 'offline_local';
  }

  const now = new Date();
  const session: TriageSession = {
    session_id: generateEntityId('trg'),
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

export interface InstantLocalEvaluation {
  localResult: StructuredTriageResponse;
  rescueCount24h: number;
  /** True when the local deterministic engine matched a specific symptom category or RED/YELLOW rule */
  isRecognizedLocally: boolean;
  /** Persisted immediately when recognized locally so the caregiver gets <50ms zero-wait feedback */
  session: TriageSession | null;
}

export async function persistLocalTriageSession(
  localResult: StructuredTriageResponse
): Promise<TriageSession> {
  const now = new Date();
  const session: TriageSession = {
    session_id: generateEntityId('trg'),
    timestamp: now.toISOString(),
    source: 'offline_local',
    tree_id: localResult.detected_symptom,
    symptom_label: SYMPTOM_LABELS[localResult.detected_symptom] ?? 'Keluhan Paliatif',
    urgency_result: localResult.urgency_level,
    headline: localResult.headline,
    transcript_or_path: [localResult.transcript],
    time_block: getTimeBlock(now),
  };
  await saveTriageSessionLocalAndCloud(session);
  return session;
}

/**
 * Stage 1 of Instant-First Triage (< 50ms):
 * Runs local clinical rule engine immediately on text transcript (from voice dictation or typing).
 * - If recognized (any RED/YELLOW flag or one of the 5 core symptoms), persists and returns right away.
 * - If unrecognized ('lainnya' + GREEN), defers persistence so Gemini AI can execute directly first.
 */
export async function evaluateInstantLocalTriage(text: string): Promise<InstantLocalEvaluation> {
  const rescueCount24h = await getRescueCountLast24Hours();
  const trimmedText = text.trim();
  const localResult = runLocalOfflineTriage(trimmedText, rescueCount24h);
  const isRecognizedLocally =
    localResult.urgency_level !== 'GREEN' || localResult.detected_symptom !== 'lainnya';

  const session = isRecognizedLocally ? await persistLocalTriageSession(localResult) : null;
  return {
    localResult,
    rescueCount24h,
    isRecognizedLocally,
    session,
  };
}

export interface GeminiTextOptimizationOptions {
  text: string;
  rescueCount24h: number;
  /** Baseline local result so AI optimization never downgrades urgency already shown to caregiver */
  baselineLocalResult?: StructuredTriageResponse;
  /** Existing session ID to upgrade in-place (prevents duplicate history rows) */
  existingSessionId?: string | null;
  timeoutMs?: number;
}

/**
 * Stage 2 of Instant-First Triage (Non-blocking AI Optimization or Direct Execution for Unrecognized Symptoms):
 * Sends lightweight text (~200 bytes, not heavy audio Base64) to `/api/triage`, enforces clinical guardrails,
 * never downgrades local urgency, and updates or creates the triage session cleanly.
 */
export async function requestGeminiTextTriage(
  options: GeminiTextOptimizationOptions
): Promise<{ result: StructuredTriageResponse; sessionId: string } | null> {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
  const trimmedText = options.text.trim();
  if (!isOnline || !trimmedText) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        headers.Authorization = `Bearer ${data.session.access_token}`;
      }
    }

    const response = await fetch(resolveApiUrl('/api/triage'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: trimmedText,
        rescueCount24h: options.rescueCount24h,
      }),
      signal: controller.signal,
    });

    if (!response.ok) return null;

    const data = (await response.json()) as StructuredTriageResponse;
    if (
      !data ||
      typeof data.headline !== 'string' ||
      !['RED', 'YELLOW', 'GREEN'].includes(data.urgency_level)
    ) {
      return null;
    }

    let guardrailed = enforceClinicalGuardrails(data, {
      originalText: trimmedText,
      rescueCount24h: options.rescueCount24h,
    });

    // Never downgrade a local YELLOW warning to GREEN during background AI optimization
    if (
      options.baselineLocalResult?.urgency_level === 'YELLOW' &&
      guardrailed.urgency_level === 'GREEN'
    ) {
      guardrailed = {
        ...guardrailed,
        urgency_level: 'YELLOW',
        reassess_minutes: guardrailed.reassess_minutes ?? 60,
      };
    }

    if (options.existingSessionId) {
      await updateTriageSessionLocalAndCloud(options.existingSessionId, {
        source: 'gemini_text',
        tree_id: guardrailed.detected_symptom,
        symptom_label: SYMPTOM_LABELS[guardrailed.detected_symptom] ?? 'Keluhan Paliatif',
        urgency_result: guardrailed.urgency_level,
        headline: guardrailed.headline,
        transcript_or_path: [guardrailed.transcript],
      });
      return { result: guardrailed, sessionId: options.existingSessionId };
    }

    const now = new Date();
    const newSession: TriageSession = {
      session_id: generateEntityId('trg'),
      timestamp: now.toISOString(),
      source: 'gemini_text',
      tree_id: guardrailed.detected_symptom,
      symptom_label: SYMPTOM_LABELS[guardrailed.detected_symptom] ?? 'Keluhan Paliatif',
      urgency_result: guardrailed.urgency_level,
      headline: guardrailed.headline,
      transcript_or_path: [guardrailed.transcript],
      time_block: getTimeBlock(now),
    };
    await saveTriageSessionLocalAndCloud(newSession);
    return { result: guardrailed, sessionId: newSession.session_id };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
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
