import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { EquipmentType } from "@/lib/services/equipment";

export type PreventiveRuleRow = Database["public"]["Tables"]["preventive_maintenance_rules"]["Row"];
export type VidarbhaAdvisoryRow = Database["public"]["Tables"]["vidarbha_crop_advisories"]["Row"];
export type ExternalMaintenanceLogRow =
  Database["public"]["Tables"]["external_maintenance_logs"]["Row"];
export type PreventiveAlertStateRow =
  Database["public"]["Tables"]["preventive_alert_states"]["Row"];

export type AlertSeverity = "DUE_SOON" | "DUE" | "OVERDUE";
export type VisibleAlertStatus = AlertSeverity | "SNOOZED";
export type VidarbhaSeasonWindow = "PRE_KHARIF" | "MID_SEASON" | "HARVEST_PRE_RABI";

export interface PreventiveAlertWithRule extends PreventiveAlertStateRow {
  rule: Pick<
    PreventiveRuleRow,
    | "id"
    | "rule_code"
    | "maintenance_profile"
    | "i18n_key"
    | "title_en"
    | "action_summary_en"
    | "interval_hours"
    | "max_days_fallback"
    | "due_soon_hours"
    | "due_soon_days"
    | "overdue_grace_hours"
    | "overdue_grace_days"
    | "season_affinity"
  > | null;
}

export interface FleetAlertCountSummary {
  dueCount: number;
  overdueCount: number;
}

export interface EvaluateAlertsResult {
  evaluated_machines: number;
  active_alerts: number;
  notifications_sent: number;
  snoozed_resumed: number;
}

export interface SnoozeAlertResult {
  alert_id: string;
  status: "SNOOZED";
  snoozed_until: string;
}

export interface RecordExternalMaintenanceInput {
  equipmentId: string;
  serviceDate: string;
  meterHours: number;
  workSummary: string;
  ruleId?: string | null;
  providerNote?: string | null;
}

export type ExternalMeterSyncStatus =
  | "ADVANCED_CURRENT_METER"
  | "MATCHED_CURRENT_METER"
  | "HISTORICAL_RETAINED_BELOW_CURRENT"
  | "HISTORICAL_CONFLICT_RETAINED";

export interface RecordExternalMaintenanceResult {
  log_id: string;
  meter_sync_status: ExternalMeterSyncStatus;
  meter_sync_skipped_historical: boolean;
  rule_reset: boolean;
  verification_status: "FARMER_REPORTED_UNVERIFIED";
}

function mapPreventiveRpcError(rawMessage: string): Error {
  if (rawMessage.includes("DECREASE_REQUIRES_ADMIN_CORRECTION")) {
    return new Error(
      "DECREASE_REQUIRES_ADMIN_CORRECTION: Same-day reading is below the current meter. Submit a downward hour correction request instead.",
    );
  }
  if (rawMessage.includes("INVALID_SERVICE_DATE")) {
    return new Error(
      "INVALID_SERVICE_DATE: Service date must be on or before today and not before machine registration or model year.",
    );
  }
  if (rawMessage.includes("INVALID_WORK_SUMMARY")) {
    return new Error("INVALID_WORK_SUMMARY: Work summary must be between 5 and 500 characters.");
  }
  if (rawMessage.includes("INVALID_RULE_TARGET")) {
    return new Error(
      "INVALID_RULE_TARGET: Selected preventive rule is inactive or does not match this machine profile.",
    );
  }
  if (rawMessage.includes("INVALID_HOURS")) {
    return new Error("INVALID_HOURS: Meter hours must be between 0 and 100,000.");
  }
  if (rawMessage.includes("INVALID_SNOOZE_DURATION")) {
    return new Error("INVALID_SNOOZE_DURATION: Snooze duration must be between 1 and 30 days.");
  }
  if (rawMessage.includes("UNAUTHORIZED")) {
    return new Error(
      "UNAUTHORIZED: Only the owning farmer or authorized staff may perform this action.",
    );
  }
  return new Error(rawMessage);
}

