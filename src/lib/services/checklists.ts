import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

export type ChecklistItemState =
  "PENDING" | "PASS" | "ATTENTION_NEEDED" | "REPLACED" | "NOT_APPLICABLE";

export type RepairChecklistItemRow = Database["public"]["Tables"]["repair_checklist_items"]["Row"];

export type ChecklistTemplateRow = Database["public"]["Tables"]["checklist_templates"]["Row"];

export interface SeedChecklistItemInput {
  item_key?: string;
  category?: string;
  label: string;
  is_required?: boolean;
  sort_order?: number;
}

export interface UpdateChecklistItemInput {
  repairRequestId: string;
  itemKey: string;
  state: ChecklistItemState;
  notes?: string | null;
  expectedVersion?: number | null;
}

export interface AddCustomChecklistItemInput {
  repairRequestId: string;
  category?: string;
  label: string;
  isRequired?: boolean;
}

export interface ChecklistSummary {
  total: number;
  requiredTotal: number;
  requiredCompleted: number;
  requiredPending: number;
  attentionNeededCount: number;
  replacedCount: number;
  completedTotal: number;
  allRequiredComplete: boolean;
}

export const CHECKLIST_ITEM_STATES: ChecklistItemState[] = [
  "PENDING",
  "PASS",
  "ATTENTION_NEEDED",
  "REPLACED",
  "NOT_APPLICABLE",
];

/**
 * Standard safety & mechanical inspection starter items a technician can
 * explicitly initialize on a breakdown ticket if no package/template checklist exists.
 */
export const DEFAULT_TECHNICIAN_BREAKDOWN_CHECKLIST: SeedChecklistItemInput[] = [
  {
    item_key: "visual_safety_inspection",
    category: "Safety",
    label: "Check battery terminals, safety guards, and fluid leaks",
    is_required: true,
    sort_order: 10,
  },
  {
    item_key: "fault_isolation_check",
    category: "Diagnostics",
    label: "Inspect reported fault subsystem and fasteners",
    is_required: true,
    sort_order: 20,
  },
  {
    item_key: "post_repair_operational_check",
    category: "Verification",
    label: "Verify operating levels and smooth idle under load",
    is_required: true,
    sort_order: 30,
  },
];

export function mapChecklistError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err || "Checklist operation failed.");
  if (raw.includes("UNAUTHORIZED_PRE_ACCEPTANCE")) {
    return new Error(
      "Accept this repair job before initializing or updating the inspection checklist.",
    );
  }
  if (raw.includes("CONFLICT_VERSION")) {
    return new Error(
      "This checklist item was updated concurrently. Reloaded the latest state — please try again.",
    );
  }
  if (raw.includes("CHECKLIST_INCOMPLETE")) {
    return new Error(
      "Complete all mandatory inspection checklist items before signing off this repair.",
    );
  }
  if (raw.includes("CHECKLIST_LIMIT_EXCEEDED")) {
    return new Error("Maximum of 40 checklist items allowed per repair ticket.");
  }
  if (raw.includes("INVALID_NOTES")) {
    return new Error("Checklist notes must be 500 characters or fewer.");
  }
  if (raw.includes("INVALID_STATE")) {
    return new Error("Unsupported checklist item state selected.");
  }
  return err instanceof Error ? err : new Error(raw);
}

export function summarizeChecklist(items: RepairChecklistItemRow[]): ChecklistSummary {
  let requiredTotal = 0;
  let requiredCompleted = 0;
  let attentionNeededCount = 0;
  let replacedCount = 0;
  let completedTotal = 0;

  for (const item of items) {
    if (item.state !== "PENDING") {
      completedTotal += 1;
    }
    if (item.state === "ATTENTION_NEEDED") {
      attentionNeededCount += 1;
    } else if (item.state === "REPLACED") {
      replacedCount += 1;
    }
    if (item.is_required) {
      requiredTotal += 1;
      if (item.state !== "PENDING") {
        requiredCompleted += 1;
      }
    }
  }

  const requiredPending = Math.max(0, requiredTotal - requiredCompleted);
  return {
    total: items.length,
    requiredTotal,
    requiredCompleted,
    requiredPending,
    attentionNeededCount,
    replacedCount,
    completedTotal,
    allRequiredComplete: requiredPending === 0,
  };
}

export async function fetchRepairChecklist(
  repairRequestId: string,
): Promise<RepairChecklistItemRow[]> {
  if (!repairRequestId) return [];
  const { data, error } = await supabase.rpc("get_repair_checklist", {
    p_repair_request_id: repairRequestId,
  });
  if (error) {
    throw mapChecklistError(error);
  }
  return (data ?? []) as RepairChecklistItemRow[];
}

export async function seedRepairChecklist(
  repairRequestId: string,
  items?: SeedChecklistItemInput[] | null,
): Promise<RepairChecklistItemRow[]> {
  if (!repairRequestId) {
    throw new Error("Repair request ID is required.");
  }
  const { data, error } = await supabase.rpc("seed_repair_checklist", {
    p_repair_request_id: repairRequestId,
    ...(items && items.length > 0 ? { p_items: items as unknown as Json } : {}),
  });
  if (error) {
    throw mapChecklistError(error);
  }
  return (data ?? []) as RepairChecklistItemRow[];
}

export async function updateRepairChecklistItem(
  input: UpdateChecklistItemInput,
): Promise<RepairChecklistItemRow> {
  const { data, error } = await supabase.rpc("update_repair_checklist_item", {
    p_repair_request_id: input.repairRequestId,
    p_item_key: input.itemKey,
    p_state: input.state,
    p_notes: input.notes ?? null,
    p_expected_version: input.expectedVersion ?? null,
  });
  if (error || !data) {
    throw mapChecklistError(error || new Error("Checklist update returned empty response."));
  }
  return data as RepairChecklistItemRow;
}

export async function addCustomChecklistItem(
  input: AddCustomChecklistItemInput,
): Promise<RepairChecklistItemRow> {
  const label = input.label.trim();
  if (!label) {
    throw new Error("Checklist item label cannot be empty.");
  }
  const { data, error } = await supabase.rpc("add_custom_checklist_item", {
    p_repair_request_id: input.repairRequestId,
    p_category: input.category?.trim() || "General",
    p_label: label,
    p_is_required: input.isRequired ?? true,
  });
  if (error || !data) {
    throw mapChecklistError(error || new Error("Adding checklist item failed."));
  }
  return data as RepairChecklistItemRow;
}
