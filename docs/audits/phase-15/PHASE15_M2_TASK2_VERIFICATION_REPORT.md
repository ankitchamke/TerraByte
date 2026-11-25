# TerraByte Phase 15 — Milestone M2 Task 2 Verification Report

**Date:** 2026-11-25  
**Target Migration:** `supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql` (`#51`)  
**Line Count / SHA-256:** `2309` lines / `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57`  
**Verification Script:** `scratch/phase-15/m2-verify/run_task2_m2.mjs`  
**Summary Artifact:** `scratch/phase-15/m2-verify/task2_summary.json`

---

## 1. Pre-Task-2 Refinements & Discoveries Fixed in `#51`

1. **`record_external_maintenance()` Historical Lower-Bound Expansion:**
   - Expanded `SELECT ... INTO v_eq` to include `e.baseline_established_at` and `e.year`.
   - Replaced `p_service_date < v_eq.created_at::date` with `LEAST(v_eq.created_at::date, COALESCE(v_eq.baseline_established_at, v_eq.created_at::date), pg_catalog.make_date(v_eq.year, 1, 1))` (still rejecting `> CURRENT_DATE`), enabling newly registered equipment to record pre-registration external services back to registration/baseline/year-of-manufacture.
2. **`get_equipment_vidarbha_advisories()` Case-Insensitive Crop Matching:**
   - Normalized comparison using `NULLIF(pg_catalog.btrim(v_eq.primary_crop), '') IS NULL OR EXISTS (SELECT 1 FROM pg_catalog.unnest(a.applicable_crops) AS c(crop) WHERE UPPER(pg_catalog.btrim(c.crop)) IN ('ALL', UPPER(pg_catalog.btrim(v_eq.primary_crop))))`.
3. **PG17 Catalog & Security Hardening Caught During Task 2:**
   - **Enum Cast Fix (`22P02`):** Replaced `'service_centre'::public.user_role` casts in the 4 new M2 table RLS policies with `public.current_user_role()::text IN ('admin', 'service_centre')` (matching `#47`), because `public.user_role` enum strictly defines `'farmer' | 'technician' | 'admin'`.
   - **Statement-0 Preflight Expansion:** Updated Statement-0's `pg_tables` ownership loop to check both `v_aligned_tables` and `v_required_tables` so non-superuser `postgres` execution against a `supabase_admin`-owned `#01..#50` DB deterministically fails closed with `SQLSTATE 42501`.
   - **Trigger Function `PUBLIC`/`anon` Revoke:** Added explicit `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon;` to all 3 M2 trigger functions (`guard_equipment_mutation()`, `guard_external_maintenance_logs_mutation()`, `fn_resolve_preventive_alerts_on_service_history()`), completing strict `PUBLIC`/`anon` revocation across all 11 `#51` routines.

`node scratch/phase-15/m2-verify/validate_migration_51.mjs` exited `0` (all 7 invariant groups passed) after the final edit to `#51`.

---

## 2. Isolated PG17 4-Topology Verification Matrix & Statement-0 Probe

All checks executed against disposable local Docker PostgreSQL 17 (`public.ecr.aws/supabase/postgres:17.11.0.011`) instances:

| Gate | Configuration | Outcome | Evidence |
|---|---|---|---|
| **Topology A** | Clean replay `#01..#51` as `supabase_admin` on `postgres` | **PASS** (`51/51`) | `scratch/phase-15/m2-verify/A/replay.log` |
| **Topology B** | Clean replay `#01..#51` as non-superuser `postgres` on `clean_pg` | **PASS** (`51/51`) | `scratch/phase-15/m2-verify/B/replay.log` |
| **Topology C2** | Clean upgrade `#01..#50 -> #51` as `supabase_admin` | **PASS** (`50 + 1 = 51`) | `scratch/phase-15/m2-verify/C2/replay.log` |
| **Topology C1** | Stateful upgrade `#01..#50 -> seed operational rows -> #51` | **PASS** (`0` row loss across all 8 tracked tables) | `scratch/phase-15/m2-verify/C1/replay.log` |
| **Negative Statement-0 Probe 1** | Execute `#51` as non-superuser `postgres` against `supabase_admin`-owned `#01..#50` DB | **PASS** (`SQLSTATE 42501`: `M2 Preflight: Tableowner is supabase_admin, expected postgres`) | `scratch/phase-15/m2-verify/probe/preflight_probe.json` (`25` tables / `85` procs / `26` triggers before & after; `0` mutations) |
| **Negative Statement-0 Probe 2** | Execute Statement-0 block under `SET ROLE authenticated` | **PASS** (`SQLSTATE 42501`: `M2 Preflight: Unsupported migration execution role: authenticated`) | `scratch/phase-15/m2-verify/probe/preflight_probe.json` |
| **`supabase/seed.sql` Replay** | Replayed twice consecutively on refreshed Topology A | **PASS** (x2 idempotent) | `task2_summary.json` |

