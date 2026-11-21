-- ==============================================================================
-- TerraByte Phase 15 M1-HIGH-01 Forward Migration
-- Migration #48: 20261110120000_phase15_m1_high01_facility_owner_deletion.sql
--
-- Objective:
--   Remediate M1-HIGH-01 (Facility Owner account deletion failure, SQLSTATE 23503,
--   CANNOT_DELETE_FACILITY_OWNER) and harden workshop closure lifecycle according
--   to the approved Revision R3 remediation plan:
--     docs/audits/phase-15/PHASE15_M1_HIGH_01_REMEDIATION_PLAN.md
--
-- Contents:
--   0. Read-only PG17 ownership & privilege preflight check (fails closed with 42501)
--   1. Trigger & Policy Hardening:
--      - public.guard_facility_drop_off_approval() (SECURITY INVOKER, OWNER TO postgres)
--      - trg_guard_facility_drop_off_approval trigger recreation
--      - repair_facilities_update_policy (defense-in-depth WITH CHECK (is_active = TRUE))
--      - repair_facilities_select_policy (safe historical repair participant visibility, U3)
--   2. New RPC:
--      - public.close_owned_facility(UUID) (Owner-only R2-05, preserves OWNER->RESIGNED R2-01, U2, U4)
--   3. Hardened Forward-Updated Account Deletion RPC:
--      - public.delete_user_account() (Acyclic lock order R2-04, F1-F4 gates, D1 strict two-step,
--        Option 2A PII scrub D2, preserves M1-MED-03 D4)
--   4. Hardened Facility Ownership Transfer RPC:
--      - public.transfer_facility_ownership(UUID, UUID) (D5/5A persona verification,
--        U1 active member requirement for owner-initiated transfer)
--   5. Concurrency & Closure Hardening:
--      - public.invite_technician_to_facility(UUID, TEXT, TEXT) (Parent FOR SHARE lock first)
--      - public.accept_facility_invitation(UUID) (Parent FOR SHARE lock first)
--   6. Canonical Demo Reset RPC Wrapper:
--      - public.reset_demo_data() (Wrapped with terrabyte.facility_op = 'demo_reset')
--
-- Invariants:
--   - Migration #47 remains 100% untouched at SHA-256:
--     42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F
--   - All redefined routines assigned OWNER TO postgres with SET search_path = ''
--   - Non-superuser execution against unaligned schema fails closed at Statement 0
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. M1-HIGH-01 PREFLIGHT: READ-ONLY PG17 OWNERSHIP & PRIVILEGE PRECONDITION CHECK
-- ------------------------------------------------------------------------------
DO $m1_high_01_owner_preflight$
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
  v_has_owner_set_only BOOLEAN;
  v_can_set_postgres BOOLEAN;
  v_target_has_schema_create BOOLEAN;
  v_proc RECORD;
  v_failures TEXT[] := ARRAY[]::TEXT[];
