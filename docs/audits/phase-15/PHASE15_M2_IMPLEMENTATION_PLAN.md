# TerraByte Phase 15 — Milestone M2 (Preventive Maintenance Intelligence & Vidarbha Calendar): Implementation Plan (Revision R1)

**Document ID:** `PHASE15_M2_IMPLEMENTATION_PLAN`  
**Revision:** `R1` (Pre-Implementation Design & Contract Audit — Pending Project Owner Approval)  
**Target Migration:** Forward Migration `#51` (`supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql`)  
**Parent Specification:** [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](./PHASE15_IMPLEMENTATION_PLAN.md) (`D2–D5`, `D9`, `Gaps 7–8`, `TEST-15-02`, `§18`)  
**Baseline State:** Phase 15 Milestone M1 Complete (`#47`–`#50`, `50` cumulative migrations, `25` public tables, `485 / 485` tests passing on local PG17)  
**Scope Exclusion:** M3 (Preventive Service Packages), M4 (Checklists & SW Cache), M5 (Offline Sync), and M6 (Staging Reconciliation) remain strictly out of scope.

---

## 1. Executive Summary & Approved Policy Alignment (`D2`, `D3`, `D4`, `D5`, `D9`)

Milestone M2 delivers **Preventive Maintenance Intelligence & Vidarbha Seasonal/Crop Advisories** atop M1's tamper-resistant integer operating-hour ledger (`#47`–`#50`). Every component strictly adheres to the Project Owner's approved architectural and `$0.00` free-tier constraints:

1. **Configurable Equipment-Specific Rules & Calendar Fallbacks (`D2`)**:
   - Creates `public.preventive_maintenance_rules` supporting `INTEGER` hour intervals (`interval_hours`), calendar fallbacks (`max_days_fallback`), and explicit `due_soon_*` / `overdue_grace_*` thresholds—with **zero unapproved hardcoded numeric SQL `DEFAULT` literals**.
2. **Vidarbha Crop Advisory Calendar & Optional Crop Scoping (`D3`)**:
   - Creates `public.vidarbha_crop_advisories` covering Nagpur/Vidarbha's three agro-climatic windows: `PRE_KHARIF` (**May–June**), `MID_SEASON` (**July–September**, with **August** `core_peak_month = 8`), and `HARVEST_PRE_RABI` (**October–November**).
   - Evaluates against `equipment.primary_crop` (`'COTTON' | 'SOYBEAN' | 'PADDY' | 'CITRUS' | 'WHEAT_GRAM' | 'MIXED' | NULL` already added in `#47`), automatically serving seasonal + `maintenance_profile`-matched regional advisories (`'ALL' = ANY(applicable_crops)`) when `primary_crop IS NULL` and suppressing mismatched crop/season entries.
3. **Distinct `Thresher` Maintenance Profile Without Enum Mutation (`D4`)**:
   - Adds `public.equipment.maintenance_profile TEXT NOT NULL DEFAULT 'AUTO' CHECK (maintenance_profile IN ('AUTO', 'THRESHER'))`, preserving the PostgreSQL `public.equipment_type` enum (`'Tractor' | 'Harvester' | 'Power Tiller' | 'Pump' | 'Sprayer'`) untouched so dispatch, intake, and Phase 14 routing continue uninterrupted.
   - `public.resolve_maintenance_profile(p_equipment_type, p_maintenance_profile)` resolves `'Thresher'` when `maintenance_profile = 'THRESHER'`, ensuring Thresher equipment strictly receives `'Thresher'` rules/advisories and **never inherits `'Harvester'` rules**.
4. **Provisional Inactive-by-Default Governance (`§18` OEM/ICAR & Agronomy Gate)**:
   - Both `public.preventive_maintenance_rules` and `public.vidarbha_crop_advisories` enforce **`is_active BOOLEAN NOT NULL DEFAULT false`** alongside strict database `CHECK` constraints (`chk_rule_verified_before_activation`: `NOT is_active OR source_verified = true`; `chk_advisory_validated_before_activation`: `NOT is_active OR agronomic_validated = true`).
   - Zero unverified candidate rules or unvalidated advisories can ever activate silently before primary OEM manuals / ICAR-CIAE source citations and Vidarbha agronomy sign-off are archived (`§18`).
5. **Conservative Anchoring, `METER_REPLACEMENT` Carryover, Chronological External Logs & Snooze Hygiene (`D5`, `Gaps 7–8`)**:
   - Unserviced machines anchor conservatively at `equipment.baseline_hours` and `equipment.baseline_established_at` (`'EQUIPMENT_BASELINE'`) to prevent Day-1 `OVERDUE` floods on high-hour existing tractors (`1,240h`).
   - Reconciles `#47`'s `admin_moderate_equipment_hours(..., 'METER_REPLACEMENT', ...)` carryover gap (see §2.2 below) so earned cycle hours below `DUE_SOON` are also preserved cleanly across `0h` cluster replacements.
   - Enforces chronological DDL creation (`external_maintenance_logs` **before** `preventive_alert_states`), date-gated backdating protection (`'HISTORICAL_CONFLICT_RETAINED'` never mutates `equipment.operating_hours`), non-destructive snoozing (`1–30` days) with automatic expiry re-evaluation, escalation-only notifications (`$0.00`, zero crons), and EN/HI/MR Farmer Portal parity (**D9**).

---

## 2. Exact Repository Integration Findings (`#47`–`#50` & `src/`)

Verification against the live repository identified four concrete integration points that Migration `#51` must handle explicitly:

