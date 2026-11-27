-- ==============================================================================
-- TerraByte Phase 15 -- Milestone M7: Catalog Admin, Self-Service & Data Parity
-- Migration: 20261113000000_phase15_m7_catalog_admin_and_self_service.sql (#55)
--
-- Approved Decisions: M7-D1 (Staging first; Production untouched until Phase 17),
--                     M7-D2 (Option 2A: hard-delete clean equipment / soft-archive with history),
--                     M7-D3 (Option 3A: zero visible demo badges; demo reset gated)
--
-- Scope:
--   0. Statement-0 read-only PG17 ownership & privilege preflight (42501 fail-closed).
--   1. Additive columns (0 new tables -> 33 / 33 RLS public tables invariant):
--      - public.technician_profiles.bio TEXT (<= 500 chars)
--      - public.equipment.archived_at TIMESTAMPTZ NULL + partial active index
--   2. Forward-update guards & maintenance evaluation:
--      - public.guard_equipment_mutation() -> 'farmer_archive' scoped update
--      - public.guard_external_maintenance_logs_mutation() -> 'farmer_amend' update/delete
--      - public.evaluate_equipment_maintenance_alerts(UUID) -> skip archived equipment
--   3. Farmer self-service RPCs (OWNER TO postgres, SECURITY DEFINER SET search_path = ''):
--      - delete_farmer_equipment(UUID)
--      - amend_farmer_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT)
--      - delete_farmer_external_maintenance(UUID)
--   4. Technician self-profile RPC:
--      - update_technician_self_profile(TEXT, TEXT, TEXT, TEXT[], TEXT[])
--   5. Admin Farmers Directory RPCs (zero access to public.profile_auth_secrets):
--      - admin_list_farmers(TEXT)
--      - admin_get_farmer_detail(UUID)
--   6. Admin Preventive & Advisory Catalog Manager RPCs (ADR-010 enforced):
--      - admin_save_preventive_rule(...)
--      - admin_save_vidarbha_advisory(...)
--      - admin_save_preventive_package(...)
--      - admin_save_checklist_template(...)
--      - admin_delete_catalog_item(TEXT, UUID)
--   7. Forward-update reset_demo_data() -> restore archived_at = NULL on canonical e1..e3.
--
-- Immutable Migrations Preserved (Zero edits): #01..#54.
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
    'preventive_alert_states',
    'preventive_service_packages',
    'checklist_templates',
    'repair_checklist_items',
    'offline_mutation_receipts'
  ];
  v_required_tables TEXT[] := ARRAY[
    'profiles',
    'profile_contacts',
    'profile_auth_secrets',
    'technician_profiles',
    'technician_reviews',
    'equipment',
    'equipment_hour_logs',
    'equipment_hour_corrections',
    'repair_facilities',
    'facility_memberships',
    'facility_bay_reservations',
    'repair_requests',
    'repair_assignment_history',
    'repair_dispatch_locations',
    'repair_messages',
    'repair_notes',
    'repair_timeline',
    'quotes',
    'quote_items',
    'service_history',
    'notifications',
    'service_centre_parts',
    'service_centre_part_requests',
    'service_centre_part_sales',
    'service_centre_stock_audit',
    'preventive_maintenance_rules',
    'vidarbha_crop_advisories',
    'external_maintenance_logs',
    'preventive_alert_states',
    'preventive_service_packages',
    'checklist_templates',
    'repair_checklist_items',
    'offline_mutation_receipts'
  ];
  v_expected_routines TEXT[] := ARRAY[
    'current_profile_id',
    'current_user_role',
    'guard_equipment_mutation',
    'guard_external_maintenance_logs_mutation',
    'guard_technician_profile_mutation',
    'evaluate_equipment_maintenance_alerts',
    'record_external_maintenance',
    'fn_validate_preventive_package',
    'reset_demo_data',
    'delete_user_account'
  ];
  v_found_count INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') THEN
    RAISE EXCEPTION 'M7 Preflight: Required schema public does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth') THEN
    RAISE EXCEPTION 'M7 Preflight: Required schema auth does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    RAISE EXCEPTION 'M7 Preflight: Target role postgres does not exist.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE) INTO v_role_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = v_role;

  IF v_role NOT IN ('postgres', 'supabase_admin') OR (v_role = 'supabase_admin' AND NOT v_role_is_super) THEN
    RAISE EXCEPTION 'M7 Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF pg_catalog.to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'M7 Preflight: Required relation public.% does not exist.', v_tbl
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  SELECT pg_catalog.count(DISTINCT p.proname) INTO v_found_count
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = ANY(v_expected_routines);

  IF v_found_count < pg_catalog.cardinality(v_expected_routines) THEN
    RAISE EXCEPTION 'M7 Preflight: Missing required M1-M5 routines (found % of %).',
      v_found_count, pg_catalog.cardinality(v_expected_routines)
      USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(v_role_is_super, FALSE) THEN
    FOR v_owner IN
      SELECT tableowner
      FROM pg_catalog.pg_tables
      WHERE schemaname = 'public'
        AND tablename = ANY(v_aligned_tables)
    LOOP
      IF v_owner <> 'postgres' THEN
        RAISE EXCEPTION 'M7 Preflight: Tableowner is %, expected postgres', v_owner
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
        RAISE EXCEPTION 'M7 Preflight: Routine public.% owner is %, expected postgres',
          v_routine.proname, v_routine.routine_owner
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. ADDITIVE SCHEMA ADJUSTMENTS (0 NEW TABLES; OWNERSHIP PRESERVED)
-- ------------------------------------------------------------------------------

-- 1a. public.technician_profiles.bio (optional self-authored workshop summary)
ALTER TABLE public.technician_profiles
  ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.technician_profiles'::regclass
      AND conname = 'technician_profiles_bio_length_check'
  ) THEN
    ALTER TABLE public.technician_profiles
      ADD CONSTRAINT technician_profiles_bio_length_check
      CHECK (bio IS NULL OR pg_catalog.char_length(pg_catalog.btrim(bio)) <= 500);
  END IF;
END $$;

-- 1b. public.equipment.archived_at (M7-D2 Option 2A: safe archive when history exists)
ALTER TABLE public.equipment
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_equipment_farmer_active
  ON public.equipment(farmer_id)
  WHERE archived_at IS NULL;

-- ------------------------------------------------------------------------------
-- 2. FORWARD-UPDATE GUARDS & ALERT EVALUATOR
-- ------------------------------------------------------------------------------

