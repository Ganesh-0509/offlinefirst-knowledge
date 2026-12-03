// P2PAgent (browser only): moves verified lesson bundles between tabs and devices.
//
// Transports, each feature-detected with a documented fallback:
//  - BroadcastChannel("offlinefirst-p2p"): same-origin tabs on one device. Missing -> WebRTC / token / file.
//  - RTCPeerConnection DataChannel: device to device with manual (copy/paste) signaling. Missing -> relay / token / file.
//  - /api/relay: store-and-forward over HTTP when peers cannot connect.
//  - KIRO1:<base64url> and compact KIROZ:<base64url(deflate-raw)> tokens, and .kiro.json files: always available, no network at all.
//
// Trust model: peer data is untrusted. Every message is shape-checked, every 16KB chunk is hashed against the
// manifest, the manifest id is re-derived, and the assembled bundle goes through verifyBundle before onBundle runs.
// A peer that sends a bad chunk or manifest is dropped and blacklisted for the session.

import { CHUNK_SIZE, canonicalJson, chunkCanonicalPayload, sha256Hex, verifyBundle } from "../bundle-hash";
import type { AgentResult, Bundle, BundleManifest, P2PTransferProgress } from "../types";
import { sanitizeSvg } from "./diagram";

export const CHANNEL_NAME = "offlinefirst-p2p";
export const TOKEN_PREFIX = "KIRO1:";
export const COMPACT_TOKEN_PREFIX = "KIROZ:";
const RTC_PREFIX = "KIRO1RTC:";
const NS = "offlinefirst-p2p/1";

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_CHUNKS = 512;
const MAX_BUNDLE_TEXT = 4 * 1024 * 1024;
const MAX_SVG_BYTES = 10240;
const HEX64 = /^[0-9a-f]{64}$/;

type Transport = P2PTransferProgress["transport"];

export interface PeerInfo {
  peerId: string;
  transport: "broadcast" | "webrtc";
  bundleIds: string[];
}

export interface P2PSupport {
  broadcast: boolean;
  webrtc: boolean;
}

export function detectP2PSupport(): P2PSupport {
  return {
    broadcast: typeof BroadcastChannel !== "undefined",
    webrtc: typeof RTCPeerConnection !== "undefined",
  };
}

// ---------------------------------------------------------------------------
// Result + retry helpers
// ---------------------------------------------------------------------------

function fail<T>(code: string, message: string, retryable = false): AgentResult<T> {
  return { ok: false, error: { code, message, retryable } };
}

function log(event: string, bytes: number, start: number): void {
  console.info({ agent: "P2PAgent", event, bytes, ms: Math.round(performance.now() - start) });
}

async function withRetry<T>(fn: () => Promise<AgentResult<T>>, attempts = 3, baseMs = 500): Promise<AgentResult<T>> {
  let last: AgentResult<T> = fail("UNKNOWN", "No attempt made", false);
  for (let i = 0; i < attempts; i++) {
    last = await fn();
    if (last.ok || !last.error.retryable) return last;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
  }
  return last;
}

// ---------------------------------------------------------------------------
// Validation (peer data is untrusted)
// ---------------------------------------------------------------------------

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
const isStr = (x: unknown, max = 100_000): x is string => typeof x === "string" && x.length <= max;
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const isIdx = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < MAX_CHUNKS;

export function isValidManifest(x: unknown): x is BundleManifest {
  if (!isRecord(x)) return false;
  if (x.schema !== 1 || x.chunkSize !== CHUNK_SIZE) return false;
  if (!isStr(x.id) || !HEX64.test(x.id)) return false;
  if (!isStr(x.title, 500) || !isStr(x.createdAt, 64) || !isStr(x.language, 35)) return false;
  if (x.reviewStatus !== "unreviewed" && x.reviewStatus !== "reviewed") return false;
  const src = x.source;
  if (!isRecord(src) || !["youtube", "wikipedia", "text"].includes(String(src.kind))) return false;
  if (!isStr(src.ref, 2000) || !isNum(src.originalBytes)) return false;
  if (!Array.isArray(x.files) || x.files.length > 128) return false;
  for (const f of x.files) {
    if (!isRecord(f) || !isStr(f.path, 300) || !isNum(f.bytes) || !isStr(f.sha256, 64) || !isStr(f.mime, 100)) return false;
  }
  if (!Array.isArray(x.chunks) || x.chunks.length > MAX_CHUNKS) return false;
  if (!x.chunks.every((c) => typeof c === "string" && HEX64.test(c))) return false;
  if (!isNum(x.totalBytes) || !isNum(x.gzipBytes)) return false;
  if (x.chunks.length !== Math.ceil(x.totalBytes / CHUNK_SIZE)) return false;
  return JSON.stringify(x).length <= MAX_MANIFEST_BYTES;
}

