"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, RotateCcw, Sparkles, X } from "lucide-react";
import {
  getAllBundles,
  getFlashcardProgress,
  saveBundleWithSavings,
  updateFlashcardProgress,
  type FlashcardProgressRecord,
} from "@/lib/db";
import { resolveRouteId } from "@/lib/client/route-id";
import { generateFlashcards, sortByPriority, type Flashcard } from "@/lib/flashcards";
import { getSampleBundleById } from "@/lib/sample-bundles";
import type { Bundle } from "@/lib/types";

type LoadState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "ready"; bundle: Bundle; cards: Flashcard[] };

export default function FlashcardsPage() {
  const params = useParams<{ id: string }>();
  const raw = params?.id;
  const paramId = Array.isArray(raw) ? raw[0] : raw;

  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [progress, setProgress] = useState<Map<string, FlashcardProgressRecord>>(new Map());
  const [reviewed, setReviewed] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const key = resolveRouteId("flashcards", paramId);
    if (!key) return;
    let alive = true;

    (async () => {
      let bundle: Bundle | undefined;
      try {
        bundle = (await getAllBundles()).find((b) => b.lesson.id === key || b.manifest.id === key);
      } catch {
        /* fall back to bundled samples */
      }
      if (!bundle) {
        bundle = getSampleBundleById(key);
        if (bundle) {
          await saveBundleWithSavings(bundle).catch(() => undefined);
        }
      }
      if (!alive) return;
      if (!bundle) {
        setState({ status: "missing" });
        return;
      }

      const flashcards = generateFlashcards(bundle.lesson);
      const progressRecords = await getFlashcardProgress(bundle.lesson.id).catch((): FlashcardProgressRecord[] => []);
      if (!alive) return;

      const progressMap = new Map(progressRecords.map((p) => [p.cardId, p]));
      const sorted = sortByPriority(flashcards, progressMap);

      setProgress(progressMap);
      setCurrentIndex(0);
      setFlipped(false);
      setState({ status: "ready", bundle, cards: sorted });
    })();

    return () => {
      alive = false;
    };
  }, [paramId]);

  const handleAnswer = useCallback(
    async (correct: boolean) => {
      if (state.status !== "ready" || busy) return;
      const card = state.cards[currentIndex];
      if (!card) return;
      const lessonId = state.bundle.lesson.id;

      setBusy(true);
      try {
        await updateFlashcardProgress(card.id, lessonId, correct);
        const updated = await getFlashcardProgress(lessonId);
        setProgress(new Map(updated.map((p) => [p.cardId, p])));
        setReviewed((r) => r + 1);
        setFlipped(false);
        setCurrentIndex((i) => (i < state.cards.length - 1 ? i + 1 : 0));
      } finally {
        setBusy(false);
      }
    },
    [busy, currentIndex, state],
  );

  useEffect(() => {
    if (state.status !== "ready" || state.cards.length === 0) return;

    function handleKey(e: KeyboardEvent) {
      const target = e.target;
      const onInteractive =
        target instanceof HTMLElement && Boolean(target.closest("button, a, input, textarea, select"));

      if (e.key === " ") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "Enter" && !onInteractive) {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "1" && flipped) {
        e.preventDefault();
        void handleAnswer(false);
      } else if (e.key === "2" && flipped) {
        e.preventDefault();
        void handleAnswer(true);
      }
    }

    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [flipped, handleAnswer, state]);

  function resetDeck() {
    if (state.status !== "ready") return;
    setCurrentIndex(0);
    setReviewed(0);
    setFlipped(false);
  }

  if (state.status === "loading") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8">
        <p className="text-sm text-ink-dim">Loading flashcards…</p>
      </div>
    );
  }

  if (state.status === "missing") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8">
        <h1 className="text-2xl font-bold text-amber-lab">Lesson not found on this device</h1>
        <p className="mt-2 text-sm text-ink-dim">Add this lesson from the library or share page to study its flashcards offline.</p>
        <Link href="/library" className="btn btn-ghost mt-4">
          <ArrowLeft className="size-4" aria-hidden /> Back to Library
        </Link>
      </div>
    );
  }

  const { bundle, cards } = state;
  const lessonId = bundle.lesson.id;

  if (cards.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8">
        <div className="card p-6 text-center">
          <Sparkles className="mx-auto mb-3 size-8 text-ink-dim/40" aria-hidden />
          <p className="text-lg font-semibold">No flashcards available</p>
          <p className="mt-1 text-sm text-ink-dim">
            This lesson doesn&apos;t have enough content to generate flashcards. Try a different lesson.
          </p>
          <Link href={`/lesson/${lessonId}`} className="btn btn-primary mt-4">
            Read Lesson Instead
          </Link>
        </div>
      </div>
    );
  }

  const card = cards[currentIndex];
  const cardProgress = progress.get(card.id);
  const mastered = cardProgress?.mastered ?? false;
  const masteredCount = Array.from(progress.values()).filter((p) => p.mastered).length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/lesson/${lessonId}`} className="inline-flex items-center gap-1.5 text-sm text-cyan-lab hover:underline">
            <ArrowLeft className="size-4" aria-hidden /> Back to Lesson
          </Link>
          <h1 className="mt-1 text-2xl font-bold">{bundle.manifest.title}</h1>
          <p className="eyebrow !text-lime-lab">Flashcard Study Mode</p>
        </div>
        <button type="button" onClick={resetDeck} className="btn btn-ghost">
          <RotateCcw className="size-4" aria-hidden /> Reset Deck
        </button>
      </header>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-ink-dim">
          Card {currentIndex + 1} of {cards.length}
        </span>
        <span className="font-semibold text-lime-lab">
          {masteredCount} mastered · {reviewed} reviewed today
        </span>
      </div>

      <div className="mb-6 h-2 overflow-hidden rounded-full bg-obsidian-700" role="progressbar" aria-valuenow={currentIndex + 1} aria-valuemin={1} aria-valuemax={cards.length} aria-label="Flashcard deck progress">
        <div
          className="h-full bg-gradient-to-r from-cyan-lab to-lime-lab transition-all duration-300"
          style={{ width: `${((currentIndex + 1) / cards.length) * 100}%` }}
        />
      </div>

      <div className="perspective-1000 mb-6">
        <div
          className={`preserve-3d grid min-h-[24rem] w-full transition-transform duration-500 ${
            flipped ? "rotate-y-180" : ""
          }`}
        >
          {/* Front: Question */}
          <div
            aria-hidden={flipped}
            className={`card backface-hidden col-start-1 row-start-1 flex min-h-[24rem] flex-col items-center justify-center p-6 sm:p-8 ${
              flipped ? "pointer-events-none" : ""
            }`}
          >
            {mastered && (
              <span className="mb-3 rounded-full bg-lime-lab/20 px-3 py-1 text-xs font-semibold text-lime-lab">
                ✓ Mastered
              </span>
            )}
            <p className="max-w-xl break-words text-center text-xl font-bold leading-tight sm:text-2xl">{card.question}</p>
            <button
              type="button"
              tabIndex={flipped ? -1 : undefined}
              onClick={() => setFlipped(true)}
              className="btn btn-primary mt-6"
            >
              Show Answer <span className="text-xs opacity-70">(Space)</span>
            </button>
          </div>

          {/* Back: Answer */}
          <div
            aria-hidden={!flipped}
            className={`card backface-hidden rotate-y-180 col-start-1 row-start-1 flex min-h-[24rem] flex-col items-center justify-center p-6 sm:p-8 ${
              !flipped ? "pointer-events-none" : ""
            }`}
          >
            <p className="mb-6 max-w-xl whitespace-pre-line break-words text-center text-base leading-relaxed sm:text-lg">
              {card.answer}
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                tabIndex={!flipped ? -1 : undefined}
                disabled={busy}
                onClick={() => void handleAnswer(false)}
                className="btn border-2 border-rose-lab bg-rose-lab/10 text-rose-lab hover:bg-rose-lab/20"
              >
                <X className="size-5" strokeWidth={2.5} aria-hidden /> Review Again{" "}
                <span className="text-xs opacity-70">(1)</span>
              </button>
              <button
                type="button"
                tabIndex={!flipped ? -1 : undefined}
                disabled={busy}
                onClick={() => void handleAnswer(true)}
                className="btn border-2 border-lime-lab bg-lime-lab/10 text-lime-lab hover:bg-lime-lab/20"
              >
                <Check className="size-5" strokeWidth={2.5} aria-hidden /> I Knew It{" "}
                <span className="text-xs opacity-70">(2)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card p-4">
        <p className="text-sm text-ink-dim">
          <strong className="text-ink">Keyboard shortcuts:</strong> Space = flip card · 1 = review again · 2 = I knew it
        </p>
      </div>

      {currentIndex === cards.length - 1 && (
        <div className="card mt-6 bg-gradient-to-r from-lime-lab/10 to-cyan-lab/10 p-6 text-center">
          <Sparkles className="mx-auto mb-2 size-8 text-lime-lab" aria-hidden />
          <p className="text-lg font-semibold">Last card in the deck!</p>
          <p className="mt-1 text-sm text-ink-dim">
            You&apos;ve reviewed {reviewed} cards today. {masteredCount > 0 ? `${masteredCount} are mastered. ` : ""}
            Keep practicing!
          </p>
          <button type="button" onClick={resetDeck} className="btn btn-primary mt-4">
            <RotateCcw className="size-4" aria-hidden /> Start Over
          </button>
        </div>
      )}
    </div>
  );
}
