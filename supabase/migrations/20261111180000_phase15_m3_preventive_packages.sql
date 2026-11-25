-- ==============================================================================
-- TerraByte Phase 15 -- Milestone M3: Curated Preventive Service Packages & 1-Click Booking
-- Migration: 20261111180000_phase15_m3_preventive_packages.sql (#52)
--
-- Approved Decisions: M3-D1 (Option 1A), M3-D2 (Option 2A), M3-D3 (Task 4), D6, D10, B1, B3
-- Scope:
--   1. Statement-0 read-only PG17 ownership/privilege preflight (42501 fail-closed).
--   2. Create public.preventive_service_packages (29 -> 30 total public tables;
--      OWNER TO postgres, #03 pg_default_acl override, RLS SELECT authenticated,
--      is_active DEFAULT false, zero guaranteed prices, 0 pre-seeded package rows)
--      + BEFORE INSERT OR UPDATE trigger fn_validate_preventive_package().
--   3. Extend public.repair_requests (preserving excluded19Tables table owner):
--      - request_type ('BREAKDOWN' | 'PREVENTIVE'), preventive_package_id, preventive_alert_id
--      - chk_repair_request_type_package_consistency CHECK constraint
--      - REVOKE UPDATE (request_type, preventive_package_id, preventive_alert_id)
--      - guard_repair_request_preventive_columns() BEFORE INSERT OR UPDATE trigger (M3-D2)
--   4. book_preventive_service_package() RPC (OWNER TO postgres, SECURITY DEFINER,
--      canonical lock order, server-derived is_immobile lock, 24h bay hold + rollback).
--   5. fn_unlink_cancelled_preventive_alert() trigger + forward updates for:
--      release_cancelled_workshop_equipment() (B3 canonical lock + OWNER TO postgres),
--      submit_workshop_dropoff_repair(), cancel_repair_request(),
--      approve_repair_cancellation(), reset_demo_data(), and delete_user_account().
--
-- Immutable Migrations Preserved (Zero edits): #47, #48, #49, #50, #51.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. STATEMENT-0 READ-ONLY PG17 OWNERSHIP & PRIVILEGE PREFLIGHT
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_role TEXT := CURRENT_USER;
  v_role_is_super BOOLEAN := FALSE;
  v_owner TEXT;
  v_tbl TEXT;
  v_routine RECORD;
  v_aligned_tables TEXT[] := ARRAY[
    'equipment',
    'service_history',
    'technician_profiles',
    'technician_reviews',
    'equipment_hour_logs',
    'equipment_hour_corrections',
    'preventive_maintenance_rules',
    'vidarbha_crop_advisories',
    'external_maintenance_logs',
    'preventive_alert_states'
  ];
  v_required_tables TEXT[] := ARRAY[
    'equipment',
    'repair_requests',
    'repair_facilities',
    'facility_bay_reservations',
    'service_history',
    'profiles',
    'notifications',
    'preventive_maintenance_rules',
    'external_maintenance_logs',
    'preventive_alert_states'
  ];
  v_expected_routines TEXT[] := ARRAY[
    'resolve_maintenance_profile',
    'evaluate_equipment_maintenance_alerts',
    'fn_resolve_preventive_alerts_on_service_history',
    'reserve_workshop_bay',
    'submit_workshop_dropoff_repair',
    'cancel_repair_request',
    'approve_repair_cancellation',
    'release_cancelled_workshop_equipment',
    'fn_sync_equipment_immobility',
    'reset_demo_data',
    'delete_user_account'
  ];
  v_found_count INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') THEN
    RAISE EXCEPTION 'M3 Preflight: Required schema public does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth') THEN
    RAISE EXCEPTION 'M3 Preflight: Required schema auth does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    RAISE EXCEPTION 'M3 Preflight: Target role postgres does not exist.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE) INTO v_role_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = v_role;

  IF v_role NOT IN ('postgres', 'supabase_admin') OR (v_role = 'supabase_admin' AND NOT v_role_is_super) THEN
    RAISE EXCEPTION 'M3 Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF pg_catalog.to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'M3 Preflight: Required relation public.% does not exist.', v_tbl
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  SELECT pg_catalog.count(DISTINCT p.proname) INTO v_found_count
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = ANY(v_expected_routines);

  IF v_found_count < pg_catalog.cardinality(v_expected_routines) THEN
    RAISE EXCEPTION 'M3 Preflight: Missing required M1/M2/Ph14 routines (found % of %).',
      v_found_count, pg_catalog.cardinality(v_expected_routines)
      USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(v_role_is_super, FALSE) THEN
    FOR v_owner IN
      SELECT tableowner
      FROM pg_catalog.pg_tables
      WHERE schemaname = 'public'
        AND (tablename = ANY(v_aligned_tables) OR tablename = ANY(v_required_tables))
    LOOP
      IF v_owner <> 'postgres' THEN
        RAISE EXCEPTION 'M3 Preflight: Tableowner is %, expected postgres', v_owner
          USING ERRCODE = '42501';
      END IF;
    END LOOP;

    FOR v_routine IN
      SELECT p.proname, r.rolname AS routine_owner
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
      WHERE n.nspname = 'public'
        AND p.proname = ANY(v_expected_routines)
    LOOP
      IF v_routine.routine_owner <> 'postgres' THEN
        RAISE EXCEPTION 'M3 Preflight: Routine public.% owner is %, expected postgres',
          v_routine.proname, v_routine.routine_owner
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. CREATE public.preventive_service_packages (29 -> 30 TABLES; D6, M2-D1, Gap 8)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.preventive_service_packages (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  package_code TEXT UNIQUE NOT NULL,
  maintenance_profile TEXT NOT NULL CHECK (
    maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher')
  ),
  rule_id UUID REFERENCES public.preventive_maintenance_rules(id) ON DELETE SET NULL,
  covered_rule_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
  season_tag TEXT CHECK (
    season_tag IS NULL OR season_tag IN ('PRE_KHARIF', 'MID_SEASON', 'HARVEST_PRE_RABI', 'ALL_SEASON')
  ),
  i18n_key TEXT NOT NULL,
  title_en TEXT NOT NULL,
  description_en TEXT NOT NULL DEFAULT '',
  scope_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  checklist_template JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_turnaround_label TEXT NOT NULL,
  requires_quote BOOLEAN NOT NULL DEFAULT TRUE CHECK (requires_quote = TRUE),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_pm_pkg_scope_array CHECK (pg_catalog.jsonb_typeof(scope_items) = 'array'),
  CONSTRAINT chk_pm_pkg_checklist_array CHECK (pg_catalog.jsonb_typeof(checklist_template) = 'array')
);

ALTER TABLE public.preventive_service_packages OWNER TO postgres;
REVOKE ALL ON TABLE public.preventive_service_packages FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.preventive_service_packages TO authenticated;
ALTER TABLE public.preventive_service_packages ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_pm_packages_profile_active
  ON public.preventive_service_packages(maintenance_profile, sort_order)
  WHERE is_active = TRUE;

