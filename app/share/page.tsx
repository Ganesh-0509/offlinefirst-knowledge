"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  P2PAgent,
  decodeBundleToken,
  detectP2PSupport,
  downloadBundleFile,
  encodeBundleToken,
  encodeCompactToken,
  fetchFromRelay,
  importBundleFile,
  publishToRelay,
  type PeerInfo,
} from "@/lib/agents/p2p";
import { verifyBundle } from "@/lib/bundle-hash";
import { getAllBundles, getBundle, recordStat, saveBundleWithSavings, STAT_KEYS, subscribeDb, upsertPeer } from "@/lib/db";
import type { AgentResult, Bundle, P2PTransferProgress } from "@/lib/types";

const HEX64 = /^[0-9a-f]{64}$/;

function fmtBytes(n: number): string {
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const btn = "btn btn-ghost !min-h-9 !px-3 !py-1.5";
const primary = "btn btn-primary !min-h-9 !px-3 !py-1.5";
const field =
  "w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2 font-mono text-xs placeholder:text-ink-dim focus:border-cyan-lab focus:outline-none";

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the manual-select hint */
  }
  return false;
}

/** Deterministic 8x8 matrix derived from the manifest id (visual fingerprint, not a QR code). */
function MatrixBadge({ id }: { id: string }) {
  const cells: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 64; i++) {
    const nibble = parseInt(id[i] ?? "0", 16);
    if (Number.isFinite(nibble) && nibble >= 8) cells.push({ x: i % 8, y: Math.floor(i / 8) });
  }
  return (
    <svg viewBox="0 0 8 8" width={96} height={96} role="img" aria-label={`Fingerprint of lesson ${id.slice(0, 8)}`} className="rounded-md border border-lime-lab/40 bg-obsidian-900 p-1">
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill="#a3e635" />
      ))}
    </svg>
  );
}