1. **Already-Installed M1 Columns & Guarded Evaluator Calls in `#47`**:
   - `public.equipment` already has `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `baseline_hours`, `baseline_established_at`, `is_immobile`, and `primary_crop` (`#47:647-668`).
   - `#47` already calls `public.evaluate_equipment_maintenance_alerts(uuid)` conditionally inside `record_equipment_hours()` (`#47:1551`), `review_equipment_hour_correction()` (`#47:1828`), and `admin_moderate_equipment_hours()` (`#47:1995`). M2 **must** implement the exact signature `public.evaluate_equipment_maintenance_alerts(p_equipment_id UUID DEFAULT NULL) RETURNS JSONB` (note: zero-arg and 1-arg `to_regproc('public.evaluate_equipment_maintenance_alerts(uuid)')` resolve to this `(UUID DEFAULT NULL)` signature—verified in PG17!).
   - **Action Needed for `equipment.maintenance_profile`**: Because `#47`'s `guard_equipment_mutation()` (`#47:1162-1164`) checks `v_profile_changed := NEW.photo_url IS DISTINCT FROM OLD.photo_url OR NEW.primary_crop IS DISTINCT FROM OLD.primary_crop;`, `#51` must:
     1. `ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS maintenance_profile TEXT NOT NULL DEFAULT 'AUTO' CHECK (...);`
     2. `GRANT UPDATE (maintenance_profile) ON TABLE public.equipment TO authenticated;`
     3. Forward-replace `public.guard_equipment_mutation()` to include `OR NEW.maintenance_profile IS DISTINCT FROM OLD.maintenance_profile` inside `v_profile_changed` so farmers can update `maintenance_profile` (`'AUTO' | 'THRESHER'`) while keeping `operating_hours`, `baseline_*`, `status`, `is_immobile`, and identity columns strictly locked.

2. **Critical `'METER_REPLACEMENT'` Carryover Gap Uncovered in `#47:1982-1993` (`Gap 7`)**:
   - In `#47:1956-1993`, `admin_moderate_equipment_hours()` updates `equipment.baseline_hours = p_moderated_hours` *first*, and then only updates existing `preventive_alert_states` rows matching `status IN ('DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')`.
   - However, in `§19 Gap 7`, the canonical scenario replaces a broken cluster at **`1,450h`** (anchored at `1,250h` on a `250h` rule with `due_soon_hours = 25`, i.e., `DUE_SOON` starts at `225h` / `1,475h`). At `1,450h`, elapsed hours (`200h`) are **below** `DUE_SOON`—meaning no `DUE_SOON` row existed in `preventive_alert_states`! Under `#47`'s existing code alone, resetting `equipment.baseline_hours = 0` would erase that `200h` progress!
   - **Remediation in `#51`**: Forward-replace `admin_moderate_equipment_hours()` (preserving 100% of `#47` checks, lock order, and notifications) so that **prior to overwriting `equipment.baseline_hours`** on `'METER_REPLACEMENT'`, for every active verified rule matching `resolve_maintenance_profile(eq)`, if an alert row already exists in `('DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')`, its delta carries forward as `GREATEST(0, prev_meter - cycle_anchor_hours) + carried_elapsed_hours`; and if no active alert row exists yet but `GREATEST(0, prev_meter - effective_anchor_hours) > 0`, `#51` upserts a tracking/carryover anchor row (using status `'TRACKING'` or storing `carried_elapsed_hours` with `cycle_anchor_hours = p_moderated_hours`) before calling `evaluate_equipment_maintenance_alerts(p_equipment_id)`. Supporting `'TRACKING'` cleanly inside `preventive_alert_states.status` (or capturing pre-overwrite carryover) makes `200h + 50h = 250h` fire `DUE` reliably at `50h` on the new gauge! *(See Open Decision `M2-D2`.)*

3. **`fn_resolve_preventive_alerts_on_service_history()` vs. Strict M2 Boundary (`M3` Out of Scope)**:
   - `public.service_history` (`20261106160000`) is immutable (`trg_guard_service_history_immutability`) and `ON DELETE RESTRICT` on `repair_request_id` and `equipment_id`. `repair_requests.request_type`, `preventive_service_packages`, and `covered_rule_ids` belong to **M3**.
   - In `#51` (M2), `fn_resolve_preventive_alerts_on_service_history()` (`AFTER INSERT ON public.service_history`, `OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`) must deploy cleanly **without** requiring M3 tables or columns yet: it checks via `pg_catalog.to_regclass('public.preventive_service_packages')` / `pg_catalog.pg_attribute` whether `repair_requests.request_type` and `preventive_service_packages.covered_rule_ids` exist; if absent (M2 state) or `request_type = 'BREAKDOWN'`, it exits immediately leaving all preventive alerts untouched (`BREAKDOWN` non-reset guarantee!). Once M3 creates `preventive_service_packages` and `repair_requests.request_type = 'PREVENTIVE'`, the exact same trigger deterministically resolves `covered_rule_ids` to `'RESOLVED_TERRABYTE'`. *(See Open Decision `M2-D3`.)*

4. **`reset_demo_data()` & `delete_user_account()` Teardown Sync (`#50` Continuity)**:
   - `#50` currently cleans notifications, `equipment_hour_logs`, `equipment_hour_corrections`, `service_history`, etc. Adding `external_maintenance_logs` and `preventive_alert_states` (referencing `equipment(id) ON DELETE CASCADE` and `profiles(id) ON DELETE CASCADE`) requires updating `reset_demo_data()` and `delete_user_account()` in `#51` (preserving 100% of `#48`/`#50` lock order, `F1–F4`, `M1-MED-01..03`, and `guard_equipment_mutation` teardown GUCs) to delete child rows (`preventive_alert_states` -> `external_maintenance_logs`) cleanly before `service_history`/`equipment`/`profiles` in both reset and hard-delete/anonymize branches, preventing any `23503` FK errors.
   - Note also: `complete_repair()` in `#47` and `tests/phase-15-hours-and-rls.test.mjs:1376-1394` (`TEST-15-01E`) only scan Migration `#47` for zero M2 leakage, so `#51` causes zero regression on `TEST-15-01E`. `TEST-15-01F` (`line 1674`) asserts `25` public tables and will be extended in M2 Task 3 to `29` tables.

---

## 3. Exact Forward Migration `#51` Specification

