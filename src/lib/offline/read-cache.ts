import type { RepairChecklistItemRow } from "@/lib/services/checklists";
import type { QuoteDetail, QuoteVersionDetail } from "@/lib/services/quotes";
import type { RepairNoteWithAuthor } from "@/lib/services/repair-notes";
import type {
  RepairDispatchLocation,
  RepairRequestDetail,
  RepairRequestWithEquipment,
} from "@/lib/services/repair-requests";

const DB_NAME = "terrabyte-field-offline-v1";
const DB_VERSION = 1;
const STORE_JOB_SNAPSHOTS = "job_snapshots";
const STORE_JOB_LIST_SNAPSHOTS = "job_list_snapshots";
const ACTIVE_PROFILE_STORAGE_KEY = "tb_offline_active_profile_v1";

export const OFFLINE_STALE_THRESHOLD_MINUTES = 15;

export interface CachedServiceHistorySummary {
  id: string;
  service_date: string;
  operating_hours: number;
  service_type: string;
  issue_description: string;
  parts_replaced: string[];
  workshop_name: string | null;
}

export interface TechnicianJobSnapshot {
  cacheKey: string;
  profileId: string;
  repairId: string;
  cachedAt: string;
  repair: RepairRequestDetail;
  quotes: QuoteDetail[];
  quoteVersions: QuoteVersionDetail[];
  notes: RepairNoteWithAuthor[];
  checklistItems: RepairChecklistItemRow[];
  serviceHistory: CachedServiceHistorySummary[];
  dispatchLocation: RepairDispatchLocation | null;
}

export interface TechnicianJobListSnapshot {
  profileId: string;
  cachedAt: string;
  repairs: RepairRequestWithEquipment[];
}

function canUseIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function buildSnapshotKey(profileId: string, repairId: string): string {
  return `${profileId}::${repairId}`;
}

export function isCacheStale(
  cachedAt: string | null | undefined,
  thresholdMinutes = OFFLINE_STALE_THRESHOLD_MINUTES,
): boolean {
  if (!cachedAt) return false;
  const parsed = Date.parse(cachedAt);
  if (Number.isNaN(parsed)) return false;
  return Date.now() - parsed > thresholdMinutes * 60_000;
}

