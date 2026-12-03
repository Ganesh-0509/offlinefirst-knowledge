import { YoutubeTranscript } from "youtube-transcript";
import type { AgentResult } from "@/lib/types";

export interface TranscriptData {
  videoId: string;
  title: string;
  text: string;
  wordCount: number;
  durationMs: number;
  /** Source size in bytes. An estimate (50MB per 10 min of video; a flat 50MB video-equivalent for Wikipedia) unless the source is raw text. */
  originalBytes: number;
  source: "youtube" | "wikipedia" | "text" | "fallback";
}

const MAX_TEXT_CHARS = 200_000;
const MAX_TOPIC_CHARS = 120;
const BYTES_PER_MS_VIDEO = (50 * 1024 * 1024) / (10 * 60 * 1000);
const DEFAULT_VIDEO_MS = 10 * 60 * 1000;
const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"]);
const ID_RE = /^[\w-]{11}$/;

function log(event: string, bytes: number, start: number): void {
  console.log(JSON.stringify({ agent: "TranscriptAgent", event, bytes, ms: Date.now() - start }));
}

/** Accepts youtube.com / youtu.be URLs or a bare 11-character ID. Other hosts return null. */
export function extractVideoId(url: string): string | null {
  if (typeof url !== "string") return null;
  const input = url.trim();
  if (ID_RE.test(input)) return input;
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!YT_HOSTS.has(host)) return null;
  let id: string | null = null;
  if (host.endsWith("youtu.be")) {
    id = u.pathname.split("/")[1] ?? null;
  } else if (u.pathname === "/watch") {
    id = u.searchParams.get("v");
  } else {
    id = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/)?.[1] ?? null;
  }
  return id && ID_RE.test(id) ? id : null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Remove MediaWiki TeX blocks such as `{\displaystyle x^{2}}` or `{\ce H2O}`, matching nested braces. */
export function stripTexBlocks(raw: string): string {
  const START = /\{\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle|ce|mathrm|mathbf|mathit|mathcal|frac|begin)\b/;
  let s = raw;
  for (let guard = 0; guard < 5000; guard++) {
    const m = START.exec(s);
    if (!m) break;
    let depth = 0;
    let end = -1;
    for (let i = m.index; i < s.length; i++) {
      const ch = s[i];
      if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        end = i;
        break;
      }
    }
    // Unbalanced block: drop just the opening marker so the loop terminates.
    s = end === -1 ? s.slice(0, m.index) + " " + s.slice(m.index + m[0].length) : s.slice(0, m.index) + " " + s.slice(end + 1);
  }
  return s;
}

/** Decode entities, drop markup, TeX blocks and `[Music]`-style tags, strip control chars, collapse whitespace. */
export function cleanText(raw: string): string {
  return stripTexBlocks(raw)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/<[^>]*>/g, " ")
    .replace(/\[[^\]]{0,40}\]/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  return text ? text.split(/\s+/).length : 0;
}

function build(
  videoId: string,
  title: string,
  text: string,
  durationMs: number,
  originalBytes: number,
  source: TranscriptData["source"],
): AgentResult<TranscriptData> {
  const clipped = text.slice(0, MAX_TEXT_CHARS);
  const data: TranscriptData = {
    videoId,
    title,
    text: clipped,
    wordCount: countWords(clipped),
    durationMs,
    originalBytes,
    source,
  };
  return { ok: true, data, bytes: new TextEncoder().encode(clipped).length };
}

/** Deterministic study text for a topic. Generic scaffolding, no factual claims about the topic. */
function fallbackTranscript(topic: string): string {
  const t = topic;
  return [
    `Today we are going to study ${t}. By the end you should be able to describe ${t} in your own words and use it to solve simple problems.`,
    `First, let us define ${t}. ${t} is a topic with a few core ideas, and each core idea builds on the one before it. Start with the vocabulary, because clear terms make the rest easier.`,
    `The first key idea of ${t} is that it has parts, and those parts relate to each other in predictable ways. Naming the parts helps us see the structure.`,
    `The second key idea of ${t} is that it works as a process. There is a starting point, a sequence of steps, and a result. Following the steps in order avoids most mistakes.`,
    `Let us work through an example. Pick a small, concrete case of ${t}. Write down what is given, write down what you want to find, and then apply the steps one at a time, checking each result.`,
    `A common mistake with ${t} is skipping the definition and jumping to the steps. Another is mixing up two similar terms. When you are unsure, return to the definition and test it on a small example.`,
    `${t} connects to other topics you already know. Look for patterns that repeat, and ask what changes and what stays the same when you vary the example.`,
    `To practice ${t}, explain it to a friend, create your own example, and then solve it without notes. Teaching is one of the best ways to find gaps in understanding.`,
    `To summarize, ${t} has defined parts, follows a sequence of steps, and connects to related ideas. Review the definitions, redo the example, and try new cases.`,
  ].join(" ");
}

