# OfflineFirst Knowledge

[![CI](https://github.com/Ganesh-0509/offlinefirst-knowledge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ganesh-0509/offlinefirst-knowledge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Kiroween 2026](https://img.shields.io/badge/Kiroween_2026-Frankenstein-8b5cf6.svg)](https://kiroween.devpost.com)
[![Built with Kiro](https://img.shields.io/badge/Built_with-Kiro-0ea5e9.svg)](https://kiro.dev)
[![Offline-First PWA](https://img.shields.io/badge/PWA-Offline--First-f59e0b.svg)](#features-and-application-routes)

![OfflineFirst Knowledge — 50 MB video to 50 KB lesson](public/og-image.png)

Lessons about 1000x smaller than video, readable with no connection, tutored by an on-device AI, and passed between devices without a server.

**Live App:** [https://offlinefirst-knowledge.vercel.app](https://offlinefirst-knowledge.vercel.app/) · **Repository:** [https://github.com/Ganesh-0509/offlinefirst-knowledge](https://github.com/Ganesh-0509/offlinefirst-knowledge)

Try it live: [Sample Calculus Lesson](https://offlinefirst-knowledge.vercel.app/lesson/calculus-derivatives) · [Flashcards](https://offlinefirst-knowledge.vercel.app/flashcards/calculus-derivatives) · [Offline AI Tutor](https://offlinefirst-knowledge.vercel.app/tutor/calculus-derivatives) · [Generate from YouTube/Wiki](https://offlinefirst-knowledge.vercel.app/create) · [P2P Share](https://offlinefirst-knowledge.vercel.app/share) · [MCP Workbench](https://offlinefirst-knowledge.vercel.app/mcp)

Reviewing this project? Start with [docs/JUDGES.md](docs/JUDGES.md) (60-second verification path) and [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md) (how Kiro was used).

## Table of Contents

- [Overview](#overview)
- [The Frankenstein Architecture](#the-frankenstein-architecture)
- [Features and Application Routes](#features-and-application-routes)
- [The 6 Specialized Agents](#the-6-specialized-agents)
- [How Kiro Was Used](#how-kiro-was-used)
- [For Judges](#for-judges)
- [Quick Start](#quick-start)
- [Verification and Testing](#verification-and-testing)
- [Security and Privacy Model](#security-and-privacy-model)
- [Contributing](#contributing)
- [License](#license)

## Overview

About 2.3 billion people cannot reliably stream video. Rural links can run at 0.5 Mbps, mobile data can cost $5-10 per GB, and power cuts interrupt streaming for hours a day.

| | Video lesson | OfflineFirst lesson |
| --- | --- | --- |
| Size | ~50 MB | ~50 KB (budget, gzipped) |
| Cost at $10/GB | ~$0.50 | ~$0.0005 |
| Re-read | download again | 0 KB, stored locally |
| 100 lessons | ~$50 | ~$0.05 to $0.50 |

The ratio is computed for every lesson (`sourceBytes / packageBytes`), not claimed. A lesson is a Markdown text plus a few tiny SVG diagrams. Once it is on a device it works in airplane mode, can be asked questions by a local tutor, and can be handed to a neighbour's device over WebRTC.

### Measured Benchmarks (Verified in CI & Chrome 158)

| Metric | Measured Result | Where |
| --- | --- | --- |
| **4 bundled STEM lessons (gzipped)** | `2,729 B – 3,267 B` (`6,805 B – 8,778 B` raw) | `lib/sample-bundles.ts` |
| **Inline SVG diagram sizes** | `675 B – 1,812 B` in samples (strict `< 4 KB` cap) | `lib/agents/diagram.ts` |
| **0.5 Mbps / 100 ms cold load (Chrome CDP)** | `2.91 s` `load`, `3.47 s` readable (`169 KB` wire) | `npm run verify:browser` |
| **Automated verification suite** | `7/7` PBT (`60` trials each), `21/21` unit, `19/19` HTTP E2E, `3/3` Chrome E2E | `.github/workflows/ci.yml` |

## The Frankenstein Architecture

Three dead or dismissed technologies stitched into one app.

```
Server (online, once)                    Student device (offline)
TranscriptAgent -> LessonAgent  ------>  IndexedDB  <---- P2PAgent <--> peers
                \-> DiagramAgent            ^   |        (BroadcastChannel,
CompressionAgent (size report)              |   v         WebRTC, relay, file)
                                         QAAgent (WebLLM in a Web Worker)
```

| Era | Technology | Why it died or clashed | How it is revived here |
| --- | --- | --- | --- |
| 1999-2001 | Napster, BitTorrent style P2P | Streaming won; decentralised chaos | Signed, versioned bundles with a manifest and SHA-256 per 16 KB chunk, moved over WebRTC DataChannel and BroadcastChannel |
| 1950s-2001 | Textbooks and SVG | Passive text lost to video | Compact Markdown lessons, tiny sanitized SVG diagrams, practice questions, plus an interactive tutor |
| 2026 | On-device LLMs | Data hungry | A quantized model downloads once, then answers with zero network; keyword search fallback without WebGPU |

Design rule: the bundle is the unit of storage, transfer, verification and tutoring. Failure degrades one layer at a time: AI off, still readable. P2P off, server download. Server off, peers. Everything off, local library.

## Features and Application Routes

| Route | Purpose |
| --- | --- |
| `/` | Landing page and bandwidth simulator |
| `/create` | Generate a lesson from a YouTube URL, a Wikipedia article title (plain-text extract from the MediaWiki API), a topic, or pasted text. Needs network except for pasted text and topics |
| `/library` | Lessons stored on this device, import and export |
| `/lesson/[id]` | Read a lesson with diagrams, practice problems and the tutor drawer |
| `/flashcards/[id]` | Active-recall flashcards generated from a lesson, with spaced-repetition priority |
| `/tutor/[id]` | Full-screen offline tutor for one lesson |
| `/share` | Send and receive lessons: nearby tabs, WebRTC, relay code, compact token, file |
| `/savings` | Bytes and money saved compared with the source video |
| `/mcp` | Interactive MCP workbench to test all 6 agents and 4 tools visually |
| `/api/transcript` | Server: fetch a YouTube transcript, Wikipedia article, or topic extract |
| `/api/generate` | Server: build lesson and diagrams |
| `/api/relay` | Server: optional relay fallback when WebRTC cannot connect |
| `/api/mcp-tools` | Server: JSON-RPC style tool execution endpoint behind `/mcp` |

Four sample lessons (calculus, algebra, biology, computer science) ship with the app and work without any key.

## The 6 Specialized Agents

| Agent | Runs | Input | Output | Source |
| --- | --- | --- | --- | --- |
| TranscriptAgent | server | YouTube URL or Wikipedia title | `Transcript` | `lib/agents/transcript.ts` |
| LessonAgent | server | `Transcript` | `Lesson` | `lib/agents/lesson.ts` |
| DiagramAgent | server | `Lesson` | `Diagram[]` (sanitized SVG) | `lib/agents/diagram.ts` |
| CompressionAgent | server and client | bundle | `CompressionReport` | `lib/agents/compression.ts` |
| P2PAgent | client | bundle manifest | transferred bundle | `lib/agents/p2p.ts` |
| QAAgent | client, offline | question and `Lesson` | grounded answer | `lib/agents/qa.ts`, `qa.worker.ts`, `bm25.ts` |

Every agent returns `{ ok: true, data, bytes } | { ok: false, error }` and never throws across its boundary.

## How Kiro Was Used

Organised around the Kiroween judging criteria. Everything below is committed under [`.kiro/`](.kiro). The full write-up is in [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md).

### Kiro CLI and custom agents

Three custom agents in `.kiro/agents/*.json`, each scoped to one slice of the build and wired to the project MCP server:

- `backend-architect`: the server pipeline (Transcript, Lesson, Diagram, Compression agents and API routes).
- `frontend-builder`: the offline Next.js UI, IndexedDB layer, service worker, P2P client and WebLLM tutor.
- `qa-verifier`: read-only reviewer that checks code against the requirements, safety rules and the 50 KB budget.

### Spec-driven development

`.kiro/specs/requirements.md`, `design.md` and `tasks.md` define the system, and `.kiro/specs/agents/*.md` holds one spec per agent (input, output, failure modes, fallbacks). The shared `Result` contract and the size budget were fixed in the specs before code, so the agents could be built independently and still fit together.

### Steering docs

Four always-on files in `.kiro/steering/`: `project-overview.md` (mission and budget), `tech-stack.md` (what may and may not be used), `frankenstein-architecture.md` (the stitch and the degradation order) and `agent-guidelines.md` (contracts, safety and fallback rules). They keep generated code consistent, for example by always sanitizing SVG and never importing client-only modules on the server.

### Agent hooks

Three hooks in `.kiro/hooks/`:

- `on-save-typecheck`: runs `tsc --noEmit` when a `.ts` or `.tsx` file is saved.
- `spec-sync`: after a source save, asks the agent to update the specs and tick tasks if behavior changed.
- `on-commit`: before a `git commit`, syntax-checks the MCP server and blocks the commit if it is broken.

### MCP server

`.kiro/mcp/offlinefirst-mcp.mjs` is a zero-dependency stdio JSON-RPC 2.0 server registered in `.kiro/settings/mcp.json`. Its four tools (`extract_transcript`, `generate_lesson_outline`, `generate_svg_diagram`, `calculate_compression`) let Kiro prototype lesson content and compute real compression ratios while building, instead of estimating them.

### Skill

`.kiro/skills/offlinefirst-bundle-contract/SKILL.md` documents the bundle schema, 16 KB SHA-256 chunking, SVG allowlist and 50 KB budget so agents apply the same rules.

### Kiro Power

`powers/offlinefirst/` bundles the MCP server wiring and the bundle-contract steering as an installable Kiro Power. Install it from the repo root with `kiro-cli powers install ./powers/offlinefirst`. See [powers/offlinefirst/README.md](powers/offlinefirst/README.md).

### Property-based testing

`tests/pbt.mjs` runs seven properties, 60 randomized trials each by default, with a seeded generator (`PBT_SEED` reproduces a run):

1. Bundle integrity: canonical JSON is key-order independent, every 16 KB chunk matches its SHA-256, the manifest id is consistent, and changing one character of content or manifest fails verification.
2. SVG sanitizer safety: random hostile SVG (`<script>`, `<foreignObject>`, `<image>`, `on*` handlers, `javascript:` URIs, external `url(...)`) is always stripped while valid shapes survive.
3. Compression and cost invariants: ratio above 1, non-negative savings, video cost at least package cost, and monotonic when the package shrinks.
4. Sample bundle budget: every bundled lesson is below 50 KB gzipped and every SVG below 4 KB.
5. MCP protocol: the server answers `initialize`, `tools/list` (four tools) and `tools/call` for three tools.
6. BM25 grounded retrieval: the section containing the query keyword always ranks ahead of unrelated sections. The test once flaked because its second query word was picked at random and was sometimes rare, which gave one distractor a high IDF. The word is now `lesson`, present in every section body, so it is genuinely common.
7. Diagram personalization: lesson titles and headings appear escaped in the generated SVGs, which stay under 4 KB and never carry executable markup.

## Quick Start

Requires Node.js 22.6 or newer for `npm test` (Node 24 recommended). The app itself needs Node 20 or newer.

```bash
git clone https://github.com/Ganesh-0509/offlinefirst-knowledge.git
cd offlinefirst-knowledge
npm install
npm run dev
```

Open http://localhost:3000. The sample lessons work with no configuration.

### Environment variables

Copy `.env.example` to `.env.local`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | No | Server-side lesson and diagram generation. Without it the LessonAgent builds a deterministic outline-only lesson. Never sent to the browser. |

To test offline mode, run `npm run build && npm start`, open the app once over `localhost` or HTTPS, then switch the browser to offline.

## Verification and Testing

| Command | What it does |
| --- | --- |
| `npm test` | Property-based tests (`tests/pbt.mjs`) |
| `npm run test:unit` | Unit tests for P2P verification and blacklisting, offline lesson budget, and DB savings idempotency (`tests/p2p-and-storage.test.mjs`) |
| `npm run verify:browser` | Real Chrome or Edge (`playwright-core`, set `CHROME_PATH` if needed) on port 3198: airplane-mode lesson, table, diagram and tutor, two-tab P2P transfer, and a 0.5 Mbps load time (run `npm run build` first) |
| `npm run verify:e2e` | Starts the production server on port 3199 and checks pages, PWA files, service worker and API routes (run `npm run build` first) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (flat config) |
| `npm run build` | Production build |
| `npm run mcp` | Start the MCP server on stdio |

## For Judges

- [docs/JUDGES.md](docs/JUDGES.md): a 60-second path from zero-key offline samples to airplane-mode reload, live Wikipedia or YouTube generation, cross-tab P2P and automated checks.
- [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md): custom agents, hooks, specs, steering, MCP server, skill and what the tests caught.
- CI runs typecheck, lint, tests and build on every push and pull request to `main`.

## Security and Privacy Model

- Markdown renders with raw HTML disabled.
- SVG is allowlisted and sanitized. Peer-supplied SVG is sanitized again and capped at 10 KB.
- Every peer chunk is checked against its SHA-256 in the manifest. Peers that send bad data are dropped.
- Tutor answers come from the lesson. When the lesson lacks the answer, the tutor says so.
- Questions and chat history stay on the device. There is no telemetry.
- API keys live only in server environment variables.
- Generated lessons are marked unreviewed until a human approves them.

## Contributing

Issues and pull requests are welcome. Before opening one, run `npm test`, `npm run test:unit`, `npm run typecheck` and `npm run lint`. Keep lesson packages under 50 KB gzipped and update the matching spec in `.kiro/specs/` when behavior changes.

## License

MIT. See [LICENSE](LICENSE).
