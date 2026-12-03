// Zero-dependency property-based tests for OfflineFirst Knowledge.
// Run with: npm test   (Node 22.6+ with type stripping; Node 24 strips TypeScript by default)
// Reproduce a failure with: PBT_SEED=<seed> npm test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TRIALS = Number(process.env.PBT_TRIALS) || 60;
const SEED = Number(process.env.PBT_SEED) || (Math.floor(Math.random() * 2 ** 31) >>> 0);

// ---------- seeded generators ----------
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(SEED);
const int = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const pick = (arr) => arr[int(0, arr.length - 1)];
const float = (min, max) => min + rand() * (max - min);

// Code point ranges: ASCII, Latin-1, Greek, Cyrillic, Devanagari, CJK, emoji. No lone surrogates.
const RANGES = [[0x20, 0x7e], [0xa1, 0xff], [0x370, 0x3ff], [0x400, 0x4ff], [0x900, 0x97f], [0x4e00, 0x4fff], [0x1f600, 0x1f64f]];
function utf8String(minLen, maxLen) {
  const n = int(minLen, maxLen);
  let s = "";
  for (let i = 0; i < n; i++) {
    const [lo, hi] = pick(RANGES);
    s += String.fromCodePoint(int(lo, hi));
  }
  return s;
}
const word = () => utf8String(1, 12);
const enc = new TextEncoder();

