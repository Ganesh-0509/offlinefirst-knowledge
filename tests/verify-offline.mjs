// End-to-end smoke test against a production server.
// Run `npm run build` first, then: npm run verify:e2e
// Env: VERIFY_PORT (default 3199). If something already answers on that port it is reused and left running.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT) || 3199;
const BASE = `http://127.0.0.1:${PORT}`;

let server = null;
let failures = 0;
let passes = 0;
let warnings = 0;

async function up() {
  try {
    const r = await fetch(`${BASE}/manifest.json`, { signal: AbortSignal.timeout(1500) });
    return r.status > 0;
  } catch {
    return false;
  }
}

async function startServer() {
  if (await up()) {
    console.log(`Reusing the server already running on port ${PORT}.`);
    return;
  }
  if (!existsSync(path.join(ROOT, ".next", "BUILD_ID"))) throw new Error("No production build found. Run `npm run build` first.");
  // Same as `npx next start -p <port>`, without the shell so the process can be stopped cleanly on every OS.
  const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
  server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", OPENAI_API_KEY: "" },
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  server.on("exit", (code) => {
    if (code) log += `\n[server exited with code ${code}]`;
  });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Server exited early:\n${log}`);
    if (await up()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server did not start within 60s:\n${log}`);
}

function stopServer() {
  if (server && server.exitCode === null) server.kill();
  server = null;
}
process.on("exit", stopServer);
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopServer();
    process.exit(130);
  });
}

