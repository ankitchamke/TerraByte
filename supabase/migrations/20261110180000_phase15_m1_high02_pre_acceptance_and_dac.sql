-- ==============================================================================
-- TerraByte Phase 15 -- Milestone 1: M1-HIGH-02 Remediation
-- Migration: 20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql
-- Description:
--   1. Pre-Acceptance 'REQUESTED' Lifecycle Enforcement & Direct PostgREST Hardening:
--      - Revokes UPDATE (completion_details) on public.repair_requests from authenticated, anon
--        (leaving public.repair_requests ownership and service_role DML completely untouched).
--      - Attaches trg_guard_repair_request_status_transition (BEFORE UPDATE ON repair_requests)
--        enforcing:
--        * Anti-spoofing completion guard: status = 'COMPLETED' requires CURRENT_USER = 'postgres'
--          AND terrabyte.repair_op = 'complete_repair'. Direct client UPDATE fails closed (42501).
--        * Strict pre-acceptance allowlist: from 'REQUESTED', status may ONLY transition within
--          ('REQUESTED', 'ACCEPTED', 'CANCELLATION_REQUESTED', 'CANCELLED').
--        * PostgREST acceptance bypass elimination: transition to 'ACCEPTED' strictly requires
--          assigned technician or administrator (admin/service_centre).
--        * Farmer lifecycle guard: farmer status = 'IN_PROGRESS' permitted strictly from
--          'QUOTE_PENDING' or 'IN_PROGRESS'.
--   2. Three-Layer GUC Scoping in public.complete_repair():
--      - Sets transaction-local terrabyte.repair_op = 'complete_repair' with BEGIN ... EXCEPTION
--        WHEN OTHERS restoration.
--   3. Sibling RPC Pre-Acceptance Lifecycle Hardening:
--      - public.create_quote_atomic(): Rejects 'REQUESTED' tickets (must be ACCEPTED, QUOTE_REVISED,
--        or WAITING_FOR_PARTS).
--      - Quotes INSERT RLS policy: Excludes 'REQUESTED' tickets from technician formulation.
--      - public.request_service_centre_part(): Rejects 'REQUESTED' and 'CANCELLATION_REQUESTED' tickets.
--      - public.record_load_test_signoff(): Requires repair status = 'IN_PROGRESS'.
--      - public.claim_repair_visual_diagnostic(): Rejects technician claims on 'REQUESTED' tickets
--        with standard JSONB error payload while preserving farmer intake diagnostics and admin
--        force-rescans on 'REQUESTED' tickets.
--
-- Invariants:
--   - Migrations #47 and #48 remain 100% untouched.
--   - Table ownership on public.repair_requests is NOT modified (preserving excluded19Tables).
--   - All redefined routines assigned OWNER TO postgres with SET search_path = ''.
--   - Non-superuser execution against unaligned schema fails closed at Statement 0 (42501).
-- ==============================================================================

SET statement_timeout = '60s';
SET lock_timeout = '10s';

-- ------------------------------------------------------------------------------
-- 0. M1-HIGH-02 PREFLIGHT: READ-ONLY PG17 OWNERSHIP & PRIVILEGE PRECONDITION CHECK
-- ------------------------------------------------------------------------------
DO $m1_high_02_preflight$
DECLARE
  v_public_oid OID;
  v_target_owner_oid OID;
  v_exec_is_super BOOLEAN := FALSE;
  v_exec_pub_usage BOOLEAN;
  v_exec_pub_create BOOLEAN;
  v_target_pub_create BOOLEAN;
  v_can_set_target BOOLEAN;
  v_can_use_target BOOLEAN;
  v_rel TEXT;
  v_rel_oid OID;
  v_owner_oid OID;
  v_owner NAME;
  v_can_act_as_owner BOOLEAN;
  v_routine_name TEXT;
  v_routine_count INTEGER;
  v_failures TEXT[] := ARRAY[]::TEXT[];
BEGIN
  -- 0. Verify public schema exists
  SELECT n.oid INTO v_public_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'public';

  IF v_public_oid IS NULL THEN
    RAISE EXCEPTION 'M1_HIGH_02_PREFLIGHT_MISSING_SCHEMA: Required schema public does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  -- 1. Verify target owner role postgres exists
  SELECT r.oid INTO v_target_owner_oid
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = 'postgres';

  IF v_target_owner_oid IS NULL THEN
    RAISE EXCEPTION 'M1_HIGH_02_PREFLIGHT_MISSING_ROLE: Target owner role postgres does not exist.'
      USING ERRCODE = '42704';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE)
  INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = CURRENT_USER;

  -- 2. Verify all 4 required target tables exist unconditionally
  FOREACH v_rel IN ARRAY ARRAY[
    'repair_requests',
    'quotes',
    'service_centre_part_requests',
    'equipment'
  ]
  LOOP
    SELECT c.relowner, r.rolname
    INTO v_owner_oid, v_owner
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
    WHERE c.relnamespace = v_public_oid
      AND c.relname = v_rel
      AND c.relkind IN ('r', 'p');

    IF v_owner_oid IS NULL THEN
      RAISE EXCEPTION 'M1_HIGH_02_PREFLIGHT_MISSING_RELATION: Required table public.% does not exist.',
        v_rel
        USING ERRCODE = '42P01';
    END IF;
  END LOOP;

  -- 3. Verify existence of existing routines to be redefined
  FOREACH v_routine_name IN ARRAY ARRAY[
    'complete_repair',
    'create_quote_atomic',
    'request_service_centre_part',
    'record_load_test_signoff',
    'claim_repair_visual_diagnostic'
  ]
  LOOP
    SELECT COUNT(*) INTO v_routine_count
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = v_public_oid
      AND p.proname = v_routine_name;

    IF v_routine_count = 0 THEN
      RAISE EXCEPTION 'M1_HIGH_02_PREFLIGHT_MISSING_ROUTINE: Required routine public.% does not exist.',
        v_routine_name
        USING ERRCODE = '42883';
    END IF;
  END LOOP;

  -- 4. Non-superuser PG17 precondition verification (superuser bypasses DAC/ownership checks).
  IF NOT COALESCE(v_exec_is_super, FALSE) THEN
    v_exec_pub_usage := pg_catalog.has_schema_privilege(CURRENT_USER, v_public_oid, 'USAGE');
    v_exec_pub_create := pg_catalog.has_schema_privilege(CURRENT_USER, v_public_oid, 'CREATE');
    v_target_pub_create := pg_catalog.has_schema_privilege(v_target_owner_oid, v_public_oid, 'CREATE');
    v_can_set_target := (CURRENT_USER = 'postgres'::name) OR pg_catalog.pg_has_role(CURRENT_USER, v_target_owner_oid, 'SET');
    v_can_use_target := (CURRENT_USER = 'postgres'::name) OR pg_catalog.pg_has_role(CURRENT_USER, v_target_owner_oid, 'USAGE');

    IF NOT (v_exec_pub_usage AND v_exec_pub_create AND v_target_pub_create AND v_can_set_target AND v_can_use_target) THEN
      v_failures := pg_catalog.array_append(
        v_failures,
        pg_catalog.format(
          'schema_role_prereq(public_usage=%s, public_create=%s, target_postgres_public_create=%s, set_target_postgres=%s, use_target_postgres=%s)',
          v_exec_pub_usage, v_exec_pub_create, v_target_pub_create, v_can_set_target, v_can_use_target
        )
      );
    END IF;

    -- Verify table alteration rights
    FOREACH v_rel IN ARRAY ARRAY[
      'repair_requests',
      'quotes'
    ]
    LOOP
      SELECT c.oid, c.relowner, r.rolname
      INTO v_rel_oid, v_owner_oid, v_owner
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
      WHERE c.relnamespace = v_public_oid
        AND c.relname = v_rel
        AND c.relkind IN ('r', 'p');

      v_can_act_as_owner :=
        (v_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE');

      IF NOT v_can_act_as_owner THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format('table_alter_privilege(table=public.%s, current_owner=%s, exec_user=%s)', v_rel, v_owner, CURRENT_USER)
        );
      END IF;
    END LOOP;

    IF pg_catalog.array_length(v_failures, 1) > 0 THEN
      RAISE EXCEPTION 'M1_HIGH_02_PREFLIGHT_FAILURES: Non-superuser % failed prerequisite checks: %',
        CURRENT_USER,
        pg_catalog.array_to_string(v_failures, '; ')
        USING ERRCODE = '42501';
    END IF;
  END IF;
