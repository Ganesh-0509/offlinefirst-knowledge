# Frankenstein Architecture

Frankenstein Track: stitch together technologies that were never meant to coexist.

## The Three Corpses
1. **1999 P2P file sharing (Napster, BitTorrent 2001).** Died when streaming won. Revived as WebRTC peer-to-peer lesson sharing.
2. **1950s textbooks and 2001 SVGs.** Dense text with figures, killed by video. Revived as compact Markdown lessons with tiny hand-sized SVG diagrams.
3. **2026 local AI.** Data-hungry by reputation. Tamed by running a quantized model in the browser, offline.

## Why They Clash
| Piece | Conflict |
| --- | --- |
| P2P | Decentralized chaos vs. education needs structure |
| Text | Passive vs. learning needs interaction |
| AI | Data-hungry vs. users have no bandwidth |

## The Stitch
- **Structure for P2P**: every lesson is a signed, versioned **bundle** with a manifest and per-chunk hashes. Peers exchange manifests first, then missing chunks only.
- **Interaction for text**: the local tutor reads the bundle from IndexedDB and answers questions, generates extra examples, and re-explains.
- **Bandwidth for AI**: the model downloads once (cached by the Service Worker, shareable via P2P). Everything after runs with zero network.

## Pipeline
```
Server (online, once)                Student device (offline)
TranscriptAgent -> LessonAgent  -->  IndexedDB <-- P2PAgent <--> peers
              \-> DiagramAgent        ^   |
CompressionAgent (size + optional     |   v
 media reduction)                    QAAgent (WebLLM)
```

1. **Generate**: Transcript, Lesson, Diagram agents produce the bundle.
2. **Distribute**: first device pulls from the server, others pull from peers.
3. **Tutor**: QAAgent answers from the local bundle only.

## Design Rules
- The bundle is the unit of everything: storage, transfer, verification, tutoring context.
- No component may require a server after the bundle is local.
- Failure degrades one layer at a time: AI off -> still readable; P2P off -> server download; server off -> peers; all off -> local library.
