// Unit tests for P2PAgent, LessonAgent (offline path) and the typed DB wrapper (in-memory fallback).
// Run with: npm run test:unit
// The app's TypeScript is imported directly through tests/ts-loader.mjs; no build step is needed.
import assert from "node:assert/strict";
import { register } from "node:module";
import { gzipSync } from "node:zlib";

register("./ts-loader.mjs", import.meta.url);
process.env.OPENAI_API_KEY = ""; // force the deterministic, no-network lesson path

// Agents log structured events to the console; keep the test output readable.
const realWarn = console.warn;
for (const k of ["log", "info", "warn"]) console[k] = () => {};

const here = (p) => new URL(p, import.meta.url).href;
const { buildVerifiedBundle, verifyBundle, chunkCanonicalPayload, canonicalJson, sha256Hex, CHUNK_SIZE } = await import(here("../lib/bundle-hash.ts"));
const p2p = await import(here("../lib/agents/p2p.ts"));
const { generateLesson } = await import(here("../lib/agents/lesson.ts"));
const db = await import(here("../lib/db/index.ts"));
const { SAMPLE_BUNDLES } = await import(here("../lib/sample-bundles.ts"));
const { generateFlashcards, sortByPriority } = await import(here("../lib/flashcards.ts"));
const { resolveRouteId } = await import(here("../lib/client/route-id.ts"));

const { P2PAgent, encodeBundleToken, decodeBundleToken, parseBundleText, isValidManifest, TOKEN_PREFIX, CHANNEL_NAME } = p2p;

