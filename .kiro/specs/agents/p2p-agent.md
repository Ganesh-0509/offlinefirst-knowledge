# P2PAgent

**Runs**: client. **Files**: `lib/agents/p2p.ts`.

## Purpose
Move bundles between devices without the server, like BitTorrent for lessons.

## Contract
```ts
interface P2PAgent {
  advertise(bundleIds: string[]): void;
  discover(): AsyncIterable<PeerInfo>;
  fetchBundle(bundleId: string, from?: PeerId): Promise<AgentResult<Bundle>>;
  serve(): boolean; // false when BroadcastChannel is unavailable
  stats(): { bytesSent: number; bytesReceived: number; peers: number };
}
```
Protocol messages are defined in design.md section 5.

## Behavior
1. **Same device**: `BroadcastChannel("offlinefirst-p2p")` announces `hello` and carries signaling.
2. **Cross device**: WebRTC DataChannel. Signaling by copy/paste of SDP codes (`KIRO1RTC:` prefix; no QR library is bundled to keep the client small). Works on the same Wi-Fi or hotspot without internet.
3. Exchange manifests, compute missing chunks, request them from any peer that has them (parallel, rarest-first).
4. Verify each 16KB chunk against `manifest.chunks`, then verify the manifest id, then write to IndexedDB atomically.
   For tokens, files and relay payloads (`acceptBundle`), after hash verification every diagram SVG over 10240 bytes rejects the bundle (`SVG_TOO_LARGE`), and the rest pass through `sanitizeSvg` with `bytes` recomputed.
5. Record bytes from peers in `stats` to show savings.

## Safety and fallback
- Never trust peer metadata. Validate message shapes and sizes (max chunk 16KB, max manifest 64KB).
- Bad chunk: discard, mark the peer untrusted for the session.
- Limit concurrent peers (default 5) and request rate to avoid abuse.
- Fallback order: other peer, relay `/api/relay`, server download, manual file import/export.
- Feature-detect `RTCPeerConnection` and `BroadcastChannel`.

## Acceptance
- Device B obtains a bundle from device A with 0 server bytes, and hashes match.
- A tampered chunk is rejected and the transfer completes from another source.
