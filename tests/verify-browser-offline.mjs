// Real-browser offline verification (Chrome or Edge, via playwright-core) against a production build.
// Run `npm run build` first, then: npm run verify:browser
// Env: VERIFY_BROWSER_PORT (default 3198), CHROME_PATH (browser executable), HEADED=1 to watch it run.
//
// Check 1: service worker + airplane mode: lesson (Markdown table, SVG diagram) and offline tutor.
// Check 2: BroadcastChannel P2P between two tabs, with no network.
// Check 3: load time of a lesson on an emulated 0.5 Mbps link (requirement R9.1, under 5000 ms).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_BROWSER_PORT) || 3198;
const BASE = `http://localhost:${PORT}`;
const LESSON = "calculus-derivatives";
const BUDGET_MS = 5000;

let server = null;
let browser = null;
let passes = 0;
let failures = 0;

async function up() {
  try {
    const r = await fetch(`${BASE}/manifest.json`, { signal: AbortSignal.timeout(1500) });
    return r.status > 0;
  } catch {
    return false;
  }
}

async function startServer() {
  if (await up()) throw new Error(`Port ${PORT} is already in use. Stop that server or set VERIFY_BROWSER_PORT.`);
  if (!existsSync(path.join(ROOT, ".next", "BUILD_ID"))) throw new Error("No production build found. Run `npm run build` first.");
  const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
  server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", OPENAI_API_KEY: "" },
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Server exited early:\n${log}`);
    if (await up()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server did not start within 60s:\n${log}`);
}

function stopServer() {
  if (server && server.exitCode === null) {
    if (process.platform === "win32" && server.pid) {
      try {
        spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        server.kill();
      }
    } else server.kill();
  }
  server = null;
}
process.on("exit", stopServer);
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopServer();
    process.exit(130);
  });
}

async function launchBrowser() {
  const headless = process.env.HEADED !== "1";
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter((p) => p && existsSync(p));
  const errors = [];
  for (const executablePath of candidates) {
    try {
      return await chromium.launch({ executablePath, headless });
    } catch (e) {
      errors.push(`${executablePath}: ${e.message.split("\n")[0]}`);
    }
  }
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless });
    } catch (e) {
      errors.push(`channel ${channel}: ${e.message.split("\n")[0]}`);
    }
  }
  throw new Error(`No Chrome or Edge found. Set CHROME_PATH.\n  ${errors.join("\n  ")}`);
}

async function check(name, fn) {
  try {
    const note = await fn();
    passes++;
    console.log(`PASS  ${name}${note ? `\n      ${note}` : ""}`);
  } catch (e) {
    failures++;
    console.error(`FAIL  ${name}\n      ${e && e.message ? e.message : e}`);
  }
}

/** Reads rows from the app's IndexedDB inside the page. */
const readStore = (page, store) =>
  page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("offlinefirst");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction(name).objectStore(name).getAll();
          req.onsuccess = () => {
            open.result.close();
            resolve(req.result);
          };
          req.onerror = () => reject(req.error);
        };
      }),
    store,
  );

