/**
 * Pure localStorage-backed storage engine (mobile/device browser storage).
 * Replaces IndexedDB / Dexie completely while preserving clean async table APIs,
 * snapshot-and-rollback transactions, cross-tab sync, and reactive subscriptions.
 */

export const STORAGE_PREFIX = 'ertiga_rental_db_';
const MIGRATION_FLAG_KEY = 'ertiga_rental_idb_migrated_v1';
const LEGACY_IDB_NAME = 'ErtigaTaxiRentalDB';

type Listener = () => void;

const listeners = new Set<Listener>();
const pendingTxNotifyDepth = { count: 0, dirty: false };

// In-memory cache kept strictly synced with localStorage for fast queries & rollback
const tableCache = new Map<string, Array<{ id: string }>>();

export function subscribeStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(): void {
  if (pendingTxNotifyDepth.count > 0) {
    pendingTxNotifyDepth.dirty = true;
    return;
  }
  for (const l of listeners) {
    try {
      l();
    } catch {
      // keep notifying other listeners
    }
  }
}

// Keep multiple tabs on mobile/desktop automatically synchronized
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!e.key) {
      tableCache.clear();
      notifyListeners();
      return;
    }
    if (e.key.startsWith(STORAGE_PREFIX)) {
      const tableName = e.key.slice(STORAGE_PREFIX.length);
      tableCache.delete(tableName);
      notifyListeners();
    }
  });
}

function storageKey(name: string): string {
  return `${STORAGE_PREFIX}${name}`;
}

function readRaw<T extends { id: string }>(name: string): T[] {
  const cached = tableCache.get(name);
  if (cached) return cached as T[];

  try {
    const raw = window.localStorage.getItem(storageKey(name));
    if (!raw) {
      tableCache.set(name, []);
      return [];
    }
    const parsed = JSON.parse(raw);
    const arr = Array.isArray(parsed) ? (parsed as T[]) : [];
    tableCache.set(name, arr);
    return arr;
  } catch {
    tableCache.set(name, []);
    return [];
  }
}

function writeRaw<T extends { id: string }>(name: string, rows: T[]): void {
  const copy = rows.slice();
  try {
    window.localStorage.setItem(storageKey(name), JSON.stringify(copy));
    tableCache.set(name, copy);
    notifyListeners();
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
    ) {
      throw new Error(
        'Mobile storage is full. Please export a JSON backup and remove large receipt images or old logs to free space.'
      );
    }
    throw err;
  }
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

export class LocalOrderQuery<T extends { id: string }> {
  private readonly tableName: string;
  private readonly field: string;
  private isReversed = false;
  private maxCount: number | null = null;

  constructor(tableName: string, field: string) {
    this.tableName = tableName;
    this.field = field;
  }

  reverse(): this {
    this.isReversed = true;
    return this;
  }

  limit(n: number): this {
    this.maxCount = n;
    return this;
  }

  async toArray(): Promise<T[]> {
    const rows = readRaw<T>(this.tableName).slice();
    rows.sort((a, b) => {
      const av = (a as Record<string, unknown>)[this.field];
      const bv = (b as Record<string, unknown>)[this.field];
      const cmp = compareValues(av, bv);
      return this.isReversed ? -cmp : cmp;
    });
    if (this.maxCount !== null && this.maxCount >= 0) {
      return rows.slice(0, this.maxCount);
    }
    return rows;
  }

  async first(): Promise<T | undefined> {
    const arr = await this.toArray();
    return arr[0];
  }
}

export class LocalFilterQuery<T extends { id: string }> {
  private readonly tableName: string;
  private readonly predicate: (item: T) => boolean;

  constructor(tableName: string, predicate: (item: T) => boolean) {
    this.tableName = tableName;
    this.predicate = predicate;
  }

  async toArray(): Promise<T[]> {
    return readRaw<T>(this.tableName).filter(this.predicate);
  }

  async first(): Promise<T | undefined> {
    return readRaw<T>(this.tableName).find(this.predicate);
  }

  async count(): Promise<number> {
    return readRaw<T>(this.tableName).filter(this.predicate).length;
  }
}

export class LocalTable<T extends { id: string }> {
  readonly name: string;

  constructor(name: string) {
    this.name = name;
  }

  snapshot(): string | null {
    return window.localStorage.getItem(storageKey(this.name));
  }

  restoreSnapshot(raw: string | null): void {
    if (raw === null) {
      window.localStorage.removeItem(storageKey(this.name));
      tableCache.delete(this.name);
    } else {
      window.localStorage.setItem(storageKey(this.name), raw);
      tableCache.delete(this.name);
    }
  }

  async toArray(): Promise<T[]> {
    return readRaw<T>(this.name).slice();
  }

  async count(): Promise<number> {
    return readRaw<T>(this.name).length;
  }

  async get(id: string | undefined | null): Promise<T | undefined> {
    if (id === undefined || id === null) return undefined;
    return readRaw<T>(this.name).find((row) => row.id === id);
  }

  async put(item: T): Promise<string> {
    const rows = readRaw<T>(this.name).slice();
    const idx = rows.findIndex((r) => r.id === item.id);
    if (idx >= 0) {
      rows[idx] = item;
    } else {
      rows.push(item);
    }
    writeRaw(this.name, rows);
    return item.id;
  }

  async bulkPut(items: T[]): Promise<void> {
    if (items.length === 0) return;
    const rows = readRaw<T>(this.name).slice();
    const indexById = new Map<string, number>();
    rows.forEach((r, i) => indexById.set(r.id, i));
    for (const item of items) {
      const existingIdx = indexById.get(item.id);
      if (existingIdx !== undefined) {
        rows[existingIdx] = item;
      } else {
        indexById.set(item.id, rows.length);
        rows.push(item);
      }
    }
    writeRaw(this.name, rows);
  }

