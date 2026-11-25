# TerraByte Phase 15 — Milestone M3 Task 2 Verification Report

**Date:** 2026-11-25  
**Target Migration:** `supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql` (`#52`)  
**Line Count / SHA-256:** `2120` lines / `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0`  
**Verification Scripts:** `scratch/phase-15/m3-verify/validate_migration_52.mjs`, `scratch/phase-15/m3-verify/run_task2_m3.mjs`  
**Summary Artifact:** `scratch/phase-15/m3-verify/task2_summary.json`

---

## 1. Static Validation & Pre-Task-2 PL/pgSQL Fix Verified in `#52`

1. **`validate_migration_52.mjs` (`exit 0`):**
   - Pure 7-bit ASCII (`0` non-ASCII chars), balanced `$$` blocks (`11` pairs), zero `pg_catalog.` prefix on grammar-native SQL keywords (`COALESCE`, `EXTRACT`, `GREATEST`, `LEAST`), and valid `current_user_role()::text IN ('admin', 'service_centre')` comparisons.
   - Statement-0 PG17 read-only preflight block (`SQLSTATE 42501`), `#03 pg_default_acl` override on `public.preventive_service_packages`, zero `ALTER TABLE ... OWNER TO` on all `excluded19Tables` (preserving `public.repair_requests` ownership), `OWNER TO postgres` + `SET search_path = ''` + `REVOKE ALL ... FROM PUBLIC, anon` across all `10` `#52` routines, zero pre-seeded package rows (`M2-D1`), and `M3-D1` (`Option 1A`) / `M3-D2` (`Option 2A`) DAC & trigger guards verified.
2. **PL/pgSQL `RECORD` Assignment Safety Fix in `book_preventive_service_package()` (`DOORSTEP` Branch):**
   - Live smoke testing caught `SQLSTATE 55000: record "v_facility" is not assigned yet` when evaluating `COALESCE(CASE WHEN p_delivery_mode = 'WORKSHOP_DROPOFF' THEN ... v_facility.village ...)` during a `'DOORSTEP'` booking. Resolved by initializing `v_location TEXT := NULL`, computing facility location strictly inside `IF p_delivery_mode = 'WORKSHOP_DROPOFF' THEN ...`, and resolving `v_location := COALESCE(v_location, NULLIF(pg_catalog.btrim(v_farmer.village), ''), 'Nagpur District')`.

---

## 2. Isolated PG17 4-Topology Verification Matrix & Statement-0 Probes

All checks executed against disposable local Docker PostgreSQL 17 (`public.ecr.aws/supabase/postgres:17.11.0.011`) instances:

| Gate | Configuration | Outcome | Evidence |
|---|---|---|---|
| **Topology A** | Clean replay `#01..#52` as `supabase_admin` on `postgres` | **PASS** (`52/52`) | `scratch/phase-15/m3-verify/A/replay.log` |
| **Topology B** | Clean replay `#01..#52` as non-superuser `postgres` on `clean_pg` | **PASS** (`52/52`) | `scratch/phase-15/m3-verify/B/replay.log` |
| **Topology C2** | Clean upgrade `#01..#51 -> #52` as `supabase_admin` | **PASS** (`51 + 1 = 52`) | `scratch/phase-15/m3-verify/C2/replay.log` |
| **Topology C1** | Stateful upgrade `#01..#51 -> seeded rows -> #52` | **PASS** (`0` row loss: `equipment=1`, `repair_requests=1`, `rules=1`, `alerts=1`; existing repair defaults cleanly to `request_type='BREAKDOWN'`) | `scratch/phase-15/m3-verify/C1/replay.log` |
| **Negative Statement-0 Probe 1** | Execute `#52` as non-superuser `postgres` against `supabase_admin`-owned `#01..#51` DB | **PASS** (`SQLSTATE 42501`: `M3 Preflight: Tableowner is supabase_admin, expected postgres`; `29` tables / `92` procs / `28` triggers before & after; `0` mutations) | `task2_summary.json` |
| **Negative Statement-0 Probe 2** | Execute Statement-0 block under `SET ROLE authenticated` | **PASS** (`SQLSTATE 42501`: `M3 Preflight: Unsupported migration execution role: authenticated`) | `task2_summary.json` |
| **`supabase/seed.sql` Replay** | Replayed twice consecutively as `postgres` with `governed_teardown` GUCs on refreshed Topology A | **PASS** (`x2` idempotent) | `task2_summary.json` |