// ---------- tiny runner ----------
let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write(`PASS  ${name}\n`);
  } catch (e) {
    failed++;
    process.stdout.write(`FAIL  ${name}\n${e && e.stack ? e.stack : e}\n`);
  }
}
const clone = (v) => structuredClone(v);
const SAFE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect x="1" y="1" width="40" height="20" fill="#0369a1"/><text x="5" y="40">Ok</text></svg>`;

const baseLesson = {
  id: "unit-lesson",
  title: "Prüfung: Ünïcödé 日本語 🌍 дерива́тив",
  objectives: ["Understand नमस्ते and 你好"],
  sections: [{ id: "s0", heading: "Überblick 🚀", markdown: "Text mit Umlauten äöü, 漢字, емоджи 😀.", diagramIds: ["d0"] }],
  practice: [{ question: "Was ist π?", answer: "≈ 3.14159" }],
  summary: "Zusammenfassung: ✓",
};
const meta = { source: { kind: "text", ref: "unit-test", originalBytes: 5_000_000 } };
const makeBundle = (svg = SAFE_SVG, lesson = baseLesson) => buildVerifiedBundle(lesson, [{ id: "d0", caption: "Figure", svg, bytes: new TextEncoder().encode(svg).length }], meta);

// ---------- Tokens and bundle validation ----------
await test("token round-trip keeps non-ASCII UTF-8 text intact", async () => {
  const bundle = await makeBundle();
  const token = encodeBundleToken(bundle);
  assert.ok(token.startsWith(TOKEN_PREFIX));
  assert.match(token.slice(TOKEN_PREFIX.length), /^[A-Za-z0-9_-]+$/, "token body must be base64url");
  const r = await decodeBundleToken(token);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.data, bundle);
  assert.equal(r.data.lesson.title, baseLesson.title);
  // Whitespace added by chat apps or line wrapping is tolerated.
  const wrapped = token.replace(/(.{40})/g, "$1\n  ");
  assert.ok((await decodeBundleToken(wrapped)).ok);
});

await test("compact KIROZ token round-trips, is smaller than KIRO1 and is accepted by parseBundleText", async () => {
  const bundle = await makeBundle();
  const z = await p2p.encodeCompactToken(bundle);
  assert.ok(z.startsWith("KIROZ:"));
  assert.ok(z.length < encodeBundleToken(bundle).length, "compact token must be smaller");
  const r = await decodeBundleToken(z);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.data, bundle);
  assert.ok((await p2p.parseBundleText(z)).ok);
  assert.equal((await decodeBundleToken("KIROZ:AAAA")).ok, false);
});

await test("transcript: TeX blocks are stripped and json3 captions parse", async () => {
  const t = await import(here("../lib/agents/transcript.ts"));
  const s = t.cleanText("Energy {\\displaystyle E=mc^{2}} is conserved. Water {\\ce {H2O}} boils.");
  assert.equal(s, "Energy is conserved. Water boils.");
  const p = t.parseJson3Captions({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: "Hello " }, { utf8: "world" }] }, { tStartMs: 1000 }] });
  assert.equal(p.text, "Hello world");
  assert.equal(
    t.pickCaptionTrack([
      { baseUrl: "https://x/a", languageCode: "fr" },
      { baseUrl: "https://x/b", languageCode: "en", kind: "asr" },
      { baseUrl: "https://x/c", languageCode: "en" },
    ]).baseUrl,
    "https://x/c",
  );
});

await test("parseBundleText accepts a token and raw bundle JSON, and isValidManifest agrees", async () => {
  const bundle = await makeBundle();
  assert.equal(isValidManifest(bundle.manifest), true);
  assert.ok((await parseBundleText(`  ${encodeBundleToken(bundle)}\n`)).ok);
  const fromJson = await parseBundleText(JSON.stringify(bundle));
  assert.ok(fromJson.ok);
  assert.deepEqual(fromJson.data, bundle);
  for (const bad of [null, 5, {}, { ...bundle.manifest, schema: 2 }, { ...bundle.manifest, id: "xyz" }, { ...bundle.manifest, chunkSize: 1024 }, { ...bundle.manifest, reviewStatus: "approved" }, { ...bundle.manifest, chunks: ["zz"] }]) {
    assert.equal(isValidManifest(bad), false);
  }
  const notBundle = await parseBundleText("hello world");
  assert.ok(!notBundle.ok && notBundle.error.code === "BAD_FILE");
  const noPrefix = await decodeBundleToken("nope");
  assert.ok(!noPrefix.ok && noPrefix.error.code === "BAD_TOKEN");
  const damaged = await decodeBundleToken(`${TOKEN_PREFIX}@@@not-base64@@@`);
  assert.ok(!damaged.ok && damaged.error.code === "BAD_TOKEN");
  const wrongShape = await parseBundleText(JSON.stringify({ manifest: bundle.manifest }));
  assert.ok(!wrongShape.ok && wrongShape.error.code === "BAD_BUNDLE");
});

await test("rejects UNSAFE_SVG even when every hash is valid", async () => {
  const payloads = [
    `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5" onclick="alert(1)"/></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>`,
    `<svg xmlns="http://www.w3.org/2000/svg"><a href="https://evil.example"><text>x</text></a></svg>`,
  ];
  for (const svg of payloads) {
    const bundle = await makeBundle(svg);
    assert.equal(await verifyBundle(bundle), true, "precondition: hashes are valid, so only the SVG check can reject");
    const r = await decodeBundleToken(encodeBundleToken(bundle));
    assert.ok(!r.ok, `accepted: ${svg}`);
    assert.equal(r.error.code, "UNSAFE_SVG", svg);
    assert.equal(r.error.retryable, false);
    const viaText = await parseBundleText(JSON.stringify(bundle));
    assert.ok(!viaText.ok && viaText.error.code === "UNSAFE_SVG");
  }
});

await test("rejects SVG_TOO_LARGE (>10KB) and accepts one just under the cap", async () => {
  const pad = (n) => `<svg xmlns="http://www.w3.org/2000/svg"><text x="1" y="9">${"a".repeat(n)}</text></svg>`;
  const big = await makeBundle(pad(10_300));
  assert.ok(new TextEncoder().encode(big.diagrams[0].svg).length > 10_240);
  const r = await decodeBundleToken(encodeBundleToken(big));
  assert.ok(!r.ok);
  assert.equal(r.error.code, "SVG_TOO_LARGE");
  const ok = await makeBundle(pad(9_000));
  assert.ok((await decodeBundleToken(encodeBundleToken(ok))).ok);
});

