import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Durable when Vercel KV / Upstash Redis REST env vars exist. Otherwise a best-effort in-memory store that is
// per server instance (not shared across serverless instances); responses say so through `durable`.
const MAX_ENTRIES = 100;
const TTL_MS = 15 * 60 * 1000;
const MAX_PAYLOAD_BYTES = 512 * 1024;
const CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

interface Entry {
  payload: unknown;
  expires: number;
}
const store = new Map<string, Entry>();

const KV_URL = (process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? "").replace(/\/+$/, "");
const KV_TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "";
const hasKV = Boolean(KV_URL && KV_TOKEN);
const KV_PREFIX = "offlinefirst:relay:";

/** Runs one Redis command through the Upstash REST API. Returns undefined when the store is unreachable. */
async function kv(command: Array<string | number>): Promise<unknown | undefined> {
  try {
    const res = await fetch(KV_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${KV_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(command),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { result?: unknown };
    return json.result ?? null;
  } catch {
    return undefined;
  }
}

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

    if (hasKV) {
      const value = JSON.stringify(body.payload);
      const explicit = body.code !== undefined;
      if (explicit && (typeof body.code !== "string" || !CODE_RE.test(body.code))) return fail("INVALID_INPUT", "`code` must be 4-32 characters: letters, digits, _ or -.", 400);
      for (let i = 0; i < 4; i++) {
        const kvCode = explicit ? (body.code as string) : randomBytes(5).toString("base64url");
        // NX: never overwrite an existing code.
        const r = await kv(["SET", KV_PREFIX + kvCode, value, "EX", Math.round(TTL_MS / 1000), "NX"]);
        if (r === "OK") return NextResponse.json({ ok: true, code: kvCode, expiresInMs: TTL_MS, durable: true });
        if (r === undefined) break; // store unreachable: use the in-memory fallback below
        if (explicit) return fail("CODE_IN_USE", "That code is already in use.", 409);
      }
    }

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
    return NextResponse.json({ ok: true, code, expiresInMs: TTL_MS, durable: false });
  } catch {
    return fail("INTERNAL", "Unexpected error.", 500);
  }
}

export async function GET(req: Request): Promise<NextResponse> {
  const code = new URL(req.url).searchParams.get("code") ?? "";
  if (!CODE_RE.test(code)) return fail("INVALID_INPUT", "A valid `code` query parameter is required.", 400);
  if (hasKV) {
    const r = await kv(["GET", KV_PREFIX + code]);
    if (typeof r === "string") {
      try {
        return NextResponse.json({ ok: true, payload: JSON.parse(r) as unknown, durable: true });
      } catch {
        return fail("INTERNAL", "Stored payload is damaged.", 500);
      }
    }
  }
  sweep(Date.now());
  const e = store.get(code);
  if (!e) return fail("NOT_FOUND", "No payload for that code (it may have expired).", 404);
  return NextResponse.json({ ok: true, payload: e.payload });
}
