# TerraByte Phase 15 — Milestone M6 Task 1 Pre-Flight Report

**Report ID:** `PHASE15_M6_TASK1_PREFLIGHT_REPORT`  
**Date:** 2026-11-26  
**Scope Executed:** Milestone M6 **Task 1 ONLY** (Read-Only Remote Staging Audit, Verified `pg_dump` Backup & Restore Test, Local PG17 Drift-Clone D)  
**Approved Task 1 Decisions:** `M6-D1` (`Option 1A`), `M6-D2` (`Option 2A`), `M6-D3` (`Option 3A`)  
**Remote Staging (`ubqgvhcfmrvnmrbllcom`) Status:** **READ-ONLY INSPECTED — ZERO MUTATIONS PERFORMED**  
**Production (`hwdrypkvszwrcraujctw`) Status:** **100% UNTOUCHED / AIR-GAPPED**  
**Task 1 Verdict:** **PASS — Staging Backup & Dry-Run Compatible; Ready for Task 2 Live Push Authorization**

---

## 1. Executive Summary & Critical Ledger Discovery

Task 1 inspected remote Staging (`ubqgvhcfmrvnmrbllcom`) strictly inside `BEGIN READ ONLY` transactions, captured and restore-tested a verified logical `pg_dump` backup (`450,933` bytes), validated `#40`–`#54` verbatim against Staging's exact restored schema as non-superuser `postgres`, and passed all **`512 / 512`** workspace tests (`0` fail, `0` skip) on disposable PG17 **Drift-Clone D**:

1. **Staging Live State (`ubqgvhcfmrvnmrbllcom`):** Sits at **Phase 12** (`18` `public` tables + `app_security` schema; `31` rows in `supabase_migrations.schema_migrations` created on `2026-11-05` with timestamps `20261105131906`..`20261105140007`). Zero Phase 13, Phase 14, or Phase 15 tables or migrations are applied yet.
2. **Exact Missing Schema Tail (`#40`–`#54`, `15` Files):** Staging lacks **Batch A (`#40`–`#46`: Phase 13 + Phase 14, `7` files)** and **Batch B (`#47`–`#54`: Phase 15 M1–M5, `8` files)**. Because Staging's `schema_migrations` table uses `20261105*` timestamps instead of local `#01`–`#39` (`20260930*`–`20261106153000`), Task 2 **must NOT run bare `supabase db push`** over `#01`–`#39`; instead Task 2 must reconcile the `#01`–`#39` baseline ledger (or apply `#40`–`#54` directly via tracked migration execution after Task 2 authorization).
3. **`BLK-B04`, `auth.users` Trigger & Statement-0 Compatibility:** All `18` `public` tables and existing routines (including `handle_new_user()`) on Staging are already owned by `postgres` (`rolsuper = false`), and `on_auth_user_created` already points to `public.handle_new_user()` (`SEARCH_PATH=""`, `OWNER TO postgres`). Running `#40`–`#54` verbatim as non-superuser `postgres` against Staging's restored `pg_dump` succeeded with **`0` SQL errors** and **`33 / 33` RLS-protected `public` tables**.

---

## 2. Read-Only Staging Audit Findings (`ubqgvhcfmrvnmrbllcom`)

- **Connection Guard:** `.env.staging:STAGING_DB_URL` (`postgres` on `db.ubqgvhcfmrvnmrbllcom.supabase.co:5432`, PostgreSQL `17.11 on aarch64-unknown-linux-gnu`); `.env.production` / `hwdrypkvszwrcraujctw` strictly excluded and verified absent in all runners.
- **Role Context & Ownership (`postgres`, `rolsuper = false`):**
  - `18 / 18` existing `public` tables owned by `postgres` with `rowsecurity = true` and `1..6` policies each (`equipment`, `notifications`, `profile_auth_secrets`, `profile_contacts`, `profiles`, `quote_items`, `quotes`, `repair_dispatch_locations`, `repair_messages`, `repair_notes`, `repair_requests`, `repair_timeline`, `service_centre_part_requests`, `service_centre_part_sales`, `service_centre_parts`, `service_centre_stock_audit`, `service_history`, `technician_profiles`).
  - Helper schema `app_security` exists (`profiles_select_policy` invokes `app_security.can_view_profile(id)`).
  - Existing audited routines (`claim_repair_visual_diagnostic`, `create_quote_atomic`, `current_profile_id`, `current_user_role`, `delete_user_account`, `handle_new_user`, `notify_admin_on_technician_registration`, `request_service_centre_part`, `reset_demo_data`) all show `owner = postgres`, `prosecdef = true`.