---

## 3. 30-Table Catalog, RLS, Ownership, DAC & Routine Parity Across A, B, C1, C2

Verified identically across all 4 topologies (`A`, `B`, `C1`, `C2`):
- **30 Public Tables (`29` M1/M2 + `1` M3):** Every table has `relrowsecurity = true` and `>= 1` RLS policy.
- **Ownership Parity:** `preventive_service_packages` + all `10` aligned M1/M2 tables owned by `postgres`; `excluded19Tables` (including `repair_requests`) remain untouched (`supabase_admin` on `A/C1/C2`, `postgres` on `B`).
- **`#03 pg_default_acl` Override:** `aclexplode` confirms `preventive_service_packages` grants `SELECT` strictly to `authenticated`, with zero privileges for `PUBLIC`, `anon`, or `service_role`.
- **`M3-D1` / `M3-D2` `repair_requests` Column DAC:** `has_column_privilege('authenticated'|'anon', 'public.repair_requests', col, 'UPDATE') = false` for `request_type`, `preventive_package_id`, and `preventive_alert_id`.
- **`M2-D1` Continuity:** `0` pre-seeded rows in `preventive_service_packages`; `is_active` defaults `false`; `requires_quote = true`.
- **10 `#52` Routines:** Verified `OWNER TO postgres`, `SET search_path = ''`, expected `prosecdef` (`9` `SECURITY DEFINER`, `1` `SECURITY INVOKER`: `guard_repair_request_preventive_columns`), zero `PUBLIC`/`anon` `EXECUTE`, and exact `authenticated`/`service_role` execute grants.

---

## 4. Live M3 Smoke Probes (Topology A)

All `7` live smoke probe suites executed cleanly on disposable Topology A (`task2_summary.json`):
1. **`packageValidation` — PASS:** `fn_validate_preventive_package()` rejected empty `covered_rule_ids` (`23514 PACKAGE_REQUIRES_COVERED_RULES`), unverified rules even on `is_active = false` (`23514 PACKAGE_CONTAINS_UNVERIFIED_OR_INACTIVE_RULE`), and a `'Thresher'` package referencing a `'Harvester'` rule (`23514 PACKAGE_RULE_PROFILE_MISMATCH`).
2. **`spoofingAndBreakdownCompat` (`M3-D2` Option 2A) — PASS:** `authenticated` direct `INSERT` setting `request_type = 'PREVENTIVE'` or `preventive_package_id` failed closed (`42501 DIRECT_PREVENTIVE_INSERT_DISALLOWED`), direct `UPDATE` on preventive columns failed closed (`42501`), while direct `'BREAKDOWN'` `INSERT` continued working cleanly.
3. **`immobileAndDoorstepCancel` — PASS:** `'Thresher'` equipment rejected `'Harvester'` packages (`PROFILE_MISMATCH`); setting `equipment.is_immobile = TRUE` blocked `'WORKSHOP_DROPOFF'` (`IMMOBILE_EQUIPMENT_DOORSTEP_ONLY`) while allowing `'DOORSTEP'` booking (`1` linked alert); `cancel_repair_request()` cleared `linked_repair_request_id = NULL` (keeping alert `'OVERDUE'`) and restored `equipment.status = 'Operational'`.
4. **`atomicBayRollback` — PASS:** `'WORKSHOP_DROPOFF'` against an occupied full-capacity facility (`BAY_RESERVATION_FAILED`) and an unapproved facility (`FACILITY_UNAVAILABLE`) rolled back the entire transaction atomically (`equipment.status = 'Operational'`, `0` open repair rows, `linked_repair_request_id IS NULL`).
5. **`workshopReleaseUnlink` (`B3` Lock & Release Recovery) — PASS:** Checked-in `'WORKSHOP_DROPOFF'` preventive repair -> `approve_repair_cancellation()` -> `release_cancelled_workshop_equipment()` (canonical `equipment -> repair_facilities -> repair_requests` lock order) confirmed `handover_status = 'RELEASED'`, `equipment_restored = true`, alert `linked_repair_request_id IS NULL`, and alert still active (`'OVERDUE'`).
6. **`endToEndResolution` (`D6` + `#51` Hook) — PASS:** Successful `'WORKSHOP_DROPOFF'` booking -> `admin_dispatch_technician()` -> `ACCEPTED` -> `create_quote_atomic()` -> farmer approval -> `record_load_test_signoff()` -> `complete_repair()` inserted `service_history`, triggering `#51`'s `fn_resolve_preventive_alerts_on_service_history()` to transition ONLY the package's covered rule to `'RESOLVED_TERRABYTE'` (`anchor_service_history_id = service_history_id`) while leaving the uncovered `'Tractor'` rule open (`'OVERDUE'`).
7. **`teardownParity` — PASS:** `delete_user_account()` anonymization (`anonymized = true`), hard delete (`anonymized = false`), and `reset_demo_data()` (`success = true`) executed cleanly with `0` `23503` FK errors.

