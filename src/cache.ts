import type { Puzzle } from "./types";

/**
 * Local cache for puzzles fetched from the Lichess API, backed by
 * IndexedDB with an in-memory fallback. Capped so it can't grow forever;
 * oldest entries are pruned first.
 */

const DB_NAME = "infinite-chess-puzzles";
const STORE = "api-puzzles";
const MAX_CACHED = 2000;

interface CachedPuzzle extends Puzzle {
  fetchedAt: number;
}

let memoryFallback: CachedPuzzle[] | null = null;

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cachePuzzles(puzzles: Puzzle[]): Promise<void> {
  if (puzzles.length === 0) return;
  const now = Date.now();
  const entries: CachedPuzzle[] = puzzles.map((p) => ({ ...p, fetchedAt: now }));
  const db = await openDb();
  if (!db) {
    memoryFallback = [...(memoryFallback ?? []), ...entries].slice(-MAX_CACHED);
    return;
  }
  for (const entry of entries) {
    await tx(db, "readwrite", (store) => store.put(entry));
  }
  const all = (await tx<CachedPuzzle[]>(db, "readonly", (store) => store.getAll())) ?? [];
  if (all.length > MAX_CACHED) {
    const oldest = all.sort((a, b) => a.fetchedAt - b.fetchedAt).slice(0, all.length - MAX_CACHED);
    for (const entry of oldest) {
      await tx(db, "readwrite", (store) => store.delete(entry.id));
    }
  }
  db.close();
}

export async function loadCachedPuzzles(): Promise<Puzzle[]> {
  const db = await openDb();
  if (!db) return memoryFallback ?? [];
  const all = (await tx<CachedPuzzle[]>(db, "readonly", (store) => store.getAll())) ?? [];
  db.close();
  return all;
}