BEGIN
  -- 0. Verify public schema exists
  SELECT n.oid INTO v_public_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'public';

  IF v_public_oid IS NULL THEN
    RAISE EXCEPTION 'M1_HIGH_01_PREFLIGHT_MISSING_SCHEMA: Required schema public does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  -- 1. Verify target owner role postgres exists
  SELECT r.oid INTO v_target_owner_oid
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = 'postgres';

  IF v_target_owner_oid IS NULL THEN
    RAISE EXCEPTION 'M1_HIGH_01_PREFLIGHT_MISSING_ROLE: Target owner role postgres does not exist.'
      USING ERRCODE = '42704';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE)
  INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = CURRENT_USER;

  -- 2. Verify all 7 mandatory pre-existing public tables exist unconditionally
  FOREACH v_rel IN ARRAY ARRAY[
    'repair_facilities',
    'facility_memberships',
    'facility_bay_reservations',
    'technician_profiles',
    'profiles',
    'equipment',
    'repair_requests'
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
      RAISE EXCEPTION 'M1_HIGH_01_PREFLIGHT_MISSING_RELATION: Required table public.% does not exist.',
        v_rel
        USING ERRCODE = '42P01';
    END IF;
  END LOOP;

  -- 3. Non-superuser PG17 precondition verification (superuser bypasses DAC/ownership checks).
  IF NOT COALESCE(v_exec_is_super, FALSE) THEN
    -- Verify schema public + target role 'postgres' prerequisites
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

    -- Verify table ownership / alteration rights for all 7 tables
    FOREACH v_rel IN ARRAY ARRAY[
      'repair_facilities',
      'facility_memberships',
      'facility_bay_reservations',
      'technician_profiles',
      'profiles',
      'equipment',
      'repair_requests'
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
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET');
      v_can_set_postgres := (v_owner = 'postgres'::name) OR v_can_set_target;
      v_target_has_schema_create := (v_owner = 'postgres'::name) OR v_target_pub_create;

      IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'table:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
            v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          )
        );
      END IF;
    END LOOP;

    -- Verify routine ownership / alteration rights for all 7 routines if already existing
    FOR v_proc IN
      SELECT
        exp.proname,
        exp.arg_types,
        p.proowner AS owner_oid,
        r.rolname AS owner_name
      FROM (
        VALUES
          ('guard_facility_drop_off_approval', ''),
          ('close_owned_facility', 'uuid'),
          ('delete_user_account', ''),
          ('transfer_facility_ownership', 'uuid, uuid'),
          ('invite_technician_to_facility', 'uuid, text, text'),
          ('accept_facility_invitation', 'uuid'),
          ('reset_demo_data', '')
      ) AS exp(proname, arg_types)
      JOIN pg_catalog.pg_proc p
        ON p.pronamespace = v_public_oid
       AND p.proname = exp.proname
       AND pg_catalog.oidvectortypes(p.proargtypes) = exp.arg_types
      JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
    LOOP
      v_can_act_as_owner :=
        (v_proc.owner_name = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_proc.owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_proc.owner_oid, 'SET');
      v_can_set_postgres := (v_proc.owner_name = 'postgres'::name) OR v_can_set_target;
      v_target_has_schema_create := (v_proc.owner_name = 'postgres'::name) OR v_target_pub_create;

      IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'routine:public.%I(%s)(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
            v_proc.proname, v_proc.arg_types, v_proc.owner_name,
            v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          )
        );
      END IF;
    END LOOP;
  END IF;

  IF pg_catalog.cardinality(v_failures) > 0 THEN
    RAISE EXCEPTION
      'M1_HIGH_01_PREFLIGHT_FAILED: Preflight blocked before any #48 DDL/DML as CURRENT_USER % (SESSION_USER %, superuser=false): %.',
      CURRENT_USER, SESSION_USER, pg_catalog.array_to_string(v_failures, '; ')
      USING ERRCODE = '42501',
            HINT = 'Run Phase 15 M1-HIGH-01 migration #48 as supabase_admin (superuser), or ensure executing role holds public USAGE/CREATE, inherits current owners of all #48-modified tables/routines (USAGE), can SET/USAGE postgres, and postgres holds CREATE on schema public.';
  END IF;
END
$m1_high_01_owner_preflight$;

-- ------------------------------------------------------------------------------
-- 1. TRIGGER & POLICY HARDENING
-- ------------------------------------------------------------------------------

-- 1A. public.guard_facility_drop_off_approval() (SECURITY INVOKER, OWNER TO postgres)
CREATE OR REPLACE FUNCTION public.guard_facility_drop_off_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role_text TEXT := COALESCE(public.current_user_role()::text, '');
  v_fac_op TEXT := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');
  v_demo_fac_id CONSTANT UUID := '00000000-0000-0000-0020-000000000001'::uuid;
  v_is_postgres_demo_reset BOOLEAN := (CURRENT_USER = 'postgres' AND v_fac_op = 'demo_reset' AND NEW.id = v_demo_fac_id);
  v_is_postgres_governed_closure BOOLEAN := (
    CURRENT_USER = 'postgres'
    AND v_fac_op = 'governed_closure'
    AND NEW.is_active IS FALSE
    AND NEW.drop_off_approved IS FALSE
    AND NEW.drop_off_approved_at IS NULL
  );
