-- ==============================================================================
-- TerraByte Phase 15 Milestone M1 Forward Migration
-- Migration: 20261110000000_phase15_m1_hours_lifecycle_auth.sql
-- Scope (Phase 15 M1 ONLY - Zero M2/M3 Preventive Rules/Alerts/Packages DDL):
--   1. Strategy B Auth Trigger & Profile Security Restoration:
--      - Ensure email / clerk_user_id column parity on public.profiles
--      - Drop duplicate legacy trg_protect_profile_role (preserving tr_protect_profile_role)
--      - Harden handle_new_user() (OWNER TO postgres, SET search_path = '') & restore on_auth_user_created on auth.users
--      - Harden notify_admin_on_technician_registration() (OWNER TO postgres, SET search_path = '')
--   2. Operating-Hour Ledger & Audited Correction Workflow:
--      - Extend public.equipment with M1 columns (baseline_hours, baseline_established_at,
--        hours_updated_at, hours_updated_by, last_meter_source, is_immobile, primary_crop)
--      - Create public.equipment_hour_corrections & public.equipment_hour_logs
--      - Override #03 pg_default_acl explicitly on new M1 tables + selective SELECT grants
--      - Attach SECURITY INVOKER immutability guards (guard_equipment_hour_logs_mutation,
--        guard_equipment_hour_corrections_mutation)
--      - Execute idempotent M1 baseline backfill & open-repair immobility sync
--   3. Three-Layer Scoped terrabyte.equipment_op Guard & Equipment DAC Hardening (B2, BLK-B02):
--      - Revoke ALL technician UPDATE RLS on public.equipment (farmer-only UPDATE RLS remains)
--      - Revoke table & protected-column UPDATE/DELETE/TRUNCATE from PUBLIC, anon, authenticated, service_role
--      - Grant column-scoped UPDATE (photo_url, primary_crop, updated_at) TO authenticated
--      - Deploy guard_equipment_mutation() (SECURITY INVOKER SET search_path = '', bare CURRENT_USER)
--      - Attach fn_log_initial_equipment_hours() and multi-repair fn_sync_equipment_immobility()
--   4. Option A, Uniform Pre-Acceptance 'REQUESTED' Lock & Server Lifecycle RPCs (B1, B3, BLK-B01, Gap 9):
--      - Harden repair_notes & repair_timeline INSERT RLS (Gap 9 + 'REQUESTED' lock)
--      - Deploy record_equipment_hours(), request_equipment_hour_correction(),
--        review_equipment_hour_correction(), admin_moderate_equipment_hours()
--      - Harden submit_workshop_dropoff_repair() in M1 (BLK-B01, OWNER TO postgres, is_immobile check)
--      - Deploy create_breakdown_repair_request(), complete_repair() (atomic service_history),
--        cancel_repair_request(), approve_repair_cancellation(), decline_repair_request()
--   5. Complete FK Teardown & Demo Reset Hardening (B4, Gap 6):
--      - Forward-update delete_user_account() & reset_demo_data() with governed teardown GUC
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. M1-CRIT-01 PREFLIGHT: READ-ONLY PG17 OWNERSHIP & PRIVILEGE PRECONDITION CHECK
-- Checks:
--   0. Required schemas/role/relations + public CREATE/USAGE + postgres SET/USAGE/CREATE
--   1. All 4 alignment-target tables (equipment, service_history, technician_profiles, technician_reviews)
--   2. Non-transferred #47-modified tables (profiles, repair_requests, repair_notes, repair_timeline) + FKs
--   3. Optional already-present M1 tables (equipment_hour_logs, equipment_hour_corrections)
--   4. Pre-M1 routines modified by #47 (5 routines) + optional already-present 14 new M1 routines
--   5. Conditional auth.users.on_auth_user_created trigger branch (#47:193-218), including auth schema USAGE
-- Performs ZERO DDL, ZERO DML, ZERO EXCEPTION swallowing; never short-circuits custom executors on v_owner='postgres'.
-- ------------------------------------------------------------------------------
DO $m1_crit_01_owner_preflight$
DECLARE
  v_public_oid OID;
  v_auth_schema_oid OID;
  v_auth_users_oid OID;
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
  v_req_ref_ok BOOLEAN;
  v_proc RECORD;
  v_auth_owner_oid OID;
  v_auth_owner NAME;
  v_existing_auth_trig_fn OID;
  v_expected_handle_new_user_oid OID;
  v_auth_schema_usage BOOLEAN;
  v_auth_has_trig_priv BOOLEAN;
  v_failures TEXT[] := ARRAY[]::TEXT[];
BEGIN
  SELECT n.oid INTO v_public_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'public';

  IF v_public_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_SCHEMA: Required schema public does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  SELECT n.oid INTO v_auth_schema_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'auth';

  IF v_auth_schema_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_SCHEMA: Required schema auth does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  SELECT c.oid, c.relowner, r.rolname
  INTO v_auth_users_oid, v_auth_owner_oid, v_auth_owner
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
  WHERE c.relnamespace = v_auth_schema_oid
    AND c.relname = 'users'
    AND c.relkind IN ('r', 'p');

  IF v_auth_users_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_RELATION: Required table auth.users does not exist.'
      USING ERRCODE = '42P01';
  END IF;

  SELECT r.oid INTO v_target_owner_oid
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = 'postgres';

  IF v_target_owner_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_ROLE: Target owner role postgres does not exist.'
      USING ERRCODE = '42704';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE)
  INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = CURRENT_USER;

  -- Verify all 8 mandatory pre-existing public tables exist unconditionally
  FOREACH v_rel IN ARRAY ARRAY[
    'equipment',
    'service_history',
    'technician_profiles',
    'technician_reviews',
    'profiles',
    'repair_requests',
    'repair_notes',
    'repair_timeline'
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
      RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_RELATION: Required table public.% does not exist.',
        v_rel
        USING ERRCODE = '42P01';
    END IF;
  END LOOP;

  -- Non-superuser PG17 precondition verification (superuser supabase_admin bypasses DAC/ownership checks).
  -- Never short-circuit on v_owner = 'postgres', ensuring custom executors and partial-alignment DBs are caught before #47:39.
  IF NOT COALESCE(v_exec_is_super, FALSE) THEN
    -- 0. Schema public + target role 'postgres' prerequisites (needed for new M1 tables/routines & post-transfer DDL)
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

    -- 1. All 4 alignment-target tables (must always satisfy active owner USAGE; also target SET/CREATE when v_owner <> 'postgres')
    FOREACH v_rel IN ARRAY ARRAY[
      'equipment',
      'service_history',
      'technician_profiles',
      'technician_reviews'
    ]
    LOOP
      SELECT c.relowner, r.rolname
      INTO v_owner_oid, v_owner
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
            'aligned_target:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
            v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          )
        );
      END IF;
    END LOOP;

    -- 2. Non-transferred pre-existing tables modified by #47 DDL (#47:39,44,900,909,929) & FK targets (#47:287,315,317,325,393,395)
    FOREACH v_rel IN ARRAY ARRAY[
      'profiles',
      'repair_requests',
      'repair_notes',
      'repair_timeline'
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
      v_req_ref_ok := TRUE;
      IF v_rel IN ('profiles', 'repair_requests') THEN
        v_req_ref_ok := pg_catalog.has_table_privilege(CURRENT_USER, v_rel_oid, 'REFERENCES');
      END IF;

      IF NOT (v_can_act_as_owner AND v_req_ref_ok) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'pre_m1_ddl_table:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, references_priv=%s)',
            v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_req_ref_ok
          )
        );
      END IF;
    END LOOP;

    -- 3. Optional already-present M1 hour tables (catches partial retry under mismatched ownership before L312/L383)
    FOREACH v_rel IN ARRAY ARRAY[
      'equipment_hour_logs',
      'equipment_hour_corrections'
    ]
    LOOP
      SELECT c.relowner, r.rolname
      INTO v_owner_oid, v_owner
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
      WHERE c.relnamespace = v_public_oid
        AND c.relname = v_rel
        AND c.relkind IN ('r', 'p');

      IF v_owner_oid IS NOT NULL THEN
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
              'existing_m1_table:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
              v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
            )
          );
        END IF;
      END IF;
    END LOOP;

    -- 4. Existing instances of the 5 pre-M1 routines redefined & reassigned OWNER TO postgres by #47
    --    (plus any already-present instance of the 14 new M1 routines on partial retry)
    FOR v_proc IN
      SELECT
        exp.proname,
        exp.arg_types,
        p.proowner AS owner_oid,
        r.rolname AS owner_name
      FROM (
        VALUES
          ('handle_new_user', ''),
          ('notify_admin_on_technician_registration', ''),
          ('submit_workshop_dropoff_repair', 'uuid, uuid, text[], text, text, text[], jsonb, double precision, double precision, double precision, uuid, boolean'),
          ('delete_user_account', ''),
          ('reset_demo_data', ''),
          ('guard_equipment_hour_logs_mutation', ''),
          ('guard_equipment_hour_corrections_mutation', ''),
          ('guard_equipment_mutation', ''),
          ('fn_log_initial_equipment_hours', ''),
          ('fn_sync_equipment_immobility', ''),
          ('record_equipment_hours', 'uuid, integer, uuid, text'),
          ('request_equipment_hour_correction', 'uuid, integer, text, uuid'),
          ('review_equipment_hour_correction', 'uuid, text, text'),
          ('admin_moderate_equipment_hours', 'uuid, integer, text, text, text'),
          ('create_breakdown_repair_request', 'uuid, text[], text, text, boolean, text[], jsonb, double precision, double precision, double precision, uuid'),
          ('complete_repair', 'uuid, text, text, boolean'),
          ('cancel_repair_request', 'uuid, text, text'),
          ('approve_repair_cancellation', 'uuid, text'),
          ('decline_repair_request', 'uuid, text')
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

    -- 5. Conditional auth.users trigger preconditions matching #47:193-218 branches
    SELECT t.tgfoid
    INTO v_existing_auth_trig_fn
    FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = v_auth_users_oid
      AND t.tgname = 'on_auth_user_created'
      AND NOT t.tgisinternal;

    SELECT p.oid
    INTO v_expected_handle_new_user_oid
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = v_public_oid
      AND p.proname = 'handle_new_user'
      AND pg_catalog.oidvectortypes(p.proargtypes) = '';

    IF v_existing_auth_trig_fn IS NULL THEN
      v_auth_schema_usage := pg_catalog.has_schema_privilege(CURRENT_USER, v_auth_schema_oid, 'USAGE');
      v_auth_has_trig_priv :=
        (v_auth_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_auth_owner_oid, 'USAGE')
        OR pg_catalog.has_table_privilege(CURRENT_USER, v_auth_users_oid, 'TRIGGER');

      IF NOT (v_auth_schema_usage AND v_auth_has_trig_priv) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'auth_trigger_create:auth.users(auth_owner=%s, auth_schema_usage=%s, trigger_or_owner_priv=%s)',
            v_auth_owner, v_auth_schema_usage, v_auth_has_trig_priv
          )
        );
      END IF;
    ELSIF v_expected_handle_new_user_oid IS NULL OR v_existing_auth_trig_fn IS DISTINCT FROM v_expected_handle_new_user_oid THEN
      v_auth_schema_usage := pg_catalog.has_schema_privilege(CURRENT_USER, v_auth_schema_oid, 'USAGE');
      v_can_act_as_owner :=
        (v_auth_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_auth_owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_auth_owner_oid, 'SET');

      IF NOT (v_auth_schema_usage AND v_can_act_as_owner) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'auth_trigger_replace:auth.users(auth_owner=%s, existing_tgfoid=%s, auth_schema_usage=%s, owner_usage=%s, owner_set_only=%s)',
            v_auth_owner, v_existing_auth_trig_fn, v_auth_schema_usage, v_can_act_as_owner, v_has_owner_set_only
          )
        );
      END IF;
    END IF;
  END IF;

  IF pg_catalog.cardinality(v_failures) > 0 THEN
    RAISE EXCEPTION
      'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED: Preflight blocked before any #47 DDL/DML as CURRENT_USER % (SESSION_USER %, superuser=false): %.',
      CURRENT_USER, SESSION_USER, pg_catalog.array_to_string(v_failures, '; ')
      USING ERRCODE = '42501',
            HINT = 'Run Phase 15 M1 migration #47 as supabase_admin (superuser), or ensure executing role holds public USAGE/CREATE, inherits current owners of all #47-modified tables/routines (USAGE), can SET/USAGE postgres, and postgres holds CREATE on schema public.';
  END IF;
