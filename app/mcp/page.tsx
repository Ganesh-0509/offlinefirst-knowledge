"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, Play } from "lucide-react";
import type { Diagram, Lesson } from "@/lib/types";
import { SafeMarkdown } from "../components/SafeMarkdown";
import { SvgDiagramCard } from "../components/SvgDiagramCard";

interface ToolInfo {
  name: string;
  description: string;
  args: Record<string, string>;
}
interface AgentInfo {
  name: string;
  runs: string;
  file: string;
}

type ToolName = "extract_transcript" | "generate_lesson_outline" | "generate_svg_diagram" | "calculate_compression";

interface TranscriptView {
  title: string;
  text: string;
  wordCount: number;
  durationMs: number;
  originalBytes: number;
  source: string;
}
interface CompressionView {
  sourceBytes: number;
  packageBytes: number;
  gzipBytes: number;
  ratio: number;
  costVideoUSD: number;
  costPackageUSD: number;
  savingsUSD: number;
  meetsBudget: boolean;
  meets1000x: boolean;
}

type Output =
  | { kind: "transcript"; data: TranscriptView; bytes: number }
  | { kind: "lesson"; data: Lesson; bytes: number }
  | { kind: "diagram"; data: Diagram; bytes: number }
  | { kind: "compression"; data: CompressionView; bytes: number }
  | { kind: "error"; message: string };

const field =
  "w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2 text-sm placeholder:text-ink-dim focus:border-cyan-lab focus:outline-none";
const labelCls = "block text-sm";
const hint = "mb-1 block text-ink-dim";

function fmtBytes(n: number): string {
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
const usd = (n: number): string => `$${n < 0.01 ? n.toFixed(6) : n.toFixed(2)}`;

function lessonMarkdown(l: Lesson): string {
  const out: string[] = [`# ${l.title}`];
  if (l.summary) out.push(l.summary);
  if (l.objectives.length) out.push("## Objectives", l.objectives.map((o) => `- ${o}`).join("\n"));
  for (const s of l.sections) out.push(s.markdown.trim() ? s.markdown : `## ${s.heading}`);
  if (l.practice.length) out.push("## Practice", l.practice.map((p, i) => `${i + 1}. **${p.question}**\n\n    ${p.answer}`).join("\n\n"));
  return out.join("\n\n");
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" }) {
  const color = tone === "ok" ? "text-lime-lab" : tone === "warn" ? "text-amber-lab" : "text-cyan-lab";
  return (
    <div className="rounded-lg border border-obsidian-600 bg-obsidian-900 p-3">
      <div className="text-xs text-ink-dim">{label}</div>
      <div className={`mt-1 font-mono text-lg ${color}`}>{value}</div>
    </div>
  );
}

function OutputView({ out }: { out: Output }) {
  switch (out.kind) {
    case "error":
      return (
        <p role="alert" className="rounded-md border border-rose-lab/50 bg-rose-lab/10 px-3 py-2 text-sm text-rose-lab">
          {out.message}
        </p>
      );
    case "transcript": {
      const t = out.data;
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="Source" value={t.source} tone={t.source === "fallback" ? "warn" : "ok"} />
            <Metric label="Words" value={t.wordCount.toLocaleString()} />
            <Metric label="Duration" value={`${Math.round(t.durationMs / 60000)} min`} />
            <Metric label="Text size" value={fmtBytes(out.bytes)} />
          </div>
          {t.source === "fallback" && (
            <p className="text-xs text-amber-lab">Offline scaffold: Wikipedia could not be reached, so this is generic study text, not facts about the topic.</p>
          )}
          <h3 className="text-lg font-semibold">{t.title}</h3>
          <p className="max-h-72 overflow-auto rounded-md bg-obsidian-900 p-3 text-sm leading-relaxed text-ink">{t.text.slice(0, 3000)}{t.text.length > 3000 ? "…" : ""}</p>
        </div>
      );
    }
    case "lesson":
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <Metric label="Sections" value={String(out.data.sections.length)} />
            <Metric label="Practice questions" value={String(out.data.practice.length)} />
            <Metric label="Lesson size" value={fmtBytes(out.bytes)} />
          </div>
          <div className="max-h-[32rem] overflow-auto rounded-md bg-obsidian-900 p-4">
            <SafeMarkdown markdown={lessonMarkdown(out.data)} />
          </div>
        </div>
      );
    case "diagram":
      return <SvgDiagramCard diagram={out.data} />;
    case "compression": {
      const c = out.data;
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label="Reduction" value={`${c.ratio.toLocaleString()}x`} tone={c.meets1000x ? "ok" : "warn"} />
          <Metric label="Source" value={fmtBytes(c.sourceBytes)} />
          <Metric label="Package (gzip)" value={fmtBytes(c.gzipBytes)} tone={c.meetsBudget ? "ok" : "warn"} />
          <Metric label="Video cost" value={usd(c.costVideoUSD)} />
          <Metric label="Package cost" value={usd(c.costPackageUSD)} />
          <Metric label="Saved" value={usd(c.savingsUSD)} tone="ok" />
          <Metric label="Within 50 KB" value={c.meetsBudget ? "Yes" : "No"} tone={c.meetsBudget ? "ok" : "warn"} />
          <Metric label="At least 1000x" value={c.meets1000x ? "Yes" : "No"} tone={c.meets1000x ? "ok" : "warn"} />
        </div>
      );
    }
  }
}

