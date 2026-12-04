# Design

## 1. Architecture Overview
```
            ONLINE (server, once)                          OFFLINE (device)
 YouTube/Wikipedia -> /api/transcript                 +-----------------------+
        |                                             | UI (Next.js client)   |
        v                                             |  /library /lesson/id  |
 TranscriptAgent -> LessonAgent -> DiagramAgent       |  /flashcards/id /tutor|
                       |                              |  /share               |
                       v                              +-----------+-----------+
                       v                                          |
              CompressionAgent -> Bundle ---- HTTP/P2P --> IndexedDB (lib/db)
                                                   ^              |
                                      P2PAgent <---+--> peers     v
                                    (WebRTC + BroadcastChannel)  QAAgent (WebLLM worker)
```
Service Worker caches the app shell and bundle assets.

## 2. Data Flow
1. **Generate**: client posts a source to `POST /api/generate`. Server runs Transcript -> Lesson -> Diagram -> Compression and returns a Bundle.
2. **Store**: client writes the Bundle to IndexedDB and updates the library index.
3. **Share**: P2PAgent advertises manifests, peers request missing chunks, chunks are verified and stored.
4. **Tutor**: QAAgent loads lesson sections, retrieves the top sections for a question, prompts WebLLM, streams the answer.

## 3. Bundle Schema (`lib/types.ts`)
```ts
export interface BundleManifest {
  schema: 1;
  id: string;               // sha256 of canonical content, hex
  title: string;
  source: { kind: "youtube" | "wikipedia" | "text"; ref: string; originalBytes: number };
  createdAt: string;        // ISO 8601
  language: string;         // BCP 47
  reviewStatus: "unreviewed" | "reviewed";
  files: Array<{ path: string; bytes: number; sha256: string; mime: string }>;
  chunkSize: 16384;
  chunks: string[];         // sha256 per 16KB chunk of the packed payload
  totalBytes: number;       // packed, uncompressed
  gzipBytes: number;
}

export interface Lesson {
  id: string;
  title: string;
  objectives: string[];
  sections: Array<{ id: string; heading: string; markdown: string; diagramIds: string[] }>;
  practice: Array<{ question: string; answer: string }>;
  summary: string;
}

export interface Diagram { id: string; caption: string; svg: string; bytes: number }

export interface Bundle { manifest: BundleManifest; lesson: Lesson; diagrams: Diagram[] }

export type AgentResult<T> =
  | { ok: true; data: T; bytes: number }
  | { ok: false; error: { code: string; message: string; retryable: boolean } };
```
Client-side types also defined in `lib/types.ts`:
```ts
export interface ChatMessage { id?: number; lessonId: string; role: "user" | "assistant" | "system"; text: string; at: number }
export interface PeerRecord { peerId: string; trust: number; bytesReceived: number; bytesSent: number; lastSeen: number }
export interface P2PTransferProgress {
  bundleId: string; shareCode: string; receivedChunks: number; totalChunks: number;
  bytesTransferred: number; peersConnected: number;
  transport: "broadcast" | "webrtc" | "relay" | "file";
  status: "idle" | "seeding" | "downloading" | "complete" | "error"; error?: string;
}
```
`CompressionReport` is defined in section 7.

Packed payload: canonical JSON of `{ lesson, diagrams }`, split into 16KB chunks. `manifest.id` is the hash of the manifest-with-empty-id plus chunk hashes.

## 4. IndexedDB Schema
Database `offlinefirst`, version 2.

| Store | Key | Indexes | Value |
| --- | --- | --- | --- |
| `bundles` | `id` | `createdAt`, `title` | `{ manifest, lesson, diagrams }` |
| `chunks` | `[bundleId, index]` | `bundleId` | `{ bundleId, index, data: ArrayBuffer }` (partial transfers only; deleted on completion) |
| `chats` | `id` (auto) | `lessonId` | `{ lessonId, role, text, at }` |
| `peers` | `peerId` | `lastSeen` | `{ peerId, trust, bytesReceived, bytesSent, lastSeen }` |
| `stats` | `key` | none | `{ key, value }` (bytesSaved, bytesFromPeers) |
| `models` | `modelId` | none | `{ modelId, cachedAt, bytes }` (WebLLM tracks its own cache; this is an index) |
| `flashcards` | `cardId` | `lessonId` | `{ cardId, lessonId, lastReviewed, timesCorrect, timesWrong, mastered }` |