-- 2a. guard_equipment_mutation(): add scoped 'farmer_archive' operation for archived_at
CREATE OR REPLACE FUNCTION public.guard_equipment_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_op TEXT := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_teardown TEXT := pg_catalog.current_setting('terrabyte.allow_governed_teardown', true);
  v_identity_changed BOOLEAN;
  v_profile_changed BOOLEAN;
  v_hours_changed BOOLEAN;
  v_baseline_changed BOOLEAN;
  v_status_changed BOOLEAN;
  v_immobile_changed BOOLEAN;
  v_archive_changed BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 THEN
      RAISE EXCEPTION 'INVALID_HOURS: Operating hours must be between 0 and 100000.'
        USING ERRCODE = '22000';
    END IF;

    IF CURRENT_USER <> 'postgres' OR v_op IS DISTINCT FROM 'governed_teardown' THEN
      IF NEW.status IS DISTINCT FROM 'Operational'::public.equipment_status THEN
        RAISE EXCEPTION 'FORBIDDEN_INITIAL_STATUS: New equipment must register as Operational.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.is_immobile IS DISTINCT FROM FALSE THEN
        RAISE EXCEPTION 'FORBIDDEN_INITIAL_IMMOBILE: New equipment cannot register as immobile.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_INITIAL_ARCHIVE: New equipment cannot register as archived.'
          USING ERRCODE = '42501';
      END IF;
      IF CURRENT_USER <> 'postgres' THEN
        NEW.baseline_hours := NEW.operating_hours;
        NEW.baseline_established_at := CURRENT_DATE;
        NEW.last_meter_source := 'INITIAL_REGISTRATION';
        NEW.hours_updated_at := pg_catalog.now();
      END IF;
    ELSE
      IF v_teardown IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'FORBIDDEN_GOVERNED_TEARDOWN_GUC: Missing allow_governed_teardown marker.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER <> 'postgres' OR v_op IS DISTINCT FROM 'governed_teardown' OR v_teardown IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_EQUIPMENT_DELETE: Direct or unscoped equipment deletion is forbidden.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  v_identity_changed :=
    NEW.id IS DISTINCT FROM OLD.id OR
    NEW.farmer_id IS DISTINCT FROM OLD.farmer_id OR
    NEW.type IS DISTINCT FROM OLD.type OR
    NEW.make IS DISTINCT FROM OLD.make OR
    NEW.model IS DISTINCT FROM OLD.model OR
    NEW.year IS DISTINCT FROM OLD.year OR
    NEW.serial_number IS DISTINCT FROM OLD.serial_number OR
    NEW.demo_code IS DISTINCT FROM OLD.demo_code OR
    NEW.created_at IS DISTINCT FROM OLD.created_at;

  v_profile_changed :=
    NEW.photo_url IS DISTINCT FROM OLD.photo_url OR
    NEW.primary_crop IS DISTINCT FROM OLD.primary_crop OR
    NEW.maintenance_profile IS DISTINCT FROM OLD.maintenance_profile;

  v_hours_changed :=
    NEW.operating_hours IS DISTINCT FROM OLD.operating_hours OR
    NEW.hours_updated_at IS DISTINCT FROM OLD.hours_updated_at OR
    NEW.hours_updated_by IS DISTINCT FROM OLD.hours_updated_by OR
    NEW.last_meter_source IS DISTINCT FROM OLD.last_meter_source;

  v_baseline_changed :=
    NEW.baseline_hours IS DISTINCT FROM OLD.baseline_hours OR
    NEW.baseline_established_at IS DISTINCT FROM OLD.baseline_established_at;

  v_status_changed := NEW.status IS DISTINCT FROM OLD.status;
  v_immobile_changed := NEW.is_immobile IS DISTINCT FROM OLD.is_immobile;
  v_archive_changed := NEW.archived_at IS DISTINCT FROM OLD.archived_at;

  IF v_op IS NULL THEN
    IF v_identity_changed OR v_hours_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed OR v_archive_changed THEN
      IF CURRENT_USER <> 'postgres' THEN
        RAISE EXCEPTION 'FORBIDDEN_EQUIPMENT_MUTATION: Direct modification of protected equipment fields is denied.'
          USING ERRCODE = '42501';
      ELSE
        RAISE EXCEPTION 'UNSCOPED_EQUIPMENT_MUTATION: postgres context requires explicit terrabyte.equipment_op scope.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF CURRENT_USER <> 'postgres' THEN
    RAISE EXCEPTION 'FORBIDDEN_SPOOFED_EQUIPMENT_OP: Session GUC terrabyte.equipment_op does not grant authorization.'
      USING ERRCODE = '42501';
  END IF;

  IF v_op = 'hour_log' THEN
    IF v_identity_changed OR v_profile_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: hour_log cannot modify non-meter columns.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.operating_hours < OLD.operating_hours THEN
      RAISE EXCEPTION 'INVALID_HOUR_LOG_DIRECTION: hour_log requires monotonic 0..100000 hours.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'hour_correction' THEN
    IF v_identity_changed OR v_profile_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: hour_correction cannot modify non-meter columns.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.operating_hours >= OLD.operating_hours THEN
      RAISE EXCEPTION 'INVALID_HOUR_CORRECTION_DIRECTION: hour_correction requires strictly lower hours.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'admin_moderation' THEN
    IF v_identity_changed OR v_profile_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: admin_moderation cannot modify baseline/status/immobility/archive.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.operating_hours = OLD.operating_hours THEN
      RAISE EXCEPTION 'INVALID_MODERATION_HOURS'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'meter_replacement_moderation' THEN
    IF v_identity_changed OR v_profile_changed OR v_status_changed OR v_immobile_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: meter_replacement_moderation cannot alter status/immobility/archive.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.baseline_hours IS DISTINCT FROM NEW.operating_hours THEN
      RAISE EXCEPTION 'INVALID_METER_REPLACEMENT_ANCHOR'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'baseline_init' THEN
    IF v_identity_changed OR v_profile_changed OR NEW.operating_hours IS DISTINCT FROM OLD.operating_hours OR v_status_changed OR v_immobile_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: baseline_init may only initialize baseline metadata.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'lifecycle_status' THEN
    IF v_identity_changed OR v_profile_changed OR v_hours_changed OR v_baseline_changed OR v_immobile_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: lifecycle_status may only update status and updated_at.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'immobility_sync' THEN
    IF v_identity_changed OR v_profile_changed OR v_hours_changed OR v_baseline_changed OR v_status_changed OR v_archive_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: immobility_sync may only update is_immobile and updated_at.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.is_immobile IS NULL THEN
      RAISE EXCEPTION 'INVALID_IMMOBILITY_FLAG'
        USING ERRCODE = '22000';
    END IF;
  ELSIF v_op = 'farmer_archive' THEN
    IF v_identity_changed OR v_profile_changed OR v_hours_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: farmer_archive may only update archived_at and updated_at.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'governed_teardown' THEN
    IF v_teardown IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_GOVERNED_TEARDOWN_GUC'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'UNRECOGNIZED_EQUIPMENT_OP: %', v_op
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_equipment_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_equipment_mutation() FROM PUBLIC, anon;