/** Shape-check an untrusted bundle. Does not verify hashes; call verifyBundle for that. */
export function parseBundle(x: unknown): Bundle | null {
  if (!isRecord(x) || !isValidManifest(x.manifest) || !isRecord(x.lesson) || !Array.isArray(x.diagrams)) return null;
  const l = x.lesson;
  if (!isStr(l.id, 200) || !isStr(l.title, 500) || !isStr(l.summary)) return null;
  if (!Array.isArray(l.objectives) || !l.objectives.every((o) => isStr(o))) return null;
  if (!Array.isArray(l.sections) || l.sections.length > 200) return null;
  for (const s of l.sections) {
    if (!isRecord(s) || !isStr(s.id, 200) || !isStr(s.heading, 500) || !isStr(s.markdown)) return null;
    if (!Array.isArray(s.diagramIds) || !s.diagramIds.every((d) => isStr(d, 200))) return null;
  }
  if (!Array.isArray(l.practice)) return null;
  for (const p of l.practice) if (!isRecord(p) || !isStr(p.question) || !isStr(p.answer)) return null;
  if (x.diagrams.length > 64) return null;
  for (const d of x.diagrams) {
    if (!isRecord(d) || !isStr(d.id, 200) || !isStr(d.caption, 1000) || !isStr(d.svg, 20_000) || !isNum(d.bytes)) return null;
  }
  return x as unknown as Bundle;
}

// ---------------------------------------------------------------------------
// Protocol messages (design.md section 5)
// ---------------------------------------------------------------------------

type Msg =
  | { t: "hello"; peerId: string; bundleIds: string[]; reply?: boolean }
  | { t: "want"; bundleId: string }
  | { t: "manifest"; bundleId: string; manifest: unknown }
  | { t: "have"; bundleId: string; bitmap: string }
  | { t: "get"; bundleId: string; index: number }
  | { t: "chunk"; bundleId: string; index: number }
  | { t: "done"; bundleId: string }
  | { t: "reject"; bundleId?: string; reason: string };

