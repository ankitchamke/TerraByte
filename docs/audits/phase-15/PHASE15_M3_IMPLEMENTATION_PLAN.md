# TerraByte Phase 15 — Milestone M3 (Curated Preventive Service Packages & Immediate 1-Click Booking): Implementation Plan (Revision R1)

**Document ID:** `PHASE15_M3_IMPLEMENTATION_PLAN`  
**Revision:** `R1` (Pre-Implementation Design & Contract Audit — Awaiting Project Owner Decisions `M3-D1..M3-D3`)  
**Target Forward Migration:** `#52` (`supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql`)  
**Parent Specification:** [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](./PHASE15_IMPLEMENTATION_PLAN.md) (`M3`, `D6`, `D9`, `D10`, `B1`, `B3`, `Gap 8`, `TEST-15-03`)  
**Baseline State:** Phase 15 Milestones M1 & M2 Complete & Committed (`#47`–`#51`, `51` cumulative migrations, `29` RLS-protected public tables, `494 / 494` passing tests across `28` suites on PG17 Topologies A, B & C2)  
**Scope Exclusion:** M4 (Structured Inspection Checklists & Static SW/IndexedDB Cache), M5 (Technician-Only Offline Sync), M6 (Staging Reconciliation & Gate S1), and Phase 16 UI/UX Redesign remain **strictly out of scope**.

---

## 1. Executive Summary & Approved Policy Alignment (`D6`, `D9`, `D10`)

Milestone M3 delivers **Curated Preventive Service Packages & Immediate 1-Click Booking** atop M1's tamper-resistant lifecycle RPCs (`#47`–`#50`) and M2's preventive rule/alert engine (`#51`):

1. **Curated Scope-Only Package Catalog (`D6`, `Gap 8`)**:
   - Introduces `public.preventive_service_packages` representing platform-curated preventive packages (`package_code`, `maintenance_profile`, `rule_id`, `covered_rule_ids UUID[]`, `season_tag`, `i18n_key`, `title_en`, `description_en`, `scope_items JSONB`, `checklist_template JSONB`, `estimated_turnaround_label`, `requires_quote = true`).
   - Strictly enforces **zero hardcoded or guaranteed fixed monetary prices** (`D6`). Technicians still perform on-site/bay inspection, issue itemized quotations (`quotes` / `quote_items`), and require mandatory farmer approval prior to chargeable repair execution, preserving all Phase 13/14 load-test, offline payment-clearance, and custody handover gates.
2. **Provisional Inactive-by-Default Governance (`Gap 8`, `M2-D1` Continuity)**:
   - Mirrors M2's `preventive_maintenance_rules` and `vidarbha_crop_advisories` governance: `preventive_service_packages.is_active` defaults strictly to **`FALSE`**, and zero unverified pre-seeded package rows ship in `#52`.
   - A `BEFORE INSERT OR UPDATE` trigger **`fn_validate_preventive_package()`** blocks setting `is_active = TRUE` unless `covered_rule_ids` is non-empty AND every referenced rule exists in `public.preventive_maintenance_rules` with `is_active = TRUE AND source_verified = TRUE` and matching `maintenance_profile`.
3. **Immediate 1-Click Booking & `24h` Workshop Bay Atomicity (`D6`, `D10`, `B1`, `B3`)**:
   - Invoking `public.book_preventive_service_package()` immediately creates an active `'REQUESTED'` ticket (`request_type = 'PREVENTIVE'`)—**never** a future-scheduled calendar appointment (`D10`).
   - `DOORSTEP` bookings enter Phase 14 OSRM workshop-origin matching immediately; `WORKSHOP_DROPOFF` bookings atomically reserve a **24-hour** bay via `public.reserve_workshop_bay(v_repair_id, p_facility_id, INTERVAL '24 hours')` inside the same PostgreSQL transaction (`D10`: preserves 1 farmer renewal & deferred `#19` cumulative bay cap). Any bay failure (`CAPACITY_EXHAUSTED`, inactive/unapproved workshop, `IMMOBILE_LOCK`) rolls back the entire transaction cleanly with zero orphan repairs, status mutations, or linked alerts.
4. **Preventive Alert Lifecycle Discipline (`#51` + `M3`)**:
   - Booking links matching open alert rows (`preventive_alert_states.linked_repair_request_id = v_repair_id`) **without** resolving alerts early.
   - Alerts transition cleanly to `'RESOLVED_TERRABYTE'` **only** upon `complete_repair()` -> `service_history` insertion via `#51`'s `fn_resolve_preventive_alerts_on_service_history()`.
   - Cancelling or releasing an uncompleted preventive repair invokes `fn_unlink_cancelled_preventive_alert()` to clear `linked_repair_request_id = NULL`, leaving the alert actionable (`DUE_SOON | DUE | OVERDUE | SNOOZED`) while restoring `equipment.status = 'Operational'` (iff zero other open repairs remain) and syncing `equipment.is_immobile`.