async function check(name, fn) {
  try {
    const note = await fn();
    passes++;
    console.log(`PASS  ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    failures++;
    console.error(`FAIL  ${name}\n      ${e && e.message ? e.message : e}`);
  }
}

const get = (p) => fetch(BASE + p, { signal: AbortSignal.timeout(30_000) });
const post = (p, body) =>
  fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });

async function main() {
  await startServer();
  console.log(`Verifying ${BASE}\n`);

  const pages = [
    "/",
    "/create",
    "/library",
    "/lesson/calculus-derivatives",
    "/tutor/calculus-derivatives",
    "/flashcards/calculus-derivatives",
    "/share",
    "/savings",
    "/mcp",
  ];
  for (const p of pages) {
    await check(`GET ${p} -> 200`, async () => {
      const r = await get(p);
      assert.equal(r.status, 200);
      assert.match(r.headers.get("content-type") ?? "", /text\/html/);
      return `${(await r.text()).length} chars`;
    });
  }

  await check("GET /manifest.json -> 200, valid PWA manifest", async () => {
    const r = await get("/manifest.json");
    assert.equal(r.status, 200);
    const m = await r.json();
    assert.ok(m.name && m.start_url && Array.isArray(m.icons) && m.icons.length > 0, "manifest needs name, start_url and icons");
  });
  await check("GET /icon.svg -> 200 SVG", async () => {
    const r = await get("/icon.svg");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<svg/);
  });
  await check("GET /og-image.svg -> 200 SVG", async () => {
    const r = await get("/og-image.svg");
    assert.equal(r.status, 200);
    const t = await r.text();
    assert.match(t, /<svg/);
    assert.doesNotMatch(t, /<script|\son[a-z]+=/i);
  });

  await check("GET /sw.js precaches core routes and handles CACHE_URLS", async () => {
    const r = await get("/sw.js");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /javascript/);
    const js = await r.text();
    const shell = js.match(/const SHELL = \[([^\]]*)\]/);
    assert.ok(shell, "SHELL precache list not found");
    for (const route of ["/", "/library", "/share", "/savings", "/create", "/mcp", "/manifest.json", "/icon.svg"]) {
      assert.ok(shell[1].includes(`"${route}"`), `SHELL does not precache ${route}`);
    }
    assert.match(js, /addEventListener\("install"/);
    assert.match(js, /addEventListener\("fetch"/);
    assert.match(js, /addEventListener\("message"/);
    assert.match(js, /CACHE_URLS/);
    assert.match(js, /\(lesson\|tutor\|flashcards\)/, "CACHE_URLS must be limited to lesson, tutor, and flashcards routes");
  });

  await check("POST /api/transcript (topic) -> deterministic transcript, no network needed", async () => {
    const r = await post("/api/transcript", { topic: "Photosynthesis in plants" });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j).slice(0, 300));
    assert.equal(j.ok, true);
    assert.ok(j.data.text.length > 50 && j.bytes > 0);
    return `source=${j.data.source}`;
  });

  await check("POST /api/transcript (Wikipedia title) -> article text", async () => {
    const r = await post("/api/transcript", { wikipediaTitle: "Photosynthesis", sourceKind: "wikipedia" });
    const j = await r.json();
    if (!j.ok && j.error?.code === "NETWORK_ERROR") {
      warnings++;
      return "SKIPPED LIVE FETCH: Wikipedia is unreachable from this machine; error was reported cleanly";
    }
    assert.equal(r.status, 200, JSON.stringify(j).slice(0, 300));
    assert.equal(j.ok, true);
    assert.equal(j.data.source, "wikipedia");
    assert.ok(j.data.text.length > 500);
    return `${j.data.text.length} chars`;
  });

  await check("POST /api/transcript rejects non-allowlisted hosts", async () => {
    const r = await post("/api/transcript", { url: "https://evil.example/watch?v=abc" });
    const j = await r.json();
    assert.equal(r.status, 400);
    assert.equal(j.ok, false);
    assert.equal(j.error.code, "INVALID_SOURCE");
  });

  await check("POST /api/generate (topic) -> verified bundle under 50KB gzipped", async () => {
    const r = await post("/api/generate", { topic: "How vaccines train the immune system" });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j).slice(0, 300));
    assert.equal(j.ok, true);
    assert.equal(j.bundle.manifest.reviewStatus, "unreviewed");
    assert.equal(j.bundle.manifest.chunkSize, 16384);
    assert.ok(j.bundle.manifest.chunks.length >= 1);
    assert.equal(j.overBudget, false);
    assert.ok(j.bundle.manifest.gzipBytes <= 51200);
    assert.ok(j.report.ratio > 1);
    for (const d of j.bundle.diagrams) assert.doesNotMatch(d.svg, /<script|<foreignobject|\son[a-z]+=/i);
    return `${j.bundle.manifest.gzipBytes} B gzipped, ratio ${j.report.ratio}x, mode ${j.mode}`;
  });

  await check("POST + GET /api/relay round trip", async () => {
    const payload = { hello: "offline", n: Math.floor(Math.random() * 1e6) };
    const r = await post("/api/relay", { payload });
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.ok, true);
    assert.match(j.code, /^[A-Za-z0-9_-]{4,32}$/);
    const g = await get(`/api/relay?code=${encodeURIComponent(j.code)}`);
    const gj = await g.json();
    assert.equal(g.status, 200);
    assert.deepEqual(gj.payload, payload);
    const dup = await post("/api/relay", { code: j.code, payload });
    assert.equal(dup.status, 409);
    const missing = await get("/api/relay?code=nope_nope_1");
    assert.equal(missing.status, 404);
  });

  await check("POST /api/mcp-tools runs calculate_compression and generate_svg_diagram", async () => {
    const c = await post("/api/mcp-tools", { tool: "calculate_compression", args: { sourceBytes: 50_000_000, packageBytes: 40_000, pricePerGB: 10 } });
    const cj = await c.json();
    assert.equal(c.status, 200);
    assert.equal(cj.ok, true);
    assert.equal(cj.data.ratio, 1250);
    assert.equal(cj.data.meets1000x, true);
    const d = await post("/api/mcp-tools", { tool: "generate_svg_diagram", args: { title: "Cycle", labels: ["Light", "Water", "Sugar"], type: "flow" } });
    const dj = await d.json();
    assert.equal(d.status, 200);
    assert.match(dj.data.svg, /^<svg/);
    assert.doesNotMatch(dj.data.svg, /<script/i);
    const bad = await post("/api/mcp-tools", { tool: "nope" });
    assert.equal(bad.status, 400);
  });
}

try {
  await main();
} catch (e) {
  failures++;
  console.error(`FAIL  setup\n      ${e && e.message ? e.message : e}`);
} finally {
  stopServer();
}

console.log(`\n${passes} passed, ${failures} failed${warnings ? `, ${warnings} skipped (network)` : ""}`);
process.exit(failures ? 1 : 0);