function parseMsg(raw: unknown): Msg | null {
  if (!isRecord(raw) || typeof raw.t !== "string") return null;
  const bid = isStr(raw.bundleId, 64) && HEX64.test(raw.bundleId) ? raw.bundleId : null;
  switch (raw.t) {
    case "hello":
      if (!isStr(raw.peerId, 100) || !Array.isArray(raw.bundleIds) || raw.bundleIds.length > 500) return null;
      if (!raw.bundleIds.every((b) => isStr(b, 64) && HEX64.test(b))) return null;
      return { t: "hello", peerId: raw.peerId, bundleIds: raw.bundleIds as string[], reply: raw.reply === true };
    case "want":
    case "done":
      return bid ? { t: raw.t, bundleId: bid } : null;
    case "manifest":
      return bid ? { t: "manifest", bundleId: bid, manifest: raw.manifest } : null;
    case "have":
      return bid && isStr(raw.bitmap, MAX_CHUNKS) && /^[01]*$/.test(raw.bitmap) ? { t: "have", bundleId: bid, bitmap: raw.bitmap } : null;
    case "get":
    case "chunk":
      return bid && isIdx(raw.index) ? { t: raw.t, bundleId: bid, index: raw.index } : null;
    case "reject":
      return { t: "reject", bundleId: bid ?? undefined, reason: isStr(raw.reason, 200) ? raw.reason : "rejected" };
    default:
      return null;
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** DataChannel framing: control messages are JSON strings; chunks are [u32 headerLen][header JSON][bytes]. */
function encodeFrame(msg: Msg, data?: Uint8Array): string | ArrayBuffer {
  if (!data) return JSON.stringify(msg);
  const header = enc.encode(JSON.stringify(msg));
  const out = new Uint8Array(4 + header.length + data.length);
  new DataView(out.buffer).setUint32(0, header.length);
  out.set(header, 4);
  out.set(data, 4 + header.length);
  return out.buffer;
}

function decodeFrame(raw: unknown): { msg: Msg; data?: Uint8Array } | null {
  try {
    if (typeof raw === "string") {
      if (raw.length > MAX_MANIFEST_BYTES + 1024) return null;
      const msg = parseMsg(JSON.parse(raw));
      return msg ? { msg } : null;
    }
    if (!(raw instanceof ArrayBuffer) || raw.byteLength > CHUNK_SIZE + 4096) return null;
    const hl = new DataView(raw).getUint32(0);
    if (hl > 2048 || 4 + hl > raw.byteLength) return null;
    const msg = parseMsg(JSON.parse(dec.decode(new Uint8Array(raw, 4, hl))));
    return msg ? { msg, data: new Uint8Array(raw, 4 + hl) } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Tokens, files, relay (no peer needed)
// ---------------------------------------------------------------------------

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** `KIRO1:<base64url(UTF-8 JSON)>`. Safe for non-ASCII lesson text. */
export function encodeBundleToken(bundle: Bundle): string {
  return TOKEN_PREFIX + toBase64Url(enc.encode(JSON.stringify(bundle)));
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== "undefined") {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  // Node (tests, server) fallback. Not reachable in browsers that lack CompressionStream: they use KIRO1 instead.
  const z = await import(/* webpackIgnore: true */ "node:zlib");
  return new Uint8Array(z.deflateRawSync(data, { level: 9 }));
}

async function inflateRaw(data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "undefined") {
    const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("too large");
      }
      parts.push(value);
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
  const z = await import(/* webpackIgnore: true */ "node:zlib");
  return new Uint8Array(z.inflateRawSync(data, { maxOutputLength: maxBytes }));
}

/**
 * `KIROZ:<base64url(deflate-raw(UTF-8 JSON))>`. Several times smaller than KIRO1 for text-heavy lessons.
 * Falls back to the plain KIRO1 token when no compressor is available.
 */
export async function encodeCompactToken(bundle: Bundle): Promise<string> {
  try {
    return COMPACT_TOKEN_PREFIX + toBase64Url(await deflateRaw(enc.encode(JSON.stringify(bundle))));
  } catch {
    return encodeBundleToken(bundle);
  }
}
async function acceptBundle(candidate: unknown, start: number): Promise<AgentResult<Bundle>> {
  const bundle = parseBundle(candidate);
  if (!bundle) return fail("BAD_BUNDLE", "This is not a valid lesson bundle.");
  if (!(await verifyBundle(bundle))) return fail("VERIFY_FAILED", "Bundle hashes do not match its manifest. It was not saved.");
  // Peer SVG is untrusted even when hashes match (the sender chose the content). Cap and verify allowlist before accepting.
  for (const d of bundle.diagrams) {
    if (enc.encode(d.svg).length > MAX_SVG_BYTES) return fail("SVG_TOO_LARGE", `A diagram is over ${MAX_SVG_BYTES} bytes. The bundle was not saved.`);
    if (sanitizeSvg(d.svg) !== d.svg) {
      return fail("UNSAFE_SVG", "A diagram contains disallowed SVG markup and was rejected.");
    }
  }
  const bytes = enc.encode(JSON.stringify(bundle)).length;
  log("bundle-verified", bytes, start);
  return { ok: true, data: bundle, bytes };
}

export async function decodeBundleToken(token: string): Promise<AgentResult<Bundle>> {
  const start = performance.now();
  const clean = token.replace(/\s+/g, "");
  const compact = clean.startsWith(COMPACT_TOKEN_PREFIX);
  if (!compact && !clean.startsWith(TOKEN_PREFIX)) return fail("BAD_TOKEN", `A share token starts with ${COMPACT_TOKEN_PREFIX} or ${TOKEN_PREFIX}`);
  if (clean.length > MAX_BUNDLE_TEXT) return fail("TOO_LARGE", "Token is too large to be a lesson.");
  try {
    const body = fromBase64Url(clean.slice(compact ? COMPACT_TOKEN_PREFIX.length : TOKEN_PREFIX.length));
    const bytes = compact ? await inflateRaw(body, MAX_BUNDLE_TEXT) : body;
    return await acceptBundle(JSON.parse(dec.decode(bytes)), start);
  } catch {
    return fail("BAD_TOKEN", "Token is damaged or incomplete. Copy it again in full.");
  }
}

/** Accepts a KIRO1 or KIROZ token, or the JSON of a bundle. */
export async function parseBundleText(text: string): Promise<AgentResult<Bundle>> {
  const t = text.trim();
  if (t.startsWith(TOKEN_PREFIX) || t.startsWith(COMPACT_TOKEN_PREFIX)) return decodeBundleToken(t);
  if (t.length > MAX_BUNDLE_TEXT) return fail("TOO_LARGE", "File is too large to be a lesson.");
  try {
    return await acceptBundle(JSON.parse(t), performance.now());
  } catch {
    return fail("BAD_FILE", "This file is not a .kiro.json lesson bundle.");
  }
}
export function bundleFilename(bundle: Bundle): string {
  const slug = bundle.lesson.id.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "lesson";
  return `${slug}.kiro.json`;
}

/**
 * Starts a browser download of the bundle. Returns false when downloads are unavailable
 * (no Blob/URL/document); the caller then falls back to showing the share token.
 */
export function downloadBundleFile(bundle: Bundle): boolean {
  if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
    return false;
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = bundleFilename(bundle);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export async function importBundleFile(file: File): Promise<AgentResult<Bundle>> {
  if (file.size > MAX_BUNDLE_TEXT) return fail("TOO_LARGE", "File is too large to be a lesson.");
  try {
    const text =
      typeof file.text === "function"
        ? await file.text()
        : await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.onerror = () => reject(r.error);
            r.readAsText(file);
          });
    return await parseBundleText(text);
  } catch {
    return fail("READ_FAILED", "Could not read that file.");
  }
}

/** POST /api/relay. The returned code is the only thing the receiver needs. */
export async function publishToRelay(bundle: Bundle): Promise<AgentResult<{ code: string; durable: boolean }>> {
  if (typeof fetch === "undefined") return fail("UNSUPPORTED", "fetch is not available. Use a token or file instead.");
  const start = performance.now();
  return withRetry(async () => {
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: bundle }),
      });
      const json: unknown = await res.json().catch(() => null);
      if (res.ok && isRecord(json) && json.ok === true && isStr(json.code, 100)) {
        log("relay-publish", enc.encode(JSON.stringify(bundle)).length, start);
        return { ok: true as const, data: { code: json.code, durable: json.durable === true }, bytes: 0 };
      }
      const msg = isRecord(json) && isRecord(json.error) && isStr(json.error.message, 300) ? json.error.message : `Relay answered ${res.status}`;
      return fail("RELAY_ERROR", msg, res.status >= 500);
    } catch {
      return fail("OFFLINE", "Relay is not reachable. Use a share token or file instead.", true);
    }
  });
}

