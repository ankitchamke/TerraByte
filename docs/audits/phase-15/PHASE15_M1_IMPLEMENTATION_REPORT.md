# TerraByte — Phase 15 Milestone M1 Implementation Report

**Date:** 2026-11-09  
**Branch:** `phase-15` (uncommitted working tree atop `034c377`)  
**Milestone Scope:** **Phase 15 Milestone M1 ONLY** — Operating-Hour Ledger & Governance, Option A & `'REQUESTED'` Lock, Server Lifecycle & `decline_repair_request()` RPCs, `submit_workshop_dropoff_repair()` Hardening (`BLK-B01`), `equipment` DAC/RLS & 3-Layer `terrabyte.equipment_op` Architecture (`BLK-B02`), and Strategy B `on_auth_user_created` Restoration  
**Authoritative Plan:** [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](./PHASE15_IMPLEMENTATION_PLAN.md)

---

## 1. Executive Summary & Strict Scope Boundaries

Phase 15 **Milestone M1** has been implemented and locally verified against disposable local PostgreSQL 17 databases (`Clean #01..#46 -> M1` and `Upgrade-Path -> M1`). All **443 / 443** automated tests across all **27** tracked suites (`tests/*.test.mjs`) pass with zero failures, zero skips, and zero edits to pre-existing tests, and both `npm run build:production` and `npm run build:staging` succeed with zero errors.