-- 2b. guard_external_maintenance_logs_mutation(): allow postgres 'farmer_amend' only for unverified logs
CREATE OR REPLACE FUNCTION public.guard_external_maintenance_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_td TEXT := pg_catalog.current_setting('terrabyte.allow_governed_teardown', true);
  v_ext_op TEXT := NULLIF(pg_catalog.current_setting('terrabyte.external_log_op', true), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER <> 'postgres' OR (v_td IS DISTINCT FROM 'on' AND v_ext_op IS DISTINCT FROM 'farmer_amend') THEN
      RAISE EXCEPTION 'FORBIDDEN_EXTERNAL_LOG_DELETE: External maintenance logs are immutable.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE': permit strictly scoped farmer self-amendment via postgres DEFINER RPC
  IF CURRENT_USER = 'postgres'
     AND v_ext_op = 'farmer_amend'
     AND OLD.verification_status = 'FARMER_REPORTED_UNVERIFIED'
     AND NEW.verification_status = 'FARMER_REPORTED_UNVERIFIED'
     AND NEW.id = OLD.id
     AND NEW.equipment_id = OLD.equipment_id
     AND NEW.farmer_id = OLD.farmer_id THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'FORBIDDEN_EXTERNAL_LOG_UPDATE: Direct modification of external maintenance logs is forbidden.'
    USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.guard_external_maintenance_logs_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_external_maintenance_logs_mutation() FROM PUBLIC, anon;

-- 2c. evaluate_equipment_maintenance_alerts(UUID): skip archived machines cleanly
CREATE OR REPLACE FUNCTION public.evaluate_equipment_maintenance_alerts(
  p_equipment_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_is_internal BOOLEAN := (CURRENT_USER = 'postgres' AND v_caller_id IS NULL);
  v_eq RECORD;
  v_rule RECORD;
  v_existing RECORD;
  v_prev_resolved RECORD;
  v_resolved_profile TEXT;
  v_anchor_hours INTEGER;
  v_anchor_date DATE;
  v_anchor_source TEXT;
  v_anchor_sh_id UUID;
  v_anchor_ext_id UUID;
  v_carried INTEGER;
  v_elapsed_hours INTEGER;
  v_elapsed_days INTEGER;
  v_hour_sev TEXT;
  v_day_sev TEXT;
  v_new_sev TEXT;
  v_rank_new INT;
  v_rank_notified INT;
  v_target_hours INTEGER;
  v_target_date DATE;
  v_should_notify BOOLEAN;
  v_alerts_active INT := 0;
  v_notifications_sent INT := 0;
  v_snoozed_resumed INT := 0;
  v_evaluated_machines INT := 0;
  v_now TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF NOT v_is_internal THEN
    IF v_caller_id IS NULL THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
    END IF;

    IF p_equipment_id IS NOT NULL THEN
      IF v_caller_role = 'farmer' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.equipment e
          WHERE e.id = p_equipment_id AND e.farmer_id = v_caller_id
        ) THEN
          RAISE EXCEPTION 'UNAUTHORIZED: Equipment not found or not owned by caller.' USING ERRCODE = '42501';
        END IF;
      ELSIF v_caller_role = 'technician' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.repair_requests r
          WHERE r.equipment_id = p_equipment_id
            AND r.technician_id = v_caller_id
            AND r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')
        ) THEN
          RAISE EXCEPTION 'UNAUTHORIZED: Technician has no active accepted repair for this equipment.' USING ERRCODE = '42501';
        END IF;
      ELSIF v_caller_role NOT IN ('admin', 'service_centre') THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Insufficient role to evaluate maintenance alerts.' USING ERRCODE = '42501';
      END IF;
    ELSE
      IF v_caller_role NOT IN ('farmer', 'admin', 'service_centre') THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Batch alert evaluation restricted to owning farmer or admin.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- Canonical lock order: public.equipment ASC FOR UPDATE (non-archived machines only)
  FOR v_eq IN
    SELECT e.id, e.farmer_id, e.type, e.make, e.model, e.maintenance_profile,
           e.operating_hours, e.baseline_hours, e.baseline_established_at
    FROM public.equipment e
    WHERE e.archived_at IS NULL
      AND (
        (p_equipment_id IS NOT NULL AND e.id = p_equipment_id)
        OR (p_equipment_id IS NULL AND (
             v_is_internal
             OR v_caller_role IN ('admin', 'service_centre')
             OR e.farmer_id = v_caller_id
           ))
      )
    ORDER BY e.id ASC
    FOR UPDATE
  LOOP
    v_evaluated_machines := v_evaluated_machines + 1;
    v_resolved_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);

    PERFORM 1 FROM public.preventive_alert_states
    WHERE equipment_id = v_eq.id
      AND status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
    ORDER BY id ASC
    FOR UPDATE;

    FOR v_rule IN
      SELECT r.*
      FROM public.preventive_maintenance_rules r
      WHERE r.is_active = TRUE
        AND r.source_verified = TRUE
        AND r.maintenance_profile = v_resolved_profile
      ORDER BY r.sort_order ASC, r.rule_code ASC
    LOOP
      SELECT * INTO v_existing
      FROM public.preventive_alert_states pas
      WHERE pas.equipment_id = v_eq.id
        AND pas.rule_id = v_rule.id
        AND pas.status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
      LIMIT 1;

      IF FOUND AND v_existing.status = 'SNOOZED'
         AND v_existing.snoozed_until IS NOT NULL
         AND v_existing.snoozed_until > v_now THEN
        UPDATE public.preventive_alert_states
        SET last_evaluated_at = v_now,
            updated_at = v_now
        WHERE id = v_existing.id;
        CONTINUE;
      END IF;

      IF FOUND AND v_existing.status = 'SNOOZED' THEN
        v_snoozed_resumed := v_snoozed_resumed + 1;
        UPDATE public.preventive_alert_states
        SET snoozed_until = NULL,
            snooze_note = NULL,
            updated_at = v_now
        WHERE id = v_existing.id;
      END IF;

      IF v_existing.id IS NOT NULL THEN
        v_anchor_hours := v_existing.cycle_anchor_hours;
        v_anchor_date := v_existing.cycle_anchor_date;
        v_anchor_source := v_existing.anchor_source;
        v_anchor_sh_id := v_existing.anchor_service_history_id;
        v_anchor_ext_id := v_existing.anchor_external_log_id;
        v_carried := v_existing.carried_elapsed_hours;
      ELSE
        SELECT pas.cycle_anchor_hours, pas.cycle_anchor_date, pas.anchor_source,
               pas.anchor_service_history_id, pas.anchor_external_log_id
        INTO v_prev_resolved
        FROM public.preventive_alert_states pas
        WHERE pas.equipment_id = v_eq.id
          AND pas.rule_id = v_rule.id
          AND pas.status IN ('RESOLVED_TERRABYTE', 'RESOLVED_EXTERNAL')
        ORDER BY pas.cycle_anchor_date DESC, pas.cycle_anchor_hours DESC, pas.resolved_at DESC NULLS LAST
        LIMIT 1;

        IF FOUND THEN
          v_anchor_hours := v_prev_resolved.cycle_anchor_hours;
          v_anchor_date := v_prev_resolved.cycle_anchor_date;
          v_anchor_source := v_prev_resolved.anchor_source;
          v_anchor_sh_id := v_prev_resolved.anchor_service_history_id;
          v_anchor_ext_id := v_prev_resolved.anchor_external_log_id;
        ELSE
          v_anchor_hours := COALESCE(v_eq.baseline_hours, 0);
          v_anchor_date := COALESCE(v_eq.baseline_established_at, CURRENT_DATE);
          v_anchor_source := 'EQUIPMENT_BASELINE';
          v_anchor_sh_id := NULL;
          v_anchor_ext_id := NULL;
        END IF;
        v_carried := 0;
      END IF;

      v_elapsed_hours := GREATEST(0, COALESCE(v_eq.operating_hours, 0) - v_anchor_hours) + COALESCE(v_carried, 0);
      v_elapsed_days := GREATEST(0, (CURRENT_DATE - v_anchor_date));

      v_hour_sev := NULL;
      IF v_rule.interval_hours IS NOT NULL THEN
        IF v_elapsed_hours >= (v_rule.interval_hours + v_rule.overdue_grace_hours) THEN
          v_hour_sev := 'OVERDUE';
        ELSIF v_elapsed_hours >= v_rule.interval_hours THEN
          v_hour_sev := 'DUE';
        ELSIF v_elapsed_hours >= GREATEST(0, v_rule.interval_hours - v_rule.due_soon_hours) THEN
          v_hour_sev := 'DUE_SOON';
        END IF;
        v_target_hours := GREATEST(0, v_anchor_hours + GREATEST(0, v_rule.interval_hours - COALESCE(v_carried, 0)));
      ELSE
        v_target_hours := NULL;
      END IF;

      v_day_sev := NULL;
      IF v_rule.max_days_fallback IS NOT NULL THEN
        IF v_elapsed_days >= (v_rule.max_days_fallback + v_rule.overdue_grace_days) THEN
          v_day_sev := 'OVERDUE';
        ELSIF v_elapsed_days >= v_rule.max_days_fallback THEN
          v_day_sev := 'DUE';
        ELSIF v_elapsed_days >= GREATEST(0, v_rule.max_days_fallback - v_rule.due_soon_days) THEN
          v_day_sev := 'DUE_SOON';
        END IF;
        v_target_date := v_anchor_date + v_rule.max_days_fallback;
      ELSE
        v_target_date := NULL;
      END IF;

      v_new_sev := CASE
        WHEN v_hour_sev = 'OVERDUE' OR v_day_sev = 'OVERDUE' THEN 'OVERDUE'
        WHEN v_hour_sev = 'DUE' OR v_day_sev = 'DUE' THEN 'DUE'
        WHEN v_hour_sev = 'DUE_SOON' OR v_day_sev = 'DUE_SOON' THEN 'DUE_SOON'
        ELSE NULL
      END;

      IF v_new_sev IS NULL THEN
        IF v_existing.id IS NOT NULL THEN
          IF COALESCE(v_existing.carried_elapsed_hours, 0) > 0 THEN
            UPDATE public.preventive_alert_states
            SET status = 'TRACKING',
                snoozed_until = NULL,
                snooze_note = NULL,
                last_notified_severity = NULL,
                target_hours = v_target_hours,
                target_date = v_target_date,
                last_evaluated_at = v_now,
                updated_at = v_now
            WHERE id = v_existing.id;
          ELSE
            DELETE FROM public.preventive_alert_states WHERE id = v_existing.id;
          END IF;
        END IF;
        CONTINUE;
      END IF;

      v_alerts_active := v_alerts_active + 1;

      v_rank_new := CASE v_new_sev WHEN 'DUE_SOON' THEN 1 WHEN 'DUE' THEN 2 WHEN 'OVERDUE' THEN 3 ELSE 0 END;
      v_rank_notified := CASE COALESCE(v_existing.last_notified_severity, '')
        WHEN 'DUE_SOON' THEN 1 WHEN 'DUE' THEN 2 WHEN 'OVERDUE' THEN 3 ELSE 0 END;

      v_should_notify := FALSE;
      IF v_existing.id IS NULL THEN
        v_should_notify := TRUE;
      ELSIF v_existing.status = 'SNOOZED' THEN
        IF v_new_sev IN ('DUE', 'OVERDUE') OR v_rank_new > v_rank_notified THEN
          v_should_notify := TRUE;
        END IF;
      ELSIF v_rank_new > v_rank_notified THEN
        v_should_notify := TRUE;
      END IF;

      IF v_existing.id IS NULL THEN
        INSERT INTO public.preventive_alert_states (
          equipment_id, farmer_id, rule_id, status,
          cycle_anchor_hours, carried_elapsed_hours, cycle_anchor_date, anchor_source,
          anchor_service_history_id, anchor_external_log_id,
          target_hours, target_date,
          last_notified_severity, last_evaluated_at, created_at, updated_at
        ) VALUES (
          v_eq.id, v_eq.farmer_id, v_rule.id, v_new_sev,
          v_anchor_hours, 0, v_anchor_date, v_anchor_source,
          v_anchor_sh_id, v_anchor_ext_id,
          v_target_hours, v_target_date,
          CASE WHEN v_should_notify THEN v_new_sev ELSE NULL END,
          v_now, v_now, v_now
        );
      ELSE
        UPDATE public.preventive_alert_states
        SET status = v_new_sev,
            snoozed_until = NULL,
            snooze_note = NULL,
            target_hours = v_target_hours,
            target_date = v_target_date,
            last_notified_severity = CASE
              WHEN v_should_notify THEN v_new_sev
              ELSE v_existing.last_notified_severity
            END,
            last_evaluated_at = v_now,
            updated_at = v_now
        WHERE id = v_existing.id;
      END IF;

      IF v_should_notify THEN
        v_notifications_sent := v_notifications_sent + 1;
        INSERT INTO public.notifications (
          recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
        ) VALUES (
          'farmer'::public.user_role,
          v_eq.farmer_id,
          'Preventive maintenance ' || v_new_sev || ' for ' || v_eq.make || ' ' || v_eq.model || ': ' || v_rule.title_en || '.',
          '/farmer/equipment/' || v_eq.id::text,
          FALSE,
          v_now
        );
      END IF;
    END LOOP;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'evaluated_machines', v_evaluated_machines,
    'active_alerts', v_alerts_active,
    'notifications_sent', v_notifications_sent,
    'snoozed_resumed', v_snoozed_resumed
  );
END;
$$;

