export interface MicroGuideItem {
  id: string;
  text: string;
}

export interface MicroGuide {
  guide_id: string;
  title: string;
  subtitle: string;
  accent: 'sky' | 'emerald' | 'amber' | 'violet';
  items: MicroGuideItem[];
}

export const CAREGIVER_MICRO_GUIDES: MicroGuide[] = [
  {
    guide_id: 'dekubitus',
    title: 'Pencegahan Luka Tekan (Dekubitus)',
    subtitle: 'Untuk pasien yang banyak berbaring di tempat tidur',
    accent: 'emerald',
    items: [
      { id: 'dek-1', text: 'Ganti posisi tidur tiap 2 jam dengan mengangkat, bukan menyeret.' },
      { id: 'dek-2', text: 'Selipkan bantal lembut di antara lutut dan mata kaki.' },
      { id: 'dek-3', text: 'Pastikan seprai selalu kering, bersih, dan tidak terlipat.' },
      { id: 'dek-4', text: 'Cek kemerahan kulit tiap pagi; oles pelembap tanpa memijat.' },
    ],
  },
  {
    guide_id: 'oral_care',
    title: 'Perawatan Mulut & Bibir Kering',
    subtitle: 'Menjaga mulut tetap nyaman saat makan/minum berkurang',
    accent: 'sky',
    items: [
      { id: 'ora-1', text: 'Bersihkan mulut & lidah 2–3x sehari pakai sikat lembut atau kasa basah.' },
      { id: 'ora-2', text: 'Kumur air hangat + sedikit garam (hindari obat kumur beralkohol).' },
      { id: 'ora-3', text: 'Oles pelembap bibir tipis-tipis agar tidak pecah-pecah.' },
      { id: 'ora-4', text: 'Catat ke dokter jika muncul bercak putih tebal atau sariawan nyeri.' },
    ],
  },
  {
    guide_id: 'posisi_tidur',
    title: 'Posisi Tidur & Napas Nyaman',
    subtitle: 'Mengurangi sesak malam hari dan risiko tersedak',
    accent: 'violet',
    items: [
      { id: 'pos-1', text: 'Susun 2–3 bantal posisi bersandar 30°–45° saat sesak atau mual.' },
      { id: 'pos-2', text: 'Topang kedua lengan dengan bantal agar bahu dan dada rileks.' },
      { id: 'pos-3', text: 'Jaga kepala tetap tinggi 30–45 menit setelah makan atau minum.' },
      { id: 'pos-4', text: 'Siapkan lampu tidur redup dan bel panggilan di dekat tangan pasien.' },
    ],
  },
  {
    guide_id: 'konstipasi_opioid',
    title: 'Atasi Sembelit Saat Minum Obat Nyeri',
    subtitle: 'Pendampingan harian selama konsumsi obat nyeri resep',
    accent: 'amber',
    items: [
      { id: 'kon-1', text: 'Minum obat pencahar resep secara rutin, jangan tunggu perut keras.' },
      { id: 'kon-2', text: 'Tawarkan air hangat, kuah sup, atau jus lembut di pagi hari.' },
      { id: 'kon-3', text: 'Bantu posisi duduk nyaman dengan privasi saat pasien ingin BAB.' },
      { id: 'kon-4', text: 'Hubungi dokter jika belum BAB > 3 hari atau perut nyeri melilit.' },
    ],
  },
];

export interface ConversationStarter {
  id: string;
  audience: string;
  title: string;
  script_text: string;
  agenda_question?: string;
}

export const CONVERSATION_STARTERS: ConversationStarter[] = [
  {
    id: 'cs-dokter-nyeri',
    audience: 'Ke Dokter Onkologi / Paliatif',
    title: 'Melaporkan Nyeri Dini Hari & Frekuensi Obat Ekstra',
    script_text:
      'Selamat pagi Dok, kami mencatat gejala di rumah melalui COMPASS. Dalam 3 hari terakhir nyeri sering muncul kembali sekitar pukul 02.00 dini hari sebelum jadwal obat pagi, dan kami perlu memberikan obat ekstra 3 kali sehari. Mohon arahan Dokter apakah jadwal obat dasar perlu dievaluasi?',
    agenda_question:
      'Nyeri muncul ulang dini hari & rescue dose ≥3x/24 jam: apakah jadwal obat nyeri dasar perlu dievaluasi, Dok?',
  },
  {
    id: 'cs-kerabat-herbal',
    audience: 'Ke Kerabat / Tetangga (Soal Herbal)',
    title: 'Menolak Saran Rebusan Herbal Tanpa Menyinggung Perasaan',
    script_text:
      'Terima kasih banyak atas perhatian dan doanya untuk Ibu. Saat ini organ hati dan ginjal Ibu sedang bekerja keras memproses obat resmi dari dokter onkologi, sehingga dokter berpesan agar kami tidak mencampur rebusan herbal dulu supaya tidak terjadi interaksi obat. Kami catat dulu sarannya untuk ditanyakan ke dokter pada jadwal kontrol berikutnya ya.',
    agenda_question:
      'Keluarga menanyakan keamanan produk suplemen/herbal pendamping: apakah aman atau sebaiknya dihindari sepenuhnya selama terapi saat ini, Dok?',
  },
  {
    id: 'cs-keluarga-jaga',
    audience: 'Ke Anggota Keluarga Inti',
    title: 'Meminta Pembagian Giliran Jaga Malam (Mencegah Burnout)',
    script_text:
      'Teman-teman keluarga, supaya pendampingan Ibu tetap sabar, teliti dengan jadwal obat, dan tidak kelelahan berat, saya butuh bantuan berbagi giliran jaga malam minimal 2 malam minggu ini. Semua jadwal obat, langkah darurat, dan catatan harian Ibu sudah rapi di COMPASS dan bisa saya bagikan lewat file backup terenkripsi.',
  },
  {
    id: 'cs-dokter-rescue',
    audience: 'Ke Dokter / Apoteker Paliatif',
    title: 'Memastikan Aturan Aman Obat Ekstra (Rescue Dose)',
    script_text:
      'Dok, kami ingin memastikan pemahaman keluarga di rumah sudah tepat: jika nyeri atau sesak mendadak muncul di sela jadwal rutin, obat ekstra mana yang boleh diberikan, berapa jarak waktu minimal antar-pemberian, dan pada batas berapa kali dalam sehari kami wajib melapor ke Dokter?',
    agenda_question:
      'Mohon konfirmasi tertulis aturan obat ekstra (rescue dose): jarak waktu minimal dan batas maksimal harian kapan kami wajib melapor.',
  },
];