---

## 2. Live Repository Cross-Check Findings (`#47`–`#51` & `src/`)

Inspection of committed migrations and source files confirmed the following exact integration points and subtle defects `#52` must resolve cleanly:

1. **100% Dynamic Hook Parity Confirmed in `#51` (`fn_resolve_preventive_alerts_on_service_history`)**:
   - `#51:1270-1358` dynamically checks `to_regclass('public.preventive_service_packages')` and `pg_attribute` for `repair_requests.request_type`, and executes:
     ```sql
     SELECT r.request_type, r.farmer_id, COALESCE(p.covered_rule_ids, '{}'::uuid[])
     FROM public.repair_requests r
     LEFT JOIN public.preventive_service_packages p ON p.id = r.preventive_package_id
     WHERE r.id = $1
     ```
   - M3's exact table name (`public.preventive_service_packages`), column names (`repair_requests.request_type`, `repair_requests.preventive_package_id`, `preventive_service_packages.covered_rule_ids UUID[]`), and `#49` `complete_repair()` `service_history` insert already match `#51`'s dynamic hook 100%—zero edits to `#49` or `#51` are required.
2. **ABBA Lock & Ownership Drift Uncovered in Phase 14 `release_cancelled_workshop_equipment()`**:
   - Current live implementation in `20261108210000:431-555` is still owned by `supabase_admin` (missing `OWNER TO postgres` & `SET search_path = ''` hardening parity), reads `repair_requests` -> locks `repair_facilities` -> locks `repair_requests` **without** locking `equipment` first (`B3`), and does not unlink cancelled preventive alerts or verify conditional `equipment.status` / `is_immobile` restoration.
   - `#52` must forward-replace `release_cancelled_workshop_equipment()` (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`, `PUBLIC`/`anon` revoked) to follow canonical `equipment FOR UPDATE -> repair_facilities FOR UPDATE -> repair_requests FOR UPDATE`, defensively clear `preventive_alert_states.linked_repair_request_id = NULL`, release bay custody, and synchronize `equipment.status` / `is_immobile`.
3. **Server-Derived `equipment.is_immobile` & `submit_workshop_dropoff_repair()` Hardening Check (`#47`)**:
   - `#47:2029-2225` forward-hardened `submit_workshop_dropoff_repair()` (`OWNER TO postgres`, rejecting both `p_is_immobile IS TRUE` and `v_equipment.is_immobile IS TRUE` under canonical `equipment -> repair_facilities -> repair_requests -> facility_bay_reservations` lock order).
   - `#52` forward-updates `submit_workshop_dropoff_repair()` to: (a) derive authoritative `v_derived_immobile := (COALESCE(p_is_immobile, FALSE) OR COALESCE(v_equipment.is_immobile, FALSE) OR EXISTS (open immobile repair))` cleanly while checking `v_equipment.status IN ('Operational', 'Needs Attention')`; (b) explicitly record `request_type = 'BREAKDOWN'` + `repair_timeline` `'REQUESTED'` intake entry; and (c) execute identically alongside `book_preventive_service_package()` under `fn_sync_equipment_immobility()`.
4. **`public.repair_requests` Table Ownership, Column DAC & Direct `INSERT` Spoofing Gap**:
   - Per Phase 13 (`20261106160000:2193-2221`), `public.repair_requests` already revokes table-level `UPDATE, DELETE` from `authenticated` and grants column-level `UPDATE` only to 16 explicit operational columns (`excluded19Tables` preserves its existing table owner without changing `ALTER TABLE ... OWNER TO postgres`).
   - `#49` (`20261110180000:190`) reinforced this with `REVOKE UPDATE (completion_details) ON public.repair_requests FROM authenticated, anon;`.
   - **Critical Finding (`M3-D2`):** Direct PostgREST `INSERT` (`"Farmers can create repair requests"` in `20260930000001:375-378`) only verifies `WITH CHECK (farmer_id = public.current_profile_id())`. Revoking `UPDATE` alone on `request_type` / `preventive_package_id` does **not** stop an authenticated client from forging `supabase.from('repair_requests').insert({ ..., request_type: 'PREVENTIVE', preventive_package_id })`. `#52` must pair column `UPDATE` revocation with a `BEFORE INSERT OR UPDATE` trigger guard (`guard_repair_request_preventive_columns()`).
5. **Cancellation & Release Hook Wiring (`cancel_repair_request`, `approve_repair_cancellation`, `release_cancelled_workshop_equipment`)**:
   - Wiring **`trg_unlink_cancelled_preventive_alert` (`AFTER UPDATE OF status ON public.repair_requests`)** automatically unlinks alerts on ANY transition to `'CANCELLED'`. Forward-updating `cancel_repair_request()`, `approve_repair_cancellation()`, and `release_cancelled_workshop_equipment()` in `#52` additionally guarantees deterministic lock order and defensive cleanup for already-cancelled custody checkouts.
6. **`complete_repair()` & `PrototypeStatusCard` Check**:
   - `#49:431-525` inserts `service_history` with `repair_request_id`, firing `#51`'s trigger cleanly without altering `complete_repair()`.
   - `src/components/prototype-status-card.tsx#L86` still displays `"Preventive maintenance packages"` under `"Still under development:"` and requires alignment per `PHASE15_IMPLEMENTATION_PLAN.md` (§5 M3 & §12 exit criteria — surfaced in `M3-D3`).

---

## 3. Exact Forward Migration `#52` Specification

**Target File:** `supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql`  
**Invariants:** Pure 7-bit ASCII; balanced `$tag$` dollar-quoting; **zero edits** to migrations `#01`–`#51`; all new/redefined routines `OWNER TO postgres` with `SET search_path = ''` and `REVOKE ALL FROM PUBLIC, anon`.

### 3.1 Statement-0 Read-Only PG17 Ownership & Privilege Preflight
Executes before any DDL (`RAISE EXCEPTION ... USING ERRCODE = '42501'` on mismatch, zero partial catalog mutations):
- Verifies execution role is `postgres` or `supabase_admin` (`rolsuper = true`).
- Verifies schemas `public` and `auth`, role `postgres`, and required baseline tables (`equipment`, `repair_requests`, `repair_facilities`, `facility_bay_reservations`, `service_history`, `preventive_maintenance_rules`, `preventive_alert_states`, `external_maintenance_logs`) exist.
- Verifies M1/M2 aligned tables (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`, `equipment_hour_logs`, `equipment_hour_corrections`, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`) are owned by `postgres` when executed by non-superuser `postgres` (`relowner <> CURRENT_USER` -> `42501`), while explicitly preserving `repair_requests` in `excluded19Tables` (verifying `pg_has_role(..., 'USAGE')` / superuser alteration capability without forcing owner change).
- Verifies prerequisite routines (`resolve_maintenance_profile`, `evaluate_equipment_maintenance_alerts`, `fn_resolve_preventive_alerts_on_service_history`, `reserve_workshop_bay`, `submit_workshop_dropoff_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `release_cancelled_workshop_equipment`, `fn_sync_equipment_immobility`, `reset_demo_data`, `delete_user_account`) exist before `#52` redefines or references them.

### 3.2 DDL: `public.preventive_service_packages` (`29 -> 30` Public Tables) + Validation Trigger
Immediately overrides `#03 pg_default_acl` (`OWNER TO postgres`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated, service_role`, `GRANT SELECT ... TO authenticated`, `ENABLE ROW LEVEL SECURITY`):

```sql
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
```

- **RLS Policy (`SELECT` only for clients):**
  `"Preventive packages view policy"` (`FOR SELECT TO authenticated USING (is_active = TRUE OR public.current_user_role()::text IN ('admin', 'service_centre'))`).
- **Trigger Function `public.fn_validate_preventive_package()` (`BEFORE INSERT OR UPDATE`, `SECURITY INVOKER SET search_path = ''`, `OWNER TO postgres`):**
  - On `NEW.is_active = TRUE`:
    1. Rejects empty or NULL `covered_rule_ids` (`pg_catalog.coalesce(pg_catalog.cardinality(NEW.covered_rule_ids), 0) = 0`) with `'PACKAGE_REQUIRES_COVERED_RULES'` (`SQLSTATE 23514`).
    2. Rejects any `covered_rule_ids` element missing from `public.preventive_maintenance_rules` or failing `r.is_active = TRUE AND r.source_verified = TRUE` (`'PACKAGE_CONTAINS_UNVERIFIED_OR_INACTIVE_RULE'`, `23514`).
    3. Rejects any referenced rule where `r.maintenance_profile IS DISTINCT FROM NEW.maintenance_profile` (`'PACKAGE_RULE_PROFILE_MISMATCH'`, `23514`).
    4. If `NEW.rule_id IS NOT NULL`, verifies `NEW.rule_id = ANY(NEW.covered_rule_ids)` (`'PACKAGE_PRIMARY_RULE_NOT_COVERED'`, `23514`).
  - Also maintains `NEW.updated_at = pg_catalog.now()` on `UPDATE`.

### 3.3 `public.repair_requests` Extension, Column DAC & Preventive Spoofing Guard
- **Schema Columns (`excluded19Tables` ownership untouched):**
  ```sql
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
      CHECK (request_type <> 'BREAKDOWN' OR (preventive_package_id IS NULL AND preventive_alert_id IS NULL));
  ```
  *(Note: Using `request_type <> 'BREAKDOWN' OR (...)` safely handles hypothetical future package deletion via `ON DELETE SET NULL` while `book_preventive_service_package()` + trigger guard guarantee every `'PREVENTIVE'` ticket has a non-null `preventive_package_id`. See Decision `M3-D1` regarding `preventive_alert_id`.)*
- **Index for Preventive Package & Trigger Lookup:**
  `CREATE INDEX IF NOT EXISTS idx_repair_requests_request_type ON public.repair_requests(equipment_id, request_type) WHERE status NOT IN ('COMPLETED', 'CANCELLED');`
  `CREATE INDEX IF NOT EXISTS idx_repair_requests_preventive_pkg ON public.repair_requests(preventive_package_id) WHERE preventive_package_id IS NOT NULL;`
- **Explicit Column DAC (`M1-HIGH-02` parity):**
  `REVOKE UPDATE (request_type, preventive_package_id, preventive_alert_id) ON public.repair_requests FROM authenticated, anon;`
- **Preventive Column Direct-`INSERT` & Mutation Guard (`M3-D2`):**
  `CREATE OR REPLACE FUNCTION public.guard_repair_request_preventive_columns()` (`BEFORE INSERT OR UPDATE ON public.repair_requests`, `SECURITY INVOKER SET search_path = ''`, `OWNER TO postgres`, `REVOKE ALL ... FROM PUBLIC, anon`):
  - On `INSERT`: if `NEW.request_type IS DISTINCT FROM 'BREAKDOWN' OR NEW.preventive_package_id IS NOT NULL OR NEW.preventive_alert_id IS NOT NULL`, strictly requires `CURRENT_USER = 'postgres' AND pg_catalog.current_setting('terrabyte.repair_op', true) = 'book_preventive_package'`, otherwise `RAISE EXCEPTION 'DIRECT_PREVENTIVE_INSERT_DISALLOWED' USING ERRCODE = '42501'`.
  - On `UPDATE`: if any of `request_type`, `preventive_package_id`, or `preventive_alert_id` changed (`IS DISTINCT FROM OLD.*`), strictly rejects with `42501` unless either `(CURRENT_USER = 'postgres' AND current_setting('terrabyte.equipment_op', true) = 'governed_teardown')` OR clearing FK references on `ON DELETE SET NULL` cleanly to `NULL` while preserving existing `request_type`.

### 3.4 `public.book_preventive_service_package(...)` RPC Contract
```sql
CREATE OR REPLACE FUNCTION public.book_preventive_service_package(
  p_equipment_id UUID,
  p_package_id UUID,
  p_delivery_mode TEXT,
  p_facility_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_preventive_alert_id UUID DEFAULT NULL
) RETURNS JSONB
```
- **Attributes:** `LANGUAGE plpgsql`, `SECURITY DEFINER`, `SET search_path = ''`, `OWNER TO postgres`, `REVOKE ALL FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated, service_role`.
- **Canonical Execution & Lock Order:**
  1. Verify caller (`public.current_profile_id()`, role `IN ('farmer', 'admin', 'service_centre')`, reject `NULL`/`'technician'` with `42501`).
  2. Validate `p_equipment_id IS NOT NULL`, `p_package_id IS NOT NULL`, `p_delivery_mode IN ('DOORSTEP', 'WORKSHOP_DROPOFF')`; enforce `(p_delivery_mode = 'DOORSTEP' AND p_facility_id IS NULL)` and `(p_delivery_mode = 'WORKSHOP_DROPOFF' AND p_facility_id IS NOT NULL)` (`22000`).
  3. **Canonical Lock Step 1 (`equipment FOR UPDATE`):** Lock `public.equipment`; verify `FOUND` (`02000`), verify ownership (`farmer` role must match `v_eq.farmer_id`), verify zero open repairs (`NOT EXISTS (... status NOT IN ('COMPLETED', 'CANCELLED'))` -> `'EQUIPMENT_IN_REPAIR'`), and verify `v_eq.status IN ('Operational', 'Needs Attention')` (rejecting `'In Repair'`).
  4. **Authoritative Server-Derived Immobility Check:** Compute `v_derived_immobile := COALESCE(v_eq.is_immobile, FALSE) OR EXISTS (SELECT 1 FROM public.repair_requests r WHERE r.equipment_id = p_equipment_id AND r.is_immobile IS TRUE AND r.status NOT IN ('COMPLETED', 'CANCELLED'))`. If `v_derived_immobile IS TRUE AND p_delivery_mode = 'WORKSHOP_DROPOFF'`, fail with `'IMMOBILE_LOCK'` (`22000`).
  5. **Package & Profile Verification:** Fetch `public.preventive_service_packages`; verify `FOUND` (`02000`), `is_active = TRUE` (`'PACKAGE_INACTIVE'`), `cardinality(covered_rule_ids) > 0`, zero missing/unverified/inactive covered rules (`'PACKAGE_UNVERIFIED'`), and `v_pkg.maintenance_profile = public.resolve_maintenance_profile(v_eq.type, v_eq.maintenance_profile)` (`'PROFILE_MISMATCH'`, isolating `'Thresher'` from `'Harvester'`).
  6. If `p_preventive_alert_id IS NOT NULL`: verify row belongs to `p_equipment_id`, `status IN ('TRACKING', 'DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')`, and `rule_id = ANY(v_pkg.covered_rule_ids)` (`22000`).
  7. **Canonical Lock Step 2 (`repair_facilities FOR UPDATE`, if `WORKSHOP_DROPOFF`):** Lock facility row, verify `FOUND` (`02000`) and `is_active AND drop_off_approved` (`'FACILITY_UNAVAILABLE'`).
  8. **Equipment Status Transition:** Save `v_prev_eq_op`, run `SET LOCAL terrabyte.equipment_op = 'lifecycle_status'`, set `equipment.status = 'In Repair'`, restore `v_prev_eq_op` in `BEGIN ... EXCEPTION WHEN OTHERS`.
  9. **Canonical Lock Step 3 (`repair_requests` INSERT):** Generate collision-safe `job_number` (`'TB-xxxx'`), resolve non-null `v_location` cleanly (`v_facility.village, v_facility.tahsil` or `v_farmer.village` fallback `'Registered Farm Location'`), insert row under `SET LOCAL terrabyte.repair_op = 'book_preventive_package'` save/restore (`request_type = 'PREVENTIVE'`, `preventive_package_id = p_package_id`, `preventive_alert_id = p_preventive_alert_id`, `delivery_mode = p_delivery_mode`, `is_immobile = v_derived_immobile`, `facility_id`, `symptoms = ARRAY[v_pkg.title_en]`).
  10. **Canonical Lock Step 4 (`reserve_workshop_bay()` + Alert Link + Audit + Notifications):**
      - If `p_delivery_mode = 'WORKSHOP_DROPOFF'`, invoke `v_res := public.reserve_workshop_bay(v_repair_id, p_facility_id, INTERVAL '24 hours')`. If `v_res IS NULL OR (v_res->>'success')::boolean IS NOT TRUE`, raise `'BAY_RESERVATION_FAILED'` (`22000`) causing complete atomic TX rollback.
      - Lock matching open alerts on `public.preventive_alert_states` (`equipment_id = p_equipment_id AND rule_id = ANY(v_pkg.covered_rule_ids) AND status IN ('DUE_SOON', 'DUE', 'OVERDUE', 'SNOOZED')` `ORDER BY id FOR UPDATE`) and set `linked_repair_request_id = v_repair_id, updated_at = pg_catalog.now()` (leaving alert `status` active until `service_history` completes).
      - Insert `'REQUESTED'` audit row in `public.repair_timeline` and admin notification in `public.notifications`.
  11. Return JSONB `{ success: true, repair_id, job_number, request_type: 'PREVENTIVE', preventive_package_id, delivery_mode, reservation }`.

### 3.5 Alert Unlink Trigger & Forward-Hardened Lifecycle RPCs (`B1`, `B3`)
1. **`public.fn_unlink_cancelled_preventive_alert()` (`AFTER UPDATE OF status ON public.repair_requests`):**
   - `OWNER TO postgres`, `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon`.
   - When `NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED'`: updates `public.preventive_alert_states SET linked_repair_request_id = NULL, updated_at = pg_catalog.now() WHERE linked_repair_request_id = NEW.id;` (preserving current alert `status`, `snoozed_*`, and `cycle_anchor_*`).
2. **Forward-Updated `public.cancel_repair_request()` & `public.approve_repair_cancellation()`:**
   - Preserves 100% of `#47` checks, canonical `equipment -> repair_facilities -> repair_requests -> facility_bay_reservations` lock order, bay cancellation, conditional `equipment.status = 'Operational'` restore, and notifications; firing `trg_unlink_cancelled_preventive_alert` AND explicitly clearing `linked_repair_request_id = NULL` inside the locked TX.
3. **Forward-Updated `public.release_cancelled_workshop_equipment()` (Closing Phase 14 `B3` & Ownership Drift):**
   - Upgraded to **`OWNER TO postgres`**, `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated, service_role`.
   - Step 0: non-locking lookup of `(equipment_id, facility_id)` from `repair_requests`.
   - Step 1: Lock **`public.equipment FOR UPDATE`**; verify `FOUND`.
   - Step 2: Lock **`public.repair_facilities FOR UPDATE`** (if non-null).
   - Step 3: Lock **`public.repair_requests FOR UPDATE`**; re-verify `equipment_id`, `delivery_mode = 'WORKSHOP_DROPOFF'`, `dropped_off_at IS NOT NULL`, `status = 'CANCELLED'`, `handover_status <> 'RELEASED'`, and Admin or active Facility `OWNER`/`MANAGER` authorization (`42501` otherwise).
   - Step 4: Set `handover_status = 'RELEASED'`, release `facility_bay_reservations`, defensively clear `preventive_alert_states.linked_repair_request_id = NULL WHERE linked_repair_request_id = p_repair_request_id`, restore `equipment.status = 'Operational'` (inside `terrabyte.equipment_op = 'lifecycle_status'` save/restore) iff zero other non-terminal repairs remain, recompute `equipment.is_immobile` safely via `terrabyte.equipment_op = 'immobility_sync'` iff needed, and record `repair_timeline` audit note.
4. **Forward-Updated `public.submit_workshop_dropoff_repair()` (`B1`, `B3`):**
   - Retains `#47`'s 12-parameter signature & `OWNER TO postgres` contract, computes server-derived `v_derived_immobile` (`equipment.is_immobile` OR any open immobile repair) to guarantee `v_derived_immobile = FALSE` regardless of `p_is_immobile`, enforces `v_equipment.status IN ('Operational', 'Needs Attention')`, inserts `request_type = 'BREAKDOWN'`, and logs `'REQUESTED'` breakdown timeline entry cleanly.

### 3.6 Teardown & Demo Reset Continuity (`reset_demo_data()` & `delete_user_account()`)
Forward-replace both `#51` routines preserving 100% of `#48`/`#50`/`#51` logic, `M1-MED-02/03`, and lock ordering:
- In `reset_demo_data()`: delete `preventive_alert_states` (`linked_repair_request_id` / `equipment_id` / `farmer_id`) strictly before `repair_requests`, `external_maintenance_logs`, and `equipment`; preserve catalog `preventive_service_packages` cleanly without seeding unverified active rows.
- In `delete_user_account()`: preserve anonymize-vs-hard-delete branches cleanly; delete user-owned `preventive_alert_states` before `repair_requests` / `external_maintenance_logs` / `equipment` so `preventive_alert_id ON DELETE SET NULL` and `linked_repair_request_id ON DELETE SET NULL` execute with zero `23503` FK violations.

---

## 4. Frontend, Service Layer & Trilingual EN/HI/MR Specification (`D9`)

1. **`src/integrations/supabase/types.ts`:**
   - Add `preventive_service_packages` (`Row`, `Insert`, `Update`, `Relationships`), `repair_requests.request_type`, `repair_requests.preventive_package_id`, `repair_requests.preventive_alert_id`, and `book_preventive_service_package` RPC signature.
2. **`src/lib/services/preventive-maintenance.ts`:**
   - Export `PreventiveServicePackageRow`, `PreventivePackageScopeItem`, `BookPreventivePackageInput`, `BookPreventivePackageResult`.
   - Export `getVerifiedPackagesForProfile(resolvedProfile: string): Promise<PreventiveServicePackageRow[]>` (filtering `is_active = true`, ordered by `sort_order`; cleanly returns `[]` when dormant per `M2-D1`).
   - Export `bookPreventiveServicePackage(input: BookPreventivePackageInput): Promise<BookPreventivePackageResult>` wrapping `supabase.rpc("book_preventive_service_package", ...)` and mapping server codes (`IMMOBILE_LOCK`, `EQUIPMENT_IN_REPAIR`, `PACKAGE_INACTIVE`, `PACKAGE_UNVERIFIED`, `PROFILE_MISMATCH`, `FACILITY_UNAVAILABLE`, `BAY_RESERVATION_FAILED`, `CAPACITY_EXHAUSTED`, `DIRECT_PREVENTIVE_INSERT_DISALLOWED`) in `mapPreventiveRpcError()`.
3. **`src/lib/services/repair-requests.ts`:**
   - Update `getRepairRequestById()` / `RepairRequestDetail` select join to fetch optional `preventive_package:preventive_package_id(id, package_code, title_en, description_en, scope_items, estimated_turnaround_label, requires_quote)` so `/farmer/repair/$id` displays curated package scope cleanly.
4. **`src/lib/i18n/phase15.ts`:**
   - Add synchronized `en` / `hi` / `mr` namespace `preventivePackages` (strict 100% key parity and Devanagari regex validation on all `hi`/`mr` leaf strings): card title/subtitle, dormant notice (`noActivePackages`), quote disclaimer (`"Curated Service Scope — Technician provides an itemized quote for your approval before chargeable work."`), delivery mode selector (`DOORSTEP` / `WORKSHOP_DROPOFF`), `24h` bay hold hint, immobile lock notice, 1-click booking confirmation CTA, and `/farmer/repair/$id` Preventive Service badge & scope summary labels.
5. **Farmer Portal Routes:**
   - [`src/routes/farmer/equipment/$id.tsx`](../../src/routes/farmer/equipment/$id.tsx): Render curated Preventive Service Packages card matching `resolveMaintenanceProfileClient(e.type, e.maintenance_profile)` with clean dormant state when empty (`[]`), plus `<BookPreventivePackageDialog />` (choosing `DOORSTEP` or `WORKSHOP_DROPOFF` + approved `getDropOffApprovedFacilities()` selector when `!e.is_immobile`, locking to `DOORSTEP` when `e.is_immobile === true`, showing scope checklist & quote disclaimer, and navigating to `/farmer/repair/$id` on booking success).
   - [`src/routes/farmer/repair/$id.tsx`](../../src/routes/farmer/repair/$id.tsx): Render Preventive Maintenance ticket badge (`request_type === 'PREVENTIVE'`) and read-only curated `scope_items` & turnaround summary card, while reusing existing Phase 13/14 quoting, chat, workshop drop-off bay UI, and cancellation flow untouched.
   - [`src/components/prototype-status-card.tsx`](../../src/components/prototype-status-card.tsx#L86): Align `"Preventive maintenance packages"` copy per approved Decision `M3-D3`.

---

## 5. Verification & PG17 Test Plan (`TEST-15-03` + Extended `TEST-15-01F`)

1. **Extend `TEST-15-01F` in [`tests/phase-15-hours-and-rls.test.mjs`](../../tests/phase-15-hours-and-rls.test.mjs):**
   - Assert exact **`30`** RLS-protected `public.*` tables (`29` M1/M2 + `preventive_service_packages`), `OWNER TO postgres` & `#03` ACL mask (`authenticated SELECT` only, zero `service_role`/`anon`/`PUBLIC`) on `preventive_service_packages`.
   - Assert `repair_requests` retains untouched `excluded19Tables` ownership while `request_type`, `preventive_package_id`, and `preventive_alert_id` hold `has_column_privilege('authenticated' | 'anon', 'public.repair_requests', col, 'UPDATE') = false`.
   - Assert all new/updated `#52` routines (`fn_validate_preventive_package`, `guard_repair_request_preventive_columns`, `book_preventive_service_package`, `fn_unlink_cancelled_preventive_alert`, `release_cancelled_workshop_equipment`, `submit_workshop_dropoff_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `reset_demo_data`, `delete_user_account`) hold `OWNER TO postgres`, `SET search_path = ''`, and `PUBLIC`/`anon` execute revocation.
2. **New Permanent `TEST-15-03` Suite (`tests/phase-15-packages-and-booking.test.mjs`):**
   - **`TEST-15-03A` (Package Catalog & Validation Trigger):** `0` pre-seeded rows, `is_active DEFAULT false`, `fn_validate_preventive_package()` rejects empty `covered_rule_ids`, missing/unverified/inactive rules, `maintenance_profile` mismatch, and `requires_quote = false`.
   - **`TEST-15-03B` (`Thresher` Isolation, DAC & Direct-`INSERT` Spoofing Block):** Cross-profile booking rejected (`PROFILE_MISMATCH`); non-owner farmer & technician rejected (`42501`); direct PostgREST `INSERT` or `UPDATE` setting `request_type = 'PREVENTIVE'` or `preventive_package_id` fails closed (`42501`).
   - **`TEST-15-03C` (Immediate `DOORSTEP` Booking & Immobility Lock):** `'Operational'` / `'Needs Attention'` book cleanly to `'In Repair'`; `'In Repair'` rejects (`EQUIPMENT_IN_REPAIR`); server-derived `equipment.is_immobile = TRUE` blocks `'WORKSHOP_DROPOFF'` (`IMMOBILE_LOCK`) while allowing `'DOORSTEP'`.
   - **`TEST-15-03D` (`24h` `WORKSHOP_DROPOFF` Bay Reservation & Atomic TX Rollback):** Valid drop-off booking reserves 24h bay cleanly; exhausted bay capacity (`CAPACITY_EXHAUSTED`), inactive facility, or unapproved facility rolls back the ENTIRE booking transaction atomically (`equipment.status`, zero repair row, zero alert link).
   - **`TEST-15-03E` (Cancellation & Physical Release Unlink Recovery + Concurrency):** Cancelling via `cancel_repair_request()`, `approve_repair_cancellation()`, or physical custody release via `release_cancelled_workshop_equipment()` (under canonical `equipment -> repair_facilities -> repair_requests` lock order) clears `preventive_alert_states.linked_repair_request_id = NULL`, keeps alert open (`DUE_SOON`/`DUE`/`OVERDUE`), and restores `equipment.status = 'Operational'` cleanly iff no other active repair exists.
   - **`TEST-15-03F` (End-to-End Preventive Lifecycle -> Quote -> Load Test -> `complete_repair()` -> `RESOLVED_TERRABYTE`):** Full workflow verifies itemized quote (`D6`), load-test gate, `service_history` creation, automatic alert resolution via `#51`'s trigger (`RESOLVED_TERRABYTE`, `anchor_service_history_id` set, `carried_elapsed_hours = 0`), and `delete_user_account()` / `reset_demo_data()` teardown continuity.
   - **`TEST-15-03G` (Offline Static i18n EN/HI/MR Parity & UI/Service Contracts):** `preventivePackages` key parity & Devanagari integrity (`[\u0900-\u097F]`) + UI/service contract assertions.
3. **Required Execution Gates (Prior to Task 5 Closure):**
   - Disposable PG17 4-topology matrix (`A` clean `supabase_admin`, `B` non-superuser `postgres` on `clean_pg`, `C1` stateful `#01..#51 -> data -> #52`, `C2` upgrade `#01..#51 -> #52`), Statement-0 negative `42501` preflight probe, `seed.sql` x2 idempotency, `eslint`, `tsc --noEmit`, `npm run build:staging`, `npm run build:production`, and full `npm test` (`0` fail, `0` skip) across Topologies A, B, and C2, followed by container destruction.

---

## 6. Phased Task Breakdown (Tasks 1–5) & Open Decisions

- **Task 1 (Authorized after Plan Approval):** Author `#52` (`supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql`) + static AST validator under `scratch/phase-15/m3-verify/`.
- **Task 2:** Run 4-topology PG17 verification matrix (`A`, `B`, `C1`, `C2`), Statement-0 negative probe, `seed.sql` x2 check, and live M3 smoke probes; publish `PHASE15_M3_TASK2_VERIFICATION_REPORT.md`.
- **Task 3:** Extend `TEST-15-01F` (`30` tables, `repair_requests` column DAC, `#52` routines) and author `TEST-15-03` (`tests/phase-15-packages-and-booking.test.mjs`).
- **Task 4:** Implement `types.ts`, `preventive-maintenance.ts`, `repair-requests.ts`, EN/HI/MR `phase15.ts` keys, Farmer UI (`/farmer/equipment/$id`, `/farmer/repair/$id`, and `PrototypeStatusCard` per `M3-D3`), and run full ESLint/`tsc`/builds/PG17 A/B/C2 `npm test`.
- **Task 5 (Gated on `0` failures & `0` skips):** Author `PHASE15_M3_IMPLEMENTATION_REPORT.md` and synchronize `.planning/*` docs.

### Decisions Requiring Project Owner Sign-Off Before Task 1

| Decision ID | Topic | Options | Recommended |
|---|---|---|---|
| **`M3-D1`** | **`repair_requests.preventive_alert_id` Column (`1:1` trigger ref vs. `N:1` via `preventive_alert_states`)** | **Option 1A:** Add `request_type`, `preventive_package_id`, **and** optional `preventive_alert_id` (matching `PHASE15_IMPLEMENTATION_PLAN.md:416`) while linking all matching covered rules in `preventive_alert_states.linked_repair_request_id`.<br>**Option 1B:** Add only `request_type` and `preventive_package_id`, relying solely on `preventive_alert_states.linked_repair_request_id`. | **Option 1A** *(full spec parity + `ON DELETE SET NULL` safety + multi-rule linkage intact)* |
| **`M3-D2`** | **Direct PostgREST `INSERT` Anti-Spoofing on `repair_requests`** | **Option 2A:** Keep existing `'BREAKDOWN'` `INSERT` RLS untouched (preserving legacy tests) and add `BEFORE INSERT OR UPDATE` trigger `guard_repair_request_preventive_columns()` blocking direct client `INSERT`/`UPDATE` of `'PREVENTIVE'` / `preventive_package_id` (`42501`).<br>**Option 2B:** Revoke table `INSERT` on `public.repair_requests` from `authenticated` completely. | **Option 2A** *(zero risk to legacy breakdown tests while closing PostgREST `INSERT` spoofing)* |
| **`M3-D3`** | **`PrototypeStatusCard` Copy Update (`prototype-status-card.tsx#L86`)** | **Option 3A:** Update `"Preventive maintenance packages"` line cleanly in M3 Task 4 (e.g., move/reframe to `"Verified preventive rule catalog & offline sync (in progress)"`) per `PHASE15_IMPLEMENTATION_PLAN.md:194,652`.<br>**Option 3B:** Leave `PrototypeStatusCard` untouched until M5/Gate S1 when OEM/ICAR rules & offline sync ship. | **Option 3A** *(matches M3 exit criteria while staying accurate about `M2-D1` rule activation)* |