export function formatSnapshotAgeLabel(cachedAt: string | null | undefined): string {
  if (!cachedAt) return "Saved recently";
  const parsed = Date.parse(cachedAt);
  if (Number.isNaN(parsed)) return "Saved recently";
  const mins = Math.max(0, Math.floor((Date.now() - parsed) / 60_000));
  if (mins < 1) return "Saved just now";
  if (mins < 60) return `Saved ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Saved ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `Saved ${days}d ago`;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!canUseIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_JOB_SNAPSHOTS)) {
          const store = db.createObjectStore(STORE_JOB_SNAPSHOTS, { keyPath: "cacheKey" });
          store.createIndex("by_profile", "profileId", { unique: false });
          store.createIndex("by_cached_at", "cachedAt", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_JOB_LIST_SNAPSHOTS)) {
          const listStore = db.createObjectStore(STORE_JOB_LIST_SNAPSHOTS, {
            keyPath: "profileId",
          });
          listStore.createIndex("by_cached_at", "cachedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => resolve(null);
  });
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

function sanitizeServiceHistory(
  rows: CachedServiceHistorySummary[] | undefined,
): CachedServiceHistorySummary[] {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 10).map((r) => ({
    id: String(r.id),
    service_date: String(r.service_date),
    operating_hours: Number(r.operating_hours || 0),
    service_type: String(r.service_type || "Repair"),
    issue_description: String(r.issue_description || ""),
    parts_replaced: Array.isArray(r.parts_replaced) ? r.parts_replaced.map(String) : [],
    workshop_name: r.workshop_name ?? null,
  }));
}

/**
 * Sanitizes a repair request snapshot before storing in IndexedDB.
 * Strictly enforces D8 privacy boundaries:
 * - Only caches tickets actively assigned to `profileId` (never unassigned queue GPS).
 * - Excludes sensitive credential/auth tables or internal depot pricing matrices.
 */
export async function writeTechnicianJobSnapshot(input: {
  profileId: string;
  repair: RepairRequestDetail;
  quotes?: QuoteDetail[];
  quoteVersions?: QuoteVersionDetail[];
  notes?: RepairNoteWithAuthor[];
  checklistItems?: RepairChecklistItemRow[];
  serviceHistory?: CachedServiceHistorySummary[];
  dispatchLocation?: RepairDispatchLocation | null;
}): Promise<void> {
  const { profileId, repair } = input;
  if (!profileId || !repair?.id) return;
  if (repair.technician_id !== profileId) return;

  const db = await openOfflineDb();
  if (!db) return;

  try {
    const sanitizedRepair: RepairRequestDetail = {
      ...repair,
      technician_id: profileId,
    };

    const snapshot: TechnicianJobSnapshot = {
      cacheKey: buildSnapshotKey(profileId, repair.id),
      profileId,
      repairId: repair.id,
      cachedAt: new Date().toISOString(),
      repair: sanitizedRepair,
      quotes: (input.quotes ?? []).slice(0, 20),
      quoteVersions: (input.quoteVersions ?? []).slice(0, 20),
      notes: (input.notes ?? []).slice(-100),
      checklistItems: (input.checklistItems ?? []).slice(0, 50),
      serviceHistory: sanitizeServiceHistory(input.serviceHistory),
      dispatchLocation:
        repair.technician_id === profileId ? (input.dispatchLocation ?? null) : null,
    };

    const tx = db.transaction(STORE_JOB_SNAPSHOTS, "readwrite");
    tx.objectStore(STORE_JOB_SNAPSHOTS).put(snapshot);
    await waitTx(tx);
  } finally {
    db.close();
  }
}

export async function readTechnicianJobSnapshot(
  profileId: string,
  repairId: string,
): Promise<TechnicianJobSnapshot | null> {
  if (!profileId || !repairId) return null;
  const db = await openOfflineDb();
  if (!db) return null;

  try {
    const tx = db.transaction(STORE_JOB_SNAPSHOTS, "readonly");
    const store = tx.objectStore(STORE_JOB_SNAPSHOTS);
    const hit = await idbRequest<TechnicianJobSnapshot>(
      store.get(buildSnapshotKey(profileId, repairId)),
    );
    if (hit && hit.profileId === profileId && hit.repair?.technician_id === profileId) {
      return hit;
    }

    // Also allow lookup by job_number ONLY within the authenticated user's profile partition
    const idx = store.index("by_profile");
    const allForProfile = await idbRequest<TechnicianJobSnapshot[]>(idx.getAll(profileId));
    if (!Array.isArray(allForProfile)) return null;
    return (
      allForProfile.find(
        (s) =>
          s.profileId === profileId &&
          s.repair?.technician_id === profileId &&
          (s.repairId === repairId || s.repair?.job_number === repairId),
      ) ?? null
    );
  } finally {
    db.close();
  }
}

export async function writeTechnicianJobListSnapshot(
  profileId: string,
  repairs: RepairRequestWithEquipment[],
): Promise<void> {
  if (!profileId) return;
  const db = await openOfflineDb();
  if (!db) return;

  try {
    // Cache ONLY assigned jobs belonging to this technician (never unassigned queue jobs)
    const assignedOnly = repairs.filter((r) => r.technician_id === profileId);
    const snapshot: TechnicianJobListSnapshot = {
      profileId,
      cachedAt: new Date().toISOString(),
      repairs: assignedOnly,
    };
    const tx = db.transaction(STORE_JOB_LIST_SNAPSHOTS, "readwrite");
    tx.objectStore(STORE_JOB_LIST_SNAPSHOTS).put(snapshot);
    await waitTx(tx);
  } finally {
    db.close();
  }
}

export async function readTechnicianJobListSnapshot(
  profileId: string,
): Promise<TechnicianJobListSnapshot | null> {
  if (!profileId) return null;
  const db = await openOfflineDb();
  if (!db) return null;

  try {
    const tx = db.transaction(STORE_JOB_LIST_SNAPSHOTS, "readonly");
    const hit = await idbRequest<TechnicianJobListSnapshot>(
      tx.objectStore(STORE_JOB_LIST_SNAPSHOTS).get(profileId),
    );
    if (!hit || hit.profileId !== profileId) return null;
    return {
      ...hit,
      repairs: (hit.repairs ?? []).filter((r) => r.technician_id === profileId),
    };
  } finally {
    db.close();
  }
}

export async function purgeProfileOfflineCache(profileId?: string): Promise<void> {
  if (!profileId) {
    await clearAllOfflineUserData();
    return;
  }

  const db = await openOfflineDb();
  if (!db) return;

  try {
    const tx = db.transaction([STORE_JOB_SNAPSHOTS, STORE_JOB_LIST_SNAPSHOTS], "readwrite");
    const jobStore = tx.objectStore(STORE_JOB_SNAPSHOTS);
    const listStore = tx.objectStore(STORE_JOB_LIST_SNAPSHOTS);
    listStore.delete(profileId);

    const idx = jobStore.index("by_profile");
    const keys = await idbRequest<IDBValidKey[]>(idx.getAllKeys(profileId));
    if (Array.isArray(keys)) {
      for (const key of keys) {
        jobStore.delete(key);
      }
    }
    await waitTx(tx);
  } finally {
    db.close();
  }
}

export async function clearAllOfflineUserData(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }

  const db = await openOfflineDb();
  if (db) {
    try {
      const tx = db.transaction([STORE_JOB_SNAPSHOTS, STORE_JOB_LIST_SNAPSHOTS], "readwrite");
      tx.objectStore(STORE_JOB_SNAPSHOTS).clear();
      tx.objectStore(STORE_JOB_LIST_SNAPSHOTS).clear();
      await waitTx(tx);
    } finally {
      db.close();
    }
  }

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      reg?.active?.postMessage({ type: "PURGE_USER_CACHE" });
    } catch {
      // Ignore SW messaging failures
    }
  }
}

/**
 * Shared-device cross-profile protection: if the authenticated profile switches
 * from a previous cached profile ID without explicit signout, wipe all cached offline
 * IndexedDB stores immediately so prior user job snapshots cannot remain on device.
 */
export async function recordActiveProfileId(profileId: string | null): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const prev = window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    if (!profileId) {
      if (prev) {
        await clearAllOfflineUserData();
      }
      return;
    }
    if (prev && prev !== profileId) {
      await clearAllOfflineUserData();
    }
    window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, profileId);
  } catch {
    // Ignore storage access errors in restricted modes
  }
}
