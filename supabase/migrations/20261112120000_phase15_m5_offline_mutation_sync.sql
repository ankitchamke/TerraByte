-- ==============================================================================
-- TerraByte Phase 15 -- Milestone M5: Offline Mutation Queue & Conflict-Safe Replay
-- Migration: 20261112120000_phase15_m5_offline_mutation_sync.sql (#54)
--
-- Approved Decisions: M5-D1 (Option 1A), M5-D2 (Option 2A), M5-D3 (Option 3A), D7, D8, #36, B3
-- Scope:
--   1. Statement-0 read-only PG17 ownership/privilege preflight (42501 fail-closed).
--   2. Extend public.repair_notes (is_internal BOOLEAN DEFAULT FALSE,
--      chk_repair_notes_text_length 1..1000) & tighten "Repair notes view policy"
--      so internal technician notes remain invisible to farmers (zero ownership change).
--   3. Create public.offline_mutation_receipts (32 -> 33 total RLS-protected tables;
--      OWNER TO postgres, #03 ACL override authenticated SELECT-only, strict RLS).
--   4. Create M5 RPCs (OWNER TO postgres, SECURITY DEFINER SET search_path = ''):
--      - replay_offline_checklist_item(...)
--      - replay_offline_repair_note(...)
--      - prune_old_offline_mutation_receipts(p_retention_days INTEGER DEFAULT 90)
--   5. Forward-update reset_demo_data() & delete_user_account() preserving #53
--      plus child-before-parent cleanup of public.offline_mutation_receipts.
--
-- Immutable Migrations Preserved (Zero edits): #47, #48, #49, #50, #51, #52, #53.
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
    'repair_checklist_items'
  ];
  v_required_tables TEXT[] := ARRAY[
    'equipment',
    'repair_requests',
    'repair_facilities',
    'profiles',
    'repair_notes',
    'repair_timeline',
    'repair_checklist_items',
    'repair_assignment_history',
    'technician_profiles'
  ];
  v_expected_routines TEXT[] := ARRAY[
    'current_profile_id',
    'current_user_role',
    'update_repair_checklist_item',
    'complete_repair',
    'reset_demo_data',
    'delete_user_account'
  ];
  v_found_count INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') THEN
    RAISE EXCEPTION 'M5 Preflight: Required schema public does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth') THEN
    RAISE EXCEPTION 'M5 Preflight: Required schema auth does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    RAISE EXCEPTION 'M5 Preflight: Target role postgres does not exist.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE) INTO v_role_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = v_role;

  IF v_role NOT IN ('postgres', 'supabase_admin') OR (v_role = 'supabase_admin' AND NOT v_role_is_super) THEN
    RAISE EXCEPTION 'M5 Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF pg_catalog.to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'M5 Preflight: Required relation public.% does not exist.', v_tbl
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  SELECT pg_catalog.count(DISTINCT p.proname) INTO v_found_count
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = ANY(v_expected_routines);

  IF v_found_count < pg_catalog.cardinality(v_expected_routines) THEN
    RAISE EXCEPTION 'M5 Preflight: Missing required M1-M4 routines (found % of %).',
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
        RAISE EXCEPTION 'M5 Preflight: Tableowner is %, expected postgres', v_owner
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
        RAISE EXCEPTION 'M5 Preflight: Routine public.% owner is %, expected postgres',
          v_routine.proname, v_routine.routine_owner
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. EXTEND public.repair_notes WITH is_internal & BOUNDED LENGTH (M5-D1 Option 1A)
--    Preserves existing repair_notes table owner (excluded19Tables invariant).
-- ------------------------------------------------------------------------------
ALTER TABLE public.repair_notes
  ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.repair_notes'::regclass
      AND conname = 'chk_repair_notes_text_length'
  ) THEN
    ALTER TABLE public.repair_notes
      ADD CONSTRAINT chk_repair_notes_text_length
      CHECK (pg_catalog.char_length(pg_catalog.btrim(note_text)) BETWEEN 1 AND 1000);
  END IF;
END $$;

