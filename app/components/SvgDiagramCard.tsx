import { sanitizeSvg } from "@/lib/agents/diagram";
import type { Diagram } from "@/lib/types";

/**
 * Renders a sanitized SVG through an <img> data URI. Images never execute scripts or load
 * subresources, which adds a second barrier on top of the allowlist sanitizer.
 */
export function SvgDiagramCard({ diagram }: { diagram: Diagram }) {
  const clean = sanitizeSvg(diagram.svg);
  const src = clean ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}` : "";
  const kb = (diagram.bytes / 1024).toFixed(1);
  return (
    <figure className="card overflow-hidden">
      <div className="flex min-h-40 items-center justify-center bg-obsidian-900 p-3">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={diagram.caption} className="max-h-72 w-full object-contain" decoding="async" />
        ) : (
          <p className="text-sm text-ink-dim">Diagram unavailable. Description: {diagram.caption}</p>
        )}
      </div>
      <figcaption className="flex items-start justify-between gap-3 border-t border-obsidian-600 px-3 py-2 text-sm">
        <span className="text-ink-dim">{diagram.caption}</span>
        <span className="shrink-0 rounded-full bg-obsidian-700 px-2 py-0.5 font-mono text-xs text-cyan-lab">{kb} KB</span>
      </figcaption>
    </figure>
  );
}