END
$m1_crit_01_owner_preflight$;

-- ------------------------------------------------------------------------------
-- 1. STRATEGY B AUTH TRIGGER & PROFILE PARITY RESTORATION
-- ------------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS clerk_user_id TEXT;

-- Clean duplicate legacy role trigger while preserving #35 tr_protect_profile_role
DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.profiles;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name TEXT;
  v_email TEXT;
  v_phone TEXT;
  v_village TEXT;
  v_role public.user_role;
  v_workshop TEXT;
  v_new_profile_id UUID;
  v_matched_profile_id UUID;
  v_is_bare_fixture BOOLEAN;
BEGIN
  v_email := NULLIF(pg_catalog.lower(pg_catalog.btrim(NEW.email)), '');
  v_phone := COALESCE(NEW.phone, NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data->>'phone'), ''));
  v_village := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data->>'village'), '');
  v_workshop := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data->>'workshop'), '');

  v_full_name := COALESCE(
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data->>'name'), ''),
    NULLIF(pg_catalog.split_part(v_email, '@', 1), ''),
    v_phone,
    'TerraByte User'
  );

  -- Self-registration clamps role strictly to 'technician' or 'farmer' (never 'admin')
  IF pg_catalog.lower(COALESCE(NEW.raw_user_meta_data->>'role', '')) = 'technician' THEN
    v_role := 'technician'::public.user_role;
  ELSE
    v_role := 'farmer'::public.user_role;
  END IF;

  -- 1. Link unlinked pre-provisioned account matching this email
  IF v_email IS NOT NULL THEN
    SELECT pas.profile_id INTO v_matched_profile_id
    FROM public.profile_auth_secrets pas
    WHERE pg_catalog.lower(pas.email) = v_email
      AND pas.auth_user_id IS NULL
    FOR UPDATE;

    IF v_matched_profile_id IS NULL THEN
      SELECT p.id INTO v_matched_profile_id
      FROM public.profiles p
      WHERE pg_catalog.lower(p.email) = v_email
        AND p.auth_user_id IS NULL
      FOR UPDATE;
    END IF;
  END IF;

  IF v_matched_profile_id IS NOT NULL THEN
    UPDATE public.profile_auth_secrets
    SET auth_user_id = NEW.id,
        updated_at = pg_catalog.now()
    WHERE profile_id = v_matched_profile_id;

    UPDATE public.profiles
    SET auth_user_id = NEW.id,
        updated_at = pg_catalog.now()
    WHERE id = v_matched_profile_id;

    IF v_phone IS NOT NULL OR v_village IS NOT NULL THEN
      UPDATE public.profile_contacts
      SET phone = COALESCE(phone, v_phone),
          village = COALESCE(village, v_village),
          updated_at = pg_catalog.now()
      WHERE profile_id = v_matched_profile_id;

      UPDATE public.profiles
      SET phone = COALESCE(phone, v_phone),
          village = COALESCE(village, v_village),
          updated_at = pg_catalog.now()
      WHERE id = v_matched_profile_id;
    END IF;

    RETURN NEW;
  END IF;

  -- Strategy B compatibility: skip auto-provisioning ONLY for bare PG test fixtures
  -- (all 10 real-signup metadata/auth fields NULL AND session_user <> supabase_auth_admin).
  -- Real GoTrue signups (supabase_auth_admin) and full regression inserts ALWAYS execute.
  v_is_bare_fixture := (
    SESSION_USER IS DISTINCT FROM 'supabase_auth_admin'
    AND NEW.instance_id IS NULL
    AND NEW.aud IS NULL
    AND NEW.role IS NULL
    AND NEW.encrypted_password IS NULL
    AND NEW.raw_app_meta_data IS NULL
    AND NEW.raw_user_meta_data IS NULL
    AND NEW.phone IS NULL
    AND NEW.email_confirmed_at IS NULL
    AND NEW.phone_confirmed_at IS NULL
    AND NEW.created_at IS NULL
  );

  -- 2. New self-registration (idempotent if profile/auth link already exists)
  IF NOT v_is_bare_fixture
     AND NOT EXISTS (SELECT 1 FROM public.profile_auth_secrets WHERE auth_user_id = NEW.id)
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE auth_user_id = NEW.id) THEN

    v_new_profile_id := pg_catalog.gen_random_uuid();

    INSERT INTO public.profiles (
      id, role, full_name, auth_user_id, email, phone, village, created_at, updated_at
    ) VALUES (
      v_new_profile_id, v_role, v_full_name, NEW.id, v_email, v_phone, v_village, pg_catalog.now(), pg_catalog.now()
    );

    INSERT INTO public.profile_contacts (
      profile_id, phone, village, updated_at
    ) VALUES (
      v_new_profile_id, v_phone, v_village, pg_catalog.now()
    ) ON CONFLICT (profile_id) DO NOTHING;

    INSERT INTO public.profile_auth_secrets (
      profile_id, auth_user_id, email, created_at, updated_at
    ) VALUES (
      v_new_profile_id, NEW.id, v_email, pg_catalog.now(), pg_catalog.now()
    ) ON CONFLICT (profile_id) DO NOTHING;

    IF v_role = 'technician'::public.user_role THEN
      INSERT INTO public.technician_profiles (
        profile_id, workshop_name, is_verified, is_available, phone, created_at, updated_at
      ) VALUES (
        v_new_profile_id,
        COALESCE(v_workshop, v_full_name || ' Workshop'),
        FALSE,
        TRUE,
        v_phone,
        pg_catalog.now(),
        pg_catalog.now()
      ) ON CONFLICT (profile_id) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO postgres, supabase_auth_admin, service_role;

DO $$
DECLARE
  v_existing_fn OID;
BEGIN
  SELECT t.tgfoid INTO v_existing_fn
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'auth'
    AND c.relname = 'users'
    AND t.tgname = 'on_auth_user_created';

  IF v_existing_fn IS NULL THEN
    CREATE TRIGGER on_auth_user_created
      AFTER INSERT ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_user();
  ELSIF v_existing_fn IS DISTINCT FROM 'public.handle_new_user()'::regprocedure THEN
    DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
    CREATE TRIGGER on_auth_user_created
      AFTER INSERT ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_user();
  END IF;
END
$$;

-- Harden technician registration admin notification trigger function
CREATE OR REPLACE FUNCTION public.notify_admin_on_technician_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tech_name TEXT;
  v_workshop TEXT;
  v_notif_text TEXT;
