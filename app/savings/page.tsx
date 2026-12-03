"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getAllBundles, getStats, getStorageMode, subscribeDb, type StatsMap, type StorageMode } from "@/lib/db";
import type { Bundle } from "@/lib/types";

const fmtBytes = (n: number): string =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
const usd = (n: number): string => `$${n < 0.01 ? n.toFixed(5) : n.toFixed(2)}`;
const GB = 1024 ** 3;

export default function SavingsPage() {
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [stats, setStats] = useState<StatsMap>({});
  const [mode, setMode] = useState<StorageMode | null>(null);
  const [perGB, setPerGB] = useState(10);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [b, s, m] = await Promise.all([getAllBundles(), getStats(), getStorageMode()]);
      setBundles(b);
      setStats(s);
      setMode(m);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return subscribeDb(() => void refresh());
  }, [refresh]);

  const sourceTotal = bundles.reduce((a, b) => a + b.manifest.source.originalBytes, 0);
  const packageTotal = bundles.reduce((a, b) => a + b.manifest.gzipBytes, 0);
  const savedLive = Math.max(stats.bytesSaved ?? 0, sourceTotal - packageTotal);
  const fromPeers = stats.bytesFromPeers ?? 0;
  const toPeers = stats.bytesToPeers ?? 0;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="eyebrow">Savings</p>
        <h1 className="text-3xl font-bold">What you are not downloading</h1>
        {mode === "memory" && <p className="text-sm text-amber-lab">Storage is in memory only. Numbers reset when you close the tab.</p>}
      </header>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Bytes saved" value={fmtBytes(savedLive)} accent />
        <Stat label="Lessons stored" value={String(bundles.length)} />
        <Stat label="Received from peers" value={fmtBytes(fromPeers)} />
        <Stat label="Shared to peers" value={fmtBytes(toPeers)} />
      </dl>

      <div className="card p-4">
        <label htmlFor="pergb" className="flex justify-between text-sm">
          <span>Data price ($ per GB)</span>
          <span className="font-mono text-lime-lab">{perGB}</span>
        </label>
        <input id="pergb" type="range" min={1} max={30} value={perGB} onChange={(e) => setPerGB(Number(e.target.value))} className="mt-2 w-full accent-lime-400" />
      </div>

      {!loaded ? (
        <p className="text-ink-dim">Loading...</p>
      ) : bundles.length === 0 ? (
        <div className="card p-6 text-center">
          <p className="text-ink-dim">No lessons on this device yet.</p>
          <Link href="/library" className="btn btn-primary mt-4">
            Go to library
          </Link>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Video size compared with lesson package size per lesson</caption>
            <thead className="border-b border-obsidian-600 text-xs text-ink-dim">
              <tr>
                <th scope="col" className="p-3">Lesson</th>
                <th scope="col" className="p-3">Source</th>
                <th scope="col" className="p-3">Package</th>
                <th scope="col" className="p-3">Ratio</th>
                <th scope="col" className="p-3">Video cost</th>
                <th scope="col" className="p-3">Package cost</th>
              </tr>
            </thead>
            <tbody>
              {bundles.map((b) => {
                const src = b.manifest.source.originalBytes;
                const pkg = b.manifest.gzipBytes;
                const isBaseline = b.manifest.source.kind === "wikipedia" || b.manifest.source.ref.startsWith("sample:");
                return (
                  <tr key={b.manifest.id} className="border-b border-obsidian-700 last:border-0">
                    <th scope="row" className="p-3 font-medium">
                      <Link href={`/lesson/${b.lesson.id}`} className="text-cyan-lab underline-offset-2 hover:underline">
                        {b.manifest.title}
                      </Link>
                      {isBaseline && <span className="ml-2 text-xs font-normal text-ink-dim">(vs 50 MB 10-min video baseline)</span>}
                    </th>
                    <td className="p-3 font-mono">{fmtBytes(src)}</td>
                    <td className="p-3 font-mono">{fmtBytes(pkg)}</td>
                    <td className="p-3 font-mono text-lime-lab">{pkg > 0 ? `${Math.round(src / pkg).toLocaleString()}x` : "n/a"}</td>
                    <td className="p-3 font-mono text-rose-lab">{usd((src / GB) * perGB)}</td>
                    <td className="p-3 font-mono">{usd((pkg / GB) * perGB)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-obsidian-600 font-semibold">
              <tr>
                <th scope="row" className="p-3">Total</th>
                <td className="p-3 font-mono">{fmtBytes(sourceTotal)}</td>
                <td className="p-3 font-mono">{fmtBytes(packageTotal)}</td>
                <td className="p-3 font-mono text-lime-lab">{packageTotal > 0 ? `${Math.round(sourceTotal / packageTotal).toLocaleString()}x` : "n/a"}</td>
                <td className="p-3 font-mono text-rose-lab">{usd((sourceTotal / GB) * perGB)}</td>
                <td className="p-3 font-mono">{usd((packageTotal / GB) * perGB)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <Link href="/library" className="btn btn-ghost">
        Back to library
      </Link>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="card p-3">
      <dt className="text-xs text-ink-dim">{label}</dt>
      <dd className={`mt-1 font-mono ${accent ? "text-2xl font-bold text-lime-lab" : "text-lg"}`}>{value}</dd>
    </div>
  );
}
