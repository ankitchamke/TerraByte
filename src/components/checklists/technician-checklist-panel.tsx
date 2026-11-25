import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Plus,
  RefreshCw,
  WifiOff,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/tb";
import {
  addCustomChecklistItem,
  DEFAULT_TECHNICIAN_BREAKDOWN_CHECKLIST,
  seedRepairChecklist,
  summarizeChecklist,
  updateRepairChecklistItem,
  type ChecklistItemState,
  type RepairChecklistItemRow,
} from "@/lib/services/checklists";
import type { OfflineMutationRecord } from "@/lib/offline/read-cache";
import { enqueueOfflineChecklistItem, isLikelyNetworkError } from "@/lib/offline/sync-queue";
import { cn } from "@/lib/utils";

interface TechnicianChecklistPanelProps {
  repairId: string;
  jobNumber?: string | null | undefined;
  profileId?: string | null | undefined;
  repairStatus: string;
  requestType?: string | null | undefined;
  items: RepairChecklistItemRow[];
  queuedItemsByKey?: Record<string, OfflineMutationRecord> | undefined;
  isAuthorizedTech: boolean;
  online: boolean;
  onUpdated: () => Promise<void>;
  onOutboxChanged?: (() => Promise<void> | void) | undefined;
}

const STATE_OPTIONS: Array<{ value: ChecklistItemState; label: string; activeCls: string }> = [
  {
    value: "PASS",
    label: "Pass",
    activeCls: "bg-success text-primary-foreground border-success",
  },
  {
    value: "ATTENTION_NEEDED",
    label: "Attention Needed",
    activeCls: "bg-warning text-warning-foreground border-warning",
  },
  {
    value: "REPLACED",
    label: "Replaced",
    activeCls: "bg-primary text-primary-foreground border-primary",
  },
  {
    value: "NOT_APPLICABLE",
    label: "N/A",
    activeCls: "bg-muted text-foreground border-foreground/30",
  },
  {
    value: "PENDING",
    label: "Pending",
    activeCls: "bg-secondary text-secondary-foreground border-border",
  },
];

