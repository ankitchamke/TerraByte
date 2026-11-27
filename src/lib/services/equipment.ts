import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type EquipmentRow = Database["public"]["Tables"]["equipment"]["Row"];
export type EquipmentType = Database["public"]["Enums"]["equipment_type"];
export type EquipmentStatus = Database["public"]["Enums"]["equipment_status"];
export type HourLogRow = Database["public"]["Tables"]["equipment_hour_logs"]["Row"];
export type HourCorrectionRow = Database["public"]["Tables"]["equipment_hour_corrections"]["Row"];

export const PRIMARY_CROPS = [
  "COTTON",
  "SOYBEAN",
  "PADDY",
  "CITRUS",
  "WHEAT_GRAM",
  "MIXED",
] as const;
export type PrimaryCrop = (typeof PRIMARY_CROPS)[number];

export const MAINTENANCE_PROFILES = ["AUTO", "THRESHER"] as const;
export type MaintenanceProfile = (typeof MAINTENANCE_PROFILES)[number];

export type ModerationCategory = "TYPO_REVERSAL" | "METER_REPLACEMENT" | "DISPUTED_READING_FIX";

export interface HourCorrectionWithDetails extends HourCorrectionRow {
  equipment?: Pick<
    EquipmentRow,
    "id" | "make" | "model" | "serial_number" | "operating_hours"
  > | null;
  requester?: { id: string; full_name: string } | null;
}

export interface RecordEquipmentHoursResult {
  log_id: string;
  entry_type: string;
  previous_hours: number;
  recorded_hours: number;
}

export interface RequestHourCorrectionResult {
  correction_id: string;
  status: string;
  current_hours_at_request: number;
  proposed_hours: number;
}

export interface ReviewHourCorrectionResult {
  approved: boolean;
  status?: string;
  stale?: boolean;
  code?: string;
  operating_hours?: number;
}

export interface AdminModerateHoursResult {
  correction_id: string;
  operating_hours: number;
  category: ModerationCategory;
}

export interface CreateEquipmentInput {
  type: EquipmentType;
  make: string;
  model: string;
  year?: number | null;
  serial_number: string;
  operating_hours?: number;
  photo_url?: string | null;
  primary_crop?: PrimaryCrop | null;
  maintenance_profile?: MaintenanceProfile | null;
}

export interface UpdateEquipmentProfileInput {
  photo_url?: string | null;
  primary_crop?: PrimaryCrop | null;
  maintenance_profile?: MaintenanceProfile | null;
}

let cachedProfile: { auth_user_id: string; id: string; role: string; expiresAt: number } | null =
  null;

/**
 * Resolves the authenticated user's profile ID and role.
 * Uses cached profile / active session when available to prevent waterfall latency.
 */
async function getAuthenticatedProfile(): Promise<{ id: string; role: string }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const sessionUser = session?.user;

  if (
    sessionUser &&
    cachedProfile &&
    cachedProfile.auth_user_id === sessionUser.id &&
    Date.now() < cachedProfile.expiresAt
  ) {
    return { id: cachedProfile.id, role: cachedProfile.role };
  }

  const user = sessionUser || (await supabase.auth.getUser()).data.user;

  if (!user) {
    throw new Error("Authentication required: Please sign in to manage equipment.");
  }

  if (
    cachedProfile &&
    cachedProfile.auth_user_id === user.id &&
    Date.now() < cachedProfile.expiresAt
  ) {
    return { id: cachedProfile.id, role: cachedProfile.role };
  }

  const { data: sessionData, error: profileError } = await supabase.rpc("get_session_profile");
  let profile = sessionData && sessionData.length > 0 ? sessionData[0] : null;

  if (!profile) {
    const { data: fallbackRow } = await supabase
      .from("profiles")
      .select("id, role")
      .or(`auth_user_id.eq.${user.id},id.eq.${user.id}`)
      .maybeSingle();

    if (fallbackRow) {
      profile = fallbackRow as unknown as typeof profile;
    }
  }

  if (!profile) {
    throw new Error("User profile not found. Please ensure your profile is initialized.");
  }

  cachedProfile = {
    auth_user_id: user.id,
    id: profile.id,
    role: profile.role,
    expiresAt: Date.now() + 60_000,
  };

  return profile;
}

/**
 * Fetches all agricultural machinery owned by the authenticated farmer.
 * Protected by PostgreSQL RLS: Equipment view policy restricts rows to the caller's profile.
 * Accepts optional farmerId to bypass profile resolution waterfall when already known.
 */
