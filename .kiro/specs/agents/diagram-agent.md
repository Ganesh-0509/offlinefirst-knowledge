# DiagramAgent

**Runs**: server. **File**: `lib/agents/diagram.ts`. **MCP tool**: `generate_svg_diagram`.

## Purpose
Create tiny SVG diagrams for concepts that need a visual. Math is written as LaTeX in the Markdown, not as images.

## Contract
```ts
input:  { lesson: Lesson; max?: number }       // max default 8
output: AgentResult<Diagram[]>                 // { id, caption, svg, bytes }
```

## Behavior
1. Select 5-10 concepts from sections flagged for visuals.
2. For each, produce an SVG with `viewBox="0 0 400 240"`, no fixed width/height, `<title>` and `<desc>` for accessibility, and a small palette.
3. Minify (strip comments, collapse whitespace, round numbers to 1 decimal).
4. Sanitize with an allowlist, then check size.

## Allowlist
Elements: `svg, g, path, rect, circle, ellipse, line, polyline, polygon, text, tspan, defs, linearGradient, radialGradient, stop, marker, title, desc`.
Attributes: geometry, `fill`, `stroke*`, `opacity`, `transform`, `viewBox`, `id`, `class`, `font-*`, `text-anchor`, `marker-*`, `offset`, `stop-color`. Local `url(#id)` references only.

## Safety and fallback
- Reject `<script>`, `<foreignObject>`, `<image>`, `<style>` with `@import`, `on*` attributes, `javascript:` and external URLs.
- Over 10KB hard limit: regenerate once with a simplification prompt; if still over, omit the diagram and keep the caption as text.
- Failure of one diagram never fails the lesson.
- The MCP tool uses template shapes (flow, bar, axes) so it works with no AI.

## Acceptance
- Every returned SVG passes the sanitizer and is at or below 10KB.
- Each diagram has a caption and title.

## Implementation note
`generateDiagrams(lesson)` emits 3 template diagrams (`diag-concept`, `diag-flow`, `diag-savings`) built from `lesson.title`, section headings and objectives (XML-escaped, then sanitized), each at most 4KB (4096 bytes); any that fail sanitization or size are omitted. `buildDiagram(type, lesson)` builds a single `flow`, `concept` or `bar` (`diag-bar`) diagram and is used by `/api/mcp-tools`. The stdio MCP server supports the same three `type` values. `sanitizeSvg(svg)` is exported and also drops `<image>`, `<style>`, `<use>` and animation elements. It is idempotent: existing entities in attribute values are kept, so `sanitizeSvg(sanitizeSvg(x)) === sanitizeSvg(x)` (property 7 in `tests/pbt.mjs` caught a double-escaping bug here).