**Target File:** `supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql`  
**Invariants:** Pure 7-bit ASCII; balanced `$tag$` blocks; zero edits to `#01`–`#50`.

### 3.1 Statement-0 Read-Only PG17 Ownership & Privilege Preflight
Executes before any DDL (`RAISE EXCEPTION ... USING ERRCODE = '42501'` on mismatch, zero leaked mutations):
- Verifies execution role is `postgres` or `supabase_admin` (if `rolsuper = true`).
- Verifies schemas `public` and `auth` exist, role `postgres` exists, and `public.equipment`, `public.service_history`, `public.profiles`, `public.repair_requests`, `public.equipment_hour_logs`, `public.equipment_hour_corrections` exist.
- Verifies aligned tables (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`, `equipment_hour_logs`, `equipment_hour_corrections`) have `relowner = 'postgres'` when non-superuser `postgres` executes, and verifies pre-existing M1 routines (`guard_equipment_mutation`, `admin_moderate_equipment_hours`, `reset_demo_data`, `delete_user_account`) are owned by `postgres`.

### 3.2 `public.equipment` Profile Extension & Guard/DAC Expansion
```sql
ALTER TABLE public.equipment
  ADD COLUMN IF NOT EXISTS maintenance_profile TEXT NOT NULL DEFAULT 'AUTO';

ALTER TABLE public.equipment
  DROP CONSTRAINT IF EXISTS equipment_maintenance_profile_check,
  ADD CONSTRAINT equipment_maintenance_profile_check
    CHECK (maintenance_profile IN ('AUTO', 'THRESHER'));

GRANT UPDATE (maintenance_profile) ON TABLE public.equipment TO authenticated;
```
- Forward-replace `public.guard_equipment_mutation()` (`SECURITY INVOKER SET search_path = ''`, `OWNER TO postgres`) with identical `#47` 3-layer `terrabyte.equipment_op` logic, adding `OR NEW.maintenance_profile IS DISTINCT FROM OLD.maintenance_profile` to `v_profile_changed` (still allowed ONLY when `v_op IS NULL`, blocked inside `'hour_log'`, `'hour_correction'`, `'admin_moderation'`, `'meter_replacement_moderation'`, `'lifecycle_status'`, `'immobility_sync'`).

### 3.3 DDL Table Creation Order (`25 -> 29` Total `public` Tables)
Each `CREATE TABLE` is immediately followed by:
`ALTER TABLE public.<table> OWNER TO postgres;`  
`REVOKE ALL ON TABLE public.<table> FROM PUBLIC, anon, authenticated, service_role;` *(mandatory `#03 pg_default_acl` override)*  
`ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;`

1. **`public.preventive_maintenance_rules`** (`#1` of 4 new tables):
   - `id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid()`
   - `rule_code TEXT UNIQUE NOT NULL`
   - `maintenance_profile TEXT NOT NULL CHECK (maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher'))`
   - `i18n_key TEXT NOT NULL`
   - `title_en TEXT NOT NULL`, `action_summary_en TEXT NOT NULL`
   - `interval_hours INTEGER CHECK (interval_hours IS NULL OR interval_hours > 0)`
   - `max_days_fallback INTEGER CHECK (max_days_fallback IS NULL OR max_days_fallback > 0)`
   - `due_soon_hours INTEGER CHECK (due_soon_hours IS NULL OR due_soon_hours >= 0)` *(zero hardcoded SQL defaults)*
   - `due_soon_days INTEGER CHECK (due_soon_days IS NULL OR due_soon_days >= 0)`
   - `overdue_grace_hours INTEGER CHECK (overdue_grace_hours IS NULL OR overdue_grace_hours >= 0)`
   - `overdue_grace_days INTEGER CHECK (overdue_grace_days IS NULL OR overdue_grace_days >= 0)`
   - `season_affinity TEXT CHECK (season_affinity IS NULL OR season_affinity IN ('PRE_KHARIF', 'MID_SEASON', 'HARVEST_PRE_RABI', 'ALL_SEASON'))`
   - `source_reference TEXT NOT NULL`
   - `source_verified BOOLEAN NOT NULL DEFAULT false`
   - `is_active BOOLEAN NOT NULL DEFAULT false`
   - `sort_order INTEGER NOT NULL DEFAULT 100`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`
   - Constraints:
     - `CHECK (interval_hours IS NOT NULL OR max_days_fallback IS NOT NULL)`
     - `CONSTRAINT chk_hour_thresholds_paired CHECK (((interval_hours IS NULL) = (due_soon_hours IS NULL)) AND ((interval_hours IS NULL) = (overdue_grace_hours IS NULL)) AND (due_soon_hours IS NULL OR due_soon_hours < interval_hours))`
     - `CONSTRAINT chk_day_thresholds_paired CHECK (((max_days_fallback IS NULL) = (due_soon_days IS NULL)) AND ((max_days_fallback IS NULL) = (overdue_grace_days IS NULL)) AND (due_soon_days IS NULL OR due_soon_days < max_days_fallback))`
     - `CONSTRAINT chk_rule_verified_before_activation CHECK (NOT is_active OR source_verified = true)`
   - Grant & RLS: `GRANT SELECT ON TABLE public.preventive_maintenance_rules TO authenticated;` — policy allows authenticated read where `is_active = true OR public.current_user_role() IN ('admin'::public.user_role, 'service_centre'::public.user_role)`.

2. **`public.vidarbha_crop_advisories`** (`#2` of 4 new tables):
   - `id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid()`
   - `advisory_code TEXT UNIQUE NOT NULL`
   - `season_window TEXT NOT NULL CHECK (season_window IN ('PRE_KHARIF', 'MID_SEASON', 'HARVEST_PRE_RABI'))`
   - `start_month SMALLINT NOT NULL CHECK (start_month BETWEEN 1 AND 12)`
   - `end_month SMALLINT NOT NULL CHECK (end_month BETWEEN 1 AND 12)`
   - `core_peak_month SMALLINT CHECK (core_peak_month IS NULL OR core_peak_month BETWEEN 1 AND 12)`
   - `maintenance_profile TEXT NOT NULL CHECK (maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher'))`
   - `applicable_crops TEXT[] NOT NULL DEFAULT '{ALL}'`
   - `i18n_key TEXT NOT NULL`, `title_en TEXT NOT NULL`, `summary_en TEXT NOT NULL`
   - `priority INTEGER NOT NULL DEFAULT 10`
   - `agronomic_reference TEXT NOT NULL`
   - `agronomic_validated BOOLEAN NOT NULL DEFAULT false`
   - `is_active BOOLEAN NOT NULL DEFAULT false`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`
   - Constraints:
     - `CONSTRAINT chk_advisory_window_months CHECK ((season_window = 'PRE_KHARIF' AND start_month = 5 AND end_month = 6) OR (season_window = 'MID_SEASON' AND start_month = 7 AND end_month = 9 AND core_peak_month = 8) OR (season_window = 'HARVEST_PRE_RABI' AND start_month = 10 AND end_month = 11))`
     - `CONSTRAINT chk_advisory_validated_before_activation CHECK (NOT is_active OR agronomic_validated = true)`
   - Grant & RLS: `GRANT SELECT ON TABLE public.vidarbha_crop_advisories TO authenticated;` — policy allows authenticated read where `is_active = true OR public.current_user_role() IN ('admin'::public.user_role, 'service_centre'::public.user_role)`.

3. **`public.external_maintenance_logs`** (`#3` of 4 — created strictly **before** `preventive_alert_states` per Gap 8):
   - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
   - `equipment_id UUID NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE`
   - `farmer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `rule_id UUID REFERENCES public.preventive_maintenance_rules(id) ON DELETE SET NULL`
   - `service_date DATE NOT NULL CHECK (service_date <= CURRENT_DATE)`
   - `meter_hours_at_service INTEGER NOT NULL CHECK (meter_hours_at_service BETWEEN 0 AND 100000)`
   - `meter_sync_status TEXT NOT NULL CHECK (meter_sync_status IN ('ADVANCED_CURRENT_METER', 'MATCHED_CURRENT_METER', 'HISTORICAL_RETAINED_BELOW_CURRENT', 'HISTORICAL_CONFLICT_RETAINED'))`
   - `work_summary TEXT NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(work_summary)) BETWEEN 5 AND 500)`
   - `provider_note TEXT`
   - `verification_status TEXT NOT NULL DEFAULT 'FARMER_REPORTED_UNVERIFIED' CHECK (verification_status = 'FARMER_REPORTED_UNVERIFIED')`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`
   - Index: `idx_external_maintenance_eq_chronology ON public.external_maintenance_logs(equipment_id, service_date DESC, meter_hours_at_service DESC)`
   - Grant & RLS: `GRANT SELECT ON TABLE public.external_maintenance_logs TO authenticated;` — RLS `SELECT` for owning farmer (`farmer_id = public.current_profile_id()`) or `admin`. Zero direct client `INSERT/UPDATE/DELETE` (all writes via `record_external_maintenance()`). Immutability trigger `guard_external_maintenance_logs_mutation()` (`SECURITY INVOKER SET search_path = ''`, blocking `UPDATE`/`DELETE` unless `CURRENT_USER = 'postgres' AND terrabyte.allow_governed_teardown = 'on'`).