// ---------- Wikipedia ----------
const WIKI_HOST_RE = /^(?:[a-z]{2,3}(?:-[a-z]+)?)\.(?:m\.)?wikipedia\.org$/;
const WIKI_MAX_CHARS = 12_000;
const WIKI_VIDEO_EQUIVALENT_BYTES = 50 * 1024 * 1024;
const WIKI_USER_AGENT = "OfflineFirstKnowledge/0.1 (educational offline lesson generator; https://github.com/Ganesh-0509/offlinefirst-knowledge)";
const WIKI_NOISE_SECTIONS = /^(see also|references|external links|further reading|notes|footnotes|bibliography|sources|citations|gallery|navigation menu)$/i;

export interface WikipediaRef {
  lang: string;
  title: string;
}

/** Returns the language and page title for an `https://<lang>.wikipedia.org/wiki/<Title>` URL. Other hosts return null. */
export function parseWikipediaUrl(url: string): WikipediaRef | null {
  if (typeof url !== "string") return null;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!WIKI_HOST_RE.test(host)) return null;
  const lang = host.split(".")[0];
  let title = "";
  if (u.pathname.startsWith("/wiki/")) {
    try {
      title = decodeURIComponent(u.pathname.slice(6));
    } catch {
      return null;
    }
  } else if (u.pathname === "/w/index.php") {
    title = u.searchParams.get("title") ?? "";
  }
  title = title.replace(/_/g, " ").trim().slice(0, 200);
  return title ? { lang, title } : null;
}

/** Drop noise sections (See also, References, ...) from MediaWiki plain-text extracts and turn headings into sentences. */
export function stripWikipediaNoise(extract: string): string {
  const lines = stripTexBlocks(extract).replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const h = line.match(/^\s*(={2,6})\s*(.+?)\s*\1\s*$/);
    if (h) {
      skipping = WIKI_NOISE_SECTIONS.test(h[2]);
      if (!skipping) out.push(`${h[2]}.`);
      continue;
    }
    if (!skipping) out.push(line);
  }
  return out.join("\n");
}

function capAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > max * 0.5 ? cut.slice(0, end + 1) : cut;
}

type WikiOk = { title: string; text: string; lang: string };
type WikiErr = { error: string; code: "NO_TRANSCRIPT" | "NETWORK_ERROR"; retryable: boolean };

async function fetchWikipedia(ref: WikipediaRef): Promise<WikiOk | WikiErr> {
  const api =
    `https://${ref.lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exlimit=1&redirects=1` +
    `&format=json&formatversion=2&titles=${encodeURIComponent(ref.title)}`;
  let last = "unknown error";
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10_000);
    try {
      const res = await fetch(api, { headers: { "user-agent": WIKI_USER_AGENT, accept: "application/json" }, signal: ctl.signal });
      if (res.status === 429 || res.status >= 500) {
        last = `Wikipedia returned HTTP ${res.status}.`;
      } else if (!res.ok) {
        return { error: `Wikipedia returned HTTP ${res.status}.`, code: "NETWORK_ERROR", retryable: false };
      } else {
        const json = (await res.json()) as { query?: { pages?: Array<{ title?: string; missing?: boolean; invalid?: boolean; extract?: string }> } };
        const page = json?.query?.pages?.[0];
        if (!page || page.missing || page.invalid || typeof page.extract !== "string") {
          return { error: `No Wikipedia article found for "${ref.title}".`, code: "NO_TRANSCRIPT", retryable: false };
        }
        const text = cleanText(stripWikipediaNoise(page.extract).replace(/\n+/g, " "));
        if (text.length < 40) {
          return { error: `The Wikipedia article "${page.title ?? ref.title}" has no usable text.`, code: "NO_TRANSCRIPT", retryable: false };
        }
        return { title: typeof page.title === "string" ? page.title : ref.title, text: capAtSentence(text, WIKI_MAX_CHARS), lang: ref.lang };
      }
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    } finally {
      clearTimeout(timer);
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
  }
  return { error: `Could not reach Wikipedia: ${last}`, code: "NETWORK_ERROR", retryable: true };
}
// ---------- YouTube captions ----------
type Captions = { text: string; durationMs: number; title?: string };
type CaptionsErr = { error: string; retryable: boolean };

