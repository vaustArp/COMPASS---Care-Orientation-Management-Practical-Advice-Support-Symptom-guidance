import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';

interface AuthScreenProps {
  onAuthenticated?: () => void;
  onOpenEmergencyOffline?: () => void;
}

function translateAuthError(msg: string): string {
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi belum sesuai. Periksa kembali atau daftar akun baru.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email belum diverifikasi. Silakan buka kotak masuk email Anda dan klik tautan verifikasi.';
  }
  if (lower.includes('user already registered')) {
    return 'Email ini sudah terdaftar. Silakan pindah ke tab Masuk.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.';
  }
  return msg;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  onOpenEmergencyOffline,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!supabase) {
      setErrorMsg('Konfigurasi VITE_SUPABASE_URL belum ditemukan di environment.');
      return;
    }

    setIsLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          setErrorMsg(translateAuthError(error.message));
          return;
        }
        onAuthenticated?.();
      } else {
        if (!fullName.trim()) {
          setErrorMsg('Mohon isi nama lengkap Anda terlebih dahulu.');
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
            },
          },
        });

        if (error) {
          setErrorMsg(translateAuthError(error.message));
          return;
        }

        if (data.session) {
          onAuthenticated?.();
        } else {
          const baseMsg =
            'Akun berhasil didaftarkan! Silakan cek kotak masuk email Anda untuk konfirmasi lalu Masuk.';
          setInfoMsg(
            import.meta.env.DEV
              ? `${baseMsg} (Mode Dev: nonaktifkan "Confirm email" di Supabase Auth Providers jika ingin login instan).`
              : baseMsg
          );
          setMode('login');
        }
      }
    } catch {
      setErrorMsg('Tidak dapat terhubung ke layanan autentikasi. Periksa koneksi internet Anda.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="smartphone-shell pb-safe-sheet flex min-h-[100dvh] flex-col justify-between pb-10">
      <div>
        {/* Scenic Morning Header */}
        <div className="pt-safe-top relative overflow-hidden rounded-b-[28px] px-5 pb-12">
          <img
            src="/assets/compass-hero.jpg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[72%_48%] saturate-[0.76] brightness-[1.06] contrast-[0.94]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(251, 246, 238, 0.55) 0%, #fbf6ee 100%)',
            }}
          />

          <div className="compass-btn-ink relative z-10 mt-2 inline-flex items-center gap-2 rounded-full bg-white/94 py-1 pl-1.5 pr-3.5 text-xs font-bold text-[#0b6e99]">
            <img
              src="/assets/compass-logo-icon.png"
              alt="Logo COMPASS"
              className="h-7 w-7 rounded-full"
            />
            <span className="font-brand compass-brand-title text-sm font-black">COMPASS</span>
          </div>

          <div className="relative z-10 mt-4">
            <h1 className="text-[22px] font-extrabold tracking-tight compass-heading">
              Selamat Datang
            </h1>
            <p className="font-subtitle mt-1 max-w-[280px] text-xs font-medium leading-relaxed text-[#004e74]">
              Masuk atau daftar akun agar seluruh catatan gejala, jadwal obat, dan laporan dokter tersimpan aman di akun Anda.
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <div className="-mt-6 px-4 relative z-20">
          <div className="compass-surface rounded-[24px] p-5">
            {/* Mode Switcher */}
            <div className="compass-seg-track relative grid grid-cols-2 gap-1 rounded-[16px] p-1">
              <span
                aria-hidden="true"
                className="compass-seg-indicator compass-btn-teal-grad"
                style={{
                  transform:
                    mode === 'login'
                      ? 'translateX(0)'
                      : 'translateX(calc(100% + 4px))',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
                className={`relative z-10 min-h-10 rounded-[12px] text-xs font-bold transition-colors duration-180 ${
                  mode === 'login'
                    ? 'text-white'
                    : 'text-[#314158]'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`relative z-10 min-h-10 rounded-[12px] text-xs font-bold transition-colors duration-180 ${
                  mode === 'register'
                    ? 'text-white'
                    : 'text-[#314158]'
                }`}
              >
                Daftar Akun Baru
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-3.5 flex items-start gap-2 rounded-2xl border border-[#FECDD3] bg-[#FFF5F6] p-3 text-xs font-medium text-rose-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="mt-3.5 flex items-start gap-2 rounded-2xl border border-[#D1F4E1] bg-[#EEFBF4] p-3 text-xs font-medium text-emerald-950"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              {mode === 'register' && (
                <div className="compass-panel-reveal">
                  <label htmlFor="auth-fullname" className="block text-xs font-bold compass-ink">
                    Nama Lengkap Anda
                  </label>
                  <div className="compass-subtle mt-1 flex items-center gap-2.5 rounded-2xl px-3.5">
                    <User className="h-4 w-4 shrink-0 compass-ink-muted" aria-hidden="true" />
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Contoh: Nadia Putri"
                      className="min-h-11 w-full bg-transparent compass-ink placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-bold compass-ink">
                  Alamat Email
                </label>
                <div className="compass-subtle mt-1 flex items-center gap-2.5 rounded-2xl px-3.5">
                  <Mail className="h-4 w-4 shrink-0 compass-ink-muted" aria-hidden="true" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="min-h-11 w-full bg-transparent compass-ink placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-bold compass-ink">
                  Kata Sandi
                </label>
                <div className="compass-subtle mt-1 flex items-center gap-2.5 rounded-2xl px-3.5">
                  <Lock className="h-4 w-4 shrink-0 compass-ink-muted" aria-hidden="true" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="min-h-11 w-full bg-transparent compass-ink placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="compass-btn-ocean mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[16px] px-4 py-3 text-xs font-extrabold text-white disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Memproses...</span>
                  </>
                ) : mode === 'login' ? (
                  'Masuk & Pulihkan Data Perawatan'
                ) : (
                  'Buat Akun & Lanjut Isi Data Pasien'
                )}
              </button>
            </form>
          </div>
        </div>
      </div>

      <div className="mt-5 space-y-2.5 px-5">
        {onOpenEmergencyOffline && (
          <div className="rounded-2xl border border-[#FECDD3] bg-[#FFF5F6] p-3.5 text-xs text-rose-950">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-extrabold">Kondisi Mendesak atau Tanpa Internet?</p>
                <p className="mt-0.5 text-[11px] leading-snug text-rose-900/90">
                  Anda tetap bisa memeriksa tanda bahaya 5 gejala utama secara offline tanpa perlu masuk akun.
                </p>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenEmergencyOffline}
                className="min-h-10 rounded-xl bg-white px-3 py-2 text-[11px] font-extrabold text-rose-800 border border-rose-200 active:scale-[0.98]"
              >
                Cek Keluhan Cepat
              </button>
              <a
                href="tel:119"
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-[11px] font-extrabold text-white active:scale-[0.98]"
              >
                <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                Panggil 119
              </a>
            </div>
          </div>
        )}

        <div className="flex items-start gap-2.5 rounded-2xl border border-[#D8ECFF] bg-[#EFF7FF] p-3.5 text-[11px] leading-relaxed text-slate-700">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0b6e99]" aria-hidden="true" />
          <span>
            <strong>Data Aman & Terisolasi:</strong> Jika data browser terhapus atau Anda berganti HP, cukup masuk kembali dengan akun ini untuk memulihkan seluruh riwayat perawatan.
          </span>
        </div>
      </div>
    </div>
  );
};
