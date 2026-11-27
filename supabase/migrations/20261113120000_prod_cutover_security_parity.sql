-- ==============================================================================
-- TerraByte Phase 15 -- Final Closure & Production Cutover Security Parity (#56)
-- Migration: 20261113120000_prod_cutover_security_parity.sql
--
-- Scope:
--   0. Statement-0 read-only PG17 role & prerequisite preflight (42501 fail-closed).
--   1. SEC-17-02: Revoke unnecessary PUBLIC, anon, and authenticated EXECUTE
--      privileges from trigger helper public.recalculate_technician_rating() so
--      only trigger execution invokes it cleanly.
--   2. Post-hardening read-only verification asserting 33 / 33 public base and
--      partitioned tables have row-level security (relrowsecurity = TRUE) enabled.
--
-- Immutable Migrations Preserved (Zero edits): #01..#55.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. STATEMENT-0 READ-ONLY PG17 PREFLIGHT (FAIL-CLOSED 42501)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_role TEXT := CURRENT_USER;
  v_role_is_super BOOLEAN := FALSE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') THEN
    RAISE EXCEPTION 'Migration #56 Preflight: Required schema public does not exist.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    RAISE EXCEPTION 'Migration #56 Preflight: Required role postgres does not exist.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE) INTO v_role_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = v_role;

  IF v_role NOT IN ('postgres', 'supabase_admin') OR (v_role = 'supabase_admin' AND NOT v_role_is_super) THEN
    RAISE EXCEPTION 'Migration #56 Preflight: Unsupported execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.to_regclass('public.technician_reviews') IS NULL THEN
    RAISE EXCEPTION 'Migration #56 Preflight: public.technician_reviews must exist before #56.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'recalculate_technician_rating'
      AND p.pronargs = 0
  ) THEN
    RAISE EXCEPTION 'Migration #56 Preflight: public.recalculate_technician_rating() is missing.'
      USING ERRCODE = '42501';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. SEC-17-02: LOCK TRIGGER HELPER EXECUTE PRIVILEGES
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.recalculate_technician_rating() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. READ-ONLY 33-TABLE RLS VERIFICATION ASSERTION
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_total_tables INT := 0;
  v_missing_rls INT := 0;
  v_missing_list TEXT := '';
  v_rating_oid OID;
BEGIN
  SELECT
    pg_catalog.count(*)::int,
    pg_catalog.count(*) FILTER (WHERE NOT c.relrowsecurity)::int,
    COALESCE(pg_catalog.string_agg(c.relname, ', ' ORDER BY c.relname) FILTER (WHERE NOT c.relrowsecurity), '')
  INTO v_total_tables, v_missing_rls, v_missing_list
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p');

  IF v_total_tables <> 33 THEN
    RAISE EXCEPTION 'Migration #56 Parity Check: Expected 33 public tables with RLS, found %', v_total_tables
      USING ERRCODE = '42501';
  END IF;

  IF v_missing_rls > 0 THEN
    RAISE EXCEPTION 'Migration #56 Parity Check: Public tables missing RLS (%): %', v_missing_rls, v_missing_list
      USING ERRCODE = '42501';
  END IF;

  SELECT p.oid INTO v_rating_oid
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'recalculate_technician_rating'
    AND p.pronargs = 0;

  IF pg_catalog.has_function_privilege('anon', v_rating_oid, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_rating_oid, 'EXECUTE')
     OR EXISTS (
       SELECT 1
       FROM pg_catalog.aclexplode(COALESCE((SELECT p.proacl FROM pg_catalog.pg_proc p WHERE p.oid = v_rating_oid), pg_catalog.acldefault('f', (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = v_rating_oid)))) a
       WHERE a.grantee = 0
     ) THEN
    RAISE EXCEPTION 'Migration #56 SEC-17-02 Check: recalculate_technician_rating() still exposes EXECUTE privilege.'
      USING ERRCODE = '42501';
  END IF;
END $$;
