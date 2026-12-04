"use client";

import { useEffect, useState } from "react";
import { TrendingDown, Zap } from "lucide-react";
import { getStats, STAT_KEYS, subscribeDb, type StatsMap } from "@/lib/db";

const GB = 1024 ** 3;
const DEFAULT_COST_PER_GB = 10; // USD

function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

function formatMoney(usd: number): string {
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.01) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(4)}`;
}

export function SavingsCounter({ compact = false }: { compact?: boolean }) {
  const [stats, setStats] = useState<StatsMap>({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function load() {
      const s = await getStats().catch((): StatsMap => ({}));
      if (mounted) {
        setStats(s);
        setIsLoading(false);
      }
    }

    void load();
    const unsubscribe = subscribeDb(() => void load());

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const bytesSaved = stats[STAT_KEYS.bytesSaved] || 0;
  const bytesFromPeers = stats[STAT_KEYS.bytesFromPeers] || 0;
  const bytesToPeers = stats[STAT_KEYS.bytesToPeers] || 0;
  const lessonsOpened = stats[STAT_KEYS.lessonsOpened] || 0;

  const totalBytes = bytesSaved + bytesFromPeers;
  const moneySaved = (totalBytes / GB) * DEFAULT_COST_PER_GB;
  const peerNetwork = bytesToPeers > 0;

  if (isLoading) {
    return compact ? null : (
      <div className="card animate-pulse p-4">
        <div className="h-16 rounded bg-obsidian-700" />
      </div>
    );
  }

  if (totalBytes === 0 && !compact) {
    return (
      <div className="card border-dashed p-6 text-center">
        <Zap className="mx-auto mb-2 size-8 text-ink-dim/40" aria-hidden />
        <p className="text-sm text-ink-dim">Start reading lessons to track your savings!</p>
      </div>
    );
  }

  if (compact) {
    return (
      <div
        className="inline-flex items-center gap-1.5 rounded-full border border-lime-lab/30 bg-lime-lab/10 px-2.5 py-1 text-xs font-medium"
        title={`${formatBytes(totalBytes)} avoided at $${DEFAULT_COST_PER_GB}/GB`}
      >
        <TrendingDown className="size-3.5 text-lime-lab" strokeWidth={2.5} aria-hidden />
        <span className="font-mono font-semibold text-lime-lab">{formatMoney(moneySaved)}</span>
        <span className="text-ink-dim">saved</span>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="bg-gradient-to-r from-lime-lab/10 to-cyan-lab/10 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-ink-dim">Total Data &amp; Money Saved</p>
            <div className="mt-2 flex flex-wrap items-baseline gap-3">
              <span className="text-3xl font-bold text-lime-lab sm:text-4xl">{formatMoney(moneySaved)}</span>
              <span className="text-base text-ink-dim sm:text-lg">≈ {formatBytes(totalBytes)}</span>
            </div>
            <p className="mt-2 text-xs text-ink-dim">At ${DEFAULT_COST_PER_GB}/GB mobile data cost</p>
          </div>
          <div className="rounded-full bg-lime-lab/20 p-3">
            <TrendingDown className="size-6 text-lime-lab" strokeWidth={2.5} aria-hidden />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-px bg-obsidian-700 p-px">
        <div className="bg-obsidian-800 p-3 text-center sm:p-4">
          <div className="text-lg font-bold text-cyan-lab sm:text-2xl">{lessonsOpened}</div>
          <div className="mt-1 text-xs text-ink-dim">Lessons opened</div>
        </div>
        <div className="bg-obsidian-800 p-3 text-center sm:p-4">
          <div className="text-lg font-bold text-amber-lab sm:text-2xl">{formatBytes(bytesFromPeers)}</div>
          <div className="mt-1 text-xs text-ink-dim">From peers</div>
        </div>
        <div className="bg-obsidian-800 p-3 text-center sm:p-4">
          <div className="text-lg font-bold text-lime-lab sm:text-2xl">{formatBytes(bytesToPeers)}</div>
          <div className="mt-1 text-xs text-ink-dim">Shared to peers</div>
        </div>
      </div>

      {peerNetwork && (
        <div className="bg-obsidian-900 px-4 py-3 text-center">
          <p className="text-sm">
            <span className="font-semibold text-lime-lab">P2P Network Active:</span>{" "}
            <span className="text-ink-dim">You&apos;re helping others learn without server costs.</span>
          </p>
        </div>
      )}
    </div>
  );
}