BEGIN
  IF NEW.is_verified = FALSE THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('tech_reg_' || NEW.profile_id::text));

    SELECT full_name INTO v_tech_name
    FROM public.profiles
    WHERE id = NEW.profile_id;

    v_tech_name := COALESCE(NULLIF(pg_catalog.btrim(v_tech_name), ''), 'New technician');
    v_workshop := COALESCE(NULLIF(pg_catalog.btrim(NEW.workshop_name), ''), 'Workshop');
    v_notif_text := 'New technician registration: ' || v_tech_name || ' (' || v_workshop || ') [Ref: ' || NEW.profile_id::text || ']. Pending verification.';

    IF NOT EXISTS (
      SELECT 1 FROM public.notifications
      WHERE recipient_role = 'admin'::public.user_role
        AND link_target = '/admin/technicians'
        AND notification_text LIKE '%[Ref: ' || NEW.profile_id::text || ']%'
    ) THEN
      INSERT INTO public.notifications (
        recipient_role,
        recipient_user_id,
        notification_text,
        link_target,
        is_read,
        created_at
      ) VALUES (
        'admin'::public.user_role,
        NULL,
        v_notif_text,
        '/admin/technicians',
        FALSE,
        pg_catalog.now()
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.notify_admin_on_technician_registration() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.notify_admin_on_technician_registration() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_admin_on_technician_registration() TO postgres;

DROP TRIGGER IF EXISTS trg_notify_admin_on_technician_registration ON public.technician_profiles;
CREATE TRIGGER trg_notify_admin_on_technician_registration
AFTER INSERT ON public.technician_profiles
FOR EACH ROW
EXECUTE FUNCTION public.notify_admin_on_technician_registration();

-- ------------------------------------------------------------------------------
-- 2. EXTEND public.equipment WITH M1 COLUMNS (Zero M2 maintenance_profile)
-- ------------------------------------------------------------------------------

ALTER TABLE public.equipment
  ADD COLUMN IF NOT EXISTS hours_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hours_updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_meter_source TEXT DEFAULT 'INITIAL_REGISTRATION',
  ADD COLUMN IF NOT EXISTS baseline_hours INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS baseline_established_at DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS is_immobile BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS primary_crop TEXT;

ALTER TABLE public.equipment
  DROP CONSTRAINT IF EXISTS equipment_baseline_hours_check,
  ADD CONSTRAINT equipment_baseline_hours_check CHECK (baseline_hours >= 0 AND baseline_hours <= 100000);

ALTER TABLE public.equipment
  DROP CONSTRAINT IF EXISTS equipment_operating_hours_max_check,
  ADD CONSTRAINT equipment_operating_hours_max_check CHECK (operating_hours >= 0 AND operating_hours <= 100000);

ALTER TABLE public.equipment
  DROP CONSTRAINT IF EXISTS equipment_primary_crop_check,
  ADD CONSTRAINT equipment_primary_crop_check CHECK (
    primary_crop IS NULL OR primary_crop IN ('COTTON', 'SOYBEAN', 'PADDY', 'CITRUS', 'WHEAT_GRAM', 'MIXED')
  );

-- ------------------------------------------------------------------------------
-- 3. CREATE M1 TABLES, INDEXES, DAC (#03 pg_default_acl OVERRIDE), RLS & GUARDS
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.equipment_hour_corrections (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  requested_by_role TEXT NOT NULL CHECK (requested_by_role IN ('farmer', 'technician', 'admin')),
  repair_request_id UUID REFERENCES public.repair_requests(id) ON DELETE SET NULL,
  current_hours_at_request INTEGER NOT NULL CHECK (current_hours_at_request >= 0 AND current_hours_at_request <= 100000),
  proposed_hours INTEGER NOT NULL CHECK (proposed_hours >= 0 AND proposed_hours <= 100000),
  reason TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(reason)) >= 10 AND pg_catalog.char_length(reason) <= 500),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  is_admin_moderation BOOLEAN NOT NULL DEFAULT FALSE,
  moderation_category TEXT CHECK (moderation_category IS NULL OR moderation_category IN ('TYPO_REVERSAL', 'METER_REPLACEMENT', 'DISPUTED_READING_FIX')),
  evidence_reference TEXT CHECK (evidence_reference IS NULL OR pg_catalog.char_length(pg_catalog.btrim(evidence_reference)) <= 250),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_moderation_reason_length CHECK (
    NOT is_admin_moderation OR pg_catalog.char_length(pg_catalog.btrim(reason)) >= 15
  ),
  CONSTRAINT chk_meter_replacement_evidence CHECK (
    moderation_category IS DISTINCT FROM 'METER_REPLACEMENT'
    OR (evidence_reference IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(evidence_reference)) >= 5)
  ),
  CONSTRAINT chk_correction_direction_and_scope CHECK (
    proposed_hours <> current_hours_at_request
    AND (
      (is_admin_moderation = FALSE
       AND moderation_category IS NULL
       AND requested_by_role IN ('farmer', 'technician')
       AND proposed_hours < current_hours_at_request)
      OR
      (is_admin_moderation = TRUE
       AND moderation_category IN ('TYPO_REVERSAL', 'METER_REPLACEMENT', 'DISPUTED_READING_FIX')
       AND status = 'APPROVED'
       AND requested_by_role = 'admin'
       AND (reviewed_by IS NOT DISTINCT FROM requested_by)
       AND reviewed_at IS NOT NULL)
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_equipment_hour_corrections_eq_status
  ON public.equipment_hour_corrections(equipment_id, status, created_at DESC);

-- Override #03 pg_default_acl explicitly
ALTER TABLE public.equipment_hour_corrections OWNER TO postgres;
REVOKE ALL ON TABLE public.equipment_hour_corrections FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.equipment_hour_corrections TO authenticated;
ALTER TABLE public.equipment_hour_corrections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Corrections view policy" ON public.equipment_hour_corrections;
CREATE POLICY "Corrections view policy"
  ON public.equipment_hour_corrections FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'admin'::public.user_role
    OR requested_by = public.current_profile_id()
    OR EXISTS (
      SELECT 1 FROM public.equipment e
      WHERE e.id = equipment_hour_corrections.equipment_id
        AND e.farmer_id = public.current_profile_id()
    )
    OR EXISTS (
      SELECT 1 FROM public.repair_requests r
      WHERE r.equipment_id = equipment_hour_corrections.equipment_id
        AND r.technician_id = public.current_profile_id()
        AND r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')
    )
  );

CREATE TABLE IF NOT EXISTS public.equipment_hour_logs (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE,
  previous_hours INTEGER NOT NULL CHECK (previous_hours >= 0 AND previous_hours <= 100000),
  recorded_hours INTEGER NOT NULL CHECK (recorded_hours >= 0 AND recorded_hours <= 100000),
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'MIGRATION_BASELINE', 'INITIAL_REGISTRATION', 'FARMER_LOG',
    'TECHNICIAN_WORKFLOW', 'COMPLETION_SIGN_OFF', 'EXTERNAL_MAINTENANCE_REPORT',
    'ADMIN_CORRECTION', 'DEMO_SEED'
  )),
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_role TEXT NOT NULL CHECK (submitted_by_role IN ('farmer', 'technician', 'admin', 'system')),
  repair_request_id UUID REFERENCES public.repair_requests(id) ON DELETE SET NULL,
  correction_id UUID REFERENCES public.equipment_hour_corrections(id) ON DELETE CASCADE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_equipment_hour_logs_eq_time
  ON public.equipment_hour_logs(equipment_id, created_at DESC);

-- Override #03 pg_default_acl explicitly
ALTER TABLE public.equipment_hour_logs OWNER TO postgres;
REVOKE ALL ON TABLE public.equipment_hour_logs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.equipment_hour_logs TO authenticated;
ALTER TABLE public.equipment_hour_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Hour logs view policy" ON public.equipment_hour_logs;
CREATE POLICY "Hour logs view policy"
  ON public.equipment_hour_logs FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'admin'::public.user_role
    OR EXISTS (
      SELECT 1 FROM public.equipment e
      WHERE e.id = equipment_hour_logs.equipment_id
        AND e.farmer_id = public.current_profile_id()
    )
    OR EXISTS (
      SELECT 1 FROM public.repair_requests r
      WHERE r.equipment_id = equipment_hour_logs.equipment_id
        AND r.technician_id = public.current_profile_id()
        AND r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')
    )
  );