function randomSvg() {
  let body = "";
  const n = int(1, 6);
  for (let i = 0; i < n; i++) {
    body += pick([
      `<rect x="${int(0, 300)}" y="${int(0, 200)}" width="${int(5, 80)}" height="${int(5, 80)}" fill="#0369a1"/>`,
      `<circle cx="${int(0, 300)}" cy="${int(0, 200)}" r="${int(2, 40)}" fill="#e0f2fe" stroke="#0369a1"/>`,
      `<path d="M${int(0, 99)} ${int(0, 99)}L${int(0, 99)} ${int(0, 99)}" stroke="#334155"/>`,
      `<text x="${int(0, 300)}" y="${int(10, 200)}">${escapeText(word())}</text>`,
    ]);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">${body}</svg>`;
}
function escapeText(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function randomLesson() {
  const sectionCount = int(1, 6);
  const sections = [];
  const diagramIds = [];
  const diagrams = [];
  const dCount = int(0, 4);
  for (let i = 0; i < dCount; i++) {
    const svg = randomSvg();
    diagramIds.push(`d${i}`);
    diagrams.push({ id: `d${i}`, caption: word(), svg, bytes: enc.encode(svg).length });
  }
  // Sometimes produce a payload larger than one 16KB chunk.
  const big = rand() < 0.4;
  for (let i = 0; i < sectionCount; i++) {
    sections.push({
      id: `s${i}`,
      heading: utf8String(1, 30),
      markdown: utf8String(5, big ? 4000 : 400),
      diagramIds: diagramIds.slice(0, int(0, diagramIds.length)),
    });
  }
  const lesson = {
    id: `lesson-${int(1, 1e6)}`,
    title: utf8String(1, 60),
    objectives: Array.from({ length: int(1, 4) }, () => utf8String(3, 40)),
    sections,
    practice: Array.from({ length: int(0, 3) }, () => ({ question: utf8String(3, 40), answer: utf8String(1, 40) })),
    summary: utf8String(1, 120),
  };
  return { lesson, diagrams };
}

function shuffleKeys(value) {
  if (Array.isArray(value)) return value.map(shuffleKeys);
  if (value && typeof value === "object") {
    const keys = Object.keys(value);
    for (let i = keys.length - 1; i > 0; i--) {
      const j = int(0, i);
      [keys[i], keys[j]] = [keys[j], keys[i]];
    }
    return Object.fromEntries(keys.map((k) => [k, shuffleKeys(value[k])]));
  }
  return value;
}

// ---------- tiny runner ----------
const results = [];
async function property(name, fn) {
  const start = Date.now();
  try {
    const trials = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}  (${trials} trials, ${Date.now() - start}ms)`);
  } catch (e) {
    results.push({ name, ok: false });
    console.error(`FAIL  ${name}\n${e && e.stack ? e.stack : e}`);
  }
}

console.log(`PBT seed=${SEED} trials=${TRIALS} (rerun with PBT_SEED=${SEED})`);

const { buildVerifiedBundle, verifyBundle, canonicalJson, chunkCanonicalPayload, sha256Hex, CHUNK_SIZE } = await import(
  new URL("../lib/bundle-hash.ts", import.meta.url).href
);
const { sanitizeSvg, generateDiagrams } = await import(new URL("../lib/agents/diagram.ts", import.meta.url).href);
const { retrieveTopSections } = await import(new URL("../lib/agents/bm25.ts", import.meta.url).href);
const { buildCompressionReport } = await import(new URL("../lib/agents/compression.ts", import.meta.url).href);
const { SAMPLE_BUNDLES, SAMPLE_CONTENT } = await import(new URL("../lib/sample-bundles.ts", import.meta.url).href);

// ---------- Property 1: bundle integrity ----------
await property("1. Bundle integrity (canonical JSON, 16KB chunks, manifest id, tamper detection)", async () => {
  let multiChunk = 0;
  for (let t = 0; t < TRIALS; t++) {
    const { lesson, diagrams } = randomLesson();

    // canonicalJson is independent of key order and stable across calls.
    const a = canonicalJson({ lesson, diagrams });
    assert.equal(canonicalJson(shuffleKeys({ lesson, diagrams })), a);
    assert.equal(canonicalJson({ lesson, diagrams }), a);
    assert.deepEqual(JSON.parse(a), JSON.parse(JSON.stringify({ lesson, diagrams })));

    const bundle = await buildVerifiedBundle(lesson, diagrams, {
      source: { kind: "text", ref: "pbt", originalBytes: 1_000_000 },
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const { manifest } = bundle;

    // Chunks: sizes, count and hashes.
    const { chunkBuffers, payloadBytes } = await chunkCanonicalPayload(lesson, diagrams);
    assert.equal(manifest.chunkSize, CHUNK_SIZE);
    assert.equal(manifest.chunks.length, Math.ceil(payloadBytes.length / CHUNK_SIZE));
    assert.equal(manifest.totalBytes, payloadBytes.length);
    chunkBuffers.forEach((c, i) => {
      assert.ok(c.length <= CHUNK_SIZE && (i === chunkBuffers.length - 1 || c.length === CHUNK_SIZE));
    });
    for (let i = 0; i < chunkBuffers.length; i++) assert.equal(await sha256Hex(chunkBuffers[i]), manifest.chunks[i]);
    if (chunkBuffers.length > 1) multiChunk++;

    // Manifest id is the hash of the canonical manifest with an empty id, and is deterministic.
    assert.equal(manifest.id, await sha256Hex(canonicalJson({ ...manifest, id: "" })));
    const again = await buildVerifiedBundle(lesson, diagrams, {
      source: { kind: "text", ref: "pbt", originalBytes: 1_000_000 },
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    assert.equal(again.manifest.id, manifest.id);
    assert.equal(await verifyBundle(bundle), true);

    // Survives a JSON round trip (what IndexedDB and P2P do).
    assert.equal(await verifyBundle(JSON.parse(JSON.stringify(bundle))), true);

    // Single-byte tampering: change one character of the lesson content.
    const tampered = structuredClone(bundle);
    const sec = tampered.lesson.sections[int(0, tampered.lesson.sections.length - 1)];
    const idx = int(0, sec.markdown.length - 1);
    const orig = sec.markdown[idx];
    sec.markdown = sec.markdown.slice(0, idx) + (orig === "Z" ? "Y" : "Z") + sec.markdown.slice(idx + 1);
    assert.equal(await verifyBundle(tampered), false, "content tampering must fail");

    // Tamper with a diagram when there is one.
    if (bundle.diagrams.length) {
      const t2 = structuredClone(bundle);
      t2.diagrams[0].svg = t2.diagrams[0].svg.replace("<svg", "<svg data-x=\"1\"");
      assert.equal(await verifyBundle(t2), false, "diagram tampering must fail");
    }

    // Tamper with the manifest: a flipped chunk hash and a changed id both fail.
    const t3 = structuredClone(bundle);
    const ci = int(0, t3.manifest.chunks.length - 1);
    const h = t3.manifest.chunks[ci];
    t3.manifest.chunks[ci] = (h[0] === "0" ? "1" : "0") + h.slice(1);
    assert.equal(await verifyBundle(t3), false, "chunk hash tampering must fail");
    const t4 = structuredClone(bundle);
    t4.manifest.title += "!";
    assert.equal(await verifyBundle(t4), false, "manifest tampering must fail");
  }
  assert.ok(multiChunk > 0, "generator should exercise multi-chunk payloads");
  return TRIALS;
});

// ---------- Property 2: SVG sanitizer safety ----------
await property("2. SVG sanitizer strips hostile constructs and keeps valid shapes", async () => {
  const closedHostile = [
    () => `<script>alert(${int(0, 99)})</script>`,
    () => `<script type="text/javascript">document.cookie</script>`,
    () => `<foreignObject width="10" height="10"><div onclick="x()">hi</div></foreignObject>`,
    () => `<image href="https://evil.example/a.png"></image>`,
    () => `<style>rect{fill:url(https://evil.example/x)}</style>`,
    () => `<use href="https://evil.example/s.svg#a"></use>`,
    () => `<iframe src="javascript:alert(1)"></iframe>`,
  ];
  const hostileAttrs = [
    () => `onclick="alert(${int(0, 9)})"`,
    () => `onload='steal()'`,
    () => `onmouseover=alert(1)`,
    () => `fill="url(https://evil.example/p.svg#x)"`,
    () => `fill="url(//evil.example/p)"`,
    () => `href="javascript:alert(1)"`,
    () => `xlink:href="https://evil.example/x"`,
    () => `stroke="url('http://evil.example/y')"`,
  ];
  const tags = ["rect", "circle", "path", "text"];
  for (let t = 0; t < TRIALS; t++) {
    const counts = { rect: 0, circle: 0, path: 0, text: 0 };
    let body = "";
    const pieces = int(2, 10);
    for (let i = 0; i < pieces; i++) {
      if (rand() < 0.45) {
        body += pick(closedHostile)();
        continue;
      }
      const tag = pick(tags);
      counts[tag]++;
      const attrs = Array.from({ length: int(0, 3) }, () => pick(hostileAttrs)()).join(" ");
      if (tag === "rect") body += `<rect x="${int(0, 99)}" y="${int(0, 99)}" width="10" height="10" ${attrs}/>`;
      else if (tag === "circle") body += `<circle cx="${int(0, 99)}" cy="${int(0, 99)}" r="5" ${attrs}/>`;
      else if (tag === "path") body += `<path d="M0 0L${int(1, 99)} ${int(1, 99)}" ${attrs}/>`;
      else body += `<text x="${int(0, 99)}" y="${int(0, 99)}" ${attrs}>label${i}</text>`;
    }
    // Self-closing dangerous elements are cut together with the rest of the document, so they go last.
    if (rand() < 0.5) body += pick([`<image href="http://evil.example/a.png"/>`, `<script src="https://evil.example/a.js"/>`]);
    const rootAttrs = rand() < 0.5 ? ` onload="alert(1)"` : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${rootAttrs}>${body}</svg>`;

    const out = sanitizeSvg(svg);
    assert.ok(out.startsWith("<svg") && out.endsWith("</svg>"), `unusable output: ${out}`);
    assert.doesNotMatch(out, /<script/i);
    assert.doesNotMatch(out, /<foreignobject/i);
    assert.doesNotMatch(out, /<image/i);
    assert.doesNotMatch(out, /<style/i);
    assert.doesNotMatch(out, /<iframe/i);
    assert.doesNotMatch(out, /<use/i);
    assert.doesNotMatch(out, /\son[a-z]+\s*=/i);
    assert.doesNotMatch(out, /javascript:/i);
    assert.doesNotMatch(out, /href\s*=/i);
    assert.doesNotMatch(out, /url\(\s*['"]?(?!#)/i);
    assert.doesNotMatch(out, /evil\.example/i);
    for (const tag of tags) {
      const found = (out.match(new RegExp(`<${tag}[\\s/>]`, "g")) || []).length;
      assert.equal(found, counts[tag], `<${tag}> count: expected ${counts[tag]}, got ${found} in ${out}`);
    }
    // Idempotent.
    assert.equal(sanitizeSvg(out), out);
  }
  // Valid local references survive; non-SVG input is rejected.
  assert.match(sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#g)" width="1" height="1"/></svg>`), /url\(#g\)/);
  assert.equal(sanitizeSvg("<div>not svg</div>"), "");
  assert.equal(sanitizeSvg(""), "");
  return TRIALS;
});

// ---------- Property 3: compression and cost invariants ----------
await property("3. Compression ratio, cost and monotonicity invariants", async () => {
  const fakeBundle = (packageBytes) => ({ manifest: { totalBytes: packageBytes, gzipBytes: 0 } });
  for (let t = 0; t < TRIALS; t++) {
    const packageBytes = int(1000, 200_000);
    const sourceBytes = Math.floor(packageBytes * float(1.5, 5000)) + 1;
    const price = float(0, 50);
    const r = buildCompressionReport(sourceBytes, fakeBundle(packageBytes), price);
    assert.ok(r.ratio > 1, `ratio ${r.ratio}`);
    assert.ok(r.savingsUSD >= 0);
    assert.ok(r.costVideoUSD >= r.costPackageUSD);
    assert.ok(r.costPackageUSD >= 0);
    assert.ok(Math.abs(r.ratio - sourceBytes / packageBytes) <= 0.005 + 1e-9);
    assert.ok(Math.abs(r.savingsUSD - (r.costVideoUSD - r.costPackageUSD)) <= 2e-6);

    // Smaller package => ratio and savings do not decrease.
    const smaller = Math.max(1, Math.floor(packageBytes * float(0.1, 0.99)));
    const r2 = buildCompressionReport(sourceBytes, fakeBundle(smaller), price);
    assert.ok(r2.ratio >= r.ratio, `ratio not monotone: ${r2.ratio} < ${r.ratio}`);
    assert.ok(r2.savingsUSD >= r.savingsUSD);
    assert.ok(r2.costPackageUSD <= r.costPackageUSD);

    // gzip size wins over packed size when known.
    const gz = Math.max(1, Math.floor(packageBytes / 2));
    const r3 = buildCompressionReport(sourceBytes, { manifest: { totalBytes: packageBytes, gzipBytes: gz } }, price);
    assert.ok(r3.ratio >= r.ratio);
  }
  // Invalid input never throws and yields zeroed output.
  const bad = buildCompressionReport(Number.NaN, fakeBundle(1000), 10);
  assert.equal(bad.ratio, 0);
  assert.equal(bad.costVideoUSD, 0);
  return TRIALS;
});

// ---------- Property 4: sample bundle budget ----------
await property("4. Sample bundles stay under 50KB gzipped and SVGs under 4KB", async () => {
  assert.ok(SAMPLE_BUNDLES.length >= 1);
  assert.equal(SAMPLE_BUNDLES.length, SAMPLE_CONTENT.length, "every sample needs a manifest");
  for (const b of SAMPLE_BUNDLES) {
    const name = b.lesson.id;
    assert.equal(await verifyBundle(b), true, `${name}: manifest does not match content`);
    const payload = enc.encode(canonicalJson({ lesson: b.lesson, diagrams: b.diagrams }));
    const gz = gzipSync(payload).length;
    assert.ok(gz < 51200, `${name}: ${gz} bytes gzipped is not below 51200`);
    assert.ok(b.manifest.gzipBytes < 51200, `${name}: manifest gzipBytes ${b.manifest.gzipBytes}`);
    for (const d of b.diagrams) {
      const bytes = enc.encode(d.svg).length;
      assert.ok(bytes < 4096, `${name}/${d.id}: svg is ${bytes} bytes`);
      assert.equal(bytes, d.bytes, `${name}/${d.id}: recorded bytes differ`);
      assert.equal(sanitizeSvg(d.svg), d.svg, `${name}/${d.id}: svg is not sanitizer-stable`);
    }
  }
  return SAMPLE_BUNDLES.length;
});

// ---------- Property 5: MCP server protocol ----------
await property("5. MCP server speaks JSON-RPC 2.0 over stdio", async () => {
  const child = spawn(process.execPath, [path.join(ROOT, ".kiro", "mcp", "offlinefirst-mcp.mjs")], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map();
  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
    }
  });
  let nextId = 1;
  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`timeout: ${method}`)), 10_000);
      pending.set(id, (m) => {
        clearTimeout(timer);
        resolve(m);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  const call = async (name, args) => {
    const res = await rpc("tools/call", { name, arguments: args });
    assert.equal(res.jsonrpc, "2.0");
    assert.ok(res.result, `no result for ${name}: ${JSON.stringify(res)}`);
    return res.result;
  };
  try {
    const init = await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "pbt", version: "1" } });
    assert.equal(init.result.serverInfo.name, "offlinefirst-mcp");
    assert.ok(init.result.capabilities.tools);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

    const list = await rpc("tools/list", {});
    const names = list.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["calculate_compression", "extract_transcript", "generate_lesson_outline", "generate_svg_diagram"]);
    for (const t of list.result.tools) assert.equal(t.inputSchema.type, "object");

    const unknown = await rpc("no/such/method", {});
    assert.equal(unknown.error.code, -32601);

    for (let t = 0; t < TRIALS; t++) {
      // generate_lesson_outline
      const sentences = Array.from({ length: int(4, 14) }, () => `${["Photosynthesis", "Energy", "Gravity", "Algorithms"][int(0, 3)]} explains ${word().replace(/[^\w]/g, "x")}${int(0, 99)} in nature.`);
      const sections = int(1, 6);
      const outline = JSON.parse((await call("generate_lesson_outline", { text: sentences.join(" "), title: "T", sections })).content[0].text);
      assert.equal(outline.reviewStatus, "unreviewed");
      assert.ok(outline.sections.length >= 1 && outline.sections.length <= sections + 1);

      // generate_svg_diagram
      const labels = Array.from({ length: int(1, 8) }, () => word());
      const type = pick(["flow", "bar"]);
      const diag = JSON.parse((await call("generate_svg_diagram", { title: word(), labels, type })).content[0].text);
      assert.ok(diag.svg.startsWith("<svg") && diag.svg.endsWith("</svg>"));
      assert.equal(diag.bytes, Buffer.byteLength(diag.svg));
      assert.doesNotMatch(diag.svg, /<script|\son[a-z]+=/i);

      // calculate_compression
      const pkg = int(1000, 100_000);
      const src = pkg * int(2, 5000);
      const comp = JSON.parse((await call("calculate_compression", { sourceBytes: src, packageBytes: pkg, pricePerGB: float(0.5, 20) })).content[0].text);
      assert.ok(comp.ratio > 1 && comp.savingsUSD >= 0 && comp.costVideoUSD >= comp.costPackageUSD);
    }

    // Invalid arguments are reported as tool errors, not crashes.
    const bad = await call("calculate_compression", { sourceBytes: -1, packageBytes: 10 });
    assert.equal(bad.isError, true);
    const unknownTool = await rpc("tools/call", { name: "nope", arguments: {} });
    assert.equal(unknownTool.error.code, -32602);
  } finally {
    child.stdin.end();
    child.kill();
  }
  return TRIALS;
});

