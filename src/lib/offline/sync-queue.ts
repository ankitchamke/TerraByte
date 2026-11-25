import { supabase } from "@/integrations/supabase/client";
import type { ChecklistItemState } from "@/lib/services/checklists";
import {
  buildOutboxKey,
  deleteOutboxRecord,
  getOutboxRecord,
  listOutboxRecordsForProfile,
  putOutboxRecord,
  type AllowedOfflineMutationType,
  type OfflineMutationRecord,
  type OutboxServerSnapshot,
} from "@/lib/offline/read-cache";

export const OFFLINE_ALLOWED_MUTATION_TYPES: readonly AllowedOfflineMutationType[] = [
  "UPSERT_CHECKLIST_ITEM",
  "ADD_REPAIR_NOTE",
] as const;

export interface OutboxSummary {
  totalActive: number;
  queuedCount: number;
  conflictCount: number;
  transientErrorCount: number;
  repairActiveCount: number;
  repairConflictCount: number;
}

export interface FlushOutboxResult {
  applied: number;
  duplicates: number;
  conflicts: number;
  transientFailures: number;
}

interface ReplayRpcResponse {
  ok?: boolean;
  outcome?: "APPLIED" | "DUPLICATE_NOOP" | "NEEDS_REVIEW" | "REJECTED";
  conflict_code?: string | null;
  server_snapshot?: OutboxServerSnapshot | null;
}

const listeners = new Set<() => void>();
const activeFlushes = new Map<string, Promise<FlushOutboxResult>>();

function notifyOutboxChanges(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeOutboxChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function assertAllowedMutationType(type: string): asserts type is AllowedOfflineMutationType {
  if (!OFFLINE_ALLOWED_MUTATION_TYPES.includes(type as AllowedOfflineMutationType)) {
    throw new Error(
      `OFFLINE_MUTATION_DISALLOWED: '${type}' cannot be queued offline; reconnect to perform this action.`,
    );
  }
}

function generateClientMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  throw new Error("crypto.randomUUID() is required to generate idempotency keys.");
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err || "");
  return /Failed to fetch|NetworkError|network request failed|fetch failed|Load failed|ERR_INTERNET_DISCONNECTED|ECONNRESET|timeout/i.test(
    msg,
  );
}