export function TechnicianChecklistPanel({
  repairId,
  jobNumber,
  profileId,
  repairStatus,
  requestType,
  items,
  queuedItemsByKey = {},
  isAuthorizedTech,
  online,
  onUpdated,
  onOutboxChanged,
}: TechnicianChecklistPanelProps) {
  const [seeding, setSeeding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [customCategory, setCustomCategory] = useState("General");
  const [customLabel, setCustomLabel] = useState("");
  const [customRequired, setCustomRequired] = useState(true);
  const [addingCustom, setAddingCustom] = useState(false);

  const summary = summarizeChecklist(items);
  const isRequested = repairStatus === "REQUESTED";
  const isHoldOrTerminal = ["CANCELLATION_REQUESTED", "COMPLETED", "CANCELLED"].includes(
    repairStatus,
  );
  const canEditOnline = isAuthorizedTech && !isRequested && !isHoldOrTerminal && online;
  const canQueueOrEdit =
    isAuthorizedTech && !isRequested && !isHoldOrTerminal && (online || Boolean(profileId));

  const handleSeedFromTemplateOrDefault = async (useStarterPreset = false) => {
    if (!canEditOnline || seeding) return;
    setSeeding(true);
    try {
      const seeded = await seedRepairChecklist(
        repairId,
        useStarterPreset ? DEFAULT_TECHNICIAN_BREAKDOWN_CHECKLIST : undefined,
      );
      if (seeded.length === 0 && !useStarterPreset) {
        // Fallback to client starter checklist only on explicit button tap when no active DB template exists
        const fallbackSeeded = await seedRepairChecklist(
          repairId,
          DEFAULT_TECHNICIAN_BREAKDOWN_CHECKLIST,
        );
        toast.success(`Initialized ${fallbackSeeded.length} inspection checklist items.`);
      } else {
        toast.success(`Initialized ${seeded.length} inspection checklist items.`);
      }
      await onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to initialize checklist.");
    } finally {
      setSeeding(false);
    }
  };

  const queueChecklistUpdate = async (
    item: RepairChecklistItemRow,
    nextState: ChecklistItemState,
    noteValue: string,
  ) => {
    if (!profileId) {
      throw new Error("Reconnect to update inspection checklist items.");
    }
    await enqueueOfflineChecklistItem({
      profileId,
      repairRequestId: repairId,
      jobNumber,
      itemKey: item.item_key,
      itemLabel: item.label,
      state: nextState,
      notes: noteValue.trim() || null,
      expectedVersion: item.version,
    });
    if (onOutboxChanged) {
      await onOutboxChanged();
    }
  };

  const handleStateChange = async (item: RepairChecklistItemRow, nextState: ChecklistItemState) => {
    if (!canQueueOrEdit || busyKey) return;
    setBusyKey(item.item_key);
    const draftNote = notesDraft[item.item_key] ?? item.notes ?? "";
    try {
      if (!online) {
        await queueChecklistUpdate(item, nextState, draftNote);
        toast.info("Checklist update queued offline — will sync on reconnect.");
        return;
      }
      await updateRepairChecklistItem({
        repairRequestId: repairId,
        itemKey: item.item_key,
        state: nextState,
        notes: draftNote || null,
        expectedVersion: item.version,
      });
      await onUpdated();
    } catch (err) {
      if (isLikelyNetworkError(err) && profileId) {
        await queueChecklistUpdate(item, nextState, draftNote);
        toast.info("Connection lost — checklist update queued offline.");
        return;
      }
      toast.error(err instanceof Error ? err.message : "Failed to update checklist item.");
      await onUpdated().catch(() => {});
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveNote = async (item: RepairChecklistItemRow) => {
    if (!canQueueOrEdit || busyKey) return;
    setBusyKey(item.item_key);
    const draftNote = notesDraft[item.item_key] ?? item.notes ?? "";
    try {
      if (!online) {
        await queueChecklistUpdate(item, item.state as ChecklistItemState, draftNote);
        toast.info("Checklist note queued offline — will sync on reconnect.");
        return;
      }
      await updateRepairChecklistItem({
        repairRequestId: repairId,
        itemKey: item.item_key,
        state: item.state as ChecklistItemState,
        notes: draftNote.trim() || null,
        expectedVersion: item.version,
      });
      toast.success("Checklist note saved.");
      await onUpdated();
    } catch (err) {
      if (isLikelyNetworkError(err) && profileId) {
        await queueChecklistUpdate(item, item.state as ChecklistItemState, draftNote);
        toast.info("Connection lost — checklist note queued offline.");
        return;
      }
      toast.error(err instanceof Error ? err.message : "Failed to save checklist note.");
      await onUpdated().catch(() => {});
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddCustom = async () => {
    if (!canEditOnline || addingCustom || !customLabel.trim()) return;
    setAddingCustom(true);
    try {
      await addCustomChecklistItem({
        repairRequestId: repairId,
        category: customCategory,
        label: customLabel.trim(),
        isRequired: customRequired,
      });
      setCustomLabel("");
      toast.success("Added inspection item to checklist.");
      await onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add checklist item.");
    } finally {
      setAddingCustom(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            <span>Digital Inspection Checklist</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Structured job verification items synced with repair sign-off rules.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn(
                "text-xs",
                summary.allRequiredComplete
                  ? "border-success/50 bg-success/10 text-success"
                  : "border-warning/50 bg-warning/10 text-warning-foreground",
              )}
            >
              {summary.requiredCompleted} / {summary.requiredTotal} mandatory
            </Badge>
            {summary.attentionNeededCount > 0 && (
              <Badge variant="outline" className="border-warning text-xs text-warning-foreground">
                {summary.attentionNeededCount} attention needed
              </Badge>
            )}
          </div>
        )}
      </div>

      {!online && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Offline queue active</p>
            <p className="text-muted-foreground">
              {canQueueOrEdit
                ? "Checklist item states and inspection notes queue locally and sync automatically when signal returns."
                : "Viewing cached checklist snapshot. Accept this ticket online before logging inspection items."}
            </p>
          </div>
        </div>
      )}

      {isRequested && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground" />
          <p className="text-muted-foreground">
            Accept this repair ticket before initializing or updating its inspection checklist.
          </p>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/30 p-4 space-y-3">
          <p className="text-xs text-muted-foreground">
            {requestType === "PREVENTIVE"
              ? "Initialize this preventive ticket's package inspection checklist."
              : "No inspection checklist attached yet. Breakdown repairs without a checklist remain optional to keep turnaround fast."}
          </p>
          {canEditOnline && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={seeding}
                onClick={() => void handleSeedFromTemplateOrDefault(requestType !== "PREVENTIVE")}
                className="gap-1.5"
              >
                {seeding ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ClipboardCheck className="h-3.5 w-3.5" />
                )}
                {requestType === "PREVENTIVE"
                  ? "Load Package Inspection Checklist"
                  : "Start Inspection Checklist"}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          {!summary.allRequiredComplete && !isHoldOrTerminal && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                {summary.requiredPending} mandatory{" "}
                {summary.requiredPending === 1 ? "item remains" : "items remain"} pending. Complete
                all mandatory items before final repair sign-off.
              </span>
            </div>
          )}

          {summary.allRequiredComplete && (
            <div className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/10 p-3 text-xs font-medium text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>All mandatory inspection checklist items are reviewed.</span>
            </div>
          )}

          <div className="space-y-3">
            {items.map((item) => {
              const queued = queuedItemsByKey[item.item_key];
              const effectiveState = queued?.payload.state || item.state;
              const effectiveNote =
                queued?.payload.notes !== undefined ? queued.payload.notes : item.notes;
              const draft = notesDraft[item.item_key] ?? effectiveNote ?? "";
              const noteDirty = draft.trim() !== (effectiveNote ?? "").trim();
              const isBusy = busyKey === item.item_key;

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-border bg-card/70 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {item.category}
                        </span>
                        <Badge
                          variant={item.is_required ? "default" : "outline"}
                          className="text-[10px] px-1.5 py-0"
                        >
                          {item.is_required ? "Mandatory" : "Optional"}
                        </Badge>
                        {queued && (
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] px-1.5 py-0",
                              queued.status === "NEEDS_REVIEW"
                                ? "border-destructive/50 bg-destructive/10 text-destructive"
                                : "border-warning/60 bg-warning/15 text-warning-foreground",
                            )}
                          >
                            {queued.status === "NEEDS_REVIEW" ? "Needs review" : "Queued offline"}
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-foreground">{item.label}</p>
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      v{item.version}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {STATE_OPTIONS.map((opt) => {
                      const active = effectiveState === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!canQueueOrEdit || isBusy}
                          onClick={() => void handleStateChange(item, opt.value)}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60",
                            active
                              ? opt.activeCls
                              : "border-border bg-background text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={500}
                      disabled={!canQueueOrEdit || isBusy}
                      value={draft}
                      onChange={(e) =>
                        setNotesDraft((prev) => ({
                          ...prev,
                          [item.item_key]: e.target.value,
                        }))
                      }
                      placeholder="Inspection note (optional, <= 500 chars)…"
                      className="flex-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground disabled:opacity-60"
                    />
                    {canQueueOrEdit && noteDirty && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleSaveNote(item)}
                        className="text-xs h-8"
                      >
                        Save note
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {canEditOnline && items.length < 40 && (
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Wrench className="h-3.5 w-3.5 text-muted-foreground" />
                Add job-specific checklist item
              </p>
              <div className="grid gap-2 sm:grid-cols-[120px_1fr_auto]">
                <input
                  type="text"
                  maxLength={80}
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="Category"
                  className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  maxLength={200}
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="Check item label…"
                  className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={addingCustom || !customLabel.trim()}
                  onClick={() => void handleAddCustom()}
                  className="gap-1 h-8 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={customRequired}
                  onChange={(e) => setCustomRequired(e.target.checked)}
                />
                Mandatory before completion sign-off
              </label>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
