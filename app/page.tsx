import Link from "next/link";
import { ArrowRight, BookOpen, Share2, Sparkles } from "lucide-react";
import { BandwidthSimulator } from "./components/BandwidthSimulator";
import { ComparisonTable } from "./components/ComparisonTable";

const AGENTS = [
  { name: "TranscriptAgent", runs: "server", text: "YouTube or Wikipedia source to clean transcript." },
  { name: "LessonAgent", runs: "server", text: "Transcript to a Markdown lesson with objectives and practice." },
  { name: "DiagramAgent", runs: "server", text: "Tiny sanitized SVG diagrams, 5KB each." },
  { name: "CompressionAgent", runs: "server + client", text: "Computes size, cost and the real reduction ratio." },
  { name: "P2PAgent", runs: "client", text: "WebRTC and BroadcastChannel sharing with SHA-256 chunk checks." },
  { name: "QAAgent", runs: "client, offline", text: "Answers from the lesson with BM25, or a WebGPU model." },
] as const;

const MCP_TOOLS = ["extract_transcript", "generate_lesson_outline", "generate_svg_diagram", "calculate_compression"];

function StitchVisual() {
  const era = (x: number, color: string, title: string, sub: string) => (
    <g transform={`translate(${x} 0)`}>
      <rect x="0" y="30" width="170" height="110" rx="12" fill="#131820" stroke={color} strokeWidth="2" />
      <text x="85" y="78" textAnchor="middle" fill={color} fontSize="22" fontWeight="700">
        {title}
      </text>
      <text x="85" y="104" textAnchor="middle" fill="#93a0b1" fontSize="13">
        {sub}
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 640 170" role="img" aria-label="Three eras stitched together: 1999 peer-to-peer, 1950s textbooks, 2026 local AI" className="h-auto w-full max-w-full">
      {era(0, "#3ad6f2", "1999", "P2P sharing")}
      {era(235, "#ffb938", "1950s", "Textbooks + SVG")}
      {era(470, "#b6f23a", "2026", "Local AI")}
      <path d="M170 85 H235 M405 85 H470" stroke="#e8edf4" strokeWidth="2" strokeDasharray="6 5" />
      <path d="M200 68 l12 17 l-12 17 M440 68 l12 17 l-12 17" fill="none" stroke="#e8edf4" strokeWidth="2" />
      <text x="320" y="20" textAnchor="middle" fill="#93a0b1" fontSize="13">
        stitched into one offline lesson
      </text>
    </svg>
  );
}

export default function HomePage() {
  return (
    <div className="space-y-16">
      <section className="grid items-center gap-8 pt-4 md:grid-cols-2">
        <div className="space-y-5">
          <p className="eyebrow">Frankenstein&apos;s Education Lab</p>
          <h1 className="text-4xl font-bold leading-tight md:text-5xl">
            Video lessons, shrunk <span className="text-lime-lab">1000x</span>. Learning that works offline.
          </h1>
          <p className="max-w-xl text-lg text-ink-dim">
            A 50 MB video becomes a 50 KB text lesson with diagrams, an offline AI tutor, and device-to-device sharing. Download once, read forever.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/create" className="btn btn-primary">
              <Sparkles className="size-4" aria-hidden /> Create a lesson
            </Link>
            <Link href="/library" className="btn btn-ghost">
              <BookOpen className="size-4" aria-hidden /> Open library
            </Link>
            <Link href="/share" className="btn btn-ghost">
              <Share2 className="size-4" aria-hidden /> Share
            </Link>
          </div>
        </div>
        <div className="card min-w-0 overflow-hidden p-4">
          <StitchVisual />
        </div>
      </section>

      <section aria-labelledby="comparison-h" className="space-y-4">
        <h2 id="comparison-h" className="text-2xl font-bold">
          How it compares
        </h2>
        <ComparisonTable />
      </section>

      <section aria-labelledby="sim-h" className="space-y-4">
        <h2 id="sim-h" className="text-2xl font-bold">
          1000x Bandwidth &amp; Cost Simulator
        </h2>
        <BandwidthSimulator />
      </section>

      <section aria-labelledby="agents-h" className="space-y-4">
        <h2 id="agents-h" className="text-2xl font-bold">
          Six Kiro agents
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {AGENTS.map((a) => (
            <li key={a.name} className="card p-4">
              <p className="font-semibold">{a.name}</p>
              <p className="eyebrow !text-lime-lab">{a.runs}</p>
              <p className="mt-2 text-sm text-ink-dim">{a.text}</p>
            </li>
          ))}
        </ul>
        <div className="card flex flex-wrap items-center gap-3 p-4">
          <span className="font-semibold">MCP server</span>
          {MCP_TOOLS.map((t) => (
            <code key={t} className="rounded bg-obsidian-700 px-2 py-1 font-mono text-xs text-cyan-lab">
              {t}
            </code>
          ))}
          <a href="/mcp" className="ml-auto inline-flex items-center gap-1 text-sm text-cyan-lab underline underline-offset-2">
            Tool list <ArrowRight className="size-3.5" aria-hidden />
          </a>
        </div>
      </section>
    </div>
  );
}