### Boundary Adherence Verification
- **Strict M1 Only (Zero M2–M6 Leakage):** Zero M2–M6 schema objects (`maintenance_profile`, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`, `preventive_service_packages`, `repair_checklist_items`, `offline_mutation_receipts`) or `public/sw.js` offline queues were created. Verified automatically by [`TEST-15-01E`](../../../tests/phase-15-hours-and-rls.test.mjs#L1212-L1284).
- **Environment Isolation:**
  - Existing Phase 14 database `terrabyte_phase14_m1_test` (`127.0.0.1:54332`, `Exited`) was **never** started, queried, or altered.
  - Stage 2 verified 46-migration clean baseline (`supabase_*_ubqgvhcfmrvnmrbllcom`, Postgres on `54422` / Kong on `54421`) and [`scratch/phase-15/*`](../../../scratch/phase-15/) artifacts remain **preserved**.
  - Temporary M1 verification container `terrabyte_phase15_m1_verify` (`localhost:54432`) was removed (`docker rm -f`) strictly after all PG17 tests and catalog parity queries passed.
  - Staging (`ubqgvhcfmrvnmrbllcom`) and Production (`hwdrypkvszwrcraujctw`) were **never** contacted; zero `supabase db push` or `--linked` commands were run.
- **Git & Repository Hygiene:** Zero Git mutations (`add`, `commit`, `push`, `rebase`, etc.) executed. Repository root remains strictly free of generated reports, checklists, or scratch scripts per [`AGENTS.md`](../../../AGENTS.md).
- **$0.00 Free-Tier Compliance:** Zero paid dependencies, third-party APIs, or billing changes introduced.

---

## 2. Pre-M1 Stage 1–3 Baseline & Strategy B Auth Foundation

Prior to M1 implementation, Stage 1–3 cleanly repaired historical clean-install compatibility across the 46-migration baseline (`Option B`) without introducing a squashed snapshot:

| Historical Migration | Stage 1 Compatibility Remediation |
| :--- | :--- |
| [`20260930000001_initial_schema.sql`](../../../supabase/migrations/20260930000001_initial_schema.sql) | Added missing `email` and `clerk_user_id` compatibility columns on `public.profiles` needed by `#10` (`20261001150000`) and downstream SQL references cleanly on empty PG17 builds. |
| [`20261001153500_set_demo_users_password.sql`](../../../supabase/migrations/20261001153500_set_demo_users_password.sql) | Preserved clean-install execution compatibility on empty databases lacking seeded staging auth rows. |
| [`20261029100000_phase9_1_parts_pickup.sql`](../../../supabase/migrations/20261029100000_phase9_1_parts_pickup.sql) | Normalized clean-install enum/type assumptions alongside `#29–#33` dependencies. |
| [`20261031170000_phase9_2_quote_catalog_and_inventory.sql`](../../../supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql) | Repaired single-transaction enum value visibility (`CANCELLATION_REQUESTED` safely committed prior to use in later migrations). |
| [`20261101140000_phase9_3_unavailable_parts_eta.sql`](../../../supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql) | Replaced invalid `'service_centre'` enum literal comparison against `public.user_role` with `'admin'`. |

---

## 3. Database & Security Architecture (`20261110000000_phase15_m1_hours_lifecycle_auth.sql`)

Migration [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](../../../supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`3,043` lines, `0` non-ASCII characters) delivers the complete M1 SQL foundation:

### 3.1 Operating-Hour Schema, Backfill & Ledger Tables
- **`public.equipment` M1 Extensions (Lines 285–310):**
  - `hours_updated_at TIMESTAMPTZ`
  - `hours_updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL`
  - `last_meter_source TEXT NOT NULL DEFAULT 'INITIAL_REGISTRATION'`
  - `baseline_hours INTEGER NOT NULL DEFAULT 0 CHECK (baseline_hours >= 0)`
  - `baseline_established_at DATE NOT NULL DEFAULT CURRENT_DATE`
  - `is_immobile BOOLEAN NOT NULL DEFAULT false`
  - `primary_crop TEXT` *(M1 grants farmer UPDATE on `(photo_url, primary_crop, updated_at)`; `maintenance_profile` remains strictly deferred to M2)*
- **Idempotent Backfill & Initial Trigger:**
  - Sets `baseline_hours = operating_hours, baseline_established_at = CURRENT_DATE`, backfills `'MIGRATION_BASELINE'` rows into `equipment_hour_logs` for every pre-existing machine lacking a baseline entry, and recomputes `equipment.is_immobile` across open immobile repairs.
  - `fn_log_initial_equipment_hours()` (`OWNER TO postgres`, `SECURITY DEFINER`, `SET search_path = ''`) fires `AFTER INSERT ON public.equipment` to append `'INITIAL_REGISTRATION'`.
- **Append-Only Ledger `public.equipment_hour_logs` (Lines 383–429):**
  - Whole-hour `INTEGER` (`0..100000`), strictly server-derived `entry_type` (`MIGRATION_BASELINE`, `INITIAL_REGISTRATION`, `FARMER_LOG`, `TECHNICIAN_WORKFLOW`, `COMPLETION_SIGN_OFF`, `EXTERNAL_MAINTENANCE_REPORT`, `ADMIN_CORRECTION`, `DEMO_SEED`) with **zero** client bypass flags (`p_entry_type` / `p_allow_correction` absent).
  - `correction_id REFERENCES public.equipment_hour_corrections(id) ON DELETE CASCADE` enabling clean hard-delete account teardown alongside `submitted_by ON DELETE SET NULL`.
- **Governance Table `public.equipment_hour_corrections` (Lines 312–382):**
  - Enforces strict separation between normal downward correction requests (`is_admin_moderation = false`, `proposed_hours < current_hours_at_request`, `moderation_category IS NULL`, trimmed `reason >= 10` chars) and audited bidirectional admin moderation (`is_admin_moderation = true`, `proposed_hours <> current_hours_at_request`, `moderation_category IN ('TYPO_REVERSAL', 'METER_REPLACEMENT', 'DISPUTED_READING_FIX')`, trimmed `reason >= 15` chars).
  - Enforces `chk_meter_replacement_evidence` (mandatory trimmed `evidence_reference >= 5` chars on `'METER_REPLACEMENT'`) and anonymization-safe `chk_correction_direction_and_scope` (`(reviewed_by IS NOT DISTINCT FROM requested_by)`).

### 3.2 Strategy B `on_auth_user_created` Trigger Restoration & Hardening
- Idempotently drops duplicate legacy `#35` trigger (`DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.profiles`) while preserving `tr_protect_profile_role`.
- Restores `handle_new_user()` (Lines 46–220) and `notify_admin_on_technician_registration()` (Lines 221–284) as **`OWNER TO postgres`**, **`SECURITY DEFINER SET search_path = ''`**, with `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` (`supabase_auth_admin` + `postgres` execute access only on `handle_new_user()`), and binds `on_auth_user_created` (`AFTER INSERT ON auth.users`).
- Handles Farmer self-registration, Technician registration (including single `/admin/technicians` notification), pre-provisioned Admin stubs (preserving `'admin'` role cleanly via linked stub), self-signup escalation attempts (clamped to `'farmer'`), and bare `auth.users (id, email)` inserts (skipping auto-provisioning safely when Strategy B metadata is absent).
- **Mandatory Hosted Deployment Gate (M6 / Phase 17):** Hosted Supabase projects restrict `auth.users` ownership (`supabase_auth_admin`); applying Strategy B DDL remotely must verify `auth.users` trigger ownership/privileges in SQL Editor or use documented fallback prior to remote rollout.

### 3.3 Option A Authorization, Pre-Acceptance `'REQUESTED'` Lock & Server RPCs (`B1–B4`, `BLK-B01`, `BLK-B02`)
All M1 mutations execute inside **`OWNER TO postgres` `SECURITY DEFINER SET search_path = ''`** RPCs following canonical parent-before-child ascending-UUID total lock order (`equipment -> repair_facilities -> repair_requests -> child tables`):

| Function | Owner / Security | Responsibility & Key Invariants Verified |
| :--- | :--- | :--- |
| `record_equipment_hours` | `postgres` / `DEF` | 4-arg signature `(p_equipment_id, p_recorded_hours INTEGER, p_repair_request_id UUID, p_notes TEXT)`; owning farmer OR currently assigned accepted active tech (`status NOT IN ('REQUESTED','CANCELLATION_REQUESTED','COMPLETED','CANCELLED')`); **blocks `admin`**, **blocks active Facility `OWNER`/`MANAGER` unless assigned `technician_id`**, **blocks invalid `p_repair_request_id` for BOTH farmers and techs**; monotonic & idempotent logging. |
| `request_equipment_hour_correction` | `postgres` / `DEF` | Downward-only typo correction (`< current`), Option A & `'REQUESTED'` / `'CANCELLATION_REQUESTED'` lock, `reason >= 10` chars, notifies `'admin'`. |
| `review_equipment_hour_correction` | `postgres` / `DEF` | Admin-only `APPROVE` / `REJECT`; Step 1 non-locking lookup then `equipment -> corrections` lock order; auto-rejects `STALE_CORRECTION_REQUEST` if `operating_hours` moved above proposed value; on `APPROVE`, sets `operating_hours` and appends `'ADMIN_CORRECTION'` ledger row. |
| `admin_moderate_equipment_hours` | `postgres` / `DEF` | Single-Admin audited bidirectional moderation (`TYPO_REVERSAL`, `METER_REPLACEMENT`, `DISPUTED_READING_FIX`), `reason >= 15` chars; `'METER_REPLACEMENT'` requires `evidence_reference >= 5` chars and re-anchors `baseline_hours = p_moderated_hours`, `baseline_established_at = CURRENT_DATE`; notifies farmer. |
| `submit_workshop_dropoff_repair` | `postgres` / `DEF` | **`BLK-B01` moved to M1**: `OWNER TO postgres` (changed from `supabase_admin`), enforces `v_equipment.is_immobile = FALSE` (`IMMOBILE_LOCK`), wraps `equipment.status = 'In Repair'` in nested-safe `'lifecycle_status'` subblock BEFORE `reserve_workshop_bay()`. |
| `create_breakdown_repair_request` | `postgres` / `DEF` | Server-authoritative Doorstep ticket + dispatch GPS + timeline + equipment `is_immobile`/`status` atomic transition + admin notifications. |
| `complete_repair` | `postgres` / `DEF` | Server-authoritative completion validating technician/admin authorization, pending quotes, blocking parts requisitions, and load testing (`is_testing = true`, `p_tested = true`), committing immutable `service_history` (`INV-${job_number}` with `×` rendered via `pg_catalog.chr(215)`), conditional `equipment` restoration, `fn_sync_equipment_immobility()`, and completion notifications. |
| `cancel_repair_request` | `postgres` / `DEF` | Farmer direct cancel (unassigned `'REQUESTED'`) or Admin operational cancel, releasing drop-off bay if present and restoring `equipment.status` / `is_immobile`. |
| `approve_repair_cancellation` | `postgres` / `DEF` | Governed `CANCELLATION_REQUESTED` Admin approval/denial preserving drop-off bay `'CLAIMED'` custody until workshop collection release while updating equipment status cleanly when no other active repairs exist. |
| `decline_repair_request` | `postgres` / `DEF` | **Approved `#37` migration**: preserves verified tech / admin authorization, `'REQUESTED'`-only lifecycle, `technician_id = NULL`, unique actor append to `declined_by`, `status_since` update, `'REQUESTED'` `repair_timeline` row, intact `repair_assignment_history` & post-decline former-tech RLS denial, and best-effort `admin` + `farmer` decline notifications. |
| `guard_equipment_mutation` | `postgres` / `INVOKER` | **3-layer `terrabyte.equipment_op` architecture (`B2`)**: Layer 1 `SECURITY INVOKER` (`CURRENT_USER = 'postgres'`), Layer 2 nested-safe `v_prev_op` save/restore around single DML statement (so `SET LOCAL` spoofing & unrelated `postgres` functions fail closed), Layer 3 strict per-op column & invariant allowlists (`hour_log`, `hour_correction`, `admin_moderation`, `meter_replacement_moderation`, `baseline_init`, `lifecycle_status`, `immobility_sync`, `governed_teardown`). |
| `guard_equipment_hour_logs_mutation` & `guard_equipment_hour_corrections_mutation` | `postgres` / `INVOKER` | Enforce append-only immutability while allowing strict anonymization (`submitted_by = NULL` / `requested_by, reviewed_by = NULL`) and delete gating solely under `CURRENT_USER = 'postgres'` AND `terrabyte.allow_governed_teardown = 'on'`. |
| `fn_sync_equipment_immobility` | `postgres` / `DEF` | Short-circuits on active non-terminal updates lacking immobility/terminal boundary change; recomputes `equipment.is_immobile` across ALL open repairs for `equipment_id`. |
| `delete_user_account` & `reset_demo_data` | `postgres` / `DEF` | Full Phase 1–15 FK-ordered hard-delete & historical anonymization without `23503`; demo-ID-scoped `reset_demo_data()` preserves real non-demo equipment and hour logs. |

### 3.4 Complete `equipment`, Ledger & Legacy Notes/Timeline Hardening (`BLK-B02`, `Gap 9`)
- Revoked ALL `UPDATE`/`DELETE`/`TRUNCATE`/protected-column DAC from `PUBLIC`, `anon`, `authenticated`, and `service_role` on `public.equipment`, overriding `#03 pg_default_acl` via explicit `REVOKE ALL` + selective `GRANT` on `equipment_hour_logs` and `equipment_hour_corrections`.
- Dropped legacy technician `UPDATE` RLS on `public.equipment` (leaving farmer-only `UPDATE` RLS with column grant strictly limited to `(photo_url, primary_crop, updated_at)`).
- Replaced permissive [`20260930000001#L463-L476`](../../../supabase/migrations/20260930000001_initial_schema.sql#L463-L476) `repair_notes` & `repair_timeline` `INSERT` RLS (`WITH CHECK (true)`) to enforce active participant/accepted status (`NOT IN ('REQUESTED','CANCELLATION_REQUESTED','COMPLETED','CANCELLED')`).
- Fixed two non-ASCII literals inside `20261110000000` (`chr(215)` multiplication sign in `complete_repair()` item strings and ASCII `-` in `decline_repair_request()`) so Windows PowerShell and UTF-8 `psql` produce zero mojibake across clean & upgrade databases.

---

## 4. Application, Service Layer & Localization Deliverables

| File | Role / Key M1 Changes |
| :--- | :--- |
| [`src/integrations/supabase/types.ts`](../../../src/integrations/supabase/types.ts) (`2,319` lines) | Updated Table/Function definitions for `equipment` M1 columns, `equipment_hour_logs`, `equipment_hour_corrections`, and all M1 RPCs. |
| [`src/lib/services/equipment.ts`](../../../src/lib/services/equipment.ts) (`557` lines) | Added `PRIMARY_CROPS`, `updateEquipmentProfile()`, `recordEquipmentHours()`, `requestEquipmentHourCorrection()`, `reviewEquipmentHourCorrection()`, `adminModerateEquipmentHours()`, `getEquipmentHourLogs()`, `getEquipmentHourCorrections()`, `getPendingHourCorrectionsAdmin()`, `getAllEquipmentForAdminModeration()`. |
| [`src/lib/services/repair-requests.ts`](../../../src/lib/services/repair-requests.ts) (`2,135` lines) | Delegated `createRepairRequest()`, `cancelRepairRequest()`, `approveCancellation()`, `declineRepairRequest()`, and `completeRepair()` atomically to server RPCs while retaining pre-flight TypeScript checks required by [`tests/parts-desk.test.mjs`](../../../tests/parts-desk.test.mjs). |
| [`src/lib/services/repair-notes.ts`](../../../src/lib/services/repair-notes.ts) (`341` lines) | Enforced `'REQUESTED'` and `'CANCELLATION_REQUESTED'`/`'COMPLETED'`/`'CANCELLED'` rejection inside [`addRepairNote()`](../../../src/lib/services/repair-notes.ts#L122). |
| [`src/lib/services/notifications.ts`](../../../src/lib/services/notifications.ts) (`365` lines) | Extended `isActionableServiceCentreNotification()` and `getNotificationCategory()` patterns so Admin bell displays hour correction requests cleanly. |
| [`src/lib/tb-store.ts`](../../../src/lib/tb-store.ts) (`2,359` lines) | Enforced pre-acceptance `'REQUESTED'` and terminal lock in mock `actions.addNote()`. |
| [`src/lib/i18n/phase15.ts`](../../../src/lib/i18n/phase15.ts) (`348` lines) & [`src/lib/i18n/index.tsx`](../../../src/lib/i18n/index.tsx) (`137` lines) | Full EN/HI/MR M1 localization namespace merged into `I18nProvider` with Devanagari translation coverage and strict separation from [`dictionaries/en.ts`](../../../src/lib/i18n/dictionaries/en.ts). |
| [`src/routes/farmer/equipment/index.tsx`](../../../src/routes/farmer/equipment/index.tsx) (`324` lines) & [`$id.tsx`](../../../src/routes/farmer/equipment/$id.tsx) (`614` lines) | Optional `primary_crop` support, current whole-hour meter badge, `LogHoursDialog` (with automatic downward correction request sub-flow when hours `< current`), and meter audit history timeline. |
| [`src/routes/technician/job/$id.tsx`](../../../src/routes/technician/job/$id.tsx) (`2,567` lines) | Pre-acceptance `'REQUESTED'` lock banner + `TechnicianHoursCard` rendered only when assigned & active (`ACCEPTED` / `QUOTE_PENDING` / `QUOTE_REVISED` / `IN_PROGRESS` / `WAITING_FOR_PARTS`). |
| [`src/components/admin/hour-governance-panel.tsx`](../../../src/components/admin/hour-governance-panel.tsx) (`332` lines) & [`src/routes/admin/index.tsx`](../../../src/routes/admin/index.tsx) (`742` lines) | Dedicated `<HourGovernancePanel />` with pending correction approve/reject actions, bidirectional single-Admin moderation drawer (`moderation_category`, `>= 15`-char reason, mandatory `evidence_reference` for `METER_REPLACEMENT`), and explicit read-only Admin routine hour notice. |
| [`tests/phase-15-hours-and-rls.test.mjs`](../../../tests/phase-15-hours-and-rls.test.mjs) (`1,284` lines) & [`tests/phase-15-auth-registration-regression.test.mjs`](../../../tests/phase-15-auth-registration-regression.test.mjs) (`336` lines) | Live PG17 test suites covering `TEST-15-01A..E` and Strategy B auth registration regressions. |

---

## 5. Verification Evidence & Test Results (Post-Final-Edit)

All verification commands below ran strictly after the final source, SQL, and test edits against isolated local PG17 databases (`localhost:54432`):

1. **Automated Test Suite — Clean PG17 (`#01..#46 -> M1`):**
   - Command: `$env:TEST_DATABASE_URL='postgresql://supabase_admin:postgres@localhost:54432/postgres'; npm test`
   - Result: **443 / 443 PASS** (`0` fail, `0` skipped, `0` cancelled; `4445.35ms`) across all **27** files in `tests/*.test.mjs`:
     - Preserved baseline (`25` existing files): **430 / 430 PASS**
     - [`tests/phase-15-hours-and-rls.test.mjs`](../../../tests/phase-15-hours-and-rls.test.mjs): **6 / 6 PASS** (`TEST-15-01A` Option A/tech/farmer/admin/custody/corrections/moderation; `TEST-15-01B` `(a)–(g)` PG17 DAC/RLS/GUC attack matrix + `service_role` blocks; `TEST-15-01C` B1 lifecycle + `decline_repair_request()` + `submit_workshop_dropoff_repair()` + multi-repair immobility + `delete_user_account()` + `reset_demo_data()`; `TEST-15-01D` EN/HI/MR Devanagari parity; `TEST-15-01E` TS contracts & zero M2 schema leakage)
     - [`tests/phase-15-auth-registration-regression.test.mjs`](../../../tests/phase-15-auth-registration-regression.test.mjs): **7 / 7 PASS** (enabled `on_auth_user_created` on `auth.users`, `postgres` ownership & `search_path=""`, hardened function grants, Farmer signup, Technician signup + single notification, pre-provisioned Admin stub link, self-signup escalation clamp, Strategy B bare insert)
2. **Automated Test Suite — Upgrade-Path PG17 (`upgrade_m1`):**
   - Command: `$env:TEST_DATABASE_URL='postgresql://supabase_admin:postgres@localhost:54432/upgrade_m1'; npm test`
   - Result: **443 / 443 PASS** (`0` fail, `0` skipped, `0` cancelled; `4071.47ms`).
3. **Dynamic PG17 RLS & Function Parity Inspection:**
   - **25 / 25** `public.*` tables verified with `rowsecurity = t` and `>= 1` policy across both `postgres` and `upgrade_m1` (`23` Phase 1–14 tables + `equipment_hour_logs` + `equipment_hour_corrections`).
   - All **19** M1/remediated functions verified in `pg_proc`: `3` `guard_*` functions run `SECURITY INVOKER` (`prosecdef = f`), and `16` RPCs/sync/auth functions run `OWNER TO postgres` `SECURITY DEFINER` (`prosecdef = t`, `search_path=""`). Zero `'??'` artifacts in M1 functions; `0` non-ASCII characters in `20261110000000_phase15_m1_hours_lifecycle_auth.sql`.
4. **Build, TypeScript & ESLint:**
   - `npm run build:production`: **PASS** (`3.38s` client, `2.48s` SSR, `1.70s` Nitro `vercel` preset, `0` errors).
   - `npm run build:staging`: **PASS** (`2.90s` client, `2.44s` SSR, `1.11s` Nitro `vercel` preset, `0` errors).
   - `npx eslint` on new/clean M1 files (`types.ts`, `phase15.ts`, `equipment.ts`, `notifications.ts`, `repair-notes.ts`, `hour-governance-panel.tsx`, `farmer/equipment/*`, both `phase-15-*.test.mjs` suites): **0 errors, 0 warnings**. M1 diff hunks across `i18n/index.tsx`, `tb-store.ts`, `admin/index.tsx`, `technician/job/$id.tsx`, and `repair-requests.ts` introduced **0** TS errors and **0** ESLint errors (pre-existing untouched lines in unrelated files retain legacy strict-`tsconfig` / `prettier` / `no-explicit-any` debt and were left out of M1 scope).

---

## 6. Pending Downstream Work & Pre-Deployment Gates

- **Phase 15 M2–M6 (Not Started):** M2 OEM/ICAR-gated rules & Vidarbha crop advisories (requires source archival & agronomy validation), M3 preventive service packages, M4 checklists & SW read cache, M5 Tech-only IndexedDB sync, and M6 environment reconciliation (`TEST-15-02..06`).
- **Carried-Forward Gates for M6 / Phase 17:**
  1. Hosted Supabase `auth.users` trigger ownership/privileges check for `on_auth_user_created` prior to staging/production rollout.
  2. Pre-existing Phase 13 `BLK-B04` (`guard_technician_profile_mutation()` ownership mismatch) and Phase 11 `20261103120000` `search_path = public, pg_temp` forward hardening audit under `ADR-010`.
  3. **`ADR-009`** staging gate prior to remote staging (`ubqgvhcfmrvnmrbllcom`) exposure; Production (`hwdrypkvszwrcraujctw`) remains exclusively Phase 17.