const ANDROID_CLIENT_VERSION = "20.10.38";
const ANDROID_UA = `com.google.android.youtube/${ANDROID_CLIENT_VERSION} (Linux; U; Android 11) gzip`;

async function fetchWithTimeout(url: string, init: RequestInit, ms = 10_000): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

/** English manual track first, then English auto-generated (asr), then any English variant, then the first track. */
export function pickCaptionTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  const usable = tracks.filter((t) => typeof t?.baseUrl === "string" && t.baseUrl.startsWith("https://"));
  if (usable.length === 0) return null;
  const lang = (t: CaptionTrack): string => (t.languageCode ?? "").toLowerCase();
  return (
    usable.find((t) => lang(t) === "en" && t.kind !== "asr") ??
    usable.find((t) => lang(t) === "en") ??
    usable.find((t) => lang(t).startsWith("en")) ??
    usable[0]
  );
}

/** Concatenate `events[].segs[].utf8` from a json3 caption document. */
export function parseJson3Captions(json: unknown): { text: string; endMs: number } {
  const events = (json as { events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }> } | null)?.events;
  if (!Array.isArray(events)) return { text: "", endMs: 0 };
  const parts: string[] = [];
  let endMs = 0;
  for (const ev of events) {
    if (!Array.isArray(ev?.segs)) continue;
    const line = ev.segs.map((s) => (typeof s?.utf8 === "string" ? s.utf8 : "")).join("");
    if (line.trim()) parts.push(line.replace(/\n/g, " "));
    endMs = Math.max(endMs, (ev.tStartMs ?? 0) + (ev.dDurationMs ?? 0));
  }
  return { text: cleanText(parts.join(" ")), endMs };
}

/** Real captions, title and duration through the YouTube Android InnerTube player endpoint. */
async function fetchInnerTubeCaptions(videoId: string): Promise<Captions | CaptionsErr> {
  try {
    const res = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": ANDROID_UA, "x-youtube-client-name": "3", "x-youtube-client-version": ANDROID_CLIENT_VERSION },
      body: JSON.stringify({
        context: { client: { clientName: "ANDROID", clientVersion: ANDROID_CLIENT_VERSION, androidSdkVersion: 30, hl: "en", gl: "US" } },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    if (!res.ok) return { error: `YouTube player returned HTTP ${res.status}.`, retryable: res.status === 429 || res.status >= 500 };
    const json = (await res.json()) as {
      videoDetails?: { title?: string; lengthSeconds?: string | number };
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
      playabilityStatus?: { status?: string; reason?: string };
    };
    const tracks = json?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    const track = Array.isArray(tracks) ? pickCaptionTrack(tracks) : null;
    if (!track?.baseUrl) {
      const why = json?.playabilityStatus?.reason ?? "no caption tracks";
      return { error: `Captions not available (${why}).`, retryable: false };
    }
    const capUrl = new URL(track.baseUrl);
    if (!/(^|\.)youtube\.com$/.test(capUrl.hostname)) return { error: "Unexpected caption host.", retryable: false };
    capUrl.searchParams.set("fmt", "json3");
    const capRes = await fetchWithTimeout(capUrl.toString(), { headers: { "user-agent": ANDROID_UA } });
    if (!capRes.ok) return { error: `Caption download returned HTTP ${capRes.status}.`, retryable: capRes.status >= 500 };
    const parsed = parseJson3Captions(await capRes.json());
    if (!parsed.text) return { error: "Transcript was empty.", retryable: false };
    const lengthMs = Number(json?.videoDetails?.lengthSeconds) * 1000;
    const durationMs = Number.isFinite(lengthMs) && lengthMs > 0 ? Math.round(lengthMs) : parsed.endMs > 0 ? parsed.endMs : DEFAULT_VIDEO_MS;
    const title = typeof json?.videoDetails?.title === "string" ? cleanText(json.videoDetails.title).slice(0, 200) : "";
    return { text: parsed.text, durationMs, title: title || undefined };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), retryable: true };
  }
}

