import { supabase } from "@/integrations/supabase/client";

export interface UpdateProfileInput {
  fullName: string;
  phone?: string | null;
  village?: string | null;
}

export interface UpdateTechnicianWorkshopInput {
  workshopName: string;
  workshopPhone?: string | null;
}

export interface UpdateTechnicianSelfProfileInput {
  workshopName: string;
  phone: string;
  bio?: string | null;
  brands?: string[];
  skills?: string[];
}

/**
 * Updates the authenticated user's own profile record in public.profiles.
 * Enforces strict field whitelist to prevent touching security-sensitive fields (role, is_verified, etc.).
 */
export async function updateProfile(input: UpdateProfileInput): Promise<void> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("Authentication required. Please sign in to update your profile.");
  }

  const { data: sessionData } = await supabase.rpc("get_session_profile");
  const sessionProfile = sessionData && sessionData.length > 0 ? sessionData[0] : null;
  let profileId = sessionProfile?.id;
  if (!profileId) {
    const { data: fallbackRow } = await supabase
      .from("profiles")
      .select("id")
      .or(`auth_user_id.eq.${user.id},id.eq.${user.id}`)
      .maybeSingle();
    profileId = fallbackRow?.id || user.id;
  }

  const trimmedName = input.fullName.trim();
  if (!trimmedName) {
    throw new Error("Full name is required.");
  }

  const updateData: {
    full_name: string;
    phone?: string | null;
    village?: string | null;
    updated_at: string;
  } = {
    full_name: trimmedName,
    updated_at: new Date().toISOString(),
  };

  if (input.phone !== undefined) {
    updateData.phone = input.phone?.trim() || null;
  }

  if (input.village !== undefined) {
    const trimmedVillage = input.village?.trim();
    if (trimmedVillage) {
      updateData.village = trimmedVillage;
    } else {
      // Do not overwrite an existing saved farmer profile location with an empty value
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("village")
        .or(`auth_user_id.eq.${user.id},id.eq.${profileId}`)
        .maybeSingle();

      if (!existingProfile?.village) {
        updateData.village = null;
      }
      // If existingProfile has a saved village, leave it unchanged
    }
  }

  const { error } = await supabase
    .from("profiles")
    .update(updateData)
    .or(`auth_user_id.eq.${user.id},id.eq.${profileId}`);

  if (error) {
    console.error("[TerraByte] Error updating profile:", error);
    throw new Error("Failed to update profile. Please try again.");
  }

  // Dual-write into profile_contacts
  const contactsUpdate = {
    profile_id: profileId,
    phone: (updateData.phone !== undefined ? updateData.phone : sessionProfile?.phone) ?? null,
    village:
      (updateData.village !== undefined ? updateData.village : sessionProfile?.village) ?? null,
    updated_at: updateData.updated_at,
  };

  const { error: contactsError } = await supabase.from("profile_contacts").upsert(contactsUpdate);

  if (contactsError) {
    console.warn("[TerraByte] Warning: Error updating profile_contacts:", contactsError);
  }
}

/**
 * Updates the authenticated technician's workshop details in public.technician_profiles.
 */
