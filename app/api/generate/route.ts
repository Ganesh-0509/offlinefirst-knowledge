import { NextResponse } from "next/server";
import { buildVerifiedBundle } from "@/lib/bundle-hash";
import { extractTranscript } from "@/lib/agents/transcript";
import { generateLesson } from "@/lib/agents/lesson";
import { generateDiagrams } from "@/lib/agents/diagram";
import { buildCompressionReport } from "@/lib/agents/compression";
import type { Bundle } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_BODY = 300_000;
const BUDGET_GZIP = 50 * 1024;

const fail = (code: string, message: string, status: number, retryable = false): NextResponse =>
  NextResponse.json({ ok: false, error: { code, message, retryable } }, { status });

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    ok: true,
    pipeline: ["transcript", "lesson", "diagram", "bundle", "compression"],
    method: "POST",
    body: { url: "string?", title: "string?", topic: "string?", rawText: "string?", wikipediaTitle: "string?", sourceKind: "\"wikipedia\"?", costPerGB: "number? (default 10)" },
    budgetGzipBytes: BUDGET_GZIP,
    aiEnabled: Boolean(process.env.OPENAI_API_KEY),
  });
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail("TOO_LARGE", "Request body too large.", 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return fail("INVALID_INPUT", "Body must be JSON.", 400);
    }
    const s = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
    const costPerGB = typeof body?.costPerGB === "number" && Number.isFinite(body.costPerGB) && body.costPerGB >= 0 ? body.costPerGB : 10;

    const t = await extractTranscript({
      url: s(body?.url),
      topic: s(body?.topic),
      rawText: s(body?.rawText),
      wikipediaTitle: s(body?.wikipediaTitle),
      sourceKind: s(body?.sourceKind),
    });
    if (!t.ok) {
      return NextResponse.json(t, { status: t.error.code === "NO_TRANSCRIPT" ? 404 : t.error.code === "INTERNAL" ? 500 : 400 });
    }
    const title = s(body?.title) ?? t.data.title;

    const build = async (tight: boolean): Promise<{ bundle: Bundle; mode: "openai" | "offline-synthesizer" } | NextResponse> => {
      const l = await generateLesson({ transcript: t.data.text, title, topic: s(body?.topic), tight });
      if (!l.ok) return NextResponse.json(l, { status: 500 });
      const d = await generateDiagrams(l.data.lesson);
      // A diagram failure never fails the lesson: omit diagrams and drop dangling references.
      const diagrams = d.ok ? d.data : [];
      const known = new Set(diagrams.map((x) => x.id));
      const lesson = {
        ...l.data.lesson,
        sections: l.data.lesson.sections.map((sec) => ({ ...sec, diagramIds: sec.diagramIds.filter((id) => known.has(id)) })),
      };
      const kind = t.data.source === "youtube" || t.data.source === "wikipedia" ? t.data.source : "text";
      const bundle = await buildVerifiedBundle(lesson, diagrams, {
        title: lesson.title,
        reviewStatus: "unreviewed",
        source: { kind, ref: t.data.videoId, originalBytes: t.data.originalBytes },
      });
      return { bundle, mode: l.data.mode };
    };

    let built = await build(false);
    if (built instanceof NextResponse) return built;
    let retried = false;
    if (built.bundle.manifest.gzipBytes > BUDGET_GZIP) {
      retried = true;
      const tighter = await build(true);
      if (!(tighter instanceof NextResponse) && tighter.bundle.manifest.gzipBytes < built.bundle.manifest.gzipBytes) built = tighter;
    }
    const { bundle, mode } = built;
    const report = buildCompressionReport(t.data.originalBytes, bundle, costPerGB);
    const overBudget = bundle.manifest.gzipBytes > BUDGET_GZIP;
    console.log(JSON.stringify({ agent: "GenerateRoute", event: "bundle", bytes: bundle.manifest.gzipBytes, ms: 0 }));
    return NextResponse.json({
      ok: true,
      bundle,
      report,
      mode,
      source: t.data.source,
      overBudget,
      retriedForBudget: retried,
    });
  } catch {
    return fail("INTERNAL", "Unexpected error.", 500);
  }
}