ALTER FUNCTION public.evaluate_equipment_maintenance_alerts(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.evaluate_equipment_maintenance_alerts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_equipment_maintenance_alerts(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. FARMER SELF-SERVICE RPCS
-- ------------------------------------------------------------------------------

-- 3a. delete_farmer_equipment(p_equipment_id UUID) -> M7-D2 Option 2A
CREATE OR REPLACE FUNCTION public.delete_farmer_equipment(
  p_equipment_id UUID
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
  v_active_repairs INT := 0;
  v_total_repairs INT := 0;
  v_service_history_count INT := 0;
  v_prev_op TEXT;
  v_prev_td TEXT;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role <> 'farmer' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the owning farmer can remove equipment.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order: public.equipment FOR UPDATE
  SELECT e.id, e.farmer_id, e.archived_at
  INTO v_eq
  FROM public.equipment e
  WHERE e.id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.'
      USING ERRCODE = '02000';
  END IF;

  IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You do not own this equipment.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*)::int,
         pg_catalog.count(*) FILTER (WHERE r.status::text NOT IN ('COMPLETED', 'CANCELLED'))::int
  INTO v_total_repairs, v_active_repairs
  FROM public.repair_requests r
  WHERE r.equipment_id = p_equipment_id;

  IF v_active_repairs > 0 THEN
    RAISE EXCEPTION 'ACTIVE_REPAIR_EXISTS: Complete or cancel open repairs before removing this machine.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT pg_catalog.count(*)::int
  INTO v_service_history_count
  FROM public.service_history sh
  WHERE sh.equipment_id = p_equipment_id;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_prev_td := NULLIF(pg_catalog.current_setting('terrabyte.allow_governed_teardown', true), '');

  BEGIN
    IF v_total_repairs = 0 AND v_service_history_count = 0 THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);
      PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);

      DELETE FROM public.preventive_alert_states WHERE equipment_id = p_equipment_id;
      DELETE FROM public.external_maintenance_logs WHERE equipment_id = p_equipment_id;
      DELETE FROM public.equipment_hour_logs WHERE equipment_id = p_equipment_id;
      DELETE FROM public.equipment_hour_corrections WHERE equipment_id = p_equipment_id;
      DELETE FROM public.equipment WHERE id = p_equipment_id;

      PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);

      RETURN pg_catalog.jsonb_build_object(
        'action', 'DELETED',
        'equipment_id', p_equipment_id
      );
    ELSE
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'farmer_archive', true);

      DELETE FROM public.preventive_alert_states
      WHERE equipment_id = p_equipment_id
        AND status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED');

      UPDATE public.equipment
      SET archived_at = COALESCE(archived_at, pg_catalog.now()),
          updated_at = pg_catalog.now()
      WHERE id = p_equipment_id;

      PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);

      RETURN pg_catalog.jsonb_build_object(
        'action', 'ARCHIVED',
        'equipment_id', p_equipment_id
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;
END;
$$;

ALTER FUNCTION public.delete_farmer_equipment(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_farmer_equipment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_farmer_equipment(UUID) TO authenticated;

-- 3b. amend_farmer_external_maintenance(...)
CREATE OR REPLACE FUNCTION public.amend_farmer_external_maintenance(
  p_log_id UUID,
  p_service_date DATE,
  p_meter_hours_at_service INTEGER,
  p_work_summary TEXT,
  p_rule_id UUID DEFAULT NULL,
  p_provider_note TEXT DEFAULT NULL
)
RETURNS public.external_maintenance_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_log RECORD;
  v_eq RECORD;
  v_rule RECORD;
  v_resolved_profile TEXT;
  v_clean_summary TEXT := pg_catalog.btrim(COALESCE(p_work_summary, ''));
  v_clean_note TEXT := NULLIF(pg_catalog.btrim(p_provider_note), '');
  v_min_service_date DATE;
  v_sync_status TEXT;
  v_latest_anchor RECORD;
  v_is_newer_anchor BOOLEAN := FALSE;
  v_open_alert RECORD;
  v_updated public.external_maintenance_logs;
  v_prev_op TEXT;
  v_prev_ext_op TEXT;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role <> 'farmer' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the owning farmer can amend external maintenance.'
      USING ERRCODE = '42501';
  END IF;

  IF p_log_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: External maintenance log ID is required.'
      USING ERRCODE = '22000';
  END IF;

  IF p_meter_hours_at_service IS NULL OR p_meter_hours_at_service < 0 OR p_meter_hours_at_service > 100000 THEN
    RAISE EXCEPTION 'INVALID_HOURS: Meter hours must be between 0 and 100000.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_clean_summary) < 5 OR pg_catalog.char_length(v_clean_summary) > 500 THEN
    RAISE EXCEPTION 'INVALID_WORK_SUMMARY: Work summary must be between 5 and 500 characters.'
      USING ERRCODE = '22000';
  END IF;

  IF v_clean_note IS NOT NULL AND pg_catalog.char_length(v_clean_note) > 500 THEN
    RAISE EXCEPTION 'INVALID_PROVIDER_NOTE: Provider note must be 500 characters or fewer.'
      USING ERRCODE = '22000';
  END IF;

  SELECT eml.equipment_id
  INTO v_log
  FROM public.external_maintenance_logs eml
  WHERE eml.id = p_log_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: External maintenance log not found.'
      USING ERRCODE = '02000';
  END IF;

  -- Canonical Lock Order: public.equipment -> external_maintenance_logs -> preventive_alert_states
  SELECT e.id, e.farmer_id, e.type, e.maintenance_profile, e.operating_hours,
         e.baseline_established_at, e.year, e.created_at, e.archived_at
  INTO v_eq
  FROM public.equipment e
  WHERE e.id = v_log.equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You do not own this equipment.' USING ERRCODE = '42501';
  END IF;

  IF v_eq.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'EQUIPMENT_ARCHIVED: Archived equipment logs cannot be amended.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_log
  FROM public.external_maintenance_logs eml
  WHERE eml.id = p_log_id
  FOR UPDATE;

  IF v_log.farmer_id IS DISTINCT FROM v_caller_id OR v_log.verification_status <> 'FARMER_REPORTED_UNVERIFIED' THEN
    RAISE EXCEPTION 'FORBIDDEN_EXTERNAL_LOG_UPDATE: Only unverified farmer-reported logs may be amended.'
      USING ERRCODE = '42501';
  END IF;

  v_min_service_date := LEAST(
    v_eq.created_at::date,
    COALESCE(v_eq.baseline_established_at, v_eq.created_at::date),
    pg_catalog.make_date(COALESCE(v_eq.year, EXTRACT(YEAR FROM v_eq.created_at)::int), 1, 1)
  );

  IF p_service_date IS NULL OR p_service_date > CURRENT_DATE OR p_service_date < v_min_service_date THEN
    RAISE EXCEPTION 'INVALID_SERVICE_DATE: Service date must be between % and today (%).',
      v_min_service_date, CURRENT_DATE
      USING ERRCODE = '22000';
  END IF;

  IF p_rule_id IS NOT NULL THEN
    v_resolved_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);
    SELECT * INTO v_rule
    FROM public.preventive_maintenance_rules r
    WHERE r.id = p_rule_id;

    IF NOT FOUND OR NOT v_rule.is_active OR NOT v_rule.source_verified
       OR v_rule.maintenance_profile IS DISTINCT FROM v_resolved_profile THEN
      RAISE EXCEPTION 'INVALID_RULE_TARGET: Rule must be active, verified, and match machine maintenance profile (%).',
        v_resolved_profile
        USING ERRCODE = '22000';
    END IF;
  END IF;

  IF p_service_date = CURRENT_DATE THEN
    IF p_meter_hours_at_service < v_eq.operating_hours THEN
      RAISE EXCEPTION 'DECREASE_REQUIRES_ADMIN_CORRECTION: Same-day meter (%) cannot be lower than current meter (%).',
        p_meter_hours_at_service, v_eq.operating_hours
        USING ERRCODE = 'P0001';
    ELSIF p_meter_hours_at_service = v_eq.operating_hours THEN
      v_sync_status := 'MATCHED_CURRENT_METER';
    ELSE
      v_sync_status := 'ADVANCED_CURRENT_METER';
    END IF;
  ELSE
    IF p_meter_hours_at_service <= v_eq.operating_hours THEN
      v_sync_status := 'HISTORICAL_RETAINED_BELOW_CURRENT';
    ELSE
      v_sync_status := 'HISTORICAL_CONFLICT_RETAINED';
    END IF;
  END IF;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_prev_ext_op := NULLIF(pg_catalog.current_setting('terrabyte.external_log_op', true), '');

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.external_log_op', 'farmer_amend', true);

    DELETE FROM public.preventive_alert_states
    WHERE anchor_external_log_id = p_log_id;

    UPDATE public.external_maintenance_logs
    SET rule_id = p_rule_id,
        service_date = p_service_date,
        meter_hours_at_service = p_meter_hours_at_service,
        meter_sync_status = v_sync_status,
        work_summary = v_clean_summary,
        provider_note = v_clean_note
    WHERE id = p_log_id
    RETURNING * INTO v_updated;

    IF v_sync_status = 'ADVANCED_CURRENT_METER' THEN
      INSERT INTO public.equipment_hour_logs (
        equipment_id, previous_hours, recorded_hours, entry_type,
        submitted_by, submitted_by_role, notes
      ) VALUES (
        v_eq.id, v_eq.operating_hours, p_meter_hours_at_service, 'EXTERNAL_MAINTENANCE_REPORT',
        v_caller_id, 'farmer', v_clean_summary
      );

      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'hour_log', true);
      UPDATE public.equipment
      SET operating_hours = p_meter_hours_at_service,
          hours_updated_at = pg_catalog.now(),
          hours_updated_by = v_caller_id,
          last_meter_source = 'EXTERNAL_MAINTENANCE_REPORT',
          updated_at = pg_catalog.now()
      WHERE id = v_eq.id;
    END IF;

    IF p_rule_id IS NOT NULL AND v_sync_status <> 'HISTORICAL_CONFLICT_RETAINED' THEN
      SELECT pas.cycle_anchor_date, pas.cycle_anchor_hours
      INTO v_latest_anchor
      FROM public.preventive_alert_states pas
      WHERE pas.equipment_id = v_eq.id
        AND pas.rule_id = p_rule_id
        AND pas.anchor_source IN ('TERRABYTE_VERIFIED', 'EXTERNAL_REPORTED')
      ORDER BY pas.cycle_anchor_date DESC, pas.cycle_anchor_hours DESC, pas.updated_at DESC
      LIMIT 1;

      IF NOT FOUND THEN
        v_is_newer_anchor := TRUE;
      ELSIF p_service_date > v_latest_anchor.cycle_anchor_date
            OR (p_service_date = v_latest_anchor.cycle_anchor_date AND p_meter_hours_at_service >= v_latest_anchor.cycle_anchor_hours) THEN
        v_is_newer_anchor := TRUE;
      ELSE
        v_is_newer_anchor := FALSE;
      END IF;

      IF v_is_newer_anchor THEN
        SELECT * INTO v_open_alert
        FROM public.preventive_alert_states pas
        WHERE pas.equipment_id = v_eq.id
          AND pas.rule_id = p_rule_id
          AND pas.status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
        FOR UPDATE;

        IF FOUND THEN
          UPDATE public.preventive_alert_states
          SET status = 'RESOLVED_EXTERNAL',
              cycle_anchor_hours = p_meter_hours_at_service,
              carried_elapsed_hours = 0,
              cycle_anchor_date = p_service_date,
              anchor_source = 'EXTERNAL_REPORTED',
              anchor_service_history_id = NULL,
              anchor_external_log_id = p_log_id,
              snoozed_until = NULL,
              snooze_note = NULL,
              linked_repair_request_id = NULL,
              last_notified_severity = NULL,
              resolved_at = pg_catalog.now(),
              updated_at = pg_catalog.now()
          WHERE id = v_open_alert.id;
        ELSE
          INSERT INTO public.preventive_alert_states (
            equipment_id, farmer_id, rule_id, status,
            cycle_anchor_hours, carried_elapsed_hours, cycle_anchor_date, anchor_source,
            anchor_external_log_id, resolved_at, last_evaluated_at
          ) VALUES (
            v_eq.id, v_caller_id, p_rule_id, 'RESOLVED_EXTERNAL',
            p_meter_hours_at_service, 0, p_service_date, 'EXTERNAL_REPORTED',
            p_log_id, pg_catalog.now(), pg_catalog.now()
          );
        END IF;
      END IF;
    END IF;

    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.external_log_op', COALESCE(v_prev_ext_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.external_log_op', COALESCE(v_prev_ext_op, ''), true);
    RAISE;
  END;

  PERFORM public.evaluate_equipment_maintenance_alerts(v_eq.id);
  RETURN v_updated;
