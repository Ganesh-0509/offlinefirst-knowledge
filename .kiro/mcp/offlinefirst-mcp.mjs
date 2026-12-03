#!/usr/bin/env node
// OfflineFirst Knowledge MCP server.
// Zero dependencies. stdio transport, newline-delimited JSON-RPC 2.0.
import { gzipSync } from "node:zlib";
import { createInterface } from "node:readline";

const SERVER_INFO = { name: "offlinefirst-mcp", version: "0.1.0" };
const PROTOCOL_VERSION = "2024-11-05";

// ---------- helpers ----------
const decodeEntities = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

const escapeXml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function parseVideoId(input) {
  if (/^[\w-]{11}$/.test(input)) return input;
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtu.be") return url.pathname.slice(1).split("/")[0] || null;
  if (host === "youtube.com") {
    if (url.searchParams.get("v")) return url.searchParams.get("v");
    const m = url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/);
    if (m) return m[1];
  }
  return null;
}

function splitSentences(text) {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function fail(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

function ok(obj) {
  return { content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] };
}

// ---------- tools ----------
const WIKI_HOST_RE = /^([a-z]{2,3}(?:-[a-z]+)?)\.(?:m\.)?wikipedia\.org$/;
const WIKI_NOISE = /^(see also|references|external links|further reading|notes|footnotes|bibliography|sources|citations|gallery)$/i;
const WIKI_VIDEO_EQUIVALENT_BYTES = 52428800;

function parseWikipediaUrl(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  const m = WIKI_HOST_RE.exec(u.hostname.toLowerCase());
  if (!m || !["http:", "https:"].includes(u.protocol) || !u.pathname.startsWith("/wiki/")) return null;
  try {
    const title = decodeURIComponent(u.pathname.slice(6)).replace(/_/g, " ").trim();
    return title ? { lang: m[1], title: title.slice(0, 200) } : null;
  } catch {
    return null;
  }
}

async function extractWikipedia({ lang, title }) {
  const api =
    `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exlimit=1&redirects=1` +
    `&format=json&formatversion=2&titles=${encodeURIComponent(title)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(api, {
      headers: { "user-agent": "OfflineFirstKnowledge/0.1 (educational offline lesson generator)", accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return fail(`NETWORK_ERROR: Wikipedia returned HTTP ${res.status}.`);
    const page = (await res.json())?.query?.pages?.[0];
    if (!page || page.missing || page.invalid || typeof page.extract !== "string")
      return fail(`NO_TRANSCRIPT: no Wikipedia article found for "${title}".`);
    let skipping = false;
    const kept = [];
    for (const line of page.extract.replace(/\r/g, "").split("\n")) {
      const h = line.match(/^\s*(={2,6})\s*(.+?)\s*\1\s*$/);
      if (h) {
        skipping = WIKI_NOISE.test(h[2]);
        if (!skipping) kept.push(`${h[2]}.`);
      } else if (!skipping) kept.push(line);
    }
    let text = kept.join(" ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (text.length > 12000) {
      const cut = text.slice(0, 12000);
      const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
      text = end > 6000 ? cut.slice(0, end + 1) : cut;
    }
    if (text.length < 40) return fail("NO_TRANSCRIPT: the Wikipedia article has no usable text.");
    return ok({
      source: "wikipedia",
      title: page.title ?? title,
      language: lang,
      originalBytes: WIKI_VIDEO_EQUIVALENT_BYTES,
      bytes: Buffer.byteLength(text),
      text,
    });
  } catch (e) {
    return fail(`NETWORK_ERROR: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

async function extractTranscript({ url, wikipediaTitle, lang = "en" }) {
  if (typeof wikipediaTitle === "string" && wikipediaTitle.trim()) {
    const l = typeof lang === "string" && /^[a-z]{2,3}(-[a-z]+)?$/.test(lang) ? lang : "en";
    return extractWikipedia({ lang: l, title: wikipediaTitle.trim().slice(0, 200) });
  }
  if (typeof url !== "string" || !url) return fail("`url` or `wikipediaTitle` is required.");
  const wiki = parseWikipediaUrl(url);
  if (wiki) return extractWikipedia(wiki);
  const id = parseVideoId(url);
  if (!id) return fail("INVALID_SOURCE: expected a youtube.com, youtu.be or wikipedia.org URL, or an 11-character video id.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const page = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      headers: { "accept-language": `${lang},en;q=0.8`, "user-agent": "Mozilla/5.0" },
      signal: controller.signal,
    });
    const html = await page.text();
    const m = html.match(/"captionTracks":(\[.*?\])/);
    if (!m) return fail("NO_TRANSCRIPT: no captions found for this video. Paste the text manually or use Wikipedia.");
    const tracks = JSON.parse(m[1]);
    const track = tracks.find((t) => t.languageCode === lang) || tracks[0];
    const xml = await (await fetch(track.baseUrl, { signal: controller.signal })).text();
    const segments = [...xml.matchAll(/<text start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g)].map((x) => ({
      startSec: Number(x[1]),
      text: decodeEntities(x[2]).replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim(),
    })).filter((s) => s.text);
    const text = segments.map((s) => s.text).join(" ");
    if (!text) return fail("NO_TRANSCRIPT: transcript was empty.");
    return ok({ videoId: id, language: track.languageCode, segments: segments.length, bytes: Buffer.byteLength(text), text });
  } catch (e) {
    return fail(`NETWORK_ERROR: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

function generateLessonOutline({ text, title = "Untitled Lesson", sections = 4 }) {
  if (typeof text !== "string" || text.trim().length < 20) return fail("`text` must be a string of at least 20 characters.");
  const n = Math.min(Math.max(Math.floor(Number(sections)) || 4, 1), 10);
  const sentences = splitSentences(text);
  const per = Math.max(1, Math.ceil(sentences.length / n));
  const out = [];
  for (let i = 0; i < sentences.length; i += per) {
    const chunk = sentences.slice(i, i + per);
    const words = chunk.join(" ").toLowerCase().match(/[a-z]{5,}/g) || [];
    const freq = new Map();
    for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w);
    out.push({
      id: `s${out.length + 1}`,
      heading: top.length ? top.map((w) => w[0].toUpperCase() + w.slice(1)).join(", ") : `Part ${out.length + 1}`,
      keyPoints: chunk.slice(0, 3),
    });
  }
  return ok({
    title,
    reviewStatus: "unreviewed",
    objectives: out.slice(0, 5).map((s) => `Understand: ${s.heading}`),
    sections: out,
    practice: out.slice(0, 3).map((s) => ({ question: `Explain in your own words: ${s.heading}`, answer: s.keyPoints[0] || "" })),
    note: "Deterministic outline (no AI). Use LessonAgent for full lessons.",
  });
}

function generateSvgDiagram({ title, labels, type = "flow" }) {
  if (typeof title !== "string" || !title.trim()) return fail("`title` is required.");
  if (!Array.isArray(labels) || labels.length < 1 || labels.length > 8 || !labels.every((l) => typeof l === "string"))
    return fail("`labels` must be an array of 1-8 strings.");
  if (!["flow", "concept", "bar"].includes(type)) return fail("`type` must be 'flow', 'concept' or 'bar'.");
  const W = 400;
  const H = 240;
  let body = "";
  if (type === "concept") {
    const items = labels.slice(0, 6);
    const cx = W / 2;
    const cy = 130;
    body += `<rect x="${cx - 60}" y="${cy - 25}" width="120" height="50" rx="10" fill="#0369a1"/>`;
    body += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="bold" fill="#fff">${escapeXml(title.slice(0, 16))}</text>`;
    items.forEach((l, i) => {
      const a = (2 * Math.PI * i) / items.length - Math.PI / 2;
      const x = Math.round(cx + 140 * Math.cos(a));
      const y = Math.round(cy + 75 * Math.sin(a));
      body += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#94a3b8"/>`;
      body += `<rect x="${x - 40}" y="${y - 13}" width="80" height="26" rx="6" fill="#e0f2fe" stroke="#0369a1"/>`;
      body += `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10" fill="#0c4a6e">${escapeXml(l.slice(0, 12))}</text>`;
    });
  } else if (type === "flow") {
    const bw = Math.floor((W - 20) / labels.length) - 10;
    labels.forEach((l, i) => {
      const x = 10 + i * (bw + 10);
      body += `<rect x="${x}" y="90" width="${bw}" height="50" rx="6" fill="#e0f2fe" stroke="#0369a1"/>`;
      body += `<text x="${x + bw / 2}" y="120" text-anchor="middle" font-size="11" fill="#0c4a6e">${escapeXml(l.slice(0, 14))}</text>`;
      if (i < labels.length - 1) body += `<path d="M${x + bw} 115h10" stroke="#0369a1" marker-end="url(#a)"/>`;
    });
  } else {
    const bw = Math.floor((W - 40) / labels.length) - 8;
    labels.forEach((l, i) => {
      const h = 40 + ((i * 37) % 120);
      const x = 20 + i * (bw + 8);
      body += `<rect x="${x}" y="${200 - h}" width="${bw}" height="${h}" fill="#bae6fd" stroke="#0369a1"/>`;
      body += `<text x="${x + bw / 2}" y="216" text-anchor="middle" font-size="10" fill="#0c4a6e">${escapeXml(l.slice(0, 10))}</text>`;
    });
    body += `<path d="M15 200H${W - 10}M15 200V30" stroke="#334155"/>`;
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><title>${escapeXml(title)}</title>` +
    `<desc>${escapeXml(type)} diagram: ${escapeXml(labels.join(", "))}</desc>` +
    `<defs><marker id="a" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6z" fill="#0369a1"/></marker></defs>` +
    `<text x="${W / 2}" y="24" text-anchor="middle" font-size="14" font-weight="bold" fill="#0f172a">${escapeXml(title.slice(0, 40))}</text>` +
    body +
    `</svg>`;
  return ok({ bytes: Buffer.byteLength(svg), svg });
}

function calculateCompression({ sourceBytes, packageBytes, gzipBytes, pricePerGB = 10, lessons = 1 }) {
  const nums = { sourceBytes, packageBytes, pricePerGB, lessons };
  for (const [k, v] of Object.entries(nums)) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return fail(`INVALID_INPUT: \`${k}\` must be a non-negative number.`);
  }
  if (packageBytes === 0 || sourceBytes === 0) return fail("INVALID_INPUT: sourceBytes and packageBytes must be greater than 0.");
  if (gzipBytes !== undefined && (typeof gzipBytes !== "number" || !Number.isFinite(gzipBytes) || gzipBytes <= 0))
    return fail("INVALID_INPUT: `gzipBytes` must be a positive number.");
  const effective = gzipBytes ?? packageBytes;
  const ratio = sourceBytes / effective;
  const cost = (b) => (b / 1e9) * pricePerGB * lessons;
  const costVideoUSD = cost(sourceBytes);
  const costPackageUSD = cost(effective);
  return ok({
    sourceBytes,
    packageBytes,
    gzipBytes: effective,
    ratio: Math.round(ratio * 100) / 100,
    costVideoUSD: Number(costVideoUSD.toFixed(6)),
    costPackageUSD: Number(costPackageUSD.toFixed(6)),
    savingsUSD: Number((costVideoUSD - costPackageUSD).toFixed(6)),
    meetsBudget: effective <= 51200,
    meets1000x: ratio >= 1000,
  });
}

// Optional helper so callers can measure real gzip size; not exposed as a tool.
export const gzipSize = (str) => gzipSync(Buffer.from(str)).length;

const TOOLS = [
  {
    name: "extract_transcript",
    description: "Fetch the caption transcript of a YouTube video (youtube.com / youtu.be URL or video id) or the plain text of a Wikipedia article (wikipedia.org URL or wikipediaTitle).",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "YouTube URL, video id, or Wikipedia article URL" },
        wikipediaTitle: { type: "string", description: "Wikipedia article title (alternative to url)" },
        lang: { type: "string", default: "en" },
      },
    },
    run: extractTranscript,
  },
  {
    name: "generate_lesson_outline",
    description: "Deterministic (no AI) lesson outline from raw text: objectives, sections, practice prompts.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Source text or transcript" },
        title: { type: "string" },
        sections: { type: "integer", minimum: 1, maximum: 10, default: 4 },
      },
      required: ["text"],
    },
    run: generateLessonOutline,
  },
  {
    name: "generate_svg_diagram",
    description: "Generate a tiny, safe SVG diagram (flow, concept or bar) from a title and labels.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        labels: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 8 },
        type: { type: "string", enum: ["flow", "concept", "bar"], default: "flow" },
      },
      required: ["title", "labels"],
    },
    run: generateSvgDiagram,
  },
  {
    name: "calculate_compression",
    description: "Compute reduction ratio and data cost savings between a source video and a lesson package.",
    inputSchema: {
      type: "object",
      properties: {
        sourceBytes: { type: "number", description: "Source video size in bytes" },
        packageBytes: { type: "number", description: "Lesson package size in bytes" },
        gzipBytes: { type: "number", description: "Gzipped package size in bytes (preferred when known)" },
        pricePerGB: { type: "number", default: 10 },
        lessons: { type: "number", default: 1 },
      },
      required: ["sourceBytes", "packageBytes"],
    },
    run: calculateCompression,
  },
];

// ---------- JSON-RPC ----------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const rpcError = (id, code, message) => send({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg && msg.id, -32600, "Invalid Request");
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined;
  try {
    switch (method) {
      case "initialize":
        return send({
          jsonrpc: "2.0",
          id,
          result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO },
        });
      case "notifications/initialized":
      case "notifications/cancelled":
        return;
      case "ping":
        return send({ jsonrpc: "2.0", id, result: {} });
      case "tools/list":
        return send({
          jsonrpc: "2.0",
          id,
          result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) },
        });
      case "tools/call": {
        const tool = TOOLS.find((t) => t.name === params?.name);
        if (!tool) return rpcError(id, -32602, `Unknown tool: ${params?.name}`);
        const args = params?.arguments ?? {};
        if (typeof args !== "object" || Array.isArray(args)) return rpcError(id, -32602, "arguments must be an object");
        const result = await tool.run(args);
        return send({ jsonrpc: "2.0", id, result });
      }
      default:
        if (isNotification) return;
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (!isNotification) rpcError(id, -32603, e instanceof Error ? e.message : "Internal error");
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return rpcError(null, -32700, "Parse error");
  }
  if (Array.isArray(msg)) return rpcError(null, -32600, "Batch requests are not supported");
  void handle(msg);
});