// ---------- Property 6: BM25 grounded retrieval ----------
const FILLER = ["plants", "rivers", "history", "market", "energy", "planet", "orbit", "village", "garden", "bridge", "engine", "forest", "violin", "harbor", "season", "window"];
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
/** Lowercase token that survives the tokenizer's stemming unchanged (ends in "q"). */
function uniqueKeyword(used) {
  for (;;) {
    let w = "";
    for (let i = int(5, 9); i > 0; i--) w += LETTERS[int(0, 25)];
    w += "q";
    if (!used.has(w) && !FILLER.includes(w)) {
      used.add(w);
      return w;
    }
  }
}
const fillerText = (n) => Array.from({ length: n }, () => pick(FILLER)).join(" ");
// COMMON appears in every section body (and never in a heading), so it is genuinely common: its IDF is
// near zero for all sections and it cannot lift one distractor above the target. A random FILLER word as
// the query word was not guaranteed to be common; when it was rare it gave one distractor a high IDF.
const COMMON = "lesson";

await property("6. BM25 ranks the matching section ahead of unrelated distractors", async () => {
  for (let t = 0; t < TRIALS; t++) {
    const used = new Set();
    const n = int(3, 8);
    const target = int(0, n - 1);
    const keyword = uniqueKeyword(used);
    const inHeading = rand() < 0.3;
    const sections = Array.from({ length: n }, (_, i) => {
      const own = i === target ? keyword : uniqueKeyword(used); // every section has its own rare word
      const body = `${fillerText(int(25, 45))} ${COMMON} ${own} ${fillerText(int(5, 15))}`;
      return {
        id: `s${i}`,
        heading: i === target && inHeading ? `About ${keyword}` : `Part ${pick(FILLER)}`,
        markdown: i === target && inHeading ? `${fillerText(int(25, 45))} ${COMMON}` : body,
        diagramIds: [],
      };
    });
    const lesson = { id: "bm25", title: "T", objectives: [], sections, practice: [], summary: "" };
    // Extra common filler words in the query must not outrank the rare keyword.
    const query = `${rand() < 0.5 ? "Explain " : "What is "}${keyword.toUpperCase()} ${COMMON}?`;
    const hits = retrieveTopSections(lesson, query, n);
    assert.ok(hits.length >= 1, `no hits for "${query}"`);
    assert.equal(hits[0].sectionId, `s${target}`, `expected s${target} first for "${query}", got ${hits.map((h) => h.sectionId).join(",")}`);
    assert.ok(hits[0].matched.length >= 1);
    for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1].score >= hits[i].score, "scores must be non-increasing");
    // A term that appears nowhere yields no result (the tutor then says it is not in the lesson).
    assert.deepEqual(retrieveTopSections(lesson, uniqueKeyword(used), 3), []);
  }
  return TRIALS;
});