BEGIN
  -- 1. Permanent closure immutability (R2-02)
  IF OLD.is_active IS FALSE THEN
    IF v_is_postgres_demo_reset THEN
      RETURN NEW;
    END IF;
    IF v_is_postgres_governed_closure
       AND NEW.owner_profile_id IS NOT DISTINCT FROM OLD.owner_profile_id
       AND NEW.name IS NOT DISTINCT FROM OLD.name
       AND NEW.village IS NOT DISTINCT FROM OLD.village
       AND NEW.tahsil IS NOT DISTINCT FROM OLD.tahsil
       AND NEW.address IS NOT DISTINCT FROM OLD.address
       AND NEW.latitude IS NOT DISTINCT FROM OLD.latitude
       AND NEW.longitude IS NOT DISTINCT FROM OLD.longitude
       AND NEW.max_equipment_capacity IS NOT DISTINCT FROM OLD.max_equipment_capacity
       AND NEW.operating_hours IS NOT DISTINCT FROM OLD.operating_hours
       AND NEW.drop_off_approved_by IS NOT DISTINCT FROM OLD.drop_off_approved_by
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'FACILITY_CLOSED: Permanently closed facilities cannot be reopened or modified.'
      USING ERRCODE = '22000';
  END IF;

  -- 2. Block non-governed active -> inactive transitions outside close_owned_facility()
  IF NEW.is_active IS FALSE AND OLD.is_active IS TRUE AND NOT v_is_postgres_governed_closure THEN
    RAISE EXCEPTION 'ACCESS_DENIED: Facility closure must be executed via close_owned_facility().'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Drop-off approval gate
  IF NEW.drop_off_approved IS DISTINCT FROM OLD.drop_off_approved THEN
    IF v_is_postgres_governed_closure OR v_is_postgres_demo_reset THEN
      RETURN NEW;
    END IF;
    IF v_role_text NOT IN ('admin', 'service_centre') THEN
      RAISE EXCEPTION 'ACCESS_DENIED: Only Service Centre administrators can modify drop_off_approved status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_facility_drop_off_approval() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_facility_drop_off_approval() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_facility_drop_off_approval() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_facility_drop_off_approval ON public.repair_facilities;
CREATE TRIGGER trg_guard_facility_drop_off_approval
BEFORE UPDATE ON public.repair_facilities
FOR EACH ROW EXECUTE FUNCTION public.guard_facility_drop_off_approval();

-- 1B. repair_facilities_update_policy Defense-in-Depth Update
DROP POLICY IF EXISTS "repair_facilities_update_policy" ON public.repair_facilities;
CREATE POLICY "repair_facilities_update_policy"
  ON public.repair_facilities FOR UPDATE
  TO authenticated
  USING (
    owner_profile_id = public.current_profile_id()
    OR public.current_user_role()::text IN ('admin', 'service_centre')
    OR EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = repair_facilities.id
        AND technician_profile_id = public.current_profile_id()
        AND role IN ('OWNER', 'MANAGER')
        AND status = 'ACTIVE'
    )
  )
  WITH CHECK (is_active = TRUE);

-- 1C. repair_facilities_select_policy Safe Historical Visibility Update (U3)
DROP POLICY IF EXISTS "repair_facilities_select_policy" ON public.repair_facilities;
CREATE POLICY "repair_facilities_select_policy"
  ON public.repair_facilities FOR SELECT
  TO authenticated
  USING (
    (drop_off_approved = TRUE AND is_active = TRUE)
    OR owner_profile_id = public.current_profile_id()
    OR public.current_user_role()::text IN ('admin', 'service_centre')
    OR EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = repair_facilities.id
        AND technician_profile_id = public.current_profile_id()
        AND status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM public.repair_requests rr
      WHERE rr.facility_id = repair_facilities.id
        AND (rr.farmer_id = public.current_profile_id() OR rr.technician_id = public.current_profile_id())
    )
  );

