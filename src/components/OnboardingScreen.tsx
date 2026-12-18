import React, { useState } from 'react';
import { HeartHandshake, Loader2, LogOut, Phone, UserCheck } from 'lucide-react';
import type { AccountRole, EmergencyContact, PatientProfile } from '../types/clinical';
import { generateEntityId } from '../utils/idUtils';

interface OnboardingScreenProps {
  userEmail: string;
  userFullName: string;
  onComplete: (profile: PatientProfile) => Promise<void>;
  onSignOut: () => void;
}

const RELATIONSHIP_CHOICES = [
  'Anak',
  'Pasangan (Suami / Istri)',
  'Saudara / Kerabat',
  'Perawat / Pendamping',
];

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  userEmail,
  userFullName,
  onComplete,
  onSignOut,
}) => {
  const defaultDisplayName =
    userFullName.trim() || userEmail.split('@')[0] || 'Pengguna';

  const [role, setRole] = useState<AccountRole>('caregiver');
  const [selfName, setSelfName] = useState(defaultDisplayName);
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [relationship, setRelationship] = useState('Anak');
  const [doctorName, setDoctorName] = useState('');
  const [doctorPhone, setDoctorPhone] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const cleanAge = patientAge.trim().replace(/[^0-9]/g, '');
      const basePatientName =
        role === 'patient_self'
          ? selfName.trim() || defaultDisplayName
          : patientName.trim() || 'Pasien';

      const formattedNickname = cleanAge
        ? `${basePatientName} (${cleanAge} thn)`
        : basePatientName;

      const contacts: EmergencyContact[] = [
        {
          id: 'ec-igd',
          role: 'IGD 119',
          name: 'Ambulans & Gawat Darurat Nasional',
          phone: '119',
        },
      ];

      if (doctorPhone.trim()) {
        contacts.push({
          id: generateEntityId('ec-doc'),
          role: role === 'patient_self' ? 'Kontak Medis / Keluarga' : 'Dokter / Tim Paliatif',
          name: doctorName.trim() || 'Dokter / Kontak Darurat',
          phone: doctorPhone.trim(),
        });
      }

      const newProfile: PatientProfile = {
        id: 'primary',
        account_role: role,
        nickname: formattedNickname,
        patient_age: cleanAge,
        relationship: role === 'patient_self' ? 'Pasien Mandiri' : relationship,
        caregiver_name:
          role === 'patient_self'
            ? `${selfName.trim() || defaultDisplayName} (Mandiri)`
            : `${selfName.trim() || defaultDisplayName} (${relationship})`,
        notif_enabled: true,
        dark_mode_2am: false,
        top_3_symptoms: ['pain', 'sob', 'tired'],
        emergency_contacts: contacts,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      };

      await onComplete(newProfile);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="smartphone-shell pb-safe-sheet min-h-[100dvh] px-4 pt-safe-top pb-14">
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="rounded-full bg-[#EFF7FF] px-3 py-1 text-[11px] font-bold text-[#0b6e99] border border-[#D8ECFF]">
          Langkah Awal · Profil Perawatan
        </span>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold compass-ink-muted"
        >
          <LogOut className="h-3.5 w-3.5" />
          Keluar
        </button>
      </div>

      <div className="mt-3">
        <h1 className="text-xl font-extrabold compass-heading">
          Siapa yang Akan Dirawat?
        </h1>
        <p className="mt-1 text-xs leading-relaxed compass-ink-secondary">
          Pilih peran Anda agar COMPASS menyesuaikan sapaan, jurnal harian, serta identitas pada laporan kontrol dokter.
        </p>
      </div>

      {/* Role Selector Cards */}
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setRole('caregiver')}
          className={`flex flex-col items-start rounded-[20px] border p-3.5 text-left transition active:scale-[0.98] ${
            role === 'caregiver'
              ? 'border-[#0b6e99] bg-[#EFF7FF] shadow-2xs'
              : 'compass-surface'
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-[#0b6e99] border border-[#D8ECFF]">
            <HeartHandshake className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-xs font-extrabold compass-heading">
            Keluarga / Caregiver
          </p>
          <p className="mt-0.5 text-[11px] leading-snug compass-ink-secondary">
            Saya merawat anggota keluarga / pasien di rumah.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setRole('patient_self')}
          className={`flex flex-col items-start rounded-[20px] border p-3.5 text-left transition active:scale-[0.98] ${
            role === 'patient_self'
              ? 'border-[#0b6e99] bg-[#EFF7FF] shadow-2xs'
              : 'compass-surface'
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-emerald-700 border border-[#D1F4E1]">
            <UserCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-xs font-extrabold compass-heading">
            Pasien Mandiri
          </p>
          <p className="mt-0.5 text-[11px] leading-snug compass-ink-secondary">
            Data pasien disamakan dengan data akun saya.
          </p>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="compass-surface mt-4 space-y-3.5 rounded-[24px] p-4.5">
        {role === 'patient_self' ? (
          <>
            <div>
              <label htmlFor="onb-self-name" className="block text-xs font-bold compass-ink">
                Nama Panggilan Anda (Pasien)
              </label>
              <input
                id="onb-self-name"
                type="text"
                required
                value={selfName}
                onChange={(e) => setSelfName(e.target.value)}
                placeholder="Nama Anda"
                className="compass-subtle mt-1 min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
              />
              <p className="mt-1 text-[11px] compass-ink-muted">
                Otomatis diambil dari nama akun Anda (dapat disesuaikan).
              </p>
            </div>

            <div>
              <label htmlFor="onb-self-age" className="block text-xs font-bold compass-ink">
                Usia Saat Ini (Tahun)
              </label>
              <input
                id="onb-self-age"
                type="number"
                min={1}
                max={120}
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                placeholder="Contoh: 54"
                className="compass-subtle mt-1 min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
              />
            </div>
          </>
        ) : (
          <>
            <div>
              <label htmlFor="onb-cg-name" className="block text-xs font-bold compass-ink">
                Nama Anda (Pengurus / Caregiver)
              </label>
              <input
                id="onb-cg-name"
                type="text"
                required
                value={selfName}
                onChange={(e) => setSelfName(e.target.value)}
                placeholder="Nama Anda"
                className="compass-subtle mt-1 min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="onb-rel" className="block text-xs font-bold compass-ink">
                Hubungan dengan Pasien
              </label>
              <select
                id="onb-rel"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                className="compass-subtle mt-1 min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
              >
                {RELATIONSHIP_CHOICES.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label htmlFor="onb-pat-name" className="block text-xs font-bold compass-ink">
                  Nama Panggilan Pasien
                </label>
                <input
                  id="onb-pat-name"
                  type="text"
                  required
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Contoh: Bapak Hendra"
                  className="compass-subtle mt-1 min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="onb-pat-age" className="block text-xs font-bold compass-ink">
                  Usia (Thn)
                </label>
                <input
                  id="onb-pat-age"
                  type="number"
                  min={1}
                  max={120}
                  value={patientAge}
                  onChange={(e) => setPatientAge(e.target.value)}
                  placeholder="64"
                  className="compass-subtle mt-1 min-h-11 w-full rounded-2xl px-3 compass-ink focus:outline-none"
                />
              </div>
            </div>
          </>
        )}

        {/* Optional Emergency / Doctor Contact */}
        <div className="border-t border-[#E6EEF6] pt-3">
          <p className="flex items-center gap-1.5 text-xs font-bold compass-ink">
            <Phone className="h-3.5 w-3.5 text-[#0b6e99]" aria-hidden="true" />
            <span>Kontak Dokter / Tim Paliatif (Opsional)</span>
          </p>
          <p className="mt-0.5 text-[11px] compass-ink-muted">
            Nomor darurat nasional 119 otomatis aktif. Tambahkan nomor dokter/RS rujukan bila sudah ada.
          </p>
          <div className="mt-2 space-y-2">
            <input
              type="text"
              value={doctorName}
              onChange={(e) => setDoctorName(e.target.value)}
              placeholder="Nama Dokter / Poli Paliatif"
              aria-label="Nama dokter atau kontak darurat"
              className="compass-subtle min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
            />
            <input
              type="tel"
              value={doctorPhone}
              onChange={(e) => setDoctorPhone(e.target.value)}
              placeholder="Nomor Telepon / WhatsApp (mis. 0812...)"
              aria-label="Nomor telepon dokter atau kontak darurat"
              className="compass-subtle min-h-11 w-full rounded-2xl px-3.5 compass-ink focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0b6e99] px-4 py-3 text-xs font-extrabold text-white shadow-xs active:scale-[0.99] disabled:opacity-60"
        >
          {isSaving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Menyimpan Profil ke Akun...</span>
            </>
          ) : (
            'Simpan & Mulai Pendampingan'
          )}
        </button>
      </form>
    </div>
  );
};