END;
$$;

ALTER FUNCTION public.amend_farmer_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.amend_farmer_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.amend_farmer_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT) TO authenticated;

-- 3c. delete_farmer_external_maintenance(p_log_id UUID)
CREATE OR REPLACE FUNCTION public.delete_farmer_external_maintenance(
  p_log_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_log RECORD;
  v_eq RECORD;
  v_alerts_reset INT := 0;
  v_prev_ext_op TEXT;
  v_prev_td TEXT;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role <> 'farmer' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the owning farmer can delete external maintenance.'
      USING ERRCODE = '42501';
  END IF;

  IF p_log_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: External maintenance log ID is required.'
      USING ERRCODE = '22000';
  END IF;

  SELECT eml.equipment_id
  INTO v_log
  FROM public.external_maintenance_logs eml
  WHERE eml.id = p_log_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: External maintenance log not found.'
      USING ERRCODE = '02000';
  END IF;

  -- Canonical Lock Order: public.equipment -> external_maintenance_logs -> preventive_alert_states
  SELECT e.id, e.farmer_id, e.archived_at
  INTO v_eq
  FROM public.equipment e
  WHERE e.id = v_log.equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You do not own this equipment.' USING ERRCODE = '42501';
  END IF;

  IF v_eq.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'EQUIPMENT_ARCHIVED: Archived equipment logs cannot be deleted.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_log
  FROM public.external_maintenance_logs eml
  WHERE eml.id = p_log_id
  FOR UPDATE;

  IF v_log.farmer_id IS DISTINCT FROM v_caller_id OR v_log.verification_status <> 'FARMER_REPORTED_UNVERIFIED' THEN
    RAISE EXCEPTION 'FORBIDDEN_EXTERNAL_LOG_DELETE: Only unverified farmer-reported logs may be deleted.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.preventive_alert_states pas
  WHERE pas.equipment_id = v_eq.id
    AND pas.anchor_external_log_id = p_log_id
  ORDER BY pas.id ASC
  FOR UPDATE;

  v_prev_ext_op := NULLIF(pg_catalog.current_setting('terrabyte.external_log_op', true), '');
  v_prev_td := NULLIF(pg_catalog.current_setting('terrabyte.allow_governed_teardown', true), '');

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.external_log_op', 'farmer_amend', true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);

    WITH del_alerts AS (
      DELETE FROM public.preventive_alert_states
      WHERE anchor_external_log_id = p_log_id
      RETURNING id
    ) SELECT pg_catalog.count(*)::int INTO v_alerts_reset FROM del_alerts;

    DELETE FROM public.external_maintenance_logs
    WHERE id = p_log_id;

    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.external_log_op', COALESCE(v_prev_ext_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.external_log_op', COALESCE(v_prev_ext_op, ''), true);
    RAISE;
  END;

  PERFORM public.evaluate_equipment_maintenance_alerts(v_eq.id);

  RETURN pg_catalog.jsonb_build_object(
    'deleted', true,
    'log_id', p_log_id,
    'equipment_id', v_eq.id,
    'alerts_recalculated', v_alerts_reset
  );
END;
$$;