await test("rejects tampered content, chunk hashes and manifest fields with VERIFY_FAILED", async () => {
  const bundle = await makeBundle();
  const tamper = async (mutate) => {
    const b = clone(bundle);
    mutate(b);
    const r = await decodeBundleToken(encodeBundleToken(b));
    assert.ok(!r.ok, "tampered bundle was accepted");
    assert.equal(r.error.code, "VERIFY_FAILED");
  };
  await tamper((b) => (b.lesson.sections[0].markdown += " injected"));
  await tamper((b) => (b.lesson.summary = "different"));
  await tamper((b) => (b.diagrams[0].caption = "different")); // payload changes, so chunk hash changes
  await tamper((b) => (b.manifest.chunks[0] = "0".repeat(64)));
  await tamper((b) => (b.manifest.gzipBytes += 1)); // id covers the whole manifest
  await tamper((b) => (b.manifest.title = "Renamed"));
  await tamper((b) => (b.manifest.reviewStatus = "reviewed")); // cannot self-approve
  await tamper((b) => (b.manifest.id = "f".repeat(64)));
});

await test("verifyBundle: a fresh bundle verifies and detects a one-byte chunk change", async () => {
  const bundle = await makeBundle();
  assert.equal(await verifyBundle(bundle), true);
  const { chunks, chunkBuffers } = await chunkCanonicalPayload(bundle.lesson, bundle.diagrams);
  assert.equal(chunks.length, bundle.manifest.chunks.length);
  const flipped = chunkBuffers[0].slice();
  flipped[0] ^= 1;
  assert.notEqual(await sha256Hex(flipped), chunks[0]);
  assert.ok(chunkBuffers[0].length <= CHUNK_SIZE);
});

// ---------- P2PAgent over a real in-process BroadcastChannel ----------
/** A hostile peer: speaks the wire protocol but serves corrupted chunk bytes. */
function startEvilPeer(bundle, chunkBuffers) {
  const ns = "offlinefirst-p2p/1";
  const id = `evil-${Math.random().toString(36).slice(2)}`;
  const ch = new BroadcastChannel(CHANNEL_NAME);
  const state = { id, gets: 0, afterBlacklist: 0 };
  const say = (to, msg, data) => ch.postMessage({ ns, from: id, to, msg, data });
  ch.onmessage = ({ data: raw }) => {
    if (!raw || raw.ns !== ns || raw.from === id || (raw.to && raw.to !== id)) return;
    const m = raw.msg;
    if (m.t === "hello" && !m.reply) say(raw.from, { t: "hello", peerId: id, bundleIds: [bundle.manifest.id], reply: true });
    else if (m.t === "hello") state.afterBlacklist++;
    else if (m.t === "want") {
      say(raw.from, { t: "manifest", bundleId: m.bundleId, manifest: bundle.manifest });
      say(raw.from, { t: "have", bundleId: m.bundleId, bitmap: "1".repeat(chunkBuffers.length) });
    } else if (m.t === "get") {
      state.gets++;
      const bad = chunkBuffers[m.index].slice();
      bad[0] ^= 0xff;
      say(raw.from, { t: "chunk", bundleId: m.bundleId, index: m.index }, bad);
    }
  };
  return { state, close: () => ch.close() };
}

const toFetch = async (bundle) => {
  const { chunkBuffers } = await chunkCanonicalPayload(bundle.lesson, bundle.diagrams);
  return chunkBuffers;
};

await test("P2PAgent: two in-process peers transfer a bundle over BroadcastChannel, hash-verified", async () => {
  const bundle = clone(SAMPLE_BUNDLES[0]);
  const id = bundle.manifest.id;
  const seeded = [];
  const seeder = new P2PAgent({ getBundle: async (x) => (x === id ? bundle : undefined), onBytes: (d, n) => seeded.push([d, n]) });
  const saved = [];
  const leecher = new P2PAgent({ onBundle: async (b, t) => void saved.push([b, t]), chunkTimeoutMs: 2000, manifestTimeoutMs: 3000 });
  try {
    assert.equal(seeder.serve(), true);
    seeder.advertise([id]);
    const r = await leecher.fetchBundle(id);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.data, bundle);
    assert.equal(await verifyBundle(r.data), true);
    assert.equal(saved.length, 1, "onBundle must run exactly once, after verification");
    assert.equal(saved[0][1], "broadcast");
    assert.equal(leecher.stats().bytesReceived, seeder.stats().bytesSent);
    assert.ok(seeder.stats().bytesSent > 0);
    assert.ok(seeded.every(([d]) => d === "sent"));
  } finally {
    seeder.close();
    leecher.close();
  }
});