export async function fetchFromRelay(code: string): Promise<AgentResult<Bundle>> {
  if (typeof fetch === "undefined") return fail("UNSUPPORTED", "fetch is not available. Use a token or file instead.");
  const start = performance.now();
  const clean = code.trim();
  if (!clean) return fail("BAD_CODE", "Enter the relay code.");
  return withRetry(async () => {
    try {
      const res = await fetch(`/api/relay?code=${encodeURIComponent(clean)}`);
      const json: unknown = await res.json().catch(() => null);
      if (res.ok && isRecord(json) && json.ok === true) {
        const payload = json.payload;
        if (typeof payload === "string") return parseBundleText(payload);
        return acceptBundle(payload, start);
      }
      if (res.status === 404) return fail("NOT_FOUND", "No lesson is waiting under that code. It may have expired.");
      return fail("RELAY_ERROR", `Relay answered ${res.status}`, res.status >= 500);
    } catch {
      return fail("OFFLINE", "Relay is not reachable. Use a share token or file instead.", true);
    }
  });
}

// ---------------------------------------------------------------------------
// P2PAgent
// ---------------------------------------------------------------------------

interface Link {
  transport: "broadcast" | "webrtc";
  remoteId?: string;
  send(msg: Msg, data?: Uint8Array): void;
  close(): void;
}

interface PeerState {
  peerId: string;
  link: Link;
  bundleIds: Set<string>;
  have: Map<string, string>;
  getTimes: number[];
}

interface Download {
  bundleId: string;
  only?: string;
  manifest?: BundleManifest;
  chunks: Array<Uint8Array | undefined>;
  received: number;
  bytes: number;
  inflight: Map<number, { peerId: string; at: number }>;
  resolve: (r: AgentResult<Bundle>) => void;
  startedAt: number;
  lastProgress: number;
  timer: ReturnType<typeof setInterval> | null;
  transport: Transport;
  finishing: boolean;
}

export interface P2PAgentOptions {
  /** Read a locally stored bundle (IndexedDB adapter). Required to seed. */
  getBundle?: (id: string) => Promise<Bundle | undefined>;
  /** Called once a downloaded bundle passed all verification. Persist it here. */
  onBundle?: (bundle: Bundle, transport: Transport) => Promise<void> | void;
  onProgress?: (p: P2PTransferProgress) => void;
  onPeers?: (peers: PeerInfo[]) => void;
  /** Called for every verified chunk received or served. Use it to record stats. */
  onBytes?: (dir: "sent" | "received", bytes: number, peerId: string) => void;
  /** Empty by default so LAN and hotspot pairing works with no internet. Add STUN for cross-network use. */
  iceServers?: RTCIceServer[];
  maxPeers?: number;
  chunkTimeoutMs?: number;
  manifestTimeoutMs?: number;
  maxGetsPerSecond?: number;
}