ALTER FUNCTION public.delete_farmer_external_maintenance(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_farmer_external_maintenance(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_farmer_external_maintenance(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. TECHNICIAN SELF-PROFILE RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_technician_self_profile(
  p_workshop_name TEXT,
  p_phone TEXT,
  p_bio TEXT DEFAULT NULL,
  p_brands TEXT[] DEFAULT NULL,
  p_skills TEXT[] DEFAULT NULL
)
RETURNS public.technician_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_clean_workshop TEXT := pg_catalog.btrim(COALESCE(p_workshop_name, ''));
  v_clean_phone TEXT := pg_catalog.btrim(COALESCE(p_phone, ''));
  v_phone_digits TEXT := pg_catalog.regexp_replace(v_clean_phone, '[^0-9]', '', 'g');
  v_clean_bio TEXT := NULLIF(pg_catalog.btrim(p_bio), '');
  v_clean_brands TEXT[];
  v_clean_skills TEXT[];
  v_row public.technician_profiles;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role <> 'technician' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only technicians can update their technician profile.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_clean_workshop) < 2 OR pg_catalog.char_length(v_clean_workshop) > 100 THEN
    RAISE EXCEPTION 'INVALID_WORKSHOP_NAME: Workshop name must be between 2 and 100 characters.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_phone_digits) < 10 OR pg_catalog.char_length(v_phone_digits) > 15 THEN
    RAISE EXCEPTION 'INVALID_PHONE: Contact phone must include 10 to 15 digits.'
      USING ERRCODE = '22000';
  END IF;

  IF v_clean_bio IS NOT NULL AND pg_catalog.char_length(v_clean_bio) > 500 THEN
    RAISE EXCEPTION 'INVALID_BIO: Workshop bio must be 500 characters or fewer.'
      USING ERRCODE = '22000';
  END IF;

  SELECT * INTO v_row
  FROM public.technician_profiles tp
  WHERE tp.profile_id = v_caller_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Technician profile record not found.'
      USING ERRCODE = '02000';
  END IF;

  IF p_brands IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.array_agg(clean_val ORDER BY first_ord), '{}'::TEXT[])
    INTO v_clean_brands
    FROM (
      SELECT pg_catalog.btrim(val) AS clean_val, MIN(ord) AS first_ord
      FROM pg_catalog.unnest(p_brands) WITH ORDINALITY AS u(val, ord)
      WHERE NULLIF(pg_catalog.btrim(val), '') IS NOT NULL
      GROUP BY pg_catalog.btrim(val)
    ) sub;

    IF pg_catalog.cardinality(v_clean_brands) > 12 THEN
      RAISE EXCEPTION 'INVALID_BRANDS_COUNT: Maximum 12 self-declared brands allowed.'
        USING ERRCODE = '22000';
    END IF;
  ELSE
    v_clean_brands := v_row.brands;
  END IF;

  IF p_skills IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.array_agg(clean_val ORDER BY first_ord), '{}'::TEXT[])
    INTO v_clean_skills
    FROM (
      SELECT pg_catalog.btrim(val) AS clean_val, MIN(ord) AS first_ord
      FROM pg_catalog.unnest(p_skills) WITH ORDINALITY AS u(val, ord)
      WHERE NULLIF(pg_catalog.btrim(val), '') IS NOT NULL
      GROUP BY pg_catalog.btrim(val)
    ) sub;

    IF pg_catalog.cardinality(v_clean_skills) > 12 THEN
      RAISE EXCEPTION 'INVALID_SKILLS_COUNT: Maximum 12 self-declared skills allowed.'
        USING ERRCODE = '22000';
    END IF;
  ELSE
    v_clean_skills := v_row.skills;
  END IF;

  UPDATE public.technician_profiles
  SET workshop_name = v_clean_workshop,
      phone = v_clean_phone,
      bio = v_clean_bio,
      brands = v_clean_brands,
      skills = v_clean_skills,
      updated_at = pg_catalog.now()
  WHERE profile_id = v_caller_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.update_technician_self_profile(TEXT, TEXT, TEXT, TEXT[], TEXT[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_technician_self_profile(TEXT, TEXT, TEXT, TEXT[], TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_technician_self_profile(TEXT, TEXT, TEXT, TEXT[], TEXT[]) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. ADMIN FARMERS DIRECTORY RPCS (ZERO ACCESS TO profile_auth_secrets)
-- ------------------------------------------------------------------------------

-- 5a. admin_list_farmers(p_search TEXT DEFAULT NULL) -> JSONB array
CREATE OR REPLACE FUNCTION public.admin_list_farmers(
  p_search TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_clean_search TEXT := NULLIF(pg_catalog.btrim(p_search), '');
  v_like_pattern TEXT;
  v_result JSONB;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to list farmers.'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_search IS NOT NULL THEN
    v_like_pattern := '%' ||
      pg_catalog.replace(
        pg_catalog.replace(
          pg_catalog.replace(v_clean_search, '\', '\\'),
          '%', '\%'
        ),
        '_', '\_'
      ) || '%';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', f.id,
        'full_name', f.full_name,
        'phone', f.contact_phone,
        'village', f.contact_village,
        'equipment_count', f.active_equipment_count,
        'archived_equipment_count', f.archived_equipment_count,
        'active_repair_count', f.active_repair_count,
        'total_repair_count', f.total_repair_count,
        'service_history_count', f.service_history_count,
        'created_at', f.created_at
      )
      ORDER BY f.active_repair_count DESC, f.total_repair_count DESC, f.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT
      p.id,
      p.full_name,
      COALESCE(pc.phone, p.phone) AS contact_phone,
      COALESCE(pc.village, p.village) AS contact_village,
      p.created_at,
      COALESCE(eq_agg.active_equipment_count, 0) AS active_equipment_count,
      COALESCE(eq_agg.archived_equipment_count, 0) AS archived_equipment_count,
      COALESCE(rep_agg.active_repair_count, 0) AS active_repair_count,
      COALESCE(rep_agg.total_repair_count, 0) AS total_repair_count,
      COALESCE(sh_agg.service_history_count, 0) AS service_history_count
    FROM public.profiles p
    LEFT JOIN public.profile_contacts pc ON pc.profile_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        pg_catalog.count(*) FILTER (WHERE e.archived_at IS NULL)::int AS active_equipment_count,
        pg_catalog.count(*) FILTER (WHERE e.archived_at IS NOT NULL)::int AS archived_equipment_count
      FROM public.equipment e
      WHERE e.farmer_id = p.id
    ) eq_agg ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        pg_catalog.count(*) FILTER (WHERE r.status::text NOT IN ('COMPLETED', 'CANCELLED'))::int AS active_repair_count,
        pg_catalog.count(*)::int AS total_repair_count
      FROM public.repair_requests r
      WHERE r.farmer_id = p.id
    ) rep_agg ON TRUE
    LEFT JOIN LATERAL (
      SELECT pg_catalog.count(*)::int AS service_history_count
      FROM public.service_history sh
      JOIN public.equipment e2 ON e2.id = sh.equipment_id
      WHERE e2.farmer_id = p.id
    ) sh_agg ON TRUE
    WHERE p.role = 'farmer'::public.user_role
      AND (
        v_like_pattern IS NULL
        OR p.full_name ILIKE v_like_pattern ESCAPE '\'
        OR COALESCE(pc.village, p.village, '') ILIKE v_like_pattern ESCAPE '\'
        OR COALESCE(pc.phone, p.phone, '') ILIKE v_like_pattern ESCAPE '\'
      )
  ) f;

  RETURN v_result;
END;
$$;

ALTER FUNCTION public.admin_list_farmers(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_farmers(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_farmers(TEXT) TO authenticated;

-- 5b. admin_get_farmer_detail(p_farmer_id UUID) -> JSONB object
CREATE OR REPLACE FUNCTION public.admin_get_farmer_detail(
  p_farmer_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_farmer RECORD;
  v_equipment JSONB;
  v_repairs JSONB;
  v_service_history JSONB;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to inspect farmer details.'
      USING ERRCODE = '42501';
  END IF;

  IF p_farmer_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Farmer ID is required.'
      USING ERRCODE = '22000';
  END IF;

  SELECT
    p.id,
    p.full_name,
    p.role::text AS role,
    COALESCE(pc.phone, p.phone) AS phone,
    COALESCE(pc.village, p.village) AS village,
    p.created_at,
    p.updated_at
  INTO v_farmer
  FROM public.profiles p
  LEFT JOIN public.profile_contacts pc ON pc.profile_id = p.id
  WHERE p.id = p_farmer_id;

  IF NOT FOUND OR v_farmer.role <> 'farmer' THEN
    RAISE EXCEPTION 'NOT_FOUND: Farmer profile not found.'
      USING ERRCODE = '02000';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', e.id,
        'type', e.type::text,
        'make', e.make,
        'model', e.model,
        'year', e.year,
        'serial_number', e.serial_number,
        'operating_hours', e.operating_hours,
        'status', e.status::text,
        'is_immobile', e.is_immobile,
        'primary_crop', e.primary_crop,
        'maintenance_profile', e.maintenance_profile,
        'archived_at', e.archived_at,
        'created_at', e.created_at
      )
      ORDER BY (e.archived_at IS NOT NULL) ASC, e.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_equipment
  FROM public.equipment e
  WHERE e.farmer_id = p_farmer_id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id,
        'job_number', r.job_number,
        'equipment_id', r.equipment_id,
        'technician_id', r.technician_id,
        'technician_name', tp_prof.full_name,
        'status', r.status::text,
        'delivery_mode', r.delivery_mode,
        'request_type', r.request_type,
        'location', r.location,
        'created_at', r.created_at,
        'updated_at', r.updated_at
      )
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_repairs
  FROM public.repair_requests r
  LEFT JOIN public.profiles tp_prof ON tp_prof.id = r.technician_id
  WHERE r.farmer_id = p_farmer_id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', sh.id,
        'equipment_id', sh.equipment_id,
        'repair_request_id', sh.repair_request_id,
        'service_date', sh.service_date,
        'operating_hours', sh.operating_hours,
        'service_type', sh.service_type,
        'technician_name', sh.technician_name,
        'workshop_name', sh.workshop_name,
        'total_cost', sh.total_cost,
        'invoice_reference', sh.invoice_reference
      )
      ORDER BY sh.service_date DESC
    ),
    '[]'::jsonb
  )
  INTO v_service_history
  FROM public.service_history sh
  JOIN public.equipment e ON e.id = sh.equipment_id
  WHERE e.farmer_id = p_farmer_id;

  RETURN pg_catalog.jsonb_build_object(
    'farmer', pg_catalog.jsonb_build_object(
      'id', v_farmer.id,
      'full_name', v_farmer.full_name,
      'phone', v_farmer.phone,
      'village', v_farmer.village,
      'created_at', v_farmer.created_at,
      'updated_at', v_farmer.updated_at
    ),
    'equipment', v_equipment,
    'repairs', v_repairs,
    'service_history', v_service_history
  );
END;
$$;