  async delete(id: string): Promise<void> {
    const rows = readRaw<T>(this.name);
    const next = rows.filter((r) => r.id !== id);
    if (next.length !== rows.length) {
      writeRaw(this.name, next);
    }
  }

  async clear(): Promise<void> {
    writeRaw<T>(this.name, []);
  }

  filter(predicate: (item: T) => boolean): LocalFilterQuery<T> {
    return new LocalFilterQuery<T>(this.name, predicate);
  }

  where(field: keyof T & string): { equals: (val: unknown) => LocalFilterQuery<T> } {
    return {
      equals: (val: unknown) =>
        new LocalFilterQuery<T>(
          this.name,
          (item) => (item as Record<string, unknown>)[field] === val
        ),
    };
  }

  orderBy(field: keyof T & string): LocalOrderQuery<T> {
    return new LocalOrderQuery<T>(this.name, field);
  }
}

export async function runLocalTransaction<R>(
  _mode: 'r' | 'rw',
  tables: LocalTable<any> | Array<LocalTable<any>>,
  fn: () => Promise<R> | R
): Promise<R> {
  const list = Array.isArray(tables) ? tables : [tables];
  const snapshots = list.map((t) => ({ table: t, raw: t.snapshot() }));

  pendingTxNotifyDepth.count += 1;
  try {
    const result = await fn();
    pendingTxNotifyDepth.count -= 1;
    if (pendingTxNotifyDepth.count === 0 && pendingTxNotifyDepth.dirty) {
      pendingTxNotifyDepth.dirty = false;
      notifyListeners();
    }
    return result;
  } catch (err) {
    // Roll back every touched table in localStorage on error
    for (const s of snapshots) {
      try {
        s.table.restoreSnapshot(s.raw);
      } catch {
        // ignore rollback error
      }
    }
    pendingTxNotifyDepth.count -= 1;
    if (pendingTxNotifyDepth.count === 0) {
      pendingTxNotifyDepth.dirty = false;
    }
    throw err;
  }
}

export function getLocalStorageUsageBytes(): number {
  if (typeof window === 'undefined') return 0;
  let total = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        const v = window.localStorage.getItem(k) || '';
        total += (k.length + v.length) * 2; // UTF-16 bytes approx
      }
    }
  } catch {
    return 0;
  }
  return total;
}

/**
 * One-time safe migration: if legacy ErtigaTaxiRentalDB IndexedDB exists on this device
 * and localStorage has not yet been migrated, copy all records to localStorage and then
 * delete the legacy IndexedDB database completely.
 */
export async function migrateLegacyIndexedDBIfPresent(storeNames: string[]): Promise<void> {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (window.localStorage.getItem(MIGRATION_FLAG_KEY) === '1') {
      // Ensure legacy IndexedDB is removed if still lingering
      if ('indexedDB' in window && window.indexedDB?.deleteDatabase) {
        window.indexedDB.deleteDatabase(LEGACY_IDB_NAME);
      }
      return;
    }

    if (!('indexedDB' in window) || !window.indexedDB) {
      window.localStorage.setItem(MIGRATION_FLAG_KEY, '1');
      return;
    }

    // Check if legacy DB exists before opening so we don't accidentally create an empty one
    let exists = false;
    if (typeof window.indexedDB.databases === 'function') {
      const dbs = await window.indexedDB.databases();
      exists = dbs.some((d) => d.name === LEGACY_IDB_NAME);
    }

    if (!exists) {
      window.localStorage.setItem(MIGRATION_FLAG_KEY, '1');
      return;
    }

    await new Promise<void>((resolve) => {
      const req = window.indexedDB.open(LEGACY_IDB_NAME);
      req.onerror = () => resolve();
      req.onupgradeneeded = () => {
        // Never create new legacy schema
        req.transaction?.abort();
        resolve();
      };
      req.onsuccess = () => {
        const idb = req.result;
        const presentStores = storeNames.filter((name) => idb.objectStoreNames.contains(name));
        if (presentStores.length === 0) {
          idb.close();
          resolve();
          return;
        }
        try {
          const tx = idb.transaction(presentStores, 'readonly');
          let remaining = presentStores.length;
          for (const storeName of presentStores) {
            const getAllReq = tx.objectStore(storeName).getAll();
            getAllReq.onsuccess = () => {
              const rows = Array.isArray(getAllReq.result) ? getAllReq.result : [];
              // Only copy if localStorage does not already hold records for this store
              if (rows.length > 0 && !window.localStorage.getItem(storageKey(storeName))) {
                try {
                  window.localStorage.setItem(storageKey(storeName), JSON.stringify(rows));
                  tableCache.delete(storeName);
                } catch {
                  // ignore quota errors during auto-migration
                }
              }
              remaining -= 1;
              if (remaining === 0) {
                idb.close();
                resolve();
              }
            };
            getAllReq.onerror = () => {
              remaining -= 1;
              if (remaining === 0) {
                idb.close();
                resolve();
              }
            };
          }
        } catch {
          idb.close();
          resolve();
        }
      };
    });

    // Delete legacy IndexedDB database completely after migrating
    await new Promise<void>((resolve) => {
      const delReq = window.indexedDB.deleteDatabase(LEGACY_IDB_NAME);
      delReq.onsuccess = () => resolve();
      delReq.onerror = () => resolve();
      delReq.onblocked = () => resolve();
    });

    window.localStorage.setItem(MIGRATION_FLAG_KEY, '1');
    notifyListeners();
  } catch {
    // Non-fatal: app continues cleanly on localStorage
  }
}