// ---------- Property 7: lesson-specific SVG personalization ----------
await property("7. Generated diagrams carry escaped lesson labels, stay under 4KB and never let XSS through", async () => {
  const escXml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ALLOWED = new Set("svg g rect circle ellipse line polyline polygon path text tspan defs marker linearGradient radialGradient stop title desc".split(" "));
  const safeWord = () => {
    let w = "";
    for (let i = int(3, 8); i > 0; i--) w += pick([...LETTERS, ...LETTERS.toUpperCase(), "0", "7"]);
    return w;
  };
  const lessonOf = (title, headings) => ({
    id: "svg-pbt",
    title,
    objectives: ["Understand the topic"],
    sections: headings.map((h, i) => ({ id: `s${i}`, heading: h, markdown: utf8String(5, 200), diagramIds: [] })),
    practice: [],
    summary: "",
  });
  const assertStructurallySafe = (svg) => {
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
    assert.ok(enc.encode(svg).length < 4096, "svg must be under 4096 bytes");
    assert.equal(sanitizeSvg(svg), svg, "svg must be sanitizer-stable");
    assert.doesNotMatch(svg, /<script|<foreignobject|<image|<iframe|<use|<style/i);
    for (const m of svg.matchAll(/<\/?([a-zA-Z][\w:-]*)([^>]*)>/g)) {
      assert.ok(ALLOWED.has(m[1]), `element <${m[1]}> is not allowlisted`);
      assert.doesNotMatch(m[2], /javascript:|data:|vbscript:/i, `script URL in attribute of <${m[1]}>`); // inert text nodes may still say "javascript:"
      const attrs = m[2].replace(/"[^"]*"/g, "");
      assert.doesNotMatch(attrs, /\bon[a-z]+\s*=|href/i, `unsafe attribute in <${m[1]}${m[2]}>`);
    }
  };
  const HOSTILE = [
    `<script>alert(1)</script>`,
    `"><svg onload=alert(1)>`,
    `</text><foreignObject><div onclick=x()>`,
    `' onmouseover='steal()' x='`,
    `<image href="https://evil.example/a.png"/>`,
    `javascript:alert(1)`,
    `&#x6A;avascript:alert(1) & <b>`,
  ];
  for (let t = 0; t < TRIALS; t++) {
    // Benign: the lesson title and section headings appear (escaped) in the SVGs.
    const title = `${safeWord()} ${safeWord()}`.slice(0, 20);
    const headings = Array.from({ length: int(1, 4) }, () => safeWord());
    const res = await generateDiagrams(lessonOf(title, headings));
    assert.ok(res.ok);
    const [concept, flow] = res.data;
    assert.ok(concept && flow, "concept and flow diagrams are produced for benign lessons");
    assert.ok(concept.svg.includes(escXml(title)), `concept map lacks title "${title}"`);
    for (const h of headings) {
      assert.ok(concept.svg.includes(escXml(h)), `concept map lacks heading "${h}"`);
      assert.ok(flow.svg.includes(escXml(h)), `flow lacks heading "${h}"`);
    }
    assert.equal(res.bytes, res.data.reduce((n, d) => n + d.bytes, 0));
    for (const d of res.data) {
      assertStructurallySafe(d.svg);
      assert.equal(d.bytes, enc.encode(d.svg).length);
    }

    // Hostile: payloads in the title and headings are escaped, never executable markup.
    const payload = pick(HOSTILE);
    const hostile = await generateDiagrams(lessonOf(`${payload}${utf8String(0, 12)}`, [payload, utf8String(1, 20), `${utf8String(1, 5)}${payload}`]));
    assert.ok(hostile.ok);
    for (const d of hostile.data) assertStructurallySafe(d.svg);
    if (payload.startsWith("<script>") && hostile.data[0]) {
      assert.ok(hostile.data[0].svg.includes("&lt;script&gt;"), "hostile title must appear escaped");
    }
  }
  return TRIALS;
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} properties passed`);
if (failed.length) process.exit(1);
