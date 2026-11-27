import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

export type PreventiveRuleRow = Database["public"]["Tables"]["preventive_maintenance_rules"]["Row"];
export type VidarbhaAdvisoryRow = Database["public"]["Tables"]["vidarbha_crop_advisories"]["Row"];
export type PreventiveServicePackageRow =
  Database["public"]["Tables"]["preventive_service_packages"]["Row"];
export type ChecklistTemplateRow = Database["public"]["Tables"]["checklist_templates"]["Row"];

export type CatalogItemType = "RULE" | "ADVISORY" | "PACKAGE" | "CHECKLIST_TEMPLATE";
export type MaintenanceProfileType =
  "Tractor" | "Harvester" | "Power Tiller" | "Pump" | "Sprayer" | "Thresher";
export type SeasonAffinityType = "PRE_KHARIF" | "MID_SEASON" | "HARVEST_PRE_RABI" | "ALL_SEASON";
export type SeasonWindowType = "PRE_KHARIF" | "MID_SEASON" | "HARVEST_PRE_RABI";

export interface AdminCatalogSnapshot {
  rules: PreventiveRuleRow[];
  advisories: VidarbhaAdvisoryRow[];
  packages: PreventiveServicePackageRow[];
  checklistTemplates: ChecklistTemplateRow[];
}

function mapCatalogRpcError(rawMessage: string): Error {
  if (rawMessage.includes("CATALOG_ITEM_REFERENCED")) {
    return new Error(
      "This item is linked to active alerts, external logs, packages, or repairs. Deactivate it with the Active toggle instead of deleting.",
    );
  }
  if (
    rawMessage.includes("INVALID_SOURCE_REFERENCE") ||
    rawMessage.includes("INVALID_AGRONOMIC_REFERENCE")
  ) {
    return new Error(
      "A verified OEM or agronomic citation reference (>= 5 characters) is required before verifying or activating.",
    );
  }
  if (rawMessage.includes("UNVERIFIED_CATALOG_ACTIVATION")) {
    return new Error("Source verification must be confirmed before activating a catalog entry.");
  }
  if (rawMessage.includes("PACKAGE_REQUIRES_COVERED_RULES")) {
    return new Error(
      "Select at least one active verified maintenance rule for this service package.",
    );
  }
  if (rawMessage.includes("PACKAGE_CONTAINS_UNVERIFIED_OR_INACTIVE_RULE")) {
    return new Error(
      "Every rule covered by a service package must already be verified and active.",
    );
  }
  if (rawMessage.includes("PACKAGE_RULE_PROFILE_MISMATCH")) {
    return new Error("Covered rules must match the service package equipment maintenance profile.");
  }
  if (rawMessage.includes("INVALID_CHECKLIST_ITEMS")) {
    return new Error(
      "Checklist templates require at least one valid item (key, category, label) before activation.",
    );
  }
  if (rawMessage.includes("duplicate key") || rawMessage.includes("unique")) {
    return new Error("A catalog entry with this code already exists.");
  }
  if (rawMessage.includes("UNAUTHORIZED")) {
    return new Error("Admin or Service Centre authorization is required.");
  }
  return new Error(rawMessage);
}

/**
 * Fetches all active and draft preventive catalog records for Admin /admin/catalog management.
 */
export async function fetchAdminCatalogData(): Promise<AdminCatalogSnapshot> {
  const [rulesRes, advRes, pkgRes, tplRes] = await Promise.all([
    supabase
      .from("preventive_maintenance_rules")
      .select("*")
      .order("maintenance_profile", { ascending: true })
      .order("sort_order", { ascending: true }),
    supabase
      .from("vidarbha_crop_advisories")
      .select("*")
      .order("season_window", { ascending: true })
      .order("priority", { ascending: true }),
    supabase
      .from("preventive_service_packages")
      .select("*")
      .order("maintenance_profile", { ascending: true })
      .order("sort_order", { ascending: true }),
    supabase
      .from("checklist_templates")
      .select("*")
      .order("maintenance_profile", { ascending: true })
      .order("sort_order", { ascending: true }),
  ]);

  if (rulesRes.error) throw new Error(rulesRes.error.message);
  if (advRes.error) throw new Error(advRes.error.message);
  if (pkgRes.error) throw new Error(pkgRes.error.message);
  if (tplRes.error) throw new Error(tplRes.error.message);

  return {
    rules: rulesRes.data ?? [],
    advisories: advRes.data ?? [],
    packages: pkgRes.data ?? [],
    checklistTemplates: tplRes.data ?? [],
  };
}

