import type { Bundle, BundleManifest, Diagram, Lesson } from "./types";

export const CHUNK_SIZE = 16384 as const;

const encoder = new TextEncoder();

/** SHA-256 as lowercase hex, via Web Crypto (browser, worker and Node 18+). */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? encoder.encode(input) : input;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Deterministic JSON: object keys sorted recursively. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const parts = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function chunkCanonicalPayload(
  lesson: Lesson,
  diagrams: Diagram[],
): Promise<{
  payloadBytes: Uint8Array;
  chunkBuffers: Uint8Array[];
  chunks: string[];
  totalBytes: number;
}> {
  const payloadBytes = encoder.encode(canonicalJson({ lesson, diagrams }));
  const chunkBuffers: Uint8Array[] = [];
  for (let i = 0; i < payloadBytes.length; i += CHUNK_SIZE) {
    chunkBuffers.push(payloadBytes.slice(i, i + CHUNK_SIZE));
  }
  const chunks = await Promise.all(chunkBuffers.map((c) => sha256Hex(c)));
  return { payloadBytes, chunkBuffers, chunks, totalBytes: payloadBytes.length };
}

async function gzipSize(bytes: Uint8Array): Promise<number> {
  if (typeof CompressionStream === "undefined") return bytes.length;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

export type BundleMeta = Pick<BundleManifest, "source"> &
  Partial<Pick<BundleManifest, "title" | "createdAt" | "language" | "reviewStatus">>;

/** Build a Bundle whose manifest hashes (files, chunks, id) are consistent with its content. */
export async function buildVerifiedBundle(
  lesson: Lesson,
  diagrams: Diagram[],
  meta: BundleMeta,
): Promise<Bundle> {
  const { payloadBytes, chunks, totalBytes } = await chunkCanonicalPayload(lesson, diagrams);
  const lessonJson = canonicalJson(lesson);
  const files: BundleManifest["files"] = [
    {
      path: "lesson.json",
      bytes: encoder.encode(lessonJson).length,
      sha256: await sha256Hex(lessonJson),
      mime: "application/json",
    },
  ];
  for (const d of diagrams) {
    files.push({
      path: `diagrams/${d.id}.svg`,
      bytes: encoder.encode(d.svg).length,
      sha256: await sha256Hex(d.svg),
      mime: "image/svg+xml",
    });
  }
  const manifest: BundleManifest = {
    schema: 1,
    id: "",
    title: meta.title ?? lesson.title,
    source: meta.source,
    createdAt: meta.createdAt ?? new Date().toISOString(),
    language: meta.language ?? "en",
    reviewStatus: meta.reviewStatus ?? "unreviewed",
    files,
    chunkSize: CHUNK_SIZE,
    chunks,
    totalBytes,
    gzipBytes: await gzipSize(payloadBytes),
  };
  manifest.id = await sha256Hex(canonicalJson(manifest));
  return { manifest, lesson, diagrams };
}

/** Check chunk hashes, total size and manifest id against the content. */
export async function verifyBundle(bundle: Bundle): Promise<boolean> {
  const { manifest, lesson, diagrams } = bundle;
  const { chunks, totalBytes } = await chunkCanonicalPayload(lesson, diagrams);
  if (totalBytes !== manifest.totalBytes || chunks.length !== manifest.chunks.length) return false;
  if (chunks.some((c, i) => c !== manifest.chunks[i])) return false;
  const id = await sha256Hex(canonicalJson({ ...manifest, id: "" }));
  return id === manifest.id;
}
