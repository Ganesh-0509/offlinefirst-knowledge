import type { AgentResult, Diagram, Lesson } from "@/lib/types";

const TARGET_BYTES = 4096;
const HARD_LIMIT_BYTES = 10240;

const ELEMENTS = [
  "svg", "g", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text", "tspan",
  "defs", "marker", "linearGradient", "radialGradient", "stop", "title", "desc",
];
const ELEMENT_MAP = new Map(ELEMENTS.map((e) => [e.toLowerCase(), e]));

const ATTRS = new Set([
  "xmlns", "viewBox", "preserveAspectRatio", "role", "aria-label", "id", "class", "transform",
  "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "d", "points",
  "dx", "dy", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap",
  "stroke-linejoin", "stroke-dasharray", "stroke-opacity", "opacity", "offset", "stop-color",
  "stop-opacity", "gradientUnits", "gradientTransform", "font-family", "font-size", "font-weight",
  "font-style", "text-anchor", "dominant-baseline", "marker-start", "marker-mid", "marker-end",
  "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
]);
const ATTR_MAP = new Map([...ATTRS].map((a) => [a.toLowerCase(), a]));

const TAG_RE = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

const escText = (s: string): string => s.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+);)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Keep existing entities as they are so sanitizing twice gives the same output (idempotent).
const escAttr = (s: string): string => s.replace(/&(?!(?:amp|lt|gt|quot|apos);)/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const escXml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function safeAttrValue(name: string, value: string): boolean {
  const v = value.toLowerCase().replace(/[\s\u0000-\u001f]/g, "");
  if (v.includes("javascript:") || v.includes("data:") || v.includes("vbscript:") || v.includes("expression(") || v.includes("@import")) return false;
  if (v.includes("&#") || v.includes("&colon")) return false; // entity-obfuscated schemes
  // Only local url(#id) references.
  for (const m of v.matchAll(/url\(([^)]*)\)/g)) {
    if (!/^['"]?#[\w-]+['"]?$/.test(m[1])) return false;
  }
  if (name === "xmlns" && value !== "http://www.w3.org/2000/svg") return false;
  return true;
}

/**
 * Allowlist SVG sanitizer. Returns "" when the input is not a usable SVG.
 * Drops script/foreignObject/style blocks with content, every non-allowlisted element
 * (keeping safe children), on* and non-allowlisted attributes, href/xlink:href,
 * `javascript:` and external URLs. Output is re-serialized, so malformed markup is not passed through.
 */
export function sanitizeSvg(svg: string): string {
  if (typeof svg !== "string" || svg.length > 200_000) return "";
  let s = svg.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "").replace(/<\?[\s\S]*?\?>/g, "").replace(/<!DOCTYPE[^>]*>/gi, "");
  s = s.replace(/<(script|foreignObject|style|image|iframe|object|embed|animate|set|use)\b[\s\S]*?<\/\1\s*>/gi, "");
  // Unclosed dangerous element: cut everything from it onward.
  const open = s.search(/<(script|foreignObject|style|image|iframe|object|embed|animate|set|use)\b/i);
  if (open >= 0) s = s.slice(0, open);

  let out = "";
  let last = 0;
  let depth = 0;
  let rootSeen = false;
  const stack: string[] = [];
  for (const m of s.matchAll(TAG_RE)) {
    const idx = m.index ?? 0;
    const textBefore = s.slice(last, idx);
    if (rootSeen && depth > 0) out += escText(textBefore);
    last = idx + m[0].length;
    const closing = m[1] === "/";
    const name = ELEMENT_MAP.get(m[2].toLowerCase());
    if (!name) continue;
    if (closing) {
      if (stack.length && stack[stack.length - 1] === name) {
        stack.pop();
        depth--;
        out += `</${name}>`;
      }
      continue;
    }
    if (!rootSeen) {
      if (name !== "svg") return "";
      rootSeen = true;
    } else if (name === "svg" && depth === 0) {
      continue;
    }
    let attrs = "";
    let hasXmlns = false;
    for (const a of m[3].matchAll(ATTR_RE)) {
      const attr = ATTR_MAP.get(a[1].toLowerCase());
      const value = a[2] ?? a[3] ?? a[4];
      if (!attr || value === undefined) continue;
      if (!safeAttrValue(attr, value)) continue;
      if (attr === "xmlns") hasXmlns = true;
      attrs += ` ${attr}="${escAttr(value)}"`;
    }
    if (name === "svg" && !hasXmlns) attrs = ` xmlns="http://www.w3.org/2000/svg"${attrs}`;
    const selfClose = m[4] === "/";
    out += `<${name}${attrs}${selfClose ? "/>" : ">"}`;
    if (!selfClose) {
      stack.push(name);
      depth++;
    }
  }
  if (!rootSeen) return "";
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

function trunc(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function objectivesDesc(lesson: Lesson): string {
  const o = lesson.objectives.slice(0, 3).map((x) => trunc(x, 80)).filter(Boolean);
  return o.length ? ` Objectives: ${o.join("; ")}.` : "";
}

function labelsFor(lesson: Lesson, n: number): string[] {
  const l = lesson.sections.map((s) => trunc(s.heading, 16)).filter(Boolean);
  return (l.length ? l : [trunc(lesson.title, 16)]).slice(0, n);
}

const OPEN = (title: string, desc: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" role="img" aria-label="${escXml(title)}" font-family="sans-serif" font-size="12">` +
  `<title>${escXml(title)}</title><desc>${escXml(desc)}</desc>`;

function conceptSvg(lesson: Lesson): string {
  const labels = labelsFor(lesson, 4);
  const pos: Array<[number, number]> = [[20, 40], [280, 40], [20, 170], [280, 170]];
  let body = `<rect x="130" y="90" width="140" height="60" rx="10" fill="#0369a1"/>` +
    `<text x="200" y="125" text-anchor="middle" fill="#fff" font-weight="bold">${escXml(trunc(lesson.title, 20))}</text>`;
  labels.forEach((l, i) => {
    const [x, y] = pos[i];
    const cx = x + 50;
    const cy = y + 15;
    body += `<line x1="${cx}" y1="${cy}" x2="200" y2="120" stroke="#94a3b8" stroke-width="1.5"/>`;
    body += `<rect x="${x}" y="${y}" width="100" height="30" rx="6" fill="#e0f2fe" stroke="#0369a1"/>`;
    body += `<text x="${cx}" y="${y + 19}" text-anchor="middle" fill="#0c4a6e" font-size="11">${escXml(l)}</text>`;
  });
  return OPEN(`Concept map: ${trunc(lesson.title, 40)}`, `Main topic with related sections: ${labels.join(", ")}.${objectivesDesc(lesson)}`) + body + "</svg>";
}

function flowSvg(lesson: Lesson): string {
  const labels = labelsFor(lesson, 4);
  const n = labels.length;
  const gap = 14;
  const bw = Math.floor((380 - gap * (n - 1)) / n);
  let body = `<defs><marker id="a" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6z" fill="#0369a1"/></marker></defs>`;
  labels.forEach((l, i) => {
    const x = 10 + i * (bw + gap);
    body += `<rect x="${x}" y="90" width="${bw}" height="60" rx="8" fill="#e0f2fe" stroke="#0369a1"/>`;
    body += `<text x="${x + bw / 2}" y="116" text-anchor="middle" fill="#0c4a6e" font-weight="bold">${i + 1}</text>`;
    body += `<text x="${x + bw / 2}" y="136" text-anchor="middle" fill="#0c4a6e" font-size="${bw < 80 ? 9 : 11}">${escXml(trunc(l, bw < 80 ? 10 : 16))}</text>`;
    if (i < n - 1) body += `<path d="M${x + bw} 120h${gap}" stroke="#0369a1" stroke-width="1.5" marker-end="url(#a)"/>`;
  });
  body += `<text x="200" y="40" text-anchor="middle" font-weight="bold" fill="#0f172a">${escXml(trunc(lesson.title, 36))}: steps</text>`;
  return OPEN(`Flow: ${trunc(lesson.title, 40)}`, `Sequence of lesson sections: ${labels.join(", ")}.${objectivesDesc(lesson)}`) + body + "</svg>";
}

/** Illustrative size comparison using the project budget (about 50 MB video vs at most 50 KB lesson), log-scaled. */
function savingsSvg(lesson: Lesson): string {
  const secs = lesson.sections.length;
  const objs = lesson.objectives.length;
  const body =
    `<text x="200" y="30" text-anchor="middle" font-weight="bold" fill="#0f172a">${escXml(trunc(lesson.title, 32))}</text>` +
    `<text x="200" y="48" text-anchor="middle" fill="#475569" font-size="11">Data use (log scale)</text>` +
    `<rect x="40" y="70" width="320" height="40" fill="#fecaca" stroke="#b91c1c"/>` +
    `<text x="50" y="95" fill="#7f1d1d">Video ~50 MB</text>` +
    `<rect x="40" y="140" width="107" height="40" fill="#bbf7d0" stroke="#15803d"/>` +
    `<text x="50" y="165" fill="#14532d">Lesson = 50 KB</text>` +
    `<text x="200" y="215" text-anchor="middle" fill="#475569" font-size="11">${secs} section${secs === 1 ? "" : "s"}, ${objs} objective${objs === 1 ? "" : "s"}: about 1000x smaller</text>`;
  return OPEN(`Data savings: ${trunc(lesson.title, 40)}`, "Typical video size compared with the lesson package budget") + body + "</svg>";
}

/** Bar chart of the lesson sections. Bar height follows each section's text length (relative, not absolute). */
function barSvg(lesson: Lesson): string {
  const secs = lesson.sections.slice(0, 6);
  const labels = labelsFor(lesson, 6);
  const sizes = secs.length ? secs.map((s) => Math.max(1, s.markdown.length)) : [1];
  const max = Math.max(...sizes);
  const n = labels.length;
  const bw = Math.floor(340 / n) - 8;
  let body = `<text x="200" y="24" text-anchor="middle" font-weight="bold" fill="#0f172a">${escXml(trunc(lesson.title, 36))}: section sizes</text>`;
  labels.forEach((l, i) => {
    const h = secs.length ? Math.max(12, Math.round((sizes[i] / max) * 140)) : 60;
    const x = 30 + i * (bw + 8);
    body += `<rect x="${x}" y="${200 - h}" width="${bw}" height="${h}" fill="#bae6fd" stroke="#0369a1"/>`;
    body += `<text x="${x + bw / 2}" y="216" text-anchor="middle" fill="#0c4a6e" font-size="9">${escXml(trunc(l, 9))}</text>`;
  });
  body += `<path d="M25 200H390M25 200V35" stroke="#334155" fill="none"/>`;
  return OPEN(`Bar chart: ${trunc(lesson.title, 40)}`, `Relative length of sections: ${labels.join(", ")}`) + body + "</svg>";
}

export type DiagramType = "flow" | "concept" | "bar";

/** Build one lesson-specific diagram of the given type. Returns null when it fails sanitization or the 4KB cap. Never throws. */
export function buildDiagram(type: DiagramType, lesson: Lesson): Diagram | null {
  try {
    switch (type) {
      case "concept":
        return finalize("diag-concept", `Concept map of ${lesson.title}`, conceptSvg(lesson));
      case "flow":
        return finalize("diag-flow", `Sequence of ideas in ${lesson.title}`, flowSvg(lesson));
      case "bar":
        return finalize("diag-bar", `Section sizes in ${lesson.title}`, barSvg(lesson));
      default:
        return null;
    }
  } catch {
    return null;
  }
}
function finalize(id: string, caption: string, raw: string): Diagram | null {
  const svg = sanitizeSvg(raw);
  const bytes = new TextEncoder().encode(svg).length;
  if (!svg || bytes > HARD_LIMIT_BYTES || bytes > TARGET_BYTES) return null;
  return { id, caption, svg, bytes };
}

/** Never throws. A diagram that fails sanitization or size is omitted; the lesson keeps its text. */
export async function generateDiagrams(lesson: Lesson): Promise<AgentResult<Diagram[]>> {
  const start = Date.now();
  try {
    const candidates: Array<[string, string, () => string]> = [
      ["diag-concept", `Concept map of ${lesson.title}`, () => conceptSvg(lesson)],
      ["diag-flow", `Sequence of ideas in ${lesson.title}`, () => flowSvg(lesson)],
      ["diag-savings", `Why the ${lesson.title} lesson is far smaller than video`, () => savingsSvg(lesson)],
    ];
    const diagrams: Diagram[] = [];
    for (const [id, caption, make] of candidates) {
      try {
        const d = finalize(id, caption, make());
        if (d) diagrams.push(d);
      } catch {
        // omit this diagram
      }
    }
    const bytes = diagrams.reduce((n, d) => n + d.bytes, 0);
    console.log(JSON.stringify({ agent: "DiagramAgent", event: "generated", bytes, ms: Date.now() - start }));
    return { ok: true, data: diagrams, bytes };
  } catch (e) {
    return { ok: false, error: { code: "INTERNAL", message: e instanceof Error ? e.message : "Diagram generation failed.", retryable: false } };
  }
}