function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `p-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export class P2PAgent {
  readonly peerId = newId();
  private channel: BroadcastChannel | null = null;
  private peers = new Map<string, PeerState>();
  private blacklist = new Set<string>();
  private downloads = new Map<string, Download>();
  private advertised: string[] = [];
  private chunkCache = new Map<string, Uint8Array[] | null>();
  private rtc = new Set<RTCPeerConnection>();
  private pendingOffer: RTCPeerConnection | null = null;
  private listeners = new Set<(p: PeerInfo[]) => void>();
  private sent = 0;
  private received = 0;
  private closed = false;
  private lastTransport: Transport = "broadcast";
  private readonly maxPeers: number;
  private readonly chunkTimeout: number;
  private readonly manifestTimeout: number;
  private readonly maxGets: number;

  constructor(private readonly opts: P2PAgentOptions = {}) {
    this.maxPeers = opts.maxPeers ?? 5;
    this.chunkTimeout = opts.chunkTimeoutMs ?? 6000;
    this.manifestTimeout = opts.manifestTimeoutMs ?? 8000;
    this.maxGets = opts.maxGetsPerSecond ?? 300;
  }

  static support(): P2PSupport {
    return detectP2PSupport();
  }

  stats(): { bytesSent: number; bytesReceived: number; peers: number } {
    return { bytesSent: this.sent, bytesReceived: this.received, peers: this.peers.size };
  }

  /** Announce which bundles this device can serve. Safe to call repeatedly. */
  advertise(bundleIds: string[]): void {
    this.advertised = bundleIds.filter((b) => HEX64.test(b));
    this.broadcastHello(false);
    for (const p of this.peers.values()) p.link.send({ t: "hello", peerId: this.peerId, bundleIds: this.advertised, reply: true });
  }

  /** Start listening on BroadcastChannel. Returns false when the API is missing (use WebRTC, token or file). */
  serve(): boolean {
    if (this.closed) return false;
    if (this.channel) return true;
    if (typeof BroadcastChannel === "undefined") return false;
    try {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return false;
    }
    this.channel.onmessage = (ev: MessageEvent) => void this.onBroadcast(ev.data);
    this.broadcastHello(false);
    this.emitProgress({ status: "seeding" });
    return true;
  }

  async *discover(): AsyncIterable<PeerInfo> {
    const seen = new Set<string>();
    const queue: PeerInfo[] = [];
    let wake: (() => void) | null = null;
    const listener = (list: PeerInfo[]) => {
      for (const p of list) {
        if (!seen.has(p.peerId)) {
          seen.add(p.peerId);
          queue.push(p);
        }
      }
      wake?.();
    };
    this.listeners.add(listener);
    listener(this.peerInfos());
    try {
      while (!this.closed) {
        const next = queue.shift();
        if (next) yield next;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    } finally {
      this.listeners.delete(listener);
    }
  }

  /** Fetch from peers: manifest first, then only the chunks we lack. Never throws. */
  fetchBundle(bundleId: string, from?: string): Promise<AgentResult<Bundle>> {
    if (!HEX64.test(bundleId)) return Promise.resolve(fail("BAD_ID", "Bundle id must be a 64-character hex string."));
    if (this.downloads.has(bundleId)) return Promise.resolve(fail("BUSY", "Already downloading this lesson.", true));
    const support = detectP2PSupport();
    if (!support.broadcast && this.peers.size === 0) {
      return Promise.resolve(
        fail("NO_TRANSPORT", "Nearby sharing is not supported in this browser. Use a relay code, a share token or a file.")
      );
    }
    this.serve();
    return new Promise<AgentResult<Bundle>>((resolve) => {
      const d: Download = {
        bundleId,
        only: from,
        chunks: [],
        received: 0,
        bytes: 0,
        inflight: new Map(),
        resolve,
        startedAt: performance.now(),
        lastProgress: Date.now(),
        timer: null,
        transport: this.lastTransport,
        finishing: false,
      };
      this.downloads.set(bundleId, d);
      d.timer = setInterval(() => this.watchdog(d), 1000);
      this.emitProgress({ bundleId, status: "downloading" });
      for (const p of this.peers.values()) this.maybeWant(d, p);
      this.broadcastHello(false);
    });
  }

  cancel(bundleId: string): void {
    const d = this.downloads.get(bundleId);
    if (d) this.settle(d, fail("CANCELLED", "Transfer cancelled."));
  }

  close(): void {
    this.closed = true;
    for (const d of [...this.downloads.values()]) this.settle(d, fail("CLOSED", "Sharing stopped."));
    for (const p of this.peers.values()) p.link.close();
    for (const pc of this.rtc) pc.close();
    this.rtc.clear();
    this.peers.clear();
    this.channel?.close();
    this.channel = null;
    for (const l of this.listeners) l([]);
    this.opts.onPeers?.([]);
  }

  // ---- WebRTC manual signaling (copy/paste; no server) ---------------------

  /** Device A: create an offer code to send to device B. */
  async createWebRTCOffer(): Promise<AgentResult<{ code: string }>> {
    if (typeof RTCPeerConnection === "undefined") {
      return fail("NO_WEBRTC", "This browser has no WebRTC. Use a relay code, a share token or a file.");
    }
    try {
      this.pendingOffer?.close();
      const pc = this.newPeerConnection();
      const dc = pc.createDataChannel("offlinefirst", { ordered: true });
      this.wireChannel(dc, pc);
      await pc.setLocalDescription(await pc.createOffer());
      await this.iceComplete(pc);
      this.pendingOffer = pc;
      return { ok: true, data: { code: this.signalCode(pc) }, bytes: 0 };
    } catch (err) {
      return fail("WEBRTC_FAILED", `Could not create the offer: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  }

  /** Device B: paste A's offer code, get an answer code to send back. */
  async acceptWebRTCOffer(code: string): Promise<AgentResult<{ code: string }>> {
    if (typeof RTCPeerConnection === "undefined") {
      return fail("NO_WEBRTC", "This browser has no WebRTC. Use a relay code, a share token or a file.");
    }
    const sdp = this.readSignal(code, "offer");
    if (!sdp) return fail("BAD_CODE", "That is not a valid offer code. Copy it again in full.");
    try {
      const pc = this.newPeerConnection();
      pc.ondatachannel = (ev) => this.wireChannel(ev.channel, pc);
      await pc.setRemoteDescription({ type: "offer", sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await this.iceComplete(pc);
      return { ok: true, data: { code: this.signalCode(pc) }, bytes: 0 };
    } catch (err) {
      return fail("WEBRTC_FAILED", `Could not accept the offer: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  }

  /** Device A: paste B's answer code to finish the connection. */
  async completeWebRTCAnswer(code: string): Promise<AgentResult<{ connecting: true }>> {
    const pc = this.pendingOffer;
    if (!pc) return fail("NO_OFFER", "Create an offer first, then paste the answer.");
    const sdp = this.readSignal(code, "answer");
    if (!sdp) return fail("BAD_CODE", "That is not a valid answer code. Copy it again in full.");
    try {
      await pc.setRemoteDescription({ type: "answer", sdp });
      this.pendingOffer = null;
      return { ok: true, data: { connecting: true }, bytes: 0 };
    } catch (err) {
      return fail("WEBRTC_FAILED", `Could not use the answer: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  }

  private newPeerConnection(): RTCPeerConnection {
    if (this.rtc.size >= this.maxPeers) throw new Error("Too many connections");
    const pc = new RTCPeerConnection({ iceServers: this.opts.iceServers ?? [] });
    this.rtc.add(pc);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        this.emitProgress({ status: "error", error: "Direct connection failed. Try a relay code, a share token or a file." });
      }
      if (pc.connectionState === "closed" || pc.connectionState === "failed") this.rtc.delete(pc);
    };
    return pc;
  }

  private iceComplete(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
    if (pc.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        pc.removeEventListener("icegatheringstatechange", check);
        clearTimeout(t);
        resolve();
      };
      const check = () => pc.iceGatheringState === "complete" && done();
      const t = setTimeout(done, timeoutMs);
      pc.addEventListener("icegatheringstatechange", check);
    });
  }

  private signalCode(pc: RTCPeerConnection): string {
    const d = pc.localDescription;
    if (!d) throw new Error("No local description");
    return RTC_PREFIX + toBase64Url(enc.encode(JSON.stringify({ type: d.type, sdp: d.sdp })));
  }

  private readSignal(code: string, type: "offer" | "answer"): string | null {
    try {
      const clean = code.replace(/\s+/g, "");
      if (!clean.startsWith(RTC_PREFIX) || clean.length > 64 * 1024) return null;
      const o: unknown = JSON.parse(dec.decode(fromBase64Url(clean.slice(RTC_PREFIX.length))));
      return isRecord(o) && o.type === type && isStr(o.sdp, 60_000) ? o.sdp : null;
    } catch {
      return null;
    }
  }

  private wireChannel(dc: RTCDataChannel, pc: RTCPeerConnection): void {
    dc.binaryType = "arraybuffer";
    const link: Link = {
      transport: "webrtc",
      send: (msg, data) => {
        if (dc.readyState === "open") dc.send(encodeFrame(msg, data) as string);
      },
      close: () => {
        dc.close();
        pc.close();
      },
    };
    dc.onopen = () => {
      link.send({ t: "hello", peerId: this.peerId, bundleIds: this.advertised });
    };
    dc.onmessage = (ev: MessageEvent) => {
      const frame = decodeFrame(ev.data);
      if (frame) void this.handle(link, frame.msg, frame.data);
    };
    dc.onclose = () => this.dropLink(link);
  }

  // ---- BroadcastChannel ------------------------------------------------------

  private broadcastHello(reply: boolean): void {
    this.channel?.postMessage({ ns: NS, from: this.peerId, msg: { t: "hello", peerId: this.peerId, bundleIds: this.advertised, reply } });
  }

  private broadcastLink(remoteId: string): Link {
    return {
      transport: "broadcast",
      remoteId,
      send: (msg, data) => {
        // Copy so the structured clone owns its buffer and chunk views cannot alias cached memory.
        this.channel?.postMessage({ ns: NS, from: this.peerId, to: remoteId, msg, data: data ? data.slice() : undefined });
      },
      close: () => {},
    };
  }

  private async onBroadcast(raw: unknown): Promise<void> {
    if (!isRecord(raw) || raw.ns !== NS || !isStr(raw.from, 100) || raw.from === this.peerId) return;
    if (raw.to !== undefined && raw.to !== this.peerId) return;
    if (this.blacklist.has(raw.from)) return;
    const msg = parseMsg(raw.msg);
    if (!msg) return;
    let data: Uint8Array | undefined;
    if (raw.data instanceof Uint8Array) data = raw.data;
    else if (raw.data instanceof ArrayBuffer) data = new Uint8Array(raw.data);
    if (msg.t === "hello") {
      if (msg.peerId !== raw.from) return;
      const existing = this.peers.get(raw.from);
      await this.handle(existing?.link ?? this.broadcastLink(raw.from), msg, undefined, raw.from);
      return;
    }
    const peer = this.peers.get(raw.from);
    if (peer) await this.handle(peer.link, msg, data);
  }

  // ---- Message handling --------------------------------------------------------

  private async handle(link: Link, msg: Msg, data?: Uint8Array, remoteId?: string): Promise<void> {
    if (this.closed) return;
    if (msg.t === "hello") {
      if (this.blacklist.has(msg.peerId)) return;
      const known = this.peers.get(msg.peerId);
      if (!known && this.peers.size >= this.maxPeers) return;
      link.remoteId = remoteId ?? msg.peerId;
      const peer: PeerState = known ?? { peerId: msg.peerId, link, bundleIds: new Set(), have: new Map(), getTimes: [] };
      peer.bundleIds = new Set(msg.bundleIds);
      this.peers.set(peer.peerId, peer);
      if (!msg.reply) link.send({ t: "hello", peerId: this.peerId, bundleIds: this.advertised, reply: true });
      this.emitPeers();
      for (const d of this.downloads.values()) this.maybeWant(d, peer);
      return;
    }
    const peer = link.remoteId ? this.peers.get(link.remoteId) : undefined;
    if (!peer || this.blacklist.has(peer.peerId)) return;
    switch (msg.t) {
      case "want":
        return this.onWant(peer, msg.bundleId);
      case "get":
        return this.onGet(peer, msg.bundleId, msg.index);
      case "manifest":
        return this.onManifest(peer, msg.bundleId, msg.manifest);
      case "have": {
        peer.have.set(msg.bundleId, msg.bitmap);
        const d = this.downloads.get(msg.bundleId);
        if (d) this.pump(d);
        return;
      }
      case "chunk":
        return this.onChunk(peer, msg.bundleId, msg.index, data);
      case "reject": {
        if (msg.bundleId) {
          peer.have.delete(msg.bundleId);
          peer.bundleIds.delete(msg.bundleId);
          const d = this.downloads.get(msg.bundleId);
          if (d) {
            for (const [i, f] of d.inflight) if (f.peerId === peer.peerId) d.inflight.delete(i);
            this.pump(d);
          }
        }
        return;
      }
      case "done":
        return;
    }
  }

  private maybeWant(d: Download, p: PeerState): void {
    if (d.manifest && p.have.has(d.bundleId)) return;
    if (d.only && d.only !== p.peerId) return;
    if (p.bundleIds.has(d.bundleId)) p.link.send({ t: "want", bundleId: d.bundleId });
  }

  private async localChunks(bundleId: string): Promise<Uint8Array[] | null> {
    if (this.chunkCache.has(bundleId)) return this.chunkCache.get(bundleId) ?? null;
    const bundle = await this.opts.getBundle?.(bundleId);
    let result: Uint8Array[] | null = null;
    if (bundle && bundle.manifest.id === bundleId) {
      const packed = await chunkCanonicalPayload(bundle.lesson, bundle.diagrams);
      // Never serve a local copy that no longer matches its own manifest.
      if (packed.chunks.length === bundle.manifest.chunks.length && packed.chunks.every((c, i) => c === bundle.manifest.chunks[i])) {
        result = packed.chunkBuffers;
      }
    }
    this.chunkCache.set(bundleId, result);
    return result;
  }

  private async onWant(peer: PeerState, bundleId: string): Promise<void> {
    const bundle = await this.opts.getBundle?.(bundleId);
    const chunks = bundle ? await this.localChunks(bundleId) : null;
    if (!bundle || !chunks || JSON.stringify(bundle.manifest).length > MAX_MANIFEST_BYTES) {
      peer.link.send({ t: "reject", bundleId, reason: "not available" });
      return;
    }
    peer.link.send({ t: "manifest", bundleId, manifest: bundle.manifest });
    peer.link.send({ t: "have", bundleId, bitmap: "1".repeat(chunks.length) });
    this.emitProgress({ bundleId, status: "seeding", totalChunks: chunks.length });
  }

  private async onGet(peer: PeerState, bundleId: string, index: number): Promise<void> {
    const now = Date.now();
    peer.getTimes = peer.getTimes.filter((t) => now - t < 1000);
    if (peer.getTimes.length >= this.maxGets) {
      peer.link.send({ t: "reject", bundleId, reason: "rate limited" });
      return;
    }
    peer.getTimes.push(now);
    const chunks = await this.localChunks(bundleId);
    const chunk = chunks?.[index];
    if (!chunk) {
      peer.link.send({ t: "reject", bundleId, reason: "no such chunk" });
      return;
    }
    peer.link.send({ t: "chunk", bundleId, index }, chunk);
    this.sent += chunk.length;
    this.opts.onBytes?.("sent", chunk.length, peer.peerId);
    this.emitProgress({ bundleId, status: "seeding", bytesTransferred: this.sent, totalChunks: chunks?.length });
  }

  private async onManifest(peer: PeerState, bundleId: string, manifest: unknown): Promise<void> {
    const d = this.downloads.get(bundleId);
    if (!d || d.manifest) return;
    if (!isValidManifest(manifest) || manifest.id !== bundleId) return this.distrust(peer, "invalid manifest");
    const derived = await sha256Hex(canonicalJson({ ...manifest, id: "" }));
    if (derived !== manifest.id) return this.distrust(peer, "manifest id mismatch");
    if (d.manifest || !this.downloads.has(bundleId)) return;
    d.manifest = manifest;
    d.chunks = new Array<Uint8Array | undefined>(manifest.chunks.length).fill(undefined);
    d.transport = peer.link.transport;
    this.lastTransport = peer.link.transport;
    d.lastProgress = Date.now();
    this.emitProgress({ bundleId, status: "downloading", totalChunks: manifest.chunks.length });
    if (manifest.chunks.length === 0) return void this.finish(d);
    for (const p of this.peers.values()) this.maybeWant(d, p);
    this.pump(d);
  }

  private async onChunk(peer: PeerState, bundleId: string, index: number, data?: Uint8Array): Promise<void> {
    const d = this.downloads.get(bundleId);
    const flight = d?.inflight.get(index);
    // Unsolicited chunks (not requested from this peer) are ignored, not trusted.
    if (!d || !d.manifest || !flight || flight.peerId !== peer.peerId) return;
    if (!data || data.length === 0 || data.length > CHUNK_SIZE) return this.distrust(peer, "bad chunk size");
    const expected = d.manifest.chunks[index];
    if (!expected || (await sha256Hex(data)) !== expected) return this.distrust(peer, "chunk hash mismatch");
    if (d.chunks[index] || !this.downloads.has(bundleId)) return;
    d.chunks[index] = data.slice();
    d.inflight.delete(index);
    d.received++;
    d.bytes += data.length;
    d.lastProgress = Date.now();
    this.received += data.length;
    this.opts.onBytes?.("received", data.length, peer.peerId);
    this.emitProgress({ bundleId, status: "downloading", receivedChunks: d.received, bytesTransferred: d.bytes });
    if (d.received === d.chunks.length) await this.finish(d);
    else this.pump(d);
  }

  private async finish(d: Download): Promise<void> {
    if (d.finishing || !d.manifest) return;
    d.finishing = true;
    const manifest = d.manifest;
    try {
      const payload = new Uint8Array(manifest.totalBytes);
      let off = 0;
      for (const c of d.chunks) {
        if (!c || off + c.length > payload.length) throw new Error("size mismatch");
        payload.set(c, off);
        off += c.length;
      }
      if (off !== manifest.totalBytes) throw new Error("size mismatch");
      const parsed: unknown = JSON.parse(dec.decode(payload));
      if (!isRecord(parsed)) throw new Error("bad payload");
      const result = await acceptBundle({ manifest, lesson: parsed.lesson, diagrams: parsed.diagrams }, d.startedAt);
      if (!result.ok) return this.settle(d, result);
      await this.opts.onBundle?.(result.data, d.transport);
      for (const p of this.peers.values()) p.link.send({ t: "done", bundleId: d.bundleId });
      log("transfer-complete", d.bytes, d.startedAt);
      this.emitProgress({ bundleId: d.bundleId, status: "complete", receivedChunks: d.received, bytesTransferred: d.bytes });
      this.settle(d, { ok: true, data: result.data, bytes: d.bytes }, true);
    } catch {
      this.settle(d, fail("VERIFY_FAILED", "Downloaded data did not verify and was discarded.", true));
    }
  }

  private settle(d: Download, result: AgentResult<Bundle>, success = false): void {
    if (this.downloads.get(d.bundleId) !== d) return;
    this.downloads.delete(d.bundleId);
    if (d.timer) clearInterval(d.timer);
    if (!success && !result.ok) this.emitProgress({ bundleId: d.bundleId, status: "error", error: result.error.message });
    d.resolve(result);
  }

  private distrust(peer: PeerState, reason: string): void {
    console.warn(`[P2PAgent] dropping peer ${peer.peerId}: ${reason}`);
    this.blacklist.add(peer.peerId);
    this.peers.delete(peer.peerId);
    for (const d of this.downloads.values()) {
      for (const [i, f] of d.inflight) if (f.peerId === peer.peerId) d.inflight.delete(i);
      this.pump(d);
    }
    peer.link.close();
    this.emitPeers();
  }

  private dropLink(link: Link): void {
    if (!link.remoteId) return;
    this.peers.delete(link.remoteId);
    this.emitPeers();
  }

  /** Rarest-first scheduling over trusted peers, with a small request window. */
  private pump(d: Download): void {
    const m = d.manifest;
    if (!m || d.finishing) return;
    const candidates = [...this.peers.values()].filter((p) => (!d.only || d.only === p.peerId) && p.have.has(d.bundleId));
    if (candidates.length === 0) return;
    const window = Math.min(8, 4 * candidates.length);
    while (d.inflight.size < window) {
      let best = -1;
      let bestAvail = Infinity;
      for (let i = 0; i < m.chunks.length; i++) {
        if (d.chunks[i] || d.inflight.has(i)) continue;
        const avail = candidates.filter((p) => p.have.get(d.bundleId)?.[i] === "1").length;
        if (avail > 0 && avail < bestAvail) {
          best = i;
          bestAvail = avail;
        }
      }
      if (best < 0) break;
      const load = (p: PeerState) => [...d.inflight.values()].filter((f) => f.peerId === p.peerId).length;
      const holders = candidates.filter((p) => p.have.get(d.bundleId)?.[best] === "1").sort((a, b) => load(a) - load(b));
      const peer = holders[0];
      d.inflight.set(best, { peerId: peer.peerId, at: Date.now() });
      peer.link.send({ t: "get", bundleId: d.bundleId, index: best });
    }
  }

  private watchdog(d: Download): void {
    const now = Date.now();
    if (!d.manifest) {
      if (now - d.lastProgress > this.manifestTimeout) {
        this.settle(
          d,
          fail("NO_PEERS", "No nearby device has this lesson. Try a relay code, a share token or a file.", true)
        );
      }
      return;
    }
    for (const [i, f] of d.inflight) if (now - f.at > this.chunkTimeout) d.inflight.delete(i);
    if (now - d.lastProgress > this.chunkTimeout * 3) {
      this.settle(d, fail("STALLED", "The transfer stalled. Check the other device and try again.", true));
      return;
    }
    this.pump(d);
  }

  // ---- State out ---------------------------------------------------------------

  private peerInfos(): PeerInfo[] {
    return [...this.peers.values()].map((p) => ({ peerId: p.peerId, transport: p.link.transport, bundleIds: [...p.bundleIds] }));
  }

  private emitPeers(): void {
    const list = this.peerInfos();
    for (const l of this.listeners) l(list);
    this.opts.onPeers?.(list);
    this.emitProgress({});
  }

  private emitProgress(patch: Partial<P2PTransferProgress>): void {
    if (!this.opts.onProgress) return;
    const d = patch.bundleId ? this.downloads.get(patch.bundleId) : [...this.downloads.values()][0];
    const bundleId = patch.bundleId ?? d?.bundleId ?? "";
    this.opts.onProgress({
      bundleId,
      shareCode: bundleId.slice(0, 8),
      receivedChunks: d?.received ?? 0,
      totalChunks: d?.manifest?.chunks.length ?? 0,
      bytesTransferred: d?.bytes ?? this.sent,
      peersConnected: this.peers.size,
      transport: d?.transport ?? this.lastTransport,
      status: d ? "downloading" : this.channel || this.peers.size ? "seeding" : "idle",
      ...patch,
    });
  }
}