DROP POLICY IF EXISTS "Preventive packages view policy" ON public.preventive_service_packages;
CREATE POLICY "Preventive packages view policy"
  ON public.preventive_service_packages FOR SELECT
  TO authenticated
  USING (
    is_active = TRUE
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- 1b. Package Governance Validation Trigger (SECURITY DEFINER, OWNER TO postgres)
-- Rejects empty, missing, inactive, unverified, or profile-mismatched covered_rule_ids
-- even on inactive inserts/updates, ensuring M2-D1 / D6 source integrity.
CREATE OR REPLACE FUNCTION public.fn_validate_preventive_package()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rule_id UUID;
  v_rule RECORD;
BEGIN
  IF NEW.covered_rule_ids IS NULL OR COALESCE(pg_catalog.cardinality(NEW.covered_rule_ids), 0) = 0 THEN
    RAISE EXCEPTION 'PACKAGE_REQUIRES_COVERED_RULES: preventive_service_packages requires non-empty covered_rule_ids.'
      USING ERRCODE = '23514';
  END IF;

  FOREACH v_rule_id IN ARRAY NEW.covered_rule_ids LOOP
    IF v_rule_id IS NULL THEN
      RAISE EXCEPTION 'PACKAGE_RULE_NOT_FOUND: covered_rule_ids cannot contain NULL elements.'
        USING ERRCODE = '23514';
    END IF;

    SELECT id, maintenance_profile, is_active, source_verified
    INTO v_rule
    FROM public.preventive_maintenance_rules
    WHERE id = v_rule_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PACKAGE_RULE_NOT_FOUND: Referenced rule % does not exist.', v_rule_id
        USING ERRCODE = '23514';
    END IF;

    IF v_rule.maintenance_profile IS DISTINCT FROM NEW.maintenance_profile THEN
      RAISE EXCEPTION 'PACKAGE_RULE_PROFILE_MISMATCH: Rule % (%) does not match package maintenance_profile (%).',
        v_rule_id, v_rule.maintenance_profile, NEW.maintenance_profile
        USING ERRCODE = '23514';
    END IF;

    IF v_rule.source_verified IS NOT TRUE OR v_rule.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'PACKAGE_CONTAINS_UNVERIFIED_OR_INACTIVE_RULE: Rule % must have is_active = TRUE and source_verified = TRUE.',
        v_rule_id
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  IF NEW.rule_id IS NOT NULL AND NOT (NEW.rule_id = ANY(NEW.covered_rule_ids)) THEN
    RAISE EXCEPTION 'PACKAGE_PRIMARY_RULE_NOT_COVERED: Primary rule_id % must belong to covered_rule_ids.',
      NEW.rule_id
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := pg_catalog.now();
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.fn_validate_preventive_package() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_validate_preventive_package() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_validate_preventive_package ON public.preventive_service_packages;
CREATE TRIGGER trg_validate_preventive_package
BEFORE INSERT OR UPDATE ON public.preventive_service_packages
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_preventive_package();

-- ------------------------------------------------------------------------------
-- 2. EXTEND public.repair_requests + COLUMN DAC + M3-D2 SPOOFING GUARD
--    (Preserves excluded19Tables table ownership untouched)
-- ------------------------------------------------------------------------------
ALTER TABLE public.repair_requests
  ADD COLUMN IF NOT EXISTS request_type TEXT NOT NULL DEFAULT 'BREAKDOWN',
  ADD COLUMN IF NOT EXISTS preventive_package_id UUID REFERENCES public.preventive_service_packages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS preventive_alert_id UUID REFERENCES public.preventive_alert_states(id) ON DELETE SET NULL;

ALTER TABLE public.repair_requests
  DROP CONSTRAINT IF EXISTS repair_requests_request_type_check,
  ADD CONSTRAINT repair_requests_request_type_check
    CHECK (request_type IN ('BREAKDOWN', 'PREVENTIVE'));

ALTER TABLE public.repair_requests
  DROP CONSTRAINT IF EXISTS chk_repair_request_type_package_consistency,
  ADD CONSTRAINT chk_repair_request_type_package_consistency
    CHECK (
      (request_type = 'BREAKDOWN' AND preventive_package_id IS NULL AND preventive_alert_id IS NULL)
      OR (request_type = 'PREVENTIVE' AND preventive_package_id IS NOT NULL)
    );

CREATE INDEX IF NOT EXISTS idx_repair_requests_request_type
  ON public.repair_requests(equipment_id, request_type)
  WHERE status NOT IN ('COMPLETED', 'CANCELLED');

CREATE INDEX IF NOT EXISTS idx_repair_requests_preventive_pkg
  ON public.repair_requests(preventive_package_id)
  WHERE preventive_package_id IS NOT NULL;

REVOKE UPDATE (request_type, preventive_package_id, preventive_alert_id)
  ON TABLE public.repair_requests FROM authenticated, anon;

-- M3-D2 Option 2A: Guard BEFORE INSERT OR UPDATE on preventive columns while
-- leaving legitimate BREAKDOWN direct inserts 100% compatible.
CREATE OR REPLACE FUNCTION public.guard_repair_request_preventive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_repair_op TEXT := NULLIF(pg_catalog.current_setting('terrabyte.repair_op', true), '');
  v_eq_op TEXT := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_teardown TEXT := pg_catalog.current_setting('terrabyte.allow_governed_teardown', true);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.request_type = 'PREVENTIVE'
       OR NEW.preventive_package_id IS NOT NULL
       OR NEW.preventive_alert_id IS NOT NULL THEN
      IF CURRENT_USER <> 'postgres' OR v_repair_op IS DISTINCT FROM 'book_preventive' THEN
        RAISE EXCEPTION 'DIRECT_PREVENTIVE_INSERT_DISALLOWED: Preventive bookings must use public.book_preventive_service_package().'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.request_type IS DISTINCT FROM OLD.request_type
     OR NEW.preventive_package_id IS DISTINCT FROM OLD.preventive_package_id
     OR NEW.preventive_alert_id IS DISTINCT FROM OLD.preventive_alert_id THEN
    IF CURRENT_USER <> 'postgres' OR (
      v_repair_op IS DISTINCT FROM 'book_preventive'
      AND NOT (v_eq_op = 'governed_teardown' AND v_teardown = 'on')
    ) THEN
      RAISE EXCEPTION 'DIRECT_PREVENTIVE_UPDATE_DISALLOWED: Preventive repair metadata cannot be modified directly.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_repair_request_preventive_columns() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_repair_request_preventive_columns() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_repair_request_preventive_columns ON public.repair_requests;
CREATE TRIGGER trg_guard_repair_request_preventive_columns
BEFORE INSERT OR UPDATE ON public.repair_requests
FOR EACH ROW EXECUTE FUNCTION public.guard_repair_request_preventive_columns();

-- ------------------------------------------------------------------------------
-- 3. PREVENTIVE ALERT UNLINK TRIGGER (fn_unlink_cancelled_preventive_alert)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_unlink_cancelled_preventive_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'CANCELLED'::public.repair_status
     AND OLD.status IS DISTINCT FROM 'CANCELLED'::public.repair_status
     AND NEW.request_type = 'PREVENTIVE' THEN
    UPDATE public.preventive_alert_states
    SET linked_repair_request_id = NULL,
        updated_at = pg_catalog.now()
    WHERE linked_repair_request_id = NEW.id;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.fn_unlink_cancelled_preventive_alert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_unlink_cancelled_preventive_alert() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_unlink_cancelled_preventive_alert ON public.repair_requests;
CREATE TRIGGER trg_unlink_cancelled_preventive_alert
AFTER UPDATE OF status ON public.repair_requests
FOR EACH ROW EXECUTE FUNCTION public.fn_unlink_cancelled_preventive_alert();

-- ------------------------------------------------------------------------------
-- 4. IMMEDIATE 1-CLICK PREVENTIVE PACKAGE BOOKING RPC (D6, D10, B1, B3)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.book_preventive_service_package(
  p_equipment_id UUID,
  p_package_id UUID,
  p_delivery_mode TEXT,
  p_facility_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_preventive_alert_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_eq RECORD;
  v_farmer RECORD;
  v_pkg RECORD;
  v_facility RECORD;
  v_alert RECORD;
  v_rule_id UUID;
  v_rule RECORD;
  v_resolved_profile TEXT;
  v_derived_immobile BOOLEAN := FALSE;
  v_location TEXT;
  v_job_number TEXT;
  v_repair_id UUID;
  v_reservation_res JSONB := NULL;
  v_linked_alert_count INTEGER := 0;
  v_prev_eq_op TEXT;
  v_prev_rep_op TEXT;
  v_clean_notes TEXT := COALESCE(NULLIF(pg_catalog.btrim(p_notes), ''), '');
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('farmer', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only owning farmers or Service Centre admins may book preventive packages.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL OR p_package_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID and Package ID are required.'
      USING ERRCODE = '22000';
  END IF;

  IF p_delivery_mode IS NULL OR p_delivery_mode NOT IN ('DOORSTEP', 'WORKSHOP_DROPOFF') THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_MODE: Delivery mode must be DOORSTEP or WORKSHOP_DROPOFF.'
      USING ERRCODE = '22000';
  END IF;

  IF p_delivery_mode = 'DOORSTEP' AND p_facility_id IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Facility ID cannot be provided when delivery mode is DOORSTEP.'
      USING ERRCODE = '22000';
  END IF;

  IF p_delivery_mode = 'WORKSHOP_DROPOFF' AND p_facility_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Facility ID is required for WORKSHOP_DROPOFF preventive bookings.'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 1: equipment FOR UPDATE
  SELECT id, farmer_id, type, make, model, maintenance_profile, status, is_immobile
  INTO v_eq
  FROM public.equipment
  WHERE id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment does not exist.' USING ERRCODE = '02000';
  END IF;

  IF v_caller_role = 'farmer' AND v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Equipment does not belong to authenticated farmer.'
      USING ERRCODE = '42501';
  END IF;

  IF v_eq.status NOT IN ('Operational'::public.equipment_status, 'Needs Attention'::public.equipment_status) THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment must be Operational or Needs Attention before booking (current: %).',
      v_eq.status
      USING ERRCODE = '22000';
  END IF;

  PERFORM 1
  FROM public.repair_requests
  WHERE equipment_id = p_equipment_id
    AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status);

  IF FOUND THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment already has an active non-terminal repair request.'
      USING ERRCODE = '22000';
  END IF;

  -- Server-derived immobility (cannot be spoofed or overridden by client params)
  v_derived_immobile := COALESCE(v_eq.is_immobile, FALSE) OR EXISTS (
    SELECT 1
    FROM public.repair_requests r
    WHERE r.equipment_id = p_equipment_id
      AND r.is_immobile IS TRUE
      AND r.status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  );

  IF v_derived_immobile IS TRUE AND p_delivery_mode = 'WORKSHOP_DROPOFF' THEN
    RAISE EXCEPTION 'IMMOBILE_EQUIPMENT_DOORSTEP_ONLY: Immobile machinery cannot use Workshop Drop-Off mode. Mode locked to DOORSTEP.'
      USING ERRCODE = '22000';
  END IF;

  -- Validate curated package & covered rules
  SELECT * INTO v_pkg
  FROM public.preventive_service_packages
  WHERE id = p_package_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Preventive service package does not exist.' USING ERRCODE = '02000';
  END IF;

  IF v_pkg.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'PACKAGE_INACTIVE: Selected preventive service package is inactive.'
      USING ERRCODE = '22000';
  END IF;

  v_resolved_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);
  IF v_pkg.maintenance_profile IS DISTINCT FROM v_resolved_profile THEN
    RAISE EXCEPTION 'PROFILE_MISMATCH: Package profile (%) does not match machine resolved profile (%).',
      v_pkg.maintenance_profile, v_resolved_profile
      USING ERRCODE = '22000';
  END IF;

  IF v_pkg.covered_rule_ids IS NULL OR COALESCE(pg_catalog.cardinality(v_pkg.covered_rule_ids), 0) = 0 THEN
    RAISE EXCEPTION 'PACKAGE_UNVERIFIED: Preventive package has no covered maintenance rules.'
      USING ERRCODE = '22000';
  END IF;

  FOREACH v_rule_id IN ARRAY v_pkg.covered_rule_ids LOOP
    SELECT id, maintenance_profile, is_active, source_verified
    INTO v_rule
    FROM public.preventive_maintenance_rules
    WHERE id = v_rule_id;

    IF NOT FOUND
       OR v_rule.is_active IS NOT TRUE
       OR v_rule.source_verified IS NOT TRUE
       OR v_rule.maintenance_profile IS DISTINCT FROM v_resolved_profile THEN
      RAISE EXCEPTION 'PACKAGE_UNVERIFIED: Covered rule % is inactive, unverified, or mismatched for %.',
        v_rule_id, v_resolved_profile
        USING ERRCODE = '22000';
    END IF;
  END LOOP;

  IF p_preventive_alert_id IS NOT NULL THEN
    SELECT id, equipment_id, rule_id, status
    INTO v_alert
    FROM public.preventive_alert_states
    WHERE id = p_preventive_alert_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_alert.equipment_id IS DISTINCT FROM p_equipment_id
       OR NOT (v_alert.rule_id = ANY(v_pkg.covered_rule_ids))
       OR v_alert.status NOT IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED') THEN
      RAISE EXCEPTION 'INVALID_ALERT_LINK: Referenced alert is invalid, closed, or not covered by package %.',
        v_pkg.package_code
        USING ERRCODE = '22000';
    END IF;
  END IF;

  v_location := NULL;

  -- Canonical Lock Order Step 2: repair_facilities FOR UPDATE (for WORKSHOP_DROPOFF)
  IF p_delivery_mode = 'WORKSHOP_DROPOFF' THEN
    SELECT id, name, village, tahsil, max_equipment_capacity, is_active, drop_off_approved
    INTO v_facility
    FROM public.repair_facilities
    WHERE id = p_facility_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Selected workshop facility does not exist.' USING ERRCODE = '02000';
    END IF;

    IF NOT (v_facility.is_active AND v_facility.drop_off_approved) THEN
      RAISE EXCEPTION 'FACILITY_UNAVAILABLE: Facility is inactive or not approved for drop-offs.'
        USING ERRCODE = '22000';
    END IF;

    v_location := NULLIF(
      pg_catalog.concat_ws(', ', NULLIF(pg_catalog.btrim(v_facility.village), ''), NULLIF(pg_catalog.btrim(v_facility.tahsil), '')),
      ''
    );
  END IF;

  SELECT id, village INTO v_farmer
  FROM public.profiles
  WHERE id = v_eq.farmer_id;

  v_location := COALESCE(
    v_location,
    NULLIF(pg_catalog.btrim(v_farmer.village), ''),
    'Nagpur District'
  );

  FOR i IN 1..8 LOOP
    v_job_number := 'TB-' || pg_catalog.lpad(pg_catalog.floor(pg_catalog.random() * 9000 + 1000)::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.repair_requests WHERE job_number = v_job_number);
  END LOOP;

  -- Transition equipment.status -> 'In Repair' inside scoped lifecycle_status subblock
  v_prev_eq_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
    UPDATE public.equipment
    SET status = 'In Repair'::public.equipment_status,
        updated_at = pg_catalog.now()
    WHERE id = p_equipment_id;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_eq_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_eq_op, ''), true);
    RAISE;
  END;

  -- Canonical Lock Order Step 3: Insert preventive repair_requests inside scoped book_preventive subblock
  v_prev_rep_op := NULLIF(pg_catalog.current_setting('terrabyte.repair_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.repair_op', 'book_preventive', true);
    INSERT INTO public.repair_requests (
      job_number, equipment_id, farmer_id, status, is_testing,
      request_type, preventive_package_id, preventive_alert_id,
      symptoms, description, photos, location, assessment,
      delivery_mode, is_immobile, facility_id, status_since
    ) VALUES (
      v_job_number,
      p_equipment_id,
      v_eq.farmer_id,
      'REQUESTED'::public.repair_status,
      FALSE,
      'PREVENTIVE',
      p_package_id,
      p_preventive_alert_id,
      ARRAY[v_pkg.title_en],
      CASE
        WHEN v_clean_notes <> '' THEN v_pkg.package_code || ': ' || v_clean_notes
        ELSE v_pkg.package_code || ': ' || COALESCE(NULLIF(pg_catalog.btrim(v_pkg.description_en), ''), v_pkg.title_en)
      END,
      '{}'::TEXT[],
      v_location,
      pg_catalog.jsonb_build_object(
        'source', 'PREVENTIVE_PACKAGE',
        'package_code', v_pkg.package_code,
        'maintenance_profile', v_pkg.maintenance_profile
      ),
      p_delivery_mode,
      v_derived_immobile,
      CASE WHEN p_delivery_mode = 'WORKSHOP_DROPOFF' THEN p_facility_id ELSE NULL END,
      pg_catalog.now()
    ) RETURNING id INTO v_repair_id;
    PERFORM pg_catalog.set_config('terrabyte.repair_op', COALESCE(v_prev_rep_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.repair_op', COALESCE(v_prev_rep_op, ''), true);
    RAISE;
  END;

  -- Canonical Lock Order Step 4: Bay reservation (24h immediate hold) for WORKSHOP_DROPOFF
  IF p_delivery_mode = 'WORKSHOP_DROPOFF' THEN
    v_reservation_res := public.reserve_workshop_bay(v_repair_id, p_facility_id, INTERVAL '24 hours');
    IF v_reservation_res IS NULL OR (v_reservation_res->>'success')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'BAY_RESERVATION_FAILED: %',
        COALESCE(v_reservation_res->>'message', 'Workshop bay reservation failed.')
        USING ERRCODE = '22000';
    END IF;
  END IF;

  -- Link matching open preventive alerts without resolving them prematurely
  WITH locked_alerts AS (
    SELECT pas.id
    FROM public.preventive_alert_states pas
    WHERE pas.equipment_id = p_equipment_id
      AND pas.rule_id = ANY(v_pkg.covered_rule_ids)
      AND pas.status IN ('DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
    ORDER BY pas.id ASC
    FOR UPDATE
  ),
  upd AS (
    UPDATE public.preventive_alert_states pas
    SET linked_repair_request_id = v_repair_id,
        updated_at = pg_catalog.now()
    FROM locked_alerts la
    WHERE pas.id = la.id
    RETURNING pas.id
  )
  SELECT pg_catalog.count(*)::INTEGER INTO v_linked_alert_count FROM upd;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    v_repair_id,
    'REQUESTED',
    'Preventive service package booked (' || v_pkg.package_code || '): ' || v_pkg.title_en,
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  INSERT INTO public.notifications (
    recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
  ) VALUES (
    'admin'::public.user_role,
    NULL,
    'New preventive service booking (' || v_job_number || ') for ' || v_eq.make || ' ' || v_eq.model || ' (' || v_pkg.title_en || ').',
    '/admin/repair/' || v_repair_id::text,
    FALSE,
    pg_catalog.now()
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'repair_id', v_repair_id,
    'job_number', v_job_number,
    'request_type', 'PREVENTIVE',
    'preventive_package_id', p_package_id,
    'preventive_alert_id', p_preventive_alert_id,
    'delivery_mode', p_delivery_mode,
    'linked_alerts', v_linked_alert_count,
    'reservation', v_reservation_res
  );
END;
$$;

ALTER FUNCTION public.book_preventive_service_package(UUID, UUID, TEXT, UUID, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.book_preventive_service_package(UUID, UUID, TEXT, UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_preventive_service_package(UUID, UUID, TEXT, UUID, TEXT, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. FORWARD-HARDENED LIFECYCLE RPCs (B1, B3 CANONICAL LOCK & RELEASE PARITY)
-- ------------------------------------------------------------------------------

-- 5a. release_cancelled_workshop_equipment() (Upgraded to OWNER TO postgres,
-- canonical equipment -> repair_facilities -> repair_requests -> facility_bay_reservations
-- lock order, preventive alert unlink, and conditional status/immobility sync)
CREATE OR REPLACE FUNCTION public.release_cancelled_workshop_equipment(
  p_repair_request_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_repair RECORD;
  v_is_facility_manager BOOLEAN := FALSE;
  v_other_active BOOLEAN := FALSE;
  v_new_immobile BOOLEAN := FALSE;
  v_cur_immobile BOOLEAN := FALSE;
  v_prev_op TEXT;
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_clean_notes TEXT := NULLIF(pg_catalog.btrim(p_notes), '');
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_repair_request_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Repair request ID is required.' USING ERRCODE = '22000';
  END IF;

  -- Step 0: Non-locking parent lookup
  SELECT equipment_id, facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.' USING ERRCODE = '02000';
  END IF;

  -- Step 1: Lock equipment FIRST (Canonical B3 order)
  SELECT is_immobile INTO v_cur_immobile
  FROM public.equipment
  WHERE id = v_lookup_eq
  FOR UPDATE;

  -- Step 2: Lock repair_facilities SECOND
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1
    FROM public.repair_facilities
    WHERE id = v_lookup_fac
    FOR UPDATE;
  END IF;

  -- Step 3: Lock repair_requests THIRD
  SELECT id, equipment_id, facility_id, delivery_mode, status, request_type, dropped_off_at,
         handover_status, handover_notes
  INTO v_repair
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF v_repair.equipment_id IS DISTINCT FROM v_lookup_eq THEN
    RAISE EXCEPTION 'CONFLICT: Repair equipment reference changed concurrently.' USING ERRCODE = '40001';
  END IF;

  IF v_repair.delivery_mode <> 'WORKSHOP_DROPOFF' THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_MODE: Only WORKSHOP_DROPOFF tickets occupy facility bays.'
      USING ERRCODE = '22000';
  END IF;

  IF v_repair.dropped_off_at IS NULL THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Equipment was never physically dropped off at a workshop.'
      USING ERRCODE = '22000';
  END IF;

  IF v_repair.status <> 'CANCELLED'::public.repair_status THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Only cancelled repair tickets may use cancelled equipment release. Completed repairs must follow Phase 13 handover authorization.'
      USING ERRCODE = '22000';
  END IF;

  IF v_repair.handover_status = 'RELEASED' THEN
    RAISE EXCEPTION 'ALREADY_RELEASED: Equipment has already been released from the facility.'
      USING ERRCODE = '22000';
  END IF;

  IF v_repair.facility_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.facility_memberships fm
      WHERE fm.facility_id = v_repair.facility_id
        AND fm.technician_profile_id = v_caller_profile_id
        AND fm.status = 'ACTIVE'
        AND fm.role IN ('OWNER', 'MANAGER')
    ) INTO v_is_facility_manager;
  END IF;

  IF NOT (v_caller_role IN ('admin', 'service_centre') OR v_is_facility_manager) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Caller is not authorized to release equipment from this facility. Must be Admin or Workshop Manager.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.repair_requests
  SET handover_status = 'RELEASED',
      handover_notes = COALESCE(v_clean_notes, 'Physical release of cancelled drop-off equipment confirmed by authorized workshop staff'),
      updated_at = v_now
  WHERE id = p_repair_request_id;

  UPDATE public.facility_bay_reservations
  SET status = 'RELEASED',
      released_at = v_now,
      updated_at = v_now
  WHERE repair_request_id = p_repair_request_id
    AND status IN ('RESERVED', 'CLAIMED');

  -- Defensive unlink recovery on preventive alert links
  UPDATE public.preventive_alert_states
  SET linked_repair_request_id = NULL,
      updated_at = v_now
  WHERE linked_repair_request_id = p_repair_request_id;

  -- Synchronize equipment.status and equipment.is_immobile across remaining open repairs
  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE equipment_id = v_lookup_eq
      AND id <> p_repair_request_id
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational'::public.equipment_status,
          updated_at = v_now
      WHERE id = v_lookup_eq
        AND status IS DISTINCT FROM 'Operational'::public.equipment_status;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests r
    WHERE r.equipment_id = v_lookup_eq
      AND r.is_immobile IS TRUE
      AND r.status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_new_immobile;

  IF v_cur_immobile IS DISTINCT FROM v_new_immobile THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'immobility_sync', true);
      UPDATE public.equipment
      SET is_immobile = v_new_immobile,
          updated_at = v_now
      WHERE id = v_lookup_eq;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id, created_at
  ) VALUES (
    p_repair_request_id,
    'CANCELLED',
    'Equipment physically released from workshop bay.' || CASE WHEN v_clean_notes IS NOT NULL THEN E'\nNotes: ' || v_clean_notes ELSE '' END,
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_profile_id,
    v_now
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'handover_status', 'RELEASED',
    'released_at', v_now,
    'facility_id', v_repair.facility_id,
    'equipment_restored', NOT v_other_active
  );
END;
$$;

ALTER FUNCTION public.release_cancelled_workshop_equipment(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_cancelled_workshop_equipment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_cancelled_workshop_equipment(UUID, TEXT) TO authenticated, service_role;

-- 5b. submit_workshop_dropoff_repair() (Server-derived immobility, 'Operational'|'Needs Attention', BREAKDOWN timeline parity)
CREATE OR REPLACE FUNCTION public.submit_workshop_dropoff_repair(
  p_equipment_id UUID,
  p_facility_id UUID,
  p_symptoms TEXT[],
  p_description TEXT,
  p_location TEXT,
  p_photos TEXT[] DEFAULT '{}'::TEXT[],
  p_assessment JSONB DEFAULT '{}'::JSONB,
  p_gps_lat DOUBLE PRECISION DEFAULT NULL,
  p_gps_lng DOUBLE PRECISION DEFAULT NULL,
  p_gps_acc DOUBLE PRECISION DEFAULT NULL,
  p_farmer_id UUID DEFAULT NULL,
  p_is_immobile BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_effective_farmer_id UUID;
  v_equipment RECORD;
  v_facility RECORD;
  v_derived_immobile BOOLEAN := FALSE;
  v_job_number TEXT;
  v_repair_id UUID;
  v_reservation_res JSONB;
  v_prev_op TEXT;
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF v_caller_role NOT IN ('farmer', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Caller role % is not authorized to submit repair requests.', v_caller_role
      USING ERRCODE = '42501';
  END IF;

  IF p_is_immobile IS TRUE THEN
    RAISE EXCEPTION 'IMMOBILE_LOCK: Immobile machinery cannot use Workshop Drop-Off mode. Mode locked to DOORSTEP.'
      USING ERRCODE = '22000';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.' USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 1: equipment FOR UPDATE
  SELECT id, farmer_id, status, is_immobile
  INTO v_equipment
  FROM public.equipment
  WHERE id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment does not exist.' USING ERRCODE = '02000';
  END IF;

  v_derived_immobile := COALESCE(v_equipment.is_immobile, FALSE) OR EXISTS (
    SELECT 1
    FROM public.repair_requests r
    WHERE r.equipment_id = p_equipment_id
      AND r.is_immobile IS TRUE
      AND r.status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  );

  IF v_derived_immobile IS TRUE THEN
    RAISE EXCEPTION 'IMMOBILE_LOCK: Persisted equipment immobility prohibits Workshop Drop-Off.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'farmer' THEN
    IF v_equipment.farmer_id <> v_caller_profile_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Equipment does not belong to authenticated farmer.'
        USING ERRCODE = '42501';
    END IF;
    IF p_farmer_id IS NOT NULL AND p_farmer_id <> v_caller_profile_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Farmer cannot submit a repair request for another farmer profile.'
        USING ERRCODE = '42501';
    END IF;
    v_effective_farmer_id := v_caller_profile_id;
  ELSE
    IF p_farmer_id IS NOT NULL AND p_farmer_id <> v_equipment.farmer_id THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment owner does not match specified farmer profile.'
        USING ERRCODE = '22000';
    END IF;
    v_effective_farmer_id := v_equipment.farmer_id;
  END IF;

  IF v_equipment.status NOT IN ('Operational'::public.equipment_status, 'Needs Attention'::public.equipment_status) THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment is already marked as in repair.'
      USING ERRCODE = '22000';
  END IF;

  PERFORM 1
  FROM public.repair_requests
  WHERE equipment_id = p_equipment_id
    AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status);

  IF FOUND THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment already has an active repair request in progress.'
      USING ERRCODE = '22000';
  END IF;

  IF p_facility_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Facility ID is required for Workshop Drop-Off.'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 2: repair_facilities FOR UPDATE
  SELECT id, name, max_equipment_capacity, is_active, drop_off_approved
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = p_facility_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Facility does not exist.' USING ERRCODE = '02000';
  END IF;

  IF NOT (v_facility.is_active AND v_facility.drop_off_approved) THEN
    RAISE EXCEPTION 'FACILITY_UNAVAILABLE: Facility is inactive or not approved for drop-offs.'
      USING ERRCODE = '22000';
  END IF;

  IF p_location IS NULL OR pg_catalog.btrim(p_location) = '' THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Location description is required.' USING ERRCODE = '22000';
  END IF;

  IF (p_symptoms IS NULL OR pg_catalog.cardinality(p_symptoms) = 0)
     AND (p_description IS NULL OR pg_catalog.btrim(p_description) = '') THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Symptoms or description must be provided.' USING ERRCODE = '22000';
  END IF;

  IF p_gps_lat IS NOT NULL THEN
    IF p_gps_lat < -90.0 OR p_gps_lat > 90.0 OR p_gps_lng IS NULL OR p_gps_lng < -180.0 OR p_gps_lng > 180.0 THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: GPS coordinates are out of valid geographic range.' USING ERRCODE = '22000';
    END IF;
  END IF;

  FOR i IN 1..8 LOOP
    v_job_number := 'TB-' || pg_catalog.lpad(pg_catalog.floor(pg_catalog.random() * 9000 + 1000)::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.repair_requests WHERE job_number = v_job_number);
  END LOOP;

  -- Canonical Lock Order Step 3: Insert repair_requests (explicit request_type = 'BREAKDOWN')
  INSERT INTO public.repair_requests (
    job_number, equipment_id, farmer_id, status, is_testing,
    request_type, preventive_package_id, preventive_alert_id,
    symptoms, description, photos, location, assessment,
    status_since, delivery_mode, is_immobile, facility_id
  ) VALUES (
    v_job_number, p_equipment_id, v_effective_farmer_id, 'REQUESTED'::public.repair_status, FALSE,
    'BREAKDOWN', NULL, NULL,
    COALESCE(p_symptoms, '{}'::TEXT[]), COALESCE(p_description, ''), COALESCE(p_photos, '{}'::TEXT[]),
    p_location, COALESCE(p_assessment, '{}'::JSONB),
    pg_catalog.now(), 'WORKSHOP_DROPOFF', FALSE, p_facility_id
  ) RETURNING id INTO v_repair_id;

  IF p_gps_lat IS NOT NULL AND p_gps_lng IS NOT NULL THEN
    INSERT INTO public.repair_dispatch_locations (
      repair_request_id, latitude, longitude, accuracy, captured_at
    ) VALUES (
      v_repair_id, p_gps_lat, p_gps_lng, p_gps_acc, pg_catalog.now()
    );
  END IF;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
    UPDATE public.equipment
    SET status = 'In Repair'::public.equipment_status, updated_at = pg_catalog.now()
    WHERE id = p_equipment_id;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;

  -- Canonical Lock Order Step 4: bay reservation
  v_reservation_res := public.reserve_workshop_bay(v_repair_id, p_facility_id, INTERVAL '24 hours');

  IF v_reservation_res IS NULL OR (v_reservation_res->>'success')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'BAY_RESERVATION_FAILED: %', COALESCE(v_reservation_res->>'message', 'Workshop bay reservation failed.')
      USING ERRCODE = '22000';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'repair_id', v_repair_id,
    'job_number', v_job_number,
    'reservation', v_reservation_res
  );
END;
$$;

ALTER FUNCTION public.submit_workshop_dropoff_repair(
  UUID, UUID, TEXT[], TEXT, TEXT, TEXT[], JSONB, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID, BOOLEAN
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.submit_workshop_dropoff_repair(
  UUID, UUID, TEXT[], TEXT, TEXT, TEXT[], JSONB, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_workshop_dropoff_repair(
  UUID, UUID, TEXT[], TEXT, TEXT, TEXT[], JSONB, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID, BOOLEAN
) TO authenticated, service_role;

-- 5c. cancel_repair_request() (Preserving #47 + preventive alert unlink guarantee)
CREATE OR REPLACE FUNCTION public.cancel_repair_request(
  p_repair_request_id UUID,
  p_reason TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_rep RECORD;
  v_other_active BOOLEAN;
  v_prev_op TEXT;
  v_clean_reason TEXT := NULLIF(pg_catalog.btrim(p_reason), '');
  v_clean_note TEXT := NULLIF(pg_catalog.btrim(p_note), '');
  v_timeline_note TEXT;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('farmer', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  SELECT equipment_id, facility_id INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = '02000';
  END IF;

  -- Canonical Lock Order: equipment -> repair_facilities -> repair_requests -> facility_bay_reservations -> preventive_alert_states
  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'farmer' THEN
    IF v_rep.farmer_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF v_rep.status <> 'REQUESTED'::public.repair_status OR v_rep.technician_id IS NOT NULL THEN
      RAISE EXCEPTION 'DIRECT_CANCELLATION_DISALLOWED: Assigned or post-acceptance repairs require cancellation review.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_rep.status IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status) THEN
    RAISE EXCEPTION 'INVALID_STATE: Already %', v_rep.status USING ERRCODE = '22000';
  END IF;

  UPDATE public.repair_requests
  SET status = 'CANCELLED'::public.repair_status,
      cancellation_reason = COALESCE(v_clean_reason, cancellation_reason),
      cancellation_note = COALESCE(v_clean_note, cancellation_note),
      status_since = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id;

  UPDATE public.facility_bay_reservations
  SET status = 'CANCELLED',
      updated_at = pg_catalog.now()
  WHERE repair_request_id = p_repair_request_id
    AND status = 'RESERVED';

  UPDATE public.preventive_alert_states
  SET linked_repair_request_id = NULL,
      updated_at = pg_catalog.now()
  WHERE linked_repair_request_id = p_repair_request_id;

  v_timeline_note := CASE
    WHEN v_caller_role IN ('admin', 'service_centre') THEN
      'Cancelled by Service Centre' || COALESCE(': ' || v_clean_reason, '')
    ELSE
      'Cancelled by farmer before assignment' || COALESCE(': ' || v_clean_reason, '')
  END;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    p_repair_request_id,
    'CANCELLED',
    v_timeline_note,
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE equipment_id = v_lookup_eq
      AND id <> p_repair_request_id
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational'::public.equipment_status, updated_at = pg_catalog.now()
      WHERE id = v_lookup_eq;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  IF v_caller_role IN ('admin', 'service_centre') THEN
    INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
    VALUES (
      'farmer'::public.user_role,
      v_rep.farmer_id,
      'Repair request ' || v_rep.job_number || ' was cancelled by Service Centre.',
      '/farmer/repair/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    );

    IF v_rep.technician_id IS NOT NULL THEN
      INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
      VALUES (
        'technician'::public.user_role,
        v_rep.technician_id,
        'Repair request ' || v_rep.job_number || ' was cancelled by Service Centre.',
        '/technician/job/' || v_rep.id::text,
        FALSE,
        pg_catalog.now()
      );
    END IF;
  ELSE
    INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
    VALUES (
      'admin'::public.user_role,
      NULL,
      'Repair request ' || v_rep.job_number || ' was cancelled by farmer.',
      '/admin/repair/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'cancelled', true,
    'repair_id', p_repair_request_id,
    'equipment_restored', NOT v_other_active
  );
END;
$$;

ALTER FUNCTION public.cancel_repair_request(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cancel_repair_request(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_repair_request(UUID, TEXT, TEXT) TO authenticated;

-- 5d. approve_repair_cancellation() (Preserving #47 + preventive alert unlink guarantee)
CREATE OR REPLACE FUNCTION public.approve_repair_cancellation(
  p_repair_request_id UUID,
  p_resolution_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_rep RECORD;
  v_other_active BOOLEAN;
  v_prev_op TEXT;
  v_clean_note TEXT := NULLIF(pg_catalog.btrim(p_resolution_note), '');
  v_admin_response TEXT := COALESCE(v_clean_note, 'Cancellation approved by Service Centre');
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only Service Centre administrators can approve cancellation requests.'
      USING ERRCODE = '42501';
  END IF;

  SELECT equipment_id, facility_id INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = '02000';
  END IF;

  -- Canonical Lock Order: equipment -> repair_facilities -> repair_requests -> facility_bay_reservations -> preventive_alert_states
  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF v_rep.status <> 'CANCELLATION_REQUESTED'::public.repair_status THEN
    RAISE EXCEPTION 'INVALID_STATE: Ticket is in % status (must be CANCELLATION_REQUESTED).', v_rep.status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.repair_requests
  SET status = 'CANCELLED'::public.repair_status,
      cancellation_admin_response = v_admin_response,
      status_since = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id;

  UPDATE public.facility_bay_reservations
  SET status = 'CANCELLED',
      updated_at = pg_catalog.now()
  WHERE repair_request_id = p_repair_request_id
    AND status = 'RESERVED';

  UPDATE public.preventive_alert_states
  SET linked_repair_request_id = NULL,
      updated_at = pg_catalog.now()
  WHERE linked_repair_request_id = p_repair_request_id;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    p_repair_request_id,
    'CANCELLED',
    CASE
      WHEN v_clean_note IS NOT NULL THEN 'Cancellation approved by Service Centre: ' || v_clean_note
      ELSE 'Cancellation approved by Service Centre'
    END,
    'admin',
    v_caller_id
  );

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE equipment_id = v_lookup_eq
      AND id <> p_repair_request_id
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational'::public.equipment_status, updated_at = pg_catalog.now()
      WHERE id = v_lookup_eq;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
  VALUES (
    'farmer'::public.user_role,
    v_rep.farmer_id,
    'Cancellation approved for ' || v_rep.job_number || '. Repair cancelled.',
    '/farmer/repair/' || v_rep.id::text,
    FALSE,
    pg_catalog.now()
  );

  IF v_rep.technician_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
    VALUES (
      'technician'::public.user_role,
      v_rep.technician_id,
      'Cancellation approved for ' || v_rep.job_number || '. Repair cancelled.',
      '/technician/job/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'approved', true,
    'repair_id', p_repair_request_id,
    'equipment_restored', NOT v_other_active
  );
END;
$$;

ALTER FUNCTION public.approve_repair_cancellation(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.approve_repair_cancellation(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_repair_cancellation(UUID, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. TEARDOWN & DEMO RESET CONTINUITY (reset_demo_data & delete_user_account)
-- Preserving 100% of #50/#51 + clearing repair_requests.preventive_alert_id safely
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reset_demo_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID;
  v_caller_email TEXT;
  v_demo_farmer_id CONSTANT UUID := '00000000-0000-0000-0001-000000000001'::uuid;
  v_demo_tech_id CONSTANT UUID   := '00000000-0000-0000-0002-000000000001'::uuid;
  v_demo_admin_id CONSTANT UUID  := '00000000-0000-0000-0003-000000000001'::uuid;
  v_demo_repair_ids UUID[] := '{}';
  v_demo_quote_ids UUID[] := '{}';
  v_demo_eq_ids UUID[] := '{}';
  v_demo_correction_notif_texts TEXT[] := '{}'::TEXT[];
  v_repairs_deleted INT := 0;
  v_equipment_reset INT := 0;
  v_equipment_deleted INT := 0;
  v_notifications_deleted INT := 0;
  v_service_history_deleted INT := 0;
  v_reviews_deleted INT := 0;
  v_prev_op TEXT;
  v_prev_td TEXT;
  v_prev_fac_op TEXT;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Demo reset requires an authenticated session.' USING ERRCODE = '42501';
  END IF;

  SELECT email INTO v_caller_email
  FROM auth.users
  WHERE id = v_caller_id;

  IF v_caller_email IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Caller user record not found.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (v_caller_id = '00000000-0000-0000-0001-000000000001'::uuid AND v_caller_email = 'farmer.staging@terrabyte.app') OR
    (v_caller_id = '00000000-0000-0000-0002-000000000001'::uuid AND v_caller_email = 'tech.staging@terrabyte.app') OR
    (v_caller_id = '00000000-0000-0000-0003-000000000001'::uuid AND v_caller_email = 'admin.staging@terrabyte.app') OR
    (v_caller_id = '00000000-0000-0000-0000-000000000001'::uuid AND v_caller_email = 'farmer.nagpur@terrabyte.demo') OR
    (v_caller_id = '00000000-0000-0000-0000-000000000004'::uuid AND v_caller_email = 'tech.nagpur@terrabyte.demo') OR
    (v_caller_id = '00000000-0000-0000-0000-000000000005'::uuid AND v_caller_email = 'admin.nagpur@terrabyte.demo')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Demo reset is strictly reserved for designated demo evaluation personas.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profile_auth_secrets pas
    WHERE pas.auth_user_id = v_caller_id AND pas.demo_code IS NOT NULL
  ) AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE (p.auth_user_id = v_caller_id OR p.id = v_caller_id) AND p.demo_code IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Forbidden: caller profile is missing demo_code' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(id), '{}') INTO v_demo_eq_ids
  FROM public.equipment
  WHERE farmer_id = v_demo_farmer_id;

  SELECT COALESCE(pg_catalog.array_agg(id), '{}') INTO v_demo_repair_ids
  FROM public.repair_requests
  WHERE farmer_id = v_demo_farmer_id
     OR equipment_id = ANY(v_demo_eq_ids);

  SELECT COALESCE(pg_catalog.array_agg(
    'Hour correction pending verification for ' || COALESCE(NULLIF(pg_catalog.btrim(eq.make || ' ' || eq.model), ''), 'equipment') ||
    ' (' || ehc.current_hours_at_request || ' -> ' || ehc.proposed_hours || ' hrs).'
  ), '{}'::TEXT[])
  INTO v_demo_correction_notif_texts
  FROM public.equipment_hour_corrections ehc
  JOIN public.equipment eq ON eq.id = ehc.equipment_id
  WHERE eq.farmer_id = v_demo_farmer_id OR eq.id = ANY(v_demo_eq_ids);

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_prev_td := NULLIF(pg_catalog.current_setting('terrabyte.allow_governed_teardown', true), '');
  v_prev_fac_op := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);
    PERFORM pg_catalog.set_config('terrabyte.facility_op', 'demo_reset', true);

    WITH del_notifs AS (
      DELETE FROM public.notifications
      WHERE recipient_user_id IN (
        v_demo_farmer_id,
        v_demo_tech_id,
        v_demo_admin_id,
        '00000000-0000-0000-0000-000000000001'::uuid,
        '00000000-0000-0000-0000-000000000004'::uuid,
        '00000000-0000-0000-0000-000000000005'::uuid
      )
      OR (
        v_demo_repair_ids IS NOT NULL
        AND pg_catalog.array_length(v_demo_repair_ids, 1) > 0
        AND EXISTS (
          SELECT 1 FROM pg_catalog.unnest(v_demo_repair_ids) r_id
          WHERE public.notifications.link_target LIKE '%' || r_id::text || '%'
        )
      )
      OR (
        recipient_role = 'admin'::public.user_role
        AND recipient_user_id IS NULL
        AND link_target = '/admin'
        AND (
          (pg_catalog.cardinality(v_demo_correction_notif_texts) > 0 AND notification_text = ANY(v_demo_correction_notif_texts))
          OR EXISTS (
            SELECT 1
            FROM public.equipment_hour_corrections ehc
            JOIN public.equipment eq ON eq.id = ehc.equipment_id
            WHERE (eq.farmer_id = v_demo_farmer_id OR eq.id = ANY(v_demo_eq_ids))
              AND public.notifications.notification_text =
                'Hour correction pending verification for ' || COALESCE(NULLIF(pg_catalog.btrim(eq.make || ' ' || eq.model), ''), 'equipment') ||
                ' (' || ehc.current_hours_at_request || ' -> ' || ehc.proposed_hours || ' hrs).'
          )
          OR notification_text LIKE 'Hour correction pending verification for Mahindra 575 DI (1240 -> % hrs).'
          OR notification_text LIKE 'Hour correction pending verification for Power Tiller VST Shakti 130 DI (3120 -> % hrs).'
          OR notification_text LIKE 'Hour correction pending verification for VST Shakti 130 DI (3120 -> % hrs).'
          OR notification_text LIKE 'Hour correction pending verification for Harvester John Deere W70 (890 -> % hrs).'
          OR notification_text LIKE 'Hour correction pending verification for John Deere W70 (890 -> % hrs).'
          OR notification_text LIKE 'Hour correction pending verification for Kubota DC-68G (680 -> % hrs).'
          OR notification_text LIKE 'Hour correction pending verification for Pump Kirloskar KDS 5HP (2210 -> % hrs).'
        )
      )
      RETURNING id
    ) SELECT pg_catalog.count(*) INTO v_notifications_deleted FROM del_notifs;

    -- Nullify M3 repair alert reference before deleting preventive_alert_states
    IF v_demo_repair_ids IS NOT NULL AND pg_catalog.array_length(v_demo_repair_ids, 1) > 0 THEN
      UPDATE public.repair_requests
      SET preventive_alert_id = NULL
      WHERE id = ANY(v_demo_repair_ids)
        AND preventive_alert_id IS NOT NULL;
    END IF;

    -- Delete M2 preventive alert states strictly BEFORE external_maintenance_logs and equipment
    DELETE FROM public.preventive_alert_states
    WHERE farmer_id = v_demo_farmer_id
       OR equipment_id = ANY(v_demo_eq_ids)
       OR linked_repair_request_id = ANY(v_demo_repair_ids);

    DELETE FROM public.external_maintenance_logs
    WHERE farmer_id = v_demo_farmer_id
       OR equipment_id = ANY(v_demo_eq_ids);

    DELETE FROM public.equipment_hour_logs
    WHERE equipment_id = ANY(v_demo_eq_ids)
       OR repair_request_id = ANY(v_demo_repair_ids);

    DELETE FROM public.equipment_hour_corrections
    WHERE equipment_id = ANY(v_demo_eq_ids)
       OR repair_request_id = ANY(v_demo_repair_ids);

    IF v_demo_repair_ids IS NOT NULL AND pg_catalog.array_length(v_demo_repair_ids, 1) > 0 THEN
      SELECT COALESCE(pg_catalog.array_agg(id), '{}') INTO v_demo_quote_ids
      FROM public.quotes
      WHERE repair_request_id = ANY(v_demo_repair_ids);

      IF pg_catalog.to_regclass('public.technician_reviews') IS NOT NULL THEN
        WITH del_reviews AS (
          DELETE FROM public.technician_reviews
          WHERE repair_id = ANY(v_demo_repair_ids)
             OR farmer_profile_id = v_demo_farmer_id
          RETURNING id
        ) SELECT pg_catalog.count(*) INTO v_reviews_deleted FROM del_reviews;
      END IF;

      WITH del_sh AS (
        DELETE FROM public.service_history
        WHERE equipment_id = ANY(v_demo_eq_ids)
           OR repair_request_id = ANY(v_demo_repair_ids)
        RETURNING id
      ) SELECT pg_catalog.count(*) INTO v_service_history_deleted FROM del_sh;

      IF v_demo_quote_ids IS NOT NULL AND pg_catalog.array_length(v_demo_quote_ids, 1) > 0 THEN
        DELETE FROM public.quote_items WHERE quote_id = ANY(v_demo_quote_ids);
      END IF;

      DELETE FROM public.quotes WHERE repair_request_id = ANY(v_demo_repair_ids);
      DELETE FROM public.facility_bay_reservations WHERE repair_request_id = ANY(v_demo_repair_ids);
      DELETE FROM public.repair_assignment_history WHERE repair_request_id = ANY(v_demo_repair_ids);
      DELETE FROM public.repair_dispatch_locations WHERE repair_request_id = ANY(v_demo_repair_ids);
      DELETE FROM public.repair_messages WHERE repair_request_id = ANY(v_demo_repair_ids);
      DELETE FROM public.repair_notes WHERE repair_request_id = ANY(v_demo_repair_ids);
      DELETE FROM public.repair_timeline WHERE repair_request_id = ANY(v_demo_repair_ids);

      IF pg_catalog.to_regclass('public.service_centre_part_sales') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.service_centre_part_sales WHERE repair_request_id = ANY($1)' USING v_demo_repair_ids;
      END IF;
      IF pg_catalog.to_regclass('public.service_centre_part_requests') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.service_centre_part_requests WHERE repair_request_id = ANY($1)' USING v_demo_repair_ids;
      END IF;
      IF pg_catalog.to_regclass('public.service_centre_stock_audit') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.service_centre_stock_audit WHERE repair_request_id = ANY($1)' USING v_demo_repair_ids;
      END IF;

      WITH del_repairs AS (
        DELETE FROM public.repair_requests
        WHERE id = ANY(v_demo_repair_ids)
        RETURNING id
      ) SELECT pg_catalog.count(*) INTO v_repairs_deleted FROM del_repairs;
    ELSE
      IF v_demo_eq_ids IS NOT NULL AND pg_catalog.array_length(v_demo_eq_ids, 1) > 0 THEN
        WITH del_sh AS (
          DELETE FROM public.service_history
          WHERE equipment_id = ANY(v_demo_eq_ids)
          RETURNING id
        ) SELECT pg_catalog.count(*) INTO v_service_history_deleted FROM del_sh;
      END IF;
    END IF;

    IF pg_catalog.to_regclass('public.service_centre_stock_audit') IS NOT NULL
       AND pg_catalog.to_regclass('public.service_centre_parts') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.service_centre_stock_audit WHERE repair_request_id IS NULL AND part_id IN (SELECT id FROM public.service_centre_parts WHERE service_centre_id = $1)'
        USING v_demo_admin_id;
    END IF;

    IF pg_catalog.to_regclass('public.service_centre_parts') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.service_centre_parts WHERE service_centre_id = $1 AND part_number NOT IN (''0433171'', ''005556958R1'', ''AL120788'', ''HY-GARD-15W30'', ''26243171'')'
        USING v_demo_admin_id;

      INSERT INTO public.service_centre_parts (
        service_centre_id, part_number, name, spec, category, compatible_models, stock_quantity, unit_price, location
      ) VALUES
        (v_demo_admin_id, '0433171', 'Fuel Injector Nozzle Set', 'Bosch 0433171 (x4)', 'Fuel system', ARRAY['Mahindra 575 DI'], 3, 2200, 'Depot Shelf A-02'),
        (v_demo_admin_id, '005556958R1', 'Inline Fuel Filter', 'Mahindra 005556958R1', 'Fuel system', ARRAY['Mahindra 575 DI'], 8, 350, 'Depot Shelf A-03'),
        (v_demo_admin_id, 'AL120788', 'Lift Cylinder Seal Kit', 'JD AL120788', 'Hydraulics', ARRAY['John Deere 5050D'], 2, 1650, 'Depot Shelf B-01'),
        (v_demo_admin_id, 'HY-GARD-15W30', 'Hydraulic Oil 15W-30', 'JD Hy-Gard, litres', 'Hydraulics', ARRAY['John Deere 5050D'], 5, 320, 'Depot Drum Rack B-04'),
        (v_demo_admin_id, '26243171', 'Starter Motor Assembly', 'Lucas-TVS 12V 2.2kW', 'Electrical', ARRAY['Mahindra 575 DI', 'Swaraj 744 FE'], 1, 5800, 'Depot Shelf C-01')
      ON CONFLICT (service_centre_id, part_number) DO UPDATE SET
        name = EXCLUDED.name, spec = EXCLUDED.spec, category = EXCLUDED.category,
        compatible_models = EXCLUDED.compatible_models, stock_quantity = EXCLUDED.stock_quantity,
        unit_price = EXCLUDED.unit_price, location = EXCLUDED.location, updated_at = pg_catalog.now()
      WHERE public.service_centre_parts.service_centre_id = v_demo_admin_id;
    END IF;

    WITH deleted_equipment AS (
      DELETE FROM public.equipment
      WHERE farmer_id = v_demo_farmer_id
        AND id NOT IN (
          '00000000-0000-0000-0010-000000000001'::uuid,
          '00000000-0000-0000-0010-000000000002'::uuid,
          '00000000-0000-0000-0010-000000000003'::uuid
        )
      RETURNING id
    ) SELECT pg_catalog.count(*) INTO v_equipment_deleted FROM deleted_equipment;

    INSERT INTO public.equipment (
      id, farmer_id, type, make, model, year, serial_number,
      operating_hours, baseline_hours, baseline_established_at, last_meter_source,
      hours_updated_at, hours_updated_by, photo_url, primary_crop, maintenance_profile, status, is_immobile, demo_code
    ) VALUES
      ('00000000-0000-0000-0010-000000000001'::uuid, v_demo_farmer_id, 'Tractor', 'Mahindra', '575 DI', 2021, 'MH575-21-0048821', 1240, 1240, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'AUTO', 'Operational', FALSE, 'e1'),
      ('00000000-0000-0000-0010-000000000002'::uuid, v_demo_farmer_id, 'Power Tiller', 'VST Shakti', '130 DI', 2023, 'VST130-23-009112', 3120, 3120, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'AUTO', 'Operational', FALSE, 'e2'),
      ('00000000-0000-0000-0010-000000000003'::uuid, v_demo_farmer_id, 'Harvester', 'John Deere', 'W70', 2020, 'JD-W70-20-00192', 890, 890, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'AUTO', 'Operational', FALSE, 'e3')
    ON CONFLICT (id) DO UPDATE SET
      farmer_id = EXCLUDED.farmer_id,
      type = EXCLUDED.type,
      make = EXCLUDED.make,
      model = EXCLUDED.model,
      year = EXCLUDED.year,
      serial_number = EXCLUDED.serial_number,
      operating_hours = EXCLUDED.operating_hours,
      baseline_hours = EXCLUDED.operating_hours,
      baseline_established_at = CURRENT_DATE,
      last_meter_source = 'DEMO_SEED',
      hours_updated_at = NULL,
      hours_updated_by = NULL,
      photo_url = EXCLUDED.photo_url,
      primary_crop = EXCLUDED.primary_crop,
      maintenance_profile = 'AUTO',
      status = 'Operational',
      is_immobile = FALSE,
      demo_code = EXCLUDED.demo_code,
      updated_at = pg_catalog.now();

    INSERT INTO public.equipment_hour_logs (
      equipment_id, previous_hours, recorded_hours, entry_type, submitted_by_role, notes
    ) VALUES
      ('00000000-0000-0000-0010-000000000001'::uuid, 1240, 1240, 'DEMO_SEED', 'system', 'Canonical demo meter reset'),
      ('00000000-0000-0000-0010-000000000002'::uuid, 3120, 3120, 'DEMO_SEED', 'system', 'Canonical demo meter reset'),
      ('00000000-0000-0000-0010-000000000003'::uuid, 890, 890, 'DEMO_SEED', 'system', 'Canonical demo meter reset');

    SELECT pg_catalog.count(*) INTO v_equipment_reset
    FROM public.equipment
    WHERE farmer_id = v_demo_farmer_id;

    IF pg_catalog.to_regclass('public.repair_facilities') IS NOT NULL THEN
      INSERT INTO public.repair_facilities (
        id, name, owner_profile_id, phone, email, address, village, tahsil,
        latitude, longitude, max_equipment_capacity, drop_off_approved, is_active
      ) VALUES (
        '00000000-0000-0000-0020-000000000001'::uuid,
        'Nagpur Central Agro Repairs & Workshop, Hingna',
        v_demo_tech_id, '+91-98230-11223', 'workshop.hingna@terrabyte.demo',
        'Plot 14, MIDC Agro Complex, Hingna Road', 'Hingna', 'Hingna',
        21.0965, 78.9876, 4, TRUE, TRUE
      ) ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        owner_profile_id = EXCLUDED.owner_profile_id,
        drop_off_approved = TRUE,
        is_active = TRUE,
        updated_at = pg_catalog.now();
    END IF;

    UPDATE public.technician_profiles
    SET primary_facility_id = '00000000-0000-0000-0020-000000000001'::uuid,
        rating = NULL,
        review_count = 0,
        kyc_verified = TRUE,
        is_verified = TRUE,
        is_available = TRUE,
        verified_skills = '["Mahindra 575 DI specialist", "Hydraulics expert"]'::jsonb,
        ai_suggested_skills = '["Rotavator Gearbox Specialist"]'::jsonb,
        updated_at = pg_catalog.now()
    WHERE profile_id = v_demo_tech_id
       OR id = '00000000-0000-0000-0002-000000000011'::uuid;

    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
    RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'repairs_deleted', v_repairs_deleted,
    'equipment_reset', v_equipment_reset,
    'equipment_deleted', v_equipment_deleted,
    'notifications_deleted', v_notifications_deleted,
    'service_history_deleted', v_service_history_deleted,
    'reviews_deleted', v_reviews_deleted,
    'message', 'Demo dataset successfully restored to baseline state.'
  );
END;
$$;

ALTER FUNCTION public.reset_demo_data() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reset_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_demo_data() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_profile RECORD;
  v_owned_facility_ids UUID[] := '{}'::UUID[];
  v_has_active_repairs BOOLEAN := FALSE;
  v_has_restrictive_dependencies BOOLEAN := FALSE;
  v_prev_op TEXT;
  v_prev_td TEXT;
  v_prev_fac_op TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT p.id, p.role, COALESCE(pas.email, p.email) AS email, COALESCE(pas.demo_code, p.demo_code) AS demo_code
  INTO v_profile
  FROM public.profiles p
  LEFT JOIN public.profile_auth_secrets pas ON pas.profile_id = p.id
  WHERE pas.auth_user_id = v_user_id OR p.auth_user_id = v_user_id OR p.id = v_user_id
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    DELETE FROM auth.users WHERE id = v_user_id;
    RETURN pg_catalog.jsonb_build_object('success', true, 'message', 'Account deleted successfully.');
  END IF;

  IF (v_profile.email IS NOT NULL AND v_profile.email ILIKE '%@terrabyte.demo')
     OR v_profile.demo_code IS NOT NULL THEN
    RAISE EXCEPTION 'Demo evaluation accounts cannot be deleted.' USING ERRCODE = '42501';
  END IF;

  IF v_profile.role = 'admin'::public.user_role THEN
    RAISE EXCEPTION 'Service Centre administrator accounts cannot be self-deleted.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('terrabyte_delete_account'),
    pg_catalog.hashtext(v_profile.id::text)
  );

  -- Canonical Lock Order (equipment -> repair_facilities -> repair_requests -> facility_bay_reservations -> facility_memberships -> profiles)
  PERFORM 1 FROM public.equipment WHERE farmer_id = v_profile.id ORDER BY id ASC FOR UPDATE;

  SELECT COALESCE(pg_catalog.array_agg(id ORDER BY id ASC), '{}'::UUID[])
  INTO v_owned_facility_ids
  FROM public.repair_facilities
  WHERE owner_profile_id = v_profile.id;

  IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
    PERFORM 1 FROM public.repair_facilities
    WHERE id = ANY(v_owned_facility_ids)
    ORDER BY id ASC
    FOR UPDATE;
  END IF;

  PERFORM 1 FROM public.repair_requests
  WHERE farmer_id = v_profile.id
     OR technician_id = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  PERFORM 1 FROM public.facility_bay_reservations
  WHERE farmer_profile_id = v_profile.id
     OR renewed_by = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  PERFORM 1 FROM public.facility_memberships
  WHERE technician_profile_id = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  PERFORM 1 FROM public.profiles WHERE id = v_profile.id FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.repair_facilities
    WHERE owner_profile_id = v_profile.id
      AND NOT (id = ANY(v_owned_facility_ids))
  ) THEN
    IF EXISTS (
      SELECT 1 FROM public.facility_memberships fm
      JOIN public.repair_facilities rf ON rf.id = fm.facility_id
      WHERE rf.owner_profile_id = v_profile.id
        AND NOT (rf.id = ANY(v_owned_facility_ids))
        AND fm.technician_profile_id <> v_profile.id
        AND fm.status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'FACILITY_OWNERSHIP_TRANSFER_REQUIRED: Transfer facility ownership or remove active workshop members before deleting your account.'
        USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'FACILITY_SOLO_CLOSURE_REQUIRED: Close your owned workshop facility before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE (farmer_id = v_profile.id OR technician_id = v_profile.id)
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_has_active_repairs;

  IF v_has_active_repairs THEN
    RAISE EXCEPTION 'Cannot delete your account while you have active repair requests or jobs in progress.'
      USING ERRCODE = 'P0001';
  END IF;

  IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
    IF EXISTS (
      SELECT 1 FROM public.facility_memberships fm
      JOIN public.repair_facilities rf ON rf.id = fm.facility_id
      WHERE fm.facility_id = ANY(v_owned_facility_ids)
        AND fm.technician_profile_id <> rf.owner_profile_id
        AND fm.status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'FACILITY_OWNERSHIP_TRANSFER_REQUIRED: Transfer facility ownership or remove active workshop members before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
    ) THEN
      RAISE EXCEPTION 'FACILITY_ACTIVE_REPAIRS_EXIST: Complete, cancel, or reroute all active workshop repairs before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND delivery_mode = 'WORKSHOP_DROPOFF'
        AND dropped_off_at IS NOT NULL
        AND COALESCE(handover_status, 'PENDING') <> 'RELEASED'
    ) THEN
      RAISE EXCEPTION 'FACILITY_UNRELEASED_CUSTODY_EXISTS: Confirm physical release of all checked-in workshop machinery before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.facility_bay_reservations
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND status = 'RESERVED'
        AND expires_at > pg_catalog.now()
    ) THEN
      RAISE EXCEPTION 'FACILITY_ACTIVE_RESERVATIONS_EXIST: Active workshop bay reservations must expire, cancel, or be rerouted before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.repair_facilities
      WHERE id = ANY(v_owned_facility_ids)
        AND (is_active IS TRUE OR drop_off_approved IS TRUE)
    ) THEN
      RAISE EXCEPTION 'FACILITY_SOLO_CLOSURE_REQUIRED: Close your owned workshop facility before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT (
    EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE farmer_id = v_profile.id
         OR technician_id = v_profile.id
         OR dropped_off_by = v_profile.id
         OR handover_authorized_by = v_profile.id
         OR handover_released_by = v_profile.id
         OR load_tested_by = v_profile.id
         OR payment_cleared_by = v_profile.id
    )
    OR EXISTS (SELECT 1 FROM public.equipment e JOIN public.repair_requests r ON r.equipment_id = e.id WHERE e.farmer_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_history sh WHERE sh.technician_profile_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_history sh JOIN public.equipment e ON e.id = sh.equipment_id WHERE e.farmer_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.quotes WHERE technician_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.repair_notes WHERE author_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.repair_assignment_history WHERE previous_technician_id = v_profile.id OR assigned_technician_id = v_profile.id OR assigned_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.technician_reviews WHERE farmer_profile_id = v_profile.id OR technician_profile_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.repair_facilities WHERE owner_profile_id = v_profile.id OR drop_off_approved_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.facility_bay_reservations WHERE farmer_profile_id = v_profile.id OR renewed_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_part_requests WHERE handed_off_by = v_profile.id OR requested_by = v_profile.id OR eta_updated_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_part_sales WHERE recorded_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_parts WHERE service_centre_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_stock_audit WHERE changed_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.technician_profiles WHERE kyc_verified_by = v_profile.id)
  ) INTO v_has_restrictive_dependencies;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_prev_td := NULLIF(pg_catalog.current_setting('terrabyte.allow_governed_teardown', true), '');
  v_prev_fac_op := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);
    PERFORM pg_catalog.set_config('terrabyte.facility_op', 'governed_closure', true);

    DELETE FROM public.notifications WHERE recipient_user_id = v_profile.id;

    IF v_has_restrictive_dependencies THEN
      -- Clear repair_requests.preventive_alert_id cleanly before deleting preventive_alert_states
      UPDATE public.repair_requests
      SET preventive_alert_id = NULL
      WHERE preventive_alert_id IN (
        SELECT id FROM public.preventive_alert_states WHERE farmer_id = v_profile.id
      );

      DELETE FROM public.preventive_alert_states WHERE farmer_id = v_profile.id;

      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
        UPDATE public.repair_facilities
        SET email = NULL,
            phone = 'REDACTED',
            is_active = FALSE,
            drop_off_approved = FALSE,
            drop_off_approved_at = NULL,
            updated_at = pg_catalog.now()
        WHERE id = ANY(v_owned_facility_ids);

        DELETE FROM public.facility_memberships
        WHERE facility_id = ANY(v_owned_facility_ids)
          AND role <> 'OWNER'
          AND status = 'INVITED';

        UPDATE public.facility_memberships
        SET status = 'RESIGNED',
            updated_at = pg_catalog.now()
        WHERE facility_id = ANY(v_owned_facility_ids)
          AND role <> 'OWNER'
          AND status = 'SUSPENDED';

        UPDATE public.facility_memberships
        SET status = 'RESIGNED',
            updated_at = pg_catalog.now()
        WHERE facility_id = ANY(v_owned_facility_ids)
          AND technician_profile_id = v_profile.id
          AND role = 'OWNER'
          AND status IS DISTINCT FROM 'RESIGNED';

        UPDATE public.technician_profiles
        SET primary_facility_id = NULL,
            updated_at = pg_catalog.now()
        WHERE primary_facility_id = ANY(v_owned_facility_ids);
      END IF;

      IF v_profile.role = 'technician'::public.user_role THEN
        UPDATE public.technician_profiles
        SET is_available = FALSE,
            phone = NULL,
            primary_facility_id = NULL,
            updated_at = pg_catalog.now()
        WHERE profile_id = v_profile.id;
      END IF;

      DELETE FROM public.facility_memberships
      WHERE technician_profile_id = v_profile.id
        AND role <> 'OWNER'
        AND status = 'INVITED';

      UPDATE public.facility_memberships
      SET status = 'RESIGNED',
          updated_at = pg_catalog.now()
      WHERE technician_profile_id = v_profile.id
        AND role <> 'OWNER'
        AND status IN ('ACTIVE', 'SUSPENDED');

      DELETE FROM public.profile_contacts WHERE profile_id = v_profile.id;
      DELETE FROM public.profile_auth_secrets WHERE profile_id = v_profile.id;

      UPDATE public.profiles
      SET full_name = 'Former Member',
          phone = NULL,
          village = NULL,
          email = NULL,
          auth_user_id = NULL,
          updated_at = pg_catalog.now()
      WHERE id = v_profile.id;

      DELETE FROM auth.users WHERE id = v_user_id;
    ELSE
      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      DELETE FROM public.preventive_alert_states
      WHERE farmer_id = v_profile.id
         OR equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      DELETE FROM public.external_maintenance_logs
      WHERE farmer_id = v_profile.id
         OR equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      DELETE FROM public.equipment_hour_logs
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      DELETE FROM public.equipment_hour_corrections
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      IF v_profile.role = 'farmer'::public.user_role THEN
        DELETE FROM public.equipment WHERE farmer_id = v_profile.id;
      ELSIF v_profile.role = 'technician'::public.user_role THEN
        DELETE FROM public.technician_profiles WHERE profile_id = v_profile.id;
      END IF;

      DELETE FROM public.facility_memberships
      WHERE technician_profile_id = v_profile.id
        AND role <> 'OWNER';

      DELETE FROM public.profile_contacts WHERE profile_id = v_profile.id;
      DELETE FROM public.profile_auth_secrets WHERE profile_id = v_profile.id;
      DELETE FROM public.profiles WHERE id = v_profile.id;
      DELETE FROM auth.users WHERE id = v_user_id;
    END IF;

    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
    RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'anonymized', v_has_restrictive_dependencies,
    'message', CASE
      WHEN v_has_restrictive_dependencies THEN 'Account anonymized and personal identifiers scrubbed while preserving audit trail.'
      ELSE 'Account permanently deleted.'
    END
  );
END;
$$;

ALTER FUNCTION public.delete_user_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated, service_role;
