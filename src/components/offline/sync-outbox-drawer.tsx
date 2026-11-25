import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OfflineMutationRecord } from "@/lib/offline/read-cache";
import {
  flushTechnicianOutbox,
  resolveConflictKeepServer,
  resolveConflictOverwrite,
} from "@/lib/offline/sync-queue";
import { cn } from "@/lib/utils";

interface SyncOutboxDrawerProps {
  open: boolean;
  onClose: () => void;
  profileId: string;
  items: OfflineMutationRecord[];
  online: boolean;
  onChanged: () => Promise<void> | void;
}

function formatConflictReason(code: string | null | undefined): string {
  switch (code) {
    case "CONFLICT_VERSION":
      return "Updated by someone else while you were offline.";
    case "CONFLICT_REASSIGNED":
      return "Reassigned to another technician while you were offline. For privacy, server changes are hidden.";
    case "CONFLICT_PRE_ACCEPTANCE":
      return "Job returned to REQUESTED queue. Accept the repair before syncing changes.";
    case "CONFLICT_CANCELLED_OR_HOLD":
      return "Job was placed on cancellation hold or cancelled.";
    case "CONFLICT_COMPLETED":
      return "Repair was completed cleanly before this offline draft synced.";
    case "CONFLICT_NOT_FOUND":
      return "Checklist item no longer exists on this repair ticket.";
    default:
      return "Could not apply automatically. Review or discard this draft.";
  }
}

export function SyncOutboxDrawer({
  open,
  onClose,
  profileId,
  items,
  online,
  onChanged,
}: SyncOutboxDrawerProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flushing, setFlushing] = useState(false);

  if (!open) return null;

  const conflicts = items.filter((i) => i.status === "NEEDS_REVIEW");
  const pending = items.filter((i) => i.status !== "NEEDS_REVIEW");

  const handleSyncNow = async () => {
    if (!online || flushing) return;
    setFlushing(true);
    try {
      const res = await flushTechnicianOutbox(profileId);
      await onChanged();
      if (res.conflicts > 0) {
        toast.warning(`${res.conflicts} item(s) need conflict review before syncing.`);
      } else if (res.applied + res.duplicates > 0) {
        toast.success(`Synced ${res.applied + res.duplicates} offline change(s).`);
      }
    } finally {
      setFlushing(false);
    }
  };

  const handleKeepServer = async (clientMutationId: string) => {
    setBusyId(clientMutationId);
    try {
      await resolveConflictKeepServer(profileId, clientMutationId);
      await onChanged();
      toast.info("Kept server state and discarded local conflict draft.");
    } finally {
      setBusyId(null);
    }
  };

  const handleOverwrite = async (clientMutationId: string) => {
    setBusyId(clientMutationId);
    try {
      await resolveConflictOverwrite(profileId, clientMutationId);
      await onChanged();
      toast.success("Re-queued edit with fresh version key.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to overwrite with offline edit.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Technician Offline Sync Queue"
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-base font-bold text-foreground">Offline Sync Queue</h2>
            <p className="text-xs text-muted-foreground">
              Bounded to checklist &amp; repair note updates ({items.length} active)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!online || flushing || items.length === 0}
              onClick={() => void handleSyncNow()}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", flushing && "animate-spin")} />
              Sync Now
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sync queue"
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {!online && (
            <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                You are offline. Queued items sync automatically in FIFO order once signal returns.
              </span>
            </div>
          )}

          {items.length === 0 && (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-success" />
              All checklist items and repair notes are synced cleanly.
            </div>
          )}

          {conflicts.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-destructive">
                <AlertTriangle className="h-3.5 w-3.5" />
                Needs Review ({conflicts.length})
              </h3>
              {conflicts.map((c) => {
                const isBusy = busyId === c.clientMutationId;
                const canOverwrite =
                  c.conflictCode === "CONFLICT_VERSION" &&
                  c.mutationType === "UPSERT_CHECKLIST_ITEM" &&
                  c.serverSnapshot !== null;
                return (
                  <div
                    key={c.clientMutationId}
                    className="space-y-2.5 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="border-destructive/50 text-destructive">
                        {c.conflictCode || "CONFLICT"}
                      </Badge>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {c.jobNumber || c.repairRequestId.slice(0, 8)}
                      </span>
                    </div>
                    <p className="text-muted-foreground">{formatConflictReason(c.conflictCode)}</p>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="rounded-lg border border-border bg-background p-2">
                        <p className="font-semibold text-foreground">Your Offline Edit</p>
                        {c.mutationType === "UPSERT_CHECKLIST_ITEM" ? (
                          <>
                            <p className="mt-0.5 text-[11px] font-medium">
                              {c.payload.itemLabel || c.payload.itemKey}
                            </p>
                            <p className="text-[11px] text-primary">State: {c.payload.state}</p>
                            {c.payload.notes && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {c.payload.notes}
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="mt-0.5 text-[11px] text-foreground">{c.payload.noteText}</p>
                        )}
                      </div>

                      {c.serverSnapshot && (
                        <div className="rounded-lg border border-border bg-muted/40 p-2">
                          <p className="font-semibold text-foreground">
                            Server State (v{c.serverSnapshot.version})
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium">{c.serverSnapshot.label}</p>
                          <p className="text-[11px] text-success">
                            State: {c.serverSnapshot.state}
                          </p>
                          {c.serverSnapshot.notes && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {c.serverSnapshot.notes}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleKeepServer(c.clientMutationId)}
                        className="h-7 gap-1 text-xs"
                      >
                        <Trash2 className="h-3 w-3" />
                        Keep Server
                      </Button>
                      {canOverwrite && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy || !online}
                          onClick={() => void handleOverwrite(c.clientMutationId)}
                          className="h-7 text-xs"
                        >
                          Overwrite with My Change
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {pending.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Pending Replay ({pending.length})
              </h3>
              {pending.map((item) => (
                <div
                  key={item.clientMutationId}
                  className="space-y-1.5 rounded-xl border border-border bg-background p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      {item.mutationType === "UPSERT_CHECKLIST_ITEM" ? (
                        <ClipboardCheck className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-primary" />
                      )}
                      {item.mutationType === "UPSERT_CHECKLIST_ITEM"
                        ? item.payload.itemLabel || item.payload.itemKey
                        : "Repair Work Note"}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {item.status === "FAILED_TRANSIENT"
                        ? `Retry #${item.attemptCount}`
                        : item.status}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {item.mutationType === "UPSERT_CHECKLIST_ITEM"
                      ? `State: ${item.payload.state}${item.payload.notes ? ` · ${item.payload.notes}` : ""}`
                      : item.payload.noteText}
                  </p>
                  {item.lastError && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      {item.lastError}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
