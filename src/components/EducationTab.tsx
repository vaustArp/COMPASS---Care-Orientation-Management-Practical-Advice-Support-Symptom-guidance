import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ClipboardCopy,
  HeartHandshake,
  Loader2,
  MessageCircle,
  PhoneCall,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { FactCheckArticle, PatientProfile } from '../types/clinical';
import {
  EDUCATION_CHECKLIST_STORAGE_KEY,
  EDUCATION_ZARIT_STORAGE_KEY,
} from '../db/database';
import {
  saveConsultationNoteLocalAndCloud,
  updateProfileFieldsLocalAndCloud,
} from '../services/cloudSync';
import { searchFactChecksFuzzy } from '../services/fuzzyFactCheck';
import { requestAiFactCheck, type AiFactCheckResult } from '../services/aiFactCheck';
import {
  generateEntityId,
  sanitizePhoneForTel,
  sanitizePhoneForWhatsApp,
} from '../utils/idUtils';
import {
  CAREGIVER_MICRO_GUIDES,
  CONVERSATION_STARTERS,
  INDONESIAN_PALLIATIVE_DIRECTORY,
  interpretZaritScore,
  ZARIT_4_QUESTIONS,
  ZARIT_SCALE_OPTIONS,
} from '../data/caregiverSupportData';

export type EduSubTab = 'facts' | 'guides' | 'scripts' | 'burnout';

interface EducationTabProps {
  profile: PatientProfile;
  articles: FactCheckArticle[];
  initialSearchQuery: string;
  onClearInitialQuery: () => void;
  onShowToast: (msg: string) => void;
}

const CATEGORIES: Array<FactCheckArticle['category'] | 'SEMUA'> = [
  'SEMUA',
  'Morfin & Opioid',
  'Herbal & Alternatif',
  'Nutrisi & Pantangan',
  'Konsep Paliatif',
];

const CHECKLIST_STORAGE_KEY = EDUCATION_CHECKLIST_STORAGE_KEY;
const ZARIT_STORAGE_KEY = EDUCATION_ZARIT_STORAGE_KEY;