4. **`public.preventive_alert_states`** (`#4` of 4):
   - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
   - `equipment_id UUID NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE`
   - `farmer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `rule_id UUID NOT NULL REFERENCES public.preventive_maintenance_rules(id) ON DELETE CASCADE`
   - `status TEXT NOT NULL CHECK (status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED', 'RESOLVED_TERRABYTE', 'RESOLVED_EXTERNAL'))` *(see `M2-D2` regarding `'TRACKING'` for sub-threshold `METER_REPLACEMENT` carryover)*
   - `cycle_anchor_hours INTEGER NOT NULL CHECK (cycle_anchor_hours >= 0)`
   - `carried_elapsed_hours INTEGER NOT NULL DEFAULT 0 CHECK (carried_elapsed_hours BETWEEN 0 AND 100000)`
   - `cycle_anchor_date DATE NOT NULL`
   - `anchor_source TEXT NOT NULL DEFAULT 'EQUIPMENT_BASELINE' CHECK (anchor_source IN ('TERRABYTE_VERIFIED', 'EXTERNAL_REPORTED', 'EQUIPMENT_BASELINE'))`
   - `anchor_service_history_id UUID REFERENCES public.service_history(id) ON DELETE SET NULL`
   - `anchor_external_log_id UUID REFERENCES public.external_maintenance_logs(id) ON DELETE SET NULL`
   - `target_hours INTEGER CHECK (target_hours IS NULL OR target_hours >= 0)`
   - `target_date DATE`
   - `snoozed_until TIMESTAMPTZ`, `snooze_note TEXT`
   - `linked_repair_request_id UUID REFERENCES public.repair_requests(id) ON DELETE SET NULL`
   - `last_notified_severity TEXT CHECK (last_notified_severity IS NULL OR last_notified_severity IN ('DUE_SOON', 'DUE', 'OVERDUE'))`
   - `last_evaluated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`
   - `resolved_at TIMESTAMPTZ`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()`
   - Partial Unique Index: `CREATE UNIQUE INDEX uq_active_preventive_alert ON public.preventive_alert_states(equipment_id, rule_id) WHERE status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED');`
   - Grant & RLS: `GRANT SELECT ON TABLE public.preventive_alert_states TO authenticated;` — RLS `SELECT` for `farmer_id = public.current_profile_id()` or `admin` (strictly read-only for clients; all mutations via `postgres`-owned `SECURITY DEFINER` RPCs/triggers).

### 3.4 Functions, Triggers & RPC Contracts (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`)

All business RPCs and helper triggers declare `OWNER TO postgres`, `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon`, and selective `GRANT EXECUTE TO authenticated` (`service_role` on server/test utility routines as needed).

1. **`public.resolve_maintenance_profile(p_equipment_type public.equipment_type, p_maintenance_profile TEXT) RETURNS TEXT`** (`IMMUTABLE`):
   - Returns `'Thresher'` when `p_maintenance_profile = 'THRESHER'`; otherwise `p_equipment_type::text`. Guarantees Thresher machinery never matches `'Harvester'` rules.

2. **`public.evaluate_equipment_maintenance_alerts(p_equipment_id UUID DEFAULT NULL) RETURNS JSONB`**:
   - **Caller Authorization**:
     - Internal trigger/RPC context (`CURRENT_USER = 'postgres'`), `admin`/`service_centre`, owning farmer (`eq.farmer_id = v_caller_id`), or assigned accepted technician on an open non-`'REQUESTED'`/`non-hold` repair on `p_equipment_id`. When `p_equipment_id IS NULL`, evaluates all `farmer_id = v_caller_id` machines (or all active equipment if `admin`).
   - **Canonical Lock Order**: `public.equipment` (`ORDER BY id ASC FOR UPDATE`) -> `public.preventive_alert_states` (`ORDER BY id ASC FOR UPDATE`).
   - **Per-Rule Evaluation Loop** (`SELECT * FROM public.preventive_maintenance_rules WHERE is_active = true AND maintenance_profile = resolve_maintenance_profile(eq.type, eq.maintenance_profile)`):
     - Determines effective baseline/anchor when no open row exists (or initializes from `eq.baseline_hours` / `eq.baseline_established_at`, unless a resolved `'RESOLVED_TERRABYTE'` or chronology-eligible `'RESOLVED_EXTERNAL'` row provides a newer cycle anchor!).
     - **Non-Destructive Snooze Check**:
       - If existing row has `status = 'SNOOZED'` and `snoozed_until > pg_catalog.now()`: update `last_evaluated_at`, hold `'SNOOZED'`, emit **0** notifications.
       - If existing row has `status = 'SNOOZED'` and `snoozed_until <= pg_catalog.now()`: clear `snoozed_until = NULL, snooze_note = NULL` cleanly before recomputing live severity!
     - **Elapsed Computation**:
       - `v_elapsed_hours := GREATEST(0, eq.operating_hours - v_anchor_hours) + v_carried_elapsed_hours`
       - `v_elapsed_days := GREATEST(0, (CURRENT_DATE - v_anchor_date))`
       - Compute hour severity (`OVERDUE` when `interval_hours IS NOT NULL AND v_elapsed_hours >= interval_hours + overdue_grace_hours`; `DUE` when `>= interval_hours`; `DUE_SOON` when `>= interval_hours - due_soon_hours`; else `NULL`).
       - Compute day severity (`OVERDUE` / `DUE` / `DUE_SOON` against `max_days_fallback`, `overdue_grace_days`, `due_soon_days`).
       - Live severity = highest rank (`OVERDUE > DUE > DUE_SOON > TRACKING/NONE`).
     - **State & Notification Escalation Dedup**:
       - If threshold triggered (`DUE_SOON | DUE | OVERDUE`): upsert active row; set `target_hours` & `target_date`. Emit at most **1** farmer notification (`recipient_role = 'farmer', recipient_user_id = eq.farmer_id, link_target = '/farmer/equipment/' || eq.id::text`) **strictly** when transitioning from `last_notified_severity IS NULL` or escalating severity (`DUE_SOON -> DUE -> OVERDUE`) or upon snooze expiry when active severity is `DUE` / `OVERDUE` or escalated! Update `last_notified_severity`.
       - If below threshold after a downward admin hour correction (`REVIEW` or `MODERATION`) and `carried_elapsed_hours = 0`: delete stale un-alerted alert (or leave `'TRACKING'` cleanly if `carried_elapsed_hours > 0`), without touching `equipment.status`!

3. **`public.snooze_preventive_alert(p_alert_id UUID, p_snooze_days INTEGER DEFAULT 7, p_reason TEXT DEFAULT NULL) RETURNS JSONB`**:
   - Validates `p_snooze_days BETWEEN 1 AND 30`.
   - Locks `preventive_alert_states FOR UPDATE` after checking ownership (`farmer_id = v_caller_id`), requires `status IN ('DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')`.
   - Updates `status = 'SNOOZED'`, `snoozed_until = pg_catalog.now() + pg_catalog.make_interval(days => p_snooze_days)`, `snooze_note = NULLIF(btrim(p_reason), '')`, preserving `cycle_anchor_hours`, `carried_elapsed_hours`, and `cycle_anchor_date`.

4. **`public.record_external_maintenance(p_equipment_id UUID, p_service_date DATE, p_meter_hours INTEGER, p_work_summary TEXT, p_rule_id UUID DEFAULT NULL, p_provider_note TEXT DEFAULT NULL) RETURNS JSONB`**:
   - Strictly owning farmer (`farmer_id = v_caller_id`). Locks `public.equipment FOR UPDATE` first.
   - Validates `p_service_date <= CURRENT_DATE AND p_service_date >= eq.created_at::date` (`INVALID_SERVICE_DATE` `22000`), `p_meter_hours BETWEEN 0 AND 100000`, `char_length(btrim(p_work_summary)) >= 5`. If `p_rule_id IS NOT NULL`, validates rule matches `resolve_maintenance_profile(eq)` and is active/verified.
   - **Chronology & Sync Classification**:
     - If `p_service_date = CURRENT_DATE`:
       - If `p_meter_hours < eq.operating_hours` -> `RAISE EXCEPTION 'DECREASE_REQUIRES_ADMIN_CORRECTION' USING ERRCODE = 'P0001'`.
       - If `p_meter_hours = eq.operating_hours` -> `v_sync_status := 'MATCHED_CURRENT_METER'`.
       - If `p_meter_hours > eq.operating_hours` -> insert `'EXTERNAL_MAINTENANCE_REPORT'` row in `equipment_hour_logs`, update `equipment.operating_hours = p_meter_hours` under nested-safe `terrabyte.equipment_op = 'hour_log'`, set `v_sync_status := 'ADVANCED_CURRENT_METER'`.
     - If `p_service_date < CURRENT_DATE` (back-dated historical record — **never touches `equipment.operating_hours`**!):
       - If `p_meter_hours <= eq.operating_hours` -> `v_sync_status := 'HISTORICAL_RETAINED_BELOW_CURRENT'`.
       - If `p_meter_hours > eq.operating_hours` -> `v_sync_status := 'HISTORICAL_CONFLICT_RETAINED'`, `v_meter_sync_skipped := TRUE` (returns explicit non-blocking conflict warning without modifying `equipment.operating_hours`!).
   - Inserts into `public.external_maintenance_logs` (`verification_status = 'FARMER_REPORTED_UNVERIFIED'`).
   - **Chronology-Protected Cycle Reset**: If `p_rule_id IS NOT NULL` AND `v_sync_status <> 'HISTORICAL_CONFLICT_RETAINED'`:
     - Compares `(p_service_date, p_meter_hours)` against the rule's latest `'TERRABYTE_VERIFIED'` or `'EXTERNAL_REPORTED'` cycle anchor; **only if `>=` latest anchor**, marks active/tracking alert row for `(p_equipment_id, p_rule_id)` as `'RESOLVED_EXTERNAL'` (setting `anchor_external_log_id`, `resolved_at = now()`, `carried_elapsed_hours = 0`, `snoozed_until = NULL`) and records clean cycle start `(p_meter_hours, p_service_date)`!
   - Calls `evaluate_equipment_maintenance_alerts(p_equipment_id)`. Never touches `public.service_history`.

5. **`public.get_equipment_vidarbha_advisories(p_equipment_id UUID, p_reference_date DATE DEFAULT CURRENT_DATE) RETURNS SETOF public.vidarbha_crop_advisories`**:
   - Derives active season window from `EXTRACT(MONTH FROM p_reference_date)` (`5..6 -> PRE_KHARIF`, `7..9 -> MID_SEASON`, `10..11 -> HARVEST_PRE_RABI`; off-season returns empty or `'ALL'` if configured—per `D3`, outside May–Nov returns empty set unless active seasonal match).
   - Filters `is_active = true AND agronomic_validated = true` matching `resolve_maintenance_profile(eq)` and (`eq.primary_crop IS NULL OR 'ALL' = ANY(applicable_crops) OR eq.primary_crop = ANY(applicable_crops)`), ordered by `priority ASC, advisory_code ASC`.

6. **`public.fn_resolve_preventive_alerts_on_service_history()` (`AFTER INSERT ON public.service_history`)**:
   - Guarded dynamically on M3 columns (`repair_requests.request_type`, `preventive_service_packages.covered_rule_ids`) so M2 `'BREAKDOWN'` inserts never alter preventive alert cycles, while future M3 `'PREVENTIVE'` service history inserts reset matched rules to `'RESOLVED_TERRABYTE'` cleanly (`carried_elapsed_hours = 0`).

7. **Forward Updates to `#47` & `#50` Routines**:
   - `admin_moderate_equipment_hours()` (`#51` forward-replace fixing `'METER_REPLACEMENT'` sub-threshold `TRACKING` carryover before `baseline_hours` overwrite).
   - `reset_demo_data()` (`#51` forward-replace preserving all `#50` `M1-MED-02` protections while clearing `preventive_alert_states` & `external_maintenance_logs` for `v_demo_eq_ids`).
   - `delete_user_account()` (`#51` forward-replace preserving all `#48` + `#50` `M1-MED-03` protections while deleting `preventive_alert_states` & `external_maintenance_logs` in both anonymize/hard-delete paths before `equipment`/`profiles`).

---

## 4. Frontend, Service Layer & Trilingual EN/HI/MR Specification (`D9`)

1. **`src/integrations/supabase/types.ts`**:
   - Add `maintenance_profile: "AUTO" | "THRESHER"` to `public.equipment` `Row`/`Insert`/`Update`.
   - Add Row/Insert/Update types for `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`, plus new RPC signatures (`evaluate_equipment_maintenance_alerts`, `snooze_preventive_alert`, `record_external_maintenance`, `get_equipment_vidarbha_advisories`).
2. **`src/lib/services/equipment.ts` & New `src/lib/services/preventive-maintenance.ts`**:
   - Update `EquipmentRow` / `UpdateEquipmentProfileInput` in `equipment.ts` to allow `maintenance_profile?: "AUTO" | "THRESHER"` (`GRANT UPDATE (maintenance_profile)`).
   - Author `src/lib/services/preventive-maintenance.ts`: typed wrappers `evaluateEquipmentAlerts()`, `getEquipmentAlerts()`, `snoozeAlert()`, `recordExternalMaintenance()`, `getEquipmentExternalLogs()`, `getEquipmentVidarbhaAdvisories()` with resilient error mapping (`DECREASE_REQUIRES_ADMIN_CORRECTION`, `INVALID_SERVICE_DATE`, `INVALID_WORK_SUMMARY`, `HISTORICAL_CONFLICT_RETAINED` badge hint).
3. **`src/lib/i18n/phase15.ts`** (`en`, `hi`, `mr` — 100% parity verified by tests):
   - Add `phase15.maintenanceProfile` (`AUTO` vs `THRESHER`), `phase15.preventiveAlerts` (`DUE_SOON`, `DUE`, `OVERDUE`, `SNOOZED`, `RESOLVED_TERRABYTE`, `RESOLVED_EXTERNAL`, snooze duration buttons `7d/14d/30d`, snooze note, *"No active rules published yet"* dormant state notice), `phase15.externalMaintenance` (*"Farmer-Reported External Service (Unverified)"* badge, back-dated meter conflict banner, form labels), and `phase15.vidarbhaAdvisories` (`PRE_KHARIF`, `MID_SEASON` August highlight, `HARVEST_PRE_RABI`, crop match labels).
4. **Farmer Portal Routes (`src/routes/farmer/equipment/$id.tsx`, `equipment/index.tsx`, `farmer/index.tsx`)**:
   - `farmer/equipment/$id.tsx`:
     - Add `maintenance_profile` selector (`Auto / Match Equipment Type` vs `Thresher`) inside the M1 Machine Profile card (`saveProfile` updates `maintenance_profile` + `primary_crop` + `photo_url`).
     - Render **Preventive Maintenance Alerts Card** (`DUE_SOON`/`DUE`/`OVERDUE`/`SNOOZED`, remaining hours/days, snooze modal/inline selector, dormant message cleanly handled when `is_active = false` rules await OEM archival).
     - Render **Vidarbha Crop & Seasonal Advisories Card** filtered by machine profile, active window, and `primary_crop`.
     - Render **External Maintenance History Card** + *"Log External Service"* form (`service_date`, `meter_hours`, optional rule selector, `work_summary`, clear *"Farmer-Reported External Service (Unverified)"* badge and historical conflict notice when `meter_sync_status = 'HISTORICAL_CONFLICT_RETAINED'`).
   - `farmer/index.tsx` & `farmer/equipment/index.tsx`: surface non-intrusive preventive due/overdue count badges on fleet cards without altering active breakdown repair flows.
   - Note: Farmer-only portal stays EN/HI/MR (`D9`); Admin & Technician portals do not get M2 alerts UI in this milestone.

---

## 5. Verification & PG17 Test Plan (`TEST-15-02`)

### 5.1 Permanent Test Suites
1. **Extend `TEST-15-01F` (`tests/phase-15-hours-and-rls.test.mjs`)**:
   - Assert exact **`29`** RLS-protected public tables (`25` M1 + `4` M2), `#03 pg_default_acl` override (`authenticated SELECT` only on all 4 new tables; zero `anon`/`service_role`/`PUBLIC` write grants), `OWNER TO postgres`, and `search_path = ''` + `REVOKE ALL FROM PUBLIC, anon` on all M2 RPCs & triggers.
2. **Author `tests/phase-15-preventive-rules-and-alerts.test.mjs` (`TEST-15-02`)**:
   - **Provisional Inactive-by-Default Enforcement**: Attempting `INSERT`/`UPDATE` `is_active = true` when `source_verified = false` (`preventive_maintenance_rules`) or `agronomic_validated = false` (`vidarbha_crop_advisories`) fails `23514` (`chk_*_verified_before_activation`); unpaired thresholds fail `chk_hour_thresholds_paired` / `chk_day_thresholds_paired`.
   - **Thresher Isolation (`D4`)**: Seed verified test fixtures inside TX/test DB: `'Harvester'` rule (`200h`) vs `'Thresher'` rule (`100h`); confirm `Tractor` / `Harvester` (`AUTO`) gets only its own rules while `maintenance_profile = 'THRESHER'` receives `'Thresher'` rules and **0** `'Harvester'` rules, and `equipment_type` PG enum remains unchanged.
   - **Vidarbha Calendar & Crop Scoping (`D3`)**: Test `get_equipment_vidarbha_advisories()` across May (`PRE_KHARIF`), August (`MID_SEASON`, `core_peak_month = 8`), October (`HARVEST_PRE_RABI`), and December (inactive off-season); test `primary_crop = NULL` vs `'COTTON'` vs `'WHEAT_GRAM'` filtering.
   - **Conservative Initial Baseline (`D5`)**: High-hour machine (`operating_hours = 1,240`, `baseline_hours = 1,240`) with active `250h` rule initializes at `elapsed = 0h` (**no Day-1 `OVERDUE` flood!**); raising meter via `record_equipment_hours` to `1,470h` triggers `DUE_SOON`; `1,490h` triggers `DUE`; `1,505h` triggers `OVERDUE` without mutating `equipment.status`.
   - **`'METER_REPLACEMENT'` Carryover (`Gap 7`)**: Machine anchored at `1,250h` advances to `1,450h` (`200h` elapsed, still below `225h` `DUE_SOON`), undergoes `admin_moderate_equipment_hours(..., 0, 'METER_REPLACEMENT', ..., 'JOB-MR-01')` -> `baseline_hours` resets to `0`, `carried_elapsed_hours = 200`; logging `50h` (`total 250h`) immediately triggers `'DUE'`!
   - **Snooze & Deterministic Expiry Policy (`D5`)**: Snooze `1–30` days (`0` or `31` rejected `22000`) holds `SNOOZED` silently during window; advancing/updating `snoozed_until <= now()` + evaluating clears `snoozed_until`/`snooze_note`, restores active `DUE`/`OVERDUE` severity, and emits `<= 1` notification (second evaluation emits `0` duplicates).
   - **`external_maintenance_logs` Chronology & Backdating Protection (`Gap 8`)**:
     - Same-day log (`service_date = CURRENT_DATE`) `> current` advances `equipment.operating_hours` (`'ADVANCED_CURRENT_METER'`) and resets target rule cycle (`'RESOLVED_EXTERNAL'`); `< current` fails `DECREASE_REQUIRES_ADMIN_CORRECTION`.
     - Back-dated log (`service_date < CURRENT_DATE`) with `meter_hours > current` retains as `'HISTORICAL_CONFLICT_RETAINED'` with `meter_sync_skipped_historical = true` and leaves `equipment.operating_hours` and newer rule anchors untouched!
     - Confirm `service_history` receives **0** rows from external logs (`verification_status = 'FARMER_REPORTED_UNVERIFIED'`).
   - **Breakdown Non-Reset (`Gap 8`) & Teardown Parity**: Inserting `'BREAKDOWN'` `service_history` row leaves preventive alerts untouched; `delete_user_account()` (both hard-delete and anonymize paths) and `reset_demo_data()` tear down M2 children cleanly with zero `23503` errors.
   - **Cross-User Isolation & DAC**: Unrelated farmer, technician, admin cannot call `snooze_preventive_alert` or `record_external_maintenance` for another farmer's machine (`42501`); direct `INSERT/UPDATE/DELETE` on all 4 M2 tables fails `42501` for `authenticated` and `service_role`; EN/HI/MR `phase15.ts` parity verified.

### 5.2 Multi-Topology Verification Gates (Tasks 2–4)
- Isolated PG17 Topologies: **A** (`#01..#51` as `supabase_admin`), **B** (`#01..#51` non-superuser `postgres` on `clean_pg`), **C1** (stateful `#01..#50 -> operational data -> #51` zero row loss), **C2** (`#01..#50 -> #51`), Statement-0 negative preflight (`42501`, `0` mutations), `npx eslint`, `npx tsc --noEmit`, `npm run build:staging`, `npm run build:production`, and full `npm test` (`0` fail, `0` skip).

---

## 6. Phased Task Breakdown (Tasks 1–5) & Open Decisions for Sign-Off

### 6.1 Implementation Sequence
- **Task 1 — Migration `#51` Authoring & Static Validation**: Author `20261111120000_phase15_m2_preventive_intelligence.sql`, verify ASCII/balance/ownership/preflight invariants locally.
- **Task 2 — Isolated PG17 4-Topology Verification**: Execute A, B, C1, C2, negative Statement-0 preflight, 29-table catalog parity, `seed.sql` replay, and M2 live smoke probes.
- **Task 3 — Permanent Automated Tests (`TEST-15-01F` Extension & `TEST-15-02`)**: Author `tests/phase-15-preventive-rules-and-alerts.test.mjs` and verify across Topologies A, B, C2 + full `npm test`.
- **Task 4 — Client Types, Services, Farmer UI & Trilingual Strings (`D9`)**: Update `types.ts`, `equipment.ts`, new `preventive-maintenance.ts`, `phase15.ts`, `farmer/equipment/$id.tsx`, `farmer/equipment/index.tsx`, `farmer/index.tsx`, plus static UI/service contract assertions, ESLint, `tsc --noEmit`, `build:staging`, and `build:production`.
- **Task 5 — M2 Implementation Report, Manual QA Checklist & `.planning/` Sync**: Final PG17 verification pass + reports under `docs/audits/phase-15/`.

### 6.2 Open Decisions Requiring Project Owner Sign-Off Before Task 1

| Decision ID | Question | Recommended Option | Impact |
|---|---|---|---|
| **M2-D1** | **Initial Seed Rows in `#51` (`§18` OEM/ICAR & Agronomy Gate)** | **Option 1A (Recommended): Schema & RPCs Only in `#51` (Zero Seeded Rules/Advisories) until OEM/ICAR Sources Archived** — `#51` deploys the 4 tables with `is_active DEFAULT false` and enforcement CHECKs cleanly; `TEST-15-02` validates active/inactive evaluation using test-scoped fixtures inside its transaction/DB; curated production rules & Vidarbha advisories arrive in a separate follow-up seed migration once primary OEM/ICAR citations (`source_verified = true`) and regional agronomy review (`agronomic_validated = true`) are archived. *(Alternative **1B**: dark-seed provisional candidate rows directly inside `#51` with `source_verified = false, agronomic_validated = false, is_active = false`, displaying a "No verified rules active yet" state until a later activation migration sets flags `true`.)* | Keeps unverified agronomic/OEM heuristics strictly out of permanent DDL until validated (`§18`), while letting M2 schema, RPCs, UI, and tests ship 100% cleanly now. |
| **M2-D2** | **Sub-Threshold `'METER_REPLACEMENT'` Carryover Tracking (`#47:1985` Gap 7 Fix)** | **Option 2A (Recommended): Add `'TRACKING'` Status & Forward-Update `admin_moderate_equipment_hours()` in `#51`** — Allow `'TRACKING'` inside `preventive_alert_states.status` (and unique index `uq_active_preventive_alert`), and forward-replace `admin_moderate_equipment_hours()` in `#51` so `'METER_REPLACEMENT'` captures `GREATEST(0, prev_meter - effective_anchor) + carried_elapsed_hours` across **all** active verified rules (including sub-threshold `'TRACKING'` rules at `200h < 225h` on a `250h` interval) before `equipment.baseline_hours` is overwritten. `'TRACKING'` rows stay hidden from Farmer "Due Alerts" badges until reaching `'DUE_SOON'`. *(Alternative **2B**: preserve `#47` `admin_moderate_equipment_hours()` unchanged, which leaves sub-`DUE_SOON` cycle hours uncarried across meter swaps.)* | Guarantees `§19 Gap 7`'s exact `1,450h -> 0h` meter-swap invariant passes without losing earned cycle progress. |
| **M2-D3** | **`fn_resolve_preventive_alerts_on_service_history()` Scope Boundary (`M2` vs. `M3`)** | **Option 3A (Recommended): Keep `#51` Strictly to 4 M2 Tables (`29` Total); Wire Dynamic M3 Check in `fn_resolve_preventive_alerts_on_service_history()`** — Deploy `fn_resolve_preventive_alerts_on_service_history()` (`AFTER INSERT ON service_history`) in `#51` checking dynamically via `to_regclass('public.preventive_service_packages')` / `pg_attribute` whether M3's `request_type` and `covered_rule_ids` exist; in M2, breakdown `service_history` inserts deterministically leave preventive alerts intact, and M3 (`#52`) activates `'PREVENTIVE'` package completion resolution without touching `fn_resolve_preventive_alerts_on_service_history()` again. *(Alternative **3B**: pull `repair_requests.request_type` and `service_history.covered_rule_ids` early into `#51`.)* | Keeps M3 schema columns cleanly isolated from M2 while verifying M2's breakdown non-reset trigger behavior immediately. |
