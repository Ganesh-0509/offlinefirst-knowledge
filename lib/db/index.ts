// Typed IndexedDB wrapper for the `offlinefirst` database (v2).
//
// Feature detection: `indexedDB` is probed and opened once. If it is missing (SSR, old
// browser, private mode) or fails to open, every call is served by an in-memory store for
// the session and `getStorageMode()` reports "memory" so the UI can warn the user (R4.4).

import { canonicalJson, sha256Hex } from "../bundle-hash";
import { SAMPLE_BUNDLES } from "../sample-bundles";
import type { Bundle, ChatMessage, PeerRecord } from "../types";

export const DB_NAME = "offlinefirst";
export const DB_VERSION = 2;
export const DB_EVENT = "offlinefirst:db-change";

export type StorageMode = "indexeddb" | "memory";
type StoreName = "bundles" | "chunks" | "chats" | "peers" | "stats" | "models" | "flashcards";

/** Stored shape of the `bundles` store: top-level `id`, `createdAt`, `title` back the key and indexes. */
interface BundleRecord extends Bundle {
  id: string;
  createdAt: string;
  title: string;
}

export interface ChunkRecord {
  bundleId: string;
  index: number;
  data: ArrayBuffer;
}

export interface ModelRecord {
  modelId: string;
  cachedAt: number;
  bytes: number;
}

export type StatsMap = Record<string, number>;
export const STAT_KEYS = {
  bytesSaved: "bytesSaved",
  bytesFromPeers: "bytesFromPeers",
  bytesToPeers: "bytesToPeers",
  lessonsOpened: "lessonsOpened",
} as const;

// ---------------------------------------------------------------------------
// Backend abstraction: IndexedDB and memory implement the same small interface.
// ---------------------------------------------------------------------------

interface Backend {
  mode: StorageMode;
  get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined>;
  getAll<T>(store: StoreName): Promise<T[]>;
  getAllByIndex<T>(store: StoreName, index: string, key: IDBValidKey): Promise<T[]>;
  put(store: StoreName, value: object): Promise<void>;
  delete(store: StoreName, key: IDBValidKey): Promise<void>;
  deleteByIndex(store: StoreName, index: string, key: IDBValidKey): Promise<void>;
  count(store: StoreName): Promise<number>;
}

const KEY_PATHS: Record<StoreName, string | string[]> = {
  bundles: "id",
  chunks: ["bundleId", "index"],
  chats: "id",
  peers: "peerId",
  stats: "key",
  models: "modelId",
  flashcards: "cardId",
};

function memoryBackend(): Backend {
  const stores = new Map<StoreName, Map<string, Record<string, unknown>>>();
  let chatSeq = 0;
  const table = (name: StoreName) => {
    let t = stores.get(name);
    if (!t) stores.set(name, (t = new Map()));
    return t;
  };
  const keyOf = (name: StoreName, value: Record<string, unknown>): string => {
    const kp = KEY_PATHS[name];
    return Array.isArray(kp) ? JSON.stringify(kp.map((k) => value[k])) : String(value[kp]);
  };
  const clone = <T>(v: T): T => structuredClone(v);
  return {
    mode: "memory",
    async get<T>(store: StoreName, key: IDBValidKey) {
      const k = Array.isArray(key) ? JSON.stringify(key) : String(key);
      const v = table(store).get(k);
      return v ? (clone(v) as T) : undefined;
    },
    async getAll<T>(store: StoreName) {
      return [...table(store).values()].map((v) => clone(v) as T);
    },
    async getAllByIndex<T>(store: StoreName, index: string, key: IDBValidKey) {
      return [...table(store).values()].filter((v) => v[index] === key).map((v) => clone(v) as T);
    },
    async put(store, value) {
      const v = clone(value) as Record<string, unknown>;
      if (store === "chats" && typeof v.id !== "number") v.id = ++chatSeq;
      table(store).set(keyOf(store, v), v);
    },
    async delete(store, key) {
      table(store).delete(Array.isArray(key) ? JSON.stringify(key) : String(key));
    },
    async deleteByIndex(store, index, key) {
      const t = table(store);
      for (const [k, v] of [...t]) if (v[index] === key) t.delete(k);
    },
    async count(store) {
      return table(store).size;
    },
  };
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB request failed"));
  });
}