export async function getFarmerEquipment(farmerId?: string): Promise<EquipmentRow[]> {
  const resolvedFarmerId = farmerId || (await getAuthenticatedProfile()).id;

  const { data, error } = await supabase
    .from("equipment")
    .select("*")
    .eq("farmer_id", resolvedFarmerId)
    .is("archived_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Failed to load equipment: ${error.message}`);
  }

  return data ?? [];
}

export interface DeleteFarmerEquipmentResult {
  action: "DELETED" | "ARCHIVED";
  equipment_id: string;
}

/**
 * Safely deletes clean equipment or soft-archives equipment with completed repair/service history (`M7-D2`).
 * Blocks removal if an active repair request exists (`ACTIVE_REPAIR_EXISTS`).
 */
export async function deleteFarmerEquipment(
  equipmentId: string,
): Promise<DeleteFarmerEquipmentResult> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase.rpc("delete_farmer_equipment", {
    p_equipment_id: equipmentId,
  });

  if (error) {
    if (error.message.includes("ACTIVE_REPAIR_EXISTS")) {
      throw new Error(
        "ACTIVE_REPAIR_EXISTS: Complete or cancel open repairs before removing this machine.",
      );
    }
    if (error.message.includes("UNAUTHORIZED")) {
      throw new Error("UNAUTHORIZED: Only the owning farmer may remove this machine.");
    }
    if (error.message.includes("NOT_FOUND")) {
      throw new Error("NOT_FOUND: Equipment record could not be found.");
    }
    throw new Error(error.message);
  }

  return data as unknown as DeleteFarmerEquipmentResult;
}

/**
 * Registers a new piece of equipment for the authenticated farmer.
 * Derives the farmer_id strictly from the authenticated user's profile.
 * Protected by PostgreSQL RLS: Farmers can insert own equipment with check (farmer_id = current_profile_id()).
 */
export async function createEquipment(input: CreateEquipmentInput): Promise<EquipmentRow> {
  const profile = await getAuthenticatedProfile();

  if (profile.role !== "farmer" && profile.role !== "admin") {
    throw new Error("Unauthorized: Only registered farmers can add equipment.");
  }

  // Validate inputs
  const make = input.make.trim();
  const model = input.model.trim();
  const serialNumber = input.serial_number.trim();

  if (!make) throw new Error("Equipment manufacturer (make) is required.");
  if (!model) throw new Error("Equipment model is required.");
  if (!serialNumber) throw new Error("Registration or serial/chassis number is required.");

  if (input.year !== undefined && input.year !== null) {
    if (input.year < 1970 || input.year > 2100) {
      throw new Error("Year must be between 1970 and 2100.");
    }
  }

  if (input.operating_hours !== undefined && input.operating_hours !== null) {
    if (
      !Number.isInteger(input.operating_hours) ||
      input.operating_hours < 0 ||
      input.operating_hours > 100000
    ) {
      throw new Error("Operating hours must be a whole number between 0 and 100,000.");
    }
  }

  if (
    input.primary_crop !== undefined &&
    input.primary_crop !== null &&
    !PRIMARY_CROPS.includes(input.primary_crop)
  ) {
    throw new Error("Invalid primary crop selection.");
  }

  if (
    input.maintenance_profile !== undefined &&
    input.maintenance_profile !== null &&
    !MAINTENANCE_PROFILES.includes(input.maintenance_profile)
  ) {
    throw new Error("Invalid maintenance profile selection.");
  }

  const { data, error } = await supabase
    .from("equipment")
    .insert({
      farmer_id: profile.id,
      type: input.type,
      make,
      model,
      year: input.year ?? null,
      serial_number: serialNumber,
      operating_hours: input.operating_hours ?? 0,
      photo_url: input.photo_url ?? null,
      primary_crop: input.primary_crop ?? null,
      maintenance_profile: input.maintenance_profile ?? "AUTO",
      status: "Operational",
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to register equipment: ${error.message}`);
  }

  return data;
}

/**
 * Fetches a single equipment record by its unique identifier.
 * Protected by PostgreSQL RLS: Only the owning farmer or authorized service staff can read the record.
 */
export async function getEquipmentById(id: string): Promise<EquipmentRow | null> {
  if (!id) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase.from("equipment").select("*").eq("id", id).maybeSingle();

  if (error) {
    throw new Error(`Failed to load equipment details: ${error.message}`);
  }

  return data;
}

/**
 * Updates allowed farmer-editable profile fields on an equipment record.
 * Strictly column-scoped under DAC/RLS to (photo_url, primary_crop, maintenance_profile, updated_at).
 */
export async function updateEquipmentProfile(
  equipmentId: string,
  updates: UpdateEquipmentProfileInput,
): Promise<EquipmentRow> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const profile = await getAuthenticatedProfile();
  if (profile.role !== "farmer") {
    throw new Error("Unauthorized: Only the owning farmer may update machine profile settings.");
  }

  if (
    updates.primary_crop !== undefined &&
    updates.primary_crop !== null &&
    !PRIMARY_CROPS.includes(updates.primary_crop)
  ) {
    throw new Error("Invalid primary crop selection.");
  }

  if (
    updates.maintenance_profile !== undefined &&
    updates.maintenance_profile !== null &&
    !MAINTENANCE_PROFILES.includes(updates.maintenance_profile)
  ) {
    throw new Error("Invalid maintenance profile selection.");
  }

  const payload: {
    photo_url?: string | null;
    primary_crop?: PrimaryCrop | null;
    maintenance_profile?: MaintenanceProfile;
    updated_at: string;
  } = {
    updated_at: new Date().toISOString(),
  };

  if (updates.photo_url !== undefined) {
    payload.photo_url = updates.photo_url;
  }
  if (updates.primary_crop !== undefined) {
    payload.primary_crop = updates.primary_crop;
  }
  if (updates.maintenance_profile !== undefined && updates.maintenance_profile !== null) {
    payload.maintenance_profile = updates.maintenance_profile;
  }

  const { data, error } = await supabase
    .from("equipment")
    .update(payload)
    .eq("id", equipmentId)
    .eq("farmer_id", profile.id)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to update equipment profile: ${error.message}`);
  }
  if (!data) {
    throw new Error("Equipment not found or you do not own this machine.");
  }

  return data;
}

