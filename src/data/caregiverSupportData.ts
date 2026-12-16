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
      { id: 'dek-1', text: 'Ubah posisi miring kiri / telentang / miring kanan setiap 2 jam dengan gerakan mengangkat (jangan menyeret kulit di seprai).' },
      { id: 'dek-2', text: 'Selipkan bantal lembut di antara kedua lutut dan mata kaki agar tulang tidak saling menekan.' },
      { id: 'dek-3', text: 'Pastikan kain seprai selalu kering, bersih, dan tidak terlipat mengganjal punggung atau bokong.' },
      { id: 'dek-4', text: 'Periksa kemerahan kulit di area tulang ekor, tumit, dan pinggul setiap pagi; oleskan pelembap lembut (jangan memijat area kulit yang sudah memerah).' },
    ],
  },
  {
    guide_id: 'oral_care',
    title: 'Perawatan Mulut & Bibir Kering (Oral Care)',
    subtitle: 'Menjaga kenyamanan mulut saat asupan makan/minum berkurang',
    accent: 'sky',
    items: [
      { id: 'ora-1', text: 'Bersihkan rongga mulut dan lidah 2–3 kali sehari menggunakan sikat gigi berbulu ekstra lembut atau kasa basah bersih.' },
      { id: 'ora-2', text: 'Gunakan larutan kumur air matang hangat + sejumput garam (hindari obat kumur beralkohol karena perih dan mengeringkan mukosa).' },
      { id: 'ora-3', text: 'Oleskan pelembap bibir berbahan dasar air/lanolin tipis-tipis agar bibir tidak pecah-pecah.' },
      { id: 'ora-4', text: 'Jika muncul bercak putih tebal di lidah (curiga jamur) atau sariawan nyeri menelan, catat untuk dilaporkan ke dokter.' },
    ],
  },
  {
    guide_id: 'posisi_tidur',
    title: 'Posisi Tidur & Pernapasan Nyaman',
    subtitle: 'Mengurangi sesak malam hari dan risiko tersedak',
    accent: 'violet',
    items: [
      { id: 'pos-1', text: 'Gunakan susunan 2–3 bantal membentuk sudut bersandar 30°–45° (semi-Fowler) bila pasien mudah sesak atau mual.' },
      { id: 'pos-2', text: 'Topang kedua lengan bawah dengan bantal samping agar otot bahu rileks dan rongga dada lebih lega.' },
      { id: 'pos-3', text: 'Pertahankan posisi kepala lebih tinggi minimal 30–45 menit setelah pasien minum atau makan.' },
      { id: 'pos-4', text: 'Siapkan lampu tidur redup hangat dan bel/panggilan mudah dijangkau tangan pasien saat malam.' },
    ],
  },
  {
    guide_id: 'konstipasi_opioid',
    title: 'Manajemen Konstipasi Pendamping Opioid',
    subtitle: 'Pendampingan harian selama pasien mengonsumsi morfin/opioid',
    accent: 'amber',
    items: [
      { id: 'kon-1', text: 'Pastikan obat pencahar pendamping dari resep dokter diminum rutin sesuai jadwal (jangan menunggu perut keras).' },
      { id: 'kon-2', text: 'Tawarkan tegukan air hangat atau kuah sup/jus buah lembut di pagi hari sesuai toleransi menelan pasien.' },
      { id: 'kon-3', text: 'Jaga privasi dan bantu posisi duduk/setengah jongkok yang nyaman bila pasien masih kuat ke kursi komod.' },
      { id: 'kon-4', text: 'Catat hari terakhir BAB; hubungi dokter bila belum BAB > 3 hari atau disertai nyeri perut melilit dan muntah.' },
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
  'Apakah Anda merasa tidak memiliki cukup waktu untuk diri sendiri karena waktu tersita merawat pasien?',
  'Apakah Anda merasa stres atau tertekan saat harus membagi tanggung jawab merawat pasien dengan pekerjaan atau keluarga lain?',
  'Apakah Anda merasa tidak yakin mengenai apa yang harus dilakukan untuk membantu kenyamanan pasien?',
  'Secara keseluruhan, seberapa berat beban fisik dan emosional yang Anda rasakan dalam merawat pasien minggu ini?',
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
        'Ketahanan Anda terjaga baik. Pertahankan waktu istirahat tidur singkat, hidrasi cukup, dan apresiasi diri Anda setiap hari.',
    };
  }
  if (total <= 10) {
    return {
      level: 'Beban Sedang',
      badgeColor: 'amber',
      recommendation:
        'Mulai tampak tanda kelelahan pendamping. Jadwalkan jeda istirahat 2–3 jam tanpa gangguan minggu ini dan gunakan skrip pembagian jadwal keluarga di atas.',
    };
  }
  return {
    level: 'Beban Tinggi',
    badgeColor: 'rose',
    recommendation:
      'Anda menanggung beban sangat tinggi—kesehatan Anda sama pentingnya dengan kenyamanan pasien. Segera minta anggota keluarga lain mengambil alih giliran jaga malam dan bicarakan dukungan perawat homecare/paliatif saat kontrol dokter.',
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
