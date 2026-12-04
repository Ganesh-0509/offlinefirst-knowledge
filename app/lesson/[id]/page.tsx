"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getAllBundles, getChatHistory, recordStat, saveBundleWithSavings, STAT_KEYS, updateBundleReviewStatus } from "@/lib/db";
import { getSampleBundleById } from "@/lib/sample-bundles";
import { resolveRouteId } from "@/lib/client/route-id";
import { SafeMarkdown } from "@/app/components/SafeMarkdown";
import { SvgDiagramCard } from "@/app/components/SvgDiagramCard";
import { TutorDrawer } from "@/app/components/TutorDrawer";
import type { Bundle, ChatMessage } from "@/lib/types";

function fmtBytes(n: number): string {
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

type State =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "ready"; bundle: Bundle; history: ChatMessage[] };

export default function LessonPage() {
  const params = useParams<{ id: string }>();
  const raw = params?.id;
  const paramId = Array.isArray(raw) ? raw[0] : raw;
  const [state, setState] = useState<State>({ status: "loading" });
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  async function toggleReview(bundle: Bundle, history: ChatMessage[]) {
    if (reviewBusy) return;
    setReviewBusy(true);
    setReviewError(null);
    try {
      const next = await updateBundleReviewStatus(bundle.manifest.id, bundle.manifest.reviewStatus === "reviewed" ? "unreviewed" : "reviewed");
      if (next) setState({ status: "ready", bundle: next, history });
      else setReviewError("Could not find this lesson on the device.");
    } catch {
      setReviewError("Could not save the review status.");
    } finally {
      setReviewBusy(false);
    }
  }

  useEffect(() => {
    const key = resolveRouteId("lesson", paramId);
    if (!key) return;
    let alive = true;
    (async () => {
      let bundle: Bundle | undefined;
      try {
        bundle = (await getAllBundles()).find((b) => b.lesson.id === key || b.manifest.id === key);
      } catch {
        /* fall through to bundled samples */
      }
      if (!bundle) {
        bundle = getSampleBundleById(key);
        if (bundle) {
          // Opening a lesson stores it locally (R4.1).
          try {
            await saveBundleWithSavings(bundle);
          } catch {
            /* reading still works without storage */
          }
        }
      }
      if (!alive) return;
      if (!bundle) {
        setState({ status: "missing" });
        return;
      }
      let history: ChatMessage[] = [];
      try {
        history = await getChatHistory(bundle.lesson.id);
      } catch {
        /* start with an empty chat */
      }
      if (!alive) return;
      setState({ status: "ready", bundle, history });
      void recordStat(STAT_KEYS.lessonsOpened, 1).catch(() => undefined);
    })();
    return () => {
      alive = false;
    };
  }, [paramId]);

  if (state.status === "loading") {
    return <div className="mx-auto max-w-3xl px-4 py-10 text-sm text-ink-dim">Loading lesson…</div>;
  }
  if (state.status === "missing") {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-bold text-amber-lab">Lesson not found on this device</h1>
        <p className="mt-2 text-sm text-ink-dim">Get it from a nearby peer, a relay code or a file.</p>
        <div className="mt-4 flex gap-2 text-sm">
          <Link href="/library" className="btn btn-ghost !min-h-9 !px-3 !py-1.5">
            Library
          </Link>
          <Link href="/share" className="btn btn-ghost !min-h-9 !px-3 !py-1.5">
            Receive
          </Link>
        </div>
      </div>
    );
  }

  const { bundle, history } = state;
  const { lesson, manifest, diagrams } = bundle;
  const size = manifest.gzipBytes > 0 ? manifest.gzipBytes : manifest.totalBytes;
  const ratio = size > 0 ? Math.round(manifest.source.originalBytes / size) : 0;
  const diagramById = new Map(diagrams.map((d) => [d.id, d]));
  const used = new Set(lesson.sections.flatMap((s) => s.diagramIds));
  const extra = diagrams.filter((d) => !used.has(d.id));

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <nav className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href="/library" className="text-ink-dim hover:text-cyan-lab">
          ← Library
        </Link>
        <span className="flex-1" />
        <Link href={`/flashcards/${lesson.id}`} className="btn btn-primary !min-h-9 !px-3 !py-1.5">
          📚 Study Flashcards
        </Link>
        <Link href={`/tutor/${lesson.id}`} className="btn btn-ghost !min-h-9 !px-3 !py-1.5">
          Full-screen tutor
        </Link>
        <Link href={`/share?id=${manifest.id}`} className="btn btn-ghost !min-h-9 !px-3 !py-1.5">
          Share
        </Link>
      </nav>

      <header className="mb-8">
        <div className="mb-2 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-lime-lab/40 bg-lime-lab/10 px-2 py-0.5 text-lime-lab">Cached Offline</span>
          <span className="rounded-full border border-cyan-lab/40 bg-cyan-lab/10 px-2 py-0.5 font-mono text-cyan-lab">
            {fmtBytes(size)} vs {fmtBytes(manifest.source.originalBytes)} video · {ratio.toLocaleString()}x smaller
          </span>
          {manifest.reviewStatus === "unreviewed" ? (
            <span className="rounded-full border border-amber-lab/50 bg-amber-lab/10 px-2 py-0.5 text-amber-lab">
              AI-generated, not yet reviewed by a teacher
            </span>
          ) : (
            <span className="rounded-full border border-lime-lab/40 px-2 py-0.5 text-lime-lab">Reviewed</span>
          )}
          <span
            className="rounded-full border border-obsidian-600 bg-obsidian-800 px-2 py-0.5 font-mono text-ink-dim"
            title="Three eras stitched together"
          >
            <span className="text-amber-lab">1950s Text+SVG</span> · <span className="text-cyan-lab">1999 SHA-256 Chunks</span> ·{" "}
            <span className="text-lime-lab">2026 Local AI</span>
          </span>
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-lime-lab">{lesson.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={`btn !min-h-9 !px-3 !py-1.5 ${manifest.reviewStatus === "reviewed" ? "btn-ghost !border-lime-lab !text-lime-lab" : "btn-primary"}`}
            aria-pressed={manifest.reviewStatus === "reviewed"}
            disabled={reviewBusy}
            onClick={() => void toggleReview(bundle, history)}
          >
            {manifest.reviewStatus === "reviewed" ? "Reviewed" : "Mark as reviewed"}
          </button>
          <span className="text-xs text-ink-dim">Educator control. Stored on this device only.</span>
          {reviewError && (
            <span role="alert" className="text-xs text-rose-lab">
              {reviewError}
            </span>
          )}
        </div>
      </header>

      {lesson.objectives.length > 0 && (
        <section className="mb-8 card p-4" aria-labelledby="objectives">
          <h2 id="objectives" className="mb-2 text-lg font-semibold text-cyan-lab">
            Objectives
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {lesson.objectives.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        </section>
      )}

      {lesson.sections.map((s) => (
        <section key={s.id} id={s.id} className="mb-8 scroll-mt-4">
          <h2 className="mb-3 text-xl font-semibold">{s.heading}</h2>
          <SafeMarkdown markdown={s.markdown} />
          {s.diagramIds.map((did) => {
            const d = diagramById.get(did);
            return d ? (
              <div key={did} className="mt-4">
                <SvgDiagramCard diagram={d} />
              </div>
            ) : null;
          })}
        </section>
      ))}

      {extra.length > 0 && (
        <section className="mb-8 space-y-4" aria-label="More diagrams">
          {extra.map((d) => (
            <SvgDiagramCard key={d.id} diagram={d} />
          ))}
        </section>
      )}

      {lesson.practice.length > 0 && (
        <section className="mb-8" aria-labelledby="practice">
          <h2 id="practice" className="mb-3 text-xl font-semibold text-amber-lab">
            Practice Problems
          </h2>
          <div className="space-y-3">
            {lesson.practice.map((p, i) => (
              <details key={i} className="group card p-4 open:border-amber-lab/50">
                <summary className="cursor-pointer list-none font-medium">
                  <span className="mr-2 font-mono text-amber-lab">{i + 1}.</span>
                  {p.question}
                  <span className="ml-2 text-xs text-ink-dim group-open:hidden">(tap to reveal the steps)</span>
                </summary>
                <div className="mt-3 border-t border-obsidian-600 pt-3">
                  <SafeMarkdown markdown={p.answer} />
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      {lesson.summary && (
        <section className="mb-10 rounded-xl border border-lime-lab/30 bg-lime-lab/5 p-4" aria-labelledby="summary">
          <h2 id="summary" className="mb-2 text-lg font-semibold text-lime-lab">
            Summary
          </h2>
          <SafeMarkdown markdown={lesson.summary} />
        </section>
      )}

      <TutorDrawer lesson={lesson} initialMessages={history} />
    </div>
  );
}
