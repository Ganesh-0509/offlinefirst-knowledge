import type { ReactNode } from "react";

/**
 * Minimal Markdown renderer that builds React elements only (no raw HTML, no innerHTML).
 * Supports headings, bold, italic, inline code, fenced and 4-space indented code, pipe tables,
 * lists, blockquotes, paragraphs.
 * Links are rendered as plain text with the URL, so no href from untrusted content is ever emitted.
 */

// `_`/`__` emphasis only opens and closes at word boundaries, so `snake_case` and `x_1 + x_2` stay literal.
// `$...$` math needs non-space just inside the dollars and no digit right after, so "$5 and $10" stays text.
const MATH_RE = /^\$(?!\s)[^$\n]+?(?<!\s)\$$/;
const INLINE_RE =
  /(`[^`\n]+`|\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)|\*\*[^*\n]+\*\*|(?<![A-Za-z0-9_])__[^_\n]+__(?![A-Za-z0-9_])|\*[^*\n]+\*|(?<![A-Za-z0-9_])_[^_\n]+_(?![A-Za-z0-9_])|\[[^\]\n]+\]\([^)\n]+\))/g;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return text.split(INLINE_RE).map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (!part) return null;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={key} className="rounded bg-obsidian-700 px-1 py-0.5 font-mono text-[0.85em] text-cyan-lab">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (MATH_RE.test(part)) {
      return (
        <span key={key} className="rounded bg-amber-lab/10 px-1 font-mono text-[0.9em] text-amber-lab">
          {part.slice(1, -1)}
        </span>
      );
    }
    if (part.length > 4 && (part.startsWith("**") || part.startsWith("__")) && part.slice(-2) === part.slice(0, 2)) {
      return (
        <strong key={key} className="font-semibold text-ink">
          {renderInline(part.slice(2, -2), key)}
        </strong>
      );
    }
    if (part.length > 2 && (part[0] === "*" || part[0] === "_") && part.endsWith(part[0])) {
      return <em key={key}>{renderInline(part.slice(1, -1), key)}</em>;
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) return <span key={key}>{link[1]} ({link[2]})</span>;
    return part;
  });
}

type Align = "left" | "center" | "right" | undefined;

const SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

function isTableStart(lines: string[], i: number): boolean {
  const head = lines[i];
  const sep = lines[i + 1];
  if (head === undefined || sep === undefined || !head.includes("|") || !sep.includes("|") || !SEP_RE.test(sep)) return false;
  return splitRow(head).length === splitRow(sep).length;
}

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "code"; text: string }
  | { t: "table"; head: string[]; align: Align[]; rows: string[][] }
  | { t: "quote"; lines: string[] }
  | { t: "ul" | "ol"; items: string[] };

function parse(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ t: "code", text: buf.join("\n") });
      continue;
    }
    if (isTableStart(lines, i)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c): Align => {
        const l = c.startsWith(":");
        const r = c.endsWith(":");
        return l && r ? "center" : r ? "right" : l ? "left" : undefined;
      });
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = splitRow(lines[i++]);
        rows.push(head.map((_, c) => cells[c] ?? ""));
      }
      blocks.push({ t: "table", head, align, rows });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push({ t: "h", level: h[1].length, text: h[2].trim() });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ t: "quote", lines: buf });
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*+]\s+/, ""));
      blocks.push({ t: "ul", items });
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      blocks.push({ t: "ol", items });
      continue;
    }
    if (/^( {4}|\t)/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && (/^( {4}|\t)/.test(lines[i]) || (!lines[i].trim() && /^( {4}|\t)/.test(lines[i + 1] ?? "")))) {
        buf.push(lines[i++].replace(/^( {4}|\t)/, ""));
      }
      blocks.push({ t: "code", text: buf.join("\n") });
      continue;
    }
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !isTableStart(lines, i) &&
      !/^\s*(```|#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(lines[i])
    ) {
      buf.push(lines[i++].trim());
    }
    if (buf.length === 0) {
      buf.push(lines[i++].trim());
    }
    blocks.push({ t: "p", text: buf.join(" ") });
  }
  return blocks;
}

const HEADING_CLASS = [
  "",
  "mt-6 mb-3 text-2xl font-bold text-ink",
  "mt-6 mb-2 text-xl font-semibold text-ink",
  "mt-5 mb-2 text-lg font-semibold text-ink",
  "mt-4 mb-1 text-base font-semibold text-ink",
  "mt-4 mb-1 text-sm font-semibold text-ink",
  "mt-4 mb-1 text-sm font-semibold text-ink-dim",
];

export function SafeMarkdown({ markdown }: { markdown: string }) {
  const blocks = parse(typeof markdown === "string" ? markdown : "");
  return (
    <div className="space-y-3 leading-relaxed text-ink/90">
      {blocks.map((b, idx) => {
        const key = `b${idx}`;
        switch (b.t) {
          case "h": {
            const Tag = `h${Math.min(6, Math.max(1, b.level))}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
            return (
              <Tag key={key} className={HEADING_CLASS[b.level]}>
                {renderInline(b.text, key)}
              </Tag>
            );
          }
          case "code":
            return (
              <pre key={key} className="overflow-x-auto rounded-lg border border-obsidian-600 bg-obsidian-900 p-3 font-mono text-sm text-lime-lab">
                <code>{b.text}</code>
              </pre>
            );
          case "table":
            return (
              <div key={key} className="overflow-x-auto rounded-lg border border-obsidian-600">
                <table className="w-full min-w-max border-collapse text-left text-sm">
                  <thead className="bg-obsidian-700 text-ink">
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={`${key}-h${j}`} scope="col" style={{ textAlign: b.align[j] }} className="border-b border-obsidian-600 px-3 py-2 font-semibold">
                          {renderInline(c, `${key}-h${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, ri) => (
                      <tr key={`${key}-r${ri}`} className="border-b border-obsidian-600 last:border-0 odd:bg-obsidian-900/60">
                        {r.map((c, j) => (
                          <td key={`${key}-r${ri}-${j}`} style={{ textAlign: b.align[j] }} className="px-3 py-2 align-top">
                            {renderInline(c, `${key}-r${ri}-${j}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "quote":
            return (
              <blockquote key={key} className="border-l-2 border-cyan-lab pl-4 text-ink-dim">
                {b.lines.map((l, j) => (
                  <p key={`${key}-${j}`}>{renderInline(l, `${key}-${j}`)}</p>
                ))}
              </blockquote>
            );
          case "ul":
            return (
              <ul key={key} className="list-disc space-y-1 pl-6 marker:text-lime-lab">
                {b.items.map((it, j) => (
                  <li key={`${key}-${j}`}>{renderInline(it, `${key}-${j}`)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} className="list-decimal space-y-1 pl-6 marker:text-cyan-lab">
                {b.items.map((it, j) => (
                  <li key={`${key}-${j}`}>{renderInline(it, `${key}-${j}`)}</li>
                ))}
              </ol>
            );
          default:
            return <p key={key}>{renderInline(b.text, key)}</p>;
        }
      })}
    </div>
  );
}