await test("P2PAgent: fetching a bundle nobody has fails with NO_PEERS, not a hang", async () => {
  const a = new P2PAgent({ manifestTimeoutMs: 300 });
  try {
    const r = await a.fetchBundle("a".repeat(64));
    assert.ok(!r.ok);
    assert.equal(r.error.code, "NO_PEERS");
    const bad = await a.fetchBundle("not-hex");
    assert.ok(!bad.ok && bad.error.code === "BAD_ID");
  } finally {
    a.close();
  }
});

await test("P2PAgent: a peer that sends a bad chunk is dropped and blacklisted; a good peer then succeeds", async () => {
  const bundle = clone(SAMPLE_BUNDLES[1]);
  const id = bundle.manifest.id;
  const evil = startEvilPeer(bundle, await toFetch(bundle));
  let lastPeers = [];
  const saved = [];
  const leecher = new P2PAgent({
    onBundle: async (b) => void saved.push(b),
    onPeers: (p) => (lastPeers = p),
    chunkTimeoutMs: 400,
    manifestTimeoutMs: 1500,
  });
  let seeder;
  try {
    // 1) Only the hostile peer is available: its corrupted chunk must be rejected and never saved.
    const first = await leecher.fetchBundle(id, evil.state.id);
    assert.ok(!first.ok, "a corrupted chunk must not complete a download");
    assert.equal(saved.length, 0, "nothing may be stored from a bad peer");
    assert.ok(evil.state.gets >= 1, "the hostile peer was asked for at least one chunk");
    assert.ok(!lastPeers.some((p) => p.peerId === evil.state.id), "hostile peer is dropped from the peer list");

    // 2) A good peer appears. The hostile peer keeps saying hello but is ignored (blacklisted).
    const good = clone(bundle);
    seeder = new P2PAgent({ getBundle: async (x) => (x === id ? good : undefined) });
    seeder.serve();
    seeder.advertise([id]);
    const getsBefore = evil.state.gets;
    const second = await leecher.fetchBundle(id);
    assert.ok(second.ok, JSON.stringify(second));
    assert.deepEqual(second.data, bundle);
    assert.equal(saved.length, 1);
    assert.equal(evil.state.gets, getsBefore, "blacklisted peer must receive no further requests");
    assert.ok(!lastPeers.some((p) => p.peerId === evil.state.id));
  } finally {
    evil.close();
    seeder?.close();
    leecher.close();
  }
});

// ---------- LessonAgent (deterministic path) ----------
const SUBJECTS = ["the derivative", "a limit", "the slope of a tangent line", "an integral", "the chain rule", "a function", "instantaneous rate of change", "the power rule"];
const PREDICATES = ["measures how fast one quantity changes with another", "is defined using a limit of difference quotients", "is used to find maxima and minima of curves", "connects geometry to algebra in an exact way", "can be computed with a small set of rules", "appears in physics as velocity and acceleration"];
function longTranscript(sentences) {
  const out = [];
  for (let i = 0; i < sentences; i++) out.push(`${SUBJECTS[i % SUBJECTS.length]} ${PREDICATES[(i * 7 + (i >> 3)) % PREDICATES.length]} in example ${i}.`);
  return out.join(" ");
}

await test("generateLesson is deterministic offline and reports mode offline-synthesizer", async () => {
  const input = { transcript: longTranscript(120), title: "Derivatives" };
  const a = await generateLesson(input);
  const b = await generateLesson(input);
  assert.ok(a.ok && b.ok, JSON.stringify(a));
  assert.equal(a.data.mode, "offline-synthesizer");
  assert.deepEqual(a.data.lesson, b.data.lesson);
  assert.equal(a.bytes, Buffer.byteLength(JSON.stringify(a.data.lesson)));
  const l = a.data.lesson;
  assert.ok(l.title && l.sections.length >= 1 && l.objectives.length >= 1);
  assert.ok(l.sections.every((s) => s.id && s.heading && s.markdown));
});