---

## 3. Catalog, RLS, Ownership, ACL & `M2-D1` Parity Across A, B, C1, C2

Verified identically across all 4 topologies (`A`, `B`, `C1`, `C2`):
- **29 Public Tables (`25` prior + `4` M2 tables):** Every table has `relrowsecurity = true` and `>= 1` RLS policy.
- **Ownership Parity:** All `4` M2 tables (`preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`) + all `6` aligned M1 tables are owned by `postgres`; `excluded19Tables` remain untouched (`supabase_admin` on `A/C1/C2`, `postgres` on `B`).
- **`#03 pg_default_acl` Override:** `aclexplode(relacl)` confirms all `4` M2 tables grant `SELECT` strictly to `authenticated`, with zero privileges for `PUBLIC`, `anon`, or `service_role`.
- **11 `#51` Routines:** Verified `OWNER TO postgres`, `SET search_path = ''`, expected `SECURITY DEFINER` (`9` routines) vs `SECURITY INVOKER` (`guard_equipment_mutation`, `guard_external_maintenance_logs_mutation`, `resolve_maintenance_profile`), zero `PUBLIC`/`anon` `EXECUTE`, and exact `authenticated`/`service_role` execute grants.
- **`M2-D1` Option 1A:** `0` pre-seeded rows in `preventive_maintenance_rules` and `vidarbha_crop_advisories`; `chk_rule_verified_before_activation` and `chk_advisory_validated_before_activation` both reject unverified/unvalidated active inserts with `SQLSTATE 23514`.

---

## 4. Live M2 Smoke Probes (Topology A)

All `6` live smoke probe suites executed against test-scoped verified rule/advisory fixtures on disposable Topology A (`scratch/phase-15/m2-verify/smoke_probes.log`):

1. **`M2-D4` Thresher Isolation — PASS:** `resolve_maintenance_profile('Harvester', 'THRESHER') = 'Thresher'`. At `+95h` elapsed (`500 -> 595`) triggers `SMOKE-TH-100` (`100h` rule) `DUE_SOON`; at `+210h` elapsed (`710`) triggers ONLY `SMOKE-TH-100` (`OVERDUE`) and `0` `'Harvester'` (`200h` `SMOKE-HV-200`) alerts.
2. **`M2-D5` Baseline Anchoring, Alert Progression, Notification Dedup & Snooze Expiry — PASS:** High-hour tractor anchored at `1240h` emits `0` Day-1 alerts (`evalD5Init.active_alerts = 0`); advancing to `1465 -> 1490 -> 1515` progresses `DUE_SOON -> DUE -> OVERDUE` with `1` notification per escalation and `0` duplicates on re-evaluation (`evalD5Dedup.notifications_sent = 0`). `snooze_preventive_alert(..., 7)` holds `'SNOOZED'` silently (`0` notifications); once `snoozed_until <= now()`, `evaluate_equipment_maintenance_alerts()` clears snooze fields, restores `'OVERDUE'`, emits `1` notification (`snoozed_resumed = 1`), and emits `0` on subsequent evaluation.
3. **`M2-D2` Option 2A Sub-Threshold `'METER_REPLACEMENT'` Carryover — PASS:** Tractor anchored at `1250h` runs to `1450h` (`200h < 225h`, `0` alerts prior to swap). `admin_moderate_equipment_hours(..., 0, 'METER_REPLACEMENT', ...)` resets `equipment.operating_hours = 0, baseline_hours = 0` and snapshots `'TRACKING'` with `carried_elapsed_hours = 200`. At `+10h` (`210h` total) remains `'TRACKING'` (`active_alerts = 0, notifications_sent = 0`); at `+25h` (`225h` total) promotes to `'DUE_SOON'` (`active_alerts = 1, notifications_sent = 1`).
4. **`record_external_maintenance()` Chronology & Lower-Bound Check — PASS:** Same-day `520h` report advances `equipment.operating_hours = 520` (`ADVANCED_CURRENT_METER`), sets `RESOLVED_EXTERNAL`, and writes `0` rows to `service_history`. Back-dated `2024-06-15` report (`< created_at::date`, `>= make_date(2022, 1, 1)`) at `600h` succeeds with `HISTORICAL_CONFLICT_RETAINED`, `meter_sync_skipped_historical = true`, `rule_reset = false`, and leaves `operating_hours = 520` unmutated. Pre-manufacture `2020-01-01` date fails with `SQLSTATE 22000`.
5. **`get_equipment_vidarbha_advisories()` Seasons & Case-Insensitive Crop Filter — PASS:** Under `'COTTON'` machine (`applicable_crops` mixed `{COTTON}`, `{Cotton, Soybean}`, `{ALL}`), May returns `ADV-PK-COT`, August returns `ADV-MS-MIX` (`core_peak_month = 8`), October returns `ADV-HR-ALL`, and February returns `0` rows.
6. **`M2-D3` Breakdown Non-Reset & `#50` Teardown Continuity — PASS:** Completing a `'BREAKDOWN'` `service_history` repair on the `OVERDUE` tractor leaves its open alert status `'OVERDUE'`. Both `delete_user_account()` anonymization (`anonymized = true`, `anonAlertsRemaining = 0`, retained `external_maintenance_logs = 2`) and hard-delete `ELSE` branch (`anonymized = false`, `hardProfCnt = 0`, `hardAlertCnt = 0`, `hardExtCnt = 0`), plus `reset_demo_data()` (`equipment_reset = 3`, `demoAlertsAfter = 0`, `demoExtAfter = 0`), execute cleanly with `0` `23503` FK errors.