-- Immutability Guards (SECURITY INVOKER SET search_path = '', bare CURRENT_USER)
CREATE OR REPLACE FUNCTION public.guard_equipment_hour_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER <> 'postgres'
       OR pg_catalog.current_setting('terrabyte.allow_governed_teardown', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_LEDGER_DELETE: Hour ledger rows are append-only outside governed teardown.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF CURRENT_USER <> 'postgres'
       OR pg_catalog.current_setting('terrabyte.allow_governed_teardown', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_LEDGER_UPDATE: Hour ledger rows are immutable.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.equipment_id IS DISTINCT FROM OLD.equipment_id
       OR NEW.previous_hours IS DISTINCT FROM OLD.previous_hours
       OR NEW.recorded_hours IS DISTINCT FROM OLD.recorded_hours
       OR NEW.entry_type IS DISTINCT FROM OLD.entry_type
       OR NEW.submitted_by_role IS DISTINCT FROM OLD.submitted_by_role
       OR NEW.repair_request_id IS DISTINCT FROM OLD.repair_request_id
       OR NEW.correction_id IS DISTINCT FROM OLD.correction_id
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.submitted_by IS NOT NULL THEN
      RAISE EXCEPTION 'FORBIDDEN_LEDGER_ANONYMIZATION_TAMPER: Only submitted_by = NULL anonymization allowed.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_equipment_hour_logs_mutation() OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_guard_equipment_hour_logs_mutation ON public.equipment_hour_logs;
CREATE TRIGGER trg_guard_equipment_hour_logs_mutation
BEFORE UPDATE OR DELETE ON public.equipment_hour_logs
FOR EACH ROW EXECUTE FUNCTION public.guard_equipment_hour_logs_mutation();

CREATE OR REPLACE FUNCTION public.guard_equipment_hour_corrections_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER <> 'postgres'
       OR pg_catalog.current_setting('terrabyte.allow_governed_teardown', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_CORRECTION_DELETE: Correction audit rows cannot be deleted outside governed teardown.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF CURRENT_USER <> 'postgres' THEN
      RAISE EXCEPTION 'FORBIDDEN_CORRECTION_UPDATE: Correction rows can only be reviewed via governed RPC.'
        USING ERRCODE = '42501';
    END IF;

    IF pg_catalog.current_setting('terrabyte.allow_governed_teardown', true) = 'on' THEN
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.equipment_id IS DISTINCT FROM OLD.equipment_id
         OR NEW.current_hours_at_request IS DISTINCT FROM OLD.current_hours_at_request
         OR NEW.proposed_hours IS DISTINCT FROM OLD.proposed_hours
         OR NEW.reason IS DISTINCT FROM OLD.reason
         OR NEW.is_admin_moderation IS DISTINCT FROM OLD.is_admin_moderation
         OR NEW.moderation_category IS DISTINCT FROM OLD.moderation_category
         OR NEW.evidence_reference IS DISTINCT FROM OLD.evidence_reference
         OR NEW.requested_by_role IS DISTINCT FROM OLD.requested_by_role
         OR NEW.repair_request_id IS DISTINCT FROM OLD.repair_request_id
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.review_note IS DISTINCT FROM OLD.review_note
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
         OR (NEW.requested_by IS NOT NULL AND NEW.requested_by IS DISTINCT FROM OLD.requested_by)
         OR (NEW.reviewed_by IS NOT NULL AND NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by) THEN
        RAISE EXCEPTION 'FORBIDDEN_CORRECTION_ANONYMIZATION_TAMPER'
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;

    IF OLD.status <> 'PENDING' THEN
      RAISE EXCEPTION 'FORBIDDEN_CORRECTION_FINALIZED: Reviewed corrections are immutable.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.equipment_id IS DISTINCT FROM OLD.equipment_id
       OR NEW.current_hours_at_request IS DISTINCT FROM OLD.current_hours_at_request
       OR NEW.proposed_hours IS DISTINCT FROM OLD.proposed_hours
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.is_admin_moderation IS DISTINCT FROM OLD.is_admin_moderation
       OR NEW.moderation_category IS DISTINCT FROM OLD.moderation_category
       OR NEW.evidence_reference IS DISTINCT FROM OLD.evidence_reference
       OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
       OR NEW.requested_by_role IS DISTINCT FROM OLD.requested_by_role
       OR NEW.repair_request_id IS DISTINCT FROM OLD.repair_request_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'FORBIDDEN_CORRECTION_IMMUTABLE_REQUEST_FIELDS'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_equipment_hour_corrections_mutation() OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_guard_equipment_hour_corrections_mutation ON public.equipment_hour_corrections;
CREATE TRIGGER trg_guard_equipment_hour_corrections_mutation
BEFORE UPDATE OR DELETE ON public.equipment_hour_corrections
FOR EACH ROW EXECUTE FUNCTION public.guard_equipment_hour_corrections_mutation();

-- ------------------------------------------------------------------------------
-- 4. IDEMPOTENT M1 BASELINE BACKFILL & PRE-EXISTING OPEN IMMOBILE RECOMPUTATION
-- ------------------------------------------------------------------------------

DO $$
BEGIN
  UPDATE public.equipment e
  SET baseline_hours = e.operating_hours,
      baseline_established_at = COALESCE(e.created_at::date, CURRENT_DATE),
      last_meter_source = CASE
        WHEN NULLIF(pg_catalog.btrim(COALESCE(e.last_meter_source, '')), '') IS NULL
          OR e.last_meter_source = 'INITIAL_REGISTRATION'
        THEN 'MIGRATION_BASELINE'
        ELSE e.last_meter_source
      END
  WHERE NOT EXISTS (
    SELECT 1 FROM public.equipment_hour_logs l
    WHERE l.equipment_id = e.id
      AND l.entry_type IN ('MIGRATION_BASELINE', 'INITIAL_REGISTRATION', 'DEMO_SEED')
  );

  INSERT INTO public.equipment_hour_logs (
    equipment_id, previous_hours, recorded_hours, entry_type,
    submitted_by, submitted_by_role, notes
  )
  SELECT
    e.id,
    e.operating_hours,
    e.operating_hours,
    'MIGRATION_BASELINE',
    NULL,
    'system',
    'Phase 15 M1 baseline migration backfill'
  FROM public.equipment e
  WHERE NOT EXISTS (
    SELECT 1 FROM public.equipment_hour_logs l
    WHERE l.equipment_id = e.id
      AND l.entry_type IN ('MIGRATION_BASELINE', 'INITIAL_REGISTRATION', 'DEMO_SEED')
  );

  UPDATE public.equipment e
  SET is_immobile = EXISTS (
    SELECT 1 FROM public.repair_requests r
    WHERE r.equipment_id = e.id
      AND r.is_immobile IS TRUE
      AND r.status NOT IN ('COMPLETED', 'CANCELLED')
  );
END
$$;

-- ------------------------------------------------------------------------------
-- 5. EQUIPMENT RLS, COMPLETE DAC HARDENING, 3-LAYER GUARD & SYNC TRIGGERS
-- ------------------------------------------------------------------------------

-- Revoke ALL technician UPDATE RLS on public.equipment
DROP POLICY IF EXISTS "Authorized participants can update equipment" ON public.equipment;
DROP POLICY IF EXISTS "Farmers can update own equipment" ON public.equipment;
CREATE POLICY "Farmers can update own equipment"
  ON public.equipment FOR UPDATE
  TO authenticated
  USING (farmer_id = public.current_profile_id())
  WITH CHECK (farmer_id = public.current_profile_id());

-- Complete Table + Column DAC Hardening (BLK-B02)
REVOKE ALL ON TABLE public.equipment FROM PUBLIC, anon, authenticated, service_role;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.equipment FROM authenticated, service_role;
REVOKE UPDATE (
  id, farmer_id, type, make, model, year, serial_number,
  operating_hours, hours_updated_at, hours_updated_by, last_meter_source,
  baseline_hours, baseline_established_at, status, is_immobile,
  demo_code, created_at
) ON TABLE public.equipment FROM authenticated, service_role, anon, PUBLIC;

GRANT SELECT, INSERT ON TABLE public.equipment TO authenticated, service_role;
GRANT UPDATE (photo_url, primary_crop, updated_at) ON TABLE public.equipment TO authenticated;

-- Scoped Fail-Loud Ownership Alignment for Restricted Pre-M1 Tables (M1-CRIT-01)
-- Transfers OWNER TO postgres strictly on the 4 pre-M1 tables with restricted DAC mutated by #47 RPCs/triggers.
DO $m1_crit_01_owner_align$
DECLARE
  v_public_oid OID;
  v_target_owner_oid OID;
  v_exec_is_super BOOLEAN := FALSE;
  v_rel TEXT;
  v_owner_oid OID;
  v_owner NAME;
  v_can_act_as_owner BOOLEAN;
  v_has_owner_set_only BOOLEAN;
  v_can_set_postgres BOOLEAN;
  v_target_has_schema_create BOOLEAN;
BEGIN
  SELECT n.oid
  INTO v_public_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'public';

  IF v_public_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_MISSING_SCHEMA: Required schema public does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  SELECT r.oid
  INTO v_target_owner_oid
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = 'postgres';

  IF v_target_owner_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_MISSING_ROLE: Target owner role postgres does not exist.'
      USING ERRCODE = '42704';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE)
  INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = CURRENT_USER;

  FOREACH v_rel IN ARRAY ARRAY[
    'equipment',
    'service_history',
    'technician_profiles',
    'technician_reviews'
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
      RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_MISSING_RELATION: Required table public.% does not exist.',
        v_rel
        USING ERRCODE = '42P01';
    END IF;

    -- Already owned by postgres (e.g., Topology B / idempotent re-run): clean no-op
    IF v_owner = 'postgres' THEN
      CONTINUE;
    END IF;

    -- PG17 ATExecChangeOwner rules: superuser bypasses checks; non-superuser requires:
    --   1) Active ownership / inherited USAGE of current table owner (without SET ROLE),
    --   2) Ability to SET ROLE to target role 'postgres' (PG16+ SET option), and
    --   3) Target role 'postgres' holding CREATE privilege on schema public.
    IF NOT COALESCE(v_exec_is_super, FALSE) THEN
      v_can_act_as_owner :=
        (v_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET');
      v_can_set_postgres :=
        pg_catalog.pg_has_role(CURRENT_USER, v_target_owner_oid, 'SET');
      v_target_has_schema_create :=
        pg_catalog.has_schema_privilege(v_target_owner_oid, v_public_oid, 'CREATE');

      IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
        RAISE EXCEPTION
          'M1_OWNERSHIP_ALIGNMENT_FAILED: Cannot alter public.% owner from % to postgres as CURRENT_USER % (SESSION_USER %): superuser=false, owner_usage=% (owner_set_only=%), set_target_postgres=%, target_schema_create(public)=%.',
          v_rel, v_owner, CURRENT_USER, SESSION_USER,
          v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          USING ERRCODE = '42501',
                HINT = 'Run Phase 15 M1 migration #47 as supabase_admin (superuser), or ensure executing role inherits current owner (USAGE), can SET ROLE postgres (SET), and postgres holds CREATE on schema public.';
      END IF;
    END IF;

    EXECUTE pg_catalog.format('ALTER TABLE public.%I OWNER TO postgres', v_rel);
  END LOOP;
END
$m1_crit_01_owner_align$;

-- Layer 1 & Layer 3 Guard Trigger on public.equipment (SECURITY INVOKER SET search_path = '')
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
      NEW.baseline_hours := NEW.operating_hours;
      NEW.baseline_established_at := CURRENT_DATE;
      NEW.last_meter_source := 'INITIAL_REGISTRATION';
      NEW.hours_updated_at := NULL;
      NEW.hours_updated_by := NULL;
    ELSE
      IF v_teardown IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'FORBIDDEN_EQUIPMENT_INSERT_SCOPE'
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
    NEW.primary_crop IS DISTINCT FROM OLD.primary_crop;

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

  IF v_op IS NULL THEN
    IF v_identity_changed OR v_hours_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed THEN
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
    IF v_identity_changed OR v_profile_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: hour_log cannot modify non-meter columns.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.operating_hours < OLD.operating_hours THEN
      RAISE EXCEPTION 'INVALID_HOUR_LOG_DIRECTION: hour_log requires monotonic 0..100000 hours.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'hour_correction' THEN
    IF v_identity_changed OR v_profile_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: hour_correction cannot modify non-meter columns.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.operating_hours >= OLD.operating_hours THEN
      RAISE EXCEPTION 'INVALID_HOUR_CORRECTION_DIRECTION: hour_correction requires strictly lower hours.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'admin_moderation' THEN
    IF v_identity_changed OR v_profile_changed OR v_baseline_changed OR v_status_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: admin_moderation cannot modify baseline/status/immobility.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.operating_hours = OLD.operating_hours THEN
      RAISE EXCEPTION 'INVALID_MODERATION_HOURS'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'meter_replacement_moderation' THEN
    IF v_identity_changed OR v_profile_changed OR v_status_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: meter_replacement_moderation cannot alter status/immobility.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.operating_hours < 0 OR NEW.operating_hours > 100000 OR NEW.baseline_hours IS DISTINCT FROM NEW.operating_hours THEN
      RAISE EXCEPTION 'INVALID_METER_REPLACEMENT_ANCHOR'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'baseline_init' THEN
    IF v_identity_changed OR v_profile_changed OR NEW.operating_hours IS DISTINCT FROM OLD.operating_hours OR v_status_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: baseline_init may only initialize baseline metadata.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'lifecycle_status' THEN
    IF v_identity_changed OR v_profile_changed OR v_hours_changed OR v_baseline_changed OR v_immobile_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: lifecycle_status may only update status and updated_at.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_op = 'immobility_sync' THEN
    IF v_identity_changed OR v_profile_changed OR v_hours_changed OR v_baseline_changed OR v_status_changed THEN
      RAISE EXCEPTION 'INVALID_OP_COLUMN_SCOPE: immobility_sync may only update is_immobile and updated_at.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.is_immobile IS NULL THEN
      RAISE EXCEPTION 'INVALID_IMMOBILITY_FLAG'
        USING ERRCODE = '22000';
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

DROP TRIGGER IF EXISTS trg_guard_equipment_mutation ON public.equipment;
CREATE TRIGGER trg_guard_equipment_mutation
BEFORE INSERT OR UPDATE OR DELETE ON public.equipment
FOR EACH ROW EXECUTE FUNCTION public.guard_equipment_mutation();

-- Initial hour registration log trigger (skipped cleanly under governed_teardown where DEMO_SEED logs are inserted)
CREATE OR REPLACE FUNCTION public.fn_log_initial_equipment_hours()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '') = 'governed_teardown'
     AND pg_catalog.current_setting('terrabyte.allow_governed_teardown', true) = 'on' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.equipment_hour_logs (
    equipment_id, previous_hours, recorded_hours, entry_type,
    submitted_by, submitted_by_role, notes
  ) VALUES (
    NEW.id, NEW.operating_hours, NEW.operating_hours, 'INITIAL_REGISTRATION',
    NEW.farmer_id, 'farmer', 'Initial meter baseline at registration'
  );
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.fn_log_initial_equipment_hours() OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_log_initial_equipment_hours ON public.equipment;
CREATE TRIGGER trg_log_initial_equipment_hours
AFTER INSERT ON public.equipment
FOR EACH ROW EXECUTE FUNCTION public.fn_log_initial_equipment_hours();

-- Authoritative multi-repair persisted immobility sync trigger
CREATE OR REPLACE FUNCTION public.fn_sync_equipment_immobility()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new_immobile BOOLEAN;
  v_cur_immobile BOOLEAN;
  v_prev_op TEXT;
