-- ==============================================================================
-- TerraByte Phase 15 -- Milestone M2: Preventive Maintenance Intelligence & Vidarbha Calendar
-- Migration: 20261111120000_phase15_m2_preventive_intelligence.sql (#51)
--
-- Scope (Approved Decisions M2-D1=1A, M2-D2=2A, M2-D3=3A; D2-D5, Gaps 7-8):
--   1. Statement-0 read-only PG17 ownership/privilege preflight (42501 fail-closed).
--   2. Extend public.equipment with maintenance_profile ('AUTO' | 'THRESHER'),
--      expand column UPDATE grant & guard_equipment_mutation() v_profile_changed
--      without altering PostgreSQL equipment_type enum (D4).
--   3. Create 4 new M2 tables (bringing total public tables from 25 to 29):
--      - public.preventive_maintenance_rules (is_active DEFAULT false + CHECK)
--      - public.vidarbha_crop_advisories (is_active DEFAULT false + CHECK)
--      - public.external_maintenance_logs (created strictly BEFORE alert states)
--      - public.preventive_alert_states ('TRACKING' carryover + lifecycle states)
--      Zero pre-seeded unverified rule/advisory rows (M2-D1 Option 1A).
--   4. M2 RPCs & Triggers (OWNER TO postgres, SECURITY DEFINER SET search_path = ''):
--      - resolve_maintenance_profile(equipment_type, TEXT)
--      - evaluate_equipment_maintenance_alerts(UUID DEFAULT NULL)
--      - snooze_preventive_alert(UUID, INTEGER DEFAULT 7, TEXT DEFAULT NULL)
--      - record_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID DEFAULT NULL, TEXT DEFAULT NULL)
--      - get_equipment_vidarbha_advisories(UUID, DATE DEFAULT CURRENT_DATE)
--      - fn_resolve_preventive_alerts_on_service_history() (dynamic M3 hook per M2-D3)
--   5. Forward continuity updates preserving 100% of #47, #48, #49 & #50:
--      - admin_moderate_equipment_hours() (M2-D2 'TRACKING' pre-baseline carryover)
--      - reset_demo_data() (#50 M1-MED-02 + M2 demo teardown & maintenance_profile='AUTO')
--      - delete_user_account() (#48 M1-HIGH-01 + #50 M1-MED-03 + M2 child teardown)
--
-- Immutable Migrations Preserved (Zero modifications):
--   - #47: 20261110000000_phase15_m1_hours_lifecycle_auth.sql
--   - #48: 20261110120000_phase15_m1_high01_facility_owner_deletion.sql
--   - #49: 20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql
--   - #50: 20261111000000_phase15_m1_med_cleanup.sql
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. STATEMENT-0 READ-ONLY PG17 PREFLIGHT CHECK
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
    'equipment_hour_corrections'
  ];
  v_required_tables TEXT[] := ARRAY[
    'equipment',
    'service_history',
    'profiles',
    'repair_requests',
    'notifications',
    'equipment_hour_logs',
    'equipment_hour_corrections'
  ];
  v_expected_routines TEXT[] := ARRAY[
    'guard_equipment_mutation',
    'admin_moderate_equipment_hours',
    'record_equipment_hours',
    'review_equipment_hour_correction',
    'reset_demo_data',
    'delete_user_account'
  ];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'public') THEN
    RAISE EXCEPTION 'M2 Preflight: Required schema public does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'auth') THEN
    RAISE EXCEPTION 'M2 Preflight: Required schema auth does not exist.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    RAISE EXCEPTION 'M2 Preflight: Target role postgres does not exist.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE) INTO v_role_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = v_role;

  IF v_role NOT IN ('postgres', 'supabase_admin') OR (v_role = 'supabase_admin' AND NOT v_role_is_super) THEN
    RAISE EXCEPTION 'M2 Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_tbl IN ARRAY v_required_tables LOOP
    IF pg_catalog.to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'M2 Preflight: Required relation public.% does not exist.', v_tbl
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
    IF v_routine.routine_owner <> 'postgres' AND v_role <> 'supabase_admin' THEN
      RAISE EXCEPTION 'M2 Preflight: Routine public.% owner is %, expected postgres',
        v_routine.proname, v_routine.routine_owner
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  FOR v_owner IN
    SELECT tableowner
    FROM pg_catalog.pg_tables
    WHERE schemaname = 'public'
      AND (tablename = ANY(v_aligned_tables) OR tablename = ANY(v_required_tables))
  LOOP
    IF v_owner <> 'postgres' AND v_role <> 'supabase_admin' THEN
      RAISE EXCEPTION 'M2 Preflight: Tableowner is %, expected postgres', v_owner
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 1. EXTEND public.equipment WITH M2 maintenance_profile & GUARD EXPANSION (D4)
-- ------------------------------------------------------------------------------
ALTER TABLE public.equipment
  ADD COLUMN IF NOT EXISTS maintenance_profile TEXT NOT NULL DEFAULT 'AUTO';

ALTER TABLE public.equipment
  DROP CONSTRAINT IF EXISTS equipment_maintenance_profile_check,
  ADD CONSTRAINT equipment_maintenance_profile_check
    CHECK (maintenance_profile IN ('AUTO', 'THRESHER'));

GRANT UPDATE (maintenance_profile) ON TABLE public.equipment TO authenticated;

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
REVOKE ALL ON FUNCTION public.guard_equipment_mutation() FROM PUBLIC, anon;

