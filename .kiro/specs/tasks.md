# Implementation Tasks

Sequenced. Each task lists the requirement it satisfies. Check boxes as completed.

## Phase 0: Foundation
- [x] 0.1 Install dependencies, verify `npm run typecheck` and `npm run lint` pass. (R9)
- [x] 0.2 Create `app/layout.tsx`, `app/globals.css` (Tailwind v4 `@import "tailwindcss"`), `app/page.tsx`.
- [x] 0.3 Define `lib/types.ts` from design.md section 3.

## Phase 1: Content pipeline (server)
- [x] 1.1 TranscriptAgent: `lib/agents/transcript.ts`, `app/api/transcript/route.ts`. (R1.1, R1.2)
- [x] 1.2 LessonAgent with OpenAI and deterministic fallback. (R1.3-R1.5)
- [x] 1.3 DiagramAgent with SVG sanitizer. (R2)
- [x] 1.4 CompressionAgent: size, gzip, ratio, cost report. (R3, R7)
- [x] 1.5 Bundle packer: canonical JSON, chunking, hashes, manifest. (R3.1)
- [x] 1.6 `app/api/generate/route.ts` orchestrating the pipeline.

## Phase 2: Offline storage and reader
- [x] 2.1 `lib/db`: typed IndexedDB wrapper with in-memory fallback. (R4.1, R4.4)
- [x] 2.2 `public/sw.js` and registration; the app posts `CACHE_URLS` for every stored lesson so `/lesson/<id>`, `/tutor/<id>`, and `/flashcards/<id>` open offline. (R4.2)
- [x] 2.3 `/library` and `/lesson/[id]` pages with safe Markdown rendering. (R4, R9.4)
- [x] 2.4 Offline indicator and availability badges. (R4.3)

## Phase 3: P2P
- [x] 3.1 BroadcastChannel transport and manifest exchange. (R6.1, R6.4)
- [x] 3.2 WebRTC DataChannel transport with manual signaling (copy/paste `KIRO1RTC:` codes; the manifest fingerprint is an 8x8 MatrixBadge, not a QR code). (R6.1)
- [x] 3.3 Chunk verification and peer trust. (R6.2, R6.3)
- [x] 3.4 Fallback chain: relay (durable via Vercel KV / Upstash when configured), compact `KIROZ:` token, server, file import/export. (R6.5)
- [x] 3.5 `/share` UI with progress.

## Phase 4: Offline tutor
- [x] 4.1 WebLLM worker wrapper and model cache check. (R5.2)
- [x] 4.2 Section retrieval (BM25) for context. (R5.1)
- [x] 4.3 Grounded prompt and "not in lesson" behavior. (R5.3)
- [x] 4.4 Extractive fallback without WebGPU. (R5.4)
- [x] 4.5 Chat persistence on-device. (R5.5)

## Phase 5: Savings and polish
- [x] 5.1 `/savings` dashboard. (R7)
- [x] 5.2 0.5 Mbps throttled load test. (R9.1) Measured with `npm run verify:browser` (Chrome 158, CDP `Network.emulateNetworkConditions`: 62,500 B/s down and up, 100 ms latency, cache disabled, cold profile): `/lesson/calculus-derivatives` fires `load` at about 2.85 s and has its title and table visible at 3.2 to 3.3 s (about 160 KB over the wire), under the 5 s budget. Three runs: 3300, 3308, 3243 ms. A Lighthouse audit was not run.
- [ ] 5.3 Low-end Android check. (R9.2)
- [ ] 5.4 Demo script rehearsal: video vs 50KB, offline tutor, P2P transfer.

## Phase 6: Tooling
- [x] 6.1 MCP server with 4 tools. (R8)
- [x] 6.2 Kiro agents, hooks, steering, specs.
- [x] 6.3 Keep specs in sync with code (spec-sync hook).
- [x] 6.4 `offlinefirst-bundle-contract` skill; `offlinefirst` MCP server on both builder agents; all agents pass `kiro-cli agent validate`.

## Phase 7: Verification and judge readiness
- [x] 7.1 `tests/pbt.mjs`: 7 properties (bundle integrity, SVG sanitizer, compression, sample budget, MCP protocol, BM25 retrieval, diagram personalization).
- [x] 7.2 `tests/verify-offline.mjs` (`npm run verify:e2e`): pages, PWA files, service worker and API routes against `next start`.
- [x] 7.3 GitHub Actions CI (`.github/workflows/ci.yml`).
- [x] 7.4 `docs/JUDGES.md` and `docs/KIRO_USAGE.md`.
- [x] 7.5 `tests/p2p-and-storage.test.mjs` (`npm run test:unit`): 21 unit tests for tokens, SVG/size/hash rejection, in-process BroadcastChannel transfer, bad-chunk blacklisting, offline `generateLesson` (including `tight: true`), the in-memory DB (seeding, savings idempotency, review-status hash recomputation, `counted:` migration, flashcard progress streaks), flashcard generation/priority sorting, and `resolveRouteId`. Loads the TypeScript through `tests/ts-loader.mjs`.
- [x] 7.6 `tests/verify-browser-offline.mjs` (`npm run verify:browser`): real Chrome via `playwright-core`. Airplane-mode lesson (table, SVG, Offline badge) and tutor (grounded answer, refusal), two-tab BroadcastChannel transfer, and the 0.5 Mbps load timing. It found that the service worker never cached route JS chunks, so `/tutor/<id>` and `/share` failed offline unless first opened online. Fixed in `public/sw.js` (`cachePage`).
- [x] 7.7 CI runs `npm run test:unit`, `npm run verify:e2e` and `npm run verify:browser` after the build.
