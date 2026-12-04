"use client";

import { Check, Sparkles, X } from "lucide-react";

type Platform = {
  name: string;
  dataUsage: string;
  offlineMode: boolean;
  offlineDetails: string;
  p2pSharing: boolean;
  aiTutor: boolean;
  costPer100: string;
  highlight?: boolean;
};

const platforms: Platform[] = [
  {
    name: "YouTube",
    dataUsage: "~5 GB",
    offlineMode: true,
    offlineDetails: "Premium only, downloads full videos",
    p2pSharing: false,
    aiTutor: false,
    costPer100: "$50",
  },
  {
    name: "Khan Academy",
    dataUsage: "~3–5 GB",
    offlineMode: true,
    offlineDetails: "Mobile app downloads, requires pre-selection",
    p2pSharing: false,
    aiTutor: true,
    costPer100: "$30–50",
  },
  {
    name: "Wikipedia Offline (Kiwix)",
    dataUsage: "~400 MB+ ZIM",
    offlineMode: true,
    offlineDetails: "Full ZIM encyclopedia packs, text/static",
    p2pSharing: false,
    aiTutor: false,
    costPer100: "$4+",
  },
  {
    name: "OfflineFirst Knowledge",
    dataUsage: "≤ 5 MB",
    offlineMode: true,
    offlineDetails: "Service worker + IndexedDB, works in airplane mode",
    p2pSharing: true,
    aiTutor: true,
    costPer100: "≤ $0.05",
    highlight: true,
  },
];

function FeatureIcon({ yes }: { yes: boolean }) {
  return (
    <span className="inline-flex items-center justify-center">
      {yes ? (
        <Check className="size-5 text-lime-lab" strokeWidth={2.5} aria-hidden />
      ) : (
        <X className="size-5 text-ink-dim/40" strokeWidth={2} aria-hidden />
      )}
      <span className="sr-only">{yes ? "Yes" : "No"}</span>
    </span>
  );
}

export function ComparisonTable() {
  return (
    <div className="card min-w-0 overflow-hidden">
      <div className="bg-obsidian-900 px-5 py-4">
        <h3 className="flex items-center gap-2 text-xl font-bold">
          <Sparkles className="size-5 text-lime-lab" aria-hidden />
          Why OfflineFirst vs Existing Platforms?
        </h3>
        <p className="mt-1 text-sm text-ink-dim">100 lessons comparison at $10/GB data cost (50 KB budget per lesson)</p>
      </div>
      <ul className="divide-y divide-obsidian-700 md:hidden" aria-label="Platform comparison cards">
        {platforms.map((p) => (
          <li key={p.name} className={`space-y-2 p-4 ${p.highlight ? "bg-lime-lab/5 ring-1 ring-inset ring-lime-lab/30" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={p.highlight ? "font-bold text-lime-lab" : "font-semibold"}>{p.name}</span>
                {p.highlight && (
                  <span className="rounded bg-lime-lab/20 px-1.5 py-0.5 text-xs font-semibold text-lime-lab">This project</span>
                )}
              </div>
              <span className={`font-mono text-sm ${p.highlight ? "font-bold text-lime-lab" : "text-ink-dim"}`}>
                {p.dataUsage} · {p.costPer100}
              </span>
            </div>
            <p className="text-xs text-ink-dim">{p.offlineDetails}</p>
            <div className="flex flex-wrap gap-4 pt-1 text-xs text-ink-dim">
              <span className="inline-flex items-center gap-1">
                Offline <FeatureIcon yes={p.offlineMode} />
              </span>
              <span className="inline-flex items-center gap-1">
                P2P <FeatureIcon yes={p.p2pSharing} />
              </span>
              <span className="inline-flex items-center gap-1">
                Tutor <FeatureIcon yes={p.aiTutor} />
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-obsidian-600">
              <th scope="col" className="px-5 py-3 text-left font-semibold">Platform</th>
              <th scope="col" className="px-5 py-3 text-left font-semibold">Data Usage</th>
              <th scope="col" className="px-5 py-3 text-left font-semibold">Offline Mode</th>
              <th scope="col" className="px-5 py-3 text-center font-semibold">P2P Sharing</th>
              <th scope="col" className="px-5 py-3 text-center font-semibold">AI Tutor</th>
              <th scope="col" className="px-5 py-3 text-right font-semibold">Cost per 100</th>
            </tr>
          </thead>
          <tbody>
            {platforms.map((p) => (
              <tr
                key={p.name}
                className={`border-b border-obsidian-700 last:border-0 ${
                  p.highlight ? "bg-lime-lab/5 ring-1 ring-inset ring-lime-lab/30" : ""
                }`}
              >
                <th scope="row" className="px-5 py-4 text-left font-normal">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={p.highlight ? "font-bold text-lime-lab" : "font-medium"}>{p.name}</span>
                    {p.highlight && (
                      <span className="rounded bg-lime-lab/20 px-1.5 py-0.5 text-xs font-semibold text-lime-lab">
                        This project
                      </span>
                    )}
                  </div>
                </th>
                <td className="px-5 py-4 whitespace-nowrap">
                  <span className={`font-mono ${p.highlight ? "font-bold text-lime-lab" : "text-ink-dim"}`}>
                    {p.dataUsage}
                  </span>
                </td>
                <td className="px-5 py-4">
                  <div className="flex items-start gap-2">
                    <FeatureIcon yes={p.offlineMode} />
                    <span className="text-xs text-ink-dim">{p.offlineDetails}</span>
                  </div>
                </td>
                <td className="px-5 py-4 text-center">
                  <FeatureIcon yes={p.p2pSharing} />
                </td>
                <td className="px-5 py-4 text-center">
                  <FeatureIcon yes={p.aiTutor} />
                </td>
                <td className="px-5 py-4 text-right whitespace-nowrap">
                  <span className={`font-mono ${p.highlight ? "text-lg font-bold text-lime-lab" : ""}`}>
                    {p.costPer100}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bg-obsidian-900 px-5 py-4">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-lg bg-obsidian-800 p-3 text-center">
            <div className="text-2xl font-bold text-lime-lab">1000x</div>
            <div className="mt-1 text-xs text-ink-dim">smaller than video</div>
          </div>
          <div className="rounded-lg bg-obsidian-800 p-3 text-center">
            <div className="text-2xl font-bold text-cyan-lab">100%</div>
            <div className="mt-1 text-xs text-ink-dim">works offline</div>
          </div>
          <div className="rounded-lg bg-obsidian-800 p-3 text-center">
            <div className="text-2xl font-bold text-amber-lab">Device → Device</div>
            <div className="mt-1 text-xs text-ink-dim">P2P sharing without servers</div>
          </div>
        </div>
      </div>
    </div>
  );
}