-- ------------------------------------------------------------------------------
-- 2. CREATE M2 TABLES (STRICT DDL ORDERING + #03 pg_default_acl OVERRIDE)
-- ------------------------------------------------------------------------------

-- 2a. public.preventive_maintenance_rules (is_active DEFAULT false; D2, D4, S18)
CREATE TABLE IF NOT EXISTS public.preventive_maintenance_rules (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  rule_code TEXT UNIQUE NOT NULL,
  maintenance_profile TEXT NOT NULL CHECK (maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher')),
  i18n_key TEXT NOT NULL,
  title_en TEXT NOT NULL,
  action_summary_en TEXT NOT NULL,
  interval_hours INTEGER CHECK (interval_hours IS NULL OR interval_hours > 0),
  max_days_fallback INTEGER CHECK (max_days_fallback IS NULL OR max_days_fallback > 0),
  due_soon_hours INTEGER CHECK (due_soon_hours IS NULL OR due_soon_hours >= 0),
  due_soon_days INTEGER CHECK (due_soon_days IS NULL OR due_soon_days >= 0),
  overdue_grace_hours INTEGER CHECK (overdue_grace_hours IS NULL OR overdue_grace_hours >= 0),
  overdue_grace_days INTEGER CHECK (overdue_grace_days IS NULL OR overdue_grace_days >= 0),
  season_affinity TEXT CHECK (season_affinity IS NULL OR season_affinity IN ('PRE_KHARIF', 'MID_SEASON', 'HARVEST_PRE_RABI', 'ALL_SEASON')),
  source_reference TEXT NOT NULL,
  source_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_rule_has_metric CHECK (interval_hours IS NOT NULL OR max_days_fallback IS NOT NULL),
  CONSTRAINT chk_hour_thresholds_paired CHECK (
    ((interval_hours IS NULL) = (due_soon_hours IS NULL))
    AND ((interval_hours IS NULL) = (overdue_grace_hours IS NULL))
    AND (due_soon_hours IS NULL OR due_soon_hours < interval_hours)
  ),
  CONSTRAINT chk_day_thresholds_paired CHECK (
    ((max_days_fallback IS NULL) = (due_soon_days IS NULL))
    AND ((max_days_fallback IS NULL) = (overdue_grace_days IS NULL))
    AND (due_soon_days IS NULL OR due_soon_days < max_days_fallback)
  ),
  CONSTRAINT chk_rule_verified_before_activation CHECK (NOT is_active OR source_verified = TRUE)
);

ALTER TABLE public.preventive_maintenance_rules OWNER TO postgres;
REVOKE ALL ON TABLE public.preventive_maintenance_rules FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.preventive_maintenance_rules TO authenticated;
ALTER TABLE public.preventive_maintenance_rules ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_pm_rules_profile_active
  ON public.preventive_maintenance_rules(maintenance_profile, sort_order)
  WHERE is_active = TRUE;

DROP POLICY IF EXISTS "Preventive rules view policy" ON public.preventive_maintenance_rules;
CREATE POLICY "Preventive rules view policy"
  ON public.preventive_maintenance_rules FOR SELECT
  TO authenticated
  USING (
    is_active = TRUE
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- 2b. public.vidarbha_crop_advisories (is_active DEFAULT false; D3, S18)
CREATE TABLE IF NOT EXISTS public.vidarbha_crop_advisories (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  advisory_code TEXT UNIQUE NOT NULL,
  season_window TEXT NOT NULL CHECK (season_window IN ('PRE_KHARIF', 'MID_SEASON', 'HARVEST_PRE_RABI')),
  start_month SMALLINT NOT NULL CHECK (start_month BETWEEN 1 AND 12),
  end_month SMALLINT NOT NULL CHECK (end_month BETWEEN 1 AND 12),
  core_peak_month SMALLINT CHECK (core_peak_month IS NULL OR core_peak_month BETWEEN 1 AND 12),
  maintenance_profile TEXT NOT NULL CHECK (maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher')),
  applicable_crops TEXT[] NOT NULL DEFAULT '{ALL}'::TEXT[],
  i18n_key TEXT NOT NULL,
  title_en TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 10,
  agronomic_reference TEXT NOT NULL,
  agronomic_validated BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_advisory_window_months CHECK (
    (season_window = 'PRE_KHARIF' AND start_month = 5 AND end_month = 6)
    OR (season_window = 'MID_SEASON' AND start_month = 7 AND end_month = 9 AND core_peak_month = 8)
    OR (season_window = 'HARVEST_PRE_RABI' AND start_month = 10 AND end_month = 11)
  ),
  CONSTRAINT chk_advisory_validated_before_activation CHECK (NOT is_active OR agronomic_validated = TRUE)
);

ALTER TABLE public.vidarbha_crop_advisories OWNER TO postgres;
REVOKE ALL ON TABLE public.vidarbha_crop_advisories FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.vidarbha_crop_advisories TO authenticated;
ALTER TABLE public.vidarbha_crop_advisories ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_vidarbha_adv_window_profile
  ON public.vidarbha_crop_advisories(season_window, maintenance_profile, priority)
  WHERE is_active = TRUE;

DROP POLICY IF EXISTS "Vidarbha advisories view policy" ON public.vidarbha_crop_advisories;
CREATE POLICY "Vidarbha advisories view policy"
  ON public.vidarbha_crop_advisories FOR SELECT
  TO authenticated
  USING (
    is_active = TRUE
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- 2c. public.external_maintenance_logs (MUST precede preventive_alert_states; Gap 8)
CREATE TABLE IF NOT EXISTS public.external_maintenance_logs (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE,
  farmer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rule_id UUID REFERENCES public.preventive_maintenance_rules(id) ON DELETE SET NULL,
  service_date DATE NOT NULL CHECK (service_date <= CURRENT_DATE),
  meter_hours_at_service INTEGER NOT NULL CHECK (meter_hours_at_service >= 0 AND meter_hours_at_service <= 100000),
  meter_sync_status TEXT NOT NULL CHECK (
    meter_sync_status IN (
      'ADVANCED_CURRENT_METER',
      'MATCHED_CURRENT_METER',
      'HISTORICAL_RETAINED_BELOW_CURRENT',
      'HISTORICAL_CONFLICT_RETAINED'
    )
  ),
  work_summary TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(work_summary)) BETWEEN 5 AND 500),
  provider_note TEXT CHECK (provider_note IS NULL OR pg_catalog.char_length(pg_catalog.btrim(provider_note)) <= 500),
  verification_status TEXT NOT NULL DEFAULT 'FARMER_REPORTED_UNVERIFIED' CHECK (
    verification_status = 'FARMER_REPORTED_UNVERIFIED'
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.external_maintenance_logs OWNER TO postgres;
REVOKE ALL ON TABLE public.external_maintenance_logs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.external_maintenance_logs TO authenticated;
ALTER TABLE public.external_maintenance_logs ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_external_maintenance_eq_chronology
  ON public.external_maintenance_logs(equipment_id, service_date DESC, meter_hours_at_service DESC);

DROP POLICY IF EXISTS "External maintenance logs view policy" ON public.external_maintenance_logs;
CREATE POLICY "External maintenance logs view policy"
  ON public.external_maintenance_logs FOR SELECT
  TO authenticated
  USING (
    farmer_id = public.current_profile_id()
    OR EXISTS (
      SELECT 1 FROM public.equipment e
      WHERE e.id = external_maintenance_logs.equipment_id
        AND e.farmer_id = public.current_profile_id()
    )
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- Immutability guard on external_maintenance_logs
CREATE OR REPLACE FUNCTION public.guard_external_maintenance_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_td TEXT := pg_catalog.current_setting('terrabyte.allow_governed_teardown', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF CURRENT_USER <> 'postgres' OR v_td IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_EXTERNAL_LOG_DELETE: External maintenance logs are immutable.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE': block all direct tampering
  RAISE EXCEPTION 'FORBIDDEN_EXTERNAL_LOG_UPDATE: External maintenance logs are append-only.'
    USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.guard_external_maintenance_logs_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_external_maintenance_logs_mutation() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_external_maintenance_logs_mutation ON public.external_maintenance_logs;
CREATE TRIGGER trg_guard_external_maintenance_logs_mutation
BEFORE UPDATE OR DELETE ON public.external_maintenance_logs
FOR EACH ROW EXECUTE FUNCTION public.guard_external_maintenance_logs_mutation();

-- 2d. public.preventive_alert_states (includes 'TRACKING' internal state per M2-D2 Option 2A)
CREATE TABLE IF NOT EXISTS public.preventive_alert_states (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE,
  farmer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rule_id UUID NOT NULL REFERENCES public.preventive_maintenance_rules(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (
    status IN (
      'TRACKING',
      'DUE_SOON',
      'DUE',
      'OVERDUE',
      'SNOOZED',
      'RESOLVED_TERRABYTE',
      'RESOLVED_EXTERNAL'
    )
  ),
  cycle_anchor_hours INTEGER NOT NULL CHECK (cycle_anchor_hours >= 0 AND cycle_anchor_hours <= 100000),
  carried_elapsed_hours INTEGER NOT NULL DEFAULT 0 CHECK (carried_elapsed_hours >= 0 AND carried_elapsed_hours <= 100000),
  cycle_anchor_date DATE NOT NULL,
  anchor_source TEXT NOT NULL DEFAULT 'EQUIPMENT_BASELINE' CHECK (
    anchor_source IN ('TERRABYTE_VERIFIED', 'EXTERNAL_REPORTED', 'EQUIPMENT_BASELINE')
  ),
  anchor_service_history_id UUID REFERENCES public.service_history(id) ON DELETE SET NULL,
  anchor_external_log_id UUID REFERENCES public.external_maintenance_logs(id) ON DELETE SET NULL,
  target_hours INTEGER CHECK (target_hours IS NULL OR target_hours >= 0),
  target_date DATE,
  snoozed_until TIMESTAMPTZ,
  snooze_note TEXT,
  linked_repair_request_id UUID REFERENCES public.repair_requests(id) ON DELETE SET NULL,
  last_notified_severity TEXT CHECK (
    last_notified_severity IS NULL OR last_notified_severity IN ('DUE_SOON', 'DUE', 'OVERDUE')
  ),
  last_evaluated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.preventive_alert_states OWNER TO postgres;
REVOKE ALL ON TABLE public.preventive_alert_states FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.preventive_alert_states TO authenticated;
ALTER TABLE public.preventive_alert_states ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_preventive_alert
  ON public.preventive_alert_states(equipment_id, rule_id)
  WHERE status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED');

CREATE INDEX IF NOT EXISTS idx_preventive_alerts_eq_status
  ON public.preventive_alert_states(equipment_id, status);

CREATE INDEX IF NOT EXISTS idx_preventive_alerts_farmer_status
  ON public.preventive_alert_states(farmer_id, status);

DROP POLICY IF EXISTS "Preventive alerts view policy" ON public.preventive_alert_states;
CREATE POLICY "Preventive alerts view policy"
  ON public.preventive_alert_states FOR SELECT
  TO authenticated
  USING (
    farmer_id = public.current_profile_id()
    OR EXISTS (
      SELECT 1 FROM public.equipment e
      WHERE e.id = preventive_alert_states.equipment_id
        AND e.farmer_id = public.current_profile_id()
    )
    OR public.current_user_role()::text IN ('admin', 'service_centre')
  );

-- ------------------------------------------------------------------------------
-- 3. M2 FUNCTIONS, TRIGGERS & RPC CONTRACTS (OWNER TO postgres, search_path='')
-- ------------------------------------------------------------------------------

-- 3a. resolve_maintenance_profile() (D4)
CREATE OR REPLACE FUNCTION public.resolve_maintenance_profile(
  p_equipment_type public.equipment_type,
  p_maintenance_profile TEXT DEFAULT 'AUTO'
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN COALESCE(p_maintenance_profile, 'AUTO') = 'THRESHER' THEN 'Thresher'
    ELSE p_equipment_type::text
  END;
$$;

ALTER FUNCTION public.resolve_maintenance_profile(public.equipment_type, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_maintenance_profile(public.equipment_type, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_maintenance_profile(public.equipment_type, TEXT) TO authenticated, service_role;

-- 3b. evaluate_equipment_maintenance_alerts() (D5, Gap 7, Non-destructive Snooze, Dedup)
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

  -- Canonical lock order: public.equipment ASC FOR UPDATE
  FOR v_eq IN
    SELECT e.id, e.farmer_id, e.type, e.make, e.model, e.maintenance_profile,
           e.operating_hours, e.baseline_hours, e.baseline_established_at
    FROM public.equipment e
    WHERE (p_equipment_id IS NOT NULL AND e.id = p_equipment_id)
       OR (p_equipment_id IS NULL AND (
            v_is_internal
            OR v_caller_role IN ('admin', 'service_centre')
            OR e.farmer_id = v_caller_id
          ))
    ORDER BY e.id ASC
    FOR UPDATE
  LOOP
    v_evaluated_machines := v_evaluated_machines + 1;
    v_resolved_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);

    -- Lock any open alert rows for this machine deterministically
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

      -- 1. If currently SNOOZED and snooze window not yet expired, hold silently
      IF FOUND AND v_existing.status = 'SNOOZED'
         AND v_existing.snoozed_until IS NOT NULL
         AND v_existing.snoozed_until > v_now THEN
        UPDATE public.preventive_alert_states
        SET last_evaluated_at = v_now,
            updated_at = v_now
        WHERE id = v_existing.id;
        CONTINUE;
      END IF;

      -- 2. If SNOOZED has expired, clear snooze metadata before live severity evaluation
      IF FOUND AND v_existing.status = 'SNOOZED' THEN
        v_snoozed_resumed := v_snoozed_resumed + 1;
        UPDATE public.preventive_alert_states
        SET snoozed_until = NULL,
            snooze_note = NULL,
            updated_at = v_now
        WHERE id = v_existing.id;
      END IF;

      -- 3. Determine effective anchor and carried progress
      IF v_existing.id IS NOT NULL THEN
        v_anchor_hours := v_existing.cycle_anchor_hours;
        v_anchor_date := v_existing.cycle_anchor_date;
        v_anchor_source := v_existing.anchor_source;
        v_anchor_sh_id := v_existing.anchor_service_history_id;
        v_anchor_ext_id := v_existing.anchor_external_log_id;
        v_carried := v_existing.carried_elapsed_hours;
      ELSE
        -- Check latest resolved anchor first; fallback conservatively to equipment.baseline_*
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

      -- Pick highest triggered severity
      v_new_sev := CASE
        WHEN v_hour_sev = 'OVERDUE' OR v_day_sev = 'OVERDUE' THEN 'OVERDUE'
        WHEN v_hour_sev = 'DUE' OR v_day_sev = 'DUE' THEN 'DUE'
        WHEN v_hour_sev = 'DUE_SOON' OR v_day_sev = 'DUE_SOON' THEN 'DUE_SOON'
        ELSE NULL
      END;

      IF v_new_sev IS NULL THEN
        -- Below threshold: keep 'TRACKING' only if carried_elapsed_hours > 0; otherwise prune stale alert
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
        -- Snooze expired: notify at most once if DUE/OVERDUE or escalated above prior notification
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

-- 3c. snooze_preventive_alert() (D5: 1..30 days, non-destructive)
CREATE OR REPLACE FUNCTION public.snooze_preventive_alert(
  p_alert_id UUID,
  p_snooze_days INTEGER DEFAULT 7,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_alert RECORD;
  v_until TIMESTAMPTZ;
  v_clean_reason TEXT := NULLIF(pg_catalog.btrim(p_reason), '');
BEGIN
  IF v_caller_id IS NULL OR v_caller_role <> 'farmer' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the owning farmer can snooze preventive maintenance alerts.'
      USING ERRCODE = '42501';
  END IF;

  IF p_alert_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Alert ID is required.' USING ERRCODE = '22000';
  END IF;

  IF p_snooze_days IS NULL OR p_snooze_days < 1 OR p_snooze_days > 30 THEN
    RAISE EXCEPTION 'INVALID_SNOOZE_DURATION: Snooze duration must be between 1 and 30 days.'
      USING ERRCODE = '22000';
  END IF;

  SELECT pas.*
  INTO v_alert
  FROM public.preventive_alert_states pas
  WHERE pas.id = p_alert_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Preventive alert not found.' USING ERRCODE = '02000';
  END IF;

  IF v_alert.farmer_id IS DISTINCT FROM v_caller_id
     AND NOT EXISTS (
       SELECT 1 FROM public.equipment e
       WHERE e.id = v_alert.equipment_id AND e.farmer_id = v_caller_id
     ) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You do not own this preventive alert.' USING ERRCODE = '42501';
  END IF;

  IF v_alert.status NOT IN ('DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED') THEN
    RAISE EXCEPTION 'INVALID_ALERT_STATE: Only active alerts can be snoozed (status: %).', v_alert.status
      USING ERRCODE = 'P0001';
  END IF;

  v_until := pg_catalog.now() + pg_catalog.make_interval(days => p_snooze_days);

  UPDATE public.preventive_alert_states
  SET status = 'SNOOZED',
      snoozed_until = v_until,
      snooze_note = v_clean_reason,
      updated_at = pg_catalog.now()
  WHERE id = p_alert_id;

  RETURN pg_catalog.jsonb_build_object(
    'alert_id', p_alert_id,
    'status', 'SNOOZED',
    'snoozed_until', v_until
  );
END;
$$;

ALTER FUNCTION public.snooze_preventive_alert(UUID, INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.snooze_preventive_alert(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.snooze_preventive_alert(UUID, INTEGER, TEXT) TO authenticated;

-- 3d. record_external_maintenance() (Gap 8 chronology & backdating protection)
CREATE OR REPLACE FUNCTION public.record_external_maintenance(
  p_equipment_id UUID,
  p_service_date DATE,
  p_meter_hours INTEGER,
  p_work_summary TEXT,
  p_rule_id UUID DEFAULT NULL,
  p_provider_note TEXT DEFAULT NULL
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
  v_rule RECORD;
  v_resolved_profile TEXT;
  v_clean_summary TEXT := pg_catalog.btrim(COALESCE(p_work_summary, ''));
  v_clean_note TEXT := NULLIF(pg_catalog.btrim(p_provider_note), '');
  v_sync_status TEXT;
  v_meter_sync_skipped BOOLEAN := FALSE;
  v_ext_id UUID;
  v_prev_op TEXT;
  v_min_service_date DATE;
  v_latest_anchor RECORD;
  v_is_newer_anchor BOOLEAN := FALSE;
  v_rule_reset BOOLEAN := FALSE;
  v_open_alert RECORD;
BEGIN
  IF v_caller_id IS NULL OR v_caller_role <> 'farmer' THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the owning farmer can log external maintenance.'
      USING ERRCODE = '42501';
  END IF;

  IF p_equipment_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Equipment ID is required.' USING ERRCODE = '22000';
  END IF;

  IF p_meter_hours IS NULL OR p_meter_hours < 0 OR p_meter_hours > 100000 THEN
    RAISE EXCEPTION 'INVALID_HOURS: Meter hours must be between 0 and 100000.'
      USING ERRCODE = '22000';
  END IF;

  IF pg_catalog.char_length(v_clean_summary) < 5 OR pg_catalog.char_length(v_clean_summary) > 500 THEN
    RAISE EXCEPTION 'INVALID_WORK_SUMMARY: Work summary must be between 5 and 500 characters.'
      USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Order Step 1: public.equipment FOR UPDATE
  SELECT e.id, e.farmer_id, e.type, e.maintenance_profile, e.operating_hours,
         e.baseline_established_at, e.year, e.created_at
  INTO v_eq
  FROM public.equipment e
  WHERE e.id = p_equipment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF v_eq.farmer_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the owning farmer can log external maintenance.'
      USING ERRCODE = '42501';
  END IF;

  v_min_service_date := LEAST(
    v_eq.created_at::date,
    COALESCE(v_eq.baseline_established_at, v_eq.created_at::date),
    pg_catalog.make_date(v_eq.year, 1, 1)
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

  -- Chronology classification & meter sync rules
  IF p_service_date = CURRENT_DATE THEN
    IF p_meter_hours < v_eq.operating_hours THEN
      RAISE EXCEPTION 'DECREASE_REQUIRES_ADMIN_CORRECTION: Same-day meter (%) cannot be lower than current meter (%).',
        p_meter_hours, v_eq.operating_hours
        USING ERRCODE = 'P0001';
    ELSIF p_meter_hours = v_eq.operating_hours THEN
      v_sync_status := 'MATCHED_CURRENT_METER';
    ELSE
      v_sync_status := 'ADVANCED_CURRENT_METER';
    END IF;
  ELSE
    -- Back-dated historical record (p_service_date < CURRENT_DATE): NEVER mutates equipment.operating_hours
    IF p_meter_hours <= v_eq.operating_hours THEN
      v_sync_status := 'HISTORICAL_RETAINED_BELOW_CURRENT';
    ELSE
      v_sync_status := 'HISTORICAL_CONFLICT_RETAINED';
      v_meter_sync_skipped := TRUE;
    END IF;
  END IF;

  INSERT INTO public.external_maintenance_logs (
    equipment_id, farmer_id, rule_id, service_date, meter_hours_at_service,
    meter_sync_status, work_summary, provider_note, verification_status
  ) VALUES (
    p_equipment_id, v_caller_id, p_rule_id, p_service_date, p_meter_hours,
    v_sync_status, v_clean_summary, v_clean_note, 'FARMER_REPORTED_UNVERIFIED'
  ) RETURNING id INTO v_ext_id;

  IF v_sync_status = 'ADVANCED_CURRENT_METER' THEN
    INSERT INTO public.equipment_hour_logs (
      equipment_id, previous_hours, recorded_hours, entry_type,
      submitted_by, submitted_by_role, notes
    ) VALUES (
      p_equipment_id, v_eq.operating_hours, p_meter_hours, 'EXTERNAL_MAINTENANCE_REPORT',
      v_caller_id, 'farmer', v_clean_summary
    );

    v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
    BEGIN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'hour_log', true);
      UPDATE public.equipment
      SET operating_hours = p_meter_hours,
          hours_updated_at = pg_catalog.now(),
          hours_updated_by = v_caller_id,
          last_meter_source = 'EXTERNAL_MAINTENANCE_REPORT',
          updated_at = pg_catalog.now()
      WHERE id = p_equipment_id;
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
      RAISE;
    END;
  END IF;

  -- Chronology-protected rule cycle reset when p_rule_id specified
  IF p_rule_id IS NOT NULL AND v_sync_status <> 'HISTORICAL_CONFLICT_RETAINED' THEN
    SELECT pas.cycle_anchor_date, pas.cycle_anchor_hours
    INTO v_latest_anchor
    FROM public.preventive_alert_states pas
    WHERE pas.equipment_id = p_equipment_id
      AND pas.rule_id = p_rule_id
      AND pas.anchor_source IN ('TERRABYTE_VERIFIED', 'EXTERNAL_REPORTED')
    ORDER BY pas.cycle_anchor_date DESC, pas.cycle_anchor_hours DESC, pas.updated_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
      v_is_newer_anchor := TRUE;
    ELSIF p_service_date > v_latest_anchor.cycle_anchor_date
          OR (p_service_date = v_latest_anchor.cycle_anchor_date AND p_meter_hours >= v_latest_anchor.cycle_anchor_hours) THEN
      v_is_newer_anchor := TRUE;
    ELSE
      v_is_newer_anchor := FALSE;
    END IF;

    IF v_is_newer_anchor THEN
      v_rule_reset := TRUE;
      SELECT * INTO v_open_alert
      FROM public.preventive_alert_states pas
      WHERE pas.equipment_id = p_equipment_id
        AND pas.rule_id = p_rule_id
        AND pas.status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
      FOR UPDATE;

      IF FOUND THEN
        UPDATE public.preventive_alert_states
        SET status = 'RESOLVED_EXTERNAL',
            cycle_anchor_hours = p_meter_hours,
            carried_elapsed_hours = 0,
            cycle_anchor_date = p_service_date,
            anchor_source = 'EXTERNAL_REPORTED',
            anchor_service_history_id = NULL,
            anchor_external_log_id = v_ext_id,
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
          p_equipment_id, v_caller_id, p_rule_id, 'RESOLVED_EXTERNAL',
          p_meter_hours, 0, p_service_date, 'EXTERNAL_REPORTED',
          v_ext_id, pg_catalog.now(), pg_catalog.now()
        );
      END IF;
    END IF;
  END IF;

  PERFORM public.evaluate_equipment_maintenance_alerts(p_equipment_id);

  RETURN pg_catalog.jsonb_build_object(
    'log_id', v_ext_id,
    'meter_sync_status', v_sync_status,
    'meter_sync_skipped_historical', v_meter_sync_skipped,
    'rule_reset', v_rule_reset,
    'verification_status', 'FARMER_REPORTED_UNVERIFIED'
  );
END;
$$;

ALTER FUNCTION public.record_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT) TO authenticated;

-- 3e. get_equipment_vidarbha_advisories() (D3 Seasonal Calendar + Crop Scope)
CREATE OR REPLACE FUNCTION public.get_equipment_vidarbha_advisories(
  p_equipment_id UUID,
  p_reference_date DATE DEFAULT CURRENT_DATE
)
RETURNS SETOF public.vidarbha_crop_advisories
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_eq RECORD;
  v_resolved_profile TEXT;
  v_month INT := EXTRACT(MONTH FROM COALESCE(p_reference_date, CURRENT_DATE))::INT;
  v_season TEXT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT e.id, e.farmer_id, e.type, e.maintenance_profile, e.primary_crop
  INTO v_eq
  FROM public.equipment e
  WHERE e.id = p_equipment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Equipment not found.' USING ERRCODE = '02000';
  END IF;

  IF v_eq.farmer_id IS DISTINCT FROM v_caller_id
     AND v_caller_role NOT IN ('admin', 'service_centre')
     AND NOT EXISTS (
       SELECT 1 FROM public.repair_requests r
       WHERE r.equipment_id = p_equipment_id
         AND r.technician_id = v_caller_id
         AND r.status NOT IN ('COMPLETED', 'CANCELLED')
     ) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Not authorized to view advisories for this equipment.' USING ERRCODE = '42501';
  END IF;

  v_season := CASE
    WHEN v_month IN (5, 6) THEN 'PRE_KHARIF'
    WHEN v_month IN (7, 8, 9) THEN 'MID_SEASON'
    WHEN v_month IN (10, 11) THEN 'HARVEST_PRE_RABI'
    ELSE NULL
  END;

  IF v_season IS NULL THEN
    RETURN;
  END IF;

  v_resolved_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);

  RETURN QUERY
  SELECT a.*
  FROM public.vidarbha_crop_advisories a
  WHERE a.is_active = TRUE
    AND a.agronomic_validated = TRUE
    AND a.season_window = v_season
    AND a.maintenance_profile = v_resolved_profile
    AND (
      NULLIF(pg_catalog.btrim(v_eq.primary_crop), '') IS NULL
      OR EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(a.applicable_crops) AS c(crop)
        WHERE UPPER(pg_catalog.btrim(c.crop)) IN ('ALL', UPPER(pg_catalog.btrim(v_eq.primary_crop)))
      )
    )
  ORDER BY a.priority ASC, a.advisory_code ASC;
END;
$$;

ALTER FUNCTION public.get_equipment_vidarbha_advisories(UUID, DATE) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_equipment_vidarbha_advisories(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_equipment_vidarbha_advisories(UUID, DATE) TO authenticated, service_role;

-- 3f. fn_resolve_preventive_alerts_on_service_history() (M2-D3 Option 3A)
CREATE OR REPLACE FUNCTION public.fn_resolve_preventive_alerts_on_service_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_m3_packages BOOLEAN := (pg_catalog.to_regclass('public.preventive_service_packages') IS NOT NULL);
  v_has_req_type BOOLEAN := FALSE;
  v_req_type TEXT;
  v_farmer_id UUID;
  v_covered_rules UUID[] := '{}'::UUID[];
  v_rule_id UUID;
  v_open_id UUID;
  v_service_dt DATE := COALESCE(NEW.service_date::date, CURRENT_DATE);
BEGIN
  IF NEW.repair_request_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'repair_requests'
      AND a.attname = 'request_type'
      AND NOT a.attisdropped
  ) INTO v_has_req_type;

  -- In M2 before M3 adds repair_requests.request_type + preventive_service_packages,
  -- all service_history rows originate from BREAKDOWN repairs and leave alerts intact.
  IF NOT v_has_req_type OR NOT v_has_m3_packages THEN
    RETURN NEW;
  END IF;

  EXECUTE
    'SELECT r.request_type, r.farmer_id, COALESCE(p.covered_rule_ids, ''{}''::uuid[])
     FROM public.repair_requests r
     LEFT JOIN public.preventive_service_packages p ON p.id = r.preventive_package_id
     WHERE r.id = $1'
  INTO v_req_type, v_farmer_id, v_covered_rules
  USING NEW.repair_request_id;

  IF v_req_type IS DISTINCT FROM 'PREVENTIVE' OR v_covered_rules IS NULL OR pg_catalog.cardinality(v_covered_rules) = 0 THEN
    RETURN NEW;
  END IF;

  FOREACH v_rule_id IN ARRAY v_covered_rules LOOP
    SELECT id INTO v_open_id
    FROM public.preventive_alert_states
    WHERE equipment_id = NEW.equipment_id
      AND rule_id = v_rule_id
      AND status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.preventive_alert_states
      SET status = 'RESOLVED_TERRABYTE',
          cycle_anchor_hours = NEW.operating_hours,
          carried_elapsed_hours = 0,
          cycle_anchor_date = v_service_dt,
          anchor_source = 'TERRABYTE_VERIFIED',
          anchor_service_history_id = NEW.id,
          anchor_external_log_id = NULL,
          snoozed_until = NULL,
          snooze_note = NULL,
          linked_repair_request_id = NULL,
          last_notified_severity = NULL,
          resolved_at = pg_catalog.now(),
          updated_at = pg_catalog.now()
      WHERE id = v_open_id;
    ELSE
      INSERT INTO public.preventive_alert_states (
        equipment_id, farmer_id, rule_id, status,
        cycle_anchor_hours, carried_elapsed_hours, cycle_anchor_date, anchor_source,
        anchor_service_history_id, resolved_at, last_evaluated_at
      ) VALUES (
        NEW.equipment_id, v_farmer_id, v_rule_id, 'RESOLVED_TERRABYTE',
        NEW.operating_hours, 0, v_service_dt, 'TERRABYTE_VERIFIED',
        NEW.id, pg_catalog.now(), pg_catalog.now()
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.fn_resolve_preventive_alerts_on_service_history() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_resolve_preventive_alerts_on_service_history() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_resolve_preventive_alerts_on_service_history ON public.service_history;
CREATE TRIGGER trg_resolve_preventive_alerts_on_service_history
AFTER INSERT ON public.service_history
FOR EACH ROW EXECUTE FUNCTION public.fn_resolve_preventive_alerts_on_service_history();

-- ------------------------------------------------------------------------------
-- 4. FORWARD CONTINUITY UPDATES FOR #47 (M2-D2) AND #50 (M1-MED-02/03 + M2 TEARDOWN)
-- ------------------------------------------------------------------------------

-- 4a. admin_moderate_equipment_hours() (M2-D2 Option 2A: snapshot ALL active rule deltas before baseline_hours overwrite)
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
  v_resolved_profile TEXT;
  v_rule RECORD;
  v_prev_resolved RECORD;
  v_anchor_hours INTEGER;
  v_anchor_source TEXT;
  v_anchor_sh_id UUID;
  v_anchor_ext_id UUID;
  v_earned INTEGER;
  v_now TIMESTAMPTZ := pg_catalog.now();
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
  SELECT id, farmer_id, type, maintenance_profile, operating_hours, baseline_hours, baseline_established_at, make, model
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
    v_caller_id, 'admin', 'APPROVED', v_caller_id, v_now
  ) RETURNING id INTO v_corr_id;

  INSERT INTO public.equipment_hour_logs (
    equipment_id, previous_hours, recorded_hours, entry_type,
    submitted_by, submitted_by_role, correction_id, notes
  ) VALUES (
    p_equipment_id, v_eq.operating_hours, p_moderated_hours, 'ADMIN_CORRECTION',
    v_caller_id, 'admin', v_corr_id, v_clean_reason
  );

  -- M2-D2 (Option 2A): Snapshot earned cycle progress into preventive_alert_states BEFORE updating equipment.baseline_hours
  IF p_moderation_category = 'METER_REPLACEMENT' THEN
    -- Lock existing alert rows in canonical order
    PERFORM 1 FROM public.preventive_alert_states
    WHERE equipment_id = p_equipment_id
      AND status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
    ORDER BY id ASC
    FOR UPDATE;

    -- 1. Carry earned delta on any already-tracked/open rows
    UPDATE public.preventive_alert_states
    SET carried_elapsed_hours = LEAST(100000, GREATEST(0, v_eq.operating_hours - cycle_anchor_hours) + carried_elapsed_hours),
        cycle_anchor_hours = p_moderated_hours,
        cycle_anchor_date = CURRENT_DATE,
        updated_at = v_now
    WHERE equipment_id = p_equipment_id
      AND status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED');

    -- 2. Snapshot sub-threshold earned delta as 'TRACKING' for active rules that had no open row yet
    v_resolved_profile := public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile);
    FOR v_rule IN
      SELECT r.id
      FROM public.preventive_maintenance_rules r
      WHERE r.is_active = TRUE
        AND r.source_verified = TRUE
        AND r.maintenance_profile = v_resolved_profile
        AND NOT EXISTS (
          SELECT 1 FROM public.preventive_alert_states pas
          WHERE pas.equipment_id = p_equipment_id
            AND pas.rule_id = r.id
            AND pas.status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')
        )
    LOOP
      SELECT pas.cycle_anchor_hours, pas.anchor_source, pas.anchor_service_history_id, pas.anchor_external_log_id
      INTO v_prev_resolved
      FROM public.preventive_alert_states pas
      WHERE pas.equipment_id = p_equipment_id
        AND pas.rule_id = v_rule.id
        AND pas.status IN ('RESOLVED_TERRABYTE', 'RESOLVED_EXTERNAL')
      ORDER BY pas.cycle_anchor_date DESC, pas.cycle_anchor_hours DESC, pas.resolved_at DESC NULLS LAST
      LIMIT 1;

      IF FOUND THEN
        v_anchor_hours := v_prev_resolved.cycle_anchor_hours;
        v_anchor_source := v_prev_resolved.anchor_source;
        v_anchor_sh_id := v_prev_resolved.anchor_service_history_id;
        v_anchor_ext_id := v_prev_resolved.anchor_external_log_id;
      ELSE
        v_anchor_hours := COALESCE(v_eq.baseline_hours, 0);
        v_anchor_source := 'EQUIPMENT_BASELINE';
        v_anchor_sh_id := NULL;
        v_anchor_ext_id := NULL;
      END IF;

      v_earned := LEAST(100000, GREATEST(0, v_eq.operating_hours - v_anchor_hours));
      IF v_earned > 0 THEN
        INSERT INTO public.preventive_alert_states (
          equipment_id, farmer_id, rule_id, status,
          cycle_anchor_hours, carried_elapsed_hours, cycle_anchor_date, anchor_source,
          anchor_service_history_id, anchor_external_log_id,
          last_evaluated_at, created_at, updated_at
        ) VALUES (
          p_equipment_id, v_eq.farmer_id, v_rule.id, 'TRACKING',
          p_moderated_hours, v_earned, CURRENT_DATE, v_anchor_source,
          v_anchor_sh_id, v_anchor_ext_id,
          v_now, v_now, v_now
        );
      END IF;
    END LOOP;
  END IF;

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
          hours_updated_at = v_now,
          hours_updated_by = v_caller_id,
          last_meter_source = 'ADMIN_CORRECTION',
          updated_at = v_now
      WHERE id = p_equipment_id;
    ELSE
      UPDATE public.equipment
      SET operating_hours = p_moderated_hours,
          hours_updated_at = v_now,
          hours_updated_by = v_caller_id,
          last_meter_source = 'ADMIN_CORRECTION',
          updated_at = v_now
      WHERE id = p_equipment_id;
    END IF;
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    RAISE;
  END;

  PERFORM public.evaluate_equipment_maintenance_alerts(p_equipment_id);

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
    v_now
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

-- 4b. reset_demo_data() (Preserving 100% of #50 M1-MED-02 + M2 preventive_alert_states & external_maintenance_logs teardown)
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

  -- M1-MED-02 Pre-Teardown Capture: Snapshot demo hour correction notification texts before child records are purged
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

    -- Delete M2 preventive alert states strictly BEFORE external_maintenance_logs and equipment
    DELETE FROM public.preventive_alert_states
    WHERE farmer_id = v_demo_farmer_id
       OR equipment_id = ANY(v_demo_eq_ids)
       OR linked_repair_request_id = ANY(v_demo_repair_ids);

    DELETE FROM public.external_maintenance_logs
    WHERE farmer_id = v_demo_farmer_id
       OR equipment_id = ANY(v_demo_eq_ids);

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

-- 4c. delete_user_account() (Preserving 100% of #48 M1-HIGH-01 + #50 M1-MED-03 + M2 child teardown)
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

    -- M2 teardown: clear user preventive_alert_states strictly BEFORE external_maintenance_logs
    IF v_has_restrictive_dependencies THEN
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
      -- M1-MED-03 (Option 3A): Nullify foreign keys on cross-equipment hour records before profile deletion
      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      -- Delete M2 preventive records strictly BEFORE external_maintenance_logs and owned equipment
      DELETE FROM public.preventive_alert_states
      WHERE farmer_id = v_profile.id
         OR equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      DELETE FROM public.external_maintenance_logs
      WHERE farmer_id = v_profile.id
         OR equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      -- Delete hour records strictly for equipment OWNED by the departing user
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
    'message', 'Account deleted successfully.'
  );
END;
$$;

ALTER FUNCTION public.delete_user_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated, service_role;