export const EducationTab: React.FC<EducationTabProps> = ({
  profile,
  articles,
  initialSearchQuery,
  onClearInitialQuery,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<EduSubTab>('facts');
  const [query, setQuery] = useState(initialSearchQuery);
  const [category, setCategory] = useState<FactCheckArticle['category'] | 'SEMUA'>('SEMUA');

  // Hybrid AI Fact-Checker state
  const [isCheckingAi, setIsCheckingAi] = useState(false);
  const [aiFactResult, setAiFactResult] = useState<AiFactCheckResult | null>(null);
  const [aiFromCache, setAiFromCache] = useState(false);
  const [aiFactError, setAiFactError] = useState<string | null>(null);
  const aiResultRef = useRef<HTMLDivElement | null>(null);

  // Micro-Guides persisted checklist state
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  // Zarit 4-item burnout screener persisted state
  const [zaritAnswers, setZaritAnswers] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(ZARIT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length === 4) return parsed;
      }
    } catch {
      // ignore
    }
    return [1, 1, 1, 1];
  });

  // Personal emergency contact form state
  const [contactRole, setContactRole] = useState('Perawat Homecare');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [pendingDeleteContactId, setPendingDeleteContactId] = useState<string | null>(null);

  useEffect(() => {
    if (initialSearchQuery) {
      setSubTab('facts');
      setQuery(initialSearchQuery);
      setAiFactResult(null);
      setAiFactError(null);
      onClearInitialQuery();
    }
  }, [initialSearchQuery]);

  const handleRunAiFactCheck = async (targetQuery?: string) => {
    const q = (targetQuery ?? query).trim();
    if (q.length < 3) {
      setAiFactError('Ketik minimal 3 karakter topik atau klaim yang ingin diperiksa.');
      return;
    }
    setAiFactError(null);
    setIsCheckingAi(true);
    try {
      const res = await requestAiFactCheck(q);
      if (res.ok) {
        setAiFactResult(res.data);
        setAiFromCache(res.fromCache);
        window.setTimeout(() => {
          aiResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      } else {
        setAiFactResult(null);
        setAiFactError(res.error);
      }
    } finally {
      setIsCheckingAi(false);
    }
  };

  const toggleChecklist = (itemId: string) => {
    setCheckedItems((prev) => {
      const next = { ...prev, [itemId]: !prev[itemId] };
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const updateZaritItem = (idx: number, val: number) => {
    setZaritAnswers((prev) => {
      const next = [...prev];
      next[idx] = val;
      try {
        localStorage.setItem(ZARIT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleAddAgendaFromStarter = async (questionText: string) => {
    await saveConsultationNoteLocalAndCloud({
      note_id: generateEntityId('note-cs'),
      created_at: new Date().toISOString(),
      question_text: questionText,
      is_discussed: false,
      doctor_feedback: '',
    });
    onShowToast('Pertanyaan dimasukkan ke Agenda Kontrol Dokter.');
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactPhone.trim()) return;
    const updatedContacts = [
      ...profile.emergency_contacts,
      {
        id: generateEntityId('ec'),
        role: contactRole.trim() || 'Kontak Pendamping',
        name: contactName.trim(),
        phone: contactPhone.trim(),
      },
    ];
    await updateProfileFieldsLocalAndCloud({
      emergency_contacts: updatedContacts,
    });
    setContactName('');
    setContactPhone('');
    onShowToast('Kontak pribadi berhasil disimpan & disinkronkan.');
  };

  const handleDeleteContact = async (id: string) => {
    const updatedContacts = profile.emergency_contacts.filter((c) => c.id !== id);
    await updateProfileFieldsLocalAndCloud({
      emergency_contacts: updatedContacts,
    });
    setPendingDeleteContactId(null);
    onShowToast('Kontak dihapus.');
  };

  const scoredFacts = searchFactChecksFuzzy(articles, query, category);
  const zaritTotal = zaritAnswers.reduce((a, b) => a + b, 0);
  const zaritEval = interpretZaritScore(zaritTotal);

  return (
    <div className="space-y-4 pb-6">
      <div className="compass-surface rounded-3xl p-4">
        <h1 className="text-xl font-extrabold compass-heading">Pustaka Cek Fakta & Dukungan Keluarga</h1>
        <p className="text-xs compass-ink-secondary">
          Cek kebenaran info obat, herbal, serta panduan merawat pasien di rumah
        </p>

        <div className="compass-seg-track relative mt-3 grid grid-cols-2 grid-rows-2 gap-1.5 rounded-[16px] p-1">
          <span
            aria-hidden="true"
            className="compass-seg-indicator-2x2 compass-btn-sky"
            style={{
              transform: `translate3d(${
                subTab === 'guides' || subTab === 'burnout' ? 'calc(100% + 6px)' : '0'
              }, ${
                subTab === 'scripts' || subTab === 'burnout' ? 'calc(100% + 6px)' : '0'
              }, 0)`,
            }}
          />
          {(
            [
              { id: 'facts', label: 'Cek Fakta' },
              { id: 'guides', label: 'Panduan Fisik' },
              { id: 'scripts', label: 'Skrip Bicara' },
              { id: 'burnout', label: 'Kelelahan & Kontak' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                window.scrollTo(0, 0);
              }}
              className={`relative z-10 min-h-11 rounded-[12px] px-2.5 py-2 text-xs font-bold transition-colors duration-180 ${
                subTab === tab.id
                  ? 'text-white'
                  : 'text-[#314158] dark:text-[#e2e8f0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB 1: HYBRID FUZZY + GEMINI AI FACT-CHECKER */}
      {subTab === 'facts' && (
        <section key="edu-facts" className="compass-view-enter compass-surface-mist rounded-3xl p-4 sm:p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim().length >= 3 && scoredFacts.length === 0) {
                void handleRunAiFactCheck(query);
              }
            }}
            className="compass-subtle flex items-center gap-2 rounded-2xl px-3.5 py-1.5"
          >
            <Search className="h-4 w-4 shrink-0 compass-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                if (!next.trim()) {
                  setAiFactResult(null);
                  setAiFactError(null);
                }
              }}
              placeholder="Ketik klaim/pertanyaan: morfin, daun sirsak, madu, suplemen..."
              aria-label="Pencarian cek fakta paliatif lokal dan Gemini AI"
              className="min-h-10 w-full bg-transparent text-xs compass-ink focus:outline-none"
            />
          </form>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-9 rounded-full px-3 py-1 text-xs font-bold ${
                  category === cat
                    ? 'compass-btn-sky text-white'
                    : 'compass-btn-ink bg-white text-[#485b72] dark:bg-[#1d1a2a] dark:text-[#cbd5e1]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Quick Gemini AI Fact-Check bar right below search whenever user types >= 3 chars */}
          {query.trim().length >= 3 && scoredFacts.length > 0 && (
            <div className="compass-inner-callout compass-panel-reveal mt-3 flex items-center justify-between gap-2 rounded-[16px] px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold compass-heading">
                  Tanya AI: &ldquo;{query.trim()}&rdquo;
                </p>
                <p className="text-[10.5px] compass-ink-secondary">
                  Cari penjelasan tambahan yang mudah dipahami
                </p>
              </div>
              <button
                type="button"
                disabled={isCheckingAi}
                onClick={() => void handleRunAiFactCheck(query)}
                className="compass-btn-ocean inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-[12px] px-3 py-2 text-xs font-extrabold text-white disabled:opacity-55"
              >
                {isCheckingAi ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Cek...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Tanya AI
                  </>
                )}
              </button>
            </div>
          )}

          {/* AI Fact-Check Result Card (shown above local results when requested) */}
          <div ref={aiResultRef} className="scroll-mt-4">
            {aiFactError && (
              <div
                role="alert"
                className="compass-panel-reveal mt-3.5 flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>{aiFactError}</span>
              </div>
            )}

            {aiFactResult && (
              <article
                aria-label="Hasil Cek Fakta Gemini AI"
                className="compass-card-pop mt-4 space-y-2.5 rounded-2xl border-2 border-sky-300 bg-sky-50/70 p-4 text-slate-900 dark:border-sky-700/70 dark:bg-sky-950/40 dark:text-slate-100"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${
                      aiFactResult.status_badge === 'FAKTA'
                        ? 'bg-emerald-600 text-white'
                        : aiFactResult.status_badge === 'MITOS'
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-violet-600 text-white'
                    }`}
                  >
                    {aiFactResult.status_badge}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#0b6e99] dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Ringkasan AI · Konfirmasi Dokter
                    {aiFromCache ? ' (Cepat)' : ''}
                  </span>
                </div>

                <h3 className="text-sm font-extrabold leading-snug compass-heading">
                  &ldquo;{aiFactResult.claim_text}&rdquo;
                </h3>
                <p className="text-justify text-xs leading-relaxed opacity-90">{aiFactResult.summary}</p>

                <div className="space-y-2 rounded-xl border border-sky-200/90 bg-white/90 p-3.5 text-xs leading-relaxed text-slate-900">
                  <p className="text-justify">
                    <strong>Penjelasan Singkat:</strong> {aiFactResult.clinical_reason}
                  </p>
                  <p className="text-justify text-emerald-900">
                    <strong>Langkah Aman:</strong> {aiFactResult.safe_alternative}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void handleAddAgendaFromStarter(aiFactResult.suggested_doctor_question)
                    }
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#0b6e99] px-3.5 py-2 text-xs font-extrabold text-white active:scale-[0.98]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Masukkan ke Agenda Dokter
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiFactResult(null)}
                    className="min-h-9 px-2 text-[11px] font-semibold opacity-70 underline"
                  >
                    Tutup hasil AI
                  </button>
                </div>

                <p className="text-[10.5px] leading-snug opacity-75">
                  {aiFactResult.caution_note}
                </p>
              </article>
            )}
          </div>

          <div className="mt-4 space-y-3">
            {scoredFacts.length === 0 ? (
              <div className="compass-subtle rounded-2xl p-5 text-center">
                <p className="text-sm font-bold compass-heading">
                  Topik &ldquo;{query}&rdquo; belum ada di daftar pustaka.
                </p>
                <p className="mt-1 text-xs compass-ink-secondary">
                  Coba periksa dengan AI atau simpan ke Agenda Kontrol Dokter.
                </p>
                <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:justify-center">
                  <button
                    type="button"
                    disabled={isCheckingAi || query.trim().length < 3}
                    onClick={() => void handleRunAiFactCheck(query)}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0b6e99] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-[0.98] disabled:opacity-55"
                  >
                    {isCheckingAi ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Mencari Penjelasan...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        Cek Fakta dengan AI
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleAddAgendaFromStarter(
                        `Mohon penjelasan medis Dokter mengenai keamanan/kebenaran klaim: "${query}"`
                      )
                    }
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 active:scale-[0.98]"
                  >
                    + Masukkan ke Agenda Dokter
                  </button>
                </div>
              </div>
            ) : (
              <>
                {scoredFacts.map(({ article }) => {
                  const badgeStyle =
                    article.status_badge === 'FAKTA'
                      ? 'bg-emerald-600 text-white'
                      : article.status_badge === 'MITOS'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-rose-600 text-white';

                  return (
                    <article
                      key={article.article_id}
                      className="compass-subtle rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${badgeStyle}`}
                          >
                            {article.status_badge}
                          </span>
                          <span className="compass-icon-outline inline-flex items-center gap-1 rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-bold text-[#006045] dark:bg-emerald-950/60 dark:text-emerald-200">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            Info Terverifikasi
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold compass-ink-muted">
                          {article.category}
                        </span>
                      </div>

                      <h3 className="text-sm font-extrabold compass-heading leading-snug">
                        &ldquo;{article.claim_text}&rdquo;
                      </h3>
                      <p className="text-justify text-xs leading-relaxed compass-ink-secondary">
                        {article.summary}
                      </p>

                      <div className="compass-icon-outline space-y-2 rounded-[12px] bg-[#f0f9ff]/75 p-3.5 text-xs leading-relaxed text-[#1e1b2e] dark:bg-[#052f4a]/45 dark:text-[#f1f5f9]">
                        <p className="text-justify">
                          <strong>Penjelasan Singkat:</strong> {article.clinical_reason}
                        </p>
                        <p className="text-justify text-[#004f3b] dark:text-emerald-300">
                          <strong>Langkah Aman:</strong> {article.safe_alternative}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] compass-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          Penelaah: {article.clinical_reviewer} · Berlaku s/d{' '}
                          {article.review_expiry_date}
                        </span>
                        <span>Ref: {article.references[0]}</span>
                      </div>
                    </article>
                  );
                })}
              </>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 2: PHYSICAL MICRO-GUIDES */}
      {subTab === 'guides' && (
        <div className="space-y-3.5">
          {CAREGIVER_MICRO_GUIDES.map((guide) => {
            const doneCount = guide.items.filter((i) => checkedItems[i.id]).length;
            return (
              <section key={guide.guide_id} className="compass-view-enter compass-surface rounded-3xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 text-sky-800">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-extrabold compass-heading">{guide.title}</h2>
                      <p className="text-xs compass-ink-secondary">{guide.subtitle}</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-extrabold text-emerald-900">
                    {doneCount}/{guide.items.length} Selesai
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  {guide.items.map((item) => {
                    const checked = Boolean(checkedItems[item.id]);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleChecklist(item.id)}
                        className="compass-subtle flex min-h-12 w-full cursor-pointer items-start gap-3 rounded-2xl p-3 text-left text-xs transition active:scale-[0.99]"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${
                            checked
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-400 bg-white'
                          }`}
                        >
                          {checked && <Check key="checked" className="compass-check-pop h-3.5 w-3.5" />}
                        </span>
                        <span
                          className={`leading-relaxed ${
                            checked ? 'line-through compass-ink-muted' : 'compass-ink'
                          }`}
                        >
                          {item.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* SUB-TAB 3: CONVERSATION STARTERS */}
      {subTab === 'scripts' && (
        <div className="space-y-3.5">
          {CONVERSATION_STARTERS.map((cs) => (
            <section key={cs.id} className="compass-view-enter compass-surface rounded-3xl p-4 sm:p-5">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-900">
                <MessageCircle className="h-3 w-3" />
                {cs.audience}
              </span>
              <h2 className="mt-2 text-sm font-extrabold compass-heading">{cs.title}</h2>
              <p className="compass-subtle mt-2.5 rounded-2xl p-3.5 text-justify text-xs leading-relaxed compass-ink">
                &ldquo;{cs.script_text}&rdquo;
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(cs.script_text);
                      onShowToast('Skrip komunikasi disalin.');
                    } catch {
                      onShowToast('Browser tidak mengizinkan salin otomatis. Silakan salin manual teks di atas.');
                    }
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  Salin Skrip
                </button>
                {cs.agenda_question && (
                  <button
                    type="button"
                    onClick={() => handleAddAgendaFromStarter(cs.agenda_question!)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-extrabold text-white"
                  >
                    + Masukkan ke Agenda Dokter
                  </button>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* SUB-TAB 4: ZARIT 4-ITEM BURNOUT SCREENER & EMERGENCY CONTACTS */}
      {subTab === 'burnout' && (
        <div key="edu-burnout" className="compass-view-enter space-y-4">
          <section className="compass-surface-mist rounded-3xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-800">
                <HeartHandshake className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold compass-heading">
                  Cek Kelelahan Perawat
                </h2>
                <p className="text-xs compass-ink-secondary">
                  Jawab 4 pertanyaan singkat untuk mengetahui tingkat kelelahan Anda saat ini.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {ZARIT_4_QUESTIONS.map((qText, idx) => (
                <div key={idx} className="compass-subtle rounded-2xl p-3.5">
                  <p className="text-xs font-bold compass-ink">
                    {idx + 1}. {qText}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {ZARIT_SCALE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updateZaritItem(idx, opt.value)}
                        className={`min-h-10 rounded-xl px-2.5 py-1.5 text-[11px] font-bold ${
                          zaritAnswers[idx] === opt.value
                            ? 'bg-sky-700 text-white'
                            : 'border border-slate-300 bg-white text-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div
              className={`mt-4 rounded-2xl border p-4 transition-colors duration-200 ${
                zaritEval.badgeColor === 'rose'
                  ? 'border-rose-300 bg-rose-50 text-rose-950'
                  : zaritEval.badgeColor === 'amber'
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-950'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold">
                  Skor Total: {zaritTotal}/16 · {zaritEval.level}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed">{zaritEval.recommendation}</p>
            </div>
          </section>

          {/* Personal Emergency Contacts CRUD */}
          <section className="compass-surface rounded-3xl p-4 sm:p-5">
            <h2 className="text-base font-extrabold compass-heading">
              Kontak Darurat & Tim Medis Pribadi
            </h2>
            <div className="mt-3 space-y-2">
              {profile.emergency_contacts.map((c) => {
                const cleanTel = sanitizePhoneForTel(c.phone);
                const cleanWa = sanitizePhoneForWhatsApp(c.phone);
                return (
                  <div
                    key={c.id}
                    className="compass-subtle flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3"
                  >
                    <div>
                      <p className="text-xs font-extrabold compass-ink">
                        {c.role} · {c.name}
                      </p>
                      <p className="text-xs compass-ink-secondary">{c.phone}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <a
                        href={`tel:${cleanTel}`}
                        className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Telepon
                      </a>
                      {cleanWa.length > 5 && (
                        <a
                          href={`https://wa.me/${cleanWa}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                        >
                          WA
                        </a>
                      )}
                      {c.phone !== '119' &&
                        (pendingDeleteContactId === c.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteContact(c.id)}
                              className="min-h-9 rounded-lg bg-rose-600 px-2.5 text-[11px] font-bold text-white"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteContactId(null)}
                              className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteContactId(c.id)}
                            aria-label={`Hapus kontak ${c.name}`}
                            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddContact} className="compass-subtle mt-3.5 space-y-2.5 rounded-2xl p-3.5">
              <p className="text-xs font-bold compass-ink">Tambah Kontak Baru</p>
              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  value={contactRole}
                  onChange={(e) => setContactRole(e.target.value)}
                  placeholder="Peran (mis. Dokter Onkologi)"
                  aria-label="Peran kontak"
                  className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                />
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nama dokter / RS"
                  aria-label="Nama kontak"
                  className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                />
                <input
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Nomor Telepon / WA"
                  aria-label="Nomor telepon kontak"
                  className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-sky-700 px-4 py-2 text-xs font-extrabold text-white"
              >
                <Plus className="h-4 w-4" />
                Simpan Kontak
              </button>
            </form>
          </section>

          {/* Static Indonesian Palliative Directory */}
          <section className="compass-surface-mist rounded-3xl p-4 sm:p-5">
            <h2 className="text-base font-extrabold compass-heading">
              Direktori Layanan Paliatif & Darurat Indonesia
            </h2>
            <div className="mt-3 space-y-2">
              {INDONESIAN_PALLIATIVE_DIRECTORY.map((dir) => (
                <div
                  key={dir.id}
                  className="compass-subtle flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 text-xs"
                >
                  <div>
                    <p className="font-bold compass-ink">{dir.institution}</p>
                    <p className="compass-ink-secondary">
                      {dir.city} · {dir.service}
                    </p>
                  </div>
                  <a
                    href={`tel:${sanitizePhoneForTel(dir.phone)}`}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 font-bold text-sky-900"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    {dir.phone}
                  </a>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