export default function McpPage() {
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [loadError, setLoadError] = useState("");
  const [active, setActive] = useState<ToolName>("extract_transcript");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Output | null>(null);

  // Inputs
  const [source, setSource] = useState("");
  const [topic, setTopic] = useState("Photosynthesis");
  const [rawText, setRawText] = useState("");
  const [outlineText, setOutlineText] = useState("");
  const [outlineTitle, setOutlineTitle] = useState("");
  const [diagTitle, setDiagTitle] = useState("Photosynthesis");
  const [labels, setLabels] = useState("Light, Water, Sugar");
  const [diagType, setDiagType] = useState<"flow" | "concept" | "bar">("flow");
  const [sourceBytes, setSourceBytes] = useState("50000000");
  const [packageBytes, setPackageBytes] = useState("40000");
  const [price, setPrice] = useState("10");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/mcp-tools")
      .then((r) => r.json())
      .then((j: { tools?: ToolInfo[]; agents?: AgentInfo[] }) => {
        if (cancelled) return;
        setTools(j.tools ?? []);
        setAgents(j.agents ?? []);
      })
      .catch(() => !cancelled && setLoadError("The tool catalogue needs a connection. Running tools needs one too; everything else in the app works offline."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function run() {
    setBusy(true);
    setOut(null);
    let args: Record<string, unknown> = {};
    if (active === "extract_transcript") {
      const s = source.trim();
      args = /wikipedia\.org/i.test(s) ? { url: s } : s ? { url: s } : {};
      if (topic.trim()) args.topic = topic.trim();
      if (rawText.trim()) args.rawText = rawText;
    } else if (active === "generate_lesson_outline") {
      args = { text: outlineText, title: outlineTitle };
    } else if (active === "generate_svg_diagram") {
      args = { title: diagTitle, labels: labels.split(",").map((l) => l.trim()).filter(Boolean), type: diagType };
    } else {
      args = { sourceBytes: Number(sourceBytes), packageBytes: Number(packageBytes), pricePerGB: Number(price) };
    }
    try {
      const res = await fetch("/api/mcp-tools", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tool: active, args }),
      });
      const j = (await res.json()) as { ok?: boolean; data?: unknown; bytes?: number; error?: { message?: string } };
      if (!j.ok || j.data === undefined) {
        setOut({ kind: "error", message: j.error?.message ?? `The tool answered ${res.status}.` });
      } else if (active === "extract_transcript") setOut({ kind: "transcript", data: j.data as TranscriptView, bytes: j.bytes ?? 0 });
      else if (active === "generate_lesson_outline") setOut({ kind: "lesson", data: j.data as Lesson, bytes: j.bytes ?? 0 });
      else if (active === "generate_svg_diagram") setOut({ kind: "diagram", data: j.data as Diagram, bytes: j.bytes ?? 0 });
      else setOut({ kind: "compression", data: j.data as CompressionView, bytes: j.bytes ?? 0 });
    } catch {
      setOut({ kind: "error", message: "Could not reach the tool server. Tools run on the server, so this page needs a connection to run them." });
    } finally {
      setBusy(false);
    }
  }

  const activeInfo = tools.find((t) => t.name === active);
  const names: ToolName[] = ["extract_transcript", "generate_lesson_outline", "generate_svg_diagram", "calculate_compression"];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <header className="mb-6">
        <Link href="/" className="text-sm text-ink-dim hover:text-cyan-lab">
          ← Home
        </Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-lime-lab">MCP and agents inspector</h1>
        <p className="mt-1 text-sm text-ink-dim">The six agents behind every lesson and the four MCP tools that build it. Run any tool below.</p>
      </header>

      {loadError && <p className="mb-4 rounded-md border border-amber-lab/50 bg-amber-lab/10 px-3 py-2 text-sm text-amber-lab">{loadError}</p>}

      <section aria-labelledby="agents" className="mb-8">
        <h2 id="agents" className="mb-3 text-xl font-semibold text-cyan-lab">
          Agents
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {agents.map((a) => (
            <li key={a.name} className="card p-3">
              <div className="font-semibold">{a.name}</div>
              <div className="mt-1 text-xs text-ink-dim">Runs: {a.runs}</div>
              <code className="mt-1 block text-xs text-cyan-lab">{a.file}</code>
            </li>
          ))}
          {agents.length === 0 && !loadError && <li className="text-sm text-ink-dim">Loading agents…</li>}
        </ul>
      </section>

      <section aria-labelledby="tools" className="card p-4">
        <h2 id="tools" className="mb-3 text-xl font-semibold text-cyan-lab">
          Tools
        </h2>
        <div role="tablist" aria-label="MCP tools" className="mb-3 flex flex-wrap gap-2">
          {names.map((n) => (
            <button
              key={n}
              type="button"
              role="tab"
              aria-selected={active === n}
              onClick={() => {
                setActive(n);
                setOut(null);
              }}
              className={`rounded-full border px-3 py-1 font-mono text-xs ${active === n ? "border-lime-lab bg-lime-lab/10 text-lime-lab" : "border-obsidian-600 text-ink-dim hover:text-ink"}`}
            >
              {n}
            </button>
          ))}
        </div>
        {activeInfo && <p className="mb-4 text-sm text-ink-dim">{activeInfo.description}</p>}

        <div className="space-y-3">
          {active === "extract_transcript" && (
            <>
              <label className={labelCls}>
                <span className={hint}>YouTube or Wikipedia URL (optional)</span>
                <input className={field} value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
              </label>
              <label className={labelCls}>
                <span className={hint}>Topic (looks up the matching Wikipedia article when no URL is given)</span>
                <input className={field} value={topic} onChange={(e) => setTopic(e.target.value)} />
              </label>
              <label className={labelCls}>
                <span className={hint}>Or paste text (optional)</span>
                <textarea className={field} rows={3} value={rawText} onChange={(e) => setRawText(e.target.value)} />
              </label>
            </>
          )}
          {active === "generate_lesson_outline" && (
            <>
              <label className={labelCls}>
                <span className={hint}>Title (optional)</span>
                <input className={field} value={outlineTitle} onChange={(e) => setOutlineTitle(e.target.value)} />
              </label>
              <label className={labelCls}>
                <span className={hint}>Source text (at least 20 characters)</span>
                <textarea className={field} rows={5} value={outlineText} onChange={(e) => setOutlineText(e.target.value)} placeholder="Paste an article or transcript…" />
              </label>
            </>
          )}
          {active === "generate_svg_diagram" && (
            <>
              <label className={labelCls}>
                <span className={hint}>Title</span>
                <input className={field} value={diagTitle} onChange={(e) => setDiagTitle(e.target.value)} />
              </label>
              <label className={labelCls}>
                <span className={hint}>Labels (1 to 8, comma separated)</span>
                <input className={field} value={labels} onChange={(e) => setLabels(e.target.value)} />
              </label>
              <label className={labelCls}>
                <span className={hint}>Type</span>
                <select className={field} value={diagType} onChange={(e) => setDiagType(e.target.value as typeof diagType)}>
                  <option value="flow">flow</option>
                  <option value="concept">concept</option>
                  <option value="bar">bar</option>
                </select>
              </label>
            </>
          )}
          {active === "calculate_compression" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelCls}>
                <span className={hint}>Source bytes</span>
                <input className={field} inputMode="numeric" value={sourceBytes} onChange={(e) => setSourceBytes(e.target.value)} />
              </label>
              <label className={labelCls}>
                <span className={hint}>Package bytes</span>
                <input className={field} inputMode="numeric" value={packageBytes} onChange={(e) => setPackageBytes(e.target.value)} />
              </label>
              <label className={labelCls}>
                <span className={hint}>Price per GB (USD)</span>
                <input className={field} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
              </label>
            </div>
          )}
          <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
            Run tool
          </button>
        </div>

        <div className="mt-5" aria-live="polite">
          {out && <OutputView out={out} />}
        </div>
      </section>
    </div>
  );
}
