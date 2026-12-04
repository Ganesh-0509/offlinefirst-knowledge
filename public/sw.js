/* OfflineFirst Knowledge service worker.
 * - Precache the app shell.
 * - Cache-first for static assets (/_next/static, icons, manifest).
 * - Network-first for navigations, falling back to cache, then a cached page of the same section, then /library.
 * - Never touches /api/*, non-GET requests, RSC data requests or cross-origin requests (WebLLM manages its own cache).
 * Lesson content itself lives in IndexedDB; /lesson/[id], /tutor/[id], and /flashcards/[id] are one client-rendered shell each.
 */
const VERSION = "v4";
const SHELL_CACHE = `offlinefirst-shell-${VERSION}`;
const PAGES_CACHE = `offlinefirst-pages-${VERSION}`;
const STATIC_CACHE = `offlinefirst-static-${VERSION}`;
const KEEP = [SHELL_CACHE, PAGES_CACHE, STATIC_CACHE];
const SHELL = ["/", "/library", "/share", "/savings", "/create", "/mcp", "/manifest.json", "/icon.svg"];

// A page cached on its own is useless offline without its route chunk. Read the script/style URLs out of the
// page HTML and put them in the static cache, so a route that was never opened online still hydrates.
async function cachePage(cache, url) {
  const response = await fetch(url);
  if (!response.ok) return;
  const html = await response.clone().text();
  await cache.put(url, response);
  const assets = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+\.(?:js|css))"/g)) assets.add(m[1]);
  const statics = await caches.open(STATIC_CACHE);
  await Promise.all([...assets].map((a) => statics.match(a).then((hit) => hit || statics.add(a)).catch(() => undefined)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // Cache each URL on its own so one failure (for example /create offline-only) does not abort install.
      .then((cache) => Promise.all(SHELL.map((url) => cachePage(cache, url).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("offlinefirst-") && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The app asks us to cache lesson/tutor/flashcards shells so every local lesson route opens in airplane mode.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "CACHE_URLS" || !Array.isArray(data.urls)) return;
  const urls = data.urls.filter((u) => typeof u === "string" && /^\/(lesson|tutor|flashcards)\/[\w.-]+$/.test(u)).slice(0, 200);
  event.waitUntil(
    caches.open(PAGES_CACHE).then((cache) => Promise.all(urls.map((u) => cachePage(cache, u).catch(() => undefined)))),
  );
});

function isStatic(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.json" ||
    /\.(?:woff2?|ttf|otf|png|jpg|jpeg|svg|ico|webp)$/.test(url.pathname)
  );
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
  }
  return response;
}

async function networkFirstNavigation(request) {
  const url = new URL(request.url);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      const cacheName = SHELL.includes(url.pathname) ? SHELL_CACHE : PAGES_CACHE;
      caches.open(cacheName).then((c) => c.put(url.pathname, copy));
    }
    return response;
  } catch {
    const exact = await caches.match(url.pathname);
    if (exact) return exact;
    // Dynamic routes share one shell per section; the page reads the lesson id from the URL.
    const section = url.pathname.startsWith("/lesson/")
      ? "/lesson/"
      : url.pathname.startsWith("/tutor/")
        ? "/tutor/"
        : url.pathname.startsWith("/flashcards/")
          ? "/flashcards/"
          : null;
    if (section) {
      const cache = await caches.open(PAGES_CACHE);
      for (const key of await cache.keys()) {
        if (new URL(key.url).pathname.startsWith(section)) {
          const hit = await cache.match(key);
          if (hit) return hit;
        }
      }
    }
    return (
      (await caches.match("/library")) ||
      new Response("You are offline and this page is not saved yet. Open it once while online.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" },
      })
    );
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.searchParams.has("_rsc") || request.headers.get("RSC") === "1") return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (isStatic(url)) {
    event.respondWith(cacheFirst(request).catch(() => caches.match(request).then((r) => r || Response.error())));
  }
});
