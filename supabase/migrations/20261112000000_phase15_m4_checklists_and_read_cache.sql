-- ==============================================================================
-- TerraByte Phase 15 -- Milestone M4: Digital Maintenance Checklists & Offline Read Cache
-- Migration: 20261112000000_phase15_m4_checklists_and_read_cache.sql (#53)
--
-- Approved Decisions: M4-D1 (Option 1A), M4-D2 (Option 2A), M4-D3 (Task 4), D7, D8, D9, #36, B3
-- Scope:
--   1. Statement-0 read-only PG17 ownership/privilege preflight (42501 fail-closed).
--   2. Create 2 new M4 tables (30 -> 32 total RLS-protected public tables):
--      - public.checklist_templates (OWNER TO postgres, #03 ACL override,
--        RLS SELECT authenticated, is_active DEFAULT false + verified CHECK,
--        0 pre-seeded rows per M2-D1 alignment)
--      - public.repair_checklist_items (OWNER TO postgres, #03 ACL override,
--        RLS SELECT-only for owning farmer, current assigned technician, admin,
--        or service_centre; RPC-only writes per M4-D2 Option 2A)
--   3. M4 Checklist RPCs (OWNER TO postgres, SECURITY DEFINER SET search_path = ''):
--      - seed_repair_checklist(UUID, JSONB DEFAULT NULL)
--      - update_repair_checklist_item(UUID, TEXT, TEXT, TEXT DEFAULT NULL, INTEGER DEFAULT NULL)
--      - add_custom_checklist_item(UUID, TEXT, TEXT, BOOLEAN DEFAULT TRUE)
--      - get_repair_checklist(UUID)
--   4. Forward updates preserving 100% of #49-#52:
--      - complete_repair() (#49 verbatim + B3 facility lock + CHECKLIST_INCOMPLETE gate)
--      - reset_demo_data() (#52 verbatim + repair_checklist_items demo teardown)
--      - delete_user_account() (#52 verbatim + repair_checklist_items anonymize/delete)
--
-- Immutable Migrations Preserved (Zero edits): #47, #48, #49, #50, #51, #52.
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
    'preventive_service_packages'
  ];
  v_required_tables TEXT[] := ARRAY[
    'equipment',
    'repair_requests',
    'repair_facilities',
    'facility_bay_reservations',
    'service_history',
    'profiles',
    'notifications',
    'technician_profiles',
    'quotes',
    'quote_items',
    'service_centre_part_requests',
    'preventive_maintenance_rules',
    'external_maintenance_logs',
    'preventive_alert_states',
    'preventive_service_packages'
  ];
  v_expected_routines TEXT[] := ARRAY[
    'current_profile_id',
    'current_user_role',
    'resolve_maintenance_profile',
    'fn_validate_preventive_package',
    'complete_repair',
    'reset_demo_data',
    'delete_user_account'
  ];
  v_found_count INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') THEN
    RAISE EXCEPTION 'M4 Preflight: Required schema public does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth') THEN
    RAISE EXCEPTION 'M4 Preflight: Required schema auth does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    RAISE EXCEPTION 'M4 Preflight: Target role postgres does not exist.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE) INTO v_role_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = v_role;

  IF v_role NOT IN ('postgres', 'supabase_admin') OR (v_role = 'supabase_admin' AND NOT v_role_is_super) THEN
    RAISE EXCEPTION 'M4 Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF pg_catalog.to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'M4 Preflight: Required relation public.% does not exist.', v_tbl
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  SELECT pg_catalog.count(DISTINCT p.proname) INTO v_found_count
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = ANY(v_expected_routines);

  IF v_found_count < pg_catalog.cardinality(v_expected_routines) THEN
    RAISE EXCEPTION 'M4 Preflight: Missing required M1-M3 routines (found % of %).',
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
        RAISE EXCEPTION 'M4 Preflight: Tableowner is %, expected postgres', v_owner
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
        RAISE EXCEPTION 'M4 Preflight: Routine public.% owner is %, expected postgres',
          v_routine.proname, v_routine.routine_owner
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. CREATE public.checklist_templates (30 -> 31; M4-D1 Option 1A, M2-D1 Parity)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.checklist_templates (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  template_code TEXT UNIQUE NOT NULL,
  maintenance_profile TEXT NOT NULL CHECK (
    maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher')
  ),
  request_type TEXT NOT NULL DEFAULT 'BREAKDOWN' CHECK (
    request_type IN ('BREAKDOWN', 'PREVENTIVE')
  ),
  i18n_key TEXT NOT NULL,
  title_en TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_reference TEXT NOT NULL,
  source_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_checklist_tpl_items_array CHECK (pg_catalog.jsonb_typeof(items) = 'array'),
  CONSTRAINT chk_checklist_tpl_verified_before_activation CHECK (NOT is_active OR source_verified)
);

ALTER TABLE public.checklist_templates OWNER TO postgres;
REVOKE ALL ON TABLE public.checklist_templates FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.checklist_templates TO authenticated;
ALTER TABLE public.checklist_templates ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_checklist_templates_lookup
  ON public.checklist_templates(maintenance_profile, request_type, sort_order)
  WHERE is_active = TRUE;

DROP POLICY IF EXISTS "Checklist templates view policy" ON public.checklist_templates;
CREATE POLICY "Checklist templates view policy"
  ON public.checklist_templates FOR SELECT
  TO authenticated
  USING (
    is_active = TRUE
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- ------------------------------------------------------------------------------
-- 2. CREATE public.repair_checklist_items (31 -> 32; M4-D2 Option 2A RPC-Only)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.repair_checklist_items (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  repair_request_id UUID NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
  template_id UUID REFERENCES public.checklist_templates(id) ON DELETE SET NULL,
  item_key TEXT NOT NULL,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    state IN ('PENDING', 'PASS', 'ATTENTION_NEEDED', 'REPLACED', 'NOT_APPLICABLE')
  ),
  notes TEXT CHECK (notes IS NULL OR pg_catalog.char_length(notes) <= 500),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  last_client_mutation_id UUID,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_repair_checklist_item_key UNIQUE (repair_request_id, item_key)
);

ALTER TABLE public.repair_checklist_items OWNER TO postgres;
REVOKE ALL ON TABLE public.repair_checklist_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.repair_checklist_items TO authenticated;
ALTER TABLE public.repair_checklist_items ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_repair_checklist_items_repair_sort
  ON public.repair_checklist_items(repair_request_id, sort_order, item_key);

CREATE INDEX IF NOT EXISTS idx_repair_checklist_items_incomplete_req
  ON public.repair_checklist_items(repair_request_id)
  WHERE is_required = TRUE AND state = 'PENDING';

DROP POLICY IF EXISTS "Repair checklist items select policy" ON public.repair_checklist_items;
CREATE POLICY "Repair checklist items select policy"
  ON public.repair_checklist_items FOR SELECT
  TO authenticated
  USING (
    public.current_user_role()::text IN ('admin', 'service_centre')
    OR EXISTS (
      SELECT 1
      FROM public.repair_requests r
      WHERE r.id = repair_checklist_items.repair_request_id
        AND (
          r.farmer_id = public.current_profile_id()
          OR r.technician_id = public.current_profile_id()
        )
    )
  );

-- ------------------------------------------------------------------------------
-- 3. M4 CHECKLIST RPCS (OWNER TO postgres, SECURITY DEFINER, SET search_path = '')
-- ------------------------------------------------------------------------------

-- 3a. seed_repair_checklist(p_repair_request_id, p_items)
CREATE OR REPLACE FUNCTION public.seed_repair_checklist(
  p_repair_request_id UUID,
  p_items JSONB DEFAULT NULL
)
RETURNS SETOF public.repair_checklist_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_is_verified BOOLEAN := FALSE;
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_eq RECORD;
  v_rep RECORD;
  v_profile TEXT;
  v_template_id UUID := NULL;
  v_raw_items JSONB := NULL;
  v_pkg_items JSONB := NULL;
  v_elem RECORD;
  v_item_key TEXT;
  v_category TEXT;
  v_label TEXT;
  v_sort_order INTEGER;
  v_is_required BOOLEAN;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('technician', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only assigned technicians or staff can initialize repair checklists.'
      USING ERRCODE = '42501';
  END IF;

  IF p_repair_request_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_repair_request_id is required.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'technician' THEN
    SELECT COALESCE(is_verified, FALSE) INTO v_is_verified
    FROM public.technician_profiles
    WHERE profile_id = v_caller_id;

    IF NOT COALESCE(v_is_verified, FALSE) THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot initialize repair checklists.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Canonical B3 lock hierarchy: equipment -> repair_facilities -> repair_requests -> repair_checklist_items
  SELECT equipment_id, facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.'
      USING ERRCODE = '02000';
  END IF;

  SELECT * INTO v_eq FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.'
      USING ERRCODE = '42501';
  END IF;

  IF v_rep.status::text = 'REQUESTED' THEN
    RAISE EXCEPTION 'UNAUTHORIZED_PRE_ACCEPTANCE: Accept this job before initializing the inspection checklist.'
      USING ERRCODE = '42501';
  END IF;

  IF v_rep.status::text IN ('CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Checklist cannot be initialized in status %.', v_rep.status::text
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id
  ORDER BY sort_order ASC, item_key ASC
  FOR UPDATE;

  -- Idempotency: return existing rows unchanged
  IF EXISTS (
    SELECT 1 FROM public.repair_checklist_items WHERE repair_request_id = p_repair_request_id
  ) THEN
    RETURN QUERY
    SELECT *
    FROM public.repair_checklist_items
    WHERE repair_request_id = p_repair_request_id
    ORDER BY sort_order ASC, item_key ASC;
    RETURN;
  END IF;

  v_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);

  -- Source precedence 1: PREVENTIVE package checklist_template (M3)
  IF v_rep.request_type = 'PREVENTIVE' AND v_rep.preventive_package_id IS NOT NULL THEN
    SELECT checklist_template INTO v_pkg_items
    FROM public.preventive_service_packages
    WHERE id = v_rep.preventive_package_id;

    IF v_pkg_items IS NOT NULL
       AND pg_catalog.jsonb_typeof(v_pkg_items) = 'array'
       AND pg_catalog.jsonb_array_length(v_pkg_items) > 0 THEN
      v_raw_items := v_pkg_items;
    END IF;
  END IF;

  -- Source precedence 2: Verified active checklist_templates (M4-D1 / M2-D1 parity)
  IF v_raw_items IS NULL THEN
    SELECT id, items INTO v_template_id, v_raw_items
    FROM public.checklist_templates
    WHERE maintenance_profile = v_profile
      AND request_type = v_rep.request_type
      AND is_active = TRUE
      AND source_verified = TRUE
    ORDER BY sort_order ASC, created_at ASC
    LIMIT 1;

    IF v_raw_items IS NOT NULL AND (
      pg_catalog.jsonb_typeof(v_raw_items) <> 'array'
      OR pg_catalog.jsonb_array_length(v_raw_items) = 0
    ) THEN
      v_template_id := NULL;
      v_raw_items := NULL;
    END IF;
  END IF;

  -- Source precedence 3: Explicit caller-supplied p_items JSONB array
  IF v_raw_items IS NULL AND p_items IS NOT NULL THEN
    IF pg_catalog.jsonb_typeof(p_items) <> 'array' THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: p_items must be a JSON array.'
        USING ERRCODE = '22000';
    END IF;
    IF pg_catalog.jsonb_array_length(p_items) > 0 THEN
      v_template_id := NULL;
      v_raw_items := p_items;
    END IF;
  END IF;

  IF v_raw_items IS NULL OR pg_catalog.jsonb_array_length(v_raw_items) = 0 THEN
    RETURN;
  END IF;

  IF pg_catalog.jsonb_array_length(v_raw_items) > 40 THEN
    RAISE EXCEPTION 'CHECKLIST_LIMIT_EXCEEDED: Maximum 40 checklist items allowed per repair.'
      USING ERRCODE = '22000';
  END IF;

  FOR v_elem IN
    SELECT value, ordinality
    FROM pg_catalog.jsonb_array_elements(v_raw_items) WITH ORDINALITY AS t(value, ordinality)
  LOOP
    IF pg_catalog.jsonb_typeof(v_elem.value) = 'string' THEN
      v_label := pg_catalog.btrim(v_elem.value #>> '{}');
      v_category := 'General';
      v_item_key := 'item_' || v_elem.ordinality::text;
      v_sort_order := (v_elem.ordinality * 10)::integer;
      v_is_required := TRUE;
    ELSIF pg_catalog.jsonb_typeof(v_elem.value) = 'object' THEN
      v_label := pg_catalog.btrim(COALESCE(v_elem.value->>'label', ''));
      v_category := COALESCE(NULLIF(pg_catalog.btrim(v_elem.value->>'category'), ''), 'General');
      v_item_key := NULLIF(
        pg_catalog.btrim(
          pg_catalog.regexp_replace(
            pg_catalog.lower(COALESCE(v_elem.value->>'item_key', '')),
            '[^a-z0-9_]+',
            '_',
            'g'
          ),
          '_'
        ),
        ''
      );
      IF v_item_key IS NULL THEN
        v_item_key := 'item_' || v_elem.ordinality::text;
      END IF;
      v_sort_order := CASE
        WHEN COALESCE(v_elem.value->>'sort_order', '') ~ '^[0-9]+$'
        THEN (v_elem.value->>'sort_order')::integer
        ELSE (v_elem.ordinality * 10)::integer
      END;
      v_is_required := CASE
        WHEN v_elem.value ? 'is_required' AND pg_catalog.jsonb_typeof(v_elem.value->'is_required') = 'boolean'
        THEN (v_elem.value->>'is_required')::boolean
        ELSE TRUE
      END;
    ELSE
      RAISE EXCEPTION 'INVALID_ARGUMENT: Checklist item at position % must be a string or object.', v_elem.ordinality
        USING ERRCODE = '22000';
    END IF;

    IF v_label = '' OR pg_catalog.char_length(v_label) > 200 THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: Checklist item label at position % must be 1..200 characters.', v_elem.ordinality
        USING ERRCODE = '22000';
    END IF;

    IF pg_catalog.char_length(v_category) > 80 THEN
      RAISE EXCEPTION 'INVALID_ARGUMENT: Checklist item category at position % must be <= 80 characters.', v_elem.ordinality
        USING ERRCODE = '22000';
    END IF;

    IF pg_catalog.char_length(v_item_key) > 64 THEN
      v_item_key := pg_catalog.left(v_item_key, 64);
    END IF;

    INSERT INTO public.repair_checklist_items (
      repair_request_id,
      template_id,
      item_key,
      category,
      label,
      sort_order,
      is_required,
      state,
      notes,
      updated_by,
      updated_at,
      version
    ) VALUES (
      p_repair_request_id,
      v_template_id,
      v_item_key,
      v_category,
      v_label,
      v_sort_order,
      v_is_required,
      'PENDING',
      NULL,
      v_caller_id,
      pg_catalog.now(),
      1
    )
    ON CONFLICT (repair_request_id, item_key) DO NOTHING;
  END LOOP;

  RETURN QUERY
  SELECT *
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id
  ORDER BY sort_order ASC, item_key ASC;
END;
$$;

ALTER FUNCTION public.seed_repair_checklist(UUID, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.seed_repair_checklist(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_repair_checklist(UUID, JSONB) TO authenticated;

-- 3b. update_repair_checklist_item(p_repair_request_id, p_item_key, p_state, p_notes, p_expected_version)
CREATE OR REPLACE FUNCTION public.update_repair_checklist_item(
  p_repair_request_id UUID,
  p_item_key TEXT,
  p_state TEXT,
  p_notes TEXT DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL
)
RETURNS public.repair_checklist_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_is_verified BOOLEAN := FALSE;
  v_clean_key TEXT := pg_catalog.btrim(COALESCE(p_item_key, ''));
  v_clean_notes TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_rep RECORD;
  v_item public.repair_checklist_items;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('technician', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only assigned technicians or staff can update repair checklist items.'
      USING ERRCODE = '42501';
  END IF;

  IF p_repair_request_id IS NULL OR v_clean_key = '' THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_repair_request_id and p_item_key are required.'
      USING ERRCODE = '22000';
  END IF;

  IF p_state IS NULL OR p_state NOT IN ('PENDING', 'PASS', 'ATTENTION_NEEDED', 'REPLACED', 'NOT_APPLICABLE') THEN
    RAISE EXCEPTION 'INVALID_STATE: Unsupported checklist state %.', p_state
      USING ERRCODE = '22000';
  END IF;

  IF v_clean_notes IS NOT NULL AND pg_catalog.char_length(v_clean_notes) > 500 THEN
    RAISE EXCEPTION 'INVALID_NOTES: Checklist item notes must be 500 characters or fewer.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'technician' THEN
    SELECT COALESCE(is_verified, FALSE) INTO v_is_verified
    FROM public.technician_profiles
    WHERE profile_id = v_caller_id;

    IF NOT COALESCE(v_is_verified, FALSE) THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot update repair checklist items.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Canonical B3 lock hierarchy: equipment -> repair_facilities -> repair_requests -> repair_checklist_items
  SELECT equipment_id, facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.'
      USING ERRCODE = '02000';
  END IF;

  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.'
      USING ERRCODE = '42501';
  END IF;

  IF v_rep.status::text = 'REQUESTED' THEN
    RAISE EXCEPTION 'UNAUTHORIZED_PRE_ACCEPTANCE: Accept this job before updating the inspection checklist.'
      USING ERRCODE = '42501';
  END IF;

  IF v_rep.status::text IN ('CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Checklist items cannot be modified when repair status is %.', v_rep.status::text
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_item
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id
    AND item_key = v_clean_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Checklist item % does not exist on this repair request.', v_clean_key
      USING ERRCODE = '02000';
  END IF;

  IF p_expected_version IS NOT NULL AND v_item.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'CONFLICT_VERSION: Checklist item % was modified concurrently (expected version %, current %).',
      v_clean_key, p_expected_version, v_item.version
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.repair_checklist_items
  SET state = p_state,
      notes = v_clean_notes,
      updated_by = v_caller_id,
      updated_at = pg_catalog.now(),
      last_client_mutation_id = NULL,
      version = v_item.version + 1
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$$;

ALTER FUNCTION public.update_repair_checklist_item(UUID, TEXT, TEXT, TEXT, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_repair_checklist_item(UUID, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_repair_checklist_item(UUID, TEXT, TEXT, TEXT, INTEGER) TO authenticated;

-- 3c. add_custom_checklist_item(p_repair_request_id, p_category, p_label, p_is_required)
CREATE OR REPLACE FUNCTION public.add_custom_checklist_item(
  p_repair_request_id UUID,
  p_category TEXT,
  p_label TEXT,
  p_is_required BOOLEAN DEFAULT TRUE
)
RETURNS public.repair_checklist_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_is_verified BOOLEAN := FALSE;
  v_clean_category TEXT := COALESCE(NULLIF(pg_catalog.btrim(p_category), ''), 'General');
  v_clean_label TEXT := pg_catalog.btrim(COALESCE(p_label, ''));
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_rep RECORD;
  v_item_count INTEGER := 0;
  v_max_sort INTEGER := 0;
  v_item_key TEXT;
  v_item public.repair_checklist_items;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('technician', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only assigned technicians or staff can add checklist items.'
      USING ERRCODE = '42501';
  END IF;

  IF p_repair_request_id IS NULL OR v_clean_label = '' OR pg_catalog.char_length(v_clean_label) > 200 THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_repair_request_id and p_label (1..200 chars) are required.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_clean_category) > 80 THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_category must be 80 characters or fewer.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'technician' THEN
    SELECT COALESCE(is_verified, FALSE) INTO v_is_verified
    FROM public.technician_profiles
    WHERE profile_id = v_caller_id;

    IF NOT COALESCE(v_is_verified, FALSE) THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot add checklist items.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Canonical B3 lock hierarchy: equipment -> repair_facilities -> repair_requests -> repair_checklist_items
  SELECT equipment_id, facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.'
      USING ERRCODE = '02000';
  END IF;

  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.'
      USING ERRCODE = '42501';
  END IF;

  IF v_rep.status::text = 'REQUESTED' THEN
    RAISE EXCEPTION 'UNAUTHORIZED_PRE_ACCEPTANCE: Accept this job before modifying the inspection checklist.'
      USING ERRCODE = '42501';
  END IF;

  IF v_rep.status::text IN ('CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Checklist items cannot be added when repair status is %.', v_rep.status::text
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id
  FOR UPDATE;

  SELECT pg_catalog.count(*)::integer, COALESCE(pg_catalog.max(sort_order), 0)::integer
  INTO v_item_count, v_max_sort
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id;

  IF v_item_count >= 40 THEN
    RAISE EXCEPTION 'CHECKLIST_LIMIT_EXCEEDED: Maximum 40 checklist items allowed per repair.'
      USING ERRCODE = 'P0001';
  END IF;

  v_item_key := 'custom_' || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');

  INSERT INTO public.repair_checklist_items (
    repair_request_id,
    template_id,
    item_key,
    category,
    label,
    sort_order,
    is_required,
    state,
    notes,
    updated_by,
    updated_at,
    version
  ) VALUES (
    p_repair_request_id,
    NULL,
    v_item_key,
    v_clean_category,
    v_clean_label,
    v_max_sort + 10,
    COALESCE(p_is_required, TRUE),
    'PENDING',
    NULL,
    v_caller_id,
    pg_catalog.now(),
    1
  )
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$$;

ALTER FUNCTION public.add_custom_checklist_item(UUID, TEXT, TEXT, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.add_custom_checklist_item(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_custom_checklist_item(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- 3d. get_repair_checklist(p_repair_request_id)
CREATE OR REPLACE FUNCTION public.get_repair_checklist(
  p_repair_request_id UUID
)
RETURNS SETOF public.repair_checklist_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_rep RECORD;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_repair_request_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_repair_request_id is required.'
      USING ERRCODE = '22000';
  END IF;

  SELECT farmer_id, technician_id
  INTO v_rep
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.'
      USING ERRCODE = '02000';
  END IF;

  IF v_caller_role NOT IN ('admin', 'service_centre')
     AND v_rep.farmer_id IS DISTINCT FROM v_caller_id
     AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Access denied to repair checklist.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id
  ORDER BY sort_order ASC, item_key ASC;
END;
$$;

ALTER FUNCTION public.get_repair_checklist(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_repair_checklist(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_repair_checklist(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. FORWARD-UPDATE public.complete_repair() WITH M4 CHECKLIST COMPLETION GATE
--    (#49 verbatim + B3 facility lock + CHECKLIST_INCOMPLETE guard)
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
  v_lookup_fac UUID;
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

  -- 1. Canonical B3 Lock Hierarchy: equipment -> repair_facilities -> repair_requests -> repair_checklist_items
  SELECT equipment_id, facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests
  WHERE id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.' USING ERRCODE = '02000';
  END IF;

  SELECT * INTO v_eq FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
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

  -- M4 Mandatory Checklist Completion Gate (backward compatible when 0 items attached)
  PERFORM 1
  FROM public.repair_checklist_items rci
  WHERE rci.repair_request_id = p_repair_request_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.repair_checklist_items rci
    WHERE rci.repair_request_id = p_repair_request_id
      AND rci.is_required IS TRUE
      AND rci.state = 'PENDING'
  ) THEN
    RAISE EXCEPTION 'CHECKLIST_INCOMPLETE: Complete all mandatory inspection checklist items before signing off this repair.'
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

  -- 4. Idempotent Permanent Service History Record (triggers M2/M3 alert resolution)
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
-- 5. FORWARD-UPDATE reset_demo_data() WITH M4 CHECKLIST TEARDOWN (#52 + M4)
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

      -- M4 checklist child teardown strictly BEFORE deleting repair_requests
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

-- ------------------------------------------------------------------------------
-- 6. FORWARD-UPDATE delete_user_account() WITH M4 CHECKLIST CLEANUP (#52 + M4)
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
    OR EXISTS (SELECT 1 FROM public.repair_checklist_items WHERE updated_by = v_profile.id)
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

      -- Scrub personal attribution on retained repair checklist items
      UPDATE public.repair_checklist_items
      SET updated_by = NULL
      WHERE updated_by = v_profile.id;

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

      UPDATE public.repair_checklist_items
      SET updated_by = NULL
      WHERE updated_by = v_profile.id;

      DELETE FROM public.repair_checklist_items
      WHERE repair_request_id IN (
        SELECT r.id
        FROM public.repair_requests r
        WHERE r.farmer_id = v_profile.id
           OR r.equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
      );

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