BEGIN
  -- Zero-lock early short-circuit when immobility and terminal boundary do not change
  IF TG_OP = 'INSERT' AND COALESCE(NEW.is_immobile, FALSE) = FALSE THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.is_immobile IS NOT DISTINCT FROM OLD.is_immobile
     AND (OLD.status IN ('COMPLETED', 'CANCELLED')) = (NEW.status IN ('COMPLETED', 'CANCELLED')) THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests r
    WHERE r.equipment_id = NEW.equipment_id
      AND r.is_immobile IS TRUE
      AND r.status NOT IN ('COMPLETED', 'CANCELLED')
  ) INTO v_new_immobile;

  SELECT is_immobile INTO v_cur_immobile
  FROM public.equipment
  WHERE id = NEW.equipment_id;

  IF v_cur_immobile IS DISTINCT FROM v_new_immobile THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'immobility_sync', true);
      UPDATE public.equipment
      SET is_immobile = v_new_immobile,
          updated_at = pg_catalog.now()
      WHERE id = NEW.equipment_id;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.fn_sync_equipment_immobility() OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_sync_equipment_immobility ON public.repair_requests;
CREATE TRIGGER trg_sync_equipment_immobility
AFTER INSERT OR UPDATE OF status, is_immobile ON public.repair_requests
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_equipment_immobility();

-- ------------------------------------------------------------------------------
-- 6. GAP 9 RLS HARDENING ON public.repair_notes AND public.repair_timeline
-- ------------------------------------------------------------------------------

DROP POLICY IF EXISTS "Repair notes insert policy" ON public.repair_notes;
CREATE POLICY "Repair notes insert policy"
  ON public.repair_notes FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = public.current_profile_id()
    AND (
      public.current_user_role()::text IN ('admin', 'service_centre')
      OR (
        public.current_user_role() = 'technician'::public.user_role
        AND EXISTS (
          SELECT 1 FROM public.repair_requests r
          WHERE r.id = repair_notes.repair_request_id
            AND r.technician_id = public.current_profile_id()
            AND r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')
        )
      )
    )
  );