DROP POLICY IF EXISTS "Repair notes view policy" ON public.repair_notes;
CREATE POLICY "Repair notes view policy"
  ON public.repair_notes FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.repair_requests r
      WHERE r.id = repair_notes.repair_request_id
        AND (
          public.current_user_role()::text IN ('admin', 'service_centre')
          OR r.technician_id = public.current_profile_id()
          OR (
            NOT repair_notes.is_internal
            AND (
              r.farmer_id = public.current_profile_id()
              OR (
                public.current_user_role() = 'technician'::public.user_role
                AND r.technician_id IS NULL
                AND r.status = 'REQUESTED'::public.repair_status
              )
            )
          )
        )
    )
  );

-- ------------------------------------------------------------------------------
-- 2. CREATE public.offline_mutation_receipts (32 -> 33 Public Tables; M5-D2=2A)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.offline_mutation_receipts (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  client_mutation_id UUID NOT NULL UNIQUE,
  actor_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  repair_request_id UUID NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
  mutation_type TEXT NOT NULL CHECK (
    mutation_type IN ('UPSERT_CHECKLIST_ITEM', 'ADD_REPAIR_NOTE')
  ),
  outcome TEXT NOT NULL CHECK (
    outcome IN ('APPLIED', 'NEEDS_REVIEW', 'REJECTED')
  ),
  conflict_code TEXT CHECK (
    conflict_code IS NULL OR conflict_code IN (
      'CONFLICT_VERSION',
      'CONFLICT_REASSIGNED',
      'CONFLICT_PRE_ACCEPTANCE',
      'CONFLICT_CANCELLED_OR_HOLD',
      'CONFLICT_COMPLETED',
      'CONFLICT_NOT_FOUND'
    )
  ),
  target_record_id UUID,
  result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  server_snapshot JSONB,
  client_recorded_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_offline_receipts_actor_repair
  ON public.offline_mutation_receipts (actor_profile_id, repair_request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_offline_receipts_repair_created
  ON public.offline_mutation_receipts (repair_request_id, created_at DESC);

ALTER TABLE public.offline_mutation_receipts OWNER TO postgres;
REVOKE ALL ON TABLE public.offline_mutation_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.offline_mutation_receipts TO authenticated;
ALTER TABLE public.offline_mutation_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Offline mutation receipts select policy" ON public.offline_mutation_receipts;
CREATE POLICY "Offline mutation receipts select policy"
  ON public.offline_mutation_receipts FOR SELECT
  TO authenticated
  USING (
    actor_profile_id = public.current_profile_id()
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- ------------------------------------------------------------------------------
-- 3. M5 OFFLINE REPLAY & RETENTION RPCs (OWNER TO postgres, SECURITY DEFINER)
-- ------------------------------------------------------------------------------

-- 3a. replay_offline_checklist_item(...)
CREATE OR REPLACE FUNCTION public.replay_offline_checklist_item(
  p_client_mutation_id UUID,
  p_repair_request_id UUID,
  p_item_key TEXT,
  p_state TEXT,
  p_notes TEXT DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL,
  p_client_recorded_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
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
  v_existing_receipt public.offline_mutation_receipts;
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_rep RECORD;
  v_was_assigned BOOLEAN := FALSE;
  v_conflict_code TEXT := NULL;
  v_item public.repair_checklist_items;
  v_server_snapshot JSONB := NULL;
  v_item_json JSONB;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role IS DISTINCT FROM 'technician' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Offline checklist replay is strictly reserved for assigned technicians.'
      USING ERRCODE = '42501';
  END IF;

  IF p_client_mutation_id IS NULL OR p_repair_request_id IS NULL OR v_clean_key = '' THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_client_mutation_id, p_repair_request_id, and p_item_key are required.'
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

  SELECT COALESCE(tp.is_verified, FALSE) INTO v_is_verified
  FROM public.technician_profiles tp
  WHERE tp.profile_id = v_caller_id;

  IF NOT COALESCE(v_is_verified, FALSE) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot replay offline checklist updates.'
      USING ERRCODE = '42501';
  END IF;

  -- Cross-actor / cross-repair / cross-type duplicate UUID collision check (zero foreign leakage)
  SELECT * INTO v_existing_receipt
  FROM public.offline_mutation_receipts
  WHERE client_mutation_id = p_client_mutation_id;

  IF FOUND THEN
    IF v_existing_receipt.actor_profile_id IS DISTINCT FROM v_caller_id
       OR v_existing_receipt.repair_request_id IS DISTINCT FROM p_repair_request_id
       OR v_existing_receipt.mutation_type IS DISTINCT FROM 'UPSERT_CHECKLIST_ITEM' THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier belongs to another actor, repair, or mutation type.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Canonical B3 lock order: equipment -> repair_facilities -> repair_requests -> checklist_items -> receipts
  SELECT r.equipment_id, r.facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests r
  WHERE r.id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.'
      USING ERRCODE = '02000';
  END IF;

  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  v_was_assigned := (v_rep.technician_id = v_caller_id) OR EXISTS (
    SELECT 1
    FROM public.repair_assignment_history h
    WHERE h.repair_request_id = p_repair_request_id
      AND (h.previous_technician_id = v_caller_id OR h.assigned_technician_id = v_caller_id)
  );

  IF NOT COALESCE(v_was_assigned, FALSE) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.'
      USING ERRCODE = '42501';
  END IF;

  -- Step 1 Assignment, #36 REQUESTED lock, hold, and terminal guards run BEFORE DUPLICATE_NOOP reuse
  IF v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    v_conflict_code := 'CONFLICT_REASSIGNED';
  ELSIF v_rep.status::text = 'REQUESTED' THEN
    v_conflict_code := 'CONFLICT_PRE_ACCEPTANCE';
  ELSIF v_rep.status::text IN ('CANCELLATION_REQUESTED', 'CANCELLED') THEN
    v_conflict_code := 'CONFLICT_CANCELLED_OR_HOLD';
  ELSIF v_rep.status::text = 'COMPLETED' THEN
    v_conflict_code := 'CONFLICT_COMPLETED';
  END IF;

  IF v_conflict_code IS NOT NULL THEN
    BEGIN
      INSERT INTO public.offline_mutation_receipts (
        client_mutation_id, actor_profile_id, repair_request_id, mutation_type,
        outcome, conflict_code, server_snapshot, client_recorded_at
      ) VALUES (
        p_client_mutation_id, v_caller_id, p_repair_request_id, 'UPSERT_CHECKLIST_ITEM',
        'NEEDS_REVIEW', v_conflict_code, NULL, p_client_recorded_at
      )
      ON CONFLICT (client_mutation_id) DO NOTHING;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier collision.'
        USING ERRCODE = '42501';
    END;

    RETURN pg_catalog.jsonb_build_object(
      'ok', FALSE,
      'outcome', 'NEEDS_REVIEW',
      'conflict_code', v_conflict_code,
      'client_mutation_id', p_client_mutation_id,
      'server_snapshot', NULL
    );
  END IF;

  -- Step 2: Re-check receipt inside repair lock for idempotent retry (DUPLICATE_NOOP)
  SELECT * INTO v_existing_receipt
  FROM public.offline_mutation_receipts
  WHERE client_mutation_id = p_client_mutation_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_receipt.actor_profile_id IS DISTINCT FROM v_caller_id
       OR v_existing_receipt.repair_request_id IS DISTINCT FROM p_repair_request_id
       OR v_existing_receipt.mutation_type IS DISTINCT FROM 'UPSERT_CHECKLIST_ITEM' THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier belongs to another actor, repair, or mutation type.'
        USING ERRCODE = '42501';
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'ok', v_existing_receipt.outcome = 'APPLIED',
      'outcome', CASE WHEN v_existing_receipt.outcome = 'APPLIED' THEN 'DUPLICATE_NOOP' ELSE v_existing_receipt.outcome END,
      'conflict_code', v_existing_receipt.conflict_code,
      'client_mutation_id', p_client_mutation_id,
      'item', v_existing_receipt.result_payload->'item',
      'server_snapshot', v_existing_receipt.server_snapshot
    );
  END IF;

  -- Step 3: Lock target checklist item row & enforce OCC expected_version
  SELECT * INTO v_item
  FROM public.repair_checklist_items
  WHERE repair_request_id = p_repair_request_id
    AND item_key = v_clean_key
  FOR UPDATE;

  IF NOT FOUND THEN
    BEGIN
      INSERT INTO public.offline_mutation_receipts (
        client_mutation_id, actor_profile_id, repair_request_id, mutation_type,
        outcome, conflict_code, server_snapshot, client_recorded_at
      ) VALUES (
        p_client_mutation_id, v_caller_id, p_repair_request_id, 'UPSERT_CHECKLIST_ITEM',
        'NEEDS_REVIEW', 'CONFLICT_NOT_FOUND', NULL, p_client_recorded_at
      );
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier collision.'
        USING ERRCODE = '42501';
    END;

    RETURN pg_catalog.jsonb_build_object(
      'ok', FALSE,
      'outcome', 'NEEDS_REVIEW',
      'conflict_code', 'CONFLICT_NOT_FOUND',
      'client_mutation_id', p_client_mutation_id,
      'server_snapshot', NULL
    );
  END IF;

  IF p_expected_version IS NOT NULL AND v_item.version IS DISTINCT FROM p_expected_version THEN
    v_server_snapshot := pg_catalog.jsonb_build_object(
      'id', v_item.id,
      'repair_request_id', v_item.repair_request_id,
      'item_key', v_item.item_key,
      'category', v_item.category,
      'label', v_item.label,
      'is_required', v_item.is_required,
      'state', v_item.state,
      'notes', v_item.notes,
      'version', v_item.version,
      'updated_by', v_item.updated_by,
      'updated_at', v_item.updated_at
    );

    BEGIN
      INSERT INTO public.offline_mutation_receipts (
        client_mutation_id, actor_profile_id, repair_request_id, mutation_type,
        outcome, conflict_code, target_record_id, server_snapshot, client_recorded_at
      ) VALUES (
        p_client_mutation_id, v_caller_id, p_repair_request_id, 'UPSERT_CHECKLIST_ITEM',
        'NEEDS_REVIEW', 'CONFLICT_VERSION', v_item.id, v_server_snapshot, p_client_recorded_at
      );
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier collision.'
        USING ERRCODE = '42501';
    END;

    RETURN pg_catalog.jsonb_build_object(
      'ok', FALSE,
      'outcome', 'NEEDS_REVIEW',
      'conflict_code', 'CONFLICT_VERSION',
      'client_mutation_id', p_client_mutation_id,
      'server_snapshot', v_server_snapshot
    );
  END IF;

  -- Step 4: Apply update atomically & persist APPLIED receipt
  UPDATE public.repair_checklist_items
  SET state = p_state,
      notes = v_clean_notes,
      updated_by = v_caller_id,
      updated_at = pg_catalog.now(),
      last_client_mutation_id = p_client_mutation_id,
      version = v_item.version + 1
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  v_item_json := pg_catalog.to_jsonb(v_item);

  BEGIN
    INSERT INTO public.offline_mutation_receipts (
      client_mutation_id, actor_profile_id, repair_request_id, mutation_type,
      outcome, conflict_code, target_record_id, result_payload, client_recorded_at
    ) VALUES (
      p_client_mutation_id, v_caller_id, p_repair_request_id, 'UPSERT_CHECKLIST_ITEM',
      'APPLIED', NULL, v_item.id, pg_catalog.jsonb_build_object('item', v_item_json), p_client_recorded_at
    );
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier collision.'
      USING ERRCODE = '42501';
  END;

  RETURN pg_catalog.jsonb_build_object(
    'ok', TRUE,
    'outcome', 'APPLIED',
    'conflict_code', NULL,
    'client_mutation_id', p_client_mutation_id,
    'item', v_item_json
  );
END;
$$;

ALTER FUNCTION public.replay_offline_checklist_item(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.replay_offline_checklist_item(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replay_offline_checklist_item(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ) TO authenticated;

-- 3b. replay_offline_repair_note(...)
CREATE OR REPLACE FUNCTION public.replay_offline_repair_note(
  p_client_mutation_id UUID,
  p_repair_request_id UUID,
  p_note_text TEXT,
  p_is_internal BOOLEAN DEFAULT FALSE,
  p_client_recorded_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_is_verified BOOLEAN := FALSE;
  v_clean_note TEXT := COALESCE(pg_catalog.btrim(p_note_text), '');
  v_is_internal BOOLEAN := COALESCE(p_is_internal, FALSE);
  v_existing_receipt public.offline_mutation_receipts;
  v_lookup_eq UUID;
  v_lookup_fac UUID;
  v_rep RECORD;
  v_was_assigned BOOLEAN := FALSE;
  v_conflict_code TEXT := NULL;
  v_note public.repair_notes;
  v_note_json JSONB;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role IS DISTINCT FROM 'technician' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Offline note replay is strictly reserved for assigned technicians.'
      USING ERRCODE = '42501';
  END IF;

  IF p_client_mutation_id IS NULL OR p_repair_request_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: p_client_mutation_id and p_repair_request_id are required.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_clean_note) < 1 OR pg_catalog.char_length(v_clean_note) > 1000 THEN
    RAISE EXCEPTION 'INVALID_NOTE_TEXT: Repair note text must be between 1 and 1000 characters.'
      USING ERRCODE = '22000';
  END IF;

  SELECT COALESCE(tp.is_verified, FALSE) INTO v_is_verified
  FROM public.technician_profiles tp
  WHERE tp.profile_id = v_caller_id;

  IF NOT COALESCE(v_is_verified, FALSE) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot replay offline repair notes.'
      USING ERRCODE = '42501';
  END IF;

  -- Cross-actor / cross-repair / cross-type duplicate UUID collision check (zero foreign leakage)
  SELECT * INTO v_existing_receipt
  FROM public.offline_mutation_receipts
  WHERE client_mutation_id = p_client_mutation_id;

  IF FOUND THEN
    IF v_existing_receipt.actor_profile_id IS DISTINCT FROM v_caller_id
       OR v_existing_receipt.repair_request_id IS DISTINCT FROM p_repair_request_id
       OR v_existing_receipt.mutation_type IS DISTINCT FROM 'ADD_REPAIR_NOTE' THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier belongs to another actor, repair, or mutation type.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Canonical B3 lock order: equipment -> repair_facilities -> repair_requests -> repair_notes -> receipts
  SELECT r.equipment_id, r.facility_id
  INTO v_lookup_eq, v_lookup_fac
  FROM public.repair_requests r
  WHERE r.id = p_repair_request_id;

  IF v_lookup_eq IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request does not exist.'
      USING ERRCODE = '02000';
  END IF;

  PERFORM 1 FROM public.equipment WHERE id = v_lookup_eq FOR UPDATE;
  IF v_lookup_fac IS NOT NULL THEN
    PERFORM 1 FROM public.repair_facilities WHERE id = v_lookup_fac FOR UPDATE;
  END IF;
  SELECT * INTO v_rep FROM public.repair_requests WHERE id = p_repair_request_id FOR UPDATE;

  v_was_assigned := (v_rep.technician_id = v_caller_id) OR EXISTS (
    SELECT 1
    FROM public.repair_assignment_history h
    WHERE h.repair_request_id = p_repair_request_id
      AND (h.previous_technician_id = v_caller_id OR h.assigned_technician_id = v_caller_id)
  );

  IF NOT COALESCE(v_was_assigned, FALSE) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not assigned to this repair ticket.'
      USING ERRCODE = '42501';
  END IF;

  -- Step 1 Assignment, #36 REQUESTED lock, hold, and terminal guards run BEFORE DUPLICATE_NOOP reuse
  IF v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    v_conflict_code := 'CONFLICT_REASSIGNED';
  ELSIF v_rep.status::text = 'REQUESTED' THEN
    v_conflict_code := 'CONFLICT_PRE_ACCEPTANCE';
  ELSIF v_rep.status::text IN ('CANCELLATION_REQUESTED', 'CANCELLED') THEN
    v_conflict_code := 'CONFLICT_CANCELLED_OR_HOLD';
  ELSIF v_rep.status::text = 'COMPLETED' THEN
    v_conflict_code := 'CONFLICT_COMPLETED';
  END IF;

  IF v_conflict_code IS NOT NULL THEN
    BEGIN
      INSERT INTO public.offline_mutation_receipts (
        client_mutation_id, actor_profile_id, repair_request_id, mutation_type,
        outcome, conflict_code, server_snapshot, client_recorded_at
      ) VALUES (
        p_client_mutation_id, v_caller_id, p_repair_request_id, 'ADD_REPAIR_NOTE',
        'NEEDS_REVIEW', v_conflict_code, NULL, p_client_recorded_at
      )
      ON CONFLICT (client_mutation_id) DO NOTHING;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier collision.'
        USING ERRCODE = '42501';
    END;

    RETURN pg_catalog.jsonb_build_object(
      'ok', FALSE,
      'outcome', 'NEEDS_REVIEW',
      'conflict_code', v_conflict_code,
      'client_mutation_id', p_client_mutation_id,
      'server_snapshot', NULL
    );
  END IF;

  -- Step 2: Re-check receipt inside repair lock for idempotent retry (DUPLICATE_NOOP)
  SELECT * INTO v_existing_receipt
  FROM public.offline_mutation_receipts
  WHERE client_mutation_id = p_client_mutation_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_receipt.actor_profile_id IS DISTINCT FROM v_caller_id
       OR v_existing_receipt.repair_request_id IS DISTINCT FROM p_repair_request_id
       OR v_existing_receipt.mutation_type IS DISTINCT FROM 'ADD_REPAIR_NOTE' THEN
      RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier belongs to another actor, repair, or mutation type.'
        USING ERRCODE = '42501';
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'ok', v_existing_receipt.outcome = 'APPLIED',
      'outcome', CASE WHEN v_existing_receipt.outcome = 'APPLIED' THEN 'DUPLICATE_NOOP' ELSE v_existing_receipt.outcome END,
      'conflict_code', v_existing_receipt.conflict_code,
      'client_mutation_id', p_client_mutation_id,
      'note', v_existing_receipt.result_payload->'note',
      'server_snapshot', v_existing_receipt.server_snapshot
    );
  END IF;

  -- Step 3: Insert repair note & selective repair_timeline broadcast
  INSERT INTO public.repair_notes (
    repair_request_id, author_id, note_text, is_internal
  ) VALUES (
    p_repair_request_id, v_caller_id, v_clean_note, v_is_internal
  )
  RETURNING * INTO v_note;

  IF NOT v_is_internal THEN
    INSERT INTO public.repair_timeline (
      repair_request_id, status, note, created_by_role, created_by_id
    ) VALUES (
      p_repair_request_id, 'NOTE', v_clean_note, v_caller_role, v_caller_id
    );
  END IF;

  v_note_json := pg_catalog.jsonb_build_object(
    'id', v_note.id,
    'repair_request_id', v_note.repair_request_id,
    'author_id', v_note.author_id,
    'note_text', v_note.note_text,
    'is_internal', v_note.is_internal,
    'created_at', v_note.created_at
  );

  BEGIN
    INSERT INTO public.offline_mutation_receipts (
      client_mutation_id, actor_profile_id, repair_request_id, mutation_type,
      outcome, conflict_code, target_record_id, result_payload, client_recorded_at
    ) VALUES (
      p_client_mutation_id, v_caller_id, p_repair_request_id, 'ADD_REPAIR_NOTE',
      'APPLIED', NULL, v_note.id, pg_catalog.jsonb_build_object('note', v_note_json), p_client_recorded_at
    );
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier collision.'
      USING ERRCODE = '42501';
  END;

  RETURN pg_catalog.jsonb_build_object(
    'ok', TRUE,
    'outcome', 'APPLIED',
    'conflict_code', NULL,
    'client_mutation_id', p_client_mutation_id,
    'note', v_note_json
  );
END;
$$;

ALTER FUNCTION public.replay_offline_repair_note(UUID, UUID, TEXT, BOOLEAN, TIMESTAMPTZ) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.replay_offline_repair_note(UUID, UUID, TEXT, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replay_offline_repair_note(UUID, UUID, TEXT, BOOLEAN, TIMESTAMPTZ) TO authenticated;

-- 3c. prune_old_offline_mutation_receipts(p_retention_days INTEGER DEFAULT 90)
CREATE OR REPLACE FUNCTION public.prune_old_offline_mutation_receipts(
  p_retention_days INTEGER DEFAULT 90
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_cutoff TIMESTAMPTZ;
  v_deleted INT := 0;
  v_remaining INT := 0;
BEGIN
  IF NOT (v_caller_id IS NULL AND CURRENT_USER = 'postgres') THEN
    IF v_caller_id IS NULL OR v_caller_role NOT IN ('admin', 'service_centre') THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Only administrators can prune offline mutation receipts.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_retention_days IS NULL OR p_retention_days < 90 OR p_retention_days > 3650 THEN
    RAISE EXCEPTION 'INVALID_RETENTION_DAYS: Retention period must be between 90 and 3650 days.'
      USING ERRCODE = '22000';
  END IF;

  v_cutoff := pg_catalog.now() - pg_catalog.make_interval(days => p_retention_days);

  WITH eligible AS (
    SELECT omr.id
    FROM public.offline_mutation_receipts omr
    JOIN public.repair_requests r ON r.id = omr.repair_request_id
    WHERE r.status::text IN ('COMPLETED', 'CANCELLED')
      AND COALESCE(r.status_since, r.updated_at, r.created_at) <= v_cutoff
    ORDER BY omr.created_at ASC
    LIMIT 500
    FOR UPDATE OF omr SKIP LOCKED
  ),
  deleted AS (
    DELETE FROM public.offline_mutation_receipts omr
    USING eligible e
    WHERE omr.id = e.id
    RETURNING omr.id
  )
  SELECT pg_catalog.count(*)::int INTO v_deleted FROM deleted;

  SELECT pg_catalog.count(*)::int INTO v_remaining
  FROM public.offline_mutation_receipts omr
  JOIN public.repair_requests r ON r.id = omr.repair_request_id
  WHERE r.status::text IN ('COMPLETED', 'CANCELLED')
    AND COALESCE(r.status_since, r.updated_at, r.created_at) <= v_cutoff;

  RETURN pg_catalog.jsonb_build_object(
    'deleted_count', v_deleted,
    'remaining_eligible_count', v_remaining,
    'retention_days', p_retention_days,
    'batch_limit', 500
  );
END;
$$;

ALTER FUNCTION public.prune_old_offline_mutation_receipts(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prune_old_offline_mutation_receipts(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prune_old_offline_mutation_receipts(INTEGER) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. FORWARD-UPDATE reset_demo_data() WITH M5 RECEIPT TEARDOWN (#53 + M5)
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

    -- M5 child teardown strictly scoped to demo actors and demo repairs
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
-- 5. FORWARD-UPDATE delete_user_account() WITH M5 RECEIPT CLEANUP (#53 + M5)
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

    -- Ephemeral offline mutation receipts are purged cleanly on both deletion paths
    DELETE FROM public.offline_mutation_receipts WHERE actor_profile_id = v_profile.id;

    IF v_has_restrictive_dependencies THEN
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
      DELETE FROM public.offline_mutation_receipts
      WHERE repair_request_id IN (
        SELECT r.id
        FROM public.repair_requests r
        WHERE r.farmer_id = v_profile.id
           OR r.equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
      );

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