ALTER FUNCTION public.admin_get_farmer_detail(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_get_farmer_detail(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_farmer_detail(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. ADMIN PREVENTIVE & ADVISORY CATALOG MANAGER RPCS (ADR-010 PRESERVED)
-- ------------------------------------------------------------------------------

-- 6a. admin_save_preventive_rule(...)
CREATE OR REPLACE FUNCTION public.admin_save_preventive_rule(
  p_id UUID DEFAULT NULL,
  p_rule_code TEXT DEFAULT NULL,
  p_maintenance_profile TEXT DEFAULT 'Tractor',
  p_i18n_key TEXT DEFAULT NULL,
  p_title_en TEXT DEFAULT NULL,
  p_action_summary_en TEXT DEFAULT NULL,
  p_interval_hours INTEGER DEFAULT NULL,
  p_max_days_fallback INTEGER DEFAULT NULL,
  p_due_soon_hours INTEGER DEFAULT NULL,
  p_due_soon_days INTEGER DEFAULT NULL,
  p_overdue_grace_hours INTEGER DEFAULT NULL,
  p_overdue_grace_days INTEGER DEFAULT NULL,
  p_season_affinity TEXT DEFAULT 'ALL_SEASON',
  p_source_reference TEXT DEFAULT NULL,
  p_source_verified BOOLEAN DEFAULT FALSE,
  p_is_active BOOLEAN DEFAULT FALSE,
  p_sort_order INTEGER DEFAULT 100
)
RETURNS public.preventive_maintenance_rules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_code TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_rule_code, '')));
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title_en, ''));
  v_summary TEXT := pg_catalog.btrim(COALESCE(p_action_summary_en, ''));
  v_ref TEXT := pg_catalog.btrim(COALESCE(p_source_reference, ''));
  v_key TEXT := COALESCE(
    NULLIF(pg_catalog.btrim(p_i18n_key), ''),
    'phase15.rules.' || pg_catalog.lower(pg_catalog.regexp_replace(v_code, '[^a-zA-Z0-9]+', '_', 'g'))
  );
  v_row public.preventive_maintenance_rules;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to manage preventive rules.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_code) < 3 OR pg_catalog.char_length(v_title) < 3 OR pg_catalog.char_length(v_summary) < 5 THEN
    RAISE EXCEPTION 'INVALID_CATALOG_FIELDS: Rule code, title, and action summary are required.'
      USING ERRCODE = '22000';
  END IF;

  IF (p_is_active OR p_source_verified) AND pg_catalog.char_length(v_ref) < 5 THEN
    RAISE EXCEPTION 'INVALID_SOURCE_REFERENCE: Verified or active preventive rules require a verified OEM/agronomic source reference (>= 5 characters).'
      USING ERRCODE = '22000';
  END IF;

  IF p_is_active AND NOT COALESCE(p_source_verified, FALSE) THEN
    RAISE EXCEPTION 'UNVERIFIED_CATALOG_ACTIVATION: source_verified must be TRUE before activating a rule.'
      USING ERRCODE = '22000';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.preventive_maintenance_rules (
      rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
      interval_hours, max_days_fallback, due_soon_hours, due_soon_days,
      overdue_grace_hours, overdue_grace_days, season_affinity,
      source_reference, source_verified, is_active, sort_order
    ) VALUES (
      v_code, p_maintenance_profile, v_key, v_title, v_summary,
      p_interval_hours, p_max_days_fallback, p_due_soon_hours, p_due_soon_days,
      p_overdue_grace_hours, p_overdue_grace_days, p_season_affinity,
      v_ref, COALESCE(p_source_verified, FALSE), COALESCE(p_is_active, FALSE), COALESCE(p_sort_order, 100)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.preventive_maintenance_rules
    SET rule_code = v_code,
        maintenance_profile = p_maintenance_profile,
        i18n_key = v_key,
        title_en = v_title,
        action_summary_en = v_summary,
        interval_hours = p_interval_hours,
        max_days_fallback = p_max_days_fallback,
        due_soon_hours = p_due_soon_hours,
        due_soon_days = p_due_soon_days,
        overdue_grace_hours = p_overdue_grace_hours,
        overdue_grace_days = p_overdue_grace_days,
        season_affinity = p_season_affinity,
        source_reference = v_ref,
        source_verified = COALESCE(p_source_verified, FALSE),
        is_active = COALESCE(p_is_active, FALSE),
        sort_order = COALESCE(p_sort_order, 100),
        updated_at = pg_catalog.now()
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Preventive rule % not found.', p_id
        USING ERRCODE = '02000';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.admin_save_preventive_rule(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, INTEGER
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_preventive_rule(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, INTEGER
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_preventive_rule(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT, BOOLEAN, BOOLEAN, INTEGER
) TO authenticated, service_role;

-- 6b. admin_save_vidarbha_advisory(...)
CREATE OR REPLACE FUNCTION public.admin_save_vidarbha_advisory(
  p_id UUID DEFAULT NULL,
  p_advisory_code TEXT DEFAULT NULL,
  p_season_window TEXT DEFAULT 'PRE_KHARIF',
  p_maintenance_profile TEXT DEFAULT 'Tractor',
  p_applicable_crops TEXT[] DEFAULT ARRAY['ALL']::TEXT[],
  p_i18n_key TEXT DEFAULT NULL,
  p_title_en TEXT DEFAULT NULL,
  p_summary_en TEXT DEFAULT NULL,
  p_priority INTEGER DEFAULT 10,
  p_agronomic_reference TEXT DEFAULT NULL,
  p_agronomic_validated BOOLEAN DEFAULT FALSE,
  p_is_active BOOLEAN DEFAULT FALSE
)
RETURNS public.vidarbha_crop_advisories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_code TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_advisory_code, '')));
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title_en, ''));
  v_summary TEXT := pg_catalog.btrim(COALESCE(p_summary_en, ''));
  v_ref TEXT := pg_catalog.btrim(COALESCE(p_agronomic_reference, ''));
  v_key TEXT := COALESCE(
    NULLIF(pg_catalog.btrim(p_i18n_key), ''),
    'phase15.advisories.' || pg_catalog.lower(pg_catalog.regexp_replace(v_code, '[^a-zA-Z0-9]+', '_', 'g'))
  );
  v_crops TEXT[];
  v_start_month SMALLINT;
  v_end_month SMALLINT;
  v_peak_month SMALLINT;
  v_row public.vidarbha_crop_advisories;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to manage Vidarbha advisories.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_code) < 3 OR pg_catalog.char_length(v_title) < 3 OR pg_catalog.char_length(v_summary) < 5 THEN
    RAISE EXCEPTION 'INVALID_CATALOG_FIELDS: Advisory code, title, and summary are required.'
      USING ERRCODE = '22000';
  END IF;

  IF (p_is_active OR p_agronomic_validated) AND pg_catalog.char_length(v_ref) < 5 THEN
    RAISE EXCEPTION 'INVALID_AGRONOMIC_REFERENCE: Validated or active advisories require an agronomic citation (>= 5 characters).'
      USING ERRCODE = '22000';
  END IF;

  IF p_is_active AND NOT COALESCE(p_agronomic_validated, FALSE) THEN
    RAISE EXCEPTION 'UNVERIFIED_CATALOG_ACTIVATION: agronomic_validated must be TRUE before activating an advisory.'
      USING ERRCODE = '22000';
  END IF;

  IF p_season_window = 'PRE_KHARIF' THEN
    v_start_month := 5; v_end_month := 6; v_peak_month := NULL;
  ELSIF p_season_window = 'MID_SEASON' THEN
    v_start_month := 7; v_end_month := 9; v_peak_month := 8;
  ELSIF p_season_window = 'HARVEST_PRE_RABI' THEN
    v_start_month := 10; v_end_month := 11; v_peak_month := NULL;
  ELSE
    RAISE EXCEPTION 'INVALID_SEASON_WINDOW: Must be PRE_KHARIF, MID_SEASON, or HARVEST_PRE_RABI.'
      USING ERRCODE = '22000';
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(clean_val ORDER BY first_ord), ARRAY['ALL']::TEXT[])
  INTO v_crops
  FROM (
    SELECT pg_catalog.btrim(val) AS clean_val, MIN(ord) AS first_ord
    FROM pg_catalog.unnest(COALESCE(p_applicable_crops, ARRAY['ALL']::TEXT[])) WITH ORDINALITY AS u(val, ord)
    WHERE NULLIF(pg_catalog.btrim(val), '') IS NOT NULL
    GROUP BY pg_catalog.btrim(val)
  ) sub;

  IF pg_catalog.cardinality(v_crops) = 0 THEN
    v_crops := ARRAY['ALL']::TEXT[];
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.vidarbha_crop_advisories (
      advisory_code, season_window, start_month, end_month, core_peak_month,
      maintenance_profile, applicable_crops, i18n_key, title_en, summary_en,
      priority, agronomic_reference, agronomic_validated, is_active
    ) VALUES (
      v_code, p_season_window, v_start_month, v_end_month, v_peak_month,
      p_maintenance_profile, v_crops, v_key, v_title, v_summary,
      COALESCE(p_priority, 10), v_ref, COALESCE(p_agronomic_validated, FALSE), COALESCE(p_is_active, FALSE)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.vidarbha_crop_advisories
    SET advisory_code = v_code,
        season_window = p_season_window,
        start_month = v_start_month,
        end_month = v_end_month,
        core_peak_month = v_peak_month,
        maintenance_profile = p_maintenance_profile,
        applicable_crops = v_crops,
        i18n_key = v_key,
        title_en = v_title,
        summary_en = v_summary,
        priority = COALESCE(p_priority, 10),
        agronomic_reference = v_ref,
        agronomic_validated = COALESCE(p_agronomic_validated, FALSE),
        is_active = COALESCE(p_is_active, FALSE),
        updated_at = pg_catalog.now()
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Vidarbha advisory % not found.', p_id
        USING ERRCODE = '02000';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.admin_save_vidarbha_advisory(
  UUID, TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, BOOLEAN
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_vidarbha_advisory(
  UUID, TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_vidarbha_advisory(
  UUID, TEXT, TEXT, TEXT, TEXT[], TEXT, TEXT, TEXT, INTEGER, TEXT, BOOLEAN, BOOLEAN
) TO authenticated, service_role;

-- 6c. admin_save_preventive_package(...)
CREATE OR REPLACE FUNCTION public.admin_save_preventive_package(
  p_id UUID DEFAULT NULL,
  p_package_code TEXT DEFAULT NULL,
  p_maintenance_profile TEXT DEFAULT 'Tractor',
  p_rule_id UUID DEFAULT NULL,
  p_covered_rule_ids UUID[] DEFAULT '{}'::UUID[],
  p_season_tag TEXT DEFAULT 'ALL_SEASON',
  p_i18n_key TEXT DEFAULT NULL,
  p_title_en TEXT DEFAULT NULL,
  p_description_en TEXT DEFAULT '',
  p_scope_items JSONB DEFAULT '[]'::jsonb,
  p_checklist_template JSONB DEFAULT '[]'::jsonb,
  p_estimated_turnaround_label TEXT DEFAULT '4-6 hours',
  p_is_active BOOLEAN DEFAULT FALSE,
  p_sort_order INTEGER DEFAULT 100
)
RETURNS public.preventive_service_packages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_code TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_package_code, '')));
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title_en, ''));
  v_desc TEXT := pg_catalog.btrim(COALESCE(p_description_en, ''));
  v_turnaround TEXT := pg_catalog.btrim(COALESCE(p_estimated_turnaround_label, ''));
  v_key TEXT := COALESCE(
    NULLIF(pg_catalog.btrim(p_i18n_key), ''),
    'phase15.packages.' || pg_catalog.lower(pg_catalog.regexp_replace(v_code, '[^a-zA-Z0-9]+', '_', 'g'))
  );
  v_primary_rule_id UUID := p_rule_id;
  v_row public.preventive_service_packages;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to manage preventive packages.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_code) < 3 OR pg_catalog.char_length(v_title) < 3 OR pg_catalog.char_length(v_turnaround) < 2 THEN
    RAISE EXCEPTION 'INVALID_CATALOG_FIELDS: Package code, title, and turnaround label are required.'
      USING ERRCODE = '22000';
  END IF;

  IF v_primary_rule_id IS NULL AND p_covered_rule_ids IS NOT NULL AND pg_catalog.cardinality(p_covered_rule_ids) > 0 THEN
    v_primary_rule_id := p_covered_rule_ids[1];
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.preventive_service_packages (
      package_code, maintenance_profile, rule_id, covered_rule_ids, season_tag,
      i18n_key, title_en, description_en, scope_items, checklist_template,
      estimated_turnaround_label, requires_quote, is_active, sort_order
    ) VALUES (
      v_code, p_maintenance_profile, v_primary_rule_id, COALESCE(p_covered_rule_ids, '{}'::UUID[]), p_season_tag,
      v_key, v_title, v_desc, COALESCE(p_scope_items, '[]'::jsonb), COALESCE(p_checklist_template, '[]'::jsonb),
      v_turnaround, TRUE, COALESCE(p_is_active, FALSE), COALESCE(p_sort_order, 100)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.preventive_service_packages
    SET package_code = v_code,
        maintenance_profile = p_maintenance_profile,
        rule_id = v_primary_rule_id,
        covered_rule_ids = COALESCE(p_covered_rule_ids, '{}'::UUID[]),
        season_tag = p_season_tag,
        i18n_key = v_key,
        title_en = v_title,
        description_en = v_desc,
        scope_items = COALESCE(p_scope_items, '[]'::jsonb),
        checklist_template = COALESCE(p_checklist_template, '[]'::jsonb),
        estimated_turnaround_label = v_turnaround,
        requires_quote = TRUE,
        is_active = COALESCE(p_is_active, FALSE),
        sort_order = COALESCE(p_sort_order, 100),
        updated_at = pg_catalog.now()
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Preventive package % not found.', p_id
        USING ERRCODE = '02000';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.admin_save_preventive_package(
  UUID, TEXT, TEXT, UUID, UUID[], TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, BOOLEAN, INTEGER
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_preventive_package(
  UUID, TEXT, TEXT, UUID, UUID[], TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, BOOLEAN, INTEGER
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_preventive_package(
  UUID, TEXT, TEXT, UUID, UUID[], TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, BOOLEAN, INTEGER
) TO authenticated, service_role;

-- 6d. admin_save_checklist_template(...)
CREATE OR REPLACE FUNCTION public.admin_save_checklist_template(
  p_id UUID DEFAULT NULL,
  p_template_code TEXT DEFAULT NULL,
  p_maintenance_profile TEXT DEFAULT 'Tractor',
  p_request_type TEXT DEFAULT 'BREAKDOWN',
  p_i18n_key TEXT DEFAULT NULL,
  p_title_en TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_source_reference TEXT DEFAULT NULL,
  p_source_verified BOOLEAN DEFAULT FALSE,
  p_is_active BOOLEAN DEFAULT FALSE,
  p_sort_order INTEGER DEFAULT 100
)
RETURNS public.checklist_templates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_code TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_template_code, '')));
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title_en, ''));
  v_ref TEXT := pg_catalog.btrim(COALESCE(p_source_reference, ''));
  v_key TEXT := COALESCE(
    NULLIF(pg_catalog.btrim(p_i18n_key), ''),
    'phase15.checklists.' || pg_catalog.lower(pg_catalog.regexp_replace(v_code, '[^a-zA-Z0-9]+', '_', 'g'))
  );
  v_items JSONB := COALESCE(p_items, '[]'::jsonb);
  v_elem JSONB;
  v_row public.checklist_templates;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to manage checklist templates.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_code) < 3 OR pg_catalog.char_length(v_title) < 3 THEN
    RAISE EXCEPTION 'INVALID_CATALOG_FIELDS: Template code and title are required.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.jsonb_typeof(v_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_CHECKLIST_ITEMS: Checklist template items must be a JSON array.'
      USING ERRCODE = '22000';
  END IF;

  IF p_is_active AND pg_catalog.jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'INVALID_CHECKLIST_ITEMS: Active checklist template must contain at least one item.'
      USING ERRCODE = '22000';
  END IF;

  FOR v_elem IN SELECT elem FROM pg_catalog.jsonb_array_elements(v_items) AS t(elem) LOOP
    IF pg_catalog.jsonb_typeof(v_elem) <> 'object'
       OR NULLIF(pg_catalog.btrim(COALESCE(v_elem->>'item_key', '')), '') IS NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(v_elem->>'category', '')), '') IS NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(v_elem->>'label', '')), '') IS NULL THEN
      RAISE EXCEPTION 'INVALID_CHECKLIST_ITEMS: Each checklist item requires non-empty item_key, category, and label.'
        USING ERRCODE = '22000';
    END IF;
  END LOOP;

  IF (p_is_active OR p_source_verified) AND pg_catalog.char_length(v_ref) < 5 THEN
    RAISE EXCEPTION 'INVALID_SOURCE_REFERENCE: Verified or active checklist templates require a source reference (>= 5 characters).'
      USING ERRCODE = '22000';
  END IF;

  IF p_is_active AND NOT COALESCE(p_source_verified, FALSE) THEN
    RAISE EXCEPTION 'UNVERIFIED_CATALOG_ACTIVATION: source_verified must be TRUE before activating a checklist template.'
      USING ERRCODE = '22000';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.checklist_templates (
      template_code, maintenance_profile, request_type, i18n_key, title_en,
      items, source_reference, source_verified, is_active, sort_order
    ) VALUES (
      v_code, p_maintenance_profile, p_request_type, v_key, v_title,
      v_items, v_ref, COALESCE(p_source_verified, FALSE), COALESCE(p_is_active, FALSE), COALESCE(p_sort_order, 100)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.checklist_templates
    SET template_code = v_code,
        maintenance_profile = p_maintenance_profile,
        request_type = p_request_type,
        i18n_key = v_key,
        title_en = v_title,
        items = v_items,
        source_reference = v_ref,
        source_verified = COALESCE(p_source_verified, FALSE),
        is_active = COALESCE(p_is_active, FALSE),
        sort_order = COALESCE(p_sort_order, 100),
        updated_at = pg_catalog.now()
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Checklist template % not found.', p_id
        USING ERRCODE = '02000';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

ALTER FUNCTION public.admin_save_checklist_template(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN, BOOLEAN, INTEGER
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_checklist_template(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN, BOOLEAN, INTEGER
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_checklist_template(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN, BOOLEAN, INTEGER
) TO authenticated, service_role;

-- 6e. admin_delete_catalog_item(p_catalog_type TEXT, p_item_id UUID)
CREATE OR REPLACE FUNCTION public.admin_delete_catalog_item(
  p_catalog_type TEXT,
  p_item_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_type TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_catalog_type, '')));
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Admin role required to delete catalog entries.'
      USING ERRCODE = '42501';
  END IF;

  IF p_item_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Catalog item ID is required.'
      USING ERRCODE = '22000';
  END IF;

  IF v_type = 'RULE' THEN
    IF EXISTS (SELECT 1 FROM public.preventive_alert_states WHERE rule_id = p_item_id)
       OR EXISTS (SELECT 1 FROM public.external_maintenance_logs WHERE rule_id = p_item_id)
       OR EXISTS (SELECT 1 FROM public.preventive_service_packages WHERE rule_id = p_item_id OR p_item_id = ANY(covered_rule_ids)) THEN
      RAISE EXCEPTION 'CATALOG_ITEM_REFERENCED: Rule is linked to alerts, external logs, or service packages. Deactivate with is_active = FALSE instead.'
        USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.preventive_maintenance_rules WHERE id = p_item_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Preventive rule % not found.', p_item_id USING ERRCODE = '02000';
    END IF;
  ELSIF v_type = 'ADVISORY' THEN
    DELETE FROM public.vidarbha_crop_advisories WHERE id = p_item_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Vidarbha advisory % not found.', p_item_id USING ERRCODE = '02000';
    END IF;
  ELSIF v_type = 'PACKAGE' THEN
    IF EXISTS (SELECT 1 FROM public.repair_requests WHERE preventive_package_id = p_item_id) THEN
      RAISE EXCEPTION 'CATALOG_ITEM_REFERENCED: Package is linked to existing repair requests. Deactivate with is_active = FALSE instead.'
        USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.preventive_service_packages WHERE id = p_item_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Preventive package % not found.', p_item_id USING ERRCODE = '02000';
    END IF;
  ELSIF v_type = 'CHECKLIST_TEMPLATE' THEN
    IF EXISTS (SELECT 1 FROM public.repair_checklist_items WHERE template_id = p_item_id) THEN
      RAISE EXCEPTION 'CATALOG_ITEM_REFERENCED: Checklist template is linked to recorded repair checklists. Deactivate with is_active = FALSE instead.'
        USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM public.checklist_templates WHERE id = p_item_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Checklist template % not found.', p_item_id USING ERRCODE = '02000';
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_CATALOG_TYPE: Expected RULE, ADVISORY, PACKAGE, or CHECKLIST_TEMPLATE.'
      USING ERRCODE = '22000';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'deleted', true,
    'catalog_type', v_type,
    'item_id', p_item_id
  );