DROP POLICY IF EXISTS "Repair timeline insert policy" ON public.repair_timeline;
CREATE POLICY "Repair timeline insert policy"
  ON public.repair_timeline FOR INSERT
  TO authenticated
  WITH CHECK (
    (created_by_id IS NULL OR created_by_id = public.current_profile_id())
    AND (
      public.current_user_role()::text IN ('admin', 'service_centre')
      OR EXISTS (
        SELECT 1 FROM public.repair_requests r
        WHERE r.id = repair_timeline.repair_request_id
          AND (
            (
              public.current_user_role() = 'farmer'::public.user_role
              AND r.farmer_id = public.current_profile_id()
              AND r.status NOT IN ('COMPLETED', 'CANCELLED')
            )
            OR (
              public.current_user_role() = 'technician'::public.user_role
              AND r.technician_id = public.current_profile_id()
              AND r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')
            )
          )
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 7. M1 OPERATING-HOUR RPCs (Option A, Pre-Acceptance Lock, Audited Moderation)
-- ------------------------------------------------------------------------------

-- 7a. record_equipment_hours
CREATE OR REPLACE FUNCTION public.record_equipment_hours(
  p_equipment_id UUID,
  p_recorded_hours INTEGER,
  p_repair_request_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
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
  v_rep RECORD;
  v_entry_type TEXT;
  v_prev_op TEXT;
  v_log_id UUID;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF v_caller_role IN ('admin', 'service_centre') OR v_caller_role NOT IN ('farmer', 'technician') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Administrators and custody-only roles cannot submit routine meter readings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.' USING ERRCODE = '22000';
  END IF;

  IF p_recorded_hours IS NULL OR p_recorded_hours < 0 OR p_recorded_hours > 100000 THEN
    RAISE EXCEPTION 'INVALID_HOURS: Operating hours must be an integer between 0 and 100000.'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 1: public.equipment FOR UPDATE
  SELECT id, farmer_id, operating_hours, status
  INTO v_eq
  FROM public.equipment
  WHERE id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF v_caller_role = 'farmer' THEN
    IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Only owning farmer can log hours.' USING ERRCODE = '42501';
    END IF;

    IF p_repair_request_id IS NOT NULL THEN
      SELECT id, equipment_id, farmer_id, status
      INTO v_rep
      FROM public.repair_requests
      WHERE id = p_repair_request_id
      FOR KEY SHARE;

      IF NOT FOUND
         OR v_rep.equipment_id IS DISTINCT FROM p_equipment_id
         OR v_rep.farmer_id IS DISTINCT FROM v_caller_id
         OR v_rep.status IN ('CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Repair ticket invalid or closed for farmer hour logging.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    v_entry_type := 'FARMER_LOG';
  ELSE
    -- Technician MUST hold currently assigned accepted active repair for this equipment
    IF p_repair_request_id IS NULL THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Technicians require an active accepted repair request ID.'
        USING ERRCODE = '42501';
    END IF;

    SELECT id, equipment_id, technician_id, status, is_testing
    INTO v_rep
    FROM public.repair_requests
    WHERE id = p_repair_request_id
    FOR KEY SHARE;

    IF NOT FOUND
       OR v_rep.equipment_id IS DISTINCT FROM p_equipment_id
       OR v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Technician not currently assigned to this repair.'
        USING ERRCODE = '42501';
    END IF;

    IF v_rep.status IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
      RAISE EXCEPTION 'UNAUTHORIZED_PRE_ACCEPTANCE: Repair must be accepted and active before logging hours (status: %).', v_rep.status
        USING ERRCODE = '42501';
    END IF;

    v_entry_type := CASE
      WHEN v_rep.is_testing IS TRUE AND v_rep.status = 'IN_PROGRESS' THEN 'COMPLETION_SIGN_OFF'
      ELSE 'TECHNICIAN_WORKFLOW'
    END;
  END IF;

  IF p_recorded_hours < v_eq.operating_hours THEN
    RAISE EXCEPTION 'DECREASE_REQUIRES_ADMIN_CORRECTION: Recorded hours (%) cannot be lower than current meter (%).',
      p_recorded_hours, v_eq.operating_hours USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.equipment_hour_logs (
    equipment_id, previous_hours, recorded_hours, entry_type,
    submitted_by, submitted_by_role, repair_request_id, notes
  ) VALUES (
    p_equipment_id, v_eq.operating_hours, p_recorded_hours, v_entry_type,
    v_caller_id, v_caller_role, p_repair_request_id, NULLIF(pg_catalog.btrim(p_notes), '')
  ) RETURNING id INTO v_log_id;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'hour_log', true);
    UPDATE public.equipment
    SET operating_hours = p_recorded_hours,
        hours_updated_at = pg_catalog.now(),
        hours_updated_by = v_caller_id,
        last_meter_source = v_entry_type,
        updated_at = pg_catalog.now()
    WHERE id = p_equipment_id;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;

  -- Guarded M2 evaluator invocation (only executes after M2 deploys evaluator RPC)
  IF pg_catalog.to_regproc('public.evaluate_equipment_maintenance_alerts(uuid)') IS NOT NULL THEN
    PERFORM public.evaluate_equipment_maintenance_alerts(p_equipment_id);
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'log_id', v_log_id,
    'entry_type', v_entry_type,
    'previous_hours', v_eq.operating_hours,
    'recorded_hours', p_recorded_hours
  );
END;
$$;

ALTER FUNCTION public.record_equipment_hours(UUID, INTEGER, UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_equipment_hours(UUID, INTEGER, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_equipment_hours(UUID, INTEGER, UUID, TEXT) TO authenticated;

-- 7b. request_equipment_hour_correction
CREATE OR REPLACE FUNCTION public.request_equipment_hour_correction(
  p_equipment_id UUID,
  p_proposed_hours INTEGER,
  p_reason TEXT,
  p_repair_request_id UUID DEFAULT NULL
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
  v_rep RECORD;
  v_corr_id UUID;
  v_trimmed_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('farmer', 'technician') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only owning farmers or assigned technicians may request hour corrections.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.' USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_trimmed_reason) < 10 OR pg_catalog.char_length(v_trimmed_reason) > 500 THEN
    RAISE EXCEPTION 'INVALID_REASON: Reason must be between 10 and 500 characters.'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 1: equipment FOR UPDATE
  SELECT id, farmer_id, operating_hours, make, model
  INTO v_eq
  FROM public.equipment
  WHERE id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF v_caller_role = 'farmer' THEN
    IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF p_repair_request_id IS NOT NULL THEN
      SELECT id, equipment_id, farmer_id, status
      INTO v_rep
      FROM public.repair_requests
      WHERE id = p_repair_request_id
      FOR KEY SHARE;

      IF NOT FOUND OR v_rep.equipment_id <> p_equipment_id OR v_rep.farmer_id <> v_caller_id
         OR v_rep.status IN ('CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
        RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSE
    IF p_repair_request_id IS NULL THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Technicians must provide an active accepted repair request ID.'
        USING ERRCODE = '42501';
    END IF;

    SELECT id, equipment_id, technician_id, status
    INTO v_rep
    FROM public.repair_requests
    WHERE id = p_repair_request_id
    FOR KEY SHARE;

    IF NOT FOUND OR v_rep.equipment_id <> p_equipment_id OR v_rep.technician_id IS DISTINCT FROM v_caller_id
       OR v_rep.status IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
      RAISE EXCEPTION 'UNAUTHORIZED_PRE_ACCEPTANCE' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_proposed_hours IS NULL OR p_proposed_hours < 0 OR p_proposed_hours >= v_eq.operating_hours THEN
    RAISE EXCEPTION 'INVALID_CORRECTION_DIRECTION: Downward correction must be strictly less than current hours (%).', v_eq.operating_hours
      USING ERRCODE = '22000';
  END IF;

  INSERT INTO public.equipment_hour_corrections (
    equipment_id, current_hours_at_request, proposed_hours, reason,
    is_admin_moderation, requested_by, requested_by_role, repair_request_id, status
  ) VALUES (
    p_equipment_id, v_eq.operating_hours, p_proposed_hours, v_trimmed_reason,
    FALSE, v_caller_id, v_caller_role, p_repair_request_id, 'PENDING'
  ) RETURNING id INTO v_corr_id;

  -- Notify Service Centre Admin for verification review
  INSERT INTO public.notifications (
    recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
  ) VALUES (
    'admin'::public.user_role,
    NULL,
    'Hour correction pending verification for ' || COALESCE(NULLIF(pg_catalog.btrim(v_eq.make || ' ' || v_eq.model), ''), 'equipment') ||
      ' (' || v_eq.operating_hours || ' -> ' || p_proposed_hours || ' hrs).',
    '/admin',
    FALSE,
    pg_catalog.now()
  );

  RETURN pg_catalog.jsonb_build_object(
    'correction_id', v_corr_id,
    'status', 'PENDING',
    'current_hours_at_request', v_eq.operating_hours,
    'proposed_hours', p_proposed_hours
  );
END;
$$;

ALTER FUNCTION public.request_equipment_hour_correction(UUID, INTEGER, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.request_equipment_hour_correction(UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_equipment_hour_correction(UUID, INTEGER, TEXT, UUID) TO authenticated;

-- 7c. review_equipment_hour_correction
CREATE OR REPLACE FUNCTION public.review_equipment_hour_correction(
  p_correction_id UUID,
  p_decision TEXT,
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_lookup_eq_id UUID;
  v_eq RECORD;
  v_corr RECORD;
  v_prev_op TEXT;
  v_clean_note TEXT := NULLIF(pg_catalog.btrim(p_review_note), '');
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only administrators can review hour corrections.'
      USING ERRCODE = '42501';
  END IF;

  IF p_correction_id IS NULL OR p_decision NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'INVALID_DECISION: Decision must be APPROVED or REJECTED.'
      USING ERRCODE = '22000';
  END IF;

  -- Step 1: Non-locking lookup of equipment_id
  SELECT equipment_id INTO v_lookup_eq_id
  FROM public.equipment_hour_corrections
  WHERE id = p_correction_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Correction request not found.' USING ERRCODE = '02000';
  END IF;

  -- Step 2: Canonical Lock Order -> Lock public.equipment FOR UPDATE FIRST
  SELECT id, farmer_id, operating_hours, make, model
  INTO v_eq
  FROM public.equipment
  WHERE id = v_lookup_eq_id
  FOR UPDATE;

  -- Step 3: Lock child equipment_hour_corrections FOR UPDATE
  SELECT * INTO v_corr
  FROM public.equipment_hour_corrections
  WHERE id = p_correction_id
  FOR UPDATE;

  IF NOT FOUND OR v_corr.status <> 'PENDING' OR v_corr.is_admin_moderation IS TRUE OR v_corr.equipment_id <> v_eq.id THEN
    RAISE EXCEPTION 'INVALID_CORRECTION_STATE' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision = 'REJECTED' THEN
    UPDATE public.equipment_hour_corrections
    SET status = 'REJECTED',
        reviewed_by = v_caller_id,
        review_note = v_clean_note,
        reviewed_at = pg_catalog.now()
    WHERE id = p_correction_id;

    INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
    VALUES (
      'farmer'::public.user_role,
      v_eq.farmer_id,
      'Hour correction request (' || v_corr.current_hours_at_request || ' -> ' || v_corr.proposed_hours || ' hrs) was rejected.',
      '/farmer/equipment/' || v_eq.id::text,
      FALSE,
      pg_catalog.now()
    );

    IF v_corr.requested_by IS NOT NULL AND v_corr.requested_by IS DISTINCT FROM v_eq.farmer_id THEN
      INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
      VALUES (
        'technician'::public.user_role,
        v_corr.requested_by,
        'Your hour correction request (' || v_corr.proposed_hours || ' hrs) was rejected.',
        COALESCE('/technician/job/' || v_corr.repair_request_id::text, '/technician'),
        FALSE,
        pg_catalog.now()
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object('approved', false, 'status', 'REJECTED');
  END IF;

  -- Staleness & direction revalidation
  IF v_eq.operating_hours <> v_corr.current_hours_at_request OR v_corr.proposed_hours >= v_eq.operating_hours THEN
    UPDATE public.equipment_hour_corrections
    SET status = 'REJECTED',
        reviewed_by = v_caller_id,
        review_note = 'STALE_CORRECTION_REQUEST: meter changed prior to review',
        reviewed_at = pg_catalog.now()
    WHERE id = p_correction_id;

    INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
    VALUES (
      'farmer'::public.user_role,
      v_eq.farmer_id,
      'Hour correction request (' || v_corr.proposed_hours || ' hrs) auto-rejected because equipment meter changed prior to review.',
      '/farmer/equipment/' || v_eq.id::text,
      FALSE,
      pg_catalog.now()
    );

    RETURN pg_catalog.jsonb_build_object('approved', false, 'stale', true, 'code', 'STALE_CORRECTION_REQUEST');
  END IF;

  UPDATE public.equipment_hour_corrections
  SET status = 'APPROVED',
      reviewed_by = v_caller_id,
      review_note = v_clean_note,
      reviewed_at = pg_catalog.now()
  WHERE id = p_correction_id;

  INSERT INTO public.equipment_hour_logs (
    equipment_id, previous_hours, recorded_hours, entry_type,
    submitted_by, submitted_by_role, repair_request_id, correction_id, notes
  ) VALUES (
    v_eq.id, v_eq.operating_hours, v_corr.proposed_hours, 'ADMIN_CORRECTION',
    v_caller_id, 'admin', v_corr.repair_request_id, p_correction_id, v_corr.reason
  );

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'hour_correction', true);
    UPDATE public.equipment
    SET operating_hours = v_corr.proposed_hours,
        hours_updated_at = pg_catalog.now(),
        hours_updated_by = v_caller_id,
        last_meter_source = 'ADMIN_CORRECTION',
        updated_at = pg_catalog.now()
    WHERE id = v_eq.id;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;

  IF pg_catalog.to_regproc('public.evaluate_equipment_maintenance_alerts(uuid)') IS NOT NULL THEN
    PERFORM public.evaluate_equipment_maintenance_alerts(v_eq.id);
  END IF;

  INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
  VALUES (
    'farmer'::public.user_role,
    v_eq.farmer_id,
    'Hour correction approved for ' || v_eq.make || ' ' || v_eq.model || ': updated to ' || v_corr.proposed_hours || ' hrs.',
    '/farmer/equipment/' || v_eq.id::text,
    FALSE,
    pg_catalog.now()
  );

  IF v_corr.requested_by IS NOT NULL AND v_corr.requested_by IS DISTINCT FROM v_eq.farmer_id THEN
    INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
    VALUES (
      'technician'::public.user_role,
      v_corr.requested_by,
      'Your hour correction request (' || v_corr.proposed_hours || ' hrs) was approved.',
      COALESCE('/technician/job/' || v_corr.repair_request_id::text, '/technician'),
      FALSE,
      pg_catalog.now()
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'approved', true,
    'status', 'APPROVED',
    'operating_hours', v_corr.proposed_hours
  );
END;
$$;

ALTER FUNCTION public.review_equipment_hour_correction(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.review_equipment_hour_correction(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_equipment_hour_correction(UUID, TEXT, TEXT) TO authenticated;

-- 7d. admin_moderate_equipment_hours
CREATE OR REPLACE FUNCTION public.admin_moderate_equipment_hours(
  p_equipment_id UUID,
  p_moderated_hours INTEGER,
  p_moderation_category TEXT,
  p_reason TEXT,
  p_evidence_reference TEXT DEFAULT NULL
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
  v_corr_id UUID;
  v_prev_op TEXT;
  v_target_op TEXT;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_clean_evidence TEXT := NULLIF(pg_catalog.btrim(p_evidence_reference), '');
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only administrators may execute meter moderation.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.' USING ERRCODE = '22000';
  END IF;

  IF p_moderation_category NOT IN ('TYPO_REVERSAL', 'METER_REPLACEMENT', 'DISPUTED_READING_FIX') THEN
    RAISE EXCEPTION 'INVALID_CATEGORY: Moderation category must be TYPO_REVERSAL, METER_REPLACEMENT, or DISPUTED_READING_FIX.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_clean_reason) < 15 OR pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'INVALID_REASON: Admin moderation reason must be between 15 and 500 characters.'
      USING ERRCODE = '22000';
  END IF;

  IF p_moderation_category = 'METER_REPLACEMENT'
     AND (v_clean_evidence IS NULL OR pg_catalog.char_length(v_clean_evidence) < 5) THEN
    RAISE EXCEPTION 'EVIDENCE_REQUIRED: METER_REPLACEMENT requires evidence reference (>= 5 chars).'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 1: equipment FOR UPDATE
  SELECT id, farmer_id, operating_hours, make, model
  INTO v_eq
  FROM public.equipment
  WHERE id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF p_moderated_hours IS NULL OR p_moderated_hours < 0 OR p_moderated_hours > 100000 OR p_moderated_hours = v_eq.operating_hours THEN
    RAISE EXCEPTION 'INVALID_MODERATED_HOURS: Moderated hours must be 0..100000 and distinct from current meter.'
      USING ERRCODE = '22000';
  END IF;

  INSERT INTO public.equipment_hour_corrections (
    equipment_id, current_hours_at_request, proposed_hours, reason,
    is_admin_moderation, moderation_category, evidence_reference,
    requested_by, requested_by_role, status, reviewed_by, reviewed_at
  ) VALUES (
    p_equipment_id, v_eq.operating_hours, p_moderated_hours, v_clean_reason,
    TRUE, p_moderation_category, v_clean_evidence,
    v_caller_id, 'admin', 'APPROVED', v_caller_id, pg_catalog.now()
  ) RETURNING id INTO v_corr_id;

  INSERT INTO public.equipment_hour_logs (
    equipment_id, previous_hours, recorded_hours, entry_type,
    submitted_by, submitted_by_role, correction_id, notes
  ) VALUES (
    p_equipment_id, v_eq.operating_hours, p_moderated_hours, 'ADMIN_CORRECTION',
    v_caller_id, 'admin', v_corr_id, v_clean_reason
  );

  v_target_op := CASE
    WHEN p_moderation_category = 'METER_REPLACEMENT' THEN 'meter_replacement_moderation'
    ELSE 'admin_moderation'
  END;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', v_target_op, true);
    IF p_moderation_category = 'METER_REPLACEMENT' THEN
      UPDATE public.equipment
      SET operating_hours = p_moderated_hours,
          baseline_hours = p_moderated_hours,
          baseline_established_at = CURRENT_DATE,
          hours_updated_at = pg_catalog.now(),
          hours_updated_by = v_caller_id,
          last_meter_source = 'ADMIN_CORRECTION',
          updated_at = pg_catalog.now()
      WHERE id = p_equipment_id;
    ELSE
      UPDATE public.equipment
      SET operating_hours = p_moderated_hours,
          hours_updated_at = pg_catalog.now(),
          hours_updated_by = v_caller_id,
          last_meter_source = 'ADMIN_CORRECTION',
          updated_at = pg_catalog.now()
      WHERE id = p_equipment_id;
    END IF;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;

  -- Guarded Gap 7 M2 carryover when preventive_alert_states exists in M2+
  IF p_moderation_category = 'METER_REPLACEMENT'
     AND pg_catalog.to_regclass('public.preventive_alert_states') IS NOT NULL THEN
    EXECUTE
      'UPDATE public.preventive_alert_states
       SET carried_elapsed_hours = GREATEST(0, ($1 - cycle_anchor_hours) + carried_elapsed_hours),
           cycle_anchor_hours = $2,
           cycle_anchor_date = CURRENT_DATE,
           updated_at = pg_catalog.now()
       WHERE equipment_id = $3
         AND status IN (''DUE_SOON'', ''DUE'', ''OVERDUE'', ''SNOOZED'')'
      USING v_eq.operating_hours, p_moderated_hours, p_equipment_id;
  END IF;

  IF pg_catalog.to_regproc('public.evaluate_equipment_maintenance_alerts(uuid)') IS NOT NULL THEN
    PERFORM public.evaluate_equipment_maintenance_alerts(p_equipment_id);
  END IF;

  -- Mandatory farmer transparency notification
  INSERT INTO public.notifications (
    recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
  ) VALUES (
    'farmer'::public.user_role,
    v_eq.farmer_id,
    'Meter reading moderated (' || p_moderation_category || ') for ' || v_eq.make || ' ' || v_eq.model ||
      ': ' || v_eq.operating_hours || ' -> ' || p_moderated_hours || ' hrs.',
    '/farmer/equipment/' || v_eq.id::text,
    FALSE,
    pg_catalog.now()
  );

  RETURN pg_catalog.jsonb_build_object(
    'correction_id', v_corr_id,
    'operating_hours', p_moderated_hours,
    'category', p_moderation_category
  );
END;
$$;

ALTER FUNCTION public.admin_moderate_equipment_hours(UUID, INTEGER, TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_moderate_equipment_hours(UUID, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_moderate_equipment_hours(UUID, INTEGER, TEXT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. BLK-B01 PHASE 14 HARDENING & B1/B3 SERVER LIFECYCLE RPCs
-- ------------------------------------------------------------------------------

-- 8a. Harden Phase 14 submit_workshop_dropoff_repair() in M1 (OWNER TO postgres + is_immobile + lifecycle_status)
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

  IF v_equipment.is_immobile IS TRUE THEN
    RAISE EXCEPTION 'IMMOBILE_LOCK: Persisted equipment immobility prohibits Workshop Drop-Off.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'farmer' THEN
    IF v_equipment.farmer_id != v_caller_profile_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Equipment does not belong to authenticated farmer.'
        USING ERRCODE = '42501';
    END IF;
    IF p_farmer_id IS NOT NULL AND p_farmer_id != v_caller_profile_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Farmer cannot submit a repair request for another farmer profile.'
        USING ERRCODE = '42501';
    END IF;
    v_effective_farmer_id := v_caller_profile_id;
  ELSE
    IF p_farmer_id IS NOT NULL AND p_farmer_id != v_equipment.farmer_id THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment owner does not match specified farmer profile.'
        USING ERRCODE = '22000';
    END IF;
    v_effective_farmer_id := v_equipment.farmer_id;
  END IF;

  IF v_equipment.status = 'In Repair' THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment is already marked as in repair.'
      USING ERRCODE = '22000';
  END IF;

  PERFORM 1
  FROM public.repair_requests
  WHERE equipment_id = p_equipment_id
    AND status NOT IN ('COMPLETED', 'CANCELLED');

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

  -- Canonical Lock Order Step 3: Insert repair_requests
  INSERT INTO public.repair_requests (
    job_number, equipment_id, farmer_id, status, is_testing,
    symptoms, description, photos, location, assessment,
    status_since, delivery_mode, is_immobile, facility_id
  ) VALUES (
    v_job_number, p_equipment_id, v_effective_farmer_id, 'REQUESTED', FALSE,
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

  -- Scoped Layer 2 subblock for single equipment.status update
  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
    UPDATE public.equipment
    SET status = 'In Repair', updated_at = pg_catalog.now()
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

-- 8b. create_breakdown_repair_request
CREATE OR REPLACE FUNCTION public.create_breakdown_repair_request(
  p_equipment_id UUID,
  p_symptoms TEXT[],
  p_description TEXT DEFAULT '',
  p_location TEXT DEFAULT '',
  p_is_immobile BOOLEAN DEFAULT FALSE,
  p_photos TEXT[] DEFAULT '{}'::TEXT[],
  p_assessment JSONB DEFAULT '{}'::JSONB,
  p_gps_lat DOUBLE PRECISION DEFAULT NULL,
  p_gps_lng DOUBLE PRECISION DEFAULT NULL,
  p_gps_acc DOUBLE PRECISION DEFAULT NULL,
  p_farmer_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_effective_farmer_id UUID;
  v_eq RECORD;
  v_repair_id UUID;
  v_job_number TEXT;
  v_prev_op TEXT;
  v_symptoms TEXT[] := COALESCE(p_symptoms, ARRAY['Breakdown']);
  v_clean_location TEXT := pg_catalog.btrim(COALESCE(p_location, ''));
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('farmer', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only owning farmers or Service Centre admins may report breakdowns.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.' USING ERRCODE = '22000';
  END IF;

  IF v_clean_location = '' THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Breakdown location is required.' USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.cardinality(v_symptoms) = 0 THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: At least one reported symptom is required.' USING ERRCODE = '22000';
  END IF;

  IF p_gps_lat IS NOT NULL THEN
    IF p_gps_lat < -90.0 OR p_gps_lat > 90.0 OR p_gps_lng IS NULL OR p_gps_lng < -180.0 OR p_gps_lng > 180.0 THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: GPS coordinates are out of valid geographic range.' USING ERRCODE = '22000';
    END IF;
  END IF;

  -- Canonical Lock Order Step 1: equipment FOR UPDATE
  SELECT id, farmer_id, status
  INTO v_eq
  FROM public.equipment
  WHERE id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment does not exist.' USING ERRCODE = '02000';
  END IF;

  IF v_caller_role = 'farmer' THEN
    IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED: You do not own the selected equipment.' USING ERRCODE = '42501';
    END IF;
    IF p_farmer_id IS NOT NULL AND p_farmer_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;
    v_effective_farmer_id := v_caller_id;
  ELSE
    IF p_farmer_id IS NOT NULL AND p_farmer_id IS DISTINCT FROM v_eq.farmer_id THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment owner mismatch.' USING ERRCODE = '22000';
    END IF;
    v_effective_farmer_id := v_eq.farmer_id;
  END IF;

  IF v_eq.status = 'In Repair' THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment is already marked as In Repair.' USING ERRCODE = '22000';
  END IF;

  PERFORM 1
  FROM public.repair_requests
  WHERE equipment_id = p_equipment_id
    AND status NOT IN ('COMPLETED', 'CANCELLED');

  IF FOUND THEN
    RAISE EXCEPTION 'EQUIPMENT_IN_REPAIR: Equipment already has an active repair request.' USING ERRCODE = '22000';
  END IF;

  -- Collision-resistant job number generation
  FOR i IN 1..8 LOOP
    v_job_number := 'TB-' || pg_catalog.lpad(pg_catalog.floor(pg_catalog.random() * 9000 + 1000)::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.repair_requests WHERE job_number = v_job_number);
  END LOOP;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
    UPDATE public.equipment
    SET status = 'In Repair', updated_at = pg_catalog.now()
    WHERE id = p_equipment_id;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;

  INSERT INTO public.repair_requests (
    job_number, equipment_id, farmer_id, status, is_testing,
    symptoms, description, photos, location, assessment,
    delivery_mode, is_immobile, facility_id, status_since
  ) VALUES (
    v_job_number, p_equipment_id, v_effective_farmer_id, 'REQUESTED', FALSE,
    v_symptoms, COALESCE(pg_catalog.btrim(p_description), ''), COALESCE(p_photos, '{}'::TEXT[]),
    v_clean_location, COALESCE(p_assessment, '{}'::JSONB),
    'DOORSTEP', COALESCE(p_is_immobile, FALSE), NULL, pg_catalog.now()
  ) RETURNING id INTO v_repair_id;

  IF p_gps_lat IS NOT NULL AND p_gps_lng IS NOT NULL THEN
    INSERT INTO public.repair_dispatch_locations (
      repair_request_id, latitude, longitude, accuracy, captured_at
    ) VALUES (
      v_repair_id, p_gps_lat, p_gps_lng, p_gps_acc, pg_catalog.now()
    );
  END IF;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    v_repair_id, 'REQUESTED', 'Breakdown reported',
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  INSERT INTO public.notifications (
    recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at
  ) VALUES (
    'admin'::public.user_role,
    NULL,
    'New breakdown reported (' || v_job_number || '): ' || pg_catalog.array_to_string(v_symptoms, ', ') || '.',
    '/admin/repair/' || v_repair_id::text,
    FALSE,
    pg_catalog.now()
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'repair_id', v_repair_id,
    'job_number', v_job_number
  );
END;
$$;

ALTER FUNCTION public.create_breakdown_repair_request(
  UUID, TEXT[], TEXT, TEXT, BOOLEAN, TEXT[], JSONB, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_breakdown_repair_request(
  UUID, TEXT[], TEXT, TEXT, BOOLEAN, TEXT[], JSONB, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_breakdown_repair_request(
  UUID, TEXT[], TEXT, TEXT, BOOLEAN, TEXT[], JSONB, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID
) TO authenticated;

-- 8c. complete_repair (Atomic completion + authentic service_history + conditional Operational restore)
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
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_lookup_eq UUID;
  v_eq RECORD;
  v_rep RECORD;
  v_other_active BOOLEAN;
  v_prev_op TEXT;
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

  SELECT equipment_id INTO v_lookup_eq
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request not found.' USING ERRCODE = '02000';
  END IF;

  -- Canonical Lock Order Step 1 -> Step 3: equipment -> repair_requests
  SELECT * INTO v_eq FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.' USING ERRCODE = '42501';
  END IF;

  IF v_rep.status <> 'IN_PROGRESS' OR (v_rep.is_testing IS NOT TRUE AND v_caller_role = 'technician') THEN
    RAISE EXCEPTION 'INVALID_REPAIR_STATE: %', v_rep.status USING ERRCODE = 'P0001';
  END IF;

  IF v_rep.load_test_passed IS NOT TRUE THEN
    RAISE EXCEPTION 'CANNOT_COMPLETE_WITHOUT_LOAD_TEST: Repair cannot be marked COMPLETED without a passed operational load test.'
      USING ERRCODE = '22000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.quotes
    WHERE repair_request_id = p_repair_request_id AND status = 'PENDING'
  ) THEN
    RAISE EXCEPTION 'PENDING_QUOTES_EXIST' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM public.service_centre_part_requests WHERE repair_request_id = p_repair_request_id) THEN
    SELECT EXISTS (
      SELECT 1 FROM public.service_centre_part_requests
      WHERE repair_request_id = p_repair_request_id AND status = 'PENDING'
    ) INTO v_has_pending_parts;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.jsonb_array_elements(COALESCE(v_rep.parts_hold->'items', '[]'::jsonb)) item
      WHERE item->>'status' = 'PENDING'
    ) INTO v_has_pending_parts;
  END IF;

  IF v_has_pending_parts THEN
    RAISE EXCEPTION 'PENDING_PARTS_EXIST' USING ERRCODE = 'P0001';
  END IF;

  -- Derive approved quote details & parts replaced
  SELECT
    q.id,
    COALESCE(q.labour_amount, 0),
    pg_catalog.round((COALESCE(q.labour_amount, 0) + COALESCE((
      SELECT SUM(qi.quantity * qi.unit_price)
      FROM public.quote_items qi
      WHERE qi.quote_id = q.id
    ), 0)) * (1 + COALESCE(q.tax_percent, 0) / 100.0), 2)
  INTO v_quote_id, v_quote_labour, v_quote_total
  FROM public.quotes q
  WHERE q.repair_request_id = p_repair_request_id
    AND q.status = 'APPROVED'
  ORDER BY q.version DESC
  LIMIT 1;

  IF v_quote_id IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.array_agg(
      CASE WHEN qi.quantity > 1 THEN qi.part_name || ' ' || pg_catalog.chr(215) || qi.quantity ELSE qi.part_name END
    ), '{}'::TEXT[])
    INTO v_parts_replaced
    FROM public.quote_items qi
    WHERE qi.quote_id = v_quote_id;
  END IF;

  -- Derive authentic technician & workshop metadata
  IF v_rep.technician_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(pg_catalog.btrim(p.full_name), ''), 'Authorized Technician')
    INTO v_tech_name
    FROM public.profiles p
    WHERE p.id = v_rep.technician_id;

    SELECT COALESCE(
      (SELECT NULLIF(pg_catalog.btrim(rf.name), '') FROM public.repair_facilities rf WHERE rf.id = v_rep.facility_id),
      (SELECT NULLIF(pg_catalog.btrim(tp.workshop_name), '') FROM public.technician_profiles tp WHERE tp.profile_id = v_rep.technician_id),
      'TerraByte Service Hub'
    ) INTO v_workshop_name;
  ELSIF v_rep.facility_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(pg_catalog.btrim(name), ''), 'TerraByte Service Hub')
    INTO v_workshop_name
    FROM public.repair_facilities
    WHERE id = v_rep.facility_id;
  END IF;

  v_service_type := CASE
    WHEN NULLIF(pg_catalog.btrim(v_rep.assessment->>'system'), '') IS NOT NULL
    THEN pg_catalog.btrim(v_rep.assessment->>'system') || ' Repair'
    ELSE 'Comprehensive Equipment Repair'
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

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    p_repair_request_id,
    'COMPLETED',
    'Repair completed & verified: "' || v_clean_notes || '"',
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE equipment_id = v_eq.id
      AND id <> p_repair_request_id
      AND status NOT IN ('COMPLETED', 'CANCELLED')
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational', updated_at = v_completed_at
      WHERE id = v_eq.id;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  -- Idempotent permanent service history insert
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
$$;

ALTER FUNCTION public.complete_repair(UUID, TEXT, TEXT, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.complete_repair(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_repair(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- 8d. cancel_repair_request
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

  -- Canonical Lock Order: equipment -> repair_facilities -> repair_requests -> facility_bay_reservations
  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'farmer' THEN
    IF v_rep.farmer_id IS DISTINCT FROM v_caller_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF v_rep.status <> 'REQUESTED' OR v_rep.technician_id IS NOT NULL THEN
      RAISE EXCEPTION 'DIRECT_CANCELLATION_DISALLOWED: Assigned or post-acceptance repairs require cancellation review.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_rep.status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'INVALID_STATE: Already %', v_rep.status USING ERRCODE = '22000';
  END IF;

  UPDATE public.repair_requests
  SET status = 'CANCELLED',
      cancellation_reason = COALESCE(v_clean_reason, cancellation_reason),
      cancellation_note = COALESCE(v_clean_note, cancellation_note),
      status_since = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id;

  -- Only cancel un-claimed RESERVED reservations; CLAIMED physical workshop custody waits for Phase 14 release RPC
  UPDATE public.facility_bay_reservations
  SET status = 'CANCELLED',
      updated_at = pg_catalog.now()
  WHERE repair_request_id = p_repair_request_id
    AND status = 'RESERVED';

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
      AND status NOT IN ('COMPLETED', 'CANCELLED')
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational', updated_at = pg_catalog.now()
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

-- 8e. approve_repair_cancellation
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

  -- Canonical Lock Order: equipment -> repair_facilities -> repair_requests -> facility_bay_reservations
  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF v_rep.status <> 'CANCELLATION_REQUESTED' THEN
    RAISE EXCEPTION 'INVALID_STATE: Ticket is in % status (must be CANCELLATION_REQUESTED).', v_rep.status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.repair_requests
  SET status = 'CANCELLED',
      cancellation_admin_response = v_admin_response,
      status_since = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id;

  -- Release unclaimed RESERVED bay hold; leave CLAIMED custody untouched for release_cancelled_workshop_equipment
  UPDATE public.facility_bay_reservations
  SET status = 'CANCELLED',
      updated_at = pg_catalog.now()
  WHERE repair_request_id = p_repair_request_id
    AND status = 'RESERVED';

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
      AND status NOT IN ('COMPLETED', 'CANCELLED')
  ) INTO v_other_active;

  IF NOT v_other_active THEN
    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'lifecycle_status', true);
      UPDATE public.equipment
      SET status = 'Operational', updated_at = pg_catalog.now()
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

-- 8f. decline_repair_request (Approved M1 Server Policy)
CREATE OR REPLACE FUNCTION public.decline_repair_request(
  p_repair_request_id UUID,
  p_reason TEXT
)
RETURNS public.repair_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_is_verified BOOLEAN := FALSE;
  v_rep public.repair_requests;
  v_new_declined_by UUID[];
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('technician', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only technicians can decline repair jobs.' USING ERRCODE = '42501';
  END IF;

  IF v_clean_reason = '' THEN
    RAISE EXCEPTION 'REASON_REQUIRED: A reason is required to decline a repair job.' USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'technician' THEN
    SELECT COALESCE(is_verified, FALSE) INTO v_is_verified
    FROM public.technician_profiles
    WHERE profile_id = v_caller_id;

    IF NOT COALESCE(v_is_verified, FALSE) THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot decline repair jobs.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_rep
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request not found.' USING ERRCODE = '02000';
  END IF;

  IF v_rep.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'INVALID_STATE: Cannot decline job in % status (must be REQUESTED).', v_rep.status
      USING ERRCODE = 'P0001';
  END IF;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not the assigned technician for this repair job.'
      USING ERRCODE = '42501';
  END IF;

  v_new_declined_by := CASE
    WHEN v_caller_id = ANY(COALESCE(v_rep.declined_by, '{}'::UUID[])) THEN COALESCE(v_rep.declined_by, '{}'::UUID[])
    ELSE pg_catalog.array_append(COALESCE(v_rep.declined_by, '{}'::UUID[]), v_caller_id)
  END;

  UPDATE public.repair_requests
  SET technician_id = NULL,
      status = 'REQUESTED',
      declined_by = v_new_declined_by,
      status_since = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id
  RETURNING * INTO v_rep;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    p_repair_request_id,
    'REQUESTED',
    'Technician declined job (' || v_clean_reason || '). Returned to dispatch queue.',
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
  VALUES
    (
      'admin'::public.user_role,
      NULL,
      'Repair ' || v_rep.job_number || ' declined by technician (' || v_clean_reason || ') - needs reassignment.',
      '/admin/repair/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    ),
    (
      'farmer'::public.user_role,
      v_rep.farmer_id,
      'Technician declined repair ' || v_rep.job_number || ' (' || v_clean_reason || '). Reassignment in progress.',
      '/farmer/repair/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    );

  RETURN v_rep;
END;
$$;

ALTER FUNCTION public.decline_repair_request(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.decline_repair_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_repair_request(UUID, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 9. COMPLETE FK TEARDOWN & DEMO RESET HARDENING (B4 & Gap 6)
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
  v_has_active_repairs BOOLEAN := FALSE;
  v_has_restrictive_dependencies BOOLEAN := FALSE;
  v_prev_op TEXT;
  v_prev_td TEXT;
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

  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE (farmer_id = v_profile.id OR technician_id = v_profile.id)
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_has_active_repairs;

  IF v_has_active_repairs THEN
    RAISE EXCEPTION 'Cannot delete your account while you have active repair requests or jobs in progress.'
      USING ERRCODE = 'P0001';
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

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);

    DELETE FROM public.notifications WHERE recipient_user_id = v_profile.id;

    IF v_has_restrictive_dependencies THEN
      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      IF v_profile.role = 'technician'::public.user_role THEN
        UPDATE public.technician_profiles
        SET is_available = FALSE, phone = NULL, updated_at = pg_catalog.now()
        WHERE profile_id = v_profile.id;
      END IF;

      DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id;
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
      -- Hard-delete M1 children strictly before equipment and profile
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

      DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id;
      DELETE FROM public.profile_contacts WHERE profile_id = v_profile.id;
      DELETE FROM public.profile_auth_secrets WHERE profile_id = v_profile.id;
      DELETE FROM public.profiles WHERE id = v_profile.id;
      DELETE FROM auth.users WHERE id = v_user_id;
    END IF;

    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
  EXCEPTION WHEN OTHERS THEN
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

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);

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
        ) SELECT count(*) INTO v_reviews_deleted FROM del_reviews;
      END IF;

      WITH del_sh AS (
        DELETE FROM public.service_history
        WHERE equipment_id = ANY(v_demo_eq_ids)
           OR repair_request_id = ANY(v_demo_repair_ids)
        RETURNING id
      ) SELECT count(*) INTO v_service_history_deleted FROM del_sh;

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
      ) SELECT count(*) INTO v_repairs_deleted FROM del_repairs;
    ELSE
      IF v_demo_eq_ids IS NOT NULL AND pg_catalog.array_length(v_demo_eq_ids, 1) > 0 THEN
        WITH del_sh AS (
          DELETE FROM public.service_history
          WHERE equipment_id = ANY(v_demo_eq_ids)
          RETURNING id
        ) SELECT count(*) INTO v_service_history_deleted FROM del_sh;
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
    ) SELECT count(*) INTO v_notifications_deleted FROM del_notifs;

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
    ) SELECT count(*) INTO v_equipment_deleted FROM deleted_equipment;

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

    SELECT count(*) INTO v_equipment_reset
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

    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
  EXCEPTION WHEN OTHERS THEN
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