## 5. P2P Protocol (DataChannel messages, JSON header + binary chunk)
- `hello {peerId, bundleIds[]}`
- `want {bundleId}` -> `manifest {manifest}`
- `have {bundleId, chunkBitmap}`; `get {bundleId, index}`; `chunk {bundleId, index}` + bytes
- `done {bundleId}`; `reject {reason}`
Signaling: SDP offer/answer exchanged through BroadcastChannel (same device) or copy/paste of `KIRO1RTC:` codes (cross device; no QR library is bundled, to keep the client small). The `/share` page also shows an 8x8 `MatrixBadge`, a visual fingerprint derived from the manifest id so two people can check they hold the same bundle. It is not a QR code and carries no data. Relay fallback: `POST /api/relay` store-and-forward.

## 6. UI Routes (App Router)
| Route | Purpose |
| --- | --- |
| `/` | Landing, data-savings hero, quick start |
| `/create` | Online-only: enter a YouTube URL, run the pipeline, preview the bundle |
| `/library` | Local lessons, availability badges, storage use |
| `/lesson/[id]` | Reader with diagrams, practice, tutor drawer |
| `/flashcards/[id]` | Active-recall flashcards generated from lesson content, with spaced-repetition priority |
| `/tutor/[id]` | Full-screen offline chat for a lesson |
| `/mcp` | MCP and agents inspector: lists the 6 agents and 4 tools from `GET /api/mcp-tools` and runs each tool with formatted output (precached) |
| `/share` | Send/receive via P2P, copy/paste signaling, manifest fingerprint badge, transfer progress |
| `/savings` | Compression and cost dashboard |
| `/api/transcript`, `/api/generate`, `/api/relay`, `/api/mcp-tools` | Server routes |

### Server route contracts
- `POST /api/transcript` `{ url?, topic?, rawText?, wikipediaTitle?, sourceKind? }` returns `AgentResult<TranscriptData>`. Only `youtube.com`, `youtu.be` and `<lang>.wikipedia.org` hosts are fetched (`INVALID_SOURCE` otherwise). If captions fail and a `topic` is given, a deterministic `source: "fallback"` transcript is returned. Without a topic the result is `NO_TRANSCRIPT`.
- `POST /api/generate` `{ url?, title?, topic?, rawText?, wikipediaTitle?, sourceKind?, costPerGB? }` returns `{ ok: true, bundle, report, mode, source, overBudget, retriedForBudget }` or `{ ok: false, error }`. `GET` returns pipeline info. A bundle over 50KB gzipped is regenerated once with a tighter prompt, then flagged with `overBudget: true`.
- `POST /api/relay` `{ code?, payload }` returns `{ ok, code, expiresInMs, durable }`. `GET ?code=` returns `{ ok, payload }`. When `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) are set, payloads are stored in Redis with a 15 min TTL and `durable: true`. Otherwise an in-memory store is used (100 entries, per serverless instance) and `durable: false`; `/share` then tells the user to use the compact token or file. 512KB max payload, existing codes are not overwritten (409).
- `GET /api/mcp-tools` lists tools and agents. `POST { tool, args }` runs `extract_transcript`, `generate_lesson_outline`, `generate_svg_diagram` (`type`: `flow`, `concept` or `bar`) or `calculate_compression`.
- Share tokens are `KIRO1:<base64url(JSON bundle)>` via `packShareToken` and `unpackShareToken` in `lib/agents/compression.ts`. `/share` issues compact `KIROZ:<base64url(deflate-raw JSON)>` tokens (`encodeCompactToken` in `lib/agents/p2p.ts`); `decodeBundleToken` and `parseBundleText` accept both prefixes, with inflate output capped at 4MB. Receivers must run `verifyBundle` and `sanitizeSvg`.

## 7. Compression
`CompressionReport = { sourceBytes, packageBytes, gzipBytes, ratio, costVideoUSD, costPackageUSD, savingsUSD }`. Cost uses a configurable `$/GB` (default 10).

## 8. Service Worker
- Precache (`SHELL`): `/`, `/library`, `/share`, `/savings`, `/create`, `/mcp`, `/manifest.json`, `/icon.svg`.
- The app posts `CACHE_URLS` (only `/lesson/<id>`, `/tutor/<id>`, and `/flashcards/<id>`) so stored lessons open offline.
- Runtime: cache-first for static assets, network-first for navigations with cache fallback, and `/api/*` is never intercepted.
- Offline navigation falls back to the cached page of the same section, then `/library`.

## 9. Security
See `.kiro/steering/agent-guidelines.md`. SVG allowlist sanitizer, Markdown without raw HTML, chunk hashing, server-only secrets.

## 10. MCP Server
`.kiro/mcp/offlinefirst-mcp.mjs`, stdio JSON-RPC 2.0, newline-delimited messages. Tools: `extract_transcript`, `generate_lesson_outline`, `generate_svg_diagram`, `calculate_compression`.
