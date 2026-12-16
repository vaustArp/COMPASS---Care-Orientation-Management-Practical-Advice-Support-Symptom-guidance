# COMPASS v2.0 — Pendamping Perawatan Paliatif Kanker di Rumah (iOS & Android PWA)

**COMPASS** (*Care, Orientation, Management, Practical Advice, Support & Symptom guidance*) adalah aplikasi web berbasis smartphone (*Progressive Web App* untuk iOS Safari & Android Chrome) yang dirancang **Offline-First & Local-First** bagi pasien dan keluarga perawat pasien kanker paliatif di rumah, dengan dukungan opsional **Cloud Sync terisolasi per akun (Supabase RLS)** dan **Backup Terenkripsi AES-GCM 256-bit**.

## Fitur Utama
- **Hybrid Triage Berpagar Klinis:** Input suara (`<= 60` detik, *ephemeral* `store: false`) & teks via Gemini (`gemini-4-hydrogen`) dengan *auto-fallback* `< 1` detik ke mesin aturan lokal sadar-negasi + 5 Pohon Keputusan FSM *Red-Flag-First* (tersimpan offline di IndexedDB) & animasi *Pursed-Lip Breathing*. Bila audio gagal diproses saat offline, aplikasi menolak menampilkan status aman palsu dan langsung mengarahkan ke checklist tanda bahaya offline.
- **Akses Darurat Tanpa Login:** Mode triase offline 5 gejala dan tombol panggilan cepat **119** tetap bisa diakses langsung dari layar masuk saat kondisi mendesak atau tanpa koneksi internet.
- **Jurnal ESAS-R & Pelacak Obat Berpagar Guardrail:** Pencatatan 10 dimensi ESAS-R harian (termasuk gejala tambahan), peringatan obat terlewat `> 30` menit (*"Jangan menggandakan dosis sendiri"*), pencatat *Rescue Dose* ($\Delta S$), serta **Sinkronisasi Alarm Layar Terkunci (`.ics`)** standar RFC 5545.
- **Analitik Client-Side & 1-Page Doctor Visit Brief:** Olah tren 7/14/30 hari dan kepatuhan obat periode otomatis di perangkat menjadi 1 halaman A4 bersih (`@media print`) serta ringkasan WhatsApp / Native Share Sheet.
- **Fuzzy Fact-Checker, Dukungan Caregiver & Backup AES-GCM 256-bit:** Pencarian bahasa awam Indonesia, panduan fisik interaktif, skrining *Zarit 4-Item*, dan ekspor/impor data antar-HP keluarga terenkripsi PIN (`.teduh.enc.json`, PBKDF2-SHA256 600.000 iterasi).

---

## Mode Penyimpanan & Privasi

1. **Mode Lokal Penuh (Tanpa Supabase):** Kosongkan `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`. Seluruh data perawatan hanya tersimpan di IndexedDB perangkat dan dapat dipindahkan antar-HP keluarga lewat file backup terenkripsi `.teduh.enc.json`.
2. **Mode Hybrid Local-First + Cloud Sync (Dengan Supabase):** Isi env var Supabase dan jalankan [supabase/schema.sql](supabase/schema.sql) di Supabase SQL Editor. Data tetap bekerja offline di IndexedDB (termasuk antrean hapus offline / *tombstone*) lalu tersinkronisasi aman ke PostgreSQL dengan *Row Level Security* (`auth.uid() = user_id`), dan endpoint `/api/triage` otomatis memverifikasi token sesi Supabase (`Authorization: Bearer <token>`).

---

## Panduan Deploy ke Vercel

1. **Import repositori di [vercel.com/new](https://vercel.com/new):** Framework Preset otomatis terdeteksi sebagai **Vite** (mengikuti `vercel.json`).
2. **Konfigurasi Environment Variables di Dashboard Vercel:**
   - **Wajib untuk Triase AI:**
     - `GEMINI_API_KEY` — API Key Google AI Studio / Gemini Anda.
   - **Opsional — Autentikasi & Cloud Sync (Supabase):**
     - `VITE_SUPABASE_URL` — URL proyek Supabase (`https://<ref>.supabase.co`).
     - `VITE_SUPABASE_ANON_KEY` — Anon public key Supabase.
     - *(Otomatis dipakai juga oleh `/api/triage` untuk verifikasi JWT pengguna; set `REQUIRE_TRIAGE_AUTH=false` hanya jika ingin membuka endpoint untuk demo publik tanpa login).*
   - **Opsional — Rate Limiter Terdistribusi Serverless & CORS:**
     - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` — direkomendasikan di produksi Vercel agar rate limit 15 req/menit konsisten lintas instans serverless.
     - `ALLOWED_ORIGIN` — misalnya `https://nama-domain-anda.vercel.app`.
3. **Jika memakai Supabase**, jalankan isi file `supabase/schema.sql` sekali di Supabase Dashboard &rarr; **SQL Editor**.
4. Klik **Deploy**. Buka URL `https://...vercel.app` dari **Safari (iPhone)** atau **Chrome (Android)**, ketuk **Pasang**, lalu aktifkan **Alarm Obat Layar Terkunci**.

---

## Pengembangan Lokal

```bash
# 1. Instal dependensi
npm ci

# 2. Jalankan Backend Proxy Lokal (Port 8787)
npm run server

# 3. Jalankan Frontend PWA (Port 5173)
npm run dev

# 4. Jalankan Unit & Integration Tests + Strict TypeCheck & Build Produksi
npm run test
npm run build
```
