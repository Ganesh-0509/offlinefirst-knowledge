---
name: offlinefirst-bundle-contract
description: Rules for the OfflineFirst Knowledge lesson Bundle: canonical JSON, 16KB SHA-256 chunking, manifest id, SVG allowlist sanitization and the 50KB gzipped budget. Use when creating, changing, verifying or transferring bundles, diagrams or lesson packages.
---

# OfflineFirst bundle contract

The bundle is the unit of storage, transfer, verification and tutoring. Code lives in `lib/bundle-hash.ts`, `lib/types.ts`, `lib/agents/diagram.ts` and `lib/agents/compression.ts`.

## Bundle schema (`lib/types.ts`)

```ts
Bundle = { manifest: BundleManifest; lesson: Lesson; diagrams: Diagram[] }
BundleManifest = {
  schema: 1; id: string; title: string;
  source: { kind: "youtube" | "wikipedia" | "text"; ref: string; originalBytes: number };
  createdAt: string; language: string; reviewStatus: "unreviewed" | "reviewed";
  files: { path; bytes; sha256; mime }[];
  chunkSize: 16384; chunks: string[]; totalBytes: number; gzipBytes: number;
}
Lesson  = { id; title; objectives[]; sections: { id; heading; markdown; diagramIds[] }[]; practice: { question; answer }[]; summary }
Diagram = { id; caption; svg; bytes }
```

New lessons are always `reviewStatus: "unreviewed"`. Only a human sets `"reviewed"`.

## Canonical JSON and chunking

1. Payload = `canonicalJson({ lesson, diagrams })`: object keys sorted recursively, `undefined` dropped, no whitespace. Key order must never change the bytes.
2. Encode as UTF-8, split into 16384-byte chunks (the last may be shorter).
3. `manifest.chunks[i]` = lowercase hex SHA-256 of chunk `i` (Web Crypto, no Node-only APIs).
4. `manifest.totalBytes` = payload length. `manifest.gzipBytes` = gzip size of the payload.
5. `manifest.id` = SHA-256 of `canonicalJson({ ...manifest, id: "" })`.
6. Build with `buildVerifiedBundle`, check with `verifyBundle`. Never hand-assemble a manifest.

Verify before storing anything received from a peer, a file, a share token (`KIRO1:`) or the relay. Reject on any mismatch (content, chunk hash, manifest id). Drop and blacklist a peer that sends a bad chunk. Never retry a verification failure.

## SVG allowlist sanitization

Run every SVG through `sanitizeSvg` at generation time and again on receipt. It returns `""` for unusable input, and an empty result means omit the diagram and use a text description.

- Elements allowed: `svg g rect circle ellipse line polyline polygon path text tspan defs marker linearGradient radialGradient stop title desc`.
- Removed with their content: `script foreignObject style image iframe object embed animate set use`.
- Attributes: allowlist only. No `on*`, no `href` or `xlink:href`, no `javascript:`, `data:` or entity-obfuscated schemes.
- `url(...)` is allowed only as a local `url(#id)` reference.
- `xmlns` must be `http://www.w3.org/2000/svg`.
- Escape every lesson-derived label with `escXml` before putting it in markup.
- Size: each diagram under 4096 bytes when generated, hard cap 10KB on peer-supplied SVG. `sanitizeSvg(sanitizeSvg(x)) === sanitizeSvg(x)` must hold.

## Budget rules

- A package over 50KB (51200 bytes) gzipped is flagged. The LessonAgent must retry once with a tighter prompt before accepting, then set `overBudget: true`.
- Target split: text about 25KB, 5-10 SVGs of about 5KB or less, metadata under 2KB.
- Ratio is computed, never claimed: `sourceBytes / gzipBytes`. Use `buildCompressionReport` or the `calculate_compression` MCP tool.

## Checklist before finishing a change

1. `npm test` passes (properties 1, 2, 4 cover integrity, sanitizer and budget).
2. Sample bundles still verify and stay under 50KB gzipped.
3. `lib/types.ts`, `.kiro/specs/design.md` and the agent specs describe the same schema.