export async function enqueueOfflineChecklistItem(input: {
  profileId: string;
  repairRequestId: string;
  jobNumber?: string | null | undefined;
  itemKey: string;
  itemLabel?: string | undefined;
  state: ChecklistItemState;
  notes?: string | null | undefined;
  expectedVersion?: number | null | undefined;
  clientMutationId?: string | undefined;
}): Promise<OfflineMutationRecord> {
  assertAllowedMutationType("UPSERT_CHECKLIST_ITEM");
  if (!input.profileId || !input.repairRequestId || !input.itemKey.trim()) {
    throw new Error("Technician profile, repair ID, and checklist item key are required.");
  }

  const clientMutationId = input.clientMutationId || generateClientMutationId();
  const nowIso = new Date().toISOString();
  const record: OfflineMutationRecord = {
    outboxKey: buildOutboxKey(input.profileId, clientMutationId),
    profileId: input.profileId,
    clientMutationId,
    repairRequestId: input.repairRequestId,
    jobNumber: input.jobNumber ?? null,
    mutationType: "UPSERT_CHECKLIST_ITEM",
    status: "QUEUED",
    payload: {
      itemKey: input.itemKey.trim(),
      itemLabel: input.itemLabel,
      state: input.state,
      notes: input.notes?.trim() || null,
      expectedVersion: input.expectedVersion ?? null,
    },
    attemptCount: 0,
    lastError: null,
    conflictCode: null,
    serverSnapshot: null,
    clientRecordedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await putOutboxRecord(record);
  notifyOutboxChanges();
  return record;
}

export async function enqueueOfflineRepairNote(input: {
  profileId: string;
  repairRequestId: string;
  jobNumber?: string | null | undefined;
  noteText: string;
  isInternal?: boolean | undefined;
  clientMutationId?: string | undefined;
}): Promise<OfflineMutationRecord> {
  assertAllowedMutationType("ADD_REPAIR_NOTE");
  const trimmed = input.noteText.trim();
  if (!input.profileId || !input.repairRequestId) {
    throw new Error("Technician profile and repair ID are required.");
  }
  if (!trimmed || trimmed.length > 1000) {
    throw new Error("Repair note text must be between 1 and 1000 characters.");
  }

  const clientMutationId = input.clientMutationId || generateClientMutationId();
  const nowIso = new Date().toISOString();
  const record: OfflineMutationRecord = {
    outboxKey: buildOutboxKey(input.profileId, clientMutationId),
    profileId: input.profileId,
    clientMutationId,
    repairRequestId: input.repairRequestId,
    jobNumber: input.jobNumber ?? null,
    mutationType: "ADD_REPAIR_NOTE",
    status: "QUEUED",
    payload: {
      noteText: trimmed,
      isInternal: Boolean(input.isInternal),
    },
    attemptCount: 0,
    lastError: null,
    conflictCode: null,
    serverSnapshot: null,
    clientRecordedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await putOutboxRecord(record);
  notifyOutboxChanges();
  return record;
}

export async function listTechnicianOutbox(profileId: string): Promise<OfflineMutationRecord[]> {
  const rows = await listOutboxRecordsForProfile(profileId);
  return rows.filter((r) => r.status !== "DISCARDED");
}

export async function getOutboxSummary(
  profileId: string,
  repairId?: string,
): Promise<OutboxSummary> {
  const rows = await listTechnicianOutbox(profileId);
  let queuedCount = 0;
  let conflictCount = 0;
  let transientErrorCount = 0;
  let repairActiveCount = 0;
  let repairConflictCount = 0;

  for (const r of rows) {
    if (r.status === "NEEDS_REVIEW") {
      conflictCount += 1;
      if (repairId && r.repairRequestId === repairId) repairConflictCount += 1;
    } else if (r.status === "FAILED_TRANSIENT") {
      transientErrorCount += 1;
      queuedCount += 1;
      if (repairId && r.repairRequestId === repairId) repairActiveCount += 1;
    } else if (r.status === "QUEUED" || r.status === "SYNCING") {
      queuedCount += 1;
      if (repairId && r.repairRequestId === repairId) repairActiveCount += 1;
    }
  }

  return {
    totalActive: queuedCount + conflictCount,
    queuedCount,
    conflictCount,
    transientErrorCount,
    repairActiveCount,
    repairConflictCount,
  };
}

async function registerBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const syncMgr = (
      reg as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }
    ).sync;
    if (syncMgr && typeof syncMgr.register === "function") {
      await syncMgr.register("tb-tech-outbox");
    }
  } catch {
    // Progressive fallback: universal online/focus/manual triggers remain active
  }
}

async function runReplayOnce(record: OfflineMutationRecord): Promise<ReplayRpcResponse> {
  assertAllowedMutationType(record.mutationType);

  if (record.mutationType === "UPSERT_CHECKLIST_ITEM") {
    const { data, error } = await supabase.rpc("replay_offline_checklist_item", {
      p_client_mutation_id: record.clientMutationId,
      p_repair_request_id: record.repairRequestId,
      p_item_key: record.payload.itemKey || "",
      p_state: record.payload.state || "PENDING",
      p_notes: record.payload.notes ?? null,
      p_expected_version: record.payload.expectedVersion ?? null,
      p_client_recorded_at: record.clientRecordedAt,
    });
    if (error) throw error;
    return (data ?? {}) as ReplayRpcResponse;
  }

  const { data, error } = await supabase.rpc("replay_offline_repair_note", {
    p_client_mutation_id: record.clientMutationId,
    p_repair_request_id: record.repairRequestId,
    p_note_text: record.payload.noteText || "",
    p_is_internal: Boolean(record.payload.isInternal),
    p_client_recorded_at: record.clientRecordedAt,
  });
  if (error) throw error;
  return (data ?? {}) as ReplayRpcResponse;
}

