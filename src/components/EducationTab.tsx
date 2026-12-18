import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  ClipboardCopy,
  HeartHandshake,
  MessageCircle,
  PhoneCall,
  Plus,
  Search,
  ShieldCheck,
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
      onClearInitialQuery();
    }
  }, [initialSearchQuery]);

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
        <h1 className="text-xl font-extrabold compass-ink">Pustaka Cek Fakta & Dukungan Keluarga</h1>
        <p className="text-xs compass-ink-secondary">
          Validasi mitos obat/herbal berbasis bukti klinis & panduan perawatan praktis di rumah
        </p>

        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'facts', label: 'Cek Fakta' },
              { id: 'guides', label: 'Panduan Fisik' },
              { id: 'scripts', label: 'Skrip Bicara' },
              { id: 'burnout', label: 'Zarit & Kontak' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                window.scrollTo(0, 0);
              }}
              className={`min-h-11 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                subTab === tab.id
                  ? 'bg-sky-700 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB 1: FUZZY FACT-CHECKER */}
      {subTab === 'facts' && (
        <section className="compass-surface rounded-3xl p-4 sm:p-5">
          <div className="compass-subtle flex items-center gap-2 rounded-2xl px-3.5 py-1.5">
            <Search className="h-4 w-4 shrink-0 compass-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik kata awam: morpin ketagihan, daun sirsak, sesek kipas, pantang gula..."
              aria-label="Pencarian fuzzy cek fakta paliatif"
              className="min-h-10 w-full bg-transparent text-xs compass-ink focus:outline-none"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-9 rounded-full px-3 py-1 text-xs font-bold ${
                  category === cat
                    ? 'bg-sky-700 text-white'
                    : 'compass-subtle compass-ink-secondary'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            {scoredFacts.length === 0 ? (
              <div className="compass-subtle rounded-2xl p-5 text-center">
                <p className="text-sm font-bold compass-ink">
                  Topik &ldquo;{query}&rdquo; belum ada di pustaka lokal.
                </p>
                <p className="mt-1 text-xs compass-ink-secondary">
                  Tambahkan klaim tersebut langsung ke Agenda Pertanyaan Dokter agar dibahas aman saat kontrol.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    handleAddAgendaFromStarter(
                      `Mohon penjelasan medis Dokter mengenai keamanan/kebenaran klaim: "${query}"`
                    )
                  }
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-extrabold text-white"
                >
                  + Masukkan ke Agenda Dokter
                </button>
              </div>
            ) : (
              scoredFacts.map(({ article }) => {
                const badgeStyle =
                  article.status_badge === 'FAKTA'
                    ? 'bg-emerald-600 text-white'
                    : article.status_badge === 'MITOS'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-rose-600 text-white';

                return (
                  <article
                    key={article.article_id}
                    className="compass-subtle rounded-2xl p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${badgeStyle}`}>
                        {article.status_badge}
                      </span>
                      <span className="text-[11px] font-semibold compass-ink-muted">
                        {article.category}
                      </span>
                    </div>

                    <h3 className="text-sm font-extrabold compass-ink leading-snug">
                      &ldquo;{article.claim_text}&rdquo;
                    </h3>
                    <p className="text-xs leading-relaxed compass-ink-secondary">
                      {article.summary}
                    </p>

                    <div className="rounded-xl border border-sky-200/80 bg-sky-50/75 p-3 text-xs text-slate-900">
                      <p>
                        <strong>Alasan Klinis:</strong> {article.clinical_reason}
                      </p>
                      <p className="mt-1.5 text-emerald-900">
                        <strong>Langkah Aman:</strong> {article.safe_alternative}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] compass-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Penelaah: {article.clinical_reviewer} · Berlaku s/d {article.review_expiry_date}
                      </span>
                      <span>Ref: {article.references[0]}</span>
                    </div>
                  </article>
                );
              })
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
              <section key={guide.guide_id} className="compass-surface rounded-3xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 text-sky-800">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-extrabold compass-ink">{guide.title}</h2>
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
                          {checked && <Check className="h-3.5 w-3.5" />}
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
            <section key={cs.id} className="compass-surface rounded-3xl p-4 sm:p-5">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-900">
                <MessageCircle className="h-3 w-3" />
                {cs.audience}
              </span>
              <h2 className="mt-2 text-sm font-extrabold compass-ink">{cs.title}</h2>
              <p className="compass-subtle mt-2.5 rounded-2xl p-3.5 text-xs leading-relaxed compass-ink">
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
        <div className="space-y-4">
          <section className="compass-surface rounded-3xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-800">
                <HeartHandshake className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold compass-ink">
                  Skrining Kelelahan Pendamping (Zarit 4-Item)
                </h2>
                <p className="text-xs compass-ink-secondary">
                  Skala 0–4 per pertanyaan (Total 0–16) · Tersimpan privat di perangkat Anda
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
              className={`mt-4 rounded-2xl border p-4 ${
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
            <h2 className="text-base font-extrabold compass-ink">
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
                Simpan Kontak Lokal
              </button>
            </form>
          </section>

          {/* Static Indonesian Palliative Directory */}
          <section className="compass-surface rounded-3xl p-4 sm:p-5">
            <h2 className="text-base font-extrabold compass-ink">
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
