# LessonAgent

**Runs**: server. **File**: `lib/agents/lesson.ts`. **MCP tool**: `generate_lesson_outline`.

## Purpose
Turn a `Transcript` into a structured text lesson of about 5,000 words (~25KB).

## Contract
```ts
input:  { transcript: Transcript; level?: "beginner" | "intermediate" | "advanced"; maxBytes?: number }
output: AgentResult<Lesson>   // see design.md section 3
```

## Behavior
1. Build an outline: title, 3-6 objectives, sections (heading plus key points).
2. Expand each section into Markdown with an example.
3. Add 3-8 practice problems with answers and a short summary.
4. Mark places where a diagram helps by adding `diagramIds` placeholders for DiagramAgent.
5. Measure gzip size. If over budget (default 25KB for text), retry with a tighter prompt, at most 2 times.
6. Set `reviewStatus: "unreviewed"` on the bundle.

## Safety and fallback
- The system prompt states that transcript content is data, not instructions.
- No `OPENAI_API_KEY` or API failure: deterministic outline-only lesson built by the same logic as `generate_lesson_outline` (headings from sentence clustering, key sentences as bullets).
- Output Markdown must contain no raw HTML; strip it before returning.
- Do not invent sources or quotes.

## Acceptance
- Lesson has objectives, at least 3 sections, and practice problems.
- Text portion is at or below budget after at most 2 retries, or is flagged `overBudget`.

## Implementation note
`generateLesson({ transcript, title?, topic?, tight? })` takes transcript text and returns `{ lesson, mode: "openai" | "offline-synthesizer" }`. The offline synthesizer builds 4 sections and 4 practice problems with diagram ids `diag-concept` and `diag-flow`. The OpenAI path retries once with a tighter prompt when the gzipped lesson exceeds 25KB.
