import { supabase } from "@/integrations/supabase/client";

export interface AdminFarmerSummary {
  id: string;
  full_name: string;
  phone: string | null;
  village: string | null;
  equipment_count: number;
  archived_equipment_count: number;
  active_repair_count: number;
  total_repair_count: number;
  service_history_count: number;
  created_at: string;
}

export interface AdminFarmerEquipmentItem {
  id: string;
  type: string;
  make: string;
  model: string;
  year: number | null;
  serial_number: string;
  operating_hours: number;
  status: string;
  is_immobile: boolean;
  primary_crop: string | null;
  maintenance_profile: string;
  archived_at: string | null;
  created_at: string;
}

export interface AdminFarmerRepairItem {
  id: string;
  job_number: string;
  equipment_id: string;
  technician_id: string | null;
  technician_name: string | null;
  status: string;
  delivery_mode: string;
  request_type: string;
  location: string;
  created_at: string;
  updated_at: string;
}

export interface AdminFarmerServiceHistoryItem {
  id: string;
  equipment_id: string;
  repair_request_id: string | null;
  service_date: string;
  operating_hours: number;
  service_type: string;
  technician_name: string;
  workshop_name: string;
  total_cost: number;
  invoice_reference: string;
}

export interface AdminFarmerDetail {
  farmer: {
    id: string;
    full_name: string;
    phone: string | null;
    village: string | null;
    created_at: string;
    updated_at: string;
  };
  equipment: AdminFarmerEquipmentItem[];
  repairs: AdminFarmerRepairItem[];
  service_history: AdminFarmerServiceHistoryItem[];
}

/**
 * Lists registered farmers with contact info, equipment counts, and repair metrics
 * without querying or disclosing public.profile_auth_secrets.
 */
export async function fetchAdminFarmers(search?: string): Promise<AdminFarmerSummary[]> {
  const { data, error } = await supabase.rpc("admin_list_farmers", {
    p_search: search?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || "Failed to load farmers directory.");
  }

  return (Array.isArray(data) ? data : []) as unknown as AdminFarmerSummary[];
}

/**
 * Loads full operational details (profile contacts, equipment fleet, repairs, service history)
 * for a single farmer inside the Admin Farmers Directory.
 */
export async function fetchAdminFarmerDetail(farmerId: string): Promise<AdminFarmerDetail> {
  if (!farmerId) throw new Error("Farmer ID is required.");

  const { data, error } = await supabase.rpc("admin_get_farmer_detail", {
    p_farmer_id: farmerId,
  });

  if (error) {
    throw new Error(error.message || "Failed to load farmer details.");
  }

  return data as unknown as AdminFarmerDetail;
}
