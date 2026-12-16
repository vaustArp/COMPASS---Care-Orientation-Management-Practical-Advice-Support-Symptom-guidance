import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Timer, Wind } from 'lucide-react';

interface BreathingPacerProps {
  showBreathing?: boolean;
  timerMinutes?: number | null;
  onTimerReadyToReassess?: () => void;
}

/**
 * Interactive Pursed-Lip Breathing Guide (2s Inhale through nose, 4s Exhale through pursed lips)
 * + Clinical Reassessment Countdown Timer (e.g., 20 min for SOB, 60 min for Pain).
 */
export const BreathingPacer: React.FC<BreathingPacerProps> = ({
  showBreathing = false,
  timerMinutes = null,
  onTimerReadyToReassess,
}) => {
  // Breathing cycle: 0..1 = Tarik Napas (2s), 2..5 = Embuskan Perlahan (4s)
  const [breathActive, setBreathActive] = useState<boolean>(showBreathing);
  const [cycleSec, setCycleSec] = useState<number>(0);

  // Countdown timer in seconds (wall-clock anchored so tab throttling never causes drift)
  const [remainingSec, setRemainingSec] = useState<number>(
    timerMinutes ? timerMinutes * 60 : 0
  );
  const [timerRunning, setTimerRunning] = useState<boolean>(Boolean(timerMinutes));
  const [timerCompleted, setTimerCompleted] = useState<boolean>(false);

  const onReadyRef = useRef(onTimerReadyToReassess);
  const deadlineMsRef = useRef<number | null>(
    timerMinutes ? Date.now() + timerMinutes * 60 * 1000 : null
  );
  const hasFiredCompletionRef = useRef<boolean>(false);

  useEffect(() => {
    onReadyRef.current = onTimerReadyToReassess;
  }, [onTimerReadyToReassess]);

  useEffect(() => {
    setBreathActive(showBreathing);
    setCycleSec(0);
  }, [showBreathing]);

  useEffect(() => {
    const initialSec = timerMinutes ? timerMinutes * 60 : 0;
    setRemainingSec(initialSec);
    setTimerRunning(Boolean(timerMinutes));
    setTimerCompleted(false);
    hasFiredCompletionRef.current = false;
    deadlineMsRef.current = initialSec > 0 ? Date.now() + initialSec * 1000 : null;
  }, [timerMinutes]);

  useEffect(() => {
    if (!showBreathing || !breathActive) return;
    const id = window.setInterval(() => {
      setCycleSec((prev) => (prev + 1) % 6);
    }, 1000);
    return () => window.clearInterval(id);
  }, [showBreathing, breathActive]);

  useEffect(() => {
    if (!timerRunning) {
      deadlineMsRef.current = null;
      return;
    }

    if (deadlineMsRef.current === null) {
      deadlineMsRef.current = Date.now() + remainingSec * 1000;
    }

    const id = window.setInterval(() => {
      if (deadlineMsRef.current === null) return;
      const nextRemaining = Math.max(0, Math.ceil((deadlineMsRef.current - Date.now()) / 1000));
      setRemainingSec(nextRemaining);
      if (nextRemaining <= 0) {
        setTimerRunning(false);
        setTimerCompleted(true);
      }
    }, 500);

    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (timerCompleted && !hasFiredCompletionRef.current) {
      hasFiredCompletionRef.current = true;
      onReadyRef.current?.();
    }
  }, [timerCompleted]);

  const isInhale = cycleSec < 2;
  const phaseCountdown = isInhale ? 2 - cycleSec : 6 - cycleSec;

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formattedTimer = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div className="mt-4 space-y-3">
      {showBreathing && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/90 p-4 text-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wind className="h-5 w-5 text-sky-700" aria-hidden="true" />
              <h4 className="text-sm font-bold text-sky-950">
                Panduan Napas Pursed-Lip (2 Detik Tarik · 4 Detik Embus)
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setBreathActive((v) => !v)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 shadow-xs border border-sky-200"
            >
              {breathActive ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> Jeda
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" /> Mulai
                </>
              )}
            </button>
          </div>

          <div className="mt-4 flex flex-col items-center justify-center py-2">
            <div
              className={`flex h-28 w-28 flex-col items-center justify-center rounded-full border-4 transition-transform duration-1000 ${
                breathActive
                  ? isInhale
                    ? 'scale-110 border-sky-500 bg-sky-600 text-white shadow-lg'
                    : 'scale-90 border-teal-500 bg-teal-600 text-white shadow-md'
                  : 'scale-100 border-slate-300 bg-white text-slate-700'
              }`}
            >
              <span className="text-xs font-semibold opacity-95">
                {breathActive ? (isInhale ? 'Tarik Hidung' : 'Embus Bibir') : 'Siap'}
              </span>
              <span className="text-2xl font-extrabold">
                {breathActive ? `${phaseCountdown} dtk` : '2–4'}
              </span>
            </div>
            <p className="mt-3 text-center text-xs text-sky-900 max-w-sm">
              {isInhale
                ? 'Tarik napas tenang lewat hidung selama 2 detik dengan bahu tetap rileks.'
                : 'Embuskan lembut lewat bibir mencucu (seperti meniup lilin pelan) selama 4 detik.'}
            </p>
          </div>
        </div>
      )}

      {timerMinutes !== null && timerMinutes > 0 && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/90 p-4 text-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">
                <Timer className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-teal-900">
                  Pengatur Waktu Evaluasi Ulang ({timerMinutes} Menit)
                </p>
                <p className="text-xl font-extrabold text-teal-950">{formattedTimer}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-semibold text-teal-900"
              >
                {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {timerRunning ? 'Jeda' : 'Lanjut'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const fullSec = timerMinutes * 60;
                  setRemainingSec(fullSec);
                  setTimerCompleted(false);
                  hasFiredCompletionRef.current = false;
                  deadlineMsRef.current = Date.now() + fullSec * 1000;
                  setTimerRunning(true);
                }}
                aria-label="Ulangi pengatur waktu"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-semibold text-teal-900"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
              {onTimerReadyToReassess && (
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    onTimerReadyToReassess();
                  }}
                  className="inline-flex min-h-11 items-center rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Evaluasi Sekarang
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