await test("generateLesson rejects too-short or non-string transcripts without throwing", async () => {
  for (const transcript of ["", "too short", undefined, 42]) {
    const r = await generateLesson({ transcript });
    assert.ok(!r.ok);
    assert.equal(r.error.code, "INVALID_INPUT");
    assert.equal(r.error.retryable, false);
  }
});

await test("generateLesson strips embedded HTML from transcripts", async () => {
  const r = await generateLesson({ transcript: `<script>alert("x")</script><b>Photosynthesis</b> turns light into sugar. ${longTranscript(20)}`, title: "T" });
  assert.ok(r.ok);
  assert.doesNotMatch(JSON.stringify(r.data.lesson), /<script|<b>/i);
});

await test("generateLesson with tight:true stays under the 25KB gzipped text budget on a maximal transcript", async () => {
  const budget = 25 * 1024;
  const huge = longTranscript(900); // far past the 60,000-character input cap
  assert.ok(huge.length > 60_000);
  const loose = await generateLesson({ transcript: huge, title: "Calculus" });
  const tight = await generateLesson({ transcript: huge, title: "Calculus", tight: true });
  assert.ok(loose.ok && tight.ok);
  const gz = (r) => gzipSync(Buffer.from(JSON.stringify(r.data.lesson))).length;
  assert.ok(gz(tight) <= budget, `tight lesson is ${gz(tight)} B gzipped`);
  assert.ok(gz(loose) <= budget, `default lesson is ${gz(loose)} B gzipped`);
  assert.ok(tight.bytes <= loose.bytes, "tight mode must not be larger than the default");
  assert.equal(tight.data.mode, "offline-synthesizer");
});

// ---------- DB wrapper (in-memory fallback: Node has no indexedDB) ----------
const savingsOf = (b) => Math.max(0, b.manifest.source.originalBytes - b.manifest.gzipBytes);
const totalSavings = SAMPLE_BUNDLES.reduce((n, b) => n + savingsOf(b), 0);

await test("db: uses the in-memory fallback and seeds the sample library exactly once", async () => {
  assert.equal(typeof indexedDB, "undefined");
  assert.equal(await db.getStorageMode(), "memory");
  assert.equal((await db.getAllBundles()).length, 0);
  assert.equal(await db.seedSampleBundlesIfEmpty(), SAMPLE_BUNDLES.length);
  assert.equal(SAMPLE_BUNDLES.length, 4);
  assert.equal((await db.getAllBundles()).length, 4);
  assert.equal(await db.seedSampleBundlesIfEmpty(), 0, "a non-empty library is never re-seeded");
  const stats = await db.getStats();
  assert.equal(stats.bytesSaved, totalSavings);
  for (const b of SAMPLE_BUNDLES) assert.equal(stats[`counted:${b.manifest.id}`], 1);
  // Lookup works by content hash and by the lesson slug used in routes.
  const calc = await db.getBundle("calculus-derivatives");
  assert.ok(calc);
  assert.equal((await db.getBundle(calc.manifest.id)).lesson.id, "calculus-derivatives");
  assert.equal(await db.getBundle("missing"), undefined);
});