function idbBackend(db: IDBDatabase): Backend {
  const store = (name: StoreName, mode: IDBTransactionMode) => db.transaction(name, mode).objectStore(name);
  const done = (tx: IDBTransaction) =>
    new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  return {
    mode: "indexeddb",
    get: <T>(name: StoreName, key: IDBValidKey) => req<T | undefined>(store(name, "readonly").get(key)),
    getAll: <T>(name: StoreName) => req<T[]>(store(name, "readonly").getAll()),
    getAllByIndex: <T>(name: StoreName, index: string, key: IDBValidKey) =>
      req<T[]>(store(name, "readonly").index(index).getAll(key)),
    async put(name, value) {
      const s = store(name, "readwrite");
      s.put(value);
      await done(s.transaction);
    },
    async delete(name, key) {
      const s = store(name, "readwrite");
      s.delete(key);
      await done(s.transaction);
    },
    async deleteByIndex(name, index, key) {
      const s = store(name, "readwrite");
      const keys = await req(s.index(index).getAllKeys(key));
      for (const pk of keys) s.delete(pk);
      await done(s.transaction);
    },
    count: (name) => req(store(name, "readonly").count()),
  };
}

function upgrade(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    const bundles = db.createObjectStore("bundles", { keyPath: "id" });
    bundles.createIndex("createdAt", "createdAt");
    bundles.createIndex("title", "title");
    const chunks = db.createObjectStore("chunks", { keyPath: ["bundleId", "index"] });
    chunks.createIndex("bundleId", "bundleId");
    const chats = db.createObjectStore("chats", { keyPath: "id", autoIncrement: true });
    chats.createIndex("lessonId", "lessonId");
    const peers = db.createObjectStore("peers", { keyPath: "peerId" });
    peers.createIndex("lastSeen", "lastSeen");
    db.createObjectStore("stats", { keyPath: "key" });
    db.createObjectStore("models", { keyPath: "modelId" });
  }
  if (oldVersion < 2) {
    const flashcards = db.createObjectStore("flashcards", { keyPath: "cardId" });
    flashcards.createIndex("lessonId", "lessonId");
  }
}

let backendPromise: Promise<Backend> | null = null;
let memoryFallback: Backend | null = null;

function getBackend(): Promise<Backend> {
  if (backendPromise) return backendPromise;
  backendPromise = (async () => {
    const fallback = () => (memoryFallback ??= memoryBackend());
    if (typeof indexedDB === "undefined" || indexedDB === null) return fallback();
    try {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(DB_NAME, DB_VERSION);
        open.onupgradeneeded = (event) => upgrade(open.result, (event as IDBVersionChangeEvent).oldVersion);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error ?? new Error("indexedDB.open failed"));
        open.onblocked = () => reject(new Error("indexedDB.open blocked"));
      });
      db.onversionchange = () => db.close();
      return idbBackend(db);
    } catch (err) {
      console.warn("[db] IndexedDB unavailable, using in-memory store", err);
      return fallback();
    }
  })();
  return backendPromise;
}

function notify(): void {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new Event(DB_EVENT));
  }
}

/** Subscribe to local writes (bundles, chats, stats). Returns an unsubscribe function. */
export function subscribeDb(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(DB_EVENT, listener);
  return () => window.removeEventListener(DB_EVENT, listener);
}

/** "memory" means data is lost when the tab closes; the UI should warn. */
export async function getStorageMode(): Promise<StorageMode> {
  return (await getBackend()).mode;
}

// ---------------------------------------------------------------------------
// Bundles
// ---------------------------------------------------------------------------

function toRecord(b: Bundle): BundleRecord {
  return { id: b.manifest.id, createdAt: b.manifest.createdAt, title: b.manifest.title, ...b };
}

function toBundle(r: BundleRecord): Bundle {
  return { manifest: r.manifest, lesson: r.lesson, diagrams: r.diagrams };
}

