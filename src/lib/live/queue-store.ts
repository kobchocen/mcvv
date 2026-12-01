/**
 * Trvalé uložení offline fronty v prohlížeči (IndexedDB, záložně localStorage).
 * Přežije zavření prohlížeče i restart telefonu. Jen pro klientské komponenty.
 */
import { reviveQueue, type QueueState } from "./queue-core";
import { staleTestStorageKeys, type TestStorageFamily } from "./queue-store-core";

const DB_NAME = "mcvv-splits";
const STORE = "kv";

export {
  finishTestStorageFamilies,
  livePendingKey,
  liveSnapKey,
  queueKey,
  splitsTestStorageFamilies,
  staleTestStorageKeys,
  startScreenTestStorageFamilies,
  testRunSessionTag,
  type TestStorageFamily,
} from "./queue-store-core";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
function db() {
  dbPromise ??= openDb();
  return dbPromise;
}

async function listStorageKeys(): Promise<string[]> {
  const keys = new Set<string>();
  if (typeof localStorage !== "undefined") {
    const prefix = `${DB_NAME}:`;
    for (let i = 0; i < localStorage.length; i += 1) {
      const raw = localStorage.key(i);
      if (raw?.startsWith(prefix)) keys.add(raw.slice(prefix.length));
    }
  }
  const database = await db();
  if (database) {
    const stored = await new Promise<string[]>((resolve) => {
      const request = database.transaction(STORE, "readonly").objectStore(STORE).getAllKeys();
      request.onsuccess = () => resolve((request.result as IDBValidKey[]).map(String));
      request.onerror = () => resolve([]);
    });
    for (const key of stored) keys.add(key);
  }
  return [...keys];
}

export async function deleteValue(key: string): Promise<void> {
  if (typeof localStorage !== "undefined") localStorage.removeItem(`${DB_NAME}:${key}`);
  const database = await db();
  if (!database) return;
  await new Promise<void>((resolve) => {
    const tx = database.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

/**
 * V testovacím režimu smaže staré klíče stínového ročníku 9026 (včetně legacy
 * klíče bez session tagu) v IndexedDB i v záložním localStorage. Na ostrý
 * ročník nikdy nesahá.
 */
export async function purgeStaleTestStorage(input: {
  year: number;
  sessionTag: string | null;
  families: readonly TestStorageFamily[];
}): Promise<void> {
  const stale = staleTestStorageKeys({
    existingKeys: await listStorageKeys(),
    year: input.year,
    sessionTag: input.sessionTag,
    families: input.families,
  });
  for (const key of stale) await deleteValue(key);
}

export async function loadValue<T>(key: string): Promise<T | null> {
  const database = await db();
  if (!database) {
    const raw =
      typeof localStorage !== "undefined" ? localStorage.getItem(`${DB_NAME}:${key}`) : null;
    return raw ? (JSON.parse(raw) as T) : null;
  }
  return new Promise((resolve) => {
    const request = database.transaction(STORE, "readonly").objectStore(STORE).get(key);
    request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
    request.onerror = () => resolve(null);
  });
}

export async function saveValue(key: string, value: unknown): Promise<void> {
  const database = await db();
  if (!database) {
    localStorage.setItem(`${DB_NAME}:${key}`, JSON.stringify(value));
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = database.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export async function loadQueue(key: string): Promise<QueueState> {
  return reviveQueue(await loadValue(key));
}
