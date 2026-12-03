# Tech Stack

## Application
- **Next.js (App Router, 15+ stable)** with **React 19** and **TypeScript 5** in `strict` mode.
- **Tailwind CSS v4** via `@tailwindcss/postcss`. No component library; keep CSS small.
- **lucide-react** for icons (import individual icons only).
- Path aliases: `@/*` maps to the repo root, `@kiro/*` maps to `.kiro/*`.

## Server-Side (content generation only)
- Route handlers in `app/api/**`.
- `youtube-transcript` for transcript extraction.
- `openai` SDK for lesson and diagram generation. The key comes from `OPENAI_API_KEY` in `.env.local`, never in code.

## Client-Side (works offline)
- **WebLLM (`@mlc-ai/web-llm`)**: on-device LLM for the QAAgent. Run it in a Web Worker. Prefer small quantized models (for example Phi-3-mini or Llama 3 in q4).
- **IndexedDB**: lessons, diagrams, chat history, peer state. Use a thin typed wrapper in `lib/db`.
- **Service Worker** (`public/sw.js`): precache the app shell, cache-first for lesson assets, network-first for the catalog with fallback to cache.
- **P2P**:
  - `BroadcastChannel` for same-device and same-origin tab sharing and as the signaling bus.
  - **WebRTC DataChannel** for device-to-device transfer. Signaling is manual (copy/paste `KIRO1RTC:` code plus an 8x8 `MatrixBadge` fingerprint) or via BroadcastChannel, so no server is required.
  - Optional relay fallback endpoint when NAT traversal fails.
  - Chunk size 16KB, each chunk verified by SHA-256.

## Tooling
- **MCP**: a zero-dependency stdio JSON-RPC 2.0 server at `.kiro/mcp/offlinefirst-mcp.mjs`, wired in `.kiro/settings/mcp.json`.
- **Kiro agents**: `.kiro/agents/*.json` for the CLI.
- **Hooks**: `.kiro/hooks/*.json`.
- ESLint (flat config) with `eslint-config-next`.

## Conventions
- Server code never imports client-only modules (WebLLM, IndexedDB).
- Client code that touches browser APIs lives in `"use client"` components or `lib/client/*`.
- Every browser API use is feature-detected, with a documented fallback.
- No runtime dependency is added without a size justification.