export async function updateTechnicianWorkshop(
  input: UpdateTechnicianWorkshopInput,
): Promise<void> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("Authentication required. Please sign in to update workshop details.");
  }

  const trimmedWorkshop = input.workshopName.trim();
  if (!trimmedWorkshop) {
    throw new Error("Workshop name is required.");
  }

  // Resolve technician's profile ID
  const { data: sessionData, error: sessionError } = await supabase.rpc("get_session_profile");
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
    throw new Error("Technician profile record could not be found.");
  }

  const { error } = await supabase
    .from("technician_profiles")
    .update({
      workshop_name: trimmedWorkshop,
      phone: input.workshopPhone?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .or(`profile_id.eq.${profile.id},id.eq.${profile.id}`);

  if (error) {
    console.error("[TerraByte] Error updating workshop details:", error);
    throw new Error("Failed to update workshop details. Please try again.");
  }
}

/**
 * Updates technician self-authored profile fields (workshop_name, phone, bio, brands, skills)
 * via #55 SECURITY DEFINER RPC while keeping governance/rating columns protected.
 */
export async function updateTechnicianSelfProfile(
  input: UpdateTechnicianSelfProfileInput,
): Promise<{
  workshop_name: string;
  phone: string | null;
  bio: string | null;
  brands: string[];
  skills: string[];
}> {
  const workshopName = input.workshopName.trim();
  const phone = input.phone.trim();
  if (!workshopName || workshopName.length < 2) {
    throw new Error("Workshop name must be at least 2 characters.");
  }
  const digits = phone.replace(/[^0-9]/g, "");
  if (digits.length < 10 || digits.length > 15) {
    throw new Error("Valid workshop contact phone (10-15 digits) is required.");
  }

  const { data, error } = await supabase.rpc("update_technician_self_profile", {
    p_workshop_name: workshopName,
    p_phone: phone,
    p_bio: input.bio?.trim() ? input.bio.trim() : null,
    p_brands: input.brands ?? null,
    p_skills: input.skills ?? null,
  });

  if (error) {
    throw new Error(error.message || "Failed to update technician profile.");
  }

  return {
    workshop_name: data.workshop_name,
    phone: data.phone,
    bio: data.bio ?? null,
    brands: data.brands ?? [],
    skills: data.skills ?? [],
  };
}

/**
 * Fetches editable workshop & self-profile details for the signed-in technician.
 */
export async function getTechnicianSelfProfileDetails(): Promise<{
  workshop_name: string;
  phone: string | null;
  bio: string | null;
  brands: string[];
  skills: string[];
} | null> {
  const { data: sessionData } = await supabase.rpc("get_session_profile");
  const profile = sessionData && sessionData.length > 0 ? sessionData[0] : null;
  if (!profile) return null;

  const { data: row, error } = await supabase
    .from("technician_profiles")
    .select("workshop_name, phone, bio, brands, skills")
    .eq("profile_id", profile.id)
    .maybeSingle();

  if (error || !row) return null;
  return {
    workshop_name: row.workshop_name || "",
    phone: row.phone ?? null,
    bio: row.bio ?? null,
    brands: row.brands ?? [],
    skills: row.skills ?? [],
  };
}

/**
 * Fetches technician workshop details for the currently signed-in technician.
 */
export async function getTechnicianWorkshopDetails(): Promise<{
  workshop_name: string;
  phone: string | null;
} | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  // 1. Prefer secure SECURITY DEFINER RPC that enforces owner-only or admin access to workshop phone
  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "get_technician_workshop_profile",
    );

    if (!rpcError && rpcData) {
      const parsed = (typeof rpcData === "string" ? JSON.parse(rpcData) : rpcData) as Record<
        string,
        unknown
      > | null;
      return {
        workshop_name: typeof parsed?.workshop_name === "string" ? parsed.workshop_name : "",
        phone: typeof parsed?.phone === "string" ? parsed.phone : null,
      };
    }
  } catch (rpcErr) {
    console.warn(
      "[TerraByte] Warning: RPC get_technician_workshop_profile failed, falling back:",
      rpcErr,
    );
  }

  // 2. Fallback for environments where RPC is not yet registered
  const { data: sessionData } = await supabase.rpc("get_session_profile");
  let profile = sessionData && sessionData.length > 0 ? sessionData[0] : null;

  if (!profile) {
    const { data: fallbackRow } = await supabase
      .from("profiles")
      .select("id")
      .or(`auth_user_id.eq.${user.id},id.eq.${user.id}`)
      .maybeSingle();
    if (fallbackRow) {
      profile = fallbackRow as unknown as typeof profile;
    }
  }

  if (!profile) return null;

  const { data: tech, error } = await supabase
    .from("technician_profiles")
    .select("workshop_name")
    .or(`profile_id.eq.${profile.id},id.eq.${profile.id}`)
    .maybeSingle();

  if (error) {
    console.warn("[TerraByte] Could not fetch technician workshop details:", error);
    return null;
  }

  return tech ? { workshop_name: tech.workshop_name, phone: null } : null;
}

export type AccountDeletionBlockedCode =
  | "FACILITY_OWNERSHIP_TRANSFER_REQUIRED"
  | "FACILITY_ACTIVE_REPAIRS_EXIST"
  | "FACILITY_UNRELEASED_CUSTODY_EXISTS"
  | "FACILITY_ACTIVE_RESERVATIONS_EXIST"
  | "FACILITY_SOLO_CLOSURE_REQUIRED"
  | "CANNOT_DELETE_FACILITY_OWNER"
  | "ACTIVE_REPAIRS_IN_PROGRESS";

export class AccountDeletionBlockedError extends Error {
  code: AccountDeletionBlockedCode;
  redirectTo?: string;

