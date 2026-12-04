// Generate flashcards from lesson content for active recall study mode

import type { Lesson } from "./types";

export interface Flashcard {
  id: string;
  question: string;
  answer: string;
  sectionId: string;
  lessonId: string;
}

export interface FlashcardProgress {
  cardId: string;
  lessonId: string;
  lastReviewed: number; // epoch ms
  timesCorrect: number;
  timesWrong: number;
  mastered: boolean;
}

/** Strip markdown formatting and raw HTML tags while preserving math expressions and parentheses. */
export function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/\[([^\]\n]+)\]\([^)\n]+\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(?<![A-Za-z0-9_])__([^_\n]+)__(?![A-Za-z0-9_])/g, "$1")
    .replace(/(^|[^\w*])\*([^*\s][^*\n]*?[^\s*])\*(?=[^\w*]|$)/g, "$1$2")
    .replace(/(^|[^\w*])\*([^*\s])\*(?=[^\w*]|$)/g, "$1$2")
    .replace(/(?<![A-Za-z0-9_])_([^_\n]+)_(?![A-Za-z0-9_])/g, "$1")
    .replace(/~~([^~\n]+)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\*\*/g, "")
    .trim();
}

function extractProseSentences(markdown: string, maxSentences: number): string {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, "");
  const proseLines = withoutCode
    .split(/\r?\n/)
    .filter((line) => !/^(?: {4}|\t)/.test(line) && !/^\s*\|.*\|\s*$/.test(line) && !/^\s*\|?\s*:?-{3,}:?/.test(line))
    .join("\n");

  const plainText = stripMarkdownFormatting(proseLines).replace(/\s+/g, " ").trim();
  if (!plainText) return "";

  const sentences = plainText.match(/(?:[^.!?]|\.(?=\d))+[.!?]+(?=\s|$)/g) ?? [plainText];
  return sentences.slice(0, maxSentences).map((s) => s.trim()).join(" ").trim();
}

/**
 * Generate flashcards from a lesson's sections, practice problems, and objectives.
 */
export function generateFlashcards(lesson: Lesson): Flashcard[] {
  const cards: Flashcard[] = [];

  // From sections: heading → first 2-3 prose sentences
  for (const section of lesson.sections) {
    const question = stripMarkdownFormatting(section.heading);
    if (question.length < 10) continue;

    const answer = extractProseSentences(section.markdown, 3);
    if (answer.length < 20) continue;

    cards.push({
      id: `${lesson.id}-section-${section.id}`,
      question,
      answer,
      sectionId: section.id,
      lessonId: lesson.id,
    });
  }

  // From practice problems: question → answer
  for (let i = 0; i < lesson.practice.length; i++) {
    const p = lesson.practice[i];
    const question = stripMarkdownFormatting(p.question);
    const answer = stripMarkdownFormatting(p.answer);
    if (!question || !answer) continue;
    cards.push({
      id: `${lesson.id}-practice-${i}`,
      question,
      answer,
      sectionId: "",
      lessonId: lesson.id,
    });
  }

  // From objectives: objective → relevant section summary
  for (let i = 0; i < lesson.objectives.length; i++) {
    const obj = stripMarkdownFormatting(lesson.objectives[i]);
    if (!obj) continue;
    const keywords = obj.toLowerCase().split(/\s+/).filter((w) => w.length > 4);
    const relevantSection = lesson.sections.find((s) => {
      const text = `${s.heading} ${s.markdown}`.toLowerCase();
      return keywords.some((k) => text.includes(k));
    });

    if (relevantSection) {
      const answer = extractProseSentences(relevantSection.markdown, 2);
      if (answer.length >= 20) {
        cards.push({
          id: `${lesson.id}-objective-${i}`,
          question: obj,
          answer,
          sectionId: relevantSection.id,
          lessonId: lesson.id,
        });
      }
    }
  }

  return cards;
}

/**
 * Sort flashcards by spaced repetition priority.
 * Logic: unreviewed first, then older / wrong-heavy cards, then mastered cards last.
 */
export function sortByPriority(cards: Flashcard[], progress: Map<string, FlashcardProgress>): Flashcard[] {
  const now = Date.now();
  return cards.slice().sort((a, b) => {
    const pa = progress.get(a.id);
    const pb = progress.get(b.id);

    // Mastered cards go last
    if (pa?.mastered && !pb?.mastered) return 1;
    if (!pa?.mastered && pb?.mastered) return -1;

    // Never reviewed go first
    if (!pa && pb) return -1;
    if (pa && !pb) return 1;
    if (!pa && !pb) return 0;

    // Both reviewed: prioritize by last review time (older first) and wrong ratio
    const ageA = now - (pa!.lastReviewed || 0);
    const ageB = now - (pb!.lastReviewed || 0);

    const ratioA = pa!.timesWrong / Math.max(1, pa!.timesCorrect + pa!.timesWrong);
    const ratioB = pb!.timesWrong / Math.max(1, pb!.timesCorrect + pb!.timesWrong);

    const scoreA = ageA * 0.7 + ratioA * 10000000 * 0.3;
    const scoreB = ageB * 0.7 + ratioB * 10000000 * 0.3;

    return scoreB - scoreA;
  });
}

/**
 * Check if a card is mastered (3+ consecutive correct reviews).
 */
export function isMastered(progress: FlashcardProgress): boolean {
  return progress.mastered || progress.timesCorrect >= 3;
}