async function fetchLibraryCaptions(videoId: string, lang?: string): Promise<Captions | CaptionsErr> {
  let last = "unknown error";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parts = await YoutubeTranscript.fetchTranscript(videoId, lang ? { lang } : undefined);
      const text = cleanText(parts.map((p) => p.text).join(" "));
      if (!text) return { error: "Transcript was empty.", retryable: false };
      // Library versions report offset/duration in either ms or s; normalize heuristically.
      const last_ = parts[parts.length - 1];
      const end = (last_?.offset ?? 0) + (last_?.duration ?? 0);
      const durationMs = end > 0 ? (end < 36_000 ? end * 1000 : end) : DEFAULT_VIDEO_MS;
      return { text, durationMs: Math.round(durationMs) };
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
      // Missing or disabled captions will not change on retry.
      if (/disabled|not available|no transcript|private|unavailable|too many/i.test(last)) return { error: last, retryable: false };
      if (attempt < 1) await new Promise((r) => setTimeout(r, 500));
    }
  }
  return { error: last, retryable: true };
}

/** English library fetch, then the Android InnerTube fetcher, then the library with its default language. */
/** Real title and length for a video, used to enrich captions that came from the library. Never throws. */
async function fetchVideoMeta(videoId: string): Promise<{ title?: string; durationMs?: number }> {
  try {
    const res = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": ANDROID_UA },
      body: JSON.stringify({ context: { client: { clientName: "ANDROID", clientVersion: ANDROID_CLIENT_VERSION, androidSdkVersion: 30, hl: "en", gl: "US" } }, videoId }),
    }, 6000);
    if (!res.ok) return {};
    const j = (await res.json()) as { videoDetails?: { title?: string; lengthSeconds?: string | number } };
    const ms = Number(j?.videoDetails?.lengthSeconds) * 1000;
    const title = typeof j?.videoDetails?.title === "string" ? cleanText(j.videoDetails.title).slice(0, 200) : "";
    return { title: title || undefined, durationMs: Number.isFinite(ms) && ms > 0 ? Math.round(ms) : undefined };
  } catch {
    return {};
  }
}

async function fetchCaptions(videoId: string): Promise<Captions | CaptionsErr> {
  const en = await fetchLibraryCaptions(videoId, "en");
  if ("text" in en) {
    const meta = await fetchVideoMeta(videoId);
    return { ...en, title: meta.title, durationMs: meta.durationMs ?? en.durationMs };
  }
  const inner = await fetchInnerTubeCaptions(videoId);
  if ("text" in inner) return inner;
  const any = await fetchLibraryCaptions(videoId);
  if ("text" in any) {
    const meta = await fetchVideoMeta(videoId);
    return { ...any, title: meta.title, durationMs: meta.durationMs ?? any.durationMs };
  }
  return { error: any.error || inner.error || en.error, retryable: en.retryable || inner.retryable || any.retryable };
}