  constructor(message: string, code: AccountDeletionBlockedCode, redirectTo?: string) {
    super(message);
    this.name = "AccountDeletionBlockedError";
    this.code = code;
    this.redirectTo = redirectTo;
  }
}

/**
 * Permanently deletes or anonymizes the authenticated user's account via the secure RPC.
 * Automatically checks active repair restrictions, demo status, and unlinks/purges credentials.
 */
export async function deleteUserAccount(): Promise<void> {
  const { data, error } = await supabase.rpc("delete_user_account");

  if (error) {
    console.error("[TerraByte] Account deletion error:", error);
    const msg = error.message || "";

    if (msg.includes("FACILITY_OWNERSHIP_TRANSFER_REQUIRED")) {
      throw new AccountDeletionBlockedError(
        "You cannot delete your account while you own a workshop with active teammates. Please transfer ownership or remove active members in Technician Portal before proceeding.",
        "FACILITY_OWNERSHIP_TRANSFER_REQUIRED",
        "/technician",
      );
    }

    if (msg.includes("FACILITY_ACTIVE_REPAIRS_EXIST")) {
      throw new AccountDeletionBlockedError(
        "Cannot delete your account while your workshop facility has active repair requests. Please complete, cancel, or reroute all open repairs before proceeding.",
        "FACILITY_ACTIVE_REPAIRS_EXIST",
        "/technician",
      );
    }

    if (msg.includes("FACILITY_UNRELEASED_CUSTODY_EXISTS")) {
      throw new AccountDeletionBlockedError(
        "Cannot delete your account while your workshop has unreleased equipment custody. Please confirm physical release of all checked-in machinery before proceeding.",
        "FACILITY_UNRELEASED_CUSTODY_EXISTS",
        "/technician",
      );
    }

    if (msg.includes("FACILITY_ACTIVE_RESERVATIONS_EXIST")) {
      throw new AccountDeletionBlockedError(
        "Cannot delete your account while your workshop has active bay reservations. Please release, cancel, or wait for reservations to expire before proceeding.",
        "FACILITY_ACTIVE_RESERVATIONS_EXIST",
        "/technician",
      );
    }

    if (msg.includes("FACILITY_SOLO_CLOSURE_REQUIRED")) {
      throw new AccountDeletionBlockedError(
        "As a workshop facility owner, you must close your workshop before deleting your account. Please visit Technician Portal -> Manage Workshop -> Governance to close your workshop permanently.",
        "FACILITY_SOLO_CLOSURE_REQUIRED",
        "/technician",
      );
    }

    if (
      msg.includes("CANNOT_DELETE_FACILITY_OWNER") ||
      msg.includes("23503") ||
      msg.includes("violates foreign key constraint")
    ) {
      throw new AccountDeletionBlockedError(
        "Cannot delete your account while registered as a workshop facility owner. Please manage or close your workshop in Technician Portal first.",
        "CANNOT_DELETE_FACILITY_OWNER",
        "/technician",
      );
    }

    if (
      msg.includes("active repair requests in progress") ||
      msg.includes("active repair requests or jobs in progress") ||
      msg.includes("ACTIVE_REPAIRS_IN_PROGRESS")
    ) {
      throw new AccountDeletionBlockedError(
        "Cannot delete your account while you have active repair requests or jobs in progress. Please complete or cancel all open repairs before deleting your account.",
        "ACTIVE_REPAIRS_IN_PROGRESS",
      );
    }

    if (msg.includes("assigned to active repair jobs")) {
      throw new AccountDeletionBlockedError(
        "Cannot delete your account while you are assigned to active repair jobs. Please complete or resolve all open jobs before deleting your account.",
        "ACTIVE_REPAIRS_IN_PROGRESS",
      );
    }

    if (msg.includes("Demo evaluation accounts cannot be deleted")) {
      throw new Error("Demo evaluation accounts cannot be deleted.");
    }

    if (msg.includes("administrator accounts cannot be self-deleted")) {
      throw new Error("Service Centre administrator accounts cannot be self-deleted.");
    }

    throw new Error(error.message || "Failed to delete account. Please try again.");
  }

  if (
    data &&
    typeof data === "object" &&
    "success" in data &&
    !(data as { success?: boolean }).success
  ) {
    throw new Error((data as { message?: string }).message || "Failed to delete account.");
  }

  const { clearAllOfflineUserData } = await import("@/lib/offline/read-cache");
  await clearAllOfflineUserData().catch(() => {});
}
