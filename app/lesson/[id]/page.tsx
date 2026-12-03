"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getAllBundles, getChatHistory, recordStat, saveBundle, STAT_KEYS } from "@/lib/db";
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
            await saveBundle(bundle);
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
    return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-zinc-400">Loading lesson…</main>;
  }
  if (state.status === "missing") {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 text-zinc-100">
        <h1 className="text-2xl font-bold text-amber-300">Lesson not found on this device</h1>
        <p className="mt-2 text-sm text-zinc-400">Get it from a nearby peer, a relay code or a file.</p>
        <div className="mt-4 flex gap-2 text-sm">
          <Link href="/library" className="rounded-md border border-zinc-700 px-3 py-1.5 hover:border-cyan-400">
            Library
          </Link>
          <Link href="/share" className="rounded-md border border-zinc-700 px-3 py-1.5 hover:border-cyan-400">
            Receive
          </Link>
        </div>
      </main>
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
    <main className="mx-auto w-full max-w-3xl px-4 py-8 text-zinc-100">
      <nav className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href="/library" className="text-zinc-400 hover:text-cyan-300">
          ← Library
        </Link>
        <span className="flex-1" />
        <Link href={`/tutor/${lesson.id}`} className="rounded-md border border-zinc-700 px-3 py-1.5 hover:border-cyan-400 hover:text-cyan-300">
          Full-screen tutor
        </Link>
        <Link href={`/share?id=${manifest.id}`} className="rounded-md border border-zinc-700 px-3 py-1.5 hover:border-cyan-400 hover:text-cyan-300">
          Share
        </Link>
      </nav>

      <header className="mb-8">
        <div className="mb-2 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-lime-400/40 bg-lime-400/10 px-2 py-0.5 text-lime-300">Cached Offline</span>
          <span className="rounded-full border border-cyan-400/40 bg-cyan-400/10 px-2 py-0.5 font-mono text-cyan-300">
            {fmtBytes(size)} vs {fmtBytes(manifest.source.originalBytes)} video · {ratio.toLocaleString()}x smaller
          </span>
          {manifest.reviewStatus === "unreviewed" ? (
            <span className="rounded-full border border-amber-400/50 bg-amber-400/10 px-2 py-0.5 text-amber-300">
              AI-generated, not yet reviewed by a teacher
            </span>
          ) : (
            <span className="rounded-full border border-lime-400/40 px-2 py-0.5 text-lime-300">Reviewed</span>
          )}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-lime-300">{lesson.title}</h1>
      </header>

      {lesson.objectives.length > 0 && (
        <section className="mb-8 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4" aria-labelledby="objectives">
          <h2 id="objectives" className="mb-2 text-lg font-semibold text-cyan-300">
            Objectives
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-300">
            {lesson.objectives.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        </section>
      )}

      {lesson.sections.map((s) => (
        <section key={s.id} id={s.id} className="mb-8 scroll-mt-4">
          <h2 className="mb-3 text-xl font-semibold text-zinc-50">{s.heading}</h2>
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
          <h2 id="practice" className="mb-3 text-xl font-semibold text-amber-300">
            Practice Problems
          </h2>
          <div className="space-y-3">
            {lesson.practice.map((p, i) => (
              <details key={i} className="group rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 open:border-amber-400/50">
                <summary className="cursor-pointer list-none font-medium text-zinc-100">
                  <span className="mr-2 font-mono text-amber-300">{i + 1}.</span>
                  {p.question}
                  <span className="ml-2 text-xs text-zinc-500 group-open:hidden">(tap to reveal the steps)</span>
                </summary>
                <div className="mt-3 border-t border-zinc-800 pt-3">
                  <SafeMarkdown markdown={p.answer} />
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      {lesson.summary && (
        <section className="mb-10 rounded-xl border border-lime-400/30 bg-lime-400/5 p-4" aria-labelledby="summary">
          <h2 id="summary" className="mb-2 text-lg font-semibold text-lime-300">
            Summary
          </h2>
          <SafeMarkdown markdown={lesson.summary} />
        </section>
      )}

      <TutorDrawer lesson={lesson} initialMessages={history} />
    </main>
  );
}