export const ZARIT_4_QUESTIONS: string[] = [
  'Apakah waktu untuk diri sendiri terasa berkurang saat merawat pasien?',
  'Apakah Anda merasa tertekan membagi waktu merawat pasien & urusan lain?',
  'Apakah Anda kadang bingung harus berbuat apa demi kenyamanan pasien?',
  'Seberapa berat beban fisik & batin Anda merawat pasien minggu ini?',
];

export const ZARIT_SCALE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '0 · Tidak Pernah' },
  { value: 1, label: '1 · Jarang' },
  { value: 2, label: '2 · Kadang-kadang' },
  { value: 3, label: '3 · Cukup Sering' },
  { value: 4, label: '4 · Hampir Selalu' },
];

export function interpretZaritScore(total: number): {
  level: 'Beban Ringan' | 'Beban Sedang' | 'Beban Tinggi';
  badgeColor: 'emerald' | 'amber' | 'rose';
  recommendation: string;
} {
  if (total <= 5) {
    return {
      level: 'Beban Ringan',
      badgeColor: 'emerald',
      recommendation:
        'Kondisi Anda terjaga baik. Tetap jaga waktu istirahat dan minum cukup setiap hari.',
    };
  }
  if (total <= 10) {
    return {
      level: 'Beban Sedang',
      badgeColor: 'amber',
      recommendation:
        'Mulai muncul tanda lelah. Jadwalkan istirahat 2–3 jam minggu ini dan bagi giliran jaga.',
    };
  }
  return {
    level: 'Beban Tinggi',
    badgeColor: 'rose',
    recommendation:
      'Beban Anda sangat berat. Minta keluarga berbagi jaga malam dan konsultasikan dukungan perawat.',
  };
}

export interface PalliativeDirectoryEntry {
  id: string;
  institution: string;
  city: string;
  service: string;
  phone: string;
}

export const INDONESIAN_PALLIATIVE_DIRECTORY: PalliativeDirectoryEntry[] = [
  {
    id: 'dir-119',
    institution: 'Public Safety Center (PSC) Kemenkes RI',
    city: 'Nasional (24 Jam)',
    service: 'Ambulans Gawat Darurat & Koordinasi IGD',
    phone: '119',
  },
  {
    id: 'dir-dharmais',
    institution: 'RS Kanker Dharmais — Instalasi Perawatan Paliatif',
    city: 'DKI Jakarta',
    service: 'Pusat Kanker Nasional, Poli Paliatif & Nyeri Kanker',
    phone: '0215681570',
  },
  {
    id: 'dir-rscm',
    institution: 'RSUPN Dr. Cipto Mangunkusumo (RSCM)',
    city: 'DKI Jakarta',
    service: 'Tim Terpadu Onkologi & Psikosomatik Paliatif',
    phone: '1500135',
  },
  {
    id: 'dir-soetomo',
    institution: 'RSUD Dr. Soetomo — Pusat Pengembangan Paliatif & Bebas Nyeri',
    city: 'Surabaya',
    service: 'Poli Paliatif & Konsultasi Perawatan Rumah',
    phone: '0315501078',
  },
  {
    id: 'dir-sardjito',
    institution: 'RSUP Dr. Sardjito — Layanan Paliatif Kanker Terpadu',
    city: 'Yogyakarta',
    service: 'Onkologi Medis & Pendampingan Paliatif',
    phone: '0274631190',
  },
  {
    id: 'dir-yki',
    institution: 'Yayasan Kanker Indonesia (YKI Pusat)',
    city: 'Jakarta & Cabang Daerah',
    service: 'Dukungan Rumah Singgah, Edukasi & Pendampingan Pasien',
    phone: '0213152603',
  },
];