export async function adminSavePreventiveRule(input: {
  id?: string | null;
  ruleCode: string;
  maintenanceProfile: MaintenanceProfileType;
  i18nKey?: string | null;
  titleEn: string;
  actionSummaryEn: string;
  intervalHours?: number | null;
  maxDaysFallback?: number | null;
  dueSoonHours?: number | null;
  dueSoonDays?: number | null;
  overdueGraceHours?: number | null;
  overdueGraceDays?: number | null;
  seasonAffinity?: SeasonAffinityType;
  sourceReference: string;
  sourceVerified: boolean;
  isActive: boolean;
  sortOrder?: number;
}): Promise<PreventiveRuleRow> {
  const { data, error } = await supabase.rpc("admin_save_preventive_rule", {
    p_id: input.id ?? null,
    p_rule_code: input.ruleCode,
    p_maintenance_profile: input.maintenanceProfile,
    p_i18n_key: input.i18nKey ?? null,
    p_title_en: input.titleEn,
    p_action_summary_en: input.actionSummaryEn,
    p_interval_hours: input.intervalHours ?? null,
    p_max_days_fallback: input.maxDaysFallback ?? null,
    p_due_soon_hours: input.dueSoonHours ?? null,
    p_due_soon_days: input.dueSoonDays ?? null,
    p_overdue_grace_hours: input.overdueGraceHours ?? null,
    p_overdue_grace_days: input.overdueGraceDays ?? null,
    p_season_affinity: input.seasonAffinity ?? "ALL_SEASON",
    p_source_reference: input.sourceReference,
    p_source_verified: input.sourceVerified,
    p_is_active: input.isActive,
    p_sort_order: input.sortOrder ?? 100,
  });

  if (error) throw mapCatalogRpcError(error.message);
  return data;
}

export async function adminSaveVidarbhaAdvisory(input: {
  id?: string | null;
  advisoryCode: string;
  seasonWindow: SeasonWindowType;
  maintenanceProfile: MaintenanceProfileType;
  applicableCrops: string[];
  i18nKey?: string | null;
  titleEn: string;
  summaryEn: string;
  priority?: number;
  agronomicReference: string;
  agronomicValidated: boolean;
  isActive: boolean;
}): Promise<VidarbhaAdvisoryRow> {
  const { data, error } = await supabase.rpc("admin_save_vidarbha_advisory", {
    p_id: input.id ?? null,
    p_advisory_code: input.advisoryCode,
    p_season_window: input.seasonWindow,
    p_maintenance_profile: input.maintenanceProfile,
    p_applicable_crops: input.applicableCrops,
    p_i18n_key: input.i18nKey ?? null,
    p_title_en: input.titleEn,
    p_summary_en: input.summaryEn,
    p_priority: input.priority ?? 10,
    p_agronomic_reference: input.agronomicReference,
    p_agronomic_validated: input.agronomicValidated,
    p_is_active: input.isActive,
  });

  if (error) throw mapCatalogRpcError(error.message);
  return data;
}

export async function adminSavePreventivePackage(input: {
  id?: string | null;
  packageCode: string;
  maintenanceProfile: MaintenanceProfileType;
  ruleId?: string | null;
  coveredRuleIds: string[];
  seasonTag?: SeasonAffinityType;
  i18nKey?: string | null;
  titleEn: string;
  descriptionEn?: string;
  scopeItems: Json;
  checklistTemplate: Json;
  estimatedTurnaroundLabel: string;
  isActive: boolean;
  sortOrder?: number;
}): Promise<PreventiveServicePackageRow> {
  const { data, error } = await supabase.rpc("admin_save_preventive_package", {
    p_id: input.id ?? null,
    p_package_code: input.packageCode,
    p_maintenance_profile: input.maintenanceProfile,
    p_rule_id: input.ruleId ?? null,
    p_covered_rule_ids: input.coveredRuleIds,
    p_season_tag: input.seasonTag ?? "ALL_SEASON",
    p_i18n_key: input.i18nKey ?? null,
    p_title_en: input.titleEn,
    p_description_en: input.descriptionEn ?? "",
    p_scope_items: input.scopeItems,
    p_checklist_template: input.checklistTemplate,
    p_estimated_turnaround_label: input.estimatedTurnaroundLabel,
    p_is_active: input.isActive,
    p_sort_order: input.sortOrder ?? 100,
  });

  if (error) throw mapCatalogRpcError(error.message);
  return data;
}

export async function adminSaveChecklistTemplate(input: {
  id?: string | null;
  templateCode: string;
  maintenanceProfile: MaintenanceProfileType;
  requestType: "BREAKDOWN" | "PREVENTIVE";
  i18nKey?: string | null;
  titleEn: string;
  items: Json;
  sourceReference: string;
  sourceVerified: boolean;
  isActive: boolean;
  sortOrder?: number;
}): Promise<ChecklistTemplateRow> {
  const { data, error } = await supabase.rpc("admin_save_checklist_template", {
    p_id: input.id ?? null,
    p_template_code: input.templateCode,
    p_maintenance_profile: input.maintenanceProfile,
    p_request_type: input.requestType,
    p_i18n_key: input.i18nKey ?? null,
    p_title_en: input.titleEn,
    p_items: input.items,
    p_source_reference: input.sourceReference,
    p_source_verified: input.sourceVerified,
    p_is_active: input.isActive,
    p_sort_order: input.sortOrder ?? 100,
  });

  if (error) throw mapCatalogRpcError(error.message);
  return data;
}

export async function adminDeleteCatalogItem(
  catalogType: CatalogItemType,
  itemId: string,
): Promise<{ deleted: boolean; catalog_type: CatalogItemType; item_id: string }> {
  const { data, error } = await supabase.rpc("admin_delete_catalog_item", {
    p_catalog_type: catalogType,
    p_item_id: itemId,
  });

  if (error) throw mapCatalogRpcError(error.message);
  return data as unknown as { deleted: boolean; catalog_type: CatalogItemType; item_id: string };
}