-- ------------------------------------------------------------------------------
-- 2. NEW RPC: public.close_owned_facility(UUID) (Owner-Only per R2-05, U2, U4)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_owned_facility(
  p_facility_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_facility RECORD;
  v_prev_fac_op TEXT;
  v_invitations_revoked INT := 0;
  v_suspended_resigned INT := 0;
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_facility_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Facility ID is required.' USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Step 1: repair_facilities FOR UPDATE
  SELECT id, name, owner_profile_id, is_active, drop_off_approved
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = p_facility_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Facility does not exist.' USING ERRCODE = '02000';
  END IF;

  -- R2-05: Restricted strictly to the authenticated registered Facility OWNER
  IF v_facility.owner_profile_id IS DISTINCT FROM v_caller_profile_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the registered facility owner can close this workshop.'
      USING ERRCODE = '42501';
  END IF;

  -- Idempotent exit if already permanently closed
  IF v_facility.is_active IS FALSE AND v_facility.drop_off_approved IS FALSE THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'already_closed', true,
      'facility_id', p_facility_id
    );
  END IF;

  -- Canonical Lock Steps 2-4: repair_requests -> facility_bay_reservations -> facility_memberships
  PERFORM 1 FROM public.repair_requests WHERE facility_id = p_facility_id ORDER BY id ASC FOR UPDATE;
  PERFORM 1 FROM public.facility_bay_reservations WHERE facility_id = p_facility_id ORDER BY id ASC FOR UPDATE;
  PERFORM 1 FROM public.facility_memberships WHERE facility_id = p_facility_id ORDER BY id ASC FOR UPDATE;

  -- F1: No active non-owner co-staff
  IF EXISTS (
    SELECT 1 FROM public.facility_memberships
    WHERE facility_id = p_facility_id
      AND technician_profile_id <> v_facility.owner_profile_id
      AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'FACILITY_OWNERSHIP_TRANSFER_REQUIRED: Remove active workshop members or transfer ownership before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  -- F2: No non-terminal repairs at facility (even unassigned or assigned to another tech)
  IF EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE facility_id = p_facility_id
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) THEN
    RAISE EXCEPTION 'FACILITY_ACTIVE_REPAIRS_EXIST: Complete, cancel, or reroute all active workshop repairs before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  -- F3: No physical bay custody remaining (including CANCELLED drop-offs awaiting release)
  IF EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE facility_id = p_facility_id
      AND delivery_mode = 'WORKSHOP_DROPOFF'
      AND dropped_off_at IS NOT NULL
      AND COALESCE(handover_status, 'PENDING') <> 'RELEASED'
  ) THEN
    RAISE EXCEPTION 'FACILITY_UNRELEASED_CUSTODY_EXISTS: Confirm physical release of all checked-in workshop machinery before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  -- F4: No active unexpired bay reservations
  IF EXISTS (
    SELECT 1 FROM public.facility_bay_reservations
    WHERE facility_id = p_facility_id
      AND status = 'RESERVED'
      AND expires_at > pg_catalog.now()
  ) THEN
    RAISE EXCEPTION 'FACILITY_ACTIVE_RESERVATIONS_EXIST: Active workshop bay reservations must expire, cancel, or be rerouted before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  v_prev_fac_op := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', 'governed_closure', true);

    UPDATE public.repair_facilities
    SET is_active = FALSE,
        drop_off_approved = FALSE,
        drop_off_approved_at = NULL,
        updated_at = pg_catalog.now()
    WHERE id = p_facility_id;

    -- 1. Revoke (DELETE) unaccepted pending INVITED rows only
    WITH del_inv AS (
      DELETE FROM public.facility_memberships
      WHERE facility_id = p_facility_id
        AND role <> 'OWNER'
        AND status = 'INVITED'
      RETURNING id
    ) SELECT pg_catalog.count(*)::int INTO v_invitations_revoked FROM del_inv;

    -- 2. Transition any non-owner SUSPENDED rows to RESIGNED (preserving existing RESIGNED audit rows)
    WITH upd_susp AS (
      UPDATE public.facility_memberships
      SET status = 'RESIGNED',
          updated_at = pg_catalog.now()
      WHERE facility_id = p_facility_id
        AND role <> 'OWNER'
        AND status = 'SUSPENDED'
      RETURNING id
    ) SELECT pg_catalog.count(*)::int INTO v_suspended_resigned FROM upd_susp;

    -- 3. R2-01 CRITICAL: Preserve OWNER membership row and role='OWNER', transitioning status -> 'RESIGNED'
    UPDATE public.facility_memberships
    SET status = 'RESIGNED',
        updated_at = pg_catalog.now()
    WHERE facility_id = p_facility_id
      AND technician_profile_id = v_facility.owner_profile_id
      AND role = 'OWNER'
      AND status IS DISTINCT FROM 'RESIGNED';

    -- 4. Detach technician primary_facility_id pointing to closed workshop
    UPDATE public.technician_profiles
    SET primary_facility_id = NULL,
        updated_at = pg_catalog.now()
    WHERE primary_facility_id = p_facility_id;

    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'already_closed', false,
    'facility_id', p_facility_id,
    'invitations_revoked', v_invitations_revoked,
    'suspended_members_resigned', v_suspended_resigned
  );
END;
$$;

