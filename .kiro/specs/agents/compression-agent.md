# CompressionAgent

**Runs**: server (packaging) and client (reports, optional media). **File**: `lib/agents/compression.ts`. **MCP tool**: `calculate_compression`.

## Purpose
Package the bundle, measure its size, and report the reduction and cost savings. Optionally offer reduced media.

## Contract
```ts
input:  { sourceBytes: number; packageBytes: number; gzipBytes?: number; pricePerGB?: number; lessons?: number }
output: AgentResult<CompressionReport>
interface CompressionReport {
  sourceBytes: number; packageBytes: number; gzipBytes: number;
  ratio: number;            // sourceBytes / effective package bytes
  costVideoUSD: number; costPackageUSD: number; savingsUSD: number;
  meetsBudget: boolean;     // gzipBytes <= 51200
  meets1000x: boolean;
}
```

## Behavior
1. Gzip the packed payload (`CompressionStream` on client, `zlib` on server).
2. `effective = gzipBytes || packageBytes`; `ratio = sourceBytes / effective`.
3. Cost = bytes / 1e9 times `pricePerGB` (default 10), multiplied by `lessons` (default 1).
4. Optional media path (opt-in): audio-only or reduced bitrate (50MB to about 5MB), progressive download via HTTP Range.

## Safety and fallback
- Reject non-finite or negative numbers and zero-byte packages with `INVALID_INPUT`.
- No `CompressionStream`: skip gzip and report raw bytes with a note.
- Media transcoding is off by default and never runs without user opt-in.

## Acceptance
- 50MB source and 50KB package gives ratio about 1000.
- Same numbers for 100 lessons at $10/GB gives video $50 and package about $0.05 to $0.50 depending on the size basis.

## Implementation note
`buildCompressionReport(sourceBytes, bundle, costPerGB = 10)` in `lib/agents/compression.ts` builds the `CompressionReport` from manifest sizes. The `meetsBudget` and `meets1000x` flags are returned only by the `calculate_compression` tool route.
