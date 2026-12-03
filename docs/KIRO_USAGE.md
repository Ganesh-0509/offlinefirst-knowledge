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

The same property also showed that the first version of its own assertion was too strict: the text `javascript:` inside a `<text>` node is inert, so the check now looks at attribute values and element names instead of raw substrings.

`npm run verify:e2e` adds an end-to-end check against the production server, and `.github/workflows/ci.yml` runs typecheck, lint, tests and build on every push and pull request.
