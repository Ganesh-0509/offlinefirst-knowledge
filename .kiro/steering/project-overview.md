# OfflineFirst Knowledge: Project Overview

Kiroween 2026, Frankenstein Track.

## Mission
Deliver education that is about 1000x smaller than video and works 100% offline, for the 2-3 billion people with slow, expensive, or unreliable internet.

Elevator pitch: Khan Academy + YouTube + Wikipedia, using 1000x less data (50KB text vs 50MB video), with an offline AI tutor and device-to-device sharing.

## The Problem
- 2.3 billion people cannot reliably access online education.
- Rural connections can be 0.5 Mbps. A YouTube lesson is 50-100MB.
- Mobile data can cost $5-10 per GB, so one video costs about $0.50 and 100 lessons about $50.
- Power outages of 2-4 hours a day break streaming.

## 1000x Data Reduction
| Item | Video lesson | OfflineFirst lesson |
| --- | --- | --- |
| Size | ~50 MB | ~50 KB |
| Cost at $10/GB | ~$0.50 | ~$0.0005 to $0.005 |
| Re-read | download again | 0 KB (local) |
| 100 lessons | ~$50 | ~$0.50 |

Budget for a lesson package (target <= 50KB gzipped):
- Lesson text: ~25KB (about 5,000 words, Markdown)
- SVG diagrams: 5-10 files, ~5KB each, minified
- Metadata and manifest: < 2KB

The reduction ratio is always computed, never claimed: `ratio = sourceBytes / packageBytes`. Use the `calculate_compression` MCP tool.

## Offline-First Principles
1. Local is the source of truth. The network is an optional sync layer.
2. Every feature must have a defined offline behavior. No feature may hard-fail without a connection.
3. Download once, read forever. Lessons are stored in IndexedDB and cached by a Service Worker.
4. Share before download. Prefer a nearby peer over the server.
5. Ship small. Reject any lesson package over budget unless explicitly overridden.
6. AI runs on-device (WebLLM) once the model is cached. Server AI is only for generation.
7. Progressive enhancement: text works on any device; diagrams, P2P, and the AI tutor improve it.

## Users
- Rural students with slow internet.
- Students in expensive-data regions.
- Learners in areas with unreliable power.
- Teachers who share one download with a whole class.

## Success Metrics
- Package size: median lesson <= 50KB; reduction >= 1000x vs source video.
- Offline: after first load, every lesson route works in airplane mode.
- Tutor: QAAgent answers a question offline with no network request.
- P2P: a lesson moves between two devices with 0 bytes from the server on the second device.
- All 6 agents demonstrated in the demo.
- Time to first lesson on a 0.5 Mbps link: under 5 seconds.

## Non-Goals
- Hosting video.
- Replacing human educators. Lessons are AI-assisted and flagged for human review.