/**
 * Mirrors SQL `public.resolve_maintenance_profile(type, maintenance_profile)`
 * so Thresher assets never match Harvester rules on the client selector.
 */
export function resolveMaintenanceProfileClient(
  type: EquipmentType,
  maintenanceProfile?: string | null,
): string {
  return maintenanceProfile === "THRESHER" ? "Thresher" : type;
}

/**
 * Triggers server-authoritative evaluation of active verified preventive rules
 * against current operating hours and dates.
 */
export async function evaluateEquipmentAlerts(
  equipmentId?: string | null,
): Promise<EvaluateAlertsResult> {
  const { data, error } = await supabase.rpc("evaluate_equipment_maintenance_alerts", {
    p_equipment_id: equipmentId ?? null,
  });

  if (error) {
    throw mapPreventiveRpcError(error.message);
  }

  return data as unknown as EvaluateAlertsResult;
}

/**
 * Fetches farmer-visible preventive maintenance alerts for an asset.
 * Strictly excludes internal `'TRACKING'` carryover rows and resolved history.
 */
export async function getEquipmentAlerts(equipmentId: string): Promise<PreventiveAlertWithRule[]> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase
    .from("preventive_alert_states")
    .select(
      `
      id,
      equipment_id,
      farmer_id,
      rule_id,
      status,
      cycle_anchor_hours,
      carried_elapsed_hours,
      cycle_anchor_date,
      anchor_source,
      anchor_service_history_id,
      anchor_external_log_id,
      target_hours,
      target_date,
      snoozed_until,
      snooze_note,
      linked_repair_request_id,
      last_notified_severity,
      last_evaluated_at,
      resolved_at,
      created_at,
      updated_at,
      rule:rule_id(
        id,
        rule_code,
        maintenance_profile,
        i18n_key,
        title_en,
        action_summary_en,
        interval_hours,
        max_days_fallback,
        due_soon_hours,
        due_soon_days,
        overdue_grace_hours,
        overdue_grace_days,
        season_affinity
      )
    `,
    )
    .eq("equipment_id", equipmentId)
    .in("status", ["DUE_SOON", "DUE", "OVERDUE", "SNOOZED"])
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(`Failed to load preventive alerts: ${error.message}`);
  }

  return (data as unknown as PreventiveAlertWithRule[]) ?? [];
}

/**
 * Aggregates compact due and overdue alert counts per equipment ID for fleet cards.
 * Excludes `'TRACKING'`, `'SNOOZED'`, and `'RESOLVED_*'` rows.
 */
export async function getFleetDueAlertCounts(
  equipmentIds: string[],
): Promise<Record<string, FleetAlertCountSummary>> {
  const counts: Record<string, FleetAlertCountSummary> = {};
  if (equipmentIds.length === 0) return counts;

  const { data, error } = await supabase
    .from("preventive_alert_states")
    .select("equipment_id, status")
    .in("equipment_id", equipmentIds)
    .in("status", ["DUE_SOON", "DUE", "OVERDUE"]);

  if (error) {
    throw new Error(`Failed to load fleet alert counts: ${error.message}`);
  }

  for (const row of data ?? []) {
    const existing = counts[row.equipment_id] ?? { dueCount: 0, overdueCount: 0 };
    existing.dueCount += 1;
    if (row.status === "OVERDUE") {
      existing.overdueCount += 1;
    }
    counts[row.equipment_id] = existing;
  }

  return counts;
}

/**
 * Snoozes an active preventive alert for 1..30 days without modifying cycle progress.
 */
