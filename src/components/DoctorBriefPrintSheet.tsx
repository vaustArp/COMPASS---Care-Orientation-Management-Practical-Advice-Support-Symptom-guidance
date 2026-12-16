import React from 'react';
import type {
  ConsultationNote,
  PatientProfile,
} from '../types/clinical';
import type {
  DimensionAnalytics,
  FullClinicalAnalytics,
} from '../services/analyticsEngine';
import { formatDateShortID, formatDateTimeID } from '../utils/dateUtils';

interface DoctorBriefPrintSheetProps {
  profile: PatientProfile;
  analytics: FullClinicalAnalytics;
  undiscussedNotes: ConsultationNote[];
}

export const EsasTrendSvgChart: React.FC<{
  seriesList: DimensionAnalytics[];
}> = ({ seriesList }) => {
  const width = 560;
  const height = 180;
  const padLeft = 34;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 30;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const daysCount = seriesList[0]?.dailySeries.length ?? 0;
  const hasAnyPoint = seriesList.some((dim) =>
    dim.dailySeries.some((pt) => pt.peak !== null)
  );

  if (daysCount === 0 || !hasAnyPoint) {
    return (
      <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs text-slate-600">
        Belum ada titik skor ESAS-R pada rentang hari ini untuk digambarkan pada grafik tren.
      </div>
    );
  }

  const getX = (idx: number) =>
    daysCount <= 1 ? padLeft + innerW / 2 : padLeft + (idx / (daysCount - 1)) * innerW;
  const getY = (score: number) => padTop + innerH - (Math.max(0, Math.min(10, score)) / 10) * innerH;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full min-w-[290px]"
        role="img"
        aria-label="Grafik tren puncak harian 3 gejala dominan ESAS-R"
      >
        {/* Horizontal grid lines 0, 5, 7, 10 */}
        {[0, 3, 5, 7, 10].map((val) => {
          const y = getY(val);
          return (
            <g key={val}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={val === 7 ? '#fca5a5' : '#e2e8f0'}
                strokeDasharray={val === 7 ? '4 3' : undefined}
                strokeWidth={1}
              />
              <text
                x={padLeft - 7}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* Date labels along X axis */}
        {seriesList[0].dailySeries.map((pt, idx) => {
          const step = daysCount > 14 ? 4 : daysCount > 7 ? 2 : 1;
          if (idx % step !== 0 && idx !== daysCount - 1) return null;
          return (
            <text
              key={pt.dateKey}
              x={getX(idx)}
              y={height - 8}
              textAnchor="middle"
              fontSize="9.5"
              fill="#64748b"
            >
              {formatDateShortID(pt.dateKey)}
            </text>
          );
        })}

        {/* Symptom polylines */}
        {seriesList.map((dim) => {
          const validCoords = dim.dailySeries
            .map((pt, idx) => (pt.peak !== null ? { x: getX(idx), y: getY(pt.peak), val: pt.peak } : null))
            .filter((item): item is { x: number; y: number; val: number } => item !== null);

          if (validCoords.length === 0) return null;
          const pointsAttr = validCoords.map((c) => `${c.x},${c.y}`).join(' ');

          return (
            <g key={dim.key}>
              {validCoords.length > 1 && (
                <polyline
                  fill="none"
                  stroke={dim.color}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={pointsAttr}
                />
              )}
              {validCoords.map((c, i) => (
                <circle
                  key={`${dim.key}-${i}`}
                  cx={c.x}
                  cy={c.y}
                  r={3.5}
                  fill={dim.color}
                  stroke="#ffffff"
                  strokeWidth={1.2}
                />
              ))}
            </g>
          );
        })}
      </svg>

      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-700">
        {seriesList.map((dim) => (
          <span key={dim.key} className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: dim.color }}
            />
            {dim.shortLabel} (Puncak: {dim.windowPeak ?? '-'} · Rata: {dim.windowAvg ?? '-'})
          </span>
        ))}
        <span className="text-[11px] text-rose-700">--- Garis merah putus: ambang berat (7/10)</span>
      </div>
    </div>
  );
};

/**
 * 1-Page Printable Doctor Visit Brief (Blocks A, B, C, D per PRD Section 6.5).
 */