ALTER FUNCTION public.close_owned_facility(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.close_owned_facility(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_owned_facility(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. HARDENED FORWARD-UPDATED ACCOUNT DELETION RPC: public.delete_user_account()
-- ------------------------------------------------------------------------------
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

  -- Step 1: Unlocked profile resolution (never lock profiles before parent/child tables; R2-04)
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

  -- Step 2: Transaction-scoped advisory serialization of same-user concurrent delete_user_account() (R2-04)
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('terrabyte_delete_account'),
    pg_catalog.hashtext(v_profile.id::text)
  );

  -- Step 3: Canonical Acyclic Lock Order (NO profiles lock until Step 3f)
  -- 3a. equipment
  PERFORM 1 FROM public.equipment WHERE farmer_id = v_profile.id ORDER BY id ASC FOR UPDATE;

  -- 3b. repair_facilities (all 0..N owned facilities ordered deterministically by UUID ASC)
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

  -- 3c. repair_requests
  PERFORM 1 FROM public.repair_requests
  WHERE farmer_id = v_profile.id
     OR technician_id = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  -- 3d. facility_bay_reservations
  PERFORM 1 FROM public.facility_bay_reservations
  WHERE farmer_profile_id = v_profile.id
     OR renewed_by = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  -- 3e. facility_memberships
  PERFORM 1 FROM public.facility_memberships
  WHERE technician_profile_id = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  -- 3f. profiles LAST (zero conflict with concurrent submit_workshop_dropoff_repair / transfer FK FOR KEY SHARE)
  PERFORM 1 FROM public.profiles WHERE id = v_profile.id FOR UPDATE;

  -- 3g. Post-lock re-check for concurrent transfer_facility_ownership commits (fail-closed if ownership changed)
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

  -- Step 4: Existing personal active-repair gate
  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE (farmer_id = v_profile.id OR technician_id = v_profile.id)
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_has_active_repairs;

  IF v_has_active_repairs THEN
    RAISE EXCEPTION 'Cannot delete your account while you have active repair requests or jobs in progress.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Step 5: Complete Owned Facility Preconditions (F1-F4 + D1 Strict Two-Step Solo Closure)
  IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
    -- F1: Co-staffed active members at any owned facility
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

    -- F2: Open repairs at any owned facility (even unassigned or assigned to another tech)
    IF EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
    ) THEN
      RAISE EXCEPTION 'FACILITY_ACTIVE_REPAIRS_EXIST: Complete, cancel, or reroute all active workshop repairs before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    -- F3: Unreleased physical bay custody (including CANCELLED drop-offs)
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

    -- F4: Active unexpired bay reservations
    IF EXISTS (
      SELECT 1 FROM public.facility_bay_reservations
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND status = 'RESERVED'
        AND expires_at > pg_catalog.now()
    ) THEN
      RAISE EXCEPTION 'FACILITY_ACTIVE_RESERVATIONS_EXIST: Active workshop bay reservations must expire, cancel, or be rerouted before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    -- D1 STRICT TWO-STEP CLOSURE CHECK: All owned facilities must already be closed via close_owned_facility()
    IF EXISTS (
      SELECT 1 FROM public.repair_facilities
      WHERE id = ANY(v_owned_facility_ids)
        AND (is_active IS TRUE OR drop_off_approved IS TRUE)
    ) THEN
      RAISE EXCEPTION 'FACILITY_SOLO_CLOSURE_REQUIRED: Close your owned workshop facility before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Step 6: Restrictive dependencies evaluation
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
      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      -- D2 (Option 2A) PII Scrubbing & R2-01 Consistent Membership Invariants on already-closed owned facilities
      IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
        UPDATE public.repair_facilities
        SET email = NULL,
            phone = 'REDACTED',
            is_active = FALSE,
            drop_off_approved = FALSE,
            drop_off_approved_at = NULL,
            updated_at = pg_catalog.now()
        WHERE id = ANY(v_owned_facility_ids);

        -- Match close_owned_facility() membership invariants defensively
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

      -- Departing user's non-OWNER rows at any OTHER facilities: revoke INVITED, resign ACTIVE/SUSPENDED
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
      -- D4 / Option 4A: Leave M1-MED-03 (#47:3175-3184) behavior strictly untouched in this migration
      DELETE FROM public.equipment_hour_logs
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
         OR submitted_by = v_profile.id;

      DELETE FROM public.equipment_hour_corrections
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
         OR requested_by = v_profile.id
         OR reviewed_by = v_profile.id;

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
    'message', 'Account deleted successfully.'
  );
END;
$$;

ALTER FUNCTION public.delete_user_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. HARDENED FACILITY OWNERSHIP TRANSFER RPC: public.transfer_facility_ownership()
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_facility_ownership(
  p_facility_id UUID,
  p_new_owner_profile_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_caller_role_text TEXT := COALESCE(public.current_user_role()::text, '');
  v_facility RECORD;
  v_new_owner_profile RECORD;
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  -- 1. Lock Facility FIRST
  SELECT id, owner_profile_id, is_active
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = p_facility_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Facility does not exist.' USING ERRCODE = '02000';
  END IF;

  -- R2-02: Prohibit transferring permanently closed facilities
  IF v_facility.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'FACILITY_CLOSED: Permanently closed facilities cannot change ownership.'
      USING ERRCODE = '22000';
  END IF;

  -- 2. Lock facility_memberships BEFORE profiles (eliminates facility_memberships <-> profiles ABBA deadlock; R2-04)
  PERFORM 1 FROM public.facility_memberships
  WHERE facility_id = p_facility_id
  ORDER BY id ASC
  FOR UPDATE;

  -- 3. Authorization: Current owner or Service Centre admin only
  IF NOT (v_caller_role_text IN ('admin', 'service_centre') OR v_facility.owner_profile_id = v_caller_profile_id) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only current owner or Service Centre admin can transfer facility ownership.'
      USING ERRCODE = '42501';
  END IF;

  IF p_new_owner_profile_id IS NULL OR p_new_owner_profile_id = v_facility.owner_profile_id THEN
    RAISE EXCEPTION 'INVALID_TARGET: New owner must be a different eligible technician profile.'
      USING ERRCODE = '22000';
  END IF;

  -- 4. Lock target profiles -> technician_profiles FOR SHARE BEFORE reading (eliminates T2 anonymization TOCTOU)
  PERFORM 1 FROM public.profiles
  WHERE id = p_new_owner_profile_id
  FOR SHARE;

  IF FOUND THEN
    PERFORM 1 FROM public.technician_profiles
    WHERE profile_id = p_new_owner_profile_id
    FOR SHARE;
  END IF;

  -- 5. D5 / 5A: Validate Target Persona (active, non-anonymized, verified technician; NO online KYC)
  SELECT
    p.id,
    p.role,
    p.full_name,
    p.auth_user_id,
    tp.is_verified,
    EXISTS (SELECT 1 FROM public.profile_auth_secrets pas WHERE pas.profile_id = p.id) AS has_auth_secret
  INTO v_new_owner_profile
  FROM public.profiles p
  LEFT JOIN public.technician_profiles tp ON tp.profile_id = p.id
  WHERE p.id = p_new_owner_profile_id;

  IF NOT FOUND
     OR v_new_owner_profile.role::text <> 'technician'
     OR v_new_owner_profile.full_name = 'Former Member'
     OR (v_new_owner_profile.auth_user_id IS NULL AND NOT v_new_owner_profile.has_auth_secret)
     OR COALESCE(v_new_owner_profile.is_verified, FALSE) IS NOT TRUE THEN
    RAISE EXCEPTION 'INVALID_TARGET: Target profile must be an active, non-anonymized, verified technician.'
      USING ERRCODE = '22000';
  END IF;

  -- 6. U1 Enforcement: If caller is the Owner, target MUST be an existing active co-staff member of this facility
  IF v_facility.owner_profile_id = v_caller_profile_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = p_facility_id
        AND technician_profile_id = p_new_owner_profile_id
        AND role <> 'OWNER'
        AND status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'INVALID_TARGET: New owner must be an active member of this facility.'
        USING ERRCODE = '22000';
    END IF;
  END IF;

  -- 7. Update Facility (Trigger handle_facility_ownership_transfer() demotes old owner & promotes new owner)
  UPDATE public.repair_facilities
  SET owner_profile_id = p_new_owner_profile_id,
      updated_at = pg_catalog.now()
  WHERE id = p_facility_id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'facility_id', p_facility_id,
    'previous_owner_id', v_facility.owner_profile_id,
    'new_owner_id', p_new_owner_profile_id
  );
END;
$$;

ALTER FUNCTION public.transfer_facility_ownership(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_facility_ownership(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_facility_ownership(UUID, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. CONCURRENCY & CLOSURE HARDENING OF INVITATION RPCS
-- ------------------------------------------------------------------------------

-- 5A. public.invite_technician_to_facility() (Parent FOR SHARE lock first, R2-02, R2-04)
CREATE OR REPLACE FUNCTION public.invite_technician_to_facility(
  p_facility_id UUID,
  p_technician_phone TEXT,
  p_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_caller_role_text TEXT := COALESCE(public.current_user_role()::text, '');
  v_facility RECORD;
  v_target_profile RECORD;
  v_target_tp RECORD;
  v_is_authorized BOOLEAN := FALSE;
  v_clean_phone TEXT := pg_catalog.regexp_replace(p_technician_phone, '[^0-9]', '', 'g');
BEGIN
  -- 1. Validate requested role (cannot invite as OWNER)
  IF p_role NOT IN ('MANAGER', 'TECHNICIAN') THEN
    RAISE EXCEPTION 'INVALID_ROLE: Facility members can only be invited as MANAGER or TECHNICIAN.'
      USING ERRCODE = '22000';
  END IF;

  -- 2. Lock repair_facilities FOR SHARE FIRST (before checking memberships; R2-04 canonical parent-before-child lock order)
  SELECT id, name, is_active
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = p_facility_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Facility does not exist.' USING ERRCODE = '02000';
  END IF;

  IF v_facility.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'FACILITY_CLOSED: Cannot invite technicians to a permanently closed facility.'
      USING ERRCODE = '22000';
  END IF;

  -- 3. Authorization check: Caller must be OWNER or MANAGER of the facility, or Service Centre admin
  IF v_caller_role_text IN ('admin', 'service_centre') THEN
    v_is_authorized := TRUE;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = p_facility_id
        AND technician_profile_id = v_caller_profile_id
        AND role IN ('OWNER', 'MANAGER')
        AND status = 'ACTIVE'
    ) INTO v_is_authorized;
  END IF;

  IF NOT v_is_authorized THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only facility owners, managers, or Service Centre admins can invite members.'
      USING ERRCODE = '42501';
  END IF;

  -- 4. Lookup technician strictly by registered 10-digit phone number
  IF pg_catalog.length(v_clean_phone) < 10 THEN
    RAISE EXCEPTION 'INVALID_PHONE: Please provide a valid 10-digit registered technician phone number.'
      USING ERRCODE = '22000';
  END IF;

  SELECT p.id, p.full_name, p.role
  INTO v_target_profile
  FROM public.profiles p
  JOIN public.profile_contacts pc ON pc.profile_id = p.id
  WHERE pc.phone LIKE '%' || pg_catalog.right(v_clean_phone, 10)
    AND p.role::text = 'technician'
    AND p.full_name <> 'Former Member'
    AND (p.auth_user_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.profile_auth_secrets pas WHERE pas.profile_id = p.id))
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT p.id, p.full_name, p.role
    INTO v_target_profile
    FROM public.profiles p
    WHERE p.phone LIKE '%' || pg_catalog.right(v_clean_phone, 10)
      AND p.role::text = 'technician'
      AND p.full_name <> 'Former Member'
      AND (p.auth_user_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.profile_auth_secrets pas WHERE pas.profile_id = p.id))
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TECHNICIAN_NOT_FOUND: No registered technician account found with this phone number.'
      USING ERRCODE = '02000';
  END IF;

  -- 5. Check if technician is approved and verified
  SELECT profile_id, is_verified, kyc_verified
  INTO v_target_tp
  FROM public.technician_profiles
  WHERE profile_id = v_target_profile.id;

  IF NOT FOUND OR NOT (COALESCE(v_target_tp.is_verified, FALSE)) THEN
    RAISE EXCEPTION 'TECHNICIAN_NOT_VERIFIED: Only verified technician accounts can be affiliated with facilities.'
      USING ERRCODE = '22000';
  END IF;

  -- 6. Prevent duplicate membership or pending invitation
  IF EXISTS (
    SELECT 1 FROM public.facility_memberships
    WHERE facility_id = p_facility_id
      AND technician_profile_id = v_target_profile.id
      AND status IN ('ACTIVE', 'INVITED')
  ) THEN
    RAISE EXCEPTION 'MEMBERSHIP_EXISTS: This technician already holds an active membership or pending invitation at this facility.'
      USING ERRCODE = '23505';
  END IF;

  -- 7. Insert PENDING invitation (Does NOT silently become active)
  INSERT INTO public.facility_memberships (
    facility_id,
    technician_profile_id,
    role,
    status
  ) VALUES (
    p_facility_id,
    v_target_profile.id,
    p_role,
    'INVITED'
  );

  -- 8. Audit notification to target technician
  INSERT INTO public.notifications (
    recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
  ) VALUES (
    'technician'::public.user_role,
    v_target_profile.id,
    'You have been invited to join ' || COALESCE(v_facility.name, 'a workshop facility') || ' as ' || p_role || '. Please review and respond in your workshop portal.',
    '/technician',
    FALSE,
    pg_catalog.now()
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'facility_id', p_facility_id,
    'technician_id', v_target_profile.id,
    'technician_name', v_target_profile.full_name,
    'role', p_role,
    'status', 'INVITED'
  );
END;
$$;

ALTER FUNCTION public.invite_technician_to_facility(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.invite_technician_to_facility(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_technician_to_facility(UUID, TEXT, TEXT) TO authenticated, service_role;

-- 5B. public.accept_facility_invitation() (Parent FOR SHARE lock first, R2-02, R2-04)
CREATE OR REPLACE FUNCTION public.accept_facility_invitation(
  p_membership_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_facility_id UUID;
  v_facility RECORD;
  v_membership RECORD;
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_membership_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Membership ID is required.' USING ERRCODE = '22000';
  END IF;

  -- Step 1: Unlocked lookup of parent facility_id
  SELECT facility_id INTO v_facility_id
  FROM public.facility_memberships
  WHERE id = p_membership_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Membership invitation does not exist.' USING ERRCODE = '02000';
  END IF;

  -- Step 2: Canonical Lock Step 1: Lock repair_facilities FOR SHARE FIRST (blocks concurrent close_owned_facility())
  SELECT id, is_active
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = v_facility_id
  FOR SHARE;

  IF NOT FOUND OR v_facility.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'FACILITY_CLOSED: Cannot accept an invitation for a permanently closed facility.'
      USING ERRCODE = '22000';
  END IF;

  -- Step 3: Canonical Lock Step 2: Lock facility_memberships FOR UPDATE SECOND
  SELECT id, facility_id, technician_profile_id, role, status, created_at
  INTO v_membership
  FROM public.facility_memberships
  WHERE id = p_membership_id
  FOR UPDATE;

  IF NOT FOUND OR v_membership.facility_id != v_facility_id THEN
    RAISE EXCEPTION 'NOT_FOUND: Membership invitation does not exist.' USING ERRCODE = '02000';
  END IF;

  IF v_membership.technician_profile_id != v_caller_profile_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the invited technician can accept this invitation.' USING ERRCODE = '42501';
  END IF;

  IF v_membership.status != 'INVITED' THEN
    RAISE EXCEPTION 'INVALID_STATE: Invitation is not in INVITED status.' USING ERRCODE = '22000';
  END IF;

  -- 14-day expiration guard
  IF v_membership.created_at < (pg_catalog.now() - interval '14 days') THEN
    UPDATE public.facility_memberships SET status = 'RESIGNED', updated_at = pg_catalog.now() WHERE id = p_membership_id;
    RAISE EXCEPTION 'INVITATION_EXPIRED: This invitation has expired (valid for 14 days).' USING ERRCODE = '22000';
  END IF;

  UPDATE public.facility_memberships
  SET status = 'ACTIVE',
      joined_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_membership_id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'membership_id', p_membership_id,
    'status', 'ACTIVE',
    'joined_at', pg_catalog.now()
  );
END;
$$;

ALTER FUNCTION public.accept_facility_invitation(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.accept_facility_invitation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_facility_invitation(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6. CANONICAL DEMO RESET RPC WRAPPER: public.reset_demo_data()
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

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_prev_td := NULLIF(pg_catalog.current_setting('terrabyte.allow_governed_teardown', true), '');
  v_prev_fac_op := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);
    PERFORM pg_catalog.set_config('terrabyte.facility_op', 'demo_reset', true);

    -- Delete M1 hour children scoped strictly to demo equipment and demo repairs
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

    WITH del_notifs AS (
      DELETE FROM public.notifications
      WHERE recipient_user_id = v_demo_farmer_id
         OR (
           v_demo_repair_ids IS NOT NULL
           AND pg_catalog.array_length(v_demo_repair_ids, 1) > 0
           AND EXISTS (
             SELECT 1 FROM pg_catalog.unnest(v_demo_repair_ids) r_id
             WHERE public.notifications.link_target LIKE '%' || r_id::text || '%'
           )
         )
      RETURNING id
    ) SELECT pg_catalog.count(*) INTO v_notifications_deleted FROM del_notifs;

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
      hours_updated_at, hours_updated_by, photo_url, primary_crop, status, is_immobile, demo_code
    ) VALUES
      ('00000000-0000-0000-0010-000000000001'::uuid, v_demo_farmer_id, 'Tractor', 'Mahindra', '575 DI', 2021, 'MH575-21-0048821', 1240, 1240, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'Operational', FALSE, 'e1'),
      ('00000000-0000-0000-0010-000000000002'::uuid, v_demo_farmer_id, 'Power Tiller', 'VST Shakti', '130 DI', 2023, 'VST130-23-009112', 3120, 3120, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'Operational', FALSE, 'e2'),
      ('00000000-0000-0000-0010-000000000003'::uuid, v_demo_farmer_id, 'Harvester', 'John Deere', 'W70', 2020, 'JD-W70-20-00192', 890, 890, CURRENT_DATE, 'DEMO_SEED', NULL, NULL, NULL, NULL, 'Operational', FALSE, 'e3')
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
    'equipment_deleted', v_equipment_deleted,
    'equipment_reset', v_equipment_reset,
    'notifications_deleted', v_notifications_deleted,
    'service_history_deleted', v_service_history_deleted,
    'reviews_deleted', v_reviews_deleted
  );
END;
$$;

ALTER FUNCTION public.reset_demo_data() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reset_demo_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_demo_data() TO authenticated, service_role;
