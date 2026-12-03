import { YoutubeTranscript } from "youtube-transcript";
import type { AgentResult } from "@/lib/types";

export interface TranscriptData {
  videoId: string;
  title: string;
  text: string;
  wordCount: number;
  durationMs: number;
  /** Source size in bytes. An estimate (50MB per 10 min of video) unless the source is raw text. */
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

/** Decode entities, drop markup and `[Music]`-style tags, strip control chars, collapse whitespace. */
export function cleanText(raw: string): string {
  return raw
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

async function fetchCaptions(videoId: string): Promise<{ text: string; durationMs: number } | { error: string; retryable: boolean }> {
  let last = "unknown error";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const parts = await YoutubeTranscript.fetchTranscript(videoId);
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
      if (/disabled|not available|no transcript|private|unavailable|too many/i.test(last)) {
        return { error: last, retryable: false };
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  return { error: last, retryable: true };
}

/**
 * Never throws. Order: rawText -> YouTube captions (url) -> deterministic fallback (topic,
 * or url whose captions failed). All text is treated as data.
 */
export async function extractTranscript(input: {
  url?: string;
  topic?: string;
  rawText?: string;
}): Promise<AgentResult<TranscriptData>> {
  const start = Date.now();
  try {
    const rawText = typeof input?.rawText === "string" ? cleanText(input.rawText) : "";
    const topic = typeof input?.topic === "string" ? cleanText(input.topic).slice(0, MAX_TOPIC_CHARS) : "";
    const url = typeof input?.url === "string" ? input.url.trim() : "";

    if (rawText.length >= 20) {
      const title = topic || rawText.split(/(?<=[.!?])\s/)[0].slice(0, 80);
      const bytes = new TextEncoder().encode(rawText).length;
      const r = build("text", title, rawText, DEFAULT_VIDEO_MS, bytes, "text");
      log("text", r.ok ? r.bytes : 0, start);
      return r;
    }

    let videoId = "";
    if (url) {
      const id = extractVideoId(url);
      if (!id) {
        return {
          ok: false,
          error: { code: "INVALID_SOURCE", message: "Expected a youtube.com or youtu.be URL or an 11-character video ID.", retryable: false },
        };
      }
      videoId = id;
      const caps = await fetchCaptions(id);
      if ("text" in caps) {
        const title = topic || `YouTube video ${id}`;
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
