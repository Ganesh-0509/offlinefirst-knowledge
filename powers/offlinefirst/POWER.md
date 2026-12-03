---
name: offlinefirst
displayName: OfflineFirst Knowledge
version: 1.0.0
description: Build and verify 50KB offline lessons. Four MCP tools for transcript extraction, lesson outlines, sanitized SVG diagrams and real compression ratios, plus the bundle contract.
keywords: [offline, education, lesson, bundle, svg, compression, p2p, webllm]
---

# OfflineFirst Knowledge

## What it does

Gives Kiro the tools and rules used to build OfflineFirst Knowledge lessons: video-sized sources shrunk to a signed bundle of about 50 KB gzipped.

The `offlinefirst` MCP server (zero dependencies, stdio JSON-RPC 2.0) exposes four tools:

| Tool | Purpose |
| --- | --- |
| `extract_transcript` | Fetch a YouTube transcript or Wikipedia extract as plain text |
| `generate_lesson_outline` | Deterministic outline (objectives, sections, practice) from text, no AI key needed |
| `generate_svg_diagram` | Small allowlist-sanitized SVG diagram from a title and labels |
| `calculate_compression` | Real ratio, cost and budget status: `sourceBytes / packageBytes` |

The steering file `bundle-contract.md` records the bundle schema, canonical JSON, 16 KB SHA-256 chunking, SVG allowlist and 50 KB budget.

## When to use it

- Creating, changing or verifying a lesson bundle, diagram or lesson package.
- Checking a package against the 50 KB gzipped budget, or reporting a compression ratio. Compute it with `calculate_compression`; do not estimate.
- Prototyping lesson content from a transcript before wiring it into the app.
- Reviewing code that moves bundles between devices (peer verification, manifest ids).

## Setup

The MCP config runs `node .kiro/mcp/offlinefirst-mcp.mjs`, so the workspace must be the OfflineFirst Knowledge repository root and Node.js 18+ must be on `PATH`. No API keys are needed.