export async function saveBundle(bundle: Bundle): Promise<void> {
  await (await getBackend()).put("bundles", toRecord(bundle));
  notify();
}

/** Bytes a learner avoids downloading versus the source video. */
function savingsOf(b: Bundle): number {
  return Math.max(0, b.manifest.source.originalBytes - b.manifest.gzipBytes);
}

async function addSavingsOnce(be: Backend, bundle: Bundle): Promise<boolean> {
  const markerKey = `counted:${bundle.manifest.id}`;
  if ((await be.get<{ key: string; value: number }>("stats", markerKey)) !== undefined) {
    return false;
  }
  await be.put("stats", { key: markerKey, value: 1 });
  const bytes = savingsOf(bundle);
  if (bytes > 0) {
    const row = await be.get<{ key: string; value: number }>("stats", STAT_KEYS.bytesSaved);
    await be.put("stats", { key: STAT_KEYS.bytesSaved, value: (row?.value ?? 0) + bytes });
  }
  return true;
}

/**
 * Saves a bundle and records `originalBytes - gzipBytes` in `bytesSaved` at most once
 * per manifest id on this device, so re-saving, deleting+re-seeding, or re-importing never double-counts.
 * Returns true when the bundle was newly added.
 */
export async function saveBundleWithSavings(bundle: Bundle): Promise<boolean> {
  const be = await getBackend();
  const isNew = (await be.get<BundleRecord>("bundles", bundle.manifest.id)) === undefined;
  await be.put("bundles", toRecord(bundle));
  if (isNew) await addSavingsOnce(be, bundle);
  notify();
  return isNew;
}

/**
 * Sets the review status. The manifest id is a hash over the whole manifest, so it is
 * recomputed to keep `verifyBundle` valid for peers; the record moves to the new id.
 */
export async function updateBundleReviewStatus(id: string, status: "reviewed" | "unreviewed"): Promise<Bundle | undefined> {
  const be = await getBackend();
  const current = await getBundle(id);
  if (!current) return undefined;
  if (current.manifest.reviewStatus === status) return current;
  const manifest = { ...current.manifest, reviewStatus: status, id: "" };
  manifest.id = await sha256Hex(canonicalJson(manifest));
  const next: Bundle = { ...current, manifest };
  await be.put("bundles", toRecord(next));
  if (current.manifest.id !== manifest.id) {
    await be.delete("bundles", current.manifest.id);
    await be.deleteByIndex("chunks", "bundleId", current.manifest.id);
    // Carry the savings marker to the new id so re-importing the reviewed bundle is not counted twice.
    if ((await be.get("stats", `counted:${current.manifest.id}`)) !== undefined) {
      await be.put("stats", { key: `counted:${manifest.id}`, value: 1 });
    }
  }
  notify();
  return next;
}

/** Look up by manifest id (content hash) or by lesson id (slug used in routes). */
export async function getBundle(id: string): Promise<Bundle | undefined> {
  const be = await getBackend();
  const direct = await be.get<BundleRecord>("bundles", id);
  if (direct) return toBundle(direct);
  const all = await be.getAll<BundleRecord>("bundles");
  const match = all.find((r) => r.lesson.id === id);
  return match ? toBundle(match) : undefined;
}

/** Newest first. */
export async function getAllBundles(): Promise<Bundle[]> {
  const all = await (await getBackend()).getAll<BundleRecord>("bundles");
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(toBundle);
}

export async function deleteBundle(id: string): Promise<void> {
  const be = await getBackend();
  const target = (await getBundle(id))?.manifest.id ?? id;
  await be.delete("bundles", target);
  await be.deleteByIndex("chunks", "bundleId", target);
  notify();
}

/** Writes the bundled STEM samples when the library is empty. Returns how many were added. */
export async function seedSampleBundlesIfEmpty(): Promise<number> {
  const be = await getBackend();
  if ((await be.count("bundles")) > 0) return 0;
  for (const b of SAMPLE_BUNDLES) {
    await be.put("bundles", toRecord(b));
    await addSavingsOnce(be, b);
  }
  if (SAMPLE_BUNDLES.length > 0) notify();
  return SAMPLE_BUNDLES.length;
}