function ShareInner() {
  const search = useSearchParams();
  const initialId = search.get("id") ?? "";

  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [selected, setSelected] = useState(initialId);
  const [progress, setProgress] = useState<P2PTransferProgress | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [relayCode, setRelayCode] = useState("");
  const [relayDurable, setRelayDurable] = useState(true);
  const [offer, setOffer] = useState("");
  const [answerIn, setAnswerIn] = useState("");
  const [offerIn, setOfferIn] = useState("");
  const [answerOut, setAnswerOut] = useState("");
  const [relayIn, setRelayIn] = useState("");
  const [tokenIn, setTokenIn] = useState("");
  const [wantId, setWantId] = useState(initialId);
  const [busy, setBusy] = useState(false);
  const agentRef = useRef<P2PAgent | null>(null);
  const [ready, setReady] = useState(false);

  const support = useMemo(() => (typeof window === "undefined" ? { broadcast: false, webrtc: false } : detectP2PSupport()), []);

  const refresh = useCallback(async () => {
    try {
      setBundles(await getAllBundles());
    } catch {
      setNotice({ tone: "error", text: "Could not read the local library." });
    }
  }, []);

  useEffect(() => {
    void refresh();
    return subscribeDb(() => void refresh());
  }, [refresh]);

  // One agent per mount. Cleanup closes channels so StrictMode double-mount is safe.
  useEffect(() => {
    const agent = new P2PAgent({
      getBundle: (id) => getBundle(id),
      onBundle: async (bundle, transport) => {
        await saveBundleWithSavings(bundle);
        setNotice({ tone: "ok", text: `Saved “${bundle.manifest.title}” via ${transport}. Hashes verified.` });
      },
      onProgress: (p) => setProgress(p),
      onPeers: (list) => setPeers(list),
      onBytes: (dir, bytes, peerId) => {
        const key = dir === "received" ? STAT_KEYS.bytesFromPeers : STAT_KEYS.bytesToPeers;
        void recordStat(key, bytes).catch(() => undefined);
        void upsertPeer({
          peerId,
          trust: 1,
          bytesReceived: dir === "received" ? bytes : 0,
          bytesSent: dir === "sent" ? bytes : 0,
          lastSeen: Date.now(),
        }).catch(() => undefined);
      },
    });
    agentRef.current = agent;
    agent.serve(); // false when BroadcastChannel is missing; other transports remain available
    setReady(true);
    return () => {
      agent.close();
      agentRef.current = null;
      setReady(false);
    };
  }, []);

  const current = bundles.find((b) => b.manifest.id === selected);
  const [token, setToken] = useState("");
  useEffect(() => {
    // Compact KIROZ token (deflate). encodeCompactToken falls back to KIRO1 when no compressor exists.
    let cancelled = false;
    if (!current) {
      setToken("");
      return;
    }
    encodeCompactToken(current)
      .then((t) => !cancelled && setToken(t))
      .catch(() => {
        try {
          if (!cancelled) setToken(encodeBundleToken(current));
        } catch {
          if (!cancelled) setToken("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [current]);
  async function acceptBundle(res: AgentResult<Bundle>, transport: P2PTransferProgress["transport"]) {
    if (!res.ok) {
      setNotice({ tone: "error", text: res.error.message });
      setProgress((p) => ({ ...(p ?? emptyProgress), transport, status: "error", error: res.error.message }));
      return;
    }
    if (!(await verifyBundle(res.data))) {
      setNotice({ tone: "error", text: "Verification failed. Nothing was saved." });
      return;
    }
    try {
      await saveBundleWithSavings(res.data);
    } catch {
      setNotice({ tone: "error", text: "Could not save the lesson on this device." });
      return;
    }
    const m = res.data.manifest;
    setProgress({
      bundleId: m.id,
      shareCode: "",
      receivedChunks: m.chunks.length,
      totalChunks: m.chunks.length,
      bytesTransferred: res.bytes,
      peersConnected: 0,
      transport,
      status: "complete",
    });
    setNotice({ tone: "ok", text: `Saved “${m.title}” (${fmtBytes(res.bytes)}). Hashes verified.` });
  }

  function startSeeding() {
    const agent = agentRef.current;
    if (!agent || !current) return;
    if (!agent.serve()) {
      setNotice({ tone: "error", text: "Same-device sharing is not supported here. Use a token, relay code or file." });
      return;
    }
    agent.advertise([current.manifest.id]);
    setSeeding(true);
    setNotice({ tone: "ok", text: "Seeding on this device. Other tabs and paired devices can request this lesson." });
  }

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }

  async function onPublish() {
    if (!current) return;
    const res = await run(() => publishToRelay(current));
    if (!res) return;
    if (res.ok) {
      setRelayCode(res.data.code);
      setRelayDurable(res.data.durable);
    } else setNotice({ tone: "error", text: res.error.message });
  }

  async function onCreateOffer() {
    const agent = agentRef.current;
    if (!agent) return;
    agent.advertise(current ? [current.manifest.id] : []);
    const res = await run(() => agent.createWebRTCOffer());
    if (!res) return;
    if (res.ok) setOffer(res.data.code);
    else setNotice({ tone: "error", text: res.error.message });
  }

  async function onCompleteAnswer() {
    const agent = agentRef.current;
    if (!agent) return;
    const res = await run(() => agent.completeWebRTCAnswer(answerIn.trim()));
    if (!res) return;
    setNotice(res.ok ? { tone: "ok", text: "Connecting… the peer can now request the lesson." } : { tone: "error", text: res.error.message });
  }

  async function onAcceptOffer() {
    const agent = agentRef.current;
    if (!agent) return;
    const res = await run(() => agent.acceptWebRTCOffer(offerIn.trim()));
    if (!res) return;
    if (res.ok) setAnswerOut(res.data.code);
    else setNotice({ tone: "error", text: res.error.message });
  }

  async function onFetchPeers(id: string, from?: string) {
    const agent = agentRef.current;
    const clean = id.trim().toLowerCase();
    if (!agent) return;
    if (!HEX64.test(clean)) {
      setNotice({ tone: "error", text: "A lesson id is 64 hex characters." });
      return;
    }
    // onBundle persists on success; failures arrive here.
    const res = await agent.fetchBundle(clean, from);
    if (!res.ok) {
      setNotice({ tone: "error", text: `${res.error.message} Try a relay code, token or file.` });
    }
  }

  async function onFetchRelay() {
    const res = await run(() => fetchFromRelay(relayIn.trim()));
    if (res) await acceptBundle(res, "relay");
  }

  async function onToken() {
    const res = await run(() => decodeBundleToken(tokenIn.trim()));
    if (res) await acceptBundle(res, "file");
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const res = await run(() => importBundleFile(file));
    if (res) await acceptBundle(res, "file");
  }

  const pct = progress && progress.totalChunks > 0 ? Math.round((progress.receivedChunks / progress.totalChunks) * 100) : 0;
  const available = peers.flatMap((p) => p.bundleIds.map((id) => ({ peer: p, id })));

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <header className="mb-6">
        <Link href="/library" className="text-sm text-ink-dim hover:text-cyan-lab">
          ← Library
        </Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-lime-lab">Share</h1>
        <p className="mt-1 text-sm text-ink-dim">
          Move lessons between devices with no server. Every 16 KB chunk is checked by SHA-256 before it is stored.
        </p>
        <p className="mt-2 flex flex-wrap gap-2 text-xs">
          <Badge ok={support.broadcast}>Same-device (BroadcastChannel)</Badge>
          <Badge ok={support.webrtc}>Device-to-device (WebRTC)</Badge>
          <Badge ok>Token / file (always available)</Badge>
        </p>
      </header>

      {notice && (
        <p
          role="status"
          className={`mb-4 rounded-md border px-3 py-2 text-sm ${
            notice.tone === "ok" ? "border-lime-lab/40 bg-lime-lab/10 text-lime-lab" : "border-rose-lab/50 bg-rose-lab/10 text-rose-lab"
          }`}
        >
          {notice.text}
        </p>
      )}

      {progress && progress.status !== "idle" && (
        <section aria-label="Transfer progress" className="mb-6 rounded-xl border border-cyan-lab/30 bg-cyan-lab/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-cyan-lab capitalize">{progress.status}</span>
            <span className="font-mono text-xs">
              {progress.receivedChunks}/{progress.totalChunks} chunks verified · {fmtBytes(progress.bytesTransferred)} · {progress.peersConnected} peer
              {progress.peersConnected === 1 ? "" : "s"} · {progress.transport}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-obsidian-700" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="h-full bg-lime-lab transition-all" style={{ width: `${pct}%` }} />
          </div>
          {progress.error && <p className="mt-2 text-xs text-rose-lab">{progress.error}</p>}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* SEND */}
        <section className="card p-4" aria-labelledby="send">
          <h2 id="send" className="mb-3 text-xl font-semibold text-lime-lab">
            Send
          </h2>
          <label className="block text-sm">
            <span className="mb-1 block text-ink-dim">Lesson to share</span>
            <select
              value={selected}
              onChange={(e) => {
                setSelected(e.target.value);
                setSeeding(false);
                setRelayCode("");
                setRelayDurable(true);
              }}
              className="w-full rounded-md border border-obsidian-600 bg-obsidian-900 px-3 py-2 text-sm"
            >
              <option value="">Choose a lesson…</option>
              {bundles.map((b) => (
                <option key={b.manifest.id} value={b.manifest.id}>
                  {b.manifest.title}
                </option>
              ))}
            </select>
          </label>

          {current ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-start gap-3">
                <MatrixBadge id={current.manifest.id} />
                <div className="min-w-0 text-xs">
                  <div className="text-ink-dim">Lesson id</div>
                  <code className="break-all">{current.manifest.id}</code>
                  <div className="mt-1 text-ink-dim">
                    {fmtBytes(current.manifest.gzipBytes)} gzipped · {current.manifest.chunks.length} chunks
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={startSeeding} disabled={!ready}>
                  {seeding ? "Seeding (tap to re-announce)" : "Start seeding"}
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    if (!downloadBundleFile(current)) setNotice({ tone: "error", text: "File download is not supported here. Copy the token instead." });
                  }}
                >
                  Export .kiro.json
                </button>
              </div>

              <CopyBox label="Share token (KIROZ: compact)" value={token} onCopied={setNotice} rows={3} />

              <div>
                <button type="button" className={btn} onClick={() => void onPublish()} disabled={busy}>
                  Get relay code (needs internet)
                </button>
                {relayCode && <CopyBox label="Relay code" value={relayCode} onCopied={setNotice} rows={1} />}
                {relayCode && !relayDurable && (
                  <p className="mt-2 text-xs text-amber-lab">
                    Serverless relay code works on warm instance; for guaranteed cross-device delivery use the compact Share token or .kiro.json file.
                  </p>
                )}
              </div>

              <div className="rounded-md border border-obsidian-600 p-3">
                <h3 className="mb-2 text-sm font-semibold text-cyan-lab">WebRTC pairing (same Wi-Fi or hotspot)</h3>
                {support.webrtc ? (
                  <div className="space-y-2">
                    <button type="button" className={btn} onClick={() => void onCreateOffer()} disabled={busy}>
                      1. Create offer
                    </button>
                    {offer && <CopyBox label="Offer code: send to the receiver" value={offer} onCopied={setNotice} rows={3} />}
                    <textarea value={answerIn} onChange={(e) => setAnswerIn(e.target.value)} rows={3} placeholder="2. Paste the receiver's answer code" className={field} aria-label="Answer code" />
                    <button type="button" className={btn} onClick={() => void onCompleteAnswer()} disabled={busy || !answerIn.trim()}>
                      3. Connect
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-amber-lab">WebRTC is not available in this browser. Use the token, relay code or file.</p>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-ink-dim">
              {bundles.length === 0 ? "No lessons stored yet. Open the library first." : "Select a lesson to see its share options."}
            </p>
          )}
        </section>

        {/* RECEIVE */}
        <section className="card p-4" aria-labelledby="receive">
          <h2 id="receive" className="mb-3 text-xl font-semibold text-cyan-lab">
            Receive
          </h2>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Nearby peers</h3>
            {available.length === 0 ? (
              <p className="text-xs text-ink-dim">
                {support.broadcast ? "No peers yet. Open this page in another tab or paired device that is seeding." : "Not supported in this browser."}
              </p>
            ) : (
              <ul className="space-y-1 text-xs">
                {available.map(({ peer, id }) => (
                  <li key={`${peer.peerId}-${id}`} className="flex items-center justify-between gap-2 rounded border border-obsidian-600 px-2 py-1">
                    <span className="min-w-0 truncate font-mono">
                      {peer.transport} · {id.slice(0, 12)}…
                    </span>
                    <button type="button" className={btn} onClick={() => void onFetchPeers(id, peer.peerId)}>
                      Get
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <input value={wantId} onChange={(e) => setWantId(e.target.value)} placeholder="Lesson id (64 hex)" className={field} aria-label="Lesson id to fetch from peers" />
              <button type="button" className={btn} onClick={() => void onFetchPeers(wantId)} disabled={!ready || !wantId.trim()}>
                Fetch
              </button>
            </div>
          </div>

          <Divider />
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Relay code</h3>
            <div className="flex gap-2">
              <input value={relayIn} onChange={(e) => setRelayIn(e.target.value)} placeholder="Relay code" className={field} aria-label="Relay code" />
              <button type="button" className={btn} onClick={() => void onFetchRelay()} disabled={busy || !relayIn.trim()}>
                Fetch
              </button>
            </div>
          </div>

          <Divider />
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Share token</h3>
            <textarea value={tokenIn} onChange={(e) => setTokenIn(e.target.value)} rows={3} placeholder="KIRO1:…" className={field} aria-label="Share token" />
            <button type="button" className={btn} onClick={() => void onToken()} disabled={busy || !tokenIn.trim()}>
              Verify and save
            </button>
          </div>

          <Divider />
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">WebRTC pairing</h3>
            {support.webrtc ? (
              <>
                <textarea value={offerIn} onChange={(e) => setOfferIn(e.target.value)} rows={3} placeholder="Paste the sender's offer code" className={field} aria-label="Offer code" />
                <button type="button" className={btn} onClick={() => void onAcceptOffer()} disabled={busy || !offerIn.trim()}>
                  Create answer
                </button>
                {answerOut && <CopyBox label="Answer code: send back to the sender, then fetch the lesson id above" value={answerOut} onCopied={setNotice} rows={3} />}
              </>
            ) : (
              <p className="text-xs text-amber-lab">WebRTC is not available in this browser.</p>
            )}
          </div>

          <Divider />
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">.kiro.json file</h3>
            <input type="file" accept=".json,application/json" onChange={onFile} className="block w-full text-xs text-ink file:mr-3 file:rounded-md file:border file:border-obsidian-600 file:bg-obsidian-800 file:px-3 file:py-1.5 file:text-ink" aria-label="Import .kiro.json file" />
          </div>
        </section>
      </div>
    </div>
  );
}

const emptyProgress: P2PTransferProgress = {
  bundleId: "",
  shareCode: "",
  receivedChunks: 0,
  totalChunks: 0,
  bytesTransferred: 0,
  peersConnected: 0,
  transport: "file",
  status: "idle",
};

function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`rounded-full border px-2.5 py-1 ${ok ? "border-lime-lab/40 text-lime-lab" : "border-amber-lab/50 text-amber-lab"}`}>
      {children}
      {ok ? "" : " (unavailable)"}
    </span>
  );
}

function Divider() {
  return <hr className="my-4 border-obsidian-600" />;
}

function CopyBox({
  label,
  value,
  rows,
  onCopied,
}: {
  label: string;
  value: string;
  rows: number;
  onCopied: (n: { tone: "ok" | "error"; text: string }) => void;
}) {
  return (
    <div className="mt-2">
      <div className="mb-1 flex items-center justify-between text-xs text-ink-dim">
        <span>
          {label} · {fmtBytes(value.length)}
        </span>
        <button
          type="button"
          className="text-cyan-lab hover:underline"
          onClick={async () =>
            onCopied(
              (await copyText(value))
                ? { tone: "ok", text: `${label} copied.` }
                : { tone: "error", text: "Clipboard is unavailable. Select the text and copy it manually." }
            )
          }
        >
          Copy
        </button>
      </div>
      <textarea readOnly value={value} rows={rows} onFocus={(e) => e.currentTarget.select()} className={field} aria-label={label} />
    </div>
  );
}

export default function SharePage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl px-4 py-10 text-sm text-ink-dim">Loading share tools…</div>}>
      <ShareInner />
    </Suspense>
  );
}