---

## 5. `npm test` Run Against Pristine Topology A

Executed `npm test` against pristine Topology A (`postgresql://supabase_admin:postgres@localhost:54481/postgres`) without modifying any test files (per Task 2 boundary):

- **Result:** `484` tests executed (`tests/*.test.mjs`): **`482` pass, `0` skipped, `2` failed** (log: `scratch/phase-15/m2-verify/test_run.log`).
- **Exact Failure Breakdown:** The single underlying failing test is `TEST-15-01F` at `tests/phase-15-hours-and-rls.test.mjs:1674` (`AssertionError: Expected exact 25 RLS-protected public tables — 29 !== 25`), plus its enclosing parent suite count (`Phase 15 M1 Live PostgreSQL Suite`).
- **Expected Plan Alignment:** `docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_PLAN.md` (§5.1, Task 3) explicitly schedules updating `TEST-15-01F` (`25 -> 29` public tables and adding `maintenance_profile` to `eqColAcls`) in **Task 3**. Every existing behavioral, RPC, RLS, DAC, and Phase 15 M1 test passed (`482/482` non-`TEST-15-01F` assertions).

---

## 6. Teardown Proof, Immutable Checksums & Git Cleanliness

- **Temporary Containers Destroyed:** `terrabyte_m2_a`, `terrabyte_m2_b`, `terrabyte_m2_c1`, `terrabyte_m2_c2`, `terrabyte_m2_probe` all destroyed (`docker ps -a` shows zero `terrabyte_m2_*` containers).
- **Baseline Stack Preserved:** `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) and sibling local Supabase containers remained healthy and untouched.
- **Immutable Checksums Preserved (`#47`–`#50`):**
  - `#47` `20261110000000_phase15_m1_hours_lifecycle_auth.sql`: `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` *(unchanged)*
  - `#48` `20261110120000_phase15_m1_high01_facility_owner_deletion.sql`: `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` *(unchanged)*
  - `#49` `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`: `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` *(unchanged)*
  - `#50` `20261111000000_phase15_m1_med_cleanup.sql`: `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` *(unchanged)*
- **Git State:** `git diff --cached --stat` empty; no modifications to `src/*`, `tests/*.test.mjs`, `.planning/*`, or `#47`–`#50`.

**STOPPING AT TASK 2 BOUNDARY:** Awaiting Project Owner review and authorization before starting Task 3 (`TEST-15-01F` `29`-table/`maintenance_profile` update and `TEST-15-02` `tests/phase-15-preventive-rules-and-alerts.test.mjs`).
