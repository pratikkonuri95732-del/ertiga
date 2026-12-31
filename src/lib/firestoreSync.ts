import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { createDefaultSettings, db } from '../db/database';
import type {
  AppSettings,
  AuditLog,
  Booking,
  Customer,
  Expense,
  Invoice,
  Payment,
  RentalPackage,
  Trip,
  Vehicle,
} from '../types/models';
import {
  firestoreDb,
  handleFirestoreError,
  OperationType,
} from './firestoreClient';

export const SYNC_COLLECTIONS = [
  'customers',
  'vehicles',
  'bookings',
  'trips',
  'invoices',
  'payments',
  'expenses',
  'packages',
  'settings',
  'auditLogs',
] as const;

export type SyncCollectionName = (typeof SYNC_COLLECTIONS)[number];
export type CloudSyncCounts = Record<SyncCollectionName, number>;

const LAST_CLOUD_SYNC_KEY = 'ertiga_last_firebase_sync_at';
const AUTO_SYNC_KEY = 'ertiga_firebase_auto_sync';
const MAX_DOCS_PER_COLLECTION = 500;
const BATCH_CHUNK_SIZE = 300;
const FIRESTORE_SCHEMA_VERSION = 1;

export function getLastFirebaseSyncAt(): string | null {
  try {
    return localStorage.getItem(LAST_CLOUD_SYNC_KEY);
  } catch {
    return null;
  }
}

export function setLastFirebaseSyncAt(iso: string): void {
  try {
    localStorage.setItem(LAST_CLOUD_SYNC_KEY, iso);
  } catch {
    // Ignore storage errors
  }
}