export async function snoozeAlert(
  alertId: string,
  snoozeDays = 7,
  reason?: string | null,
): Promise<SnoozeAlertResult> {
  if (!alertId) throw new Error("Alert ID is required.");
  if (!Number.isInteger(snoozeDays) || snoozeDays < 1 || snoozeDays > 30) {
    throw new Error("INVALID_SNOOZE_DURATION: Snooze duration must be between 1 and 30 days.");
  }

  const { data, error } = await supabase.rpc("snooze_preventive_alert", {
    p_alert_id: alertId,
    p_snooze_days: snoozeDays,
    p_reason: reason?.trim() || null,
  });

  if (error) {
    throw mapPreventiveRpcError(error.message);
  }

  return data as unknown as SnoozeAlertResult;
}

/**
 * Fetches verified active preventive rules matching a machine's resolved profile.
 * Returns [] cleanly when M2 rules await OEM/ICAR publication (`M2-D1` Option 1A).
 */
export async function getVerifiedRulesForProfile(
  resolvedProfile: string,
): Promise<PreventiveRuleRow[]> {
  if (!resolvedProfile) return [];

  const { data, error } = await supabase
    .from("preventive_maintenance_rules")
    .select("*")
    .eq("maintenance_profile", resolvedProfile)
    .eq("is_active", true)
    .eq("source_verified", true)
    .order("sort_order", { ascending: true });

  if (error) {
    throw new Error(`Failed to load preventive rules: ${error.message}`);
  }

  return data ?? [];
}

/**
 * Logs a farmer-reported external service record via chronology-protected RPC.
 */
export async function recordExternalMaintenance(
  input: RecordExternalMaintenanceInput,
): Promise<RecordExternalMaintenanceResult> {
  if (!input.equipmentId) throw new Error("Equipment ID is required.");
  if (!input.serviceDate) throw new Error("INVALID_SERVICE_DATE: Service date is required.");

  if (!Number.isInteger(input.meterHours) || input.meterHours < 0 || input.meterHours > 100000) {
    throw new Error("INVALID_HOURS: Meter hours must be a whole number between 0 and 100,000.");
  }

  const trimmedSummary = input.workSummary?.trim() || "";
  if (trimmedSummary.length < 5 || trimmedSummary.length > 500) {
    throw new Error("INVALID_WORK_SUMMARY: Work summary must be between 5 and 500 characters.");
  }

  const { data, error } = await supabase.rpc("record_external_maintenance", {
    p_equipment_id: input.equipmentId,
    p_service_date: input.serviceDate,
    p_meter_hours: input.meterHours,
    p_work_summary: trimmedSummary,
    p_rule_id: input.ruleId ?? null,
    p_provider_note: input.providerNote?.trim() || null,
  });

  if (error) {
    throw mapPreventiveRpcError(error.message);
  }

  return data as unknown as RecordExternalMaintenanceResult;
}

/**
 * Fetches immutable farmer-reported external maintenance history for an asset.
 */
export async function getEquipmentExternalLogs(
  equipmentId: string,
): Promise<ExternalMaintenanceLogRow[]> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase
    .from("external_maintenance_logs")
    .select("*")
    .eq("equipment_id", equipmentId)
    .order("service_date", { ascending: false })
    .order("meter_hours_at_service", { ascending: false });

  if (error) {
    throw new Error(`Failed to load external maintenance logs: ${error.message}`);
  }

  return data ?? [];
}

/**
 * Fetches seasonal and crop-scoped Vidarbha agronomy advisories via server RPC.
 * Never fabricates fallback advisories when no validated rows exist (`M2-D1` Option 1A).
 */
export async function getEquipmentVidarbhaAdvisories(
  equipmentId: string,
  referenceDate?: string,
): Promise<VidarbhaAdvisoryRow[]> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase.rpc(
    "get_equipment_vidarbha_advisories",
    referenceDate
      ? { p_equipment_id: equipmentId, p_reference_date: referenceDate }
      : { p_equipment_id: equipmentId },
  );

  if (error) {
    throw mapPreventiveRpcError(error.message);
  }

  return data ?? [];
}
