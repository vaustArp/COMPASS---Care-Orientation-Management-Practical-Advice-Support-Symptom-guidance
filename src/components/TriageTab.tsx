import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mic,
  PhoneCall,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  DecisionTree,
  DecisionTreesPayload,
  DetectedSymptomKey,
  PatientProfile,
  StructuredTriageResponse,
  TriageSession,
  UrgencyLevel,
} from '../types/clinical';
import {
  saveTriageSessionLocalAndCloud,
  updateTriageSessionLocalAndCloud,
} from '../services/cloudSync';
import { db } from '../db/database';
import {
  evaluateInstantLocalTriage,
  getRescueCountLast24Hours,
  persistLocalTriageSession,
  requestGeminiTextTriage,
  speakTriageGuidance,
  stopSpeakingGuidance,
  submitHybridTriage,
} from '../services/triageEngine';
import { formatDateTimeID, getTimeBlock } from '../utils/dateUtils';
import { generateEntityId, sanitizePhoneForTel } from '../utils/idUtils';
import { BreathingPacer } from './BreathingPacer';
import {
  DuotoneBreathIcon,
  DuotoneCalmMindIcon,
  DuotoneFeverIcon,
  DuotoneNauseaIcon,
  DuotonePainIcon,
} from './DuotoneIcons';

interface TriageTabProps {
  profile: PatientProfile;
  recentSessions: TriageSession[];
  initialMode: 'hybrid' | 'fsm';
  initialTreeId: DetectedSymptomKey | null;
  onClearInitialTree: () => void;
}

const TREE_VISUALS: Record<
  string,
  { Icon: React.FC<{ className?: string }>; pastelBg: string }
> = {
  nyeri_mendadak: {
    Icon: DuotonePainIcon,
    pastelBg: 'bg-[#FFF1F3] border-[#FFD9DF] dark:bg-rose-950/45 dark:border-rose-800/60',
  },
  sesak_napas: {
    Icon: DuotoneBreathIcon,
    pastelBg: 'bg-[#EFF7FF] border-[#D8ECFF] dark:bg-sky-950/45 dark:border-sky-800/60',
  },
  mual_muntah: {
    Icon: DuotoneNauseaIcon,
    pastelBg: 'bg-[#FFF8EC] border-[#FDE7C0] dark:bg-amber-950/45 dark:border-amber-800/60',
  },
  delirium: {
    Icon: DuotoneCalmMindIcon,
    pastelBg: 'bg-[#F4F2FF] border-[#E3DEFF] dark:bg-violet-950/45 dark:border-violet-800/60',
  },
  demam_infeksi: {
    Icon: DuotoneFeverIcon,
    pastelBg: 'bg-[#EEFBF4] border-[#D1F4E1] dark:bg-emerald-950/45 dark:border-emerald-800/60',
  },
};

const QUICK_TEST_PROMPTS: Array<{ label: string; text: string }> = [
  {
    label: 'Contoh Red Flag (Sesak + Biru)',
    text: 'Ibu sesak napas mendadak, ujung bibir tampak agak biru dan sulit bicara kalimat panjang.',
  },
  {
    label: 'Contoh Red Flag (Demam Kemo)',
    text: 'Suhu tubuh Bapak 38,4 derajat menggigil, baru selesai kemoterapi 10 hari lalu.',
  },
  {
    label: 'Contoh Yellow (Nyeri Skala 8)',
    text: 'Nyeri pinggang skala 8 belum reda, sudah minum obat morfin sesuai jadwal.',
  },
  {
    label: 'Contoh Green (Mual Bau Masakan)',
    text: 'Pasien mual ringan setelah mencium bau gorengan tetapi masih sadar baik dan bisa minum air.',
  },
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Gagal membaca rekaman suara'));
    reader.readAsDataURL(blob);
  });
}