export const DoctorBriefPrintSheet: React.FC<DoctorBriefPrintSheetProps> = ({
  profile,
  analytics,
  undiscussedNotes,
}) => {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xs print:rounded-none print:border-0 print:p-0 print:shadow-none">
      {/* BLOK A: Identitas Pasien, Rentang Tanggal, Kepatuhan Obat, Priority Flags */}
      <div className="border-b-2 border-slate-800 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-sky-800">
              COMPASS · RINGKASAN KUNJUNGAN KONTROL DOKTER (1-PAGE BRIEF)
            </p>
            <h2 className="text-lg font-extrabold text-slate-950">
              Pasien: {profile.nickname}
            </h2>
            <p className="text-xs text-slate-600">
              Pendamping: {profile.caregiver_name} · Periode Analitik: {analytics.startDateKey} s/d{' '}
              {analytics.endDateKey} ({analytics.rangeDays} Hari)
            </p>
          </div>
          <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-right">
            <p className="text-[11px] font-semibold text-slate-600">
              Kepatuhan Obat ({analytics.rangeDays} Hari / Hari Ini)
            </p>
            <p className="text-base font-extrabold text-slate-900">
              {analytics.adherence.activeSchedulesCount > 0 ? (
                <>
                  {analytics.adherence.adherenceWindowPercent !== null
                    ? `${analytics.adherence.adherenceWindowPercent}%`
                    : '-'}{' '}
                  <span className="text-xs font-bold text-slate-600">
                    (Hari ini: {analytics.adherence.adherenceTodayPercent}% ·{' '}
                    {analytics.adherence.doneTodayCount}/{analytics.adherence.activeSchedulesCount})
                  </span>
                </>
              ) : (
                'Belum ada jadwal'
              )}
            </p>
            <p className="text-[11px] text-slate-600">
              Jadwal Terlewat Hari Ini (&gt;30 mnt): {analytics.adherence.overdueTodayCount}
            </p>
          </div>
        </div>

        {analytics.priorityFlags.length > 0 ? (
          <div className="mt-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2">
            <p className="text-xs font-bold text-rose-900">
              Penanda Prioritas Klinis (Priority Flags):
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-rose-950">
              {analytics.priorityFlags.map((flag, i) => (
                <li key={i}>{flag}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
            Status Pemantauan: Tidak ada penanda perburukan akut atau lonjakan rescue dose ≥ 3x/24 jam.
          </div>
        )}
      </div>

      {/* BLOK B: Grafik SVG 3 Gejala Dominan + Tabel 9 Dimensi ESAS-R + Pola Waktu */}
      <div className="mt-3 grid grid-cols-1 gap-3 print:grid-cols-12">
        <div className="print:col-span-7">
          <h3 className="text-xs font-bold text-slate-800">
            Blok B1 · Tren Puncak Harian 3 Gejala Dominan (Skala 0–10)
          </h3>
          <div className="mt-1.5 rounded-xl border border-slate-200 p-2.5">
            <EsasTrendSvgChart seriesList={analytics.top3Dimensions} />
          </div>

          <div className="mt-2.5 rounded-xl border border-slate-200 p-2.5">
            <p className="text-xs font-bold text-slate-800">
              Distribusi Pola Waktu Gejala Berat (≥5) & Triase
            </p>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-center">
              {analytics.temporalDistribution.map((tb) => (
                <div
                  key={tb.block}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5"
                >
                  <p className="text-[11px] font-semibold text-slate-600">{tb.block}</p>
                  <p className="text-sm font-extrabold text-slate-900">{tb.percentage}%</p>
                  <p className="text-[10px] text-slate-500">{tb.count}x</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="print:col-span-5">
          <h3 className="text-xs font-bold text-slate-800">
            Blok B2 · Ringkasan 9 Dimensi ESAS-R ({analytics.rangeDays} Hari)
          </h3>
          <div className="mt-1.5 overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-2.5 py-1.5 font-semibold">Dimensi Gejala</th>
                  <th className="px-2 py-1.5 text-center font-semibold">Rata</th>
                  <th className="px-2 py-1.5 text-center font-semibold">Puncak</th>
                  <th className="px-2 py-1.5 text-center font-semibold">Tren</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {analytics.dimensions.map((d) => (
                  <tr key={d.key} className={d.deteriorationFlag ? 'bg-amber-50/70' : ''}>
                    <td className="px-2.5 py-1 font-medium text-slate-800">{d.shortLabel}</td>
                    <td className="px-2 py-1 text-center">{d.windowAvg ?? '-'}</td>
                    <td className="px-2 py-1 text-center font-bold">{d.windowPeak ?? '-'}</td>
                    <td className="px-2 py-1 text-center">
                      {d.deteriorationFlag ? (
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                          Naik
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500">Stabil</span>
                      )}
                    </td>
                  </tr>
                ))}
                {analytics.otherSymptom && (
                  <tr>
                    <td className="px-2.5 py-1 font-medium text-slate-800">
                      {analytics.otherSymptom.label}
                    </td>
                    <td className="px-2 py-1 text-center">{analytics.otherSymptom.windowAvg}</td>
                    <td className="px-2 py-1 text-center font-bold">
                      {analytics.otherSymptom.windowPeak}
                    </td>
                    <td className="px-2 py-1 text-center">
                      <span className="text-[10px] text-slate-500">Tambahan</span>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* BLOK C & BLOK D */}
      <div className="mt-3 grid grid-cols-1 gap-3 print:grid-cols-12">
        <div className="rounded-xl border border-slate-200 p-3 print:col-span-6">
          <h3 className="text-xs font-bold text-slate-800">
            Blok C · Efektivitas Obat Ekstra (Rescue Dose) & Log Triase
          </h3>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
              <p className="text-[10px] text-slate-600">Rescue 24 Jam</p>
              <p className="text-base font-extrabold text-slate-900">
                {analytics.rescue.countLast24h}x
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
              <p className="text-[10px] text-slate-600">Total {analytics.rangeDays} Hr</p>
              <p className="text-base font-extrabold text-slate-900">
                {analytics.rescue.totalInWindow}x
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
              <p className="text-[10px] text-slate-600">Rata-rata ΔS (60m)</p>
              <p className="text-base font-extrabold text-slate-900">
                {analytics.rescue.avgDeltaS !== null ? `${analytics.rescue.avgDeltaS}` : '-'}
              </p>
            </div>
          </div>
          {analytics.rescue.lowResponseFlag && (
            <p className="mt-1.5 text-xs font-semibold text-amber-800">
              Catatan: Rata-rata penurunan skor ΔS &lt; 2.0 poin (Respons Rendah / Perlu Evaluasi).
            </p>
          )}

          <div className="mt-2.5">
            <p className="text-[11px] font-semibold text-slate-700">
              Sesi Triase YELLOW / RED ({analytics.urgentTriageSessions.length} kejadian):
            </p>
            {analytics.urgentTriageSessions.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">
                Tidak ada sesi triase berstatus YELLOW atau RED pada periode ini.
              </p>
            ) : (
              <ul className="mt-1 space-y-1 text-xs text-slate-800">
                {analytics.urgentTriageSessions.slice(0, 3).map((trg) => (
                  <li key={trg.session_id} className="flex items-start gap-1.5">
                    <span
                      className={`mt-0.5 inline-block shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        trg.urgency_result === 'RED'
                          ? 'bg-rose-100 text-rose-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {trg.urgency_result}
                    </span>
                    <span>
                      <strong>{trg.symptom_label}</strong> ({formatDateTimeID(trg.timestamp)}):{' '}
                      {trg.headline}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 p-3 print:col-span-6">
          <h3 className="text-xs font-bold text-slate-800">
            Blok D · Agenda Pertanyaan Keluarga untuk Dokter ({undiscussedNotes.length})
          </h3>
          {undiscussedNotes.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              Semua pertanyaan pada agenda telah didiskusikan.
            </p>
          ) : (
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-slate-800">
              {undiscussedNotes.slice(0, 6).map((note) => (
                <li key={note.note_id} className="leading-snug">
                  {note.question_text}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <p className="mt-3 border-t border-slate-200 pt-2 text-[10px] text-slate-500">
        Laporan ini diolah 100% lokal di perangkat keluarga menggunakan COMPASS v2.0. Aplikasi tidak
        menegakkan diagnosis medis dan tidak menghitung perubahan dosis obat.
      </p>
    </div>
  );
};
