"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getAllBundles, getChatHistory, saveBundle } from "@/lib/db";
import { getSampleBundleById } from "@/lib/sample-bundles";
import { resolveRouteId } from "@/lib/client/route-id";
import { TutorDrawer } from "@/app/components/TutorDrawer";
import type { Bundle, ChatMessage } from "@/lib/types";

type State =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "ready"; bundle: Bundle; history: ChatMessage[] };

export default function TutorPage() {
  const params = useParams<{ id: string }>();
  const raw = params?.id;
  const paramId = Array.isArray(raw) ? raw[0] : raw;
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const key = resolveRouteId("tutor", paramId);
    if (!key) return;
    let alive = true;
    (async () => {
      let bundle: Bundle | undefined;
      try {
        bundle = (await getAllBundles()).find((b) => b.lesson.id === key || b.manifest.id === key);
      } catch {
        /* fall back to samples */
      }
      if (!bundle) {
        bundle = getSampleBundleById(key);
        if (bundle) await saveBundle(bundle).catch(() => undefined);
      }
      if (!alive) return;
      if (!bundle) {
        setState({ status: "missing" });
        return;
      }
      const history = await getChatHistory(bundle.lesson.id).catch((): ChatMessage[] => []);
      if (alive) setState({ status: "ready", bundle, history });
    })();
    return () => {
      alive = false;
    };
  }, [paramId]);

  if (state.status === "loading") {
    return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-zinc-400">Loading tutor…</main>;
  }
  if (state.status === "missing") {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 text-zinc-100">
        <h1 className="text-2xl font-bold text-amber-300">Lesson not found on this device</h1>
        <p className="mt-2 text-sm text-zinc-400">The tutor answers from a lesson stored locally. Add it from the library or the share page.</p>
        <Link href="/library" className="mt-4 inline-block rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:border-cyan-400">
          Library
        </Link>
      </main>
    );
  }

  const { lesson } = state.bundle;
  return (
    <main className="mx-auto grid min-h-[calc(100vh-4rem)] w-full max-w-6xl gap-6 px-4 py-6 text-zinc-100 lg:grid-cols-[18rem_1fr]">
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Link href={`/lesson/${lesson.id}`} className="text-sm text-zinc-400 hover:text-cyan-300">
          ← Back to lesson
        </Link>
        <h1 className="text-xl font-bold text-lime-300">{lesson.title}</h1>
        <p className="rounded-md border border-cyan-400/30 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-200">
          Questions and chat history stay on this device. Answers come from this lesson only.
        </p>
        {lesson.objectives.length > 0 && (
          <section>
            <h2 className="mb-1 text-sm font-semibold text-cyan-300">Objectives</h2>
            <ul className="list-disc space-y-1 pl-5 text-xs text-zinc-300">
              {lesson.objectives.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h2 className="mb-1 text-sm font-semibold text-amber-300">Sections</h2>
          <ol className="space-y-1 text-xs">
            {lesson.sections.map((s) => (
              <li key={s.id}>
                <Link href={`/lesson/${lesson.id}#${s.id}`} className="text-zinc-300 hover:text-lime-300">
                  {s.heading}
                </Link>
              </li>
            ))}
          </ol>
        </section>
      </aside>
      <section aria-label="Tutor chat" className="min-w-0">
        <TutorDrawer lesson={lesson} initialMessages={state.history} />
      </section>
    </main>
  );
}
