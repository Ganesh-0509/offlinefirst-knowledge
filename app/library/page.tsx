"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteBundle,
  getAllBundles,
  getStats,
  getStorageMode,
  saveBundle,
  seedSampleBundlesIfEmpty,
  STAT_KEYS,
  subscribeDb,
  type StatsMap,
  type StorageMode,
} from "@/lib/db";
import { downloadBundleFile, importBundleFile } from "@/lib/agents/p2p";
import { verifyBundle } from "@/lib/bundle-hash";
import type { Bundle } from "@/lib/types";

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function ratioOf(b: Bundle): number {
  const size = b.manifest.gzipBytes > 0 ? b.manifest.gzipBytes : b.manifest.totalBytes;
  return size > 0 ? b.manifest.source.originalBytes / size : 0;
}

const btn =
  "inline-flex items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 hover:border-cyan-400 hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400";

export default function LibraryPage() {
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [stats, setStats] = useState<StatsMap>({});
  const [mode, setMode] = useState<StorageMode>("indexeddb");
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("all");
  const [source, setSource] = useState("all");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const [all, s, m] = await Promise.all([getAllBundles(), getStats(), getStorageMode()]);
      setBundles(all);
      setStats(s);
      setMode(m);
    } catch {
      setNotice({ tone: "error", text: "Could not read the local library." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await seedSampleBundlesIfEmpty();
      } catch {
        /* the library still renders whatever is stored */
      }
      if (alive) await refresh();
    })();
    const unsub = subscribeDb(() => void refresh());
    return () => {
      alive = false;
      unsub();
    };
  }, [refresh]);

  useEffect(() => {
    if (typeof navigator === "undefined" || typeof window === "undefined") return;
    // `navigator.onLine` is missing in some webviews; assume online and rely on fetch errors.
    const update = () => setOnline(typeof navigator.onLine === "boolean" ? navigator.onLine : true);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const languages = useMemo(() => Array.from(new Set(bundles.map((b) => b.manifest.language))).sort(), [bundles]);
  const sources = useMemo(() => Array.from(new Set(bundles.map((b) => b.manifest.source.kind))).sort(), [bundles]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bundles.filter((b) => {
      if (language !== "all" && b.manifest.language !== language) return false;
      if (source !== "all" && b.manifest.source.kind !== source) return false;
      if (!q) return true;
      const hay = [b.manifest.title, b.lesson.summary, ...b.lesson.objectives, ...b.lesson.sections.map((s) => s.heading)]
        .join(" ")
        .toLowerCase();
      return q.split(/\s+/).every((t) => hay.includes(t));
    });
  }, [bundles, query, language, source]);

  const totalGzip = bundles.reduce((n, b) => n + b.manifest.gzipBytes, 0);

  async function onImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const res = await importBundleFile(file);
    if (!res.ok) {
      setNotice({ tone: "error", text: res.error.message });
      return;
    }
    if (!(await verifyBundle(res.data))) {
      setNotice({ tone: "error", text: "That file failed hash verification and was not saved." });
      return;
    }
    try {
      await saveBundle(res.data);
      setNotice({ tone: "ok", text: `Imported “${res.data.manifest.title}”.` });
      await refresh();
    } catch {
      setNotice({ tone: "error", text: "Could not save the imported lesson." });
    }
  }

  async function onDelete(b: Bundle) {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      if (!window.confirm(`Delete “${b.manifest.title}” from this device?`)) return;
    }
    try {
      await deleteBundle(b.manifest.id);
      setNotice({ tone: "ok", text: `Deleted “${b.manifest.title}”.` });
      await refresh();
    } catch {
      setNotice({ tone: "error", text: "Could not delete the lesson." });
    }
  }

  function onExport(b: Bundle) {
    if (!downloadBundleFile(b)) {
      setNotice({ tone: "error", text: "File download is not supported here. Use the Share page token instead." });
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 text-zinc-100">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-lime-300">Library</h1>
          <p className="mt-1 text-sm text-zinc-400">
            {bundles.length} lesson{bundles.length === 1 ? "" : "s"} on this device, {fmtBytes(totalGzip)} gzipped in total.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`rounded-full border px-2.5 py-1 ${
              online ? "border-lime-400/40 text-lime-300" : "border-amber-400/50 text-amber-300"
            }`}
          >
            {online ? "Online" : "Offline: all lessons below still work"}
          </span>
          <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" onChange={onImport} aria-label="Import .kiro.json lesson file" />
          <button type="button" className={btn} onClick={() => fileRef.current?.click()}>
            Import .kiro.json
          </button>
          <Link href="/share" className={btn}>
            Share
          </Link>
        </div>
      </header>

      {mode === "memory" && (
        <p role="alert" className="mb-4 rounded-md border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
          Browser storage is unavailable. Lessons are kept in memory for this session only. Export them to keep a copy.
        </p>
      )}
      {notice && (
        <p
          role="status"
          className={`mb-4 rounded-md border px-3 py-2 text-sm ${
            notice.tone === "ok" ? "border-lime-400/40 bg-lime-400/10 text-lime-200" : "border-red-400/50 bg-red-400/10 text-red-200"
          }`}
        >
          {notice.text}
        </p>
      )}

      <section aria-label="Data savings" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Saved vs video" value={fmtBytes(stats[STAT_KEYS.bytesSaved] ?? 0)} tone="lime" />
        <Stat label="Received from peers" value={fmtBytes(stats[STAT_KEYS.bytesFromPeers] ?? 0)} tone="cyan" />
        <Stat label="Sent to peers" value={fmtBytes(stats[STAT_KEYS.bytesToPeers] ?? 0)} tone="amber" />
      </section>

      <section aria-label="Search and filters" className="mb-6 flex flex-wrap gap-2">
        <label className="min-w-[14rem] flex-1">
          <span className="sr-only">Search lessons</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, objectives, headings (works offline)"
            className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none"
          />
        </label>
        <label>
          <span className="sr-only">Language</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm">
            <option value="all">All languages</option>
            {languages.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Source</span>
          <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm">
            <option value="all">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </section>

      {loading ? (
        <p className="text-sm text-zinc-400">Loading local lessons…</p>
      ) : visible.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-700 p-6 text-center text-sm text-zinc-400">
          {bundles.length === 0
            ? "No lessons yet. Import a .kiro.json file, receive one on the Share page, or create one while online."
            : "No lessons match your filters."}
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {visible.map((b) => (
            <li key={b.manifest.id} className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-lime-400/40 bg-lime-400/10 px-2 py-0.5 text-lime-300">Cached Offline</span>
                <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-zinc-300">
                  {b.manifest.language} · {b.manifest.source.kind}
                </span>
                {b.manifest.reviewStatus === "unreviewed" && (
                  <span className="rounded-full border border-amber-400/50 px-2 py-0.5 text-amber-300">Unreviewed</span>
                )}
              </div>
              <h2 className="text-lg font-semibold text-zinc-50">{b.manifest.title}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{b.lesson.summary}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-zinc-500">Packed</dt>
                  <dd className="font-mono text-zinc-200">{fmtBytes(b.manifest.totalBytes)}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Gzipped</dt>
                  <dd className="font-mono text-zinc-200">{fmtBytes(b.manifest.gzipBytes)}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Video source</dt>
                  <dd className="font-mono text-zinc-200">{fmtBytes(b.manifest.source.originalBytes)}</dd>
                </div>
              </dl>
              <p className="mt-2 text-sm">
                <span className="font-mono text-lg font-bold text-cyan-300">{Math.round(ratioOf(b)).toLocaleString()}x</span>{" "}
                <span className="text-zinc-400">smaller than the video</span>
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href={`/lesson/${b.lesson.id}`} className="rounded-md bg-lime-400 px-3 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-lime-300">
                  Read
                </Link>
                <Link href={`/tutor/${b.lesson.id}`} className={btn}>
                  Tutor
                </Link>
                <Link href={`/share?id=${b.manifest.id}`} className={btn}>
                  Share
                </Link>
                <button type="button" className={btn} onClick={() => onExport(b)}>
                  Export
                </button>
                <button
                  type="button"
                  className={`${btn} hover:!border-red-400 hover:!text-red-300`}
                  onClick={() => void onDelete(b)}
                  aria-label={`Delete ${b.manifest.title}`}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: "lime" | "cyan" | "amber" }) {
  const color = tone === "lime" ? "text-lime-300" : tone === "cyan" ? "text-cyan-300" : "text-amber-300";
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`font-mono text-lg font-bold ${color}`}>{value}</div>
    </div>
  );
}
