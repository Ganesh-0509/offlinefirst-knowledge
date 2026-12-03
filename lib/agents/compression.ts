import type { Bundle, CompressionReport } from "@/lib/types";

const TOKEN_PREFIX = "KIRO1:";
/** Share tokens beyond this size are refused (bundle budget is 50KB gzipped). */
const MAX_TOKEN_CHARS = 1_500_000;

const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/**
 * Size, ratio and cost report for a bundle.
 * `ratio = sourceBytes / effective package bytes`, where effective is the gzipped
 * size when known, else the packed size. Pure; invalid numbers yield zeroed costs
 * and a ratio of 0 instead of throwing.
 */
export function buildCompressionReport(
  sourceBytes: number,
  bundle: Bundle,
  costPerGB = 10,
): CompressionReport {
  const price = Number.isFinite(costPerGB) && costPerGB >= 0 ? costPerGB : 10;
  const source = Number.isFinite(sourceBytes) && sourceBytes > 0 ? sourceBytes : 0;
  const packageBytes = bundle.manifest.totalBytes;
  const gzipBytes = bundle.manifest.gzipBytes;
  const effective = gzipBytes > 0 ? gzipBytes : packageBytes;
  const ratio = effective > 0 ? source / effective : 0;
  const costVideoUSD = (source / 1e9) * price;
  const costPackageUSD = (effective / 1e9) * price;
  return {
    sourceBytes: source,
    packageBytes,
    gzipBytes,
    ratio: round(ratio, 2),
    costVideoUSD: round(costVideoUSD, 6),
    costPackageUSD: round(costPackageUSD, 6),
    savingsUSD: round(costVideoUSD - costPackageUSD, 6),
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** `KIRO1:<base64url(UTF-8 JSON)>`. Works in browsers, workers and Node 18+. */
export function packShareToken(bundle: Bundle): string {
  return TOKEN_PREFIX + toBase64Url(new TextEncoder().encode(JSON.stringify(bundle)));
}

/**
 * Parse a share token. Throws `Error` on malformed input (utility, not an agent
 * boundary). The result is structurally checked only: callers MUST run
 * `verifyBundle` and sanitize diagram SVGs before storing peer-supplied data.
 */
export function unpackShareToken(token: string): Bundle {
  const t = typeof token === "string" ? token.trim() : "";
  if (!t.startsWith(TOKEN_PREFIX)) throw new Error("Invalid share token: missing KIRO1 prefix.");
  if (t.length > MAX_TOKEN_CHARS) throw new Error("Invalid share token: too large.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(t.slice(TOKEN_PREFIX.length))));
  } catch {
    throw new Error("Invalid share token: not decodable.");
  }
  const b = parsed as Partial<Bundle> | null;
  if (
    !b ||
    typeof b !== "object" ||
    !b.manifest ||
    b.manifest.schema !== 1 ||
    typeof b.manifest.id !== "string" ||
    !Array.isArray(b.manifest.chunks) ||
    !b.lesson ||
    typeof b.lesson.id !== "string" ||
    !Array.isArray(b.lesson.sections) ||
    !Array.isArray(b.diagrams)
  ) {
    throw new Error("Invalid share token: not a bundle.");
  }
  return b as Bundle;
}
