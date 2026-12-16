# COMPASS v2.0 — Pendamping Perawatan Paliatif Kanker di Rumah (iOS & Android PWA)

**COMPASS** (*Care, Orientation, Management, Practical Advice, Support & Symptom guidance*) adalah aplikasi web berbasis smartphone (*Progressive Web App* untuk iOS Safari & Android Chrome) yang dirancang **Offline-First** dan **Local-First (Zero-PII)** bagi keluarga perawat pasien kanker paliatif di rumah.

## Fitur Utama
- **Hybrid Triage Berpagar Klinis:** Input suara (`<= 60` detik, *ephemeral* `store: false`) & teks via Gemini (`gemini-4-hydrogen`) dengan *auto-fallback* `< 1` detik ke aturan lokal + 5 Pohon Keputusan FSM *Red-Flag-First* & animasi *Pursed-Lip Breathing*.
- **Jurnal ESAS-R & Pelacak Obat Berpagar Guardrail:** Pencatatan 10 dimensi ESAS-R harian, peringatan obat terlewat `> 30` menit (*"Jangan menggandakan dosis sendiri"*), pencatat *Rescue Dose* ($\Delta S$), serta **Sinkronisasi Alarm Layar Terkunci (`.ics`)** setelah aplikasi dipasang ke layar utama HP.
- **Analitik Client-Side & 1-Page Doctor Visit Brief:** Olah tren 7/14/30 hari otomatis di perangkat menjadi 1 halaman A4 bersih (`@media print`) dan ringkasan WhatsApp / Native Share Sheet.
- **Fuzzy Fact-Checker, Dukungan Caregiver & Backup AES-GCM 256-bit:** Pencarian bahasa awam Indonesia, panduan fisik interaktif, skrining *Zarit 4-Item*, dan ekspor/impor data antar-HP keluarga terenkripsi PIN (`.teduh.enc.json`).

---

## Panduan Deploy ke Vercel (Tanpa Database Eksternal)

1. **Push proyek ini ke repositori GitHub Anda:**
   ```bash
   git init
   git add .
   git commit -m "feat: COMPASS v2.0 smartphone PWA ready for Vercel"
   git branch -M main
   git remote add origin https://github.com/USERNAME_ANDA/compass-paliatif.git
   git push -u origin main
   ```
2. **Import di Vercel:**
   - Buka [vercel.com/new](https://vercel.com/new) lalu pilih repositori `compass-paliatif`.
   - Framework Preset otomatis terdeteksi sebagai **Vite** (mengikuti `vercel.json`).
3. **Tambahkan Environment Variable di Dashboard Vercel:**
   - `GEMINI_API_KEY` = *(API Key Google AI Studio / Gemini Anda)*
   - *(Opsional)* `ALLOWED_ORIGIN` = `https://nama-domain-anda.vercel.app`
4. Klik **Deploy**. Setelah selesai, buka URL `https://...vercel.app` langsung dari **Safari di iPhone** atau **Chrome di Android**, ketuk **Pasang**, lalu aktifkan **Alarm Obat Layar Terkunci**!

---

## Pengembangan Lokal

```bash
# 1. Jalankan Backend Proxy Lokal (Port 8787)
npm run server

# 2. Jalankan Frontend PWA (Port 5173)
npm run dev

# 3. Jalankan Unit & Integration Tests + Build Produksi
npm run test
npm run build
```