END $m1_high_02_preflight$;

-- ------------------------------------------------------------------------------
-- 1. COLUMN DAC HARDENING ON public.repair_requests
-- ------------------------------------------------------------------------------
-- Revoke completion_details from untrusted client roles (only complete_repair RPC writes this).
-- Note: Table ownership is NOT altered (preserving excluded19Tables invariant).
REVOKE UPDATE (completion_details) ON public.repair_requests FROM authenticated, anon;

-- ------------------------------------------------------------------------------
-- 2. STATE MACHINE TRANSITION GUARD TRIGGER ON public.repair_requests
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_repair_request_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $status_transition_guard$
DECLARE
  v_caller_role_text TEXT := public.current_user_role()::text;
  v_caller_profile_id UUID := public.current_profile_id();
  v_current_op TEXT := pg_catalog.current_setting('terrabyte.repair_op', true);
BEGIN
  -- 1. Direct Completion Guard (Anti-Spoofing):
  -- Setting status = 'COMPLETED' is strictly prohibited via direct PostgREST UPDATE.
  -- It requires execution inside public.complete_repair() RPC where CURRENT_USER = 'postgres'
  -- and session GUC terrabyte.repair_op = 'complete_repair'.
  IF NEW.status = 'COMPLETED'::public.repair_status THEN
    IF v_current_op IS DISTINCT FROM 'complete_repair' OR CURRENT_USER <> 'postgres' THEN
      RAISE EXCEPTION 'DIRECT_COMPLETION_DISALLOWED: Direct client UPDATE to COMPLETED status is prohibited. Use public.complete_repair() RPC.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 2. Strict Pre-Acceptance Allowlist on OLD.status = 'REQUESTED':
  IF OLD.status = 'REQUESTED'::public.repair_status THEN
    -- Status can ONLY transition within the explicit allowlist
    IF NEW.status NOT IN (
      'REQUESTED'::public.repair_status,
      'ACCEPTED'::public.repair_status,
      'CANCELLATION_REQUESTED'::public.repair_status,
      'CANCELLED'::public.repair_status
    ) THEN
      RAISE EXCEPTION 'INVALID_PRE_ACCEPTANCE_TRANSITION: Cannot transition repair from REQUESTED to % (must be ACCEPTED, CANCELLATION_REQUESTED, or CANCELLED).', NEW.status
        USING ERRCODE = '22000';
    END IF;

    -- Eliminate Farmer PostgREST Acceptance Bypass:
    -- Transitioning from REQUESTED to ACCEPTED requires the assigned technician or an administrator.
    IF NEW.status = 'ACCEPTED'::public.repair_status THEN
      IF NOT (
        (v_caller_role_text IN ('admin', 'service_centre'))
        OR (
          v_caller_role_text = 'technician'
          AND (
            NEW.technician_id = v_caller_profile_id
            OR OLD.technician_id = v_caller_profile_id
          )
        )
      ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED_STATUS_TRANSITION: Only the assigned technician or an administrator can accept a repair request.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- 3. Farmer Lifecycle Guard:
  -- Farmers cannot directly advance repairs to IN_PROGRESS unless approving a pending quote.
  IF v_caller_role_text = 'farmer' THEN
    IF NEW.status = 'IN_PROGRESS'::public.repair_status THEN
      IF OLD.status NOT IN ('QUOTE_PENDING'::public.repair_status, 'IN_PROGRESS'::public.repair_status) THEN
        RAISE EXCEPTION 'UNAUTHORIZED_STATUS_TRANSITION: Farmers can only advance repair to IN_PROGRESS upon approving a pending quote.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$status_transition_guard$;

ALTER FUNCTION public.guard_repair_request_status_transition() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_repair_request_status_transition() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_repair_request_status_transition() TO authenticated;

DROP TRIGGER IF EXISTS trg_guard_repair_request_status_transition ON public.repair_requests;
CREATE TRIGGER trg_guard_repair_request_status_transition
BEFORE UPDATE ON public.repair_requests
FOR EACH ROW
EXECUTE FUNCTION public.guard_repair_request_status_transition();

-- ------------------------------------------------------------------------------
-- 3. HARDENED public.complete_repair() WITH GUC ANTI-SPOOFING WRAPPER
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_repair(
  p_repair_request_id UUID,
  p_notes TEXT,
  p_photo TEXT DEFAULT NULL,
  p_tested BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $complete_repair$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_lookup_eq UUID;
  v_eq RECORD;
  v_rep RECORD;
  v_other_active BOOLEAN;
  v_prev_eq_op TEXT;
  v_prev_repair_op TEXT;
  v_sh_id UUID;
  v_is_verified BOOLEAN := FALSE;
  v_has_pending_parts BOOLEAN := FALSE;
  v_quote_id UUID;
  v_quote_labour NUMERIC(10,2) := 0;
  v_quote_total NUMERIC(10,2) := 0;
  v_parts_replaced TEXT[] := '{}'::TEXT[];
  v_tech_name TEXT := 'Authorized Technician';
  v_workshop_name TEXT := 'TerraByte Service Hub';
  v_service_type TEXT;
  v_issue_desc TEXT;
  v_maint_advice TEXT;
  v_downtime_hours NUMERIC(6,1);
  v_completed_at TIMESTAMPTZ := pg_catalog.now();
  v_clean_notes TEXT := pg_catalog.btrim(COALESCE(p_notes, ''));
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('technician', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only technicians or admins can complete repairs.' USING ERRCODE = '42501';
  END IF;

  IF v_clean_notes = '' THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Completion notes describing the work performed are required.'
      USING ERRCODE = '22000';
  END IF;

  IF p_tested IS NOT TRUE THEN
    RAISE EXCEPTION 'LOAD_TEST_REQUIRED: Machine must be tested under load and confirmed working.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_caller_role = 'technician' THEN
    SELECT COALESCE(is_verified, FALSE) INTO v_is_verified
    FROM public.technician_profiles
    WHERE profile_id = v_caller_id;

    IF NOT COALESCE(v_is_verified, FALSE) THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot complete repairs.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 1. Canonical Lock Hierarchy: equipment -> repair_requests -> facility_bay_reservations
  SELECT equipment_id INTO v_lookup_eq
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.' USING ERRCODE = '02000';
  END IF;

  SELECT * INTO v_eq FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.' USING ERRCODE = '42501';
  END IF;

  IF v_rep.status = 'COMPLETED'::public.repair_status THEN
    RAISE EXCEPTION 'ALREADY_COMPLETED: This repair request has already been marked completed.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_rep.status = 'CANCELLED'::public.repair_status THEN
    RAISE EXCEPTION 'INVALID_STATUS: Cannot complete a cancelled repair request.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_rep.status = 'CANCELLATION_REQUESTED'::public.repair_status THEN
    RAISE EXCEPTION 'CANNOT_COMPLETE_CANCELLATION_REQUESTED: Repair has a pending cancellation request.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_rep.status = 'WAITING_FOR_PARTS'::public.repair_status THEN
    RAISE EXCEPTION 'CANNOT_COMPLETE_WAITING_FOR_PARTS: Repair is waiting for parts.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Mandatory Load Test Verification Gate
  IF COALESCE(v_rep.load_test_passed, FALSE) IS NOT TRUE THEN
    RAISE EXCEPTION 'CANNOT_COMPLETE_WITHOUT_LOAD_TEST: Machine must pass load testing sign-off before completion.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Pending Parts Order Gate
  SELECT EXISTS (
    SELECT 1 FROM public.service_centre_part_requests
    WHERE repair_request_id = p_repair_request_id
      AND status = 'PENDING'
  ) INTO v_has_pending_parts;

  IF v_has_pending_parts THEN
    RAISE EXCEPTION 'CANNOT_COMPLETE_WITH_PENDING_PARTS: All requested parts must be handed off or cancelled.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Quote Resolution
  SELECT id, labour_amount, (labour_amount + COALESCE((
    SELECT pg_catalog.sum(quantity * unit_price)
    FROM public.quote_items
    WHERE quote_id = q.id
  ), 0)) * (1 + tax_percent / 100.0)
  INTO v_quote_id, v_quote_labour, v_quote_total
  FROM public.quotes q
  WHERE q.repair_request_id = p_repair_request_id
    AND q.status = 'APPROVED'
  ORDER BY q.version DESC
  LIMIT 1;

  IF v_quote_id IS NOT NULL THEN
    SELECT coalesce(pg_catalog.array_agg(
      CASE WHEN qi.quantity > 1 THEN qi.part_name || ' ' || pg_catalog.chr(215) || qi.quantity ELSE qi.part_name END
    ), '{}'::TEXT[])
    INTO v_parts_replaced
    FROM public.quote_items qi
    WHERE qi.quote_id = v_quote_id;
  END IF;

  -- Technician / Facility Metadata Resolution
  IF v_rep.technician_id IS NOT NULL THEN
    SELECT full_name INTO v_tech_name
    FROM public.profiles
    WHERE id = v_rep.technician_id;

    SELECT workshop_name INTO v_workshop_name
    FROM public.technician_profiles
    WHERE profile_id = v_rep.technician_id;
  END IF;

  IF v_rep.facility_id IS NOT NULL THEN
    SELECT name INTO v_workshop_name
    FROM public.repair_facilities
    WHERE id = v_rep.facility_id;
  END IF;

  v_service_type := CASE
    WHEN v_rep.delivery_mode = 'WORKSHOP_DROPOFF' THEN 'Workshop Overhaul'
    ELSE 'On-Field Repair'
  END;

  v_issue_desc := COALESCE(
    NULLIF(pg_catalog.btrim(v_rep.assessment->>'possibleIssue'), ''),
    NULLIF(pg_catalog.btrim(v_rep.description), ''),
    NULLIF(pg_catalog.array_to_string(v_rep.symptoms, ', '), ''),
    'Machinery breakdown restored'
  );

  v_maint_advice := NULLIF(pg_catalog.btrim(v_rep.assessment->>'maintenanceAdvice'), '');

  v_downtime_hours := GREATEST(
    0::numeric,
    pg_catalog.round((EXTRACT(EPOCH FROM (v_completed_at - v_rep.created_at)) / 3600.0)::numeric, 1)
  );

  -- 2. Scoped GUC Execution: status = 'COMPLETED' & completion_details
  v_prev_repair_op := NULLIF(pg_catalog.current_setting('terrabyte.repair_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.repair_op', 'complete_repair', true);

    UPDATE public.repair_requests
    SET status = 'COMPLETED',
        is_testing = FALSE,
        completion_details = pg_catalog.jsonb_build_object(
          'notes', v_clean_notes,
          'photo', p_photo,
          'tested', TRUE,
          'completed_at', v_completed_at
        ),
        status_since = v_completed_at,
        updated_at = v_completed_at
    WHERE id = p_repair_request_id;

    PERFORM pg_catalog.set_config('terrabyte.repair_op', COALESCE(v_prev_repair_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.repair_op', COALESCE(v_prev_repair_op, ''), true);
    RAISE;
  END;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    p_repair_request_id,
    'COMPLETED',
    'Repair completed & verified: "' || v_clean_notes || '"',
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  -- 3. Equipment Status Synchronization (Multi-Repair Aware)
  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE equipment_id = v_eq.id
      AND id <> p_repair_request_id
      AND status NOT IN ('COMPLETED', 'CANCELLED')
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_eq_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational', updated_at = v_completed_at
      WHERE id = v_eq.id;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_eq_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_eq_op, ''), true);
      RAISE;
    END;
  END IF;

  -- 4. Idempotent Permanent Service History Record
  SELECT id INTO v_sh_id
  FROM public.service_history
  WHERE repair_request_id = v_rep.id
  LIMIT 1;

  IF v_sh_id IS NULL THEN
    INSERT INTO public.service_history (
      equipment_id, repair_request_id, service_date, operating_hours, service_type,
      issue_description, parts_replaced, labour_cost, total_cost,
      technician_name, workshop_name, technician_notes, maintenance_advice,
      downtime_hours, invoice_reference, technician_profile_id, facility_id
    ) VALUES (
      v_eq.id, v_rep.id, v_completed_at, v_eq.operating_hours, v_service_type,
      v_issue_desc, v_parts_replaced, COALESCE(v_quote_labour, 0), COALESCE(v_quote_total, 0),
      v_tech_name, v_workshop_name, v_clean_notes, v_maint_advice,
      v_downtime_hours, 'INV-' || v_rep.job_number, v_rep.technician_id, v_rep.facility_id
    ) RETURNING id INTO v_sh_id;
  END IF;

  -- 5. Notifications
  INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
  VALUES
    (
      'farmer'::public.user_role,
      v_rep.farmer_id,
      'Repair ' || v_rep.job_number || ' has been completed and saved to service history.',
      '/farmer/repair/' || v_rep.id::text,
      FALSE,
      v_completed_at
    ),
    (
      'admin'::public.user_role,
      NULL,
      'Repair ' || v_rep.job_number || ' completed & verified by technician. Ready for review.',
      '/admin/repair/' || v_rep.id::text,
      FALSE,
      v_completed_at
    );

  RETURN pg_catalog.jsonb_build_object(
    'repair_id', v_rep.id,
    'job_number', v_rep.job_number,
    'service_history_id', v_sh_id,
    'equipment_restored', NOT v_other_active
  );
END;
$complete_repair$;

ALTER FUNCTION public.complete_repair(UUID, TEXT, TEXT, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.complete_repair(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_repair(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. HARDENED public.create_quote_atomic() (PRE-ACCEPTANCE 'REQUESTED' GATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_quote_atomic(
  p_repair_request_id uuid,
  p_labour_description text,
  p_labour_amount numeric,
  p_tax_percent numeric,
  p_estimated_completion text,
  p_warranty_terms text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $create_quote$
DECLARE
  v_caller_id uuid;
  v_caller_role public.user_role;
  v_repair record;
  v_existing_quote record;
  v_quote_id uuid;
  v_now timestamptz := pg_catalog.now();
  v_item record;
  v_parts_total numeric := 0;
  v_tax_amount numeric := 0;
  v_total_amount numeric := 0;
  v_next_status public.repair_status;
  v_has_pending_req boolean := false;
  v_has_pending_hold_item boolean := false;
  v_all_arrived boolean := false;
  v_is_malformed_hold boolean := false;
  v_is_hold_active boolean := false;
  v_inserted_items jsonb := '[]'::jsonb;
  v_item_row record;
BEGIN
  -- 1. Input validation
  IF p_labour_amount IS NULL OR p_labour_amount < 0 THEN
    RAISE EXCEPTION 'Labour amount must be non-negative.' USING ERRCODE = '22003';
  END IF;

  IF p_tax_percent IS NULL OR p_tax_percent < 0 OR p_tax_percent > 100 THEN
    RAISE EXCEPTION 'Tax percent must be between 0 and 100.' USING ERRCODE = '22003';
  END IF;

  IF p_items IS NOT NULL AND pg_catalog.jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Quote items must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  -- 2. Caller verification
  SELECT id, role INTO v_caller_id, v_caller_role
  FROM public.profiles
  WHERE auth_user_id = auth.uid() 
     OR id = auth.uid()
     OR (clerk_user_id IS NOT NULL AND clerk_user_id = auth.jwt()->>'sub')
  LIMIT 1;

  IF v_caller_id IS NULL THEN
    v_caller_id := public.current_profile_id();
    v_caller_role := public.current_user_role();
  END IF;

  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required: User profile not found.' USING ERRCODE = '42501';
  END IF;

  IF v_caller_role NOT IN ('technician', 'admin') THEN
    RAISE EXCEPTION 'Unauthorized: Only technicians or administrators can formulate repair quotes.' USING ERRCODE = '42501';
  END IF;

  -- 3. Verify repair request eligibility & assignment (FOR UPDATE lock)
  SELECT id, job_number, farmer_id, technician_id, status, parts_hold INTO v_repair
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF v_repair.id IS NULL THEN
    RAISE EXCEPTION 'Repair request % not found or inaccessible.', p_repair_request_id;
  END IF;

  IF v_caller_role = 'technician' AND v_repair.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Unauthorized: You are not assigned to this repair ticket.' USING ERRCODE = '42501';
  END IF;

  -- Active parts-hold verification with safe boolean/type parsing
  v_has_pending_req := EXISTS (
    SELECT 1 FROM public.service_centre_part_requests scpr
    WHERE scpr.repair_request_id = v_repair.id AND scpr.status = 'PENDING'
  );

  v_has_pending_hold_item := false;
  IF v_repair.parts_hold IS NOT NULL AND pg_catalog.jsonb_typeof(v_repair.parts_hold) = 'object' THEN
    v_all_arrived := false;
    v_is_malformed_hold := false;

    IF v_repair.parts_hold ? 'allPartsArrived' THEN
      IF pg_catalog.jsonb_typeof(v_repair.parts_hold->'allPartsArrived') = 'boolean' THEN
        v_all_arrived := (v_repair.parts_hold->'allPartsArrived')::boolean;
      ELSIF pg_catalog.jsonb_typeof(v_repair.parts_hold->'allPartsArrived') = 'string' THEN
        IF pg_catalog.lower(v_repair.parts_hold->>'allPartsArrived') IN ('true', 't', '1') THEN
          v_all_arrived := true;
        ELSIF pg_catalog.lower(v_repair.parts_hold->>'allPartsArrived') IN ('false', 'f', '0') THEN
          v_all_arrived := false;
        ELSE
          v_is_malformed_hold := true;
        END IF;
      ELSIF pg_catalog.jsonb_typeof(v_repair.parts_hold->'allPartsArrived') = 'number' THEN
        IF (v_repair.parts_hold->>'allPartsArrived')::numeric = 1 THEN
          v_all_arrived := true;
        ELSIF (v_repair.parts_hold->>'allPartsArrived')::numeric = 0 THEN
          v_all_arrived := false;
        ELSE
          v_is_malformed_hold := true;
        END IF;
      ELSE
        v_is_malformed_hold := true;
      END IF;
    END IF;

    IF v_all_arrived = false AND NOT v_is_malformed_hold THEN
      IF v_repair.parts_hold ? 'items' AND pg_catalog.jsonb_typeof(v_repair.parts_hold->'items') = 'array' THEN
        SELECT EXISTS (
          SELECT 1 FROM pg_catalog.jsonb_array_elements(v_repair.parts_hold->'items') elem
          WHERE elem->>'status' = 'PENDING'
        ) INTO v_has_pending_hold_item;
      ELSIF v_repair.parts_hold ? 'part' AND (v_repair.parts_hold->>'part') IS NOT NULL AND pg_catalog.btrim(v_repair.parts_hold->>'part') <> '' THEN
        v_has_pending_hold_item := true;
      END IF;
    END IF;
  END IF;

  v_is_hold_active := (v_has_pending_req OR v_has_pending_hold_item);

  -- State machine enforcement: REQUESTED is strictly excluded (must be ACCEPTED, QUOTE_REVISED, or WAITING_FOR_PARTS)
  IF v_repair.status NOT IN ('ACCEPTED'::public.repair_status, 'QUOTE_REVISED'::public.repair_status, 'WAITING_FOR_PARTS'::public.repair_status) THEN
    RAISE EXCEPTION 'Cannot create quote: Repair ticket is in % status (must be ACCEPTED, QUOTE_REVISED, or WAITING_FOR_PARTS).', v_repair.status
      USING ERRCODE = '22000';
  END IF;

  IF v_repair.status = 'WAITING_FOR_PARTS'::public.repair_status AND NOT v_is_hold_active THEN
    RAISE EXCEPTION 'Cannot create quote: Repair ticket is in WAITING_FOR_PARTS status without an active parts hold.' USING ERRCODE = '22023';
  END IF;

  -- 4. One-pending-quote enforcement
  FOR v_existing_quote IN
    SELECT q.id, pg_catalog.count(qi.id) AS item_count, COALESCE(q.labour_amount, 0) AS labour_amt
    FROM public.quotes q
    LEFT JOIN public.quote_items qi ON qi.quote_id = q.id
    WHERE q.repair_request_id = p_repair_request_id
      AND q.status = 'PENDING'
    GROUP BY q.id, q.labour_amount
  LOOP
    IF v_existing_quote.item_count > 0 OR v_existing_quote.labour_amt > 0 THEN
      RAISE EXCEPTION 'Cannot create quote: A pending quote already exists for this repair. Wait for the farmer to respond or request changes.';
    ELSE
      DELETE FROM public.quotes WHERE id = v_existing_quote.id;
    END IF;
  END LOOP;

  -- 5. Validate items array or positive labour amount
  IF (p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0) 
     AND COALESCE(p_labour_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Quote must contain at least one itemized part or supply, or a valid labour charge.';
  END IF;

  -- 6. Insert quote header (version 1, PENDING)
  INSERT INTO public.quotes (
    repair_request_id, technician_id, labour_description, labour_amount,
    tax_percent, estimated_completion, warranty_terms, version, status, sent_at, created_at, updated_at
  ) VALUES (
    v_repair.id, v_caller_id, pg_catalog.btrim(p_labour_description), p_labour_amount,
    p_tax_percent, pg_catalog.btrim(p_estimated_completion), nullif(pg_catalog.btrim(p_warranty_terms), ''),
    1, 'PENDING', v_now, v_now, v_now
  )
  RETURNING id INTO v_quote_id;

  -- 7. Insert items (if any specified)
  IF p_items IS NOT NULL AND pg_catalog.jsonb_typeof(p_items) = 'array' AND pg_catalog.jsonb_array_length(p_items) > 0 THEN
    FOR v_item IN SELECT * FROM pg_catalog.jsonb_to_recordset(p_items) AS x(
      part_name text,
      part_spec text,
      quantity int,
      unit_price numeric,
      part_source text,
      catalog_part_id uuid
    )
    LOOP
      IF v_item.part_name IS NULL OR pg_catalog.btrim(v_item.part_name) = '' THEN
        RAISE EXCEPTION 'Part name is required for all quote items.' USING ERRCODE = '22023';
      END IF;
      IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
        RAISE EXCEPTION 'Quantity must be greater than 0 for item %.', v_item.part_name USING ERRCODE = '22003';
      END IF;
      IF v_item.unit_price IS NULL OR v_item.unit_price < 0 THEN
        RAISE EXCEPTION 'Unit price must be non-negative for item %.', v_item.part_name USING ERRCODE = '22003';
      END IF;

      INSERT INTO public.quote_items (
        quote_id, part_name, part_spec, quantity, unit_price, part_source, catalog_part_id, created_at
      ) VALUES (
        v_quote_id, pg_catalog.btrim(v_item.part_name), nullif(pg_catalog.btrim(v_item.part_spec), ''),
        v_item.quantity, v_item.unit_price, coalesce(nullif(pg_catalog.btrim(v_item.part_source), ''), 'In van stock'),
        v_item.catalog_part_id, v_now
      )
      RETURNING * INTO v_item_row;

      v_parts_total := v_parts_total + (v_item.quantity * v_item.unit_price);
      v_inserted_items := v_inserted_items || pg_catalog.to_jsonb(v_item_row);
    END LOOP;
  END IF;

  -- 8. Calculate totals
  v_tax_amount := pg_catalog.round(((v_parts_total + p_labour_amount) * (p_tax_percent / 100.0)), 2);
  v_total_amount := pg_catalog.round((v_parts_total + p_labour_amount + v_tax_amount), 2);

  -- 9. Advance repair status: preserve WAITING_FOR_PARTS strictly if hold is active
  IF v_repair.status = 'WAITING_FOR_PARTS'::public.repair_status AND v_is_hold_active THEN
    v_next_status := 'WAITING_FOR_PARTS';
  ELSE
    v_next_status := 'QUOTE_PENDING';
  END IF;

  UPDATE public.repair_requests
  SET
    status = v_next_status,
    clarification_note = NULL,
    status_since = v_now,
    updated_at = v_now
  WHERE id = v_repair.id;

  -- 10. Timeline event
  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id, created_at
  ) VALUES (
    v_repair.id, v_next_status,
    'Quote formulated & sent (v1: ' || pg_catalog.chr(8377) || v_total_amount::text || ')',
    v_caller_role::text, v_caller_id, v_now
  );

  -- 11. Farmer notification
  INSERT INTO public.notifications (
    recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
  ) VALUES (
    'farmer'::public.user_role, v_repair.farmer_id,
    'Quote ready for repair ' || v_repair.job_number || '. Review and approve the proposed repair.',
    '/farmer/repair/' || v_repair.id::text, false, v_now
  );

  -- 12. Return complete structured quote
  RETURN pg_catalog.jsonb_build_object(
    'id', v_quote_id,
    'repair_request_id', v_repair.id,
    'technician_id', v_caller_id,
    'labour_description', pg_catalog.btrim(p_labour_description),
    'labour_amount', p_labour_amount,
    'tax_percent', p_tax_percent,
    'estimated_completion', pg_catalog.btrim(p_estimated_completion),
    'warranty_terms', nullif(pg_catalog.btrim(p_warranty_terms), ''),
    'version', 1,
    'status', 'PENDING',
    'sent_at', v_now,
    'created_at', v_now,
    'updated_at', v_now,
    'quote_items', v_inserted_items,
    'totals', pg_catalog.jsonb_build_object(
      'partsTotal', v_parts_total,
      'labourAmount', p_labour_amount,
      'taxPercent', p_tax_percent,
      'taxAmount', v_tax_amount,
      'totalAmount', v_total_amount
    )
  );
END;
$create_quote$;

ALTER FUNCTION public.create_quote_atomic(uuid, text, numeric, numeric, text, text, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_quote_atomic(uuid, text, numeric, numeric, text, text, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.create_quote_atomic(uuid, text, numeric, numeric, text, text, jsonb) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. HARDENED QUOTES INSERT RLS POLICY (PRE-ACCEPTANCE 'REQUESTED' EXCLUSION)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Technicians can create quotes" ON public.quotes;
CREATE POLICY "Technicians can create quotes"
  ON public.quotes FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      technician_id = public.current_profile_id()
      AND EXISTS (
        SELECT 1 FROM public.repair_requests r
        WHERE r.id = quotes.repair_request_id
          AND r.technician_id = public.current_profile_id()
          AND r.status NOT IN (
            'REQUESTED'::public.repair_status,
            'COMPLETED'::public.repair_status,
            'CANCELLED'::public.repair_status,
            'CANCELLATION_REQUESTED'::public.repair_status
          )
      )
    )
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- ------------------------------------------------------------------------------
-- 6. HARDENED public.request_service_centre_part() (PRE-ACCEPTANCE & CANCELLATION GATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_service_centre_part(
  p_repair_request_id uuid,
  p_part_id uuid,
  p_quantity int DEFAULT 1,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $request_part$
DECLARE
  v_caller_profile_id uuid;
  v_caller_role public.user_role;
  v_repair record;
  v_part record;
  v_new_request_id uuid;
BEGIN
  SELECT id, role INTO v_caller_profile_id, v_caller_role
  FROM public.profiles
  WHERE auth_user_id = auth.uid() 
     OR id = auth.uid()
     OR (clerk_user_id IS NOT NULL AND clerk_user_id = auth.jwt()->>'sub')
  LIMIT 1;

  IF v_caller_profile_id IS NULL THEN
    v_caller_profile_id := public.current_profile_id();
    v_caller_role := public.current_user_role();
  END IF;

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('technician', 'admin') THEN
    RAISE EXCEPTION 'Unauthorized: Only technicians or administrators can request spare parts.'
      USING ERRCODE = '42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Requested quantity must be at least 1.'
      USING ERRCODE = '22000';
  END IF;

  -- Validate repair assignment with row lock to serialize concurrent ticket reassignment
  SELECT * INTO v_repair
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Repair request not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_caller_role = 'technician' AND v_repair.technician_id IS DISTINCT FROM v_caller_profile_id THEN
    RAISE EXCEPTION 'Unauthorized: You are not assigned to this repair ticket.'
      USING ERRCODE = '42501';
  END IF;

  -- Pre-acceptance and lifecycle gate: REQUESTED and CANCELLATION_REQUESTED are strictly rejected
  IF v_repair.status IN (
    'REQUESTED'::public.repair_status,
    'CANCELLATION_REQUESTED'::public.repair_status,
    'COMPLETED'::public.repair_status,
    'CANCELLED'::public.repair_status
  ) THEN
    RAISE EXCEPTION 'Cannot request parts for repair in % status (must be active and accepted).', v_repair.status
      USING ERRCODE = '22000';
  END IF;

  -- Validate part exists
  SELECT * INTO v_part
  FROM public.service_centre_parts
  WHERE id = p_part_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Part not found in Service Centre catalog.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Insert requisition
  INSERT INTO public.service_centre_part_requests (
    repair_request_id,
    part_id,
    quantity,
    status,
    requested_by,
    notes
  ) VALUES (
    v_repair.id,
    v_part.id,
    p_quantity,
    'PENDING',
    v_caller_profile_id,
    p_notes
  )
  RETURNING id INTO v_new_request_id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'part_request_id', v_new_request_id,
    'repair_request_id', v_repair.id,
    'part_id', v_part.id,
    'part_name', v_part.name,
    'part_number', v_part.part_number,
    'quantity', p_quantity,
    'status', 'PENDING'
  );
END;
$request_part$;

ALTER FUNCTION public.request_service_centre_part(uuid, uuid, int, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.request_service_centre_part(uuid, uuid, int, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.request_service_centre_part(uuid, uuid, int, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. HARDENED public.record_load_test_signoff() (STRICT 'IN_PROGRESS' GATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_load_test_signoff(
  p_repair_request_id UUID,
  p_passed BOOLEAN,
  p_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $record_load_test$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_caller_role_text TEXT := public.current_user_role()::text;
  v_repair RECORD;
  v_is_facility_member BOOLEAN := FALSE;
BEGIN
  -- 1. Lock Target Repair
  SELECT id, status, technician_id, facility_id, load_test_passed
  INTO v_repair
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.' USING ERRCODE = '02000';
  END IF;

  -- 2. Lifecycle Guards:
  -- Immutability Guard: Cannot alter load test after COMPLETED
  IF v_repair.status = 'COMPLETED'::public.repair_status THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD: Load test results cannot be modified after repair is completed.'
      USING ERRCODE = '42501';
  END IF;

  -- Strict IN_PROGRESS Status Gate: Load test sign-off is permitted strictly while repair is IN_PROGRESS
  IF v_repair.status <> 'IN_PROGRESS'::public.repair_status THEN
    RAISE EXCEPTION 'INVALID_STATUS: Load test results can only be recorded when repair is IN_PROGRESS (current status: %).', v_repair.status
      USING ERRCODE = '22000';
  END IF;

  -- 3. Authorization Check
  IF v_repair.facility_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = v_repair.facility_id
        AND technician_profile_id = v_caller_profile_id
        AND status = 'ACTIVE'
    ) INTO v_is_facility_member;
  END IF;

  IF NOT (
    v_caller_role_text IN ('admin', 'service_centre') OR
    v_repair.technician_id = v_caller_profile_id OR
    v_is_facility_member
  ) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only assigned technician, facility technician, or Service Centre admin can record load testing.'
      USING ERRCODE = '42501';
  END IF;

  -- 4. Minimum Notes Validation (at least 10 characters documenting operational metrics)
  IF p_notes IS NULL OR pg_catalog.length(pg_catalog.btrim(p_notes)) < 10 THEN
    RAISE EXCEPTION 'INSUFFICIENT_NOTES: Load test notes must detail operational metrics (engine temperature, pressure, etc.).'
      USING ERRCODE = '22000';
  END IF;

  -- 5. Record Result
  UPDATE public.repair_requests
  SET load_test_passed = p_passed,
      load_test_notes = p_notes,
      load_tested_at = pg_catalog.now(),
      load_tested_by = v_caller_profile_id,
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'repair_id', p_repair_request_id,
    'load_test_passed', p_passed,
    'recorded_at', pg_catalog.now()
  );
END;
$record_load_test$;

ALTER FUNCTION public.record_load_test_signoff(UUID, BOOLEAN, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_load_test_signoff(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.record_load_test_signoff(UUID, BOOLEAN, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. HARDENED public.claim_repair_visual_diagnostic() (ROLE-SCOPED PRE-ACCEPTANCE GATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_repair_visual_diagnostic(
  p_repair_request_id uuid,
  p_force_rescan boolean default false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $claim_visual_diagnostic$
DECLARE
  v_caller_profile_id uuid := public.current_profile_id();
  v_caller_role public.user_role := public.current_user_role();
  v_record record;
  v_vd jsonb;
  v_status text;
  v_attempts integer := 0;
  v_rescan_count integer := 0;
  v_claimed_at timestamptz;
  v_last_attempt_at timestamptz;
  v_claim_token uuid;
  v_photos_count integer;
  v_consent jsonb;
  v_opt_in_granted boolean := false;
  v_is_corrupted boolean := false;
  
  -- Strict Constants
  c_stale_seconds constant interval := interval '60 seconds';
  c_cooldown_seconds constant interval := interval '30 seconds';
  c_max_attempts constant integer := 3;
  c_max_rescans constant integer := 5;
  c_now constant timestamptz := pg_catalog.clock_timestamp();
  v_utc_now text := pg_catalog.to_char(c_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  
  v_prior_history jsonb;
  v_archived_entry jsonb;
  v_raw_val text;
BEGIN
  -- 1. Verify authenticated profile identity
  IF v_caller_profile_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'UNAUTHENTICATED');
  END IF;

  -- 2. Lock target repair request row (including status)
  SELECT 
    id, farmer_id, technician_id, photos, assessment, status
  INTO v_record
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'REPAIR_REQUEST_NOT_FOUND');
  END IF;

  -- 3. Authorization check using verified repository columns
  IF v_caller_role = 'farmer' THEN
    IF v_record.farmer_id != v_caller_profile_id THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'FORBIDDEN_REQUEST_ACCESS');
    END IF;
    IF p_force_rescan THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'FORBIDDEN_FARMER_CANNOT_FORCE_RESCAN');
    END IF;
  ELSIF v_caller_role = 'technician' THEN
    IF v_record.technician_id IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'CANNOT_ACCESS_UNASSIGNED_TICKET');
    END IF;
    IF v_record.technician_id != v_caller_profile_id THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'FORBIDDEN_TECHNICIAN_NOT_ASSIGNED');
    END IF;

    -- Pre-acceptance gate: Technicians cannot claim visual defect diagnostics while ticket is in REQUESTED status.
    -- Farmer intake diagnostics and admin force-rescans on REQUESTED tickets remain 100% permitted.
    IF v_record.status = 'REQUESTED'::public.repair_status THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST',
        'details', 'Technicians cannot initiate visual defect diagnostics before accepting the repair ticket.'
      );
    END IF;
  ELSIF v_caller_role != 'admin' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ROLE');
  END IF;

  -- 4. Mandatory Farmer Consent Gate (Non-bypassable by staff or admin)
  v_vd := coalesce(v_record.assessment->'visualDiagnostics', '{}'::jsonb);
  v_consent := coalesce(v_vd->'consent', '{}'::jsonb);
  
  v_opt_in_granted := coalesce(
    pg_catalog.jsonb_typeof(v_consent->'optInGranted') = 'boolean' 
    AND (v_consent->'optInGranted') = 'true'::jsonb, 
    false
  );

  IF NOT v_opt_in_granted THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false, 
      'error', 'CONSENT_NOT_GRANTED', 
      'details', 'Farmer has not opted in to AI Visual Diagnostics for this repair request.'
    );
  END IF;

  -- 5. Photo Validation Gate (Requires between 1 and 4 photos)
  v_photos_count := coalesce(pg_catalog.array_length(v_record.photos, 1), 0);
  IF v_photos_count = 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'NO_PHOTOS_AVAILABLE');
  END IF;

  -- 6. Safe Fail-Closed Metadata Parsing
  v_status := coalesce(v_vd->>'status', 'NOT_REQUESTED');

  -- 6.1 Strictly bounded attempts parsing (0-3)
  v_raw_val := v_vd->>'attempts';
  IF v_raw_val IS NULL THEN
    v_attempts := 0;
  ELSIF v_raw_val ~ '^[0-3]$' THEN
    v_attempts := v_raw_val::integer;
  ELSE
    v_is_corrupted := true;
    v_attempts := c_max_attempts;
  END IF;

  -- 6.2 Strictly bounded rescan_count parsing (0-5)
  v_raw_val := v_vd->>'rescan_count';
  IF v_raw_val IS NULL THEN
    v_rescan_count := 0;
  ELSIF v_raw_val ~ '^[0-5]$' THEN
    v_rescan_count := v_raw_val::integer;
  ELSE
    v_is_corrupted := true;
    v_rescan_count := c_max_rescans;
  END IF;

  -- 6.3 Fail-closed claimed_at parsing (cannot be stolen as stale if corrupt)
  v_raw_val := v_vd->>'claimed_at';
  IF v_raw_val IS NOT NULL THEN
    IF v_raw_val ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}' THEN
      BEGIN
        v_claimed_at := v_raw_val::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_is_corrupted := true;
        v_claimed_at := c_now;
      END;
    ELSE
      v_is_corrupted := true;
      v_claimed_at := c_now;
    END IF;
  ELSE
    v_claimed_at := null;
  END IF;

  -- 6.4 Fail-closed lastAttemptAt parsing (cannot bypass cooldown if corrupt)
  v_raw_val := v_vd->>'lastAttemptAt';
  IF v_raw_val IS NOT NULL THEN
    IF v_raw_val ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}' THEN
      BEGIN
        v_last_attempt_at := v_raw_val::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_is_corrupted := true;
        v_last_attempt_at := c_now;
      END;
    ELSE
      v_is_corrupted := true;
      v_last_attempt_at := c_now;
    END IF;
  ELSE
    v_last_attempt_at := null;
  END IF;

  -- 6.5 Fail-closed rejection of corrupted metadata
  IF v_is_corrupted THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'CORRUPTED_METADATA_ADMIN_REPAIR_REQUIRED',
      'details', 'Diagnostic metadata is corrupted. Administrator must repair.'
    );
  END IF;

  -- 7. Staff Force Re-scan Branch (p_force_rescan = true)
  IF p_force_rescan THEN
    IF v_status NOT IN ('FAILED', 'ANALYZED', 'SKIPPED') THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'INVALID_FORCE_RESCAN_SOURCE_STATE',
        'current_status', v_status,
        'details', 'Force rescan is only permitted from FAILED, ANALYZED, or SKIPPED states.'
      );
    END IF;

    IF v_last_attempt_at IS NOT NULL AND (c_now - v_last_attempt_at) < c_cooldown_seconds THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'COOLDOWN_ACTIVE',
        'retry_after_seconds', extract(epoch from (c_cooldown_seconds - (c_now - v_last_attempt_at)))::integer
      );
    END IF;

    IF v_rescan_count >= c_max_rescans THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'MAX_RESCANS_EXCEEDED');
    END IF;

    IF pg_catalog.jsonb_typeof(v_vd->'history') = 'array' THEN
      v_prior_history := v_vd->'history';
    ELSE
      v_prior_history := '[]'::jsonb;
    END IF;

    v_archived_entry := pg_catalog.jsonb_build_object(
      'archivedAt', v_utc_now,
      'archivedByProfileId', v_caller_profile_id,
      'previousStatus', v_status,
      'attempts', v_attempts,
      'lastErrorCode', v_vd->>'lastErrorCode',
      'lastErrorMessage', v_vd->>'lastErrorMessage',
      'lastAttemptAt', v_vd->>'lastAttemptAt',
      'visualAnomalies', coalesce(v_vd->'visualAnomalies', '[]'::jsonb),
      'stagedParts', coalesce(v_vd->'stagedParts', '[]'::jsonb)
    );
    v_prior_history := v_prior_history || pg_catalog.jsonb_build_array(v_archived_entry);

    v_attempts := 1;
    v_rescan_count := v_rescan_count + 1;
    v_claim_token := pg_catalog.gen_random_uuid();

    UPDATE public.repair_requests
    SET assessment = pg_catalog.jsonb_set(
      coalesce(assessment, '{}'::jsonb),
      '{visualDiagnostics}',
      pg_catalog.jsonb_build_object(
        'status', 'PROCESSING',
        'claim_token', v_claim_token,
        'claimed_at', v_utc_now,
        'lastAttemptAt', v_utc_now,
        'claimedByProfileId', v_caller_profile_id,
        'attempts', v_attempts,
        'rescan_count', v_rescan_count,
        'consent', v_consent,
        'history', v_prior_history
      )
    )
    WHERE id = p_repair_request_id;

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'claim_token', v_claim_token,
      'status', 'PROCESSING',
      'attempt', v_attempts,
      'rescan_count', v_rescan_count
    );
  END IF;

  -- 8. Standard Claims Branch (p_force_rescan = false)
  IF v_status = 'NOT_REQUESTED' THEN
    IF v_last_attempt_at IS NOT NULL AND (c_now - v_last_attempt_at) < c_cooldown_seconds THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false, 
        'error', 'COOLDOWN_ACTIVE', 
        'retry_after_seconds', extract(epoch from (c_cooldown_seconds - (c_now - v_last_attempt_at)))::integer
      );
    END IF;

    IF v_attempts >= c_max_attempts THEN
      UPDATE public.repair_requests
      SET assessment = pg_catalog.jsonb_set(
        coalesce(assessment, '{}'::jsonb),
        '{visualDiagnostics}',
        v_vd || pg_catalog.jsonb_build_object(
          'status', 'FAILED',
          'claim_token', null,
          'attempts', v_attempts,
          'rescan_count', v_rescan_count,
          'lastAttemptAt', coalesce(v_vd->>'lastAttemptAt', v_utc_now),
          'lastErrorCode', 'MAX_ATTEMPTS_EXCEEDED',
          'lastErrorMessage', 'Maximum automated diagnostic attempts exhausted. Requires staff force rescan.',
          'consent', v_consent,
          'history', coalesce(v_vd->'history', '[]'::jsonb)
        )
      )
      WHERE id = p_repair_request_id;

      RETURN pg_catalog.jsonb_build_object(
        'success', false, 
        'error', 'MAX_ATTEMPTS_EXCEEDED',
        'status', 'FAILED',
        'details', 'Ticket transitioned to FAILED. An authorized assigned technician or administrator must force rescan.'
      );
    END IF;

    v_attempts := v_attempts + 1;
    v_claim_token := pg_catalog.gen_random_uuid();

    UPDATE public.repair_requests
    SET assessment = pg_catalog.jsonb_set(
      coalesce(assessment, '{}'::jsonb),
      '{visualDiagnostics}',
      pg_catalog.jsonb_build_object(
        'status', 'PROCESSING',
        'claim_token', v_claim_token,
        'claimed_at', v_utc_now,
        'lastAttemptAt', v_utc_now,
        'claimedByProfileId', v_caller_profile_id,
        'attempts', v_attempts,
        'rescan_count', v_rescan_count,
        'consent', v_consent,
        'history', coalesce(v_vd->'history', '[]'::jsonb)
      )
    )
    WHERE id = p_repair_request_id;

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'claim_token', v_claim_token,
      'status', 'PROCESSING',
      'attempt', v_attempts,
      'rescan_count', v_rescan_count
    );

  ELSIF v_status = 'PROCESSING' THEN
    IF v_claimed_at IS NOT NULL AND (c_now - v_claimed_at) > c_stale_seconds THEN
      IF v_attempts >= c_max_attempts THEN
        UPDATE public.repair_requests
        SET assessment = pg_catalog.jsonb_set(
          assessment,
          '{visualDiagnostics}',
          v_vd || pg_catalog.jsonb_build_object(
            'status', 'FAILED',
            'claim_token', null,
            'lastErrorCode', 'STALE_CLAIM_TIMEOUT_MAX_ATTEMPTS',
            'lastErrorMessage', 'Prior analysis worker timed out and maximum retry attempts reached.',
            'lastAttemptAt', v_utc_now
          )
        )
        WHERE id = p_repair_request_id;

        RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'MAX_ATTEMPTS_EXCEEDED');
      END IF;

      IF v_last_attempt_at IS NOT NULL AND (c_now - v_last_attempt_at) < c_cooldown_seconds THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', false, 
          'error', 'COOLDOWN_ACTIVE', 
          'retry_after_seconds', extract(epoch from (c_cooldown_seconds - (c_now - v_last_attempt_at)))::integer
        );
      END IF;

      v_attempts := v_attempts + 1;
      v_claim_token := pg_catalog.gen_random_uuid();

      UPDATE public.repair_requests
      SET assessment = pg_catalog.jsonb_set(
        assessment,
        '{visualDiagnostics}',
        v_vd || pg_catalog.jsonb_build_object(
          'claim_token', v_claim_token,
          'claimed_at', v_utc_now,
          'lastAttemptAt', v_utc_now,
          'claimedByProfileId', v_caller_profile_id,
          'attempts', v_attempts
        )
      )
      WHERE id = p_repair_request_id;

      RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'claim_token', v_claim_token,
        'status', 'PROCESSING',
        'attempt', v_attempts
      );
    ELSE
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'ALREADY_PROCESSING');
    END IF;

  ELSIF v_status = 'RETRYABLE_ERROR' THEN
    IF v_attempts >= c_max_attempts THEN
      UPDATE public.repair_requests
      SET assessment = pg_catalog.jsonb_set(
        assessment,
        '{visualDiagnostics}',
        v_vd || pg_catalog.jsonb_build_object(
          'status', 'FAILED',
          'claim_token', null,
          'lastErrorCode', 'MAX_RETRIES_EXCEEDED',
          'lastErrorMessage', 'All retry attempts exhausted. Requires staff force rescan.',
          'lastAttemptAt', v_utc_now
        )
      )
      WHERE id = p_repair_request_id;

      RETURN pg_catalog.jsonb_build_object(
        'success', false, 
        'error', 'MAX_ATTEMPTS_EXCEEDED', 
        'status', 'FAILED',
        'details', 'Ticket reached 3 attempts and has transitioned to FAILED. Requires staff force rescan.'
      );
    END IF;

    IF v_last_attempt_at IS NOT NULL AND (c_now - v_last_attempt_at) < c_cooldown_seconds THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false, 
        'error', 'COOLDOWN_ACTIVE', 
        'retry_after_seconds', extract(epoch from (c_cooldown_seconds - (c_now - v_last_attempt_at)))::integer
      );
    END IF;

    v_attempts := v_attempts + 1;
    v_claim_token := pg_catalog.gen_random_uuid();

    UPDATE public.repair_requests
    SET assessment = pg_catalog.jsonb_set(
      assessment,
      '{visualDiagnostics}',
      v_vd || pg_catalog.jsonb_build_object(
        'status', 'PROCESSING',
        'claim_token', v_claim_token,
        'claimed_at', v_utc_now,
        'lastAttemptAt', v_utc_now,
        'claimedByProfileId', v_caller_profile_id,
        'attempts', v_attempts
      )
    )
    WHERE id = p_repair_request_id;

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'claim_token', v_claim_token,
      'status', 'PROCESSING',
      'attempt', v_attempts,
      'rescan_count', v_rescan_count
    );

  ELSIF v_status IN ('ANALYZED', 'FAILED', 'SKIPPED') THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false, 
      'error', 'TERMINAL_STATE', 
      'status', v_status,
      'details', 'Terminal state reached. Requires authorized staff force rescan.'
    );

  ELSE
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'UNKNOWN_DIAGNOSTIC_STATE', 'status', v_status);
  END IF;
END;
$claim_visual_diagnostic$;

ALTER FUNCTION public.claim_repair_visual_diagnostic(uuid, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_repair_visual_diagnostic(uuid, boolean) FROM public, anon, service_role;
GRANT EXECUTE ON FUNCTION public.claim_repair_visual_diagnostic(uuid, boolean) TO authenticated;

-- ==============================================================================
-- End of Migration 20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql
-- ==============================================================================