- **`auth.users` Trigger & `BLK-B04` Evidence:**
  - `auth.users` owner: `supabase_auth_admin`.
  - Privileges of `postgres`: `has_auth_schema_usage = true`, `has_auth_users_trigger_priv = true`, `has_auth_owner_usage = false`.
  - Active trigger on `auth.users`: `on_auth_user_created` (`tgenabled = 'O'`, `AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user()`), owned by `postgres` (`search_path=""`), matching `#47` Statement-0 Step 5 (`ELSIF` branch false -> zero `DROP/CREATE TRIGGER` required on `auth.users`).
  - Phase 13 `BLK-B04` readiness: Because `#40`–`#46` will run on Staging as `postgres`, Phase 13 routines (`verify_technician_kyc`, `approve_technician_skill`, `dismiss_technician_skill`, `recalculate_technician_rating`, `admin_set_technician_verification`) will be owned natively by `postgres`, matching `guard_technician_profile_mutation()` without ownership conflict (to be re-verified live post-push in Task 2).
- **Staging Demo Personas & Baseline Row Counts:**
  - `auth_users: 6`, `profiles: 6`, `equipment: 3`, `repair_requests: 0`, `service_history: 0`, `service_centre_parts: 5`, `notifications: 1`.
  - Verified exact UUIDs for `farmer.staging@terrabyte.app` (`00000000-0000-0000-0001-000000000001`), `tech.staging@terrabyte.app` (`00000000-0000-0000-0002-000000000001`), `admin.staging@terrabyte.app` (`00000000-0000-0000-0003-000000000001`) plus canonical `*.nagpur@terrabyte.demo` accounts, all with matching `public.profiles` and `public.profile_auth_secrets` (`has_secret_row = true`), aligning 1:1 with `#47`–`#54` `reset_demo_data()`.

### Pending Staging Migration Manifest (`#40`–`#54`, `15` Files)
- **Batch A (`7` files — Phase 13 + Phase 14 catch-up):**
  - `#40`: `20261106160000_phase13_database_foundations.sql`
  - `#41`–`#46`: `20261108100000_phase14_smart_dispatch_and_dropoff.sql`, `20261108180000_phase14_m3_strict_dropoff_integrity.sql`, `20261108210000_phase14_m4_atomic_dropoff_reservation.sql`, `20261108220000_phase14_m4_submit_dropoff_hardening.sql`, `20261108223000_phase14_m4_concurrency_and_admin_integrity.sql`, `20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql`
- **Batch B (`8` files — Phase 15 M1–M5):**
  - `#47` `20261110000000_phase15_m1_hours_lifecycle_auth.sql` (`42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`)
  - `#48` `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` (`60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146`)
  - `#49` `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` (`304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23`)
  - `#50` `20261111000000_phase15_m1_med_cleanup.sql` (`BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62`)
  - `#51` `20261111120000_phase15_m2_preventive_intelligence.sql` (`3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57`)
  - `#52` `20261111180000_phase15_m3_preventive_packages.sql` (`7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0`)
  - `#53` `20261112000000_phase15_m4_checklists_and_read_cache.sql` (`F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142`)
  - `#54` `20261112120000_phase15_m5_offline_mutation_sync.sql` (`197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606`)

*(Local audit proof archived in `scratch/phase-15/m6-verify/staging_task1_audit.json` & `staging_schema_inventory.json`.)*

---

## 3. Verified Restorable `pg_dump` Backup & Recovery Plan