/**
 * Records a monotonic non-decreasing operating-hour reading via server-authoritative RPC.
 * Option A: Only owning farmers or actively assigned technicians (post-acceptance) can log hours.
 * Service Centre admins cannot routinely log operational hours.
 */
export async function recordEquipmentHours(input: {
  equipmentId: string;
  recordedHours: number;
  repairRequestId?: string | null;
  notes?: string | null;
}): Promise<RecordEquipmentHoursResult> {
  if (!input.equipmentId) throw new Error("Equipment ID is required.");

  const profile = await getAuthenticatedProfile();
  if (profile.role !== "farmer" && profile.role !== "technician") {
    throw new Error(
      "Unauthorized: Only owning farmers or assigned technicians can record operating hours.",
    );
  }

  if (
    !Number.isInteger(input.recordedHours) ||
    input.recordedHours < 0 ||
    input.recordedHours > 100000
  ) {
    throw new Error("Recorded hours must be an integer between 0 and 100,000.");
  }

  const { data, error } = await supabase.rpc("record_equipment_hours", {
    p_equipment_id: input.equipmentId,
    p_recorded_hours: input.recordedHours,
    p_repair_request_id: input.repairRequestId ?? null,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as unknown as RecordEquipmentHoursResult;
}

/**
 * Submits a downward operating-hour correction request requiring Admin review.
 */
export async function requestEquipmentHourCorrection(input: {
  equipmentId: string;
  proposedHours: number;
  reason: string;
  repairRequestId?: string | null;
}): Promise<RequestHourCorrectionResult> {
  if (!input.equipmentId) throw new Error("Equipment ID is required.");

  const profile = await getAuthenticatedProfile();
  if (profile.role !== "farmer" && profile.role !== "technician") {
    throw new Error(
      "Unauthorized: Only owning farmers or assigned technicians can request hour corrections.",
    );
  }

  if (
    !Number.isInteger(input.proposedHours) ||
    input.proposedHours < 0 ||
    input.proposedHours > 100000
  ) {
    throw new Error("Proposed hours must be an integer between 0 and 100,000.");
  }

  const trimmedReason = input.reason?.trim() || "";
  if (trimmedReason.length < 10 || trimmedReason.length > 500) {
    throw new Error("Correction reason must be between 10 and 500 characters.");
  }

  const { data, error } = await supabase.rpc("request_equipment_hour_correction", {
    p_equipment_id: input.equipmentId,
    p_proposed_hours: input.proposedHours,
    p_reason: trimmedReason,
    p_repair_request_id: input.repairRequestId ?? null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as unknown as RequestHourCorrectionResult;
}

/**
 * Reviews (approves or rejects) a pending downward hour correction request.
 * Admin-only governance action backed by canonical lock-order RPC.
 */
export async function reviewEquipmentHourCorrection(input: {
  correctionId: string;
  decision: "APPROVED" | "REJECTED";
  reviewNote?: string | null;
}): Promise<ReviewHourCorrectionResult> {
  if (!input.correctionId) throw new Error("Correction ID is required.");

  const profile = await getAuthenticatedProfile();
  if (profile.role !== "admin" && profile.role !== "service_centre") {
    throw new Error(
      "Unauthorized: Only Service Centre administrators can review hour corrections.",
    );
  }

  const { data, error } = await supabase.rpc("review_equipment_hour_correction", {
    p_correction_id: input.correctionId,
    p_decision: input.decision,
    p_review_note: input.reviewNote?.trim() || null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as unknown as ReviewHourCorrectionResult;
}

/**
 * Executes an audited administrative meter moderation (typo reversal, meter replacement, disputed reading fix).
 */
export async function adminModerateEquipmentHours(input: {
  equipmentId: string;
  moderatedHours: number;
  category: ModerationCategory;
  reason: string;
  evidenceReference?: string | null;
}): Promise<AdminModerateHoursResult> {
  if (!input.equipmentId) throw new Error("Equipment ID is required.");

  const profile = await getAuthenticatedProfile();
  if (profile.role !== "admin" && profile.role !== "service_centre") {
    throw new Error(
      "Unauthorized: Only Service Centre administrators may execute meter moderation.",
    );
  }

  if (
    !Number.isInteger(input.moderatedHours) ||
    input.moderatedHours < 0 ||
    input.moderatedHours > 100000
  ) {
    throw new Error("Moderated hours must be an integer between 0 and 100,000.");
  }

  const trimmedReason = input.reason?.trim() || "";
  if (trimmedReason.length < 15 || trimmedReason.length > 500) {
    throw new Error("Moderation reason must be between 15 and 500 characters.");
  }

  const trimmedEvidence = input.evidenceReference?.trim() || "";
  if (input.category === "METER_REPLACEMENT" && trimmedEvidence.length < 5) {
    throw new Error(
      "Evidence reference (at least 5 characters) is required for meter replacement.",
    );
  }

  const { data, error } = await supabase.rpc("admin_moderate_equipment_hours", {
    p_equipment_id: input.equipmentId,
    p_moderated_hours: input.moderatedHours,
    p_moderation_category: input.category,
    p_reason: trimmedReason,
    p_evidence_reference: trimmedEvidence || null,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as unknown as AdminModerateHoursResult;
}

/**
 * Fetches immutable operating-hour ledger entries for a piece of equipment.
 */
export async function getEquipmentHourLogs(equipmentId: string): Promise<HourLogRow[]> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase
    .from("equipment_hour_logs")
    .select("*")
    .eq("equipment_id", equipmentId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Failed to load operating-hour history: ${error.message}`);
  }

  return data ?? [];
}

/**
 * Fetches hour correction requests associated with a piece of equipment.
 */
export async function getEquipmentHourCorrections(
  equipmentId: string,
): Promise<HourCorrectionRow[]> {
  if (!equipmentId) throw new Error("Equipment ID is required.");

  const { data, error } = await supabase
    .from("equipment_hour_corrections")
    .select("*")
    .eq("equipment_id", equipmentId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Failed to load hour correction requests: ${error.message}`);
  }

  return data ?? [];
}

/**
 * Fetches all pending downward hour correction requests for Service Centre Admin governance review.
 */
export async function getPendingHourCorrectionsAdmin(): Promise<HourCorrectionWithDetails[]> {
  const profile = await getAuthenticatedProfile();
  if (profile.role !== "admin" && profile.role !== "service_centre") {
    throw new Error("Unauthorized: Only administrators can view pending correction requests.");
  }

  const { data, error } = await supabase
    .from("equipment_hour_corrections")
    .select(
      "*, equipment:equipment_id(id, make, model, serial_number, operating_hours), requester:requested_by(id, full_name)",
    )
    .eq("status", "PENDING")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Failed to load pending hour corrections: ${error.message}`);
  }

  return (data as unknown as HourCorrectionWithDetails[]) ?? [];
}

/**
 * Fetches fleet equipment records for Admin meter moderation selection.
 */
export async function getAllEquipmentForAdminModeration(): Promise<EquipmentRow[]> {
  const profile = await getAuthenticatedProfile();
  if (profile.role !== "admin" && profile.role !== "service_centre") {
    throw new Error("Unauthorized: Only administrators can view fleet equipment.");
  }

  const { data, error } = await supabase
    .from("equipment")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(200);

  if (error) {
    throw new Error(`Failed to load equipment fleet: ${error.message}`);
  }

  return data ?? [];
}