await test("db: saveBundleWithSavings is idempotent, including after delete + re-save and delete + re-seed", async () => {
  const b = clone(SAMPLE_BUNDLES[0]);
  assert.equal(await db.saveBundleWithSavings(b), false, "already present");
  assert.equal((await db.getStats()).bytesSaved, totalSavings);

  await db.deleteBundle(b.manifest.id);
  assert.equal(await db.getBundle(b.manifest.id), undefined);
  assert.equal(await db.saveBundleWithSavings(b), true, "re-importing a deleted bundle adds it back");
  assert.equal(await db.saveBundleWithSavings(b), false);
  assert.equal((await db.getStats()).bytesSaved, totalSavings, "re-import must not double-count savings");

  for (const x of await db.getAllBundles()) await db.deleteBundle(x.manifest.id);
  assert.equal((await db.getAllBundles()).length, 0);
  assert.equal(await db.seedSampleBundlesIfEmpty(), 4);
  assert.equal((await db.getStats()).bytesSaved, totalSavings, "re-seeding after delete must not double-count savings");

  // A brand-new bundle counts once.
  const fresh = await makeBundle();
  const expected = totalSavings + savingsOf(fresh);
  assert.equal(await db.saveBundleWithSavings(fresh), true);
  assert.equal(await db.saveBundleWithSavings(fresh), false);
  assert.equal((await db.getStats()).bytesSaved, expected);
  await db.deleteBundle(fresh.manifest.id);
  assert.equal(await db.saveBundleWithSavings(fresh), true);
  assert.equal((await db.getStats()).bytesSaved, expected);
});

await test("db: updateBundleReviewStatus recomputes the manifest hash and migrates the counted: marker", async () => {
  const original = clone(SAMPLE_BUNDLES[2]);
  const oldId = original.manifest.id;
  assert.equal(original.manifest.reviewStatus, "unreviewed");
  const before = await db.getStats();

  const same = await db.updateBundleReviewStatus(oldId, "unreviewed");
  assert.equal(same.manifest.id, oldId, "no-op when the status is unchanged");

  const reviewed = await db.updateBundleReviewStatus(oldId, "reviewed");
  assert.ok(reviewed);
  const newId = reviewed.manifest.id;
  assert.equal(reviewed.manifest.reviewStatus, "reviewed");
  assert.notEqual(newId, oldId);
  assert.equal(newId, await sha256Hex(canonicalJson({ ...reviewed.manifest, id: "" })));
  assert.equal(await verifyBundle(reviewed), true, "peers must still be able to verify the reviewed bundle");
  assert.deepEqual(reviewed.lesson, original.lesson);

  assert.equal((await db.getBundle(newId)).manifest.id, newId);
  assert.equal((await db.getAllBundles()).filter((b) => b.lesson.id === original.lesson.id).length, 1, "the record moved; no duplicate");
  assert.equal((await db.getBundle("calculus-derivatives")) !== undefined, true);

  const after = await db.getStats();
  assert.equal(after[`counted:${newId}`], 1, "marker follows the bundle to its new id");
  assert.equal(after.bytesSaved, before.bytesSaved, "review must not change savings");

  // Re-importing the reviewed bundle (even after deleting it) is not counted again.
  await db.deleteBundle(newId);
  assert.equal(await db.saveBundleWithSavings(reviewed), true);
  assert.equal((await db.getStats()).bytesSaved, before.bytesSaved);

  // And it can be flipped back; the original manifest hash is reproduced exactly.
  const back = await db.updateBundleReviewStatus(newId, "unreviewed");
  assert.equal(back.manifest.id, oldId);
  assert.equal(await verifyBundle(back), true);

  assert.equal(await db.updateBundleReviewStatus("no-such-bundle", "reviewed"), undefined);
});

