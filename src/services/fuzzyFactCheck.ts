import type { FactCheckArticle } from '../types/clinical';

const COLLOQUIAL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bmorpin\b/g, 'morfin'],
  [/\bsesek\b/g, 'sesak'],
  [/\bngilu\b/g, 'nyeri'],
  [/\bpegel\b/g, 'nyeri'],
  [/\bketagihan\b/g, 'kecanduan'],
  [/\bnyandu\b/g, 'kecanduan'],
  [/\bcandu\b/g, 'kecanduan'],
  [/\bkemo\b/g, 'kemoterapi'],
  [/\bsusah bab\b/g, 'konstipasi'],
  [/\bsembelit\b/g, 'konstipasi'],
  [/\bnyerah\b/g, 'menyerah'],
  [/\bsirsak\b/g, 'daun sirsak'],
];

/**
 * Indonesian colloquial & typo text normalizer per PRD Section 7.1:
 * Lowercase, strip non-alphanumeric chars, and map colloquial clinical terms.
 */
export function normalizeID(rawText: string): string {
  let text = rawText.toLowerCase();
  for (const [pattern, replacement] of COLLOQUIAL_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  text = text.replace(/[^a-z0-9\s]/g, ' ');
  for (const [pattern, replacement] of COLLOQUIAL_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim();
}

export interface ScoredFactCheck {
  article: FactCheckArticle;
  score: number;
}

/**
 * Weighted Fuzzy Fact-Checker per PRD Section 7.2:
 * - Match in claim_text or synonyms[] -> +0.7 per token
 * - Match in summary, clinical_reason, or safe_alternative -> +0.3 per token
 * Filters score > 0 and sorts descending by score.
 */
export function searchFactChecksFuzzy(
  articles: FactCheckArticle[],
  rawQuery: string,
  categoryFilter: FactCheckArticle['category'] | 'SEMUA' = 'SEMUA'
): ScoredFactCheck[] {
  const pool =
    categoryFilter === 'SEMUA'
      ? articles
      : articles.filter((a) => a.category === categoryFilter);

  const normalizedQuery = normalizeID(rawQuery);
  if (!normalizedQuery) {
    return pool.map((article) => ({ article, score: 1 }));
  }

  const tokens = normalizedQuery.split(' ').filter((t) => t.length > 0);
  if (tokens.length === 0) {
    return pool.map((article) => ({ article, score: 1 }));
  }

  const scored: ScoredFactCheck[] = [];

  for (const article of pool) {
    const primaryHaystack = normalizeID(
      `${article.claim_text} ${article.synonyms.join(' ')}`
    );
    const secondaryHaystack = normalizeID(
      `${article.summary} ${article.clinical_reason} ${article.safe_alternative}`
    );

    let score = 0;
    for (const token of tokens) {
      if (primaryHaystack.includes(token)) {
        score += 0.7;
      }
      if (secondaryHaystack.includes(token)) {
        score += 0.3;
      }
    }

    if (score > 0) {
      scored.push({
        article,
        score: Number(score.toFixed(2)),
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}
