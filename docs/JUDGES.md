# Judges: 60-second verification path

**Live Deployed App:** [https://offlinefirst-knowledge.vercel.app/](https://offlinefirst-knowledge.vercel.app/) (zero-setup live preview; everything below also runs locally with no API key, except YouTube/Wikipedia ingestion which requires a network connection).

Setup (about 30 seconds, Node 24 recommended):

```bash
npm ci
npm run build && npm start      # http://localhost:3000
```

Use `npm run dev` if you only want to look around. The service worker only registers in a production build.

## 1. Zero-key offline samples, tables and SVG

1. Open `/library`. Four sample lessons ship in the app (calculus, algebra, biology, computer science). No key, no network call.
2. Open `/lesson/calculus-derivatives`.
3. Check that Markdown tables render as tables, SVG diagrams render inline with their captions, and the "unreviewed" label is visible.
4. Open `/savings` to see the computed ratio (`sourceBytes / gzipBytes`) for each lesson.

Expected: each lesson is under 50 KB gzipped, each SVG under 4 KB.

## 2. Airplane-mode reload

1. With `npm start` running, load `/`, `/library` and `/lesson/calculus-derivatives` once while online. The service worker precaches the core routes and caches each stored lesson and tutor route.
2. In browser dev tools, tick Network, Offline (or turn on airplane mode).
3. Reload each page, then open `/tutor/calculus-derivatives` and ask a question.

Expected: every page loads. The tutor answers from the lesson with no network request. Without WebGPU or a cached model it uses extractive BM25 search and says so.

## 3. Live Wikipedia and YouTube compression

1. Open `/create`.
2. Choose Wikipedia and enter a title such as `Photosynthesis`, or paste a YouTube URL.
3. Generate. The server fetches the article text (MediaWiki plain-text extract) or the video captions, builds the lesson and diagrams, and returns a verified bundle.

Expected: a compression report with a computed ratio. Without `OPENAI_API_KEY` the lesson is a deterministic outline built from the source sentences. The source size for Wikipedia is an estimate (a flat video-equivalent), so its ratio is indicative. If a YouTube video has no captions, use a Wikipedia title or paste text instead.

## 4. Cross-tab SHA-256 P2P transfer

1. Open `/share` in two tabs of the same browser.
2. In tab A, open the Send panel, choose a lesson and start seeding. The page shows an 8x8 matrix badge derived from the manifest id (a visual fingerprint, not a QR code).
3. In tab B, open the Receive panel and request the lesson from the nearby tab. The manifest arrives first, then only the missing 16 KB chunks.

Expected: tab B shows chunk progress, every chunk is checked against its SHA-256 in the manifest, the manifest id is checked, and the lesson appears in tab B's library. A peer that sends a bad chunk is dropped. Cross-device options (WebRTC copy/paste codes, relay code, token, file) are on the same page.

## 5. Automated checks

```bash
npm test             # 7 property-based tests, 60 randomized trials each (PBT_SEED=<n> reproduces a run)
npm run test:unit    # 21 unit tests: P2P tokens (KIRO1/KIROZ) and verification, bad-peer blacklisting, offline lesson budget, DB v2 flashcards/savings idempotency, TeX stripping
npm run build        # required before verify:e2e and verify:browser
npm run verify:e2e   # starts `next start` on port 3199, checks pages, PWA files, service worker and API routes, then stops it
npm run verify:browser # real Chrome on port 3198: airplane-mode lesson + tutor, two-tab P2P transfer, 0.5 Mbps load time
npm run mcp          # starts the stdio MCP server (JSON-RPC 2.0); test 5 in npm test drives it
```

`verify:e2e` checks HTTP 200 on all nine pages (`/`, `/create`, `/library`, `/lesson/...`, `/tutor/...`, `/flashcards/...`, `/share`, `/savings`, `/mcp`), `/manifest.json`, `/sw.js`, `/icon.svg` and `/og-image.svg`, confirms `/sw.js` precaches the core routes and handles `CACHE_URLS`, and exercises `/api/transcript` (topic and Wikipedia), `/api/generate`, `/api/relay` (POST then GET) and `/api/mcp-tools`. If Wikipedia is unreachable from the machine, that one check is reported as skipped, not passed.

`verify:browser` needs Chrome or Edge (set `CHROME_PATH` if it is not in a standard location). It switches the browser context to offline, reloads the lesson, checks the Markdown table, SVG diagram and the "Offline" badge, asks the tutor one question the lesson answers and one it does not, then opens two tabs on `/share` and moves a lesson between them. Last, a fresh browser profile loads the lesson on an emulated 0.5 Mbps link with 100 ms latency. Measured on the author's machine: lesson readable in about 3.2 to 3.3 s (budget 5 s). The low-end Android check (task 5.3) has not been run.

Also run on every push by GitHub Actions: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:unit`, `npm run build`, `npm run verify:e2e`, `npm run verify:browser`.

## Where to look next

- [docs/KIRO_USAGE.md](KIRO_USAGE.md): how Kiro was used, mapped to the Kiroween rules.
- `.kiro/specs/`: requirements (EARS), design, tasks and one spec per agent.
- `lib/bundle-hash.ts`, `lib/agents/diagram.ts`: bundle format and SVG sanitizer.
