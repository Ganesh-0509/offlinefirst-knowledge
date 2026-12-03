# How Kiro was used

Everything referenced here is committed under [`.kiro/`](../.kiro) and can be inspected.

| Kiroween item | Where | What it does |
| --- | --- | --- |
| Kiro CLI | `.kiro/agents/*.json` | Custom agents run from the CLI and validate with `kiro-cli agent validate --path <file>` |
| 3 custom agents | `.kiro/agents/` | `backend-architect`, `frontend-builder`, `qa-verifier` |
| 3 hooks | `.kiro/hooks/` | Typecheck on save, spec sync, pre-commit MCP check |
| EARS specs | `.kiro/specs/` | `requirements.md`, `design.md`, `tasks.md`, six agent specs |
| 4 steering docs | `.kiro/steering/` | Mission, stack, architecture, agent contracts |
| stdio MCP server | `.kiro/mcp/offlinefirst-mcp.mjs` | Four tools over JSON-RPC 2.0 |
| Skill | `.kiro/skills/offlinefirst-bundle-contract/SKILL.md` | Bundle, chunking, SVG and budget rules |
| Kiro Power | `powers/offlinefirst/` | Installable package: MCP wiring, bundle-contract steering, `POWER.md` |
| Property tests | `tests/pbt.mjs` | 7 properties that guard the contracts above |

## Custom agents

- `backend-architect` builds the server pipeline (`lib/agents/*`, `app/api/**`). It has the `offlinefirst` MCP server and reads the steering docs, design, requirements and tasks.
- `frontend-builder` builds the offline UI, IndexedDB layer, service worker, P2P client and tutor. It also has the `offlinefirst` MCP server and reads the P2P and QA agent specs.
- `qa-verifier` is read-only. It checks code against the requirements, the safety rules and the size budget, and reports findings instead of editing.

Both builder agents are allowed to call `@offlinefirst` tools without a prompt (`permissions` rule `mcp: offlinefirst/*`) and may load skills. All three files pass `kiro-cli agent validate`.

## Hooks

- `on-save-typecheck` runs `tsc --noEmit` when a `.ts` or `.tsx` file is saved.
- `spec-sync` runs after a source save and asks the agent to update the specs and tick `tasks.md` if behavior changed. It fired while fixing the SVG sanitizer (below) and led to a note in `agents/diagram-agent.md`.
- `on-commit` runs before a shell command containing `git commit` and blocks it if the MCP server fails `node --check`.

## Spec-driven development

`requirements.md` is written in EARS form (`WHEN ... THE SYSTEM SHALL ...`). `design.md` fixes the bundle schema, IndexedDB schema, P2P protocol and route contracts. `.kiro/specs/agents/*.md` gives each agent an input, an output, failure modes and fallbacks. `tasks.md` tracks progress, and the open items (Lighthouse, low-end Android, demo rehearsal) are left unchecked because they have not been done.

## Steering

Four always-on documents keep generated code consistent: `project-overview.md` (50 KB budget, success metrics), `tech-stack.md` (what may be imported where), `frankenstein-architecture.md` (the stitch and the degradation order) and `agent-guidelines.md` (the `AgentResult` contract, safety rules, fallbacks, retry policy).

## MCP server

`.kiro/mcp/offlinefirst-mcp.mjs` has no dependencies. It speaks newline-delimited JSON-RPC 2.0 on stdio and exposes `extract_transcript`, `generate_lesson_outline`, `generate_svg_diagram` and `calculate_compression`. Kiro used `calculate_compression` to get real ratios while building, not estimates. The same four tools are mirrored by `POST /api/mcp-tools`. Property 5 starts the server, performs `initialize`, `tools/list` and many `tools/call` requests, and checks that bad arguments return tool errors rather than crashes. Run it with `npm run mcp`.

## Skill

`offlinefirst-bundle-contract` records the rules that every agent must respect: canonical JSON, 16 KB SHA-256 chunks, the manifest id, the SVG allowlist and the 50 KB budget. Agents load it when they create, change or transfer bundles.

## Kiro Power

`powers/offlinefirst/` packages the MCP server and the bundle contract so they install as one unit: `POWER.md` (name, version 1.0.0, what it does, when to use it), `mcp.json` (runs `node .kiro/mcp/offlinefirst-mcp.mjs`), `steering/bundle-contract.md` and a `README.md`. Install it from the repository root with `kiro-cli powers install ./powers/offlinefirst`; the command reports `Installed power "offlinefirst"`. Remove it with `kiro-cli powers uninstall offlinefirst`.

