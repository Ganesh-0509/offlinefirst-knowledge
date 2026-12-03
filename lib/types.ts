// Shared contracts for all agents and the UI. Plain JSON-serializable types only.

export interface BundleManifest {
  schema: 1;
  /** sha256 of the canonical manifest (with empty id), hex. */
  id: string;
  title: string;
  source: { kind: "youtube" | "wikipedia" | "text"; ref: string; originalBytes: number };
  /** ISO 8601 */
  createdAt: string;
  /** BCP 47 */
  language: string;
  reviewStatus: "unreviewed" | "reviewed";
  files: Array<{ path: string; bytes: number; sha256: string; mime: string }>;
  chunkSize: 16384;
  /** sha256 per 16KB chunk of the packed payload. */
  chunks: string[];
  /** Packed, uncompressed. */
  totalBytes: number;
  gzipBytes: number;
}

export interface Lesson {
  id: string;
  title: string;
  objectives: string[];
  sections: Array<{ id: string; heading: string; markdown: string; diagramIds: string[] }>;
  practice: Array<{ question: string; answer: string }>;
  summary: string;
}

export interface Diagram {
  id: string;
  caption: string;
  svg: string;
  bytes: number;
}

export interface Bundle {
  manifest: BundleManifest;
  lesson: Lesson;
  diagrams: Diagram[];
}

export type AgentResult<T> =
  | { ok: true; data: T; bytes: number }
  | { ok: false; error: { code: string; message: string; retryable: boolean } };

export interface CompressionReport {
  sourceBytes: number;
  packageBytes: number;
  gzipBytes: number;
  /** sourceBytes / packageBytes */
  ratio: number;
  costVideoUSD: number;
  costPackageUSD: number;
  savingsUSD: number;
}

export interface ChatMessage {
  id?: number;
  lessonId: string;
  role: "user" | "assistant" | "system";
  text: string;
  /** Epoch milliseconds. */
  at: number;
}

export interface PeerRecord {
  peerId: string;
  trust: number;
  bytesReceived: number;
  bytesSent: number;
  /** Epoch milliseconds. */
  lastSeen: number;
}

export interface P2PTransferProgress {
  bundleId: string;
  shareCode: string;
  receivedChunks: number;
  totalChunks: number;
  bytesTransferred: number;
  peersConnected: number;
  transport: "broadcast" | "webrtc" | "relay" | "file";
  status: "idle" | "seeding" | "downloading" | "complete" | "error";
  error?: string;
}