END;
$$;

ALTER FUNCTION public.admin_delete_catalog_item(TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_delete_catalog_item(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_catalog_item(TEXT, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. FORWARD-UPDATE reset_demo_data() WITH M7 archived_at = NULL RESTORATION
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

    IF v_demo_repair_ids IS NOT NULL AND pg_catalog.array_length(v_demo_repair_ids, 1) > 0 THEN
      UPDATE public.repair_requests
      SET preventive_alert_id = NULL
      WHERE id = ANY(v_demo_repair_ids)
        AND preventive_alert_id IS NOT NULL;
    END IF;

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

    DELETE FROM public.offline_mutation_receipts
    WHERE actor_profile_id IN (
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
      AND repair_request_id = ANY(v_demo_repair_ids)
    );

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
      DELETE FROM public.repair_checklist_items WHERE repair_request_id = ANY(v_demo_repair_ids);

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
      hours_updated_at, hours_updated_by, photo_url, primary_crop, maintenance_profile, status, is_immobile, archived_at, demo_code
    ) VALUES
      ('00000000-0000-0000-0010-000000000001'::uuid, v_demo_farmer_id, 'Tractor', 'Mahindra', '575 DI', 2021, 'MH575-21-0048821', 1240, 1240, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'AUTO', 'Operational', FALSE, NULL, 'e1'),
      ('00000000-0000-0000-0010-000000000002'::uuid, v_demo_farmer_id, 'Power Tiller', 'VST Shakti', '130 DI', 2023, 'VST130-23-009112', 3120, 3120, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'AUTO', 'Operational', FALSE, NULL, 'e2'),
      ('00000000-0000-0000-0010-000000000003'::uuid, v_demo_farmer_id, 'Harvester', 'John Deere', 'W70', 2020, 'JD-W70-20-00192', 890, 890, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'AUTO', 'Operational', FALSE, NULL, 'e3')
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
      archived_at = NULL,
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
