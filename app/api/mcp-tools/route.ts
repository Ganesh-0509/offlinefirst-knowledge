import { NextResponse } from "next/server";
import { extractTranscript } from "@/lib/agents/transcript";
import { synthesizeLesson } from "@/lib/agents/lesson";
import { buildDiagram, type DiagramType } from "@/lib/agents/diagram";
import type { Lesson } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOOLS = [
  { name: "extract_transcript", description: "Fetch a YouTube transcript or Wikipedia article (url or wikipediaTitle), or normalize pasted text (rawText).", args: { url: "string?", wikipediaTitle: "string?", rawText: "string?", topic: "string?" } },
  { name: "generate_lesson_outline", description: "Deterministic (no AI) lesson from text.", args: { text: "string", title: "string?" } },
  { name: "generate_svg_diagram", description: "Sanitized SVG diagram from a title and labels.", args: { title: "string", labels: "string[1-8]", type: "'flow' | 'concept' | 'bar'?" } },
  { name: "calculate_compression", description: "Reduction ratio and cost between a source and a package.", args: { sourceBytes: "number", packageBytes: "number", gzipBytes: "number?", pricePerGB: "number?", lessons: "number?" } },
] as const;

const AGENTS = [
  { name: "TranscriptAgent", runs: "server", file: "lib/agents/transcript.ts" },
  { name: "LessonAgent", runs: "server", file: "lib/agents/lesson.ts" },
  { name: "DiagramAgent", runs: "server", file: "lib/agents/diagram.ts" },
  { name: "CompressionAgent", runs: "server + client", file: "lib/agents/compression.ts" },
  { name: "P2PAgent", runs: "client", file: "lib/agents/p2p.ts" },
  { name: "QAAgent", runs: "client, offline", file: "lib/agents/qa.ts" },
] as const;

const bad = (message: string, status = 400): NextResponse =>
  NextResponse.json({ ok: false, error: { code: "INVALID_INPUT", message, retryable: false } }, { status });

const posNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ ok: true, tools: TOOLS, agents: AGENTS });
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const raw = await req.text();
    if (raw.length > 300_000) return bad("Request body too large.", 413);
    let body: { tool?: unknown; args?: unknown };
    try {
      body = JSON.parse(raw) as typeof body;
    } catch {
      return bad("Body must be JSON.");
    }
    const args = (body?.args && typeof body.args === "object" && !Array.isArray(body.args) ? body.args : {}) as Record<string, unknown>;
    const s = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

    switch (body?.tool) {
      case "extract_transcript": {
        const r = await extractTranscript({ url: s(args.url), topic: s(args.topic), rawText: s(args.rawText), wikipediaTitle: s(args.wikipediaTitle) });
        return NextResponse.json(r, { status: r.ok ? 200 : 400 });
      }
      case "generate_lesson_outline": {
        const text = s(args.text);
        if (!text || text.trim().length < 20) return bad("`text` must be at least 20 characters.");
        const lesson = synthesizeLesson(text.slice(0, 60_000), (s(args.title) ?? "").slice(0, 120));
        return NextResponse.json({ ok: true, data: lesson, bytes: Buffer.byteLength(JSON.stringify(lesson)) });
      }
      case "generate_svg_diagram": {
        const title = s(args.title)?.trim();
        const labels = args.labels;
        if (!title) return bad("`title` is required.");
        if (!Array.isArray(labels) || labels.length < 1 || labels.length > 8 || !labels.every((l) => typeof l === "string")) {
          return bad("`labels` must be an array of 1-8 strings.");
        }
        const type = args.type === undefined ? "flow" : args.type;
        if (type !== "flow" && type !== "concept" && type !== "bar") return bad("`type` must be 'flow', 'concept' or 'bar'.");
        const lesson: Lesson = {
          id: "adhoc",
          title: title.slice(0, 80),
          objectives: [],
          sections: (labels as string[]).map((h, i) => ({ id: `s${i}`, heading: h, markdown: "", diagramIds: [] })),
          practice: [],
          summary: "",
        };
        const d = buildDiagram(type as DiagramType, lesson);
        if (!d) return NextResponse.json({ ok: false, error: { code: "UNSAFE_OR_TOO_LARGE", message: "Diagram omitted.", retryable: false } }, { status: 422 });
        return NextResponse.json({ ok: true, data: d, bytes: d.bytes });
      }
      case "calculate_compression": {
        const { sourceBytes, packageBytes, gzipBytes } = args;
        const pricePerGB = args.pricePerGB === undefined ? 10 : args.pricePerGB;
        const lessons = args.lessons === undefined ? 1 : args.lessons;
        if (!posNum(sourceBytes) || !posNum(packageBytes) || !posNum(pricePerGB) || !posNum(lessons)) {
          return bad("sourceBytes, packageBytes, pricePerGB and lessons must be non-negative numbers.");
        }
        if (sourceBytes === 0 || packageBytes === 0) return bad("sourceBytes and packageBytes must be greater than 0.");
        if (gzipBytes !== undefined && (!posNum(gzipBytes) || gzipBytes === 0)) return bad("`gzipBytes` must be a positive number.");
        const effective = (gzipBytes as number | undefined) ?? packageBytes;
        const cost = (b: number): number => (b / 1e9) * pricePerGB * lessons;
        const r6 = (n: number): number => Number(n.toFixed(6));
        const data = {
          sourceBytes,
          packageBytes,
          gzipBytes: effective,
          ratio: Math.round((sourceBytes / effective) * 100) / 100,
          costVideoUSD: r6(cost(sourceBytes)),
          costPackageUSD: r6(cost(effective)),
          savingsUSD: r6(cost(sourceBytes) - cost(effective)),
          meetsBudget: effective <= 51200,
          meets1000x: sourceBytes / effective >= 1000,
        };
        return NextResponse.json({ ok: true, data, bytes: JSON.stringify(data).length });
      }
      default:
        return bad(`Unknown tool. Available: ${TOOLS.map((t) => t.name).join(", ")}.`);
    }
  } catch {
    return NextResponse.json({ ok: false, error: { code: "INTERNAL", message: "Unexpected error.", retryable: false } }, { status: 500 });
  }
}