## Verification: what the tests caught

Property-based tests generate random lessons, labels and hostile input, and print a seed so any failure replays with `PBT_SEED=<n> npm test`.

| Property | Guards |
| --- | --- |
| 1 | Canonical JSON is key-order independent, chunk hashes and manifest id are correct, one changed character fails verification |
| 2 | Hostile SVG (`<script>`, `<foreignObject>`, `on*`, `javascript:`, external `url()`) is stripped and valid shapes survive |
| 3 | Compression ratio and cost invariants |
| 4 | Sample bundles stay under 50 KB gzipped and SVGs under 4 KB |
| 5 | MCP JSON-RPC protocol |
| 6 | BM25 ranks the section that contains the query keyword ahead of unrelated sections, and returns nothing for an unknown term |
| 7 | Diagrams embed escaped lesson titles and headings, stay under 4096 bytes, and hostile titles never become markup |

Bug found by property 7: `sanitizeSvg` escaped `&` in attribute values on every pass, so `sanitizeSvg(sanitizeSvg(x))` differed from `sanitizeSvg(x)`. A lesson title containing a quote produced `&amp;amp;quot;` in the `aria-label` after a second pass, for example when a peer's bundle is re-sanitized on receipt. The output was safe but wrong. Fixed in `lib/agents/diagram.ts` by leaving existing entities alone, and the idempotency check now runs on every generated diagram.

Property 6 flaked on a few seeds (for example `PBT_SEED=819019184` and `1519425266`). The product code was correct; the test model was wrong. The query asked about the rare keyword plus a random filler word, and nothing guaranteed that filler word was common. When it appeared in only one distractor section (and its heading), that distractor got a high IDF for it and could outrank the target. The fix makes the second query word, `lesson`, appear in every section body and never in a heading, so its IDF is near zero everywhere. Both seeds and a dozen fresh ones now pass 7/7.

The same property also showed that the first version of its own assertion was too strict: the text `javascript:` inside a `<text>` node is inert, so the check now looks at attribute values and element names instead of raw substrings.

`npm run test:unit` (`tests/p2p-and-storage.test.mjs`) covers `lib/agents/p2p.ts`, the offline path of `lib/agents/lesson.ts` and the in-memory path of `lib/db/index.ts`: UTF-8 token round trip, `UNSAFE_SVG` and `SVG_TOO_LARGE` rejection, `VERIFY_FAILED` on tampered chunks and manifests, a real in-process BroadcastChannel transfer, a hostile peer that serves corrupted chunks and is blacklisted, `tight: true` staying under the 25 KB gzipped text budget, and savings counted once across delete, re-import and re-seed.

`npm run verify:e2e` adds an end-to-end check against the production server. `npm run verify:browser` (`tests/verify-browser-offline.mjs`) drives real Chrome with `playwright-core`: airplane-mode lesson with table and diagram, grounded and refused tutor answers, two-tab BroadcastChannel transfer, and a 0.5 Mbps load time (about 3.3 s measured). It caught a real bug the HTTP-level checks could not: the service worker cached `/tutor/<id>` and `/share` HTML but not their route JS chunks, so those pages failed to hydrate offline unless they had been opened online first (`Loading chunk ... failed`). `public/sw.js` now caches each page's script and style files with the page.

Read-only `qa-verifier` audits also caught and drove fixes for three real edge cases:
1. `p2p.ts` previously re-serialized peer SVGs *after* manifest verification, which broke manifest hash consistency when hostile markup was stripped — now `acceptBundle` rejects disallowed SVG markup upfront with `UNSAFE_SVG`.
2. `lib/db/index.ts` previously could double-count `bytesSaved` if samples were deleted and re-seeded or a reviewed bundle's manifest id changed — fixed via idempotent `counted:<manifestId>` markers and marker migration in `updateBundleReviewStatus`.
3. Duplicate `<main>` landmarks across four pages were replaced with `<div>` containers inside `layout.tsx`'s single `<main id="main">`.

`.github/workflows/ci.yml` runs typecheck, lint, both test suites, the build and both verify scripts on every push and pull request.