---

## 5. `npm test` Run Against Pristine Topology A

Executed full existing `npm test` against pristine Topology A (`postgresql://supabase_admin:postgres@localhost:54501/postgres`) without modifying any `.test.mjs` files:
- **Result (`scratch/phase-15/m3-verify/test_run.log`):** `493` total checks: **`491` pass, `0` skipped, `2` failed**.
- **Exact Failure Breakdown:** `TEST-15-01F` at `tests/phase-15-hours-and-rls.test.mjs:1691` (`AssertionError: Expected exact 29 RLS-protected public tables — 30 !== 29`) plus its enclosing parent suite count — expected until Task 3 extends `TEST-15-01F` for `30` tables and authors `TEST-15-03`.

---

## 6. Container Teardown Proof, Immutable Checksums & Git Boundary Compliance

- **Temporary Containers Destroyed:** `terrabyte_m3_a`, `terrabyte_m3_b`, `terrabyte_m3_c1`, `terrabyte_m3_c2`, `terrabyte_m3_probe` all destroyed (`2026-11-25T10:57:31.327Z`; `docker ps -a` shows zero `terrabyte_m3_*` containers).
- **Baseline Container Preserved:** `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) Up and healthy.
- **Immutable Checksums (`#47`–`#51` Unchanged):**
  - `#47` `20261110000000_phase15_m1_hours_lifecycle_auth.sql`: `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`
  - `#48` `20261110120000_phase15_m1_high01_facility_owner_deletion.sql`: `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146`
  - `#49` `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`: `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23`
  - `#50` `20261111000000_phase15_m1_med_cleanup.sql`: `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62`
  - `#51` `20261111120000_phase15_m2_preventive_intelligence.sql`: `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57`
- **Task 1 Deliverable (`#52`):**
  - `#52` `20261111180000_phase15_m3_preventive_packages.sql`: **`2120` lines** / SHA-256 `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0`.
- **Git State:** `git diff --cached --stat` empty; zero modifications to `src/*`, `tests/*.test.mjs`, `.planning/*`, or `#47`–`#51`.

**STOPPING AT TASK 2 BOUNDARY:** Awaiting Project Owner review and authorization before starting Task 3 (`TEST-15-01F` `30`-table/`repair_requests` DAC update and `TEST-15-03`).