export function getFirebaseAutoSync(): boolean {
  try {
    return localStorage.getItem(AUTO_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

export function setFirebaseAutoSync(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function isValidFirestoreDocId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

/**
 * Recursively strips undefined values (Firestore rejects undefined) and
 * omits oversized base64 data URLs or local-only PIN security fields.
 */
function sanitizeValueForFirestore(value: unknown, key?: string): unknown {
  if (value === undefined) return undefined;
  if (
    key === 'receiptDataUrl' ||
    key === 'logoDataUrl' ||
    key === 'pinHash' ||
    key === 'pinSalt' ||
    key === 'pinEnabled'
  ) {
    return undefined;
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? 0 : value;
  }
  if (typeof value === 'string') {
    return value.length > 50000 ? value.slice(0, 50000) : value;
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => sanitizeValueForFirestore(item))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = sanitizeValueForFirestore(v, k);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

function sanitizeRecordMap(record: Record<string, unknown>): Record<string, unknown> {
  const cleaned = sanitizeValueForFirestore(record);
  if (cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)) {
    return cleaned as Record<string, unknown>;
  }
  return {};
}

function getLocalTable(name: SyncCollectionName) {
  switch (name) {
    case 'customers':
      return db.customers;
    case 'vehicles':
      return db.vehicles;
    case 'bookings':
      return db.bookings;
    case 'trips':
      return db.trips;
    case 'invoices':
      return db.invoices;
    case 'payments':
      return db.payments;
    case 'expenses':
      return db.expenses;
    case 'packages':
      return db.packages;
    case 'settings':
      return db.settings;
    case 'auditLogs':
      return db.auditLogs;
  }
}

export async function getLocalCollectionCounts(): Promise<CloudSyncCounts> {
  const counts = {} as CloudSyncCounts;
  for (const name of SYNC_COLLECTIONS) {
    counts[name] = await getLocalTable(name).count();
  }
  return counts;
}

export async function getCloudSyncCounts(ownerUid: string): Promise<CloudSyncCounts> {
  const counts = {} as CloudSyncCounts;
  for (const name of SYNC_COLLECTIONS) {
    const path = `owners/${ownerUid}/${name}`;
    try {
      const q = query(
        collection(firestoreDb, path),
        where('ownerId', '==', ownerUid),
        limit(MAX_DOCS_PER_COLLECTION)
      );
      const agg = await getCountFromServer(q);
      counts[name] = agg.data().count;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
  return counts;
}

export async function getWorkspaceMeta(ownerUid: string): Promise<{ lastSyncedAt?: string } | null> {
  const path = `owners/${ownerUid}`;
  try {
    const snap = await getDoc(doc(firestoreDb, path));
    if (!snap.exists()) return null;
    const data = snap.data() as { lastSyncedAt?: string };
    return { lastSyncedAt: data.lastSyncedAt };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function ensureWorkspaceDoc(ownerUid: string, email: string, lastSyncedAt: string): Promise<void> {
  const path = `owners/${ownerUid}`;
  const ref = doc(firestoreDb, path);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        lastSyncedAt,
        schemaVersion: FIRESTORE_SCHEMA_VERSION,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: ownerUid,
        email,
        lastSyncedAt,
        schemaVersion: FIRESTORE_SCHEMA_VERSION,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushAllLocalToFirestore(
  ownerUid: string,
  email: string,
  onProgress?: (msg: string) => void
): Promise<{ counts: CloudSyncCounts; syncedAt: string; skipped: number }> {
  const syncedAt = new Date().toISOString();
  const counts = {} as CloudSyncCounts;
  let skipped = 0;

  onProgress?.('Preparing Firebase workspace...');
  await ensureWorkspaceDoc(ownerUid, email, syncedAt);

  for (const name of SYNC_COLLECTIONS) {
    onProgress?.(`Uploading ${name}...`);
    const table = getLocalTable(name);
    const localRows = (await table.toArray()) as unknown as Array<Record<string, unknown>>;
    const path = `owners/${ownerUid}/${name}`;

    // Fetch existing doc IDs once per collection so updates preserve immutable createdAt
    const existingIds = new Set<string>();
    try {
      const q = query(
        collection(firestoreDb, path),
        where('ownerId', '==', ownerUid),
        limit(MAX_DOCS_PER_COLLECTION)
      );
      const snap = await getDocs(q);
      snap.forEach((d) => existingIds.add(d.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }

    const validRows: Array<{ id: string; record: Record<string, unknown> }> = [];
    for (const row of localRows) {
      const id = typeof row.id === 'string' ? row.id.trim() : '';
      if (!isValidFirestoreDocId(id)) {
        skipped += 1;
        continue;
      }
      validRows.push({ id, record: row });
    }

    // Write in safe batches (<= 300 writes per batch)
    for (let i = 0; i < validRows.length; i += BATCH_CHUNK_SIZE) {
      const chunk = validRows.slice(i, i + BATCH_CHUNK_SIZE);
      const batch = writeBatch(firestoreDb);

      for (const { id, record } of chunk) {
        const docRef = doc(firestoreDb, path, id);
        const sanitizedData = sanitizeRecordMap(record);
        const clientUpdatedAt =
          typeof record.updatedAt === 'string'
            ? record.updatedAt.slice(0, 64)
            : typeof record.timestamp === 'string'
              ? record.timestamp.slice(0, 64)
              : syncedAt;

        if (existingIds.has(id)) {
          batch.update(docRef, {
            data: sanitizedData,
            clientUpdatedAt,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(docRef, {
            ownerId: ownerUid,
            recordId: id,
            entityType: name,
            data: sanitizedData,
            clientUpdatedAt,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    }

    counts[name] = validRows.length;
  }

  await ensureWorkspaceDoc(ownerUid, email, syncedAt);
  setLastFirebaseSyncAt(syncedAt);
  return { counts, syncedAt, skipped };
}

export async function pullAllFromFirestore(
  ownerUid: string,
  onProgress?: (msg: string) => void
): Promise<{ counts: CloudSyncCounts; pulledAt: string }> {
  const fetched = {} as Record<SyncCollectionName, Array<Record<string, unknown>>>;
  const counts = {} as CloudSyncCounts;

  for (const name of SYNC_COLLECTIONS) {
    onProgress?.(`Downloading ${name}...`);
    const path = `owners/${ownerUid}/${name}`;
    try {
      const q = query(
        collection(firestoreDb, path),
        where('ownerId', '==', ownerUid),
        limit(MAX_DOCS_PER_COLLECTION)
      );
      const snap = await getDocs(q);
      const rows: Array<Record<string, unknown>> = [];
      snap.forEach((docSnap) => {
        const docData = docSnap.data() as { data?: Record<string, unknown>; recordId?: string };
        if (docData.data && typeof docData.data === 'object') {
          rows.push({
            ...docData.data,
            id: typeof docData.data.id === 'string' ? docData.data.id : docSnap.id,
          });
        }
      });
      fetched[name] = rows;
      counts[name] = rows.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  onProgress?.('Saving records to this device...');

  const existingSettings = await db.settings.get('app-settings');
  const existingExpenses = await db.expenses.toArray();
  const receiptByExpenseId = new Map<string, { receiptDataUrl?: string; receiptName?: string }>();
  for (const exp of existingExpenses) {
    if (exp.receiptDataUrl) {
      receiptByExpenseId.set(exp.id, {
        receiptDataUrl: exp.receiptDataUrl,
        receiptName: exp.receiptName,
      });
    }
  }

  await db.transaction(
    'rw',
    [
      db.customers,
      db.vehicles,
      db.bookings,
      db.trips,
      db.invoices,
      db.payments,
      db.expenses,
      db.packages,
      db.settings,
      db.auditLogs,
    ],
    async () => {
      if (fetched.customers.length > 0) {
        await db.customers.clear();
        await db.customers.bulkPut(fetched.customers as unknown as Customer[]);
      }
      if (fetched.vehicles.length > 0) {
        await db.vehicles.clear();
        await db.vehicles.bulkPut(fetched.vehicles as unknown as Vehicle[]);
      }
      if (fetched.bookings.length > 0) {
        await db.bookings.clear();
        await db.bookings.bulkPut(fetched.bookings as unknown as Booking[]);
      }
      if (fetched.trips.length > 0) {
        await db.trips.clear();
        await db.trips.bulkPut(fetched.trips as unknown as Trip[]);
      }
      if (fetched.invoices.length > 0) {
        await db.invoices.clear();
        await db.invoices.bulkPut(fetched.invoices as unknown as Invoice[]);
      }
      if (fetched.payments.length > 0) {
        await db.payments.clear();
        await db.payments.bulkPut(fetched.payments as unknown as Payment[]);
      }
      if (fetched.expenses.length > 0) {
        await db.expenses.clear();
        const mergedExpenses = (fetched.expenses as unknown as Expense[]).map((exp) => {
          const localReceipt = receiptByExpenseId.get(exp.id);
          return localReceipt
            ? { ...exp, receiptDataUrl: localReceipt.receiptDataUrl, receiptName: localReceipt.receiptName }
            : exp;
        });
        await db.expenses.bulkPut(mergedExpenses);
      }
      if (fetched.packages.length > 0) {
        await db.packages.clear();
        await db.packages.bulkPut(fetched.packages as unknown as RentalPackage[]);
      }
      if (fetched.settings.length > 0) {
        const cloudSettings = fetched.settings.find((s) => s.id === 'app-settings') ?? fetched.settings[0];
        const mergedSettings: AppSettings = {
          ...createDefaultSettings(),
          ...(cloudSettings as unknown as Partial<AppSettings>),
          id: 'app-settings',
          // Preserve strictly local-only PIN security and business logo blob
          logoDataUrl: existingSettings?.logoDataUrl,
          pinEnabled: existingSettings?.pinEnabled ?? false,
          pinHash: existingSettings?.pinHash,
          pinSalt: existingSettings?.pinSalt,
        };
        await db.settings.put(mergedSettings);
      }
      if (fetched.auditLogs.length > 0) {
        await db.auditLogs.clear();
        await db.auditLogs.bulkPut(fetched.auditLogs as unknown as AuditLog[]);
      }
    }
  );

  const pulledAt = new Date().toISOString();
  setLastFirebaseSyncAt(pulledAt);
  return { counts, pulledAt };
}