/** Find the real Wikipedia article for a topic: exact title first, then MediaWiki search (top hit). */
async function fetchWikipediaForTopic(topic: string): Promise<WikiOk | WikiErr> {
  const exact = await fetchWikipedia({ lang: "en", title: topic });
  if ("text" in exact || exact.code !== "NO_TRANSCRIPT") return exact;
  try {
    const api =
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&formatversion=2` +
      `&srsearch=${encodeURIComponent(topic)}`;
    const res = await fetchWithTimeout(api, { headers: { "user-agent": WIKI_USER_AGENT, accept: "application/json" } });
    if (!res.ok) return { error: `Wikipedia search returned HTTP ${res.status}.`, code: "NETWORK_ERROR", retryable: res.status >= 500 };
    const json = (await res.json()) as { query?: { search?: Array<{ title?: string }> } };
    const hit = json?.query?.search?.[0]?.title;
    if (typeof hit !== "string" || !hit) return { error: `No Wikipedia article found for "${topic}".`, code: "NO_TRANSCRIPT", retryable: false };
    return await fetchWikipedia({ lang: "en", title: hit });
  } catch (e) {
    return { error: `Could not reach Wikipedia: ${e instanceof Error ? e.message : String(e)}`, code: "NETWORK_ERROR", retryable: true };
  }
}
/**
 * Never throws. Order: rawText -> YouTube captions (url) -> deterministic fallback (topic,
 * or url whose captions failed). All text is treated as data.
 */
export async function extractTranscript(input: {
  url?: string;
  topic?: string;
  rawText?: string;
  wikipediaTitle?: string;
  sourceKind?: string;
}): Promise<AgentResult<TranscriptData>> {
  const start = Date.now();
  try {
    const rawText = typeof input?.rawText === "string" ? cleanText(input.rawText) : "";
    const topic = typeof input?.topic === "string" ? cleanText(input.topic).slice(0, MAX_TOPIC_CHARS) : "";
    const url = typeof input?.url === "string" ? input.url.trim() : "";
    const wikiTitle = typeof input?.wikipediaTitle === "string" ? cleanText(input.wikipediaTitle).slice(0, 200) : "";
    const wantsWiki = input?.sourceKind === "wikipedia";
    const wikiRef: WikipediaRef | null = wikiTitle
      ? { lang: "en", title: wikiTitle }
      : url
        ? parseWikipediaUrl(url)
        : wantsWiki && topic
          ? { lang: "en", title: topic }
          : null;

    if (rawText.length >= 20) {
      const title = topic || rawText.split(/(?<=[.!?])\s/)[0].slice(0, 80);
      const bytes = new TextEncoder().encode(rawText).length;
      const r = build("text", title, rawText, DEFAULT_VIDEO_MS, bytes, "text");
      log("text", r.ok ? r.bytes : 0, start);
      return r;
    }

    if (wikiRef) {
      const w = await fetchWikipedia(wikiRef);
      if ("text" in w) {
        const r = build(`wikipedia:${w.title}`, w.title, w.text, DEFAULT_VIDEO_MS, WIKI_VIDEO_EQUIVALENT_BYTES, "wikipedia");
        log("wikipedia", r.ok ? r.bytes : 0, start);
        return r;
      }
      log(`wikipedia-failed:${w.error.slice(0, 60)}`, 0, start);
      if (!topic || topic === wikiRef.title) {
        return { ok: false, error: { code: w.code, message: `${w.error} Paste the text instead.`, retryable: w.retryable } };
      }
      const r = build("fallback", topic, fallbackTranscript(topic), DEFAULT_VIDEO_MS, Math.round(DEFAULT_VIDEO_MS * BYTES_PER_MS_VIDEO), "fallback");
      log("fallback", r.ok ? r.bytes : 0, start);
      return r;
    }
    let videoId = "";
    if (url) {
      const id = extractVideoId(url);
      if (!id) {
        return {
          ok: false,
          error: { code: "INVALID_SOURCE", message: "Expected a youtube.com, youtu.be or wikipedia.org URL, or an 11-character video ID.", retryable: false },
        };
      }
      videoId = id;
      const caps = await fetchCaptions(id);
      if ("text" in caps) {
        const title = topic || caps.title || `YouTube video ${id}`;
        const r = build(id, title, caps.text, caps.durationMs, Math.round(caps.durationMs * BYTES_PER_MS_VIDEO), "youtube");
        log("youtube", r.ok ? r.bytes : 0, start);
        return r;
      }
      log(`captions-failed:${caps.error.slice(0, 60)}`, 0, start);
      if (!topic) {
        // Captions are the only content we have for this URL; do not fabricate a lesson about a video we never read.
        return {
          ok: false,
          error: {
            code: "NO_TRANSCRIPT",
            message: "No transcript is available for this video. Provide a topic or paste the text instead.",
            retryable: caps.retryable,
          },
        };
      }
    }

    if (topic) {
      // Real encyclopedic content first (including when a YouTube URL failed and a fallback topic was supplied).
      const w = await fetchWikipediaForTopic(topic);
      if ("text" in w) {
        const r = build(`wikipedia:${w.title}`, w.title, w.text, DEFAULT_VIDEO_MS, WIKI_VIDEO_EQUIVALENT_BYTES, "wikipedia");
        log("wikipedia-topic", r.ok ? r.bytes : 0, start);
        return r;
      }
      log(`wikipedia-topic-failed:${w.error.slice(0, 60)}`, 0, start);
    }

    if (topic) {
      // Offline scaffold: generic study prompts, not facts about the topic. Marked source "fallback".
      const r = build(
        videoId || "fallback",
        topic,
        fallbackTranscript(topic),
        DEFAULT_VIDEO_MS,
        Math.round(DEFAULT_VIDEO_MS * BYTES_PER_MS_VIDEO),
        "fallback",
      );
      log("fallback", r.ok ? r.bytes : 0, start);
      return r;
    }

    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Provide a YouTube url, a topic, or rawText (at least 20 characters).", retryable: false },
    };
  } catch (e) {
    return {
      ok: false,
      error: { code: "INTERNAL", message: e instanceof Error ? e.message : "Unexpected error.", retryable: false },
    };
  }
}