export async function flushTechnicianOutbox(profileId: string): Promise<FlushOutboxResult> {
  if (!profileId) {
    return { applied: 0, duplicates: 0, conflicts: 0, transientFailures: 0 };
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    void registerBackgroundSync();
    return { applied: 0, duplicates: 0, conflicts: 0, transientFailures: 0 };
  }

  const existing = activeFlushes.get(profileId);
  if (existing) return existing;

  const runner = (async (): Promise<FlushOutboxResult> => {
    const result: FlushOutboxResult = {
      applied: 0,
      duplicates: 0,
      conflicts: 0,
      transientFailures: 0,
    };

    const allRows = await listTechnicianOutbox(profileId);
    const pending = allRows.filter(
      (r) => r.status === "QUEUED" || r.status === "FAILED_TRANSIENT" || r.status === "SYNCING",
    );
    if (pending.length === 0) return result;

    for (const item of pending) {
      await putOutboxRecord({
        ...item,
        status: "SYNCING",
        updatedAt: new Date().toISOString(),
      });
      notifyOutboxChanges();

      try {
        const res = await runReplayOnce(item);
        if (res.outcome === "APPLIED") {
          await deleteOutboxRecord(profileId, item.clientMutationId);
          result.applied += 1;
        } else if (res.outcome === "DUPLICATE_NOOP") {
          await deleteOutboxRecord(profileId, item.clientMutationId);
          result.duplicates += 1;
        } else {
          await putOutboxRecord({
            ...item,
            status: "NEEDS_REVIEW",
            conflictCode: res.conflict_code || "CONFLICT_VERSION",
            serverSnapshot: res.server_snapshot ?? null,
            lastError: res.conflict_code || "Conflict detected during sync.",
            attemptCount: item.attemptCount + 1,
            updatedAt: new Date().toISOString(),
          });
          result.conflicts += 1;
        }
      } catch (err: unknown) {
        const errCode = (err as { code?: string })?.code;
        const errMsg = err instanceof Error ? err.message : String(err || "Sync failed");
        if (isLikelyNetworkError(err) || (typeof navigator !== "undefined" && !navigator.onLine)) {
          // Reuse EXACT same clientMutationId on transient retry per Gap 5
          await putOutboxRecord({
            ...item,
            status: "FAILED_TRANSIENT",
            attemptCount: item.attemptCount + 1,
            lastError: "Network interrupted — retaining mutation key for safe retry.",
            updatedAt: new Date().toISOString(),
          });
          result.transientFailures += 1;
        } else {
          await putOutboxRecord({
            ...item,
            status: "NEEDS_REVIEW",
            conflictCode: errCode || "REJECTED",
            serverSnapshot: null,
            lastError: errMsg,
            attemptCount: item.attemptCount + 1,
            updatedAt: new Date().toISOString(),
          });
          result.conflicts += 1;
        }
      }

      notifyOutboxChanges();
    }

    return result;
  })();

  activeFlushes.set(profileId, runner);
  try {
    return await runner;
  } finally {
    activeFlushes.delete(profileId);
  }
}

export async function resolveConflictKeepServer(
  profileId: string,
  clientMutationId: string,
): Promise<void> {
  if (!profileId || !clientMutationId) return;
  await deleteOutboxRecord(profileId, clientMutationId);
  notifyOutboxChanges();
}

/**
 * Resolves a CONFLICT_VERSION checklist draft by discarding the old conflicting key
 * and issuing a FRESH UUIDv4 clientMutationId targeting the latest server version (Gap 5).
 */
export async function resolveConflictOverwrite(
  profileId: string,
  clientMutationId: string,
): Promise<OfflineMutationRecord | null> {
  const existing = await getOutboxRecord(profileId, clientMutationId);
  if (!existing || existing.mutationType !== "UPSERT_CHECKLIST_ITEM") return null;

  const latestVersion = existing.serverSnapshot?.version;
  await deleteOutboxRecord(profileId, clientMutationId);

  const freshId = generateClientMutationId();
  const nextRecord = await enqueueOfflineChecklistItem({
    profileId,
    repairRequestId: existing.repairRequestId,
    jobNumber: existing.jobNumber,
    itemKey: existing.payload.itemKey || existing.serverSnapshot?.item_key || "",
    itemLabel: existing.payload.itemLabel || existing.serverSnapshot?.label,
    state: (existing.payload.state || "PENDING") as ChecklistItemState,
    notes: existing.payload.notes ?? null,
    expectedVersion: typeof latestVersion === "number" ? latestVersion : null,
    clientMutationId: freshId,
  });

  if (typeof navigator !== "undefined" && navigator.onLine) {
    await flushTechnicianOutbox(profileId);
  }
  return nextRecord;
}

export function attachAutoSyncListeners(
  getProfileId: () => string | null | undefined,
  onSynced?: (result: FlushOutboxResult) => void,
): () => void {
  if (typeof window === "undefined") return () => {};

  const triggerFlush = () => {
    const profileId = getProfileId();
    if (!profileId || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    void flushTechnicianOutbox(profileId).then((res) => {
      if (onSynced && (res.applied > 0 || res.duplicates > 0 || res.conflicts > 0)) {
        onSynced(res);
      }
    });
  };

  const handleVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      triggerFlush();
    }
  };

  window.addEventListener("online", triggerFlush);
  window.addEventListener("focus", triggerFlush);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
  }

  return () => {
    window.removeEventListener("online", triggerFlush);
    window.removeEventListener("focus", triggerFlush);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibility);
    }
  };
}
