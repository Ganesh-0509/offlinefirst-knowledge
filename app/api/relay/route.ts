import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Best-effort, in-memory, per server instance. Not durable and not shared across serverless instances.
const MAX_ENTRIES = 100;
const TTL_MS = 15 * 60 * 1000;
const MAX_PAYLOAD_BYTES = 512 * 1024;
const CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

interface Entry {
  payload: unknown;
  expires: number;
}
const store = new Map<string, Entry>();

function sweep(now: number): void {
  for (const [k, v] of store) if (v.expires <= now) store.delete(k);
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

const fail = (code: string, message: string, status: number): NextResponse =>
  NextResponse.json({ ok: false, error: { code, message, retryable: false } }, { status });

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const raw = await req.text();
    if (raw.length > MAX_PAYLOAD_BYTES + 1024) return fail("TOO_LARGE", "Payload too large.", 413);
    let body: { code?: unknown; payload?: unknown };
    try {
      body = JSON.parse(raw) as typeof body;
    } catch {
      return fail("INVALID_INPUT", "Body must be JSON.", 400);
    }
    if (!body || typeof body !== "object" || body.payload === undefined) return fail("INVALID_INPUT", "`payload` is required.", 400);
    if (Buffer.byteLength(JSON.stringify(body.payload)) > MAX_PAYLOAD_BYTES) return fail("TOO_LARGE", "Payload too large.", 413);

    const now = Date.now();
    sweep(now);
    let code: string;
    if (body.code !== undefined) {
      if (typeof body.code !== "string" || !CODE_RE.test(body.code)) return fail("INVALID_INPUT", "`code` must be 4-32 characters: letters, digits, _ or -.", 400);
      if (store.has(body.code)) return fail("CODE_IN_USE", "That code is already in use.", 409);
      code = body.code;
    } else {
      do code = randomBytes(5).toString("base64url");
      while (store.has(code));
    }
    store.set(code, { payload: body.payload, expires: now + TTL_MS });
    sweep(now);
    return NextResponse.json({ ok: true, code, expiresInMs: TTL_MS });
  } catch {
    return fail("INTERNAL", "Unexpected error.", 500);
  }
}

export async function GET(req: Request): Promise<NextResponse> {
  const code = new URL(req.url).searchParams.get("code") ?? "";
  if (!CODE_RE.test(code)) return fail("INVALID_INPUT", "A valid `code` query parameter is required.", 400);
  sweep(Date.now());
  const e = store.get(code);
  if (!e) return fail("NOT_FOUND", "No payload for that code (it may have expired).", 404);
  return NextResponse.json({ ok: true, payload: e.payload });
}
