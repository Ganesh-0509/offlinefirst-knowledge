// BM25 retrieval over Lesson.sections. Pure and dependency-free; works offline and without WebGPU.

import type { Lesson } from "../types";

const STOPWORDS = new Set(
  (
    "a an and are as at be but by can do does for from has have how i if in is it its of on or so than that the " +
    "their then there these this to was we what when where which who why will with you your about into me my " +
    "tell explain please give show mean means why"
  ).split(" "),
);

/** Light suffix stemming so "derivatives" matches "derivative". */
function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  return w;
}

/** Lowercase word tokens, stopwords removed, stemmed. Keeps single digits and short math tokens. */
export function tokenize(text: string): string[] {
  const raw = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return raw.filter((w) => !STOPWORDS.has(w)).map(stem);
}

export interface ScoredSection {
  sectionId: string;
  heading: string;
  markdown: string;
  score: number;
  /** Query terms that appear in this section. */
  matched: string[];
}

interface Index {
  docs: Array<{ id: string; tf: Map<string, number>; len: number }>;
  df: Map<string, number>;
  avgLen: number;
}

const cache = new WeakMap<Lesson, Index>();

function buildIndex(lesson: Lesson): Index {
  const df = new Map<string, number>();
  const docs = lesson.sections.map((s) => {
    // Heading counts three times: a heading match is a strong topical signal.
    const tokens = [...tokenize(s.heading), ...tokenize(s.heading), ...tokenize(s.heading), ...tokenize(s.markdown)];
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return { id: s.id, tf, len: tokens.length };
  });
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length);
  return { docs, df, avgLen };
}

/** True if the term occurs anywhere in the lesson sections. */
export function lessonHasTerm(lesson: Lesson, term: string): boolean {
  let idx = cache.get(lesson);
  if (!idx) cache.set(lesson, (idx = buildIndex(lesson)));
  return idx.df.has(term);
}

export function retrieveTopSections(lesson: Lesson, query: string, topK = 3): ScoredSection[] {
  let idx = cache.get(lesson);
  if (!idx) cache.set(lesson, (idx = buildIndex(lesson)));
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || idx.docs.length === 0) return [];
  const k1 = 1.5;
  const b = 0.75;
  const n = idx.docs.length;
  const scored: ScoredSection[] = [];
  idx.docs.forEach((d, i) => {
    let score = 0;
    const matched: string[] = [];
    for (const t of terms) {
      const f = d.tf.get(t);
      if (!f) continue;
      matched.push(t);
      const df = idx.df.get(t) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      score += (idf * (f * (k1 + 1))) / (f + k1 * (1 - b + (b * d.len) / idx.avgLen));
    }
    if (score > 0) {
      const s = lesson.sections[i];
      scored.push({ sectionId: s.id, heading: s.heading, markdown: s.markdown, score, matched });
    }
  });
  return scored.sort((a, b2) => b2.score - a.score).slice(0, topK);
}