- **Backup File:** `scratch/phase-15/m6-verify/backups/staging_pre_m6_20261126075014.sql`
- **Source:** `STAGING_POOLER_URL` (`ubqgvhcfmrvnmrbllcom`, `public.ecr.aws/supabase/postgres:17.11.0.011` `pg_dump`)
- **Size & Checksum:** `450,933` bytes (`450.9 KB`), SHA-256 `B62926BF2EE9A322A0CB0A59F20FD28AD367BCD2BA4465E177DE049E4C6BDC4A`
- **Schemas Captured (`--no-owner --no-privileges`):** `public`, `supabase_migrations`, `app_security` (`19` `CREATE TABLE`, `19` `COPY`, `31` `schema_migrations` rows).
- **Restore Parity Test (`terrabyte_m6_backup_test`):**
  - Clean `ON_ERROR_STOP=1` restore verified exact 1:1 count parity: `auth_users: 6`, `profiles: 6`, `equipment: 3`, `repair_requests: 0`, `service_history: 0`, `service_centre_parts: 5`, `notifications: 1`, `schema_migrations: 31`, `public_tables: 18`.
- **Staging-Exact `#40`–`#54` Replay Probe (`postgres`, `rolsuper = false`):**
  - Replayed all `15` pending files (`#40`–`#54`) directly onto the restored Staging dump as non-superuser `postgres`: **`0` SQL errors**, **`33 / 33` `public` tables**, **`100%` RLS enabled with `>= 1` policy each**.
- **Task 2 Rollback / Recovery Runbook:**
  1. Never run Task 2 without verifying `staging_pre_m6_20261126075014.sql` SHA-256 (`B62926BF2EE9A322A0CB0A59F20FD28AD367BCD2BA4465E177DE049E4C6BDC4A`).
  2. Each `#40`–`#54` file runs inside a transaction (`psql -v ON_ERROR_STOP=1`); any batch failure halts immediately before moving to the next migration.
  3. If full rollback to pre-M6 Phase 12 is ever needed, drop `public`, `supabase_migrations`, and `app_security` (`CASCADE`) on `ubqgvhcfmrvnmrbllcom`, restore `staging_pre_m6_20261126075014.sql` as `postgres`, restore `USAGE ON SCHEMA public`, and run `NOTIFY pgrst, 'reload schema'`.

---

## 4. Isolated PG17 Drift-Clone D & Teardown Verification

- **Replay Path (`terrabyte_m6_drift_clone_d`):** Clean PG17 -> `#01`..`#39` (Phase 12 head) -> `#40`..`#46` (Batch A) -> `#47`..`#54` (Batch B) -> **`33 / 33` RLS public tables**, **`0` SQL errors**.
- **Full `npm test` on Drift-Clone D (`drift_clone_d_test.log`):**
  - **Exit Code:** `0`
  - **Result:** **`512 / 512 PASS`** across all **`31`** suites (`0` fail, `0` skipped, duration `10045.30ms`).
- **Disposables Teardown & Isolation Proof:**
  - `terrabyte_m6_backup_test` and `terrabyte_m6_drift_clone_d` destroyed (`0` `terrabyte_m6_*` containers in `docker ps -a`).
  - Baseline `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) untouched (`Up`, `healthy`).
  - Migrations `#47`–`#54` SHA-256 checksums unchanged; `git diff --cached --stat` empty; zero edits to `src/*`, `tests/*.test.mjs`, or `.planning/*`.

---

## 5. Task 2 Readiness & Recommendation

1. Because Staging's `supabase_migrations.schema_migrations` currently holds `31` `20261105*` ad-hoc entries (Phase 12) instead of `#01`–`#39`, Task 2 should execute **#40`–`#54` cleanly via ordered `psql -v ON_ERROR_STOP=1`** (plus record applied versions `20261106160000`..`20261112120000` — or repair `#01`–`#39` ledger alignment explicitly if `supabase migration list` parity is desired — without re-executing `#01`–`#39` DDL against already-present tables!).
2. Awaiting Project Owner authorization for **Task 2 (Live Staging Push of `#40`–`#54` to `ubqgvhcfmrvnmrbllcom` + Post-Push Parity Verification)**.