async function main() {
  await startServer();
  browser = await launchBrowser();
  console.log(`Browser ${browser.version()} against ${BASE}\n`);

  // One persistent context for checks 1 and 2: same storage, service worker and BroadcastChannel scope.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  context.on("page", (p) => p.on("pageerror", (e) => pageErrors.push(`${p.url()} :: ${e.message}`)));
  let title = "";

  await check("1. Service worker, offline lesson with table + diagram, offline tutor", async () => {
    const page = await context.newPage();
    await page.goto(`${BASE}/library`, { waitUntil: "load" });
    const swScope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(swScope, `${BASE}/`);
    await page.waitForFunction(() => document.querySelectorAll('a[href^="/lesson/"]').length >= 4, null, { timeout: 15_000 });
    assert.equal(await page.locator('a[href^="/lesson/"]').count(), 4, "expected 4 seeded sample cards");

    // The worker caches lesson and tutor shells for every stored lesson, plus each route's JS chunk.
    // Nothing below visits /tutor or /share while online, so this is what makes them open offline.
    await page.waitForFunction(
      async (id) => {
        if (!(await caches.match(`/lesson/${id}`)) || !(await caches.match(`/tutor/${id}`))) return false;
        const urls = (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat();
        return ["/app/tutor/", "/app/share/", "/app/lesson/"].every((p) => urls.some((u) => u.includes("/_next/static/chunks") && u.includes(p)));
      },
      LESSON,
      { timeout: 20_000 },
    );

    await page.goto(`${BASE}/lesson/${LESSON}`, { waitUntil: "load" });
    const h1 = page.locator("h1").first();
    await h1.waitFor({ timeout: 15_000 });
    title = (await h1.innerText()).trim();
    assert.ok(title.length > 3, "lesson title missing");
    await page.locator("table").first().waitFor({ timeout: 10_000 });
    assert.ok((await page.locator("table th").count()) >= 2, "Markdown table has no header cells");
    assert.ok((await page.locator("table td").count()) >= 2, "Markdown table has no body cells");
    const img = page.locator('img[src^="data:image/svg+xml"]').first();
    await img.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.images].some((i) => i.src.startsWith("data:image/svg+xml") && i.complete && i.naturalWidth > 0), null, { timeout: 10_000 });
    // Let static chunks finish landing in the worker cache before the network goes away.
    await page.waitForTimeout(1500);
    await page.close();

    await context.setOffline(true);

    const offline = await context.newPage();
    await offline.goto(`${BASE}/lesson/${LESSON}`, { waitUntil: "load" }); // a real navigation with no network
    await offline.reload({ waitUntil: "load" });
    await offline.locator("h1").first().waitFor({ timeout: 15_000 });
    assert.equal((await offline.locator("h1").first().innerText()).trim(), title);
    await offline.locator("table").first().waitFor({ timeout: 10_000 });
    const badge = offline.locator('header [role="status"]');
    await badge.waitFor();
    assert.match(await badge.innerText(), /Offline/);
    await offline.locator('img[src^="data:image/svg+xml"]').first().scrollIntoViewIfNeeded();
    await offline.waitForFunction(() => [...document.images].some((i) => i.src.startsWith("data:image/svg+xml") && i.complete && i.naturalWidth > 0), null, { timeout: 10_000 });
    assert.equal(await offline.evaluate(() => navigator.onLine), false);
    await offline.close();

    const tutor = await context.newPage();
    await tutor.goto(`${BASE}/tutor/${LESSON}`, { waitUntil: "load" });
    await tutor.getByRole("button", { name: /Ask the tutor/i }).click();
    const dialog = tutor.getByRole("dialog");
    await dialog.waitFor();
    const ask = async (q) => {
      await dialog.getByLabel("Question").fill(q);
      await dialog.getByLabel("Question").press("Enter");
      await dialog.getByText(q, { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "Send" }).waitFor();
    };

    await ask("What is a derivative?");
    await tutor.waitForFunction(
      () => {
        const t = document.querySelector('[role="dialog"]')?.textContent ?? "";
        return /derivative/i.test(t.replace("What is a derivative?", "")) && !/isn.t covered/i.test(t);
      },
      null,
      { timeout: 15_000 },
    );
    const grounded = await dialog.innerText();
    assert.doesNotMatch(grounded, /isn['’]t covered|not covered/i, "an in-lesson question was refused");

    await ask("What is the capital of France?");
    await tutor.waitForFunction(() => /isn.t covered|not covered/i.test(document.querySelector('[role="dialog"]')?.textContent ?? ""), null, { timeout: 15_000 });
    assert.match(await dialog.innerText(), /isn['’]t covered in the lesson|not covered/i);
    await tutor.close();

    assert.deepEqual(pageErrors, [], `uncaught page errors while offline:\n${pageErrors.join("\n")}`);
    return `"${title}": table, SVG and tutor all worked with the network off; 0 uncaught page errors`;
  });

  await check("2. Cross-tab BroadcastChannel P2P transfer with no network", async () => {
    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto(`${BASE}/share`, { waitUntil: "load" });
    await b.goto(`${BASE}/share`, { waitUntil: "load" });
    await a.waitForFunction(() => document.querySelectorAll("select option").length > 4, null, { timeout: 15_000 });
    assert.equal(await a.evaluate(() => navigator.onLine), false);

    const beforeRows = await readStore(b, "stats");
    const stat = (rows, key) => rows.find((r) => r.key === key)?.value ?? 0;
    const fromBefore = stat(beforeRows, "bytesFromPeers");
    const toBefore = stat(beforeRows, "bytesToPeers");

    // Tab A: choose the lesson and start seeding.
    await a.locator("select").first().selectOption({ label: title });
    await a.getByRole("button", { name: /Start seeding/i }).click();
    await a.getByText(/Seeding on this device/i).waitFor();

    // Tab B: discovers the peer and its lesson, then fetches it chunk by chunk.
    const get = b.getByRole("button", { name: "Get", exact: true }).first();
    await get.waitFor({ timeout: 15_000 });
    await get.click();
    await b.getByText(/Saved .* via broadcast\. Hashes verified\./).waitFor({ timeout: 20_000 });
    const progress = (await b.locator('section[aria-label="Transfer progress"]').innerText()).replace(/\s+/g, " ");
    const m = progress.match(/(\d+)\/(\d+) chunks verified/);
    assert.ok(m && m[1] === m[2] && Number(m[2]) >= 1, `progress: ${progress}`);
    assert.match(progress, /broadcast/);

    // The receiving tab stored the bundle and recorded peer traffic; the seeding tab recorded what it sent.
    await b.waitForFunction(
      async () => {
        const open = indexedDB.open("offlinefirst");
        const rows = await new Promise((res) => {
          open.onsuccess = () => {
            const q = open.result.transaction("stats").objectStore("stats").getAll();
            q.onsuccess = () => {
              open.result.close();
              res(q.result);
            };
          };
        });
        const v = (k) => rows.find((r) => r.key === k)?.value ?? 0;
        return v("bytesFromPeers") > 0 && v("bytesToPeers") > 0;
      },
      null,
      { timeout: 10_000 },
    );
    const afterRows = await readStore(b, "stats");
    const received = stat(afterRows, "bytesFromPeers") - fromBefore;
    const sent = stat(afterRows, "bytesToPeers") - toBefore;
    assert.ok(received > 0 && received === sent, `received ${received} B, sent ${sent} B`);
    const stored = (await readStore(b, "bundles")).filter((r) => r.lesson?.id === LESSON);
    assert.equal(stored.length, 1, "bundle missing from IndexedDB or duplicated");
    assert.equal(await a.evaluate(() => navigator.onLine), false);
    assert.deepEqual(pageErrors, [], `uncaught page errors:\n${pageErrors.join("\n")}`);
    await a.close();
    await b.close();
    return `${m[2]} chunk(s), ${received} B moved tab to tab over BroadcastChannel; bundle present in IndexedDB (both tabs share one origin store, so storage is confirmed by the peer-traffic counters and the "Hashes verified" notice)`;
  });

  await context.close();

  await check("3. 0.5 Mbps throttled load of a lesson (R9.1)", async () => {
    const fresh = await browser.newContext({ viewport: { width: 412, height: 915 } });
    try {
      const page = await fresh.newPage();
      const cdp = await fresh.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 100, downloadThroughput: 62_500, uploadThroughput: 62_500 });
      let wireBytes = 0;
      cdp.on("Network.loadingFinished", (e) => (wireBytes += e.encodedDataLength));
      const t0 = Date.now();
      await page.goto(`${BASE}/lesson/${LESSON}`, { waitUntil: "load" });
      const loadMs = Date.now() - t0;
      await page.locator("h1").first().waitFor({ timeout: 30_000 });
      await page.locator("table").first().waitFor({ timeout: 30_000 });
      const readableMs = Date.now() - t0;
      console.log(`      load event ${loadMs} ms, lesson title + table visible ${readableMs} ms, ${(wireBytes / 1024).toFixed(0)} KB over the wire`);
      assert.ok(readableMs < BUDGET_MS, `lesson readable after ${readableMs} ms, budget ${BUDGET_MS} ms`);
      return `lesson readable in ${readableMs} ms on a 0.5 Mbps / 100 ms link (budget ${BUDGET_MS} ms)`;
    } finally {
      await fresh.close();
    }
  });
}

try {
  await main();
} catch (e) {
  failures++;
  console.error(`FAIL  setup\n      ${e && e.stack ? e.stack : e}`);
} finally {
  try {
    await browser?.close();
  } catch {
    /* already closed */
  }
  stopServer();
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
