import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, Share2, Users } from 'lucide-react';
import { db } from '../db/database';
import type { PatientProfile } from '../types/clinical';
import { pullUserDataFromCloud, pushAllLocalDataToCloud } from '../services/cloudSync';
import { supabase } from '../services/supabaseClient';
import {
  buildHandoffEntries,
  buildHandoffSummaryText,
  formatClock,
  getDeviceGiverName,
  loadGiverMap,
  minutesSinceLastRescue,
  pruneGiverMap,
  pullMedGivers,
  pushMedGivers,
  setDeviceGiverName,
  type GiverMap,
} from '../services/handoffLog';

interface HandoffCardProps {
  profile: PatientProfile;
}

const COLLAPSED_COUNT = 3;

/**
 * Kartu "Serah-Terima Pendamping": siapa memberi obat apa dan kapan (24 jam terakhir).
 * Berdiri sendiri: membaca database lokal yang sudah ada dan tidak mengubahnya.
 */
export const HandoffCard: React.FC<HandoffCardProps> = ({ profile }) => {
  // undefined = belum selesai dimuat (jangan dianggap kosong)
  const events = useLiveQuery(() => db.med_events.toArray(), []);
  const latestEsas = useLiveQuery(() => db.esas_logs.orderBy('timestamp').last(), []);

  const [giverMap, setGiverMap] = useState<GiverMap>(() => loadGiverMap());
  const [giverName, setGiverName] = useState<string>(() =>
    getDeviceGiverName(profile.caregiver_name)
  );
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  // Selaraskan otomatis jika pengurus aktif diubah lewat tab Perawat
  useEffect(() => {
    setGiverName(getDeviceGiverName(profile.caregiver_name));
  }, [profile.caregiver_name]);

  // Bersihkan entri nama untuk kejadian yang sudah tidak ada, hanya saat data sudah terisi
  useEffect(() => {
    if (!events || events.length === 0) return;
    pruneGiverMap(new Set(events.map((e) => e.med_event_id)));
    setGiverMap(loadGiverMap());
  }, [events]);

  // Sekali saat dibuka: ambil nama pemberi dari HP pendamping lain (bila cloud tersedia)
  useEffect(() => {
    let cancelled = false;
    void pullMedGivers().then((n) => {
      if (!cancelled && n > 0) setGiverMap(loadGiverMap());
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const now = new Date();
  const entries = buildHandoffEntries(events ?? [], giverMap, now);
  const visibleEntries = expanded ? entries : entries.slice(0, COLLAPSED_COUNT);
  const lastRescue = minutesSinceLastRescue(entries, now);

  const handleSaveName = () => {
    setDeviceGiverName(giverName);
    setGiverName(getDeviceGiverName(profile.caregiver_name));
    setStatus('Nama tersimpan. Pemberian obat berikutnya dicatat atas nama ini.');
  };

  const handleRefresh = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const userId = supabase
        ? ((await supabase.auth.getSession()).data.session?.user?.id ?? null)
        : null;
      if (!supabase || !userId) {
        setStatus('Mode lokal: catatan hanya ada di HP ini.');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('Sedang offline. Coba lagi saat tersambung internet.');
        return;
      }
      // Urutan sama seperti saat login: kirim catatan lokal dulu, baru tarik dari cloud
      await pushAllLocalDataToCloud(userId);
      await pushMedGivers();
      await pullUserDataFromCloud(userId);
      const merged = await pullMedGivers();
      setGiverMap(loadGiverMap());
      setStatus(
        merged < 0
          ? `Disegarkan pukul ${formatClock(new Date().toISOString())}. Nama pemberi dari HP lain belum tersedia.`
          : `Disegarkan pukul ${formatClock(new Date().toISOString())}.`
      );
    } catch {
      setStatus('Gagal menyegarkan. Catatan di HP ini tetap aman.');
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    const text = buildHandoffSummaryText({
      patientNickname: profile.nickname,
      entries,
      latestEsas: latestEsas ?? null,
      nowDate: new Date(),
    });
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Serah-Terima COMPASS', text });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // gagal selain dibatalkan: lanjut ke salin
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Ringkasan serah-terima disalin. Tempel di WhatsApp.');
    } catch {
      setStatus('Tidak bisa menyalin otomatis di perangkat ini.');
    }
  };

  return (
    <section aria-label="Serah-terima pendamping" className="compass-surface compass-tint-mint rounded-[22px] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#D8ECFF] bg-[#EFF7FF] dark:border-sky-800/60 dark:bg-sky-950/50">
            <Users className="h-5 w-5 text-[#0b6e99] dark:text-sky-300" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-[13.5px] font-extrabold compass-heading">Serah-Terima Pendamping</h2>
            <p className="text-[11px] compass-ink-secondary">
              {entries.length} obat diberikan dalam 24 jam terakhir
            </p>
          </div>
        </div>
      </div>

      {lastRescue && (
        <div className="mt-3 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-100">
          <p className="text-xs font-bold">
            Obat ekstra terakhir: {lastRescue.entry.medName} pukul{' '}
            {formatClock(lastRescue.entry.timestamp)}
          </p>
          <p className="mt-0.5 text-[11px] opacity-90">
            {lastRescue.minutesAgo} menit lalu
            {lastRescue.entry.giver ? ` · oleh ${lastRescue.entry.giver}` : ''}. Sesuaikan jeda
            dengan aturan dokter.
          </p>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {entries.length === 0 ? (
          <div className="compass-subtle rounded-2xl p-4 text-center">
            <p className="text-xs font-extrabold compass-heading">Belum Ada Pemberian Obat</p>
            <p className="mt-0.5 text-[11px] compass-ink-secondary">
              Setiap obat yang ditandai &quot;Sudah Diminum&quot; akan muncul di sini beserta nama
              pemberinya.
            </p>
          </div>
        ) : (
          visibleEntries.map((entry) => (
            <div key={entry.id} className="compass-subtle rounded-2xl p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-sm font-extrabold compass-ink">
                    {formatClock(entry.timestamp)}
                  </span>
                  <span className="max-w-[170px] truncate text-xs font-bold compass-ink">
                    {entry.medName}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    entry.kind === 'Ekstra'
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200'
                  }`}
                >
                  {entry.kind}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] compass-ink-secondary">
                {entry.giver ? `Diberikan oleh ${entry.giver}` : 'Pemberi belum tercatat'}
              </p>
            </div>
          ))
        )}

        {entries.length > COLLAPSED_COUNT && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-10 w-full items-center justify-center rounded-xl text-xs font-bold text-[#0b6e99] dark:text-sky-300"
          >
            {expanded ? 'Tampilkan lebih sedikit' : `Lihat semua (${entries.length})`}
          </button>
        )}
      </div>

      <div className="mt-3 rounded-2xl border border-[#D8ECFF] bg-[#F4F9FF] p-3 dark:border-sky-800/60 dark:bg-sky-950/40">
        <label htmlFor="handoff-giver-name" className="text-xs font-extrabold compass-heading">
          Nama saya di HP ini
        </label>
        <p className="mt-0.5 text-[11px] leading-snug compass-ink-secondary">
          Dipakai untuk mencatat siapa yang memberi obat.
        </p>
        <div className="mt-2 flex gap-2">
          <input
            id="handoff-giver-name"
            type="text"
            value={giverName}
            maxLength={30}
            onChange={(e) => setGiverName(e.target.value)}
            onBlur={handleSaveName}
            placeholder={profile.caregiver_name || 'Nama pendamping'}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900"
          />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={busy}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 active:scale-[0.98] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
          Segarkan
        </button>
        <button
          type="button"
          onClick={handleShare}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#0b6e99] px-3 py-1.5 text-xs font-bold text-white active:scale-[0.98]"
        >
          <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
          Bagikan Ringkasan
        </button>
      </div>

      {status && (
        <p role="status" aria-live="polite" className="mt-2 text-[11px] leading-snug compass-ink-secondary">
          {status}
        </p>
      )}
    </section>
  );
};