// ---------- Flashcards, progress, and route-id resolution ----------
await test("generateFlashcards cleans markdown/HTML while keeping math parentheses, and sortByPriority orders correctly", () => {
  const sample = SAMPLE_BUNDLES[0].lesson;
  const cards = generateFlashcards(sample);
  assert.ok(cards.length >= 6, `expected flashcards from sample lesson, got ${cards.length}`);
  for (const c of cards) {
    assert.doesNotMatch(c.question, /\*\*|^\s*#{1,6}\s|<[^>]+>/m);
    assert.doesNotMatch(c.answer, /\*\*|^\s*#{1,6}\s|<[^>]+>/m);
  }
  const sec1 = cards.find((c) => c.id === `${sample.id}-section-rate-of-change`);
  assert.ok(sec1, "section card exists");
  assert.ok(sec1.answer.includes("100 / 2 = 50 km/h"), `expected clean prose answer, got: ${sec1.answer}`);
  assert.doesNotMatch(sec1.answer, /  /, "sentences should be joined with single spaces");

  const dirtyLesson = {
    id: "dirty",
    title: "Dirty",
    objectives: ["Understand **rate** of change with [docs](https://example.com)"],
    sections: [
      {
        id: "s1",
        heading: "## What is **f(x)**?",
        markdown: "<b>Warning</b>: Compute `(f(x + h) - f(x)) / h` for *smooth* curves.\n\n| h | val |\n| --- | --- |\n| 1 | 2 |",
        diagramIds: [],
      },
    ],
    practice: [{ question: "**Solve** `2 * x = 10`", answer: "## Steps\nDivide by 2 to get **x = 5**." }],
    summary: "Summary",
  };
  const cleaned = generateFlashcards(dirtyLesson);
  assert.ok(cleaned.length >= 2);
  for (const c of cleaned) {
    assert.doesNotMatch(c.question, /\*\*|##|`|<b>|<\/b>/);
    assert.doesNotMatch(c.answer, /\*\*|##|`|<b>|<\/b>|https:\/\/example\.com|\|/);
  }
  assert.ok(cleaned[0].answer.includes("(f(x + h) - f(x)) / h"));

  // Priority: unreviewed first, then reviewed (older/wrong-heavy before recent), mastered last
  const [c0, c1, c2] = cards;
  const now = Date.now();
  const progress = new Map([
    [c0.id, { cardId: c0.id, lessonId: sample.id, lastReviewed: now - 1000, timesCorrect: 3, timesWrong: 0, mastered: true }],
    [c1.id, { cardId: c1.id, lessonId: sample.id, lastReviewed: now - 60_000, timesCorrect: 1, timesWrong: 2, mastered: false }],
  ]);
  const sorted = sortByPriority([c0, c1, c2], progress);
  assert.equal(sorted[0].id, c2.id, "unreviewed card must come first");
  assert.equal(sorted[1].id, c1.id, "reviewed unmastered card comes next");
  assert.equal(sorted[2].id, c0.id, "mastered card must come last");
});

await test("db: updateFlashcardProgress tracks streaks, resets on wrong, and masters on 3 consecutive correct", async () => {
  const lessonId = "calculus-derivatives";
  const cardId = `${lessonId}-section-rate-of-change`;
  await db.updateFlashcardProgress(cardId, lessonId, true);
  await db.updateFlashcardProgress(cardId, lessonId, false); // wrong resets streak
  let rows = await db.getFlashcardProgress(lessonId);
  let rec = rows.find((r) => r.cardId === cardId);
  assert.ok(rec);
  assert.equal(rec.timesCorrect, 0);
  assert.equal(rec.timesWrong, 1);
  assert.equal(rec.mastered, false);

  await db.updateFlashcardProgress(cardId, lessonId, true);
  await db.updateFlashcardProgress(cardId, lessonId, true);
  await db.updateFlashcardProgress(cardId, lessonId, true);
  rows = await db.getFlashcardProgress(lessonId);
  rec = rows.find((r) => r.cardId === cardId);
  assert.ok(rec);
  assert.equal(rec.timesCorrect, 3);
  assert.equal(rec.timesWrong, 1);
  assert.equal(rec.mastered, true, "3 consecutive correct must master card even after an earlier wrong answer");
});

await test("resolveRouteId supports flashcards and prefers window.location.pathname on SW shell mismatch", () => {
  assert.equal(resolveRouteId("flashcards", "calculus-derivatives"), "calculus-derivatives");
  assert.equal(resolveRouteId("flashcards", "cs%2Dbinary%2Dsearch"), "cs-binary-search");
  const prevWindow = globalThis.window;
  try {
    globalThis.window = { location: { pathname: "/flashcards/biology-photosynthesis-atp" } };
    assert.equal(resolveRouteId("flashcards", "calculus-derivatives"), "biology-photosynthesis-atp");
    assert.equal(resolveRouteId("flashcards", undefined), "biology-photosynthesis-atp");
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

// Restore warnings for the summary line, then exit explicitly: BroadcastChannel handles can keep Node alive.
console.warn = realWarn;
process.stdout.write(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
