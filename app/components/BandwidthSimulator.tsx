"use client";

import { useState } from "react";

const VIDEO_BYTES = 50 * 1024 * 1024;
const PACKAGE_BYTES = 50 * 1024;
const GB = 1024 ** 3;

function fmtBytes(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${Math.round(n)} B`;
}
const usd = (n: number): string => (n >= 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(n < 0.01 ? 4 : 3)}`);

export function BandwidthSimulator() {
  const [lessons, setLessons] = useState(100);
  const [perGB, setPerGB] = useState(10);
  const [students, setStudents] = useState(30);

  // Video: every student streams every lesson. Package: each student downloads it once.
  const videoTotal = VIDEO_BYTES * lessons * students;
  const packageTotal = PACKAGE_BYTES * lessons * students;
  // With sharing, one device downloads from the server and peers copy it locally.
  const serverWithP2P = PACKAGE_BYTES * lessons;
  const costVideo = (videoTotal / GB) * perGB;
  const costPackage = (packageTotal / GB) * perGB;
  const costP2P = (serverWithP2P / GB) * perGB;
  const ratio = videoTotal / Math.max(1, serverWithP2P);

  const slider = (id: string, label: string, value: number, min: number, max: number, step: number, set: (n: number) => void, suffix = "") => (
    <div>
      <label htmlFor={id} className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-mono text-lime-lab">
          {value}
          {suffix}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        className="mt-2 w-full accent-lime-400"
      />
    </div>
  );

  return (
    <div className="card grid gap-6 p-5 md:grid-cols-2">
      <div className="space-y-5">
        {slider("sim-lessons", "Lessons per student", lessons, 1, 500, 1, setLessons)}
        {slider("sim-price", "Data price ($ per GB)", perGB, 1, 30, 1, setPerGB)}
        {slider("sim-peers", "Students in the classroom", students, 1, 100, 1, setStudents)}
        <p className="text-xs text-ink-dim">Assumes a 50 MB video and a 50 KB lesson package. Real bundle sizes appear on the savings page.</p>
      </div>
      <div className="space-y-3" aria-live="polite">
        <Row label="Video, whole class" bytes={fmtBytes(videoTotal)} cost={usd(costVideo)} tone="text-rose-lab" />
        <Row label="Packages, each downloads" bytes={fmtBytes(packageTotal)} cost={usd(costPackage)} tone="text-amber-lab" />
        <Row label="Packages, one download + P2P" bytes={fmtBytes(serverWithP2P)} cost={usd(costP2P)} tone="text-lime-lab" />
        <p className="pt-2 text-center text-3xl font-bold text-lime-lab">
          {Math.round(ratio).toLocaleString()}x <span className="text-base font-normal text-ink-dim">less server data</span>
        </p>
      </div>
    </div>
  );
}

function Row({ label, bytes, cost, tone }: { label: string; bytes: string; cost: string; tone: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-obsidian-900 px-3 py-2">
      <span className="text-sm text-ink-dim">{label}</span>
      <span className={`font-mono text-sm ${tone}`}>
        {bytes} · {cost}
      </span>
    </div>
  );
}
