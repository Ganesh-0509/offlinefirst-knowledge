import { NextResponse } from "next/server";
import { extractTranscript } from "@/lib/agents/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 300_000;

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) {
      return NextResponse.json({ ok: false, error: { code: "TOO_LARGE", message: "Request body too large.", retryable: false } }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: { code: "INVALID_INPUT", message: "Body must be JSON.", retryable: false } }, { status: 400 });
    }
    const s = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
    const result = await extractTranscript({
      url: s(body?.url),
      topic: s(body?.topic),
      rawText: s(body?.rawText),
      wikipediaTitle: s(body?.wikipediaTitle),
      sourceKind: s(body?.sourceKind),
    });
    const status = result.ok ? 200 : result.error.code === "NO_TRANSCRIPT" ? 404 : result.error.code === "INTERNAL" ? 500 : 400;
    return NextResponse.json(result, { status });
  } catch {
    return NextResponse.json({ ok: false, error: { code: "INTERNAL", message: "Unexpected error.", retryable: false } }, { status: 500 });
  }
}