export const TriageTab: React.FC<TriageTabProps> = ({
  profile,
  recentSessions,
  initialMode,
  initialTreeId,
  onClearInitialTree,
}) => {
  const [subMode, setSubMode] = useState<'hybrid' | 'fsm'>(initialMode);

  // Hybrid Voice/Text state
  const [complaintText, setComplaintText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedAudioBase64, setRecordedAudioBase64] = useState<string | undefined>(undefined);
  const [recordedMimeType, setRecordedMimeType] = useState<string | undefined>(undefined);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [inputHint, setInputHint] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOptimizingAi, setIsOptimizingAi] = useState(false);
  const complaintInputRef = useRef<HTMLTextAreaElement | null>(null);
  const hybridResultRef = useRef<HTMLDivElement | null>(null);
  const dictationBaseTextRef = useRef<string>('');
  const activeTriageReqRef = useRef<number>(0);
  const [hybridResult, setHybridResult] = useState<{
    result: StructuredTriageResponse | null;
    source: TriageSession['source'];
    badgeLabel?: string;
    usedFallback: boolean;
    audioUnprocessed?: boolean;
    diagnosticHint?: string;
  } | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const hasSpeechRecognition =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  // Deterministic FSM state
  const [trees, setTrees] = useState<DecisionTree[]>([]);
  const [isLoadingTrees, setIsLoadingTrees] = useState<boolean>(true);
  const [treesLoadError, setTreesLoadError] = useState<string | null>(null);
  const [activeTree, setActiveTree] = useState<DecisionTree | null>(null);
  const [currentNodeId, setCurrentNodeId] = useState<string>('Q1_RED_FLAGS');
  const [nodeHistory, setNodeHistory] = useState<string[]>([]);
  const [checkedRedFlags, setCheckedRedFlags] = useState<string[]>([]);
  const [fsmPath, setFsmPath] = useState<string[]>([]);
  const [recordedPreScore, setRecordedPreScore] = useState<number>(8);
  const [reassessSliderScore, setReassessSliderScore] = useState<number>(5);
  const [activeFsmSessionId, setActiveFsmSessionId] = useState<string | null>(null);

  const loadDecisionTrees = async () => {
    setIsLoadingTrees(true);
    setTreesLoadError(null);
    try {
      const cached = await db.decision_trees.toArray();
      if (cached.length > 0) {
        setTrees(cached);
        setIsLoadingTrees(false);
        return;
      }
      const res = await fetch('/clinical/decision_trees.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as DecisionTreesPayload;
      if (Array.isArray(data.trees) && data.trees.length > 0) {
        setTrees(data.trees);
        await db.decision_trees.bulkPut(data.trees);
      } else {
        throw new Error('Empty trees payload');
      }
    } catch {
      setTreesLoadError(
        'Panduan 5 Gejala Offline belum tersimpan di memori perangkat. Periksa koneksi sekali untuk memuat ulang, atau hubungi 119 jika darurat.'
      );
    } finally {
      setIsLoadingTrees(false);
    }
  };

  useEffect(() => {
    void loadDecisionTrees();
  }, []);

  useEffect(() => {
    setSubMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialTreeId && trees.length > 0) {
      const match = trees.find((t) => t.tree_id === initialTreeId);
      if (match) {
        setSubMode('fsm');
        startFsmTree(match);
        onClearInitialTree();
      }
    }
  }, [initialTreeId, trees]);

  useEffect(() => {
    return () => {
      stopSpeakingGuidance();
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      speechRecRef.current?.stop();
    };
  }, []);

  const startFsmTree = (tree: DecisionTree) => {
    stopSpeakingGuidance();
    setIsSpeaking(false);
    setActiveTree(tree);
    setCurrentNodeId(tree.initial_node);
    setNodeHistory([]);
    setCheckedRedFlags([]);
    setFsmPath([`${tree.symptom_label} -> ${tree.initial_node}`]);
    setRecordedPreScore(8);
    setReassessSliderScore(5);
    setActiveFsmSessionId(null);
  };

  const handleFsmStepBack = () => {
    if (nodeHistory.length === 0) return;
    stopSpeakingGuidance();
    setIsSpeaking(false);
    const previousNodeId = nodeHistory[nodeHistory.length - 1];
    setNodeHistory((prev) => prev.slice(0, -1));
    setFsmPath((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    setCurrentNodeId(previousNodeId);
  };

  const logFsmOutcomeToDb = async (
    tree: DecisionTree,
    nodeId: string,
    urgency: UrgencyLevel,
    headline: string,
    pathList: string[],
    reassessNote?: string
  ) => {
    const now = new Date();
    if (activeFsmSessionId && reassessNote) {
      await updateTriageSessionLocalAndCloud(activeFsmSessionId, {
        urgency_result: urgency,
        headline,
        transcript_or_path: [...pathList, nodeId],
        reassess_outcome: reassessNote,
      });
      return;
    }

    const sessionId = generateEntityId('fsm');
    const session: TriageSession = {
      session_id: sessionId,
      timestamp: now.toISOString(),
      source: 'fsm_deterministic',
      tree_id: tree.tree_id,
      symptom_label: tree.symptom_label,
      urgency_result: urgency,
      headline,
      transcript_or_path: [...pathList, nodeId],
      reassess_outcome: reassessNote,
      time_block: getTimeBlock(now),
    };
    await saveTriageSessionLocalAndCloud(session);
    setActiveFsmSessionId(sessionId);
  };

  const transitionToFsmNode = async (
    tree: DecisionTree,
    targetNodeId: string,
    stepSummary: string,
    reassessNote?: string
  ) => {
    let nextId = targetNodeId;
    const nextNodeCandidate = tree.nodes[nextId];

    // Automatic IndexedDB check for rescue doses >= 3x in 24h (PRD Section 4.2 Nyeri Mendadak)
    if (
      nextNodeCandidate &&
      typeof nextNodeCandidate.auto_rescue_24h_threshold === 'number' &&
      nextNodeCandidate.auto_rescue_exceeded_target
    ) {
      const count24h = await getRescueCountLast24Hours();
      if (count24h >= nextNodeCandidate.auto_rescue_24h_threshold) {
        nextId = nextNodeCandidate.auto_rescue_exceeded_target;
        stepSummary += ` [Auto-Check: Rescue 24j = ${count24h}x >= ${nextNodeCandidate.auto_rescue_24h_threshold}]`;
      }
    }

    const updatedPath = [...fsmPath, stepSummary];
    setNodeHistory((prev) => [...prev, currentNodeId]);
    setFsmPath(updatedPath);
    setCurrentNodeId(nextId);

    const destNode = tree.nodes[nextId];
    if (destNode?.type === 'outcome' && destNode.urgency && destNode.headline) {
      await logFsmOutcomeToDb(
        tree,
        nextId,
        destNode.urgency,
        destNode.headline,
        updatedPath,
        reassessNote
      );
    }
  };

  // Voice Note Recording via MediaRecorder API (max 60s) — dedicated mic access without dual-mic contention on Android
  const handleStartRecording = async () => {
    setRecorderError(null);
    setInputHint(null);
    if (isDictating) {
      handleStopDictation();
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setRecorderError(
        'Browser ini tidak mendukung perekaman mikrofon langsung. Silakan gunakan tombol Dikte ke Teks atau ketik keluhan.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const canCheckMime =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function';
      const preferredMime =
        canCheckMime && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : canCheckMime && MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : canCheckMime && MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
              ? 'audio/ogg;codecs=opus'
              : canCheckMime && MediaRecorder.isTypeSupported('audio/mp4')
                ? 'audio/mp4'
                : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const finalMime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: finalMime });
        if (blob.size > 0 && blob.size <= 1_050_000) {
          const b64 = await blobToBase64(blob);
          setRecordedAudioBase64(b64);
          setRecordedMimeType(finalMime);
        } else if (blob.size > 1_050_000) {
          setRecorderError('Rekaman melebihi 1 MB. Gunakan rekaman singkat <= 60 detik atau teks.');
        } else {
          setRecorderError('Rekaman suara kosong. Coba tekan rekam, bicara jelas 2–5 detik, lalu hentikan.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev + 1 >= 60) {
            handleStopRecording();
            return 60;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setRecorderError(
        'Izin mikrofon belum diberikan. Anda tetap dapat mengetik keluhan pasien secara langsung.'
      );
    }
  };

  const handleStopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  // Primary Speech-to-Text voice capture (id-ID) — fast, real-time, zero audio upload latency, appends cleanly
  const handleStartDictation = () => {
    setRecorderError(null);
    setInputHint(null);
    if (isRecording) {
      handleStopRecording();
    }
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setRecorderError('Browser ini belum mendukung transkrip suara langsung. Silakan ketik keluhan di bawah.');
      return;
    }

    try {
      dictationBaseTextRef.current = complaintText.trim();
      const rec = new SpeechRecCtor() as {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      rec.lang = 'id-ID';
      rec.continuous = false;
      rec.interimResults = true;
      rec.onresult = (event) => {
        let spoken = '';
        for (let i = 0; i < event.results.length; i++) {
          spoken += event.results[i][0].transcript + ' ';
        }
        const cleanSpoken = spoken.trim();
        if (cleanSpoken) {
          const combined = [dictationBaseTextRef.current, cleanSpoken].filter(Boolean).join(' ');
          setComplaintText(combined);
        }
      };
      rec.onerror = (ev) => {
        setIsDictating(false);
        if (ev.error === 'not-allowed') {
          setRecorderError('Izin mikrofon ditolak browser. Aktifkan izin mikrofon di pengaturan browser atau ketik keluhan.');
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setRecorderError('Transkrip suara terhenti. Silakan ketuk Bicara Keluhan lagi atau ketik singkat keluhan.');
        }
      };
      rec.onend = () => {
        setIsDictating(false);
        speechRecRef.current = null;
      };
      rec.start();
      speechRecRef.current = rec;
      setIsDictating(true);
    } catch {
      setIsDictating(false);
      setRecorderError('Tidak dapat memulai mikrofon. Silakan periksa izin mikrofon atau ketik keluhan.');
    }
  };

  const handleStopDictation = () => {
    speechRecRef.current?.stop();
    speechRecRef.current = null;
    setIsDictating(false);
  };

  const scrollToResultCard = () => {
    window.setTimeout(() => {
      hybridResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleRunHybridTriage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isDictating) {
      handleStopDictation();
    }
    const cleanText = complaintText.trim();
    if (!cleanText && !recordedAudioBase64) {
      setInputHint('Ketuk tombol Bicara Keluhan, ketik singkat keluhan pasien, atau pilih contoh skenario di atas.');
      complaintInputRef.current?.focus();
      return;
    }

    const reqId = ++activeTriageReqRef.current;
    setInputHint(null);
    setIsOptimizingAi(false);
    stopSpeakingGuidance();
    setIsSpeaking(false);

    // Primary Path: Text transcript available (from live voice dictation or typing)
    if (cleanText) {
      setRecordedAudioBase64(undefined);
      setIsSubmitting(true);
      try {
        const evalLocal = await evaluateInstantLocalTriage(cleanText);
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;

        if (evalLocal.isRecognizedLocally) {
          // Stage 1 (<50ms): Display deterministic local triage IMMEDIATELY without waiting for server!
          setHybridResult({
            result: evalLocal.localResult,
            source: 'offline_local',
            badgeLabel: isOnline ? 'Triase Lokal Instan (<1 dtk)' : 'Aturan Lokal Offline (<1 dtk)',
            usedFallback: !isOnline,
          });
          setIsSubmitting(false);
          scrollToResultCard();

          // Stage 2 (Background, non-blocking): Optimize & personalize answer with Gemini AI
          if (isOnline) {
            setIsOptimizingAi(true);
            void requestGeminiTextTriage({
              text: cleanText,
              rescueCount24h: evalLocal.rescueCount24h,
              baselineLocalResult: evalLocal.localResult,
              existingSessionId: evalLocal.session?.session_id,
            })
              .then((aiOutcome) => {
                if (reqId !== activeTriageReqRef.current) return;
                if (aiOutcome) {
                  setHybridResult({
                    result: aiOutcome.result,
                    source: 'gemini_text',
                    badgeLabel: 'Diperkaya Gemini AI',
                    usedFallback: false,
                  });
                }
              })
              .finally(() => {
                if (reqId === activeTriageReqRef.current) {
                  setIsOptimizingAi(false);
                }
              });
          }
          return;
        }

        // Case B: Unrecognized complaint ('lainnya') -> Let Gemini AI execute directly first!
        if (isOnline) {
          const aiDirect = await requestGeminiTextTriage({
            text: cleanText,
            rescueCount24h: evalLocal.rescueCount24h,
            timeoutMs: 9000,
          });
          if (reqId !== activeTriageReqRef.current) return;
          if (aiDirect) {
            setHybridResult({
              result: aiDirect.result,
              source: 'gemini_text',
              badgeLabel: 'Gemini AI Berpagar Klinis',
              usedFallback: false,
            });
            scrollToResultCard();
            return;
          }
        }

        // Offline or AI unreachable on unrecognized complaint -> safe general comfort fallback
        await persistLocalTriageSession(evalLocal.localResult);
        if (reqId !== activeTriageReqRef.current) return;
        setHybridResult({
          result: evalLocal.localResult,
          source: 'offline_local',
          badgeLabel: 'Panduan Umum Lokal',
          usedFallback: true,
        });
        scrollToResultCard();
      } finally {
        if (reqId === activeTriageReqRef.current) {
          setIsSubmitting(false);
        }
      }
      return;
    }

    // Fallback Path (only for rare browsers without Web Speech API that recorded raw audio)
    setIsSubmitting(true);
    try {
      const outcome = await submitHybridTriage({
        text: '',
        audioBase64: recordedAudioBase64,
        audioMimeType: recordedMimeType,
      });
      if (reqId !== activeTriageReqRef.current) return;
      setHybridResult({
        result: outcome.result,
        source: outcome.source,
        badgeLabel:
          outcome.source === 'offline_local'
            ? 'Aturan Lokal Offline (<1 dtk)'
            : 'Gemini AI Berpagar Klinis',
        usedFallback: outcome.usedFallback,
        audioUnprocessed: outcome.audioUnprocessed,
        diagnosticHint: outcome.diagnosticHint,
      });
      scrollToResultCard();
    } finally {
      if (reqId === activeTriageReqRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const toggleVoiceReadout = (payload: StructuredTriageResponse) => {
    if (isSpeaking) {
      stopSpeakingGuidance();
      setIsSpeaking(false);
    } else {
      const ok = speakTriageGuidance(payload);
      setIsSpeaking(ok);
    }
  };

  const renderUrgencyCard = (
    data: StructuredTriageResponse,
    badgeMeta: string,
    extraControls?: React.ReactNode,
    optimizingAi?: boolean
  ) => {
    const isRed = data.urgency_level === 'RED';
    const isYellow = data.urgency_level === 'YELLOW';

    return (
      <div
        role="region"
        aria-label={`Hasil Triase ${data.urgency_level}`}
        className={`mt-4 rounded-3xl border-2 p-5 shadow-md ${
          isRed
            ? 'border-rose-500 bg-rose-50 text-slate-950'
            : isYellow
              ? 'border-amber-400 bg-amber-50 text-slate-950'
              : 'border-emerald-400 bg-emerald-50 text-slate-950'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${
                isRed
                  ? 'bg-rose-600 text-white'
                  : isYellow
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-emerald-600 text-white'
              }`}
            >
              {isRed && <AlertOctagon className="h-3.5 w-3.5" />}
              {isYellow && <AlertTriangle className="h-3.5 w-3.5" />}
              {!isRed && !isYellow && <CheckCircle2 className="h-3.5 w-3.5" />}
              {isRed
                ? 'DARURAT MEDIS (RED) — KE IGD SEGERA'
                : isYellow
                  ? 'KONSULTASI DOKTER 2–12 JAM (YELLOW)'
                  : 'PERAWATAN NYAMAN DI RUMAH (GREEN)'}
            </span>
            <span className="rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 border border-slate-200">
              {badgeMeta}
            </span>
            {optimizingAi && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                <Loader2 className="h-3 w-3 animate-spin text-sky-600" />
                Mengoptimalkan dengan Gemini AI...
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => toggleVoiceReadout(data)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 shadow-2xs hover:bg-slate-100"
          >
            {isSpeaking ? (
              <>
                <VolumeX className="h-4 w-4 text-rose-600" /> Hentikan Suara
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4 text-sky-700" /> Bacakan Panduan
              </>
            )}
          </button>
        </div>

        <h3 className="mt-3 text-lg font-extrabold leading-snug text-slate-950">
          {data.headline}
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-800">{data.calming_message}</p>

        {/* Immediate Emergency Call Buttons on RED */}
        {isRed && (
          <div className="mt-4 rounded-2xl border border-rose-300 bg-white p-3.5">
            <p className="text-xs font-extrabold text-rose-900">
              Eskalasi Darurat Langsung (Jangan Tunda):
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a
                href="tel:119"
                className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-rose-700"
              >
                <PhoneCall className="h-4 w-4" />
                Panggil Ambulans 119
              </a>
              {profile.emergency_contacts
                .filter((c) => c.phone !== '119')
                .slice(0, 2)
                .map((c) => (
                  <a
                    key={c.id}
                    href={`tel:${sanitizePhoneForTel(c.phone)}`}
                    className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-100 px-3.5 py-2.5 text-xs font-bold text-rose-950 hover:bg-rose-200"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    {c.role}
                  </a>
                ))}
            </div>
          </div>
        )}

        {data.detected_red_flags.length > 0 && (
          <div className="mt-3 rounded-2xl bg-rose-100/90 p-3 border border-rose-200">
            <p className="text-xs font-bold text-rose-950">Tanda Bahaya yang Terdeteksi:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-rose-900">
              {data.detected_red_flags.map((rf, i) => (
                <li key={i}>{rf}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
            <p className="text-xs font-extrabold text-emerald-800">
              Langkah yang Dilakukan Sekarang:
            </p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-800">
              {data.immediate_actions.map((act, idx) => (
                <li key={idx}>{act}</li>
              ))}
            </ol>
          </div>

          <div className="rounded-2xl border border-rose-200 bg-white p-3.5">
            <p className="text-xs font-extrabold text-rose-800">
              Pagar Keamanan (Dilarang Dilakukan):
            </p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-800">
              {data.avoid_actions.map((av, idx) => (
                <li key={idx}>{av}</li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-3 rounded-xl bg-white/80 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200">
          <strong>Kapan Harus Eskalasi:</strong> {data.escalate_trigger}
        </p>

        {extraControls}
      </div>
    );
  };

  const activeNode = activeTree ? activeTree.nodes[currentNodeId] : null;

  return (
    <div className="space-y-4 pb-6">
      {/* Mode Switcher */}
      <div className="compass-surface rounded-3xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-extrabold compass-ink">Tanggap Gejala Berpagar Klinis</h1>
            <p className="text-xs compass-ink-secondary">
              Tanpa diagnosis bebas · Tanpa hitung dosis · Eskalasi Red-Flag otomatis
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSubMode('hybrid')}
            className={`min-h-11 rounded-xl px-3 py-2 text-xs font-bold transition ${
              subMode === 'hybrid'
                ? 'bg-sky-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            Suara & Teks (Hybrid AI)
          </button>
          <button
            type="button"
            onClick={() => setSubMode('fsm')}
            className={`min-h-11 rounded-xl px-3 py-2 text-xs font-bold transition ${
              subMode === 'fsm'
                ? 'bg-sky-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            5 Gejala One-Tap (Offline)
          </button>
        </div>
      </div>

      {subMode === 'hybrid' ? (
        <section className="compass-surface rounded-3xl p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-600 to-cyan-500 text-white">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold compass-ink">
                Bicara atau Ketik Kondisi Pasien
              </h2>
              <p className="text-xs compass-ink-secondary">
                Suara diubah ke teks secara instan → triase lokal tampil dalam &lt; 1 detik → diperkaya otomatis oleh Gemini AI.
              </p>
            </div>
          </div>

          {/* Single Primary Voice-to-Text Control (falls back to MediaRecorder only on browsers without SpeechRecognition) */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {hasSpeechRecognition ? (
              !isDictating ? (
                <button
                  type="button"
                  onClick={handleStartDictation}
                  className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-sky-300 bg-sky-50 px-4 py-2.5 text-xs font-extrabold text-sky-900 shadow-2xs hover:bg-sky-100 active:scale-[0.98]"
                >
                  <Mic className="h-4 w-4 text-sky-700" />
                  Bicara Keluhan (Suara → Teks)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopDictation}
                  className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm active:scale-[0.98]"
                >
                  <Square className="h-4 w-4" />
                  Mendengarkan... Ketuk Bila Selesai
                </button>
              )
            ) : !isRecording ? (
              <button
                type="button"
                onClick={handleStartRecording}
                className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-sky-300 bg-sky-50 px-4 py-2.5 text-xs font-extrabold text-sky-900 hover:bg-sky-100 active:scale-[0.98]"
              >
                <Mic className="h-4 w-4 text-sky-700" />
                Rekam Suara Keluhan
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm active:scale-[0.98]"
              >
                <Square className="h-4 w-4" />
                Hentikan Rekaman ({recordSeconds}/60 dtk)
              </button>
            )}

            {recordedAudioBase64 && !isRecording && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Audio siap dikirim
                <button
                  type="button"
                  onClick={() => setRecordedAudioBase64(undefined)}
                  className="ml-1 underline"
                >
                  Hapus
                </button>
              </span>
            )}
          </div>

          {isDictating && (
            <p className="mt-2 rounded-xl border border-sky-200 bg-sky-50/90 px-3 py-2 text-xs font-medium text-sky-950">
              Silakan ucapkan kondisi pasien dengan tenang — teks akan muncul otomatis di kotak bawah.
            </p>
          )}

          {recorderError && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 border border-amber-200">
              {recorderError}
            </p>
          )}

          <form onSubmit={handleRunHybridTriage} className="mt-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="hybrid-complaint-input" className="block text-xs font-bold compass-ink">
                Deskripsi Keluhan Saat Ini
              </label>
              {complaintText.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setComplaintText('');
                    dictationBaseTextRef.current = '';
                  }}
                  className="text-[11px] font-bold text-slate-500 underline hover:text-rose-600"
                >
                  Bersihkan teks
                </button>
              )}
            </div>
            <textarea
              ref={complaintInputRef}
              id="hybrid-complaint-input"
              rows={3}
              value={complaintText}
              onChange={(e) => {
                setComplaintText(e.target.value);
                if (inputHint) setInputHint(null);
              }}
              placeholder="Contoh: Ibu tiba-tiba sesak napas, atau nyeri pinggang skala 8 belum membaik..."
              className="compass-subtle w-full rounded-2xl p-3.5 text-sm compass-ink placeholder:text-slate-400"
            />

            {inputHint && (
              <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                {inputHint}
              </p>
            )}

            {/* Quick clinical scenario buttons for 1-tap verification */}
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEST_PROMPTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setComplaintText(sample.text);
                    setInputHint(null);
                  }}
                  className="min-h-9 rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-800 hover:bg-sky-50 hover:border-sky-300"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-sky-700 px-5 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-sky-800 active:scale-[0.99] disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menganalisis Keluhan dengan Gemini AI...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Periksa Triase Gejala Sekarang
                </>
              )}
            </button>
          </form>

          <div ref={hybridResultRef} className="scroll-mt-4">
            {hybridResult?.audioUnprocessed && (
              <div
                role="alert"
                className="mt-4 rounded-3xl border-2 border-amber-400 bg-amber-50 p-5 text-slate-950 shadow-md"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                  <div>
                    <h3 className="text-base font-extrabold text-slate-950">
                      Rekaman Suara Belum Dapat Diproses (Mode Offline / AI Tidak Merespons)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-800">
                      Demi keamanan pasien, COMPASS <strong>tidak</strong> menampilkan status aman tanpa mendengar isi keluhan Anda. Silakan pilih langsung gejala di bawah untuk pemeriksaan tanda bahaya 100% offline, atau gunakan <strong>Dikte ke Teks</strong> / ketik singkat keluhan.
                    </p>
                    {hybridResult.diagnosticHint && (
                      <p className="mt-2 rounded-xl border border-amber-300/80 bg-white/80 px-2.5 py-1.5 text-[11px] font-semibold text-amber-950">
                        Info teknis: {hybridResult.diagnosticHint}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap gap-2">
                  {trees.map((tree) => (
                    <button
                      key={tree.tree_id}
                      type="button"
                      onClick={() => {
                        setSubMode('fsm');
                        startFsmTree(tree);
                      }}
                      className="min-h-11 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-extrabold text-slate-900 shadow-2xs hover:bg-amber-100"
                    >
                      {tree.symptom_label}
                    </button>
                  ))}
                  <a
                    href="tel:119"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Darurat 119
                  </a>
                </div>
              </div>
            )}

            {hybridResult?.result &&
              renderUrgencyCard(
                hybridResult.result,
                hybridResult.badgeLabel ??
                  (hybridResult.source === 'offline_local'
                    ? 'Aturan Lokal Offline (<1 dtk)'
                    : 'Gemini AI Berpagar Klinis'),
                hybridResult.result.urgency_level !== 'RED' ? (
                  <BreathingPacer
                    showBreathing={hybridResult.result.detected_symptom === 'sesak_napas'}
                    timerMinutes={hybridResult.result.reassess_minutes}
                  />
                ) : undefined,
                isOptimizingAi
              )}
          </div>
        </section>
      ) : (
        /* JALUR B: 5 POHON KEPUTUSAN DETERMINISTIK OFFLINE (FSM) */
        <section className="compass-surface rounded-3xl p-4 sm:p-5">
          {!activeTree ? (
            <div>
              <h2 className="text-base font-extrabold compass-ink">
                Pilih Gejala Pasien (Pohon Keputusan Deterministik)
              </h2>
              <p className="mt-0.5 text-xs compass-ink-secondary">
                Setiap alur wajib memeriksa Tanda Bahaya (Node Q1) terlebih dahulu sebelum protokol rumah.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-2.5">
                {isLoadingTrees ? (
                  <div className="compass-subtle flex items-center justify-center gap-2 rounded-2xl p-6 text-xs font-semibold compass-ink-secondary">
                    <Loader2 className="h-4 w-4 animate-spin text-sky-700" />
                    <span>Memuat 5 panduan gejala offline...</span>
                  </div>
                ) : treesLoadError ? (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                    <p className="font-bold">{treesLoadError}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void loadDecisionTrees()}
                        className="min-h-11 rounded-xl bg-sky-700 px-4 py-2 font-extrabold text-white"
                      >
                        Coba Muat Ulang
                      </button>
                      <a
                        href="tel:119"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 font-extrabold text-white"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Panggil 119
                      </a>
                    </div>
                  </div>
                ) : (
                  trees.map((tree) => {
                    const vis = TREE_VISUALS[tree.tree_id] ?? {
                      Icon: DuotonePainIcon,
                      pastelBg: 'bg-[#EFF7FF] border-[#D8ECFF]',
                    };
                    const Icon = vis.Icon;
                    return (
                      <button
                        key={tree.tree_id}
                        type="button"
                        onClick={() => startFsmTree(tree)}
                        className="compass-subtle flex min-h-20 items-center gap-3.5 rounded-2xl p-3.5 text-left transition active:scale-[0.99]"
                      >
                        <div
                          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${vis.pastelBg}`}
                        >
                          <Icon className="h-6 w-6" />
                        </div>
                        <div>
                          <p className="text-sm font-bold compass-ink">{tree.symptom_label}</p>
                          <p className="mt-0.5 text-xs compass-ink-secondary">{tree.short_desc}</p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      stopSpeakingGuidance();
                      setActiveTree(null);
                      setNodeHistory([]);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-sky-700 hover:underline"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Daftar Gejala
                  </button>
                  {nodeHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={handleFsmStepBack}
                      className="compass-subtle inline-flex min-h-10 items-center rounded-xl px-2.5 text-xs font-bold compass-ink"
                    >
                      Langkah Sebelumnya
                    </button>
                  )}
                </div>
                <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-extrabold text-sky-900">
                  Alur: {activeTree.symptom_label}
                </span>
              </div>

              {/* NODE Q1: RED FLAG CHECK */}
              {activeNode?.type === 'red_flag_check' && (
                <div className="mt-4">
                  <div className="flex items-center gap-2 text-rose-700">
                    <ShieldAlert className="h-5 w-5 shrink-0" />
                    <span className="text-xs font-extrabold">
                      Langkah 1 · Pemeriksaan Tanda Bahaya Darurat (Red-Flag First)
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-extrabold compass-ink">
                    {activeNode.question}
                  </h3>
                  {activeNode.helper_note && (
                    <p className="mt-1 text-xs compass-ink-secondary">{activeNode.helper_note}</p>
                  )}

                  <div className="mt-3.5 space-y-2">
                    {(activeNode.red_flag_items ?? []).map((item) => {
                      const isChecked = checkedRedFlags.includes(item);
                      return (
                        <label
                          key={item}
                          className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl border p-3.5 text-xs font-medium transition ${
                            isChecked
                              ? 'border-rose-500 bg-rose-50 text-rose-950 font-bold'
                              : 'compass-subtle compass-ink'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setCheckedRedFlags((prev) =>
                                prev.includes(item)
                                  ? prev.filter((x) => x !== item)
                                  : [...prev, item]
                              )
                            }
                            className="mt-0.5 h-5 w-5 shrink-0 accent-rose-600"
                          />
                          <span className="leading-relaxed">{item}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                    {checkedRedFlags.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          activeNode.on_any_checked &&
                          transitionToFsmNode(
                            activeTree,
                            activeNode.on_any_checked,
                            `Q1 Red Flag Terdeteksi (${checkedRedFlags.length} tanda)`
                          )
                        }
                        className="min-h-12 w-full rounded-2xl bg-rose-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-rose-700"
                      >
                        Ada Tanda Bahaya ({checkedRedFlags.length}) — Lihat Tindakan Darurat IGD
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          activeNode.on_none_checked &&
                          transitionToFsmNode(
                            activeTree,
                            activeNode.on_none_checked,
                            'Q1 Aman (0 Tanda Bahaya)'
                          )
                        }
                        className="min-h-12 w-full rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700"
                      >
                        Tidak Ada Tanda Bahaya di Atas — Lanjutkan Penilaian
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* NODE TYPE: QUESTION */}
              {activeNode?.type === 'question' && (
                <div className="mt-4">
                  <h3 className="text-base font-extrabold compass-ink">{activeNode.question}</h3>
                  <div className="mt-3.5 space-y-2.5">
                    {(activeNode.options ?? []).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          if (typeof opt.recorded_pre_score === 'number') {
                            setRecordedPreScore(opt.recorded_pre_score);
                          }
                          transitionToFsmNode(activeTree, opt.next_node, opt.label);
                        }}
                        className="compass-subtle flex min-h-14 w-full items-center justify-between rounded-2xl p-4 text-left text-xs font-bold compass-ink transition hover:border-sky-500"
                      >
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* NODE TYPE: REASSESS SCORE (Q4_REASSESS after 60m Pain Timer) */}
              {activeNode?.type === 'reassess_score' && (
                <div className="mt-4 rounded-2xl border border-sky-300 bg-sky-50 p-4 text-slate-900">
                  <h3 className="text-base font-extrabold text-slate-950">
                    {activeNode.question}
                  </h3>
                  <p className="mt-1 text-xs text-slate-700">
                    Skor awal tercatat: <strong>{recordedPreScore}/10</strong>. Geser skor nyeri pasien saat ini setelah 60 menit:
                  </p>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>0 (Tidak Nyeri)</span>
                      <span className="rounded-full bg-sky-700 px-3 py-1 text-sm text-white">
                        Skor Sekarang: {reassessSliderScore}/10
                      </span>
                      <span>10 (Sangat Berat)</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10}
                      value={reassessSliderScore}
                      onChange={(e) => setReassessSliderScore(Number(e.target.value))}
                      aria-label="Skor nyeri evaluasi ulang 60 menit"
                      className="compass-slider mt-3 w-full"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const drop = recordedPreScore - reassessSliderScore;
                      const minDrop = activeNode.min_drop_required ?? 2;
                      const maxSafe = activeNode.max_safe_post_score ?? 6;
                      const shouldEscalate = drop < minDrop || reassessSliderScore > maxSafe;
                      const nextTarget = shouldEscalate
                        ? activeNode.escalate_outcome!
                        : activeNode.resolved_outcome!;
                      transitionToFsmNode(
                        activeTree,
                        nextTarget,
                        `Evaluasi 60m: Skor ${recordedPreScore} -> ${reassessSliderScore} (ΔS=${drop})`,
                        `Skor pasca-60m: ${reassessSliderScore}/10 (ΔS=${drop})`
                      );
                    }}
                    className="mt-4 min-h-12 w-full rounded-2xl bg-sky-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-sky-800"
                  >
                    Simpan Hasil Evaluasi 60 Menit
                  </button>
                </div>
              )}

              {/* NODE TYPE: OUTCOME */}
              {activeNode?.type === 'outcome' &&
                activeNode.urgency &&
                renderUrgencyCard(
                  {
                    transcript: fsmPath.join(' | '),
                    urgency_level: activeNode.urgency,
                    detected_symptom: activeTree.tree_id,
                    calming_message: activeNode.calming_message ?? '',
                    headline: activeNode.headline ?? '',
                    detected_red_flags: checkedRedFlags,
                    immediate_actions: activeNode.immediate_actions ?? [],
                    avoid_actions: activeNode.avoid_actions ?? [],
                    escalate_trigger: activeNode.escalate_trigger ?? '',
                    reassess_minutes: activeNode.timer_minutes ?? null,
                  },
                  'Pohon Keputusan Offline (FSM)',
                  <BreathingPacer
                    showBreathing={Boolean(activeNode.enable_breathing_pacer)}
                    timerMinutes={activeNode.timer_minutes ?? null}
                    onTimerReadyToReassess={
                      activeNode.reassess_node
                        ? () =>
                            transitionToFsmNode(
                              activeTree,
                              activeNode.reassess_node!,
                              'Masuk ke Evaluasi Ulang'
                            )
                        : undefined
                    }
                  />
                )}
            </div>
          )}
        </section>
      )}

      {/* RIWAYAT SESI TRIASE LOKAL */}
      <section className="compass-surface rounded-3xl p-4 sm:p-5">
        <h2 className="text-sm font-extrabold compass-ink">
          Riwayat Sesi Triase Tersimpan di Perangkat ({recentSessions.length})
        </h2>
        {recentSessions.length === 0 ? (
          <p className="mt-2 text-xs compass-ink-muted">
            Belum ada riwayat sesi triase tercatat. Setiap pemeriksaan suara/teks maupun 5 gejala otomatis tercatat di sini untuk laporan dokter.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {recentSessions.slice(0, 5).map((s) => (
              <div
                key={s.session_id}
                className="compass-subtle flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        s.urgency_result === 'RED'
                          ? 'bg-rose-600 text-white'
                          : s.urgency_result === 'YELLOW'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {s.urgency_result}
                    </span>
                    <span className="font-bold compass-ink">{s.symptom_label}</span>
                    <span className="compass-ink-muted">· {formatDateTimeID(s.timestamp)}</span>
                  </div>
                  <p className="mt-1 truncate compass-ink-secondary">{s.headline}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
