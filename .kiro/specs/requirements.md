# Requirements

EARS notation: WHEN <trigger> THE SYSTEM SHALL <response>. Also: WHILE <state>, IF <condition> THEN, WHERE <feature>.

## R1. Generate a lesson from a source
**Story**: As an educator, I want to turn a YouTube video or Wikipedia article into a compact text lesson, so students can learn without downloading video.
1. WHEN a user submits a YouTube URL, THE SYSTEM SHALL extract the transcript and return a normalized `Transcript`.
2. IF no transcript is available, THEN THE SYSTEM SHALL offer the Wikipedia source or a paste-text input.
3. WHEN a `Transcript` is provided, THE SYSTEM SHALL generate a structured Markdown lesson with objectives, sections, worked examples, practice problems, and a summary.
4. THE SYSTEM SHALL mark every generated lesson `reviewStatus: "unreviewed"` until a human approves it.
5. IF the OpenAI API is unavailable, THEN THE SYSTEM SHALL produce a deterministic outline-only lesson.

## R2. Diagrams
**Story**: As a student, I want small diagrams, so I can understand visual concepts without images or video.
1. WHEN a lesson is generated, THE SYSTEM SHALL identify 5-10 concepts needing visuals and generate one SVG each.
2. THE SYSTEM SHALL keep each SVG at or below 5KB (target) and 10KB (hard limit).
3. IF an SVG contains scripts, event handlers, `foreignObject`, or external references, THEN THE SYSTEM SHALL reject it and use a text description.

## R3. Compact packaging
**Story**: As a student on expensive data, I want tiny downloads.
1. THE SYSTEM SHALL package a lesson as a bundle (manifest, lesson, diagrams) of at most 50KB gzipped by default.
2. WHEN a bundle is created, THE SYSTEM SHALL compute and display the reduction ratio against the source video size.
3. IF a bundle exceeds the budget, THEN THE SYSTEM SHALL flag it and retry generation with a tighter prompt.
4. WHERE the user opts in, THE SYSTEM SHALL offer an audio-only or reduced-bitrate media option with progressive download.

## R4. Offline reading
**Story**: As a student with power cuts, I want to read downloaded lessons with no connection.
1. WHEN a lesson has been opened once, THE SYSTEM SHALL store it in IndexedDB.
2. WHILE the device is offline, THE SYSTEM SHALL serve the app shell and all stored lessons.
3. THE SYSTEM SHALL show an offline indicator and which lessons are available locally.
4. IF IndexedDB is unavailable, THEN THE SYSTEM SHALL fall back to an in-memory store and warn the user.

## R5. Offline AI tutor
**Story**: As a student, I want to ask questions about a lesson without internet.
1. WHEN a student asks a question, THE SYSTEM SHALL answer using the current lesson as context.
2. WHILE offline and the model is cached, THE SYSTEM SHALL answer with zero network requests.
3. IF the answer is not in the lesson, THEN THE SYSTEM SHALL say so and label general knowledge as such.
4. IF WebGPU or the model is unavailable, THEN THE SYSTEM SHALL fall back to extractive search over lesson sections.
5. THE SYSTEM SHALL keep chat history only on the device.

## R6. Peer-to-peer sharing
**Story**: As a teacher, I want one download to reach my whole class.
1. WHEN a peer connection is established, THE SYSTEM SHALL exchange bundle manifests and transfer only missing chunks.
2. THE SYSTEM SHALL verify every chunk by SHA-256 before storing it.
3. IF a peer sends an invalid chunk, THEN THE SYSTEM SHALL discard it and stop trusting that peer for the session.
4. WHEN a same-origin tab on the device already has a bundle, THE SYSTEM SHALL fetch it through BroadcastChannel.
5. IF WebRTC fails, THEN THE SYSTEM SHALL fall back to a relay, then server download, then manual file import/export.

## R7. Data-savings visibility
**Story**: As a judge or student, I want to see the savings.
1. THE SYSTEM SHALL show size, estimated cost, and ratio for each lesson versus its source video.
2. THE SYSTEM SHALL show cumulative bytes saved on the device and bytes served by peers.

## R8. Tooling (MCP)
1. THE SYSTEM SHALL provide a stdio MCP server exposing `extract_transcript`, `generate_lesson_outline`, `generate_svg_diagram`, and `calculate_compression`.
2. IF a tool receives invalid arguments, THEN THE SYSTEM SHALL return a JSON-RPC error or a tool result with `isError: true`.

## R9. Non-functional
1. THE SYSTEM SHALL load the first lesson in under 5 seconds on a 0.5 Mbps link.
2. THE SYSTEM SHALL work on low-end Android devices in a current Chromium browser.
3. THE SYSTEM SHALL NOT expose API keys to the client.
4. THE SYSTEM SHALL render Markdown with raw HTML disabled.
