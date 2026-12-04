"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { saveBundleWithSavings } from "@/lib/db";
import type { Bundle, CompressionReport } from "@/lib/types";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { SvgDiagramCard } from "../components/SvgDiagramCard";
import { useOnline } from "../components/Navbar";
import { CompressionVisualizer } from "../components/CompressionVisualizer";

type Tab = "youtube" | "wikipedia" | "topic" | "paste";

interface GenerateOk {
  ok: true;
  bundle: Bundle;
  report: CompressionReport;
  mode: string;
  source: string;
  overBudget: boolean;
  retriedForBudget: boolean;
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "youtube", label: "YouTube URL" },
  { id: "wikipedia", label: "Wikipedia" },
  { id: "topic", label: "Topic" },
  { id: "paste", label: "Paste transcript" },
];

const fmtKB = (n: number): string => `${(n / 1024).toFixed(1)} KB`;
const fmtBytes = (n: number): string => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : fmtKB(n));
const usd = (n: number): string => `$${n < 0.01 ? n.toFixed(5) : n.toFixed(2)}`;

export default function CreatePage() {
  const online = useOnline();
  const [tab, setTab] = useState<Tab>("topic");
  const [url, setUrl] = useState("");
  const [wikiTitle, setWikiTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GenerateOk | null>(null);
  const [saved, setSaved] = useState<"yes" | "no" | null>(null);

  const canSubmit = tab === "youtube" ? url.trim() !== "" : tab === "wikipedia" ? wikiTitle.trim() !== "" : tab === "topic" ? topic.trim() !== "" : rawText.trim().length > 20;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setSaved(null);
    const wiki = wikiTitle.trim();
    const body =
      tab === "youtube"
        ? { url: url.trim(), topic: topic.trim() || undefined }
        : tab === "wikipedia"
          ? /^https?:\/\//i.test(wiki)
            ? { url: wiki }
            : { wikipediaTitle: wiki, topic: wiki }
          : tab === "topic"
            ? { topic: topic.trim() }
            : { rawText, topic: topic.trim() || undefined };
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as GenerateOk | { ok: false; error: { message: string } };
      if (!json.ok) {
        setError(json.error.message);
      } else {
        setResult(json);
        try {
          await saveBundleWithSavings(json.bundle);
          setSaved("yes");
        } catch {
          setSaved("no");
        }
      }
    } catch {
      setError("Could not reach the server. Creating lessons needs a connection; your saved lessons still work offline.");
    } finally {
      setBusy(false);
    }
  }

  const bundle = result?.bundle;
  const report = result?.report;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="eyebrow">Create</p>
        <h1 className="text-3xl font-bold">Turn a source into a 50 KB lesson</h1>
        {!online && <p className="rounded border border-amber-lab/40 p-3 text-sm text-amber-lab">You are offline. Lesson creation needs the network. Open your library instead.</p>}
      </header>

      <form onSubmit={submit} className="card space-y-4 p-5">
        <div role="tablist" aria-label="Source type" className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`btn !min-h-9 ${tab === t.id ? "btn-primary" : "btn-ghost"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "youtube" && (
          <label className="block text-sm">
            YouTube URL
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="mt-1 w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2"
            />
          </label>
        )}
        {tab === "wikipedia" && (
          <label className="block text-sm">
            Wikipedia article title
            <input
              type="text"
              value={wikiTitle}
              onChange={(e) => setWikiTitle(e.target.value)}
              maxLength={200}
              placeholder="e.g. Photosynthesis"
              className="mt-1 w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2"
            />
          </label>
        )}
        {(tab === "youtube" || tab === "topic") && (
          <label className="block text-sm">
            {tab === "youtube" ? "Topic (used if captions are unavailable)" : "Topic"}
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              maxLength={200}
              placeholder="e.g. Photosynthesis"
              className="mt-1 w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2"
            />
          </label>
        )}
        {tab === "paste" && (
          <label className="block text-sm">
            Transcript or article text
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={8}
              maxLength={200_000}
              className="mt-1 w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2"
            />
          </label>
        )}

        <button type="submit" className="btn btn-primary" disabled={!canSubmit || busy || !online}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
          {busy ? "Generating..." : "Generate lesson"}
        </button>
        {error && (
          <p role="alert" className="rounded border border-rose-lab/50 p-3 text-sm text-rose-lab">
            {error}
          </p>
        )}
      </form>

      {bundle && report && result && (
        <section className="space-y-6" aria-label="Generated lesson">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-bold">{bundle.lesson.title}</h2>
            <span className="rounded-full border border-amber-lab/50 px-2 py-0.5 text-xs text-amber-lab">
              {bundle.manifest.reviewStatus === "reviewed" ? "Reviewed" : "Unreviewed, AI-assisted"}
            </span>
            <span className="rounded-full bg-obsidian-700 px-2 py-0.5 text-xs text-ink-dim">{result.mode}</span>
          </div>

          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label={result.source === "wikipedia" ? "Video baseline (10m)" : result.source === "youtube" ? "Est. video size" : "Source size"}
              value={fmtBytes(report.sourceBytes)}
            />
            <Stat label="Package (gzip)" value={fmtKB(report.gzipBytes)} />
            <Stat label="Reduction" value={`${Math.round(report.ratio).toLocaleString()}x`} accent />
            <Stat label="Saved at $10/GB" value={`${usd(report.savingsUSD)} (${usd(report.costVideoUSD)} → ${usd(report.costPackageUSD)})`} />
          </dl>

          <CompressionVisualizer
            sourceBytes={report.sourceBytes}
            compressedBytes={report.gzipBytes}
            ratio={report.ratio}
            animate={true}
          />

          {result.source === "fallback" && (
            <p className="rounded border border-amber-lab/40 p-3 text-sm text-amber-lab">
              Offline scaffold: Wikipedia could not be reached, so this outline uses generic study prompts rather than encyclopedia facts.
            </p>
          )}
          {result.overBudget && <p className="rounded border border-amber-lab/40 p-3 text-sm text-amber-lab">This bundle is over the 50 KB gzip budget{result.retriedForBudget ? " even after a tighter retry" : ""}.</p>}
          {saved === "no" && <p className="text-sm text-amber-lab">Could not save to this device. Open the lesson now; it may not persist.</p>}
          {saved === "yes" && <p className="text-sm text-lime-lab">Saved to this device. It now works offline.</p>}

          <div className="flex flex-wrap gap-3">
            <Link href={`/lesson/${bundle.lesson.id}`} className="btn btn-primary">
              Open lesson
            </Link>
            <Link href={`/share?id=${bundle.manifest.id}`} className="btn btn-ghost">
              Share
            </Link>
          </div>

          {bundle.diagrams.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              {bundle.diagrams.map((d) => (
                <SvgDiagramCard key={d.id} diagram={d} />
              ))}
            </div>
          )}

          <article className="card space-y-4 p-5">
            {bundle.lesson.objectives.length > 0 && <SafeMarkdown markdown={`## Objectives\n${bundle.lesson.objectives.map((o) => `- ${o}`).join("\n")}`} />}
            {bundle.lesson.sections.map((s) => (
              <div key={s.id}>
                <SafeMarkdown markdown={`## ${s.heading}\n\n${s.markdown}`} />
              </div>
            ))}
            <SafeMarkdown markdown={`## Summary\n\n${bundle.lesson.summary}`} />
          </article>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="card p-3">
      <dt className="text-xs text-ink-dim">{label}</dt>
      <dd className={`mt-1 font-mono text-sm ${accent ? "text-xl font-bold text-lime-lab" : "text-ink"}`}>{value}</dd>
    </div>
  );
}