// ---------------------------------------------------------------------------
// Chats (stay on device)
// ---------------------------------------------------------------------------

export async function saveChatMessage(msg: ChatMessage): Promise<void> {
  const { id: _id, ...rest } = msg;
  void _id;
  await (await getBackend()).put("chats", rest);
  notify();
}

export async function getChatHistory(lessonId: string): Promise<ChatMessage[]> {
  const rows = await (await getBackend()).getAllByIndex<ChatMessage>("chats", "lessonId", lessonId);
  return rows.sort((a, b) => a.at - b.at || (a.id ?? 0) - (b.id ?? 0));
}

export async function clearChatHistory(lessonId: string): Promise<void> {
  await (await getBackend()).deleteByIndex("chats", "lessonId", lessonId);
  notify();
}

// ---------------------------------------------------------------------------
// Stats and peers
// ---------------------------------------------------------------------------

/** Adds `delta` to a counter. Not atomic across tabs; counters are informational. */
export async function recordStat(key: string, delta: number): Promise<number> {
  const be = await getBackend();
  const row = await be.get<{ key: string; value: number }>("stats", key);
  const value = (row?.value ?? 0) + delta;
  await be.put("stats", { key, value });
  notify();
  return value;
}

export async function getStats(): Promise<StatsMap> {
  const rows = await (await getBackend()).getAll<{ key: string; value: number }>("stats");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function upsertPeer(peer: PeerRecord): Promise<void> {
  await (await getBackend()).put("peers", peer);
}

export async function getPeers(): Promise<PeerRecord[]> {
  const rows = await (await getBackend()).getAll<PeerRecord>("peers");
  return rows.sort((a, b) => b.lastSeen - a.lastSeen);
}

// ---------------------------------------------------------------------------
// Models index (WebLLM keeps its own cache; this records what we activated)
// ---------------------------------------------------------------------------

export async function putModel(model: ModelRecord): Promise<void> {
  await (await getBackend()).put("models", model);
}

export async function getModels(): Promise<ModelRecord[]> {
  return (await getBackend()).getAll<ModelRecord>("models");
}

// ---------------------------------------------------------------------------
// Flashcard progress tracking
// ---------------------------------------------------------------------------

export interface FlashcardProgressRecord {
  cardId: string;
  lessonId: string;
  lastReviewed: number;
  timesCorrect: number;
  timesWrong: number;
  mastered: boolean;
}

/** Update flashcard progress after a review. Three consecutive correct reviews mark a card mastered. */
export async function updateFlashcardProgress(cardId: string, lessonId: string, correct: boolean): Promise<FlashcardProgressRecord> {
  const be = await getBackend();
  const existing = await be.get<FlashcardProgressRecord>("flashcards", cardId);
  const timesCorrect = correct ? (existing?.timesCorrect ?? 0) + 1 : 0;
  const timesWrong = correct ? (existing?.timesWrong ?? 0) : (existing?.timesWrong ?? 0) + 1;

  const record: FlashcardProgressRecord = {
    cardId,
    lessonId,
    lastReviewed: Date.now(),
    timesCorrect,
    timesWrong,
    mastered: correct && timesCorrect >= 3,
  };

  await be.put("flashcards", record);
  notify();
  return record;
}

/** Get all flashcard progress for a lesson */
export async function getFlashcardProgress(lessonId: string): Promise<FlashcardProgressRecord[]> {
  const be = await getBackend();
  return be.getAllByIndex<FlashcardProgressRecord>("flashcards", "lessonId", lessonId);
}

// ---------------------------------------------------------------------------
// Partial-transfer chunks (deleted on completion)
// ---------------------------------------------------------------------------

export async function putChunk(chunk: ChunkRecord): Promise<void> {
  await (await getBackend()).put("chunks", chunk);
}

export async function getChunks(bundleId: string): Promise<ChunkRecord[]> {
  return (await getBackend()).getAllByIndex<ChunkRecord>("chunks", "bundleId", bundleId);
}

export async function clearChunks(bundleId: string): Promise<void> {
  await (await getBackend()).deleteByIndex("chunks", "bundleId", bundleId);
}
