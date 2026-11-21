# TerraByte Phase 15 M1 — `M1-CRIT-01` Ownership & Privilege Remediation Plan (Revision v7)

> [!IMPORTANT]
> **STRICTLY READ-ONLY PLANNING DELIVERABLE — ZERO IMPLEMENTATION OR DATABASE MUTATIONS PERFORMED**  
> - **Status:** Revised plan (**`v7`**) resolving findings **`F-01` through `F-05`** from the independent `v6` review ([`PHASE15_M1_CRIT_01_V6_INDEPENDENT_REVIEW.md`](./PHASE15_M1_CRIT_01_V6_INDEPENDENT_REVIEW.md)):
>   - **`F-01` (`§3.4` `Q7`/`Q8` & `§3.5`):** Added `-q` and `\set QUIET on` to the `§3.5` `psql` wrapper so `BEGIN`/`SET`/`COMMIT` command-status tags never corrupt `.json` output; replaced hardcoded `'supabase_admin'::name` inside `Q7`/`Q8` `params` with explicit `psql` variable binding `:'expected_pre_m1_owner'::name` (validated against `{'supabase_admin', 'postgres'}`) and updated the wrapper template, parameter docs, and per-topology commands consistently (eliminating contradictory slot claims).
>   - **`F-02` (`§§4.1–4.4.1`, `6`, `7.2A`):** Strengthened the Statement-1 read-only preflight (`$m1_crit_01_owner_preflight$` before `#47:39`) to detect partial-alignment, custom non-superuser executor (`CURRENT_USER <> 'postgres'`), already-aligned ownership (`no blind IF v_owner = 'postgres' THEN CONTINUE;`), `public` schema `USAGE`/`CREATE` + post-transfer `postgres` `USAGE`/`SET`/`CREATE`, all `4` alignment targets + `4` non-transferred `#47`-modified pre-existing tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`), conditional `auth.users` trigger preconditions, optional pre-existing M1 tables/routines, and all `5` pre-M1 routines modified by `#47` — **while keeping [`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact) actual ownership transfer strictly scoped to the `4` tables only** (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`).
>   - **`F-03` (`§§3.2`, `3.4`, `3.5`, `7.1`, `8.1`, `9.1`):** Added Category `10` (`26` Active Triggers), structured export [`Q5b`](#34-exact-read-only-catalog-verification--zero-row-acceptance-queries-q1q10-pg17-sql) (`q5b_triggers.json`), and zero-row bidirectional trigger parity assertion [`Q10`](#34-exact-read-only-catalog-verification--zero-row-acceptance-queries-q1q10-pg17-sql) (`q10_triggers_assert.json`) covering `tgenabled = 'O'`, bound function identity, and normalized `pg_get_triggerdef` across `public.*` and `auth.users` (explicitly verifying `auth.users.on_auth_user_created` and untouched `BLK-B04` trigger `trg_recalculate_technician_rating`), integrated especially into Topology `C1` where automated `TRUNCATE` suites cannot run.
>   - **`F-04` (`§§7.2`, `8.2`, `9.1`):** Documented exact outside-repo `<tmp_probe_workdir>` creation copying `supabase/config.toml` and replacing `project_id` with disposable `"terrabyte_m1_probe"` (while asserting repo `supabase/config.toml` stays untouched and CLI commands target only localhost disposable ports).
>   - **`F-05` (`§§1.1`, `3.4`, `3.5`):** Added `authenticator` (`7`th role matching `catalog_parsed.json`) to `§1.1`, explicitly documented `Q4` `SET LOCAL search_path = 'public'` dependency + applied `regexp_replace(..., '\mpublic\.user_role\M', 'user_role', 'g')` to `Q4` matching `Q7` for standalone search-path safety, and aligned `Q4`/`§3.5` `proconfig` expression formatting.  
> - **Preserved Verified `v6` Design (Pending Implementation Authorization):** All `4`-table alignment boundaries, PG17 `ATExecChangeOwner` preconditions, `Q1–Q10`/`Q5b` parity checks (`76/76` RLS `qual`/`with_check` + `26/26` active triggers), `A/B/C1/C2` test isolation, [`§7.2A`](#72a-preflight-fail-before-mutation-negative-probe-statement-1-on-47) vs. [`§7.2B`](#72b-separate-empirical-migration-runner-atomicity-test-isolated-synthetic-probe), `BLK-B04` boundaries, and excluded M1 findings remain intact. **All SQL, CLI probes, catalog comparisons, and test runs remain UNEXECUTED and pending separate Project Owner implementation authorization.**
> - **Explicit Scope Exclusions:** `M1-HIGH-01`, `M1-HIGH-02`, `M1-MED-01` through `M1-MED-04`, `M1-LOW-01`, and pre-existing Phase 13 debt `BLK-B04` remain strictly excluded from the `M1-CRIT-01` remediation patch (boundaries and separate reporting rules documented in §§2.4 & 8.1).  
> - **Preserved Artifacts & Environments:** Docker container `terrabyte_phase15_m1_baseline_bv` (`127.0.0.1:54436`), volume `terrabyte_phase15_m1_baseline_bv_data`, [`scratch/phase-15/baseline-verify-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110), [`scratch/phase-15/quarantine-interrupted-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/quarantine-interrupted-20261110), [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml), Staging (`ubqgvhcfmrvnmrbllcom`), and Production (`hwdrypkvszwrcraujctw`) remain completely untouched.

| Metadata Field | Verified Baseline / Plan State |
| :--- | :--- |
| **Branch & `HEAD`** | `phase-15` at `034c3778fefba25164ee73c19572b6906851c969` (Controlled R2 checkpoint intact) |
| **Authoritative Baselines** | [`PHASE15_M1_BASELINE_VERIFICATION_REPORT.md`](./PHASE15_M1_BASELINE_VERIFICATION_REPORT.md), [`PHASE15_M1_INDEPENDENT_REVIEW.md`](./PHASE15_M1_INDEPENDENT_REVIEW.md), [`PHASE15_M1_CONTROLLED_R2_RECOVERY_REPORT.md`](./PHASE15_M1_CONTROLLED_R2_RECOVERY_REPORT.md), [`PHASE15_M1_CRIT_01_V6_INDEPENDENT_REVIEW.md`](./PHASE15_M1_CRIT_01_V6_INDEPENDENT_REVIEW.md) |
| **Catalog Evidence Source** | Read-only baseline catalog snapshot (`postgres` DB vs. `clean_pg` DB) cached in [`catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json) |
| **Test Baseline (`postgres` DB)** | `26` non-hanging suites: **`407 / 422 PASS, 15 FAIL`** + **`TIMEOUT (30,008 ms, SIGTERM)`** on [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) |
| **Test Baseline (`clean_pg` DB)** | `27 / 27` suites: **`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`** |
| **Proposed Minimal SQL Change** | **Two scoped blocks inside [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) only** *(specification only — unexecuted until authorization)*: **(1)** read-only Statement-1 preflight (`$m1_crit_01_owner_preflight$`) before `L39` verifying `public` schema + target role preconditions, all `4` aligned tables, `4` non-transferred `#47`-modified tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`), conditional `auth.users` trigger check, optional existing M1 objects, and `5` modified pre-M1 routines without blind `postgres` skips; **(2)** retained `OWNER TO postgres` block (`$m1_crit_01_owner_align$`) right after `L635` **strictly scoped to the `4` target tables only** |
| **Planned Verification Topologies** | Isolated 4-topology matrix (**A**: `supabase_admin` fresh replay + `Q1–Q10`/`Q5b` + targeted smoke tests; **B**: `postgres` fresh replay + `Q1–Q10`/`Q5b` + full `443`-test suite; **C1**: stateful upgrade preservation with zero `TRUNCATE` suites + `Q1–Q10`/`Q5b` including `26`-trigger parity; **C2**: independent clean upgrade + `Q1–Q10`/`Q5b` + full `443`-test suite) + quiet parameterized `psql -q` canonical exports (`§3.5`) + sanitized `--workdir` **Statement-1 Preflight Negative Probe (`§7.2A`)** & **Separate Empirical Runner Atomicity Probe (`§7.2B`)** |

---

## 1. Root-Cause Explanation Supported by Catalog Evidence

### 1.1 Exact PG17 Role Model (`pg_roles`)

Catalog inspection of `terrabyte_phase15_m1_baseline_bv` (`PostgreSQL 17`) recorded identical role attributes across the **`7`** non-system/Supabase application roles in both the `supabase_admin`-replayed (`postgres`) and `postgres`-replayed (`clean_pg`) databases ([`catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json)):

| Role (`rolname`) | `rolsuper` | `rolinherit` | `rolcreaterole` | `rolcreatedb` | `rolbypassrls` | `rolcanlogin` | Role Memberships (`member_of`) & Migration Topology Relevance |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `supabase_admin` | `true` | `true` | `true` | `true` | `true` | `true` | `[]` — Standard Supabase migration runner superuser (`#01–#46` owner in Topologies `A`/`C1`/`C2`). |
| `postgres` | **`false`** | `true` | `true` | `true` | **`true`** | `true` | `anon`, `authenticated`, `authenticator`, `pg_create_subscription`, `pg_monitor`, `pg_read_all_data`, `pg_signal_backend`, **`service_role`**, `supabase_privileged_role` — Target owner of all `#47` M1 objects; **not** a member of `supabase_admin`. |
| `authenticator` | `false` | **`false`** | `false` | `false` | `false` | `true` | `anon`, `authenticated`, `service_role` — PostgREST login authenticator role; holds `SET` (without `INHERIT`) to assume request-scoped API roles via `SET ROLE`, owns **zero** `#01–#47` database objects, and has zero DDL role in `#47`. *(Note: although `postgres` is a member of `authenticator`, `authenticator` itself uses `rolinherit = false`.)* |
| `service_role` | `false` | `true` | `false` | `false` | `true` | `false` | `[]` — Privileged API role inherited by `postgres` (`#03` grants are why `postgres` accessed `supabase_admin` tables before `#40`/`#47` DAC revocations). |
| `authenticated` | `false` | `true` | `false` | `false` | `false` | `false` | `[]` — Authenticated client role subject to RLS and column/table DAC. |
| `anon` | `false` | `true` | `false` | `false` | `false` | `false` | `[]` — Unauthenticated client role. |
| `supabase_auth_admin` | `false` | `false` | `true` | `false` | `false` | `true` | `[]` — Owner of `auth.*` schema tables including `auth.users` (GoTrue); schema `auth` grants `USAGE` to `postgres`, and `auth.users` grants `TRIGGER` (not ownership) to `postgres`. |

> [!NOTE]
> **Catalog Precision Refinement vs. [`PHASE15_M1_BASELINE_VERIFICATION_REPORT.md#L217`](./PHASE15_M1_BASELINE_VERIFICATION_REPORT.md#L217):**  
> That earlier summary loosely referred to `postgres` as "non-`BYPASSRLS`" (whereas [`PHASE15_M1_INDEPENDENT_REVIEW.md#L90`](./PHASE15_M1_INDEPENDENT_REVIEW.md#L90) accurately noted `rolsuper = false, BYPASSRLS`). Live `pg_roles` confirms `postgres` holds `rolbypassrls = true`. Consequently, failures on `supabase_admin`-owned baselines are **purely PostgreSQL Discretionary Access Control (DAC: `relacl` / `attacl`) under `rolsuper = false`**, not Row-Level Security (RLS). Aligning table ownership to `postgres` resolves the DAC failure for `#47` routines while preserving `authenticated` and `service_role` restrictions identically across topologies.

### 1.2 Three-Step Failure Chain on Standard `supabase_admin` Baselines

1. **Historical Ownership (`#01–#46` as `supabase_admin`):**  
   In Supabase CLI (`supabase start`, `supabase db reset`) and hosted environments, migrations [`#01`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql)–[`#46`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql) execute as `supabase_admin` (`rolsuper = true`). All `23` pre-M1 `public.*` tables, `public.drop_off_receipt_seq`, and `65` pre-M1 application routines (`64` in `public` + `1` in `app_security`) are therefore owned by `supabase_admin`.
2. **Inheritance Masking Before `#47`:**  
   Because `postgres` holds inherited membership in `service_role` (`rolinherit = true`), any `postgres`-owned `SECURITY DEFINER` function can read/write a `supabase_admin`-owned table **only while** `service_role` (or `authenticated`/`anon`/`PUBLIC`) retains table/column privileges from [`#03`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000003_grant_permissions.sql#L12) (`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role`).
3. **DAC Revocation Without Ownership Transfer in `#47`:**  
   Migration [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L625-L635) hardens `public.equipment` by revoking table `UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` from `authenticated, service_role` and protected-column `UPDATE` from all client/service roles, leaving:
   - `relacl` on `public.equipment`: `{supabase_admin=arwdDxtm/supabase_admin,authenticated=ar/supabase_admin,service_role=ar/supabase_admin}`
   - Column `attacl` on `public.equipment`: `UPDATE` on `(photo_url, primary_crop, updated_at)` to `authenticated` **only**.  
   Simultaneously, `#47` sets `OWNER TO postgres` on all **`19` M1 routines** (`16` `SECURITY DEFINER` + `3` `SECURITY INVOKER`). Whenever any `#47` `SECURITY DEFINER` RPC/trigger enters `postgres` (`rolsuper = false`):
   - Column-level `UPDATE` inherited from `authenticated` (`{photo_url, primary_crop, updated_at}`) satisfies `SELECT ... FOR UPDATE` row-locking, so execution proceeds to `UPDATE public.equipment SET operating_hours = ...` / `status = ...` / `is_immobile = ...` or `DELETE FROM public.equipment` and immediately fails in `aclchk.c` with **`SQLSTATE 42501: permission denied for table equipment`**.
   - Even direct superuser (`supabase_admin`) inserts into `public.repair_requests` with `is_immobile = TRUE` fail (`42501`), because `AFTER INSERT` trigger `trg_sync_equipment_immobility` runs [`fn_sync_equipment_immobility()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L846-L898) (`SECURITY DEFINER`, `OWNER TO postgres`), temporarily dropping privileges from `supabase_admin` to non-superuser `postgres` and aborting on `UPDATE public.equipment SET is_immobile = ...`.

### 1.3 Root Cause of the `30,008 ms` Hang in [`tests/phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L554-L577)

In [`phase-14-m3-live-db.test.mjs#L555-L576`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L555-L576), `Valid [INSERT]: Immobile Doorstep submission succeeds and persists row` connects a `pg.Client`, executes `INSERT INTO public.repair_requests (... is_immobile = TRUE ...)` (`L560-L569`), and calls `await client.end()` only **after** assertions (`L575`, without `try { ... } finally { await client.end(); }`). When `fn_sync_equipment_immobility()` raises unhandled `42501: permission denied for table equipment`, the subtest unwinds before closing its TCP socket, holding the Node.js event loop open until `SIGTERM` kills the suite at `30,008 ms`.

### 1.4 Three Latent `42501` Failures Discovered via Catalog DAC Audit

Effective-privilege analysis across all `25` `public.*` tables identified **three additional pre-M1 tables** where [`#40`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2146-L2244) already revoked `UPDATE` and/or `DELETE` from `service_role`, yet `#47`'s [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2759-L3043) (`OWNER TO postgres`) mutates them as `postgres`:

1. **`public.service_history`** (`service_role=ar` — lacks `DELETE`): [`reset_demo_data()` `L2858, L2894`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2858-L2897) runs `DELETE FROM public.service_history` -> deterministic `42501` on `supabase_admin`-owned baselines whenever demo equipment or repairs carry service history rows (and PostgreSQL checks table-level DAC even before scanning `0` rows).
2. **`public.technician_reviews`** (`service_role=ar` — lacks `DELETE`): [`reset_demo_data()` `L2850`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2850-L2854) runs `DELETE FROM public.technician_reviews` -> deterministic `42501` at table DAC check on `supabase_admin`-owned baselines *(distinct from the pre-existing Phase 13 trigger interaction `BLK-B04` documented in §§2.4 & 8.1)*.
3. **`public.technician_profiles`** (`service_role=ard` + column `UPDATE` restricted to non-governance columns): [`reset_demo_data()` `L3008-L3019`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3008-L3019) updates protected columns `rating`, `review_count`, `kyc_verified`, `is_verified`, `verified_skills`, and `ai_suggested_skills` -> deterministic `42501` on every `reset_demo_data()` call targeting demo technician `00000000-0000-0000-0002-000000000001`.

In `M1-BV-05A`, `TEST-15-01C` crashed earlier at [`phase-15-hours-and-rls.test.mjs#L762`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L762) (`create_breakdown_repair_request`) before reaching demo technician seeding at [`L1141-L1145`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1141-L1145) and `reset_demo_data()` at [`L1154`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1154); transferring `equipment` alone without `service_history`, `technician_profiles`, and `technician_reviews` would immediately expose `42501` at `L1154`.

---

## 2. Exact Affected Objects

### 2.1 Pre-M1 Tables Requiring Ownership Alignment (`4` Tables ONLY)

These are the **exact `4` pre-M1 `public.*` tables** (and only tables out of all `23` pre-M1 tables) where `service_role` lacks full `SELECT/INSERT/UPDATE/DELETE` in `relacl`/`attacl` AND `#47` executes restricted DML as `OWNER TO postgres`:

| Table | `supabase_admin`-Origin Owner | Inherited `postgres` Deficit (`service_role` / `authenticated`) | Mutated By (`OWNER TO postgres` in `#47`) | Failure Classification |
| :--- | :--- | :--- | :--- | :--- |
| **`public.equipment`** | `supabase_admin` | Lacks `UPDATE` on `status`, `operating_hours`, `hours_*`, `baseline_*`, `last_meter_source`, `is_immobile`; lacks `DELETE` (`service_role=ar`, `authenticated=ar` + `w` on `photo_url, primary_crop, updated_at`) | `record_equipment_hours` (`L1078`), `review_equipment_hour_correction` (`L1356`), `admin_moderate_equipment_hours` (`L1498, L1508`), `submit_workshop_dropoff_repair` (`L1732`), `create_breakdown_repair_request` (`L1869`), `complete_repair` (`L2141`), `cancel_repair_request` (`L2302`), `approve_repair_cancellation` (`L2445`), `fn_sync_equipment_immobility` (`L883`), `delete_user_account` (`L2727`), `reset_demo_data` (`L2941, L2951`) | **Active Blocker** (`15` test failures + `30,008 ms` hang) |
| **`public.service_history`** | `supabase_admin` | Lacks `UPDATE, DELETE` (`#40:2177` revoked; `service_role=ar`) | `reset_demo_data` (`L2858, L2894`: `DELETE FROM public.service_history`) | **Latent `42501` Blocker** in `reset_demo_data()` |
| **`public.technician_reviews`** | `supabase_admin` | Lacks `UPDATE, DELETE` (`#40:2146` revoked; `service_role=ar`) | `reset_demo_data` (`L2850`: `DELETE FROM public.technician_reviews`) | **Latent `42501` Table DAC Blocker** in `reset_demo_data()` |
| **`public.technician_profiles`** | `supabase_admin` | Lacks `UPDATE` on `rating`, `review_count`, `kyc_verified`, `is_verified`, `verified_skills`, `ai_suggested_skills`, `kyc_*`, `jobs_completed` (`#40:2228-2244`; `service_role=ard`) | `reset_demo_data` (`L3008-L3019`: `UPDATE public.technician_profiles SET rating = NULL, review_count = 0, kyc_verified = TRUE, is_verified = TRUE, ...`) | **Latent `42501` Blocker** in `reset_demo_data()` |

### 2.2 `#47` M1 Routines Affected (`19` Total M1 Routines)

- **Directly Blocked (`11` `#47` `SECURITY DEFINER` routines — execute restricted DML on the `4` tables above):**  
  [`fn_sync_equipment_immobility()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L846-L898), [`record_equipment_hours()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L961-L1105), [`review_equipment_hour_correction()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1228-L1403), [`admin_moderate_equipment_hours()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1408-L1561), [`submit_workshop_dropoff_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1570-L1764), [`create_breakdown_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1769-L1926), [`complete_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1935-L2199), [`cancel_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2204-L2354), [`approve_repair_cancellation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2359-L2485), [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2599-L2755), [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2759-L3043).
- **Trigger Guard (`1` `SECURITY INVOKER` routine):**  
  [`guard_equipment_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L638-L812) — enforces `CURRENT_USER = 'postgres'` and `terrabyte.equipment_op`; not reached in `TEST-15-01B(f)` (`L702`) on `postgres` DB because `aclchk.c` aborted `UPDATE public.equipment SET operating_hours = 555` before `BEFORE UPDATE` triggers fired.
- **Unaffected `#47` Routines (`7` routines):**  
  `handle_new_user`, `notify_admin_on_technician_registration`, `guard_equipment_hour_logs_mutation`, `guard_equipment_hour_corrections_mutation`, `fn_log_initial_equipment_hours`, `request_equipment_hour_correction`, and `decline_repair_request` (targets either belong to `postgres` or grant full `arwd` to `service_role`, while `SELECT ... FOR UPDATE` on `equipment` in `request_equipment_hour_correction` is satisfied via inherited `authenticated` column `UPDATE`).

### 2.3 Failing and Hanging Test Suites (`postgres` DB Baseline)

| Suite | Counted Result (`postgres` DB) | Exact Failure Mechanism |
| :--- | :---: | :--- |
| [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) | `4 fail` (`3` subtests + `1` wrapper) | `TEST-15-01A` (`L304`: `record_equipment_hours` -> `42501`); `TEST-15-01B(f)` (`L702`: got `42501 permission denied for table equipment` before `UNSCOPED_EQUIPMENT_MUTATION`); `TEST-15-01C` (`L762`: `create_breakdown_repair_request` -> `42501`). |
| [`tests/phase-14-live-postgres.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs) | `2 fail` (`1` subtest + `1` wrapper) | `L338`: `master` (`supabase_admin`) inserts immobile `repair_requests` row -> fires `fn_sync_equipment_immobility()` (`OWNER TO postgres`) -> `42501` on `equipment`. |
| [`tests/phase-14-m4-dropoff-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs) | `9 fail` (`8` subtests + `1` wrapper) | `TEST 2` (`L274`), `TEST 3` (`L359`), `TEST 14` (`L1215`), `TEST 15` (`L1302`) fail `42501` inside `submit_workshop_dropoff_repair()`; `TEST 5`, `TEST 6`, `TEST 9`, `TEST 12` cascade fail. |
| [`tests/phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) | **`TIMEOUT (30,008 ms)`** | `L560` immobile insert triggers `fn_sync_equipment_immobility()` (`42501`) before `await client.end()` (`L575`), leaking an open socket. |

*(Static suites [`tests/phase-13-kyc-and-skills.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-kyc-and-skills.test.mjs) and [`tests/phase-13-reviews-and-ratings.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-reviews-and-ratings.test.mjs) passed under `postgres` DB because they assert migration/source text rather than executing live PostgreSQL RPC calls.)*

### 2.4 Audited and Explicitly Excluded Objects (Out of Scope for `M1-CRIT-01`)

To enforce strict least-privilege scope and avoid masking other issues, the following objects **must NOT** be altered by `M1-CRIT-01`:

1. **Remaining `19` Pre-M1 `public.*` Tables:**  
   `facility_bay_reservations`, `facility_memberships`, `notifications`, `profile_auth_secrets`, `profile_contacts`, `profiles`, `quote_items`, `quotes`, `repair_assignment_history`, `repair_dispatch_locations`, `repair_facilities`, `repair_messages`, `repair_notes`, `repair_requests`, `repair_timeline`, `service_centre_part_requests`, `service_centre_part_sales`, `service_centre_parts`, and `service_centre_stock_audit` all retain full `arwd` (`SELECT, INSERT, UPDATE, DELETE`) for `service_role` with zero column revocations against `service_role`. Because `postgres` inherits `service_role`, `#47` routines already hold complete DML access to all `19` tables.
   - **Cross-Finding Note for `M1-HIGH-02`:** `public.repair_requests` (`service_role=arwdDxtm`) and `public.quotes` (`service_role=arwd`) currently grant full DML to `service_role`. If subsequent `M1-HIGH-02` remediation revokes `UPDATE`/`DELETE` from `service_role` on `repair_requests` or `quotes`, **`M1-HIGH-02` must align those tables `OWNER TO postgres` at that time**.
2. **`public.equipment_hour_logs` and `public.equipment_hour_corrections`:** Already `OWNER TO postgres` (`#47:358, #47:405`) with `#03` overridden (`REVOKE ALL FROM PUBLIC, anon, authenticated, service_role` + `GRANT SELECT TO authenticated`).
3. **`public.drop_off_receipt_seq`:** Remains `supabase_admin`-owned in `supabase_admin`-replayed topologies (`postgres`-owned in Topology B) with grantee ACLs `{authenticated=rU, service_role=rU}`; referenced only by `#41`'s `execute_workshop_dropoff_checkin()`.
4. **`auth.users`:** Owned by `supabase_auth_admin` (`auth` schema grants `postgres=ar*wdDxtm/supabase_auth_admin`); system/auth objects must not be modified.
5. **`65` Pre-M1 Routines (`64 public + 1 app_security`) & Strict `BLK-B04` Boundary:**  
   Zero pre-M1 `supabase_admin`-owned routines mutate `public.equipment`. Pre-existing Phase 13 mismatch `BLK-B04` ([`guard_technician_profile_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) checking `CURRENT_USER = 'postgres'` vs. `supabase_admin`-owned Phase 13 routines `verify_technician_kyc`, `approve_technician_skill`, `dismiss_technician_skill`, `recalculate_technician_rating`, and `admin_set_technician_verification`) remains formally excluded per [`PHASE15_IMPLEMENTATION_PLAN.md#L505`](./PHASE15_IMPLEMENTATION_PLAN.md#L505). **`M1-CRIT-01` must NOT alter `20261106160000`, disable triggers, or reassign any of the `65` pre-M1 routines.** (Full separation details in §8.1.)
6. **Remaining M1 Findings (`M1-HIGH-01`, `M1-HIGH-02`, `M1-MED-01..04`, `M1-LOW-01`):** Strictly excluded from the `M1-CRIT-01` patch.

---

## 3. Catalog Security-Invariant Criteria & Verification Queries

### 3.1 Intentional Per-Topology Differences vs. Security Invariants

Full bitwise or unqualified catalog equality across all `25` tables and `84` routines is **not** an accurate acceptance criterion for `M1-CRIT-01`:

- In **`supabase_admin`-replayed topologies (`A`, `C1`, `C2`)**, `#01–#46` created pre-M1 objects under `supabase_admin`, and `#47` intentionally scopes `OWNER TO postgres` to the **`4` aligned pre-M1 tables + `2` new M1 hour tables + `19` M1 routines**. Consequently, the remaining `19` pre-M1 tables, remaining `65` pre-M1 application routines, `public.drop_off_receipt_seq`, and `public` `pg_default_acl` (`defaclrole`) **intentionally remain `supabase_admin`-owned** (preserving `BLK-B04` visibility and minimizing blast radius).
- In **`postgres`-replayed Topology `B`**, non-superuser `postgres` executed `#01–#47`, so those `19` tables, `65` routines, `drop_off_receipt_seq`, and `public` `pg_default_acl` are naturally owned by `postgres`. Additionally, Topology `B` local init without pre-populated `extensions` installs extension functions into `public` rather than `extensions`; application-routine checks therefore exclude extension members via `pg_depend (deptype = 'e')`.

Verification must therefore assert the **exact 10-category security invariants** below, rather than claiming global catalog identity across untouched objects.

### 3.2 Ten-Category Catalog Security-Invariant Matrix

| # | Catalog Category | Topologies `A`, `C1`, `C2` (`supabase_admin`-replayed `#01–#46` + `#47`) | Topology `B` (`postgres`-replayed `#01–#47`) | Cross-Topology Security Invariant (`A = B = C1 = C2`) |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **`4` Aligned Pre-M1 Tables** (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`) | Owner: **`postgres`** (`4/4`)<br>Grantor: **`postgres`** | Owner: **`postgres`** (`4/4`)<br>Grantor: **`postgres`** | Owner = `postgres`; all `relacl` & `attacl` entries have raw **`grantor = 'postgres'`**; exact symmetric-diff table ACL masks (`service_role` lacks `UPDATE`/`DELETE` on `equipment`, `service_history`, `technician_reviews`; `Q1`, `Q2`, `Q6`). |
| **2** | **`2` New M1 Hour Tables** (`equipment_hour_logs`, `equipment_hour_corrections`) | Owner: **`postgres`** (`2/2`)<br>Grantor: **`postgres`** | Owner: **`postgres`** (`2/2`)<br>Grantor: **`postgres`** | Owner = `postgres`; exact non-owner ACL `{authenticated: SELECT}` (`anon`/`service_role`/`PUBLIC` = `0` grants, `0` `attacl`); raw **`grantor = 'postgres'`** verified in `Q1` & `Q6`. |
| **3** | **`19` M1 `#47` Routines** *(enumerated below)* | Owner: **`postgres`** (`19/19`)<br>Grantor: **`postgres`** | Owner: **`postgres`** (`19/19`)<br>Grantor: **`postgres`** | Exact `19/19` presence by `(schema, proname, identity_args)`; owner = `postgres`; raw **`grantor = 'postgres'`**; identical `prosecdef`, `proconfig` (`search_path=""`), and exact per-routine non-owner `EXECUTE` masks (`Q4`, `Q7`). |
| **4** | **`76` RLS Policies & Table RLS Flags** (`25` `public.*` tables) | `relrowsecurity = true`, `relforcerowsecurity = false` (`25/25`) | `relrowsecurity = true`, `relforcerowsecurity = false` (`25/25`) | Exact symmetric-diff 1:1 match across all `25/25` public tables (`relrowsecurity = true`, `relforcerowsecurity = false`) and all `76/76` `pg_policies` rows (`tablename`, `policyname`, `permissive`, `roles`, `cmd`, `qual`, `with_check`) — including SQL `NULL` preservation (`IS NOT DISTINCT FROM`) and `Q9` verification of authoritative `qual`/`with_check` expressions (`Q3`, `Q9`). |
| **5** | **Table-Level Owner & Grantee ACLs** (`25` `public.*` tables) | `owner_privileges` vs. `grantee_privileges` (`Q1`) | `owner_privileges` vs. `grantee_privileges` (`Q1`) | Normalized `grantor_norm = '<OWNER>'` & `grantee_norm` match 1:1 across `25` tables while raw `grantor` proves `'postgres'` on Categories `1–2`; zero `UPDATE`/`DELETE` to `service_role` or `authenticated` on `equipment`, `equipment_hour_*`, `service_history`, `technician_reviews` (`Q6`, `Q8`). |
| **6** | **`53` Column-Level ACLs (`attacl`)** | `equipment (3)` & `technician_profiles (18)` **`grantor = 'postgres'`**; remaining `32` cols (`profiles (7)`, `repair_facilities (9)`, `repair_messages (1)`, `repair_requests (15)`) **`grantor = 'supabase_admin'`** | All `53` cols **`grantor = 'postgres'`** | Normalized `(table, column, grantee_norm, grantor_norm, privilege, is_grantable)` matches 1:1 (`53` columns) with exact per-column grantee/privilege symmetric-diff check on all `21` aligned columns (`3` on `equipment`, `18` on `technician_profiles`; `Q2`, `Q6`) and zero `attacl` grants on protected `equipment` columns or other aligned/M1 tables. |
| **7** | **Remaining `19` Pre-M1 Tables** | Owner: **`supabase_admin`** (`19/19`)<br>Grantor: **`supabase_admin`** | Owner: **`postgres`** (`19/19`)<br>Grantor: **`postgres`** | Exact `19/19` presence with zero missing/extra tables in `public`; expected per-topology owner & self-grantor preserved (`owner = grantor = expected_pre_m1_owner`); identical non-owner `grantee_privileges`; `service_role` retains `arwd` on all `19` (`Q1`, `Q8`). |
| **8** | **Remaining `65` Pre-M1 App Routines** (`64 public + 1 app_security`, excluding `deptype = 'e'`) | Owner: **`supabase_admin`** (`65/65`)<br>Grantor: **`supabase_admin`** | Owner: **`postgres`** (`65/65`)<br>Grantor: **`postgres`** | Exact `65/65` presence by `(schema, proname, identity_args)` (keeps Phase 13 `BLK-B04` visible in `A`/`C1`/`C2`); expected per-topology owner & self-grantor preserved (`owner = grantor = expected_pre_m1_owner`); identical `prosecdef`, `proconfig`, and normalized non-owner `EXECUTE` privileges (`Q4`, `Q7`). |
| **9** | **`public.drop_off_receipt_seq`** (`1` sequence) | Owner: **`supabase_admin`**<br>Grantor: **`supabase_admin`** | Owner: **`postgres`**<br>Grantor: **`postgres`** | Exact presence (and zero unexpected sequences); expected per-topology owner & self-grantor preserved (`owner = grantor = expected_pre_m1_owner`); owner (`SELECT, UPDATE, USAGE`) separated from exact non-owner ACL `{authenticated: SELECT+USAGE, service_role: SELECT+USAGE}` (`Q5`, `Q8`). |
| **10** | **`26` Active Triggers** (`25` on `public.*` + `auth.users.on_auth_user_created`) | All `26` enabled (`tgenabled = 'O'`); trigger definitions & bound functions intact (`auth.users.on_auth_user_created` & `BLK-B04` `trg_recalculate_technician_rating` included) | All `26` enabled (`tgenabled = 'O'`); identical trigger definitions & bound functions (`fn_owner` of pre-M1 trigger functions matches Topology `B` per Category `8`) | Exact bidirectional 1:1 parity (`Q5b`, `Q10`) on `(table_schema, table_name, tgname, tgenabled = 'O', fn_schema, fn_name, fn_identity_args, normalized tgdef)` — zero missing, disabled, altered, or unexpected triggers across `A`, `B`, `C1`, `C2` (critical for `C1` where automated suites cannot run). |

*(Note: `pg_default_acl` in schema `public` also retains definer `supabase_admin` in `A/C1/C2` vs. `postgres` in `B` with identical `arwd` / `rU` / `X` defaults; `#47` overrides it explicitly on new M1 tables, and `M2–M5` must continue that override.)*

**Exact Enumeration of Category 3 (`19` `#47` M1 Routines):**  
`admin_moderate_equipment_hours`, `approve_repair_cancellation`, `cancel_repair_request`, `complete_repair`, `create_breakdown_repair_request`, `decline_repair_request`, `delete_user_account`, `fn_log_initial_equipment_hours`, `fn_sync_equipment_immobility`, `guard_equipment_hour_corrections_mutation`, `guard_equipment_hour_logs_mutation`, `guard_equipment_mutation`, `handle_new_user`, `notify_admin_on_technician_registration`, `record_equipment_hours`, `request_equipment_hour_correction`, `reset_demo_data`, `review_equipment_hour_correction`, `submit_workshop_dropoff_repair`.

### 3.3 Side-by-Side ACL Matrix for the `4` Target Tables

| Table | Before `M1-CRIT-01` (`A`/`C1`/`C2`) | After `M1-CRIT-01` (`A`, `C1`, `C2`) | Topology `B` (`postgres`) |
| :--- | :--- | :--- | :--- |
| **`public.equipment`** | Owner: `supabase_admin`<br>`relacl`: `{supabase_admin=arwdDxtm/supabase_admin,authenticated=ar/supabase_admin,service_role=ar/supabase_admin}`<br>`attacl`: `(photo_url, primary_crop, updated_at)` `authenticated=w/supabase_admin` | Owner: `postgres`<br>`relacl`: `{postgres=arwdDxtm/postgres,authenticated=ar/postgres,service_role=ar/postgres}`<br>`attacl`: `(photo_url, primary_crop, updated_at)` `authenticated=w/postgres` | **Exact 1:1 Match** |
| **`public.service_history`** | Owner: `supabase_admin`<br>`relacl`: `{supabase_admin=arwdDxtm/supabase_admin,anon=ar/supabase_admin,authenticated=ar/supabase_admin,service_role=ar/supabase_admin}` | Owner: `postgres`<br>`relacl`: `{postgres=arwdDxtm/postgres,anon=ar/postgres,authenticated=ar/postgres,service_role=ar/postgres}` | **Exact 1:1 Match** |
| **`public.technician_reviews`** | Owner: `supabase_admin`<br>`relacl`: `{supabase_admin=arwdDxtm/supabase_admin,authenticated=ar/supabase_admin,service_role=ar/supabase_admin}` | Owner: `postgres`<br>`relacl`: `{postgres=arwdDxtm/postgres,authenticated=ar/postgres,service_role=ar/postgres}` | **Exact 1:1 Match** |
| **`public.technician_profiles`** | Owner: `supabase_admin`<br>`relacl`: `{supabase_admin=arwdDxtm/supabase_admin,authenticated=a/supabase_admin,service_role=ard/supabase_admin}`<br>`attacl`: `18` cols `rw`/`r` (`authenticated`), `w` on `9` safe cols (`service_role`) | Owner: `postgres`<br>`relacl`: `{postgres=arwdDxtm/postgres,authenticated=a/postgres,service_role=ard/postgres}`<br>`attacl`: `18` cols identical masks with grantor `postgres` | **Exact 1:1 Match** |

### 3.4 Exact Read-Only Catalog Verification & Zero-Row Acceptance Queries (`Q1–Q10`, PG17 SQL)

Run `Q1–Q10` (structured exports `Q1–Q5, Q5b` and zero-row assertions `Q6–Q10`) against each verified database (`A`, `B`, `C1`, `C2`) inside a read-only transaction with deterministic `SET LOCAL search_path = 'public';` and export results canonically via [`§3.5`](#35-deterministic-cross-topology-catalog-export--automated-comparison-protocol):
- **`Q1–Q5, Q5b` (Structured Catalog Export):** Explicitly resolve `aclexplode().grantor` OIDs via `pg_roles`, separate **`owner_privileges`** from **`grantee_privileges`**, include both raw (`grantee`, `grantor`) and normalized (`grantee_norm`, `grantor_norm`) tokens without masking `'postgres'` grantors on aligned/M1 objects, enforce explicit ordered array aggregation (including sorted `Q3.roles`, sorted `NULL`-preserving `Q4.proconfig`, and OID tie-breakers on ACL `jsonb_agg`), explicitly normalize `public.user_role` in `Q4.identity_args` alongside `SET LOCAL search_path = 'public'`, export all `26` triggers via `Q5b`, and sort every result deterministically without positional `ORDER BY <int>`.
- **`Q6–Q10` (Automated Zero-Row Acceptance Assertions — MUST ALL RETURN `0` ROWS):** Enforce bidirectional (`EXCEPT`) set-equality over expected object lists, owners, raw grantors, non-owner ACL masks, `attacl` column masks, `M1` & pre-`M1` routine signatures, `drop_off_receipt_seq`, `25` RLS-enabled tables, all `76` RLS policies including exact authoritative `qual` & `with_check` expressions (`NULL`-safe `IS NOT DISTINCT FROM` and minimal PG17 `search_path`-prefix normalization only), and all **`26` expected active triggers** (`Q10`: `tgenabled = 'O'`, bound function identity, normalized `pg_get_triggerdef`, explicitly verifying `auth.users.on_auth_user_created` and `BLK-B04` `trg_recalculate_technician_rating`) without manual visual inspection. (`Q7` and `Q8` bind `psql` variable `:'expected_pre_m1_owner'::name` passed via `-v expected_pre_m1_owner=supabase_admin` for `A`, `C1`, `C2` vs. `-v expected_pre_m1_owner=postgres` for `B`.)

```sql
-- Q1 (Categories 1, 2, 4, 5, 7): Table owners, RLS flags, separated owner vs. non-owner ACLs with resolved grantors
SELECT
  CASE
    WHEN c.relname IN ('equipment', 'service_history', 'technician_profiles', 'technician_reviews') THEN 'ALIGNED_4'
    WHEN c.relname IN ('equipment_hour_logs', 'equipment_hour_corrections') THEN 'M1_NEW_2'
    ELSE 'PRE_M1_19'
  END AS table_group,
  c.relname AS table_name,
  r_own.rolname AS table_owner,
  c.relrowsecurity,
  c.relforcerowsecurity,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantee_norm', '<OWNER>',
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = c.relowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee = c.relowner
    ),
    '[]'::jsonb
  ) AS owner_privileges,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantee_norm', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = c.relowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee <> c.relowner
    ),
    '[]'::jsonb
  ) AS grantee_privileges
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY table_group, c.relname, r_own.rolname;

-- Q2 (Category 6): Restricted column-level ACLs (53 columns) with resolved grantors & owner/grantee split
SELECT
  CASE
    WHEN c.relname IN ('equipment', 'service_history', 'technician_profiles', 'technician_reviews') THEN 'ALIGNED_4'
    WHEN c.relname IN ('equipment_hour_logs', 'equipment_hour_corrections') THEN 'M1_NEW_2'
    ELSE 'PRE_M1_19'
  END AS table_group,
  c.relname AS table_name,
  att.attname AS column_name,
  r_own.rolname AS table_owner,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', COALESCE(r_g.rolname, a.grantee::text),
          'grantee_norm', '<OWNER>',
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = c.relowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          COALESCE(r_g.rolname, a.grantee::text),
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(att.attacl) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee = c.relowner
    ),
    '[]'::jsonb
  ) AS owner_col_privileges,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantee_norm', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = c.relowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(att.attacl) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee <> c.relowner
    ),
    '[]'::jsonb
  ) AS grantee_col_privileges
FROM pg_catalog.pg_attribute att
JOIN pg_catalog.pg_class c ON c.oid = att.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND att.attnum > 0
  AND NOT att.attisdropped
  AND att.attacl IS NOT NULL
ORDER BY table_group, c.relname, att.attname, r_own.rolname;

-- Q3 (Category 4): All 76 RLS policy definitions in public (with deterministically sorted roles array)
SELECT
  p.schemaname,
  p.tablename,
  p.policyname,
  p.permissive,
  COALESCE(
    (
      SELECT pg_catalog.array_agg(r_el ORDER BY r_el::text)
      FROM pg_catalog.unnest(p.roles) AS u(r_el)
    ),
    ARRAY[]::name[]
  ) AS roles,
  p.cmd,
  p.qual,
  p.with_check
FROM pg_catalog.pg_policies p
WHERE p.schemaname = 'public'
ORDER BY p.schemaname, p.tablename, p.policyname, p.cmd, p.permissive;

-- Q4 (Categories 3 & 8): All 84 non-extension app routines (19 M1 + 65 Pre-M1) with resolved grantors & owner/grantee split
-- Note: Under §3.5's `SET LOCAL search_path = 'public'`, admin_provision_staff's custom enum argument renders as `user_role`;
--       the explicit regexp_replace below matches Q7 so Q4 also remains identical if run standalone under another search_path.
SELECT
  CASE
    WHEN n.nspname = 'public' AND p.proname IN (
      'admin_moderate_equipment_hours', 'approve_repair_cancellation', 'cancel_repair_request',
      'complete_repair', 'create_breakdown_repair_request', 'decline_repair_request',
      'delete_user_account', 'fn_log_initial_equipment_hours', 'fn_sync_equipment_immobility',
      'guard_equipment_hour_corrections_mutation', 'guard_equipment_hour_logs_mutation',
      'guard_equipment_mutation', 'handle_new_user', 'notify_admin_on_technician_registration',
      'record_equipment_hours', 'request_equipment_hour_correction', 'reset_demo_data',
      'review_equipment_hour_correction', 'submit_workshop_dropoff_repair'
    ) THEN 'M1_19'
    ELSE 'PRE_M1_65'
  END AS routine_group,
  n.nspname AS schema_name,
  p.proname AS routine_name,
  pg_catalog.regexp_replace(
    pg_catalog.pg_get_function_identity_arguments(p.oid),
    '\mpublic\.user_role\M',
    'user_role',
    'g'
  ) AS identity_args,
  r_own.rolname AS routine_owner,
  p.prosecdef,
  CASE
    WHEN p.proconfig IS NULL THEN NULL::text[]
    ELSE COALESCE((SELECT pg_catalog.array_agg(cfg_el ORDER BY cfg_el) FROM pg_catalog.unnest(p.proconfig) AS u(cfg_el)), ARRAY[]::text[])
  END AS proconfig,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', COALESCE(r_g.rolname, a.grantee::text),
          'grantee_norm', '<OWNER>',
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = p.proowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          COALESCE(r_g.rolname, a.grantee::text),
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee = p.proowner
    ),
    '[]'::jsonb
  ) AS owner_privileges,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantee_norm', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = p.proowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee <> p.proowner
    ),
    '[]'::jsonb
  ) AS grantee_privileges
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_roles r_own ON r_own.oid = p.proowner
WHERE n.nspname IN ('public', 'app_security')
  AND p.prokind IN ('f', 'p')
  AND NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_depend d
    WHERE d.classid = 'pg_catalog.pg_proc'::regclass
      AND d.objid = p.oid
      AND d.deptype = 'e'
  )
ORDER BY routine_group, n.nspname, p.proname, identity_args, r_own.rolname, p.prosecdef;

-- Q5 (Category 9): public.drop_off_receipt_seq owner, resolved grantors & separated owner/grantee ACLs
SELECT
  c.relname AS sequence_name,
  r_own.rolname AS sequence_owner,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', COALESCE(r_g.rolname, a.grantee::text),
          'grantee_norm', '<OWNER>',
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = c.relowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          COALESCE(r_g.rolname, a.grantee::text),
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('S', c.relowner))) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee = c.relowner
    ),
    '[]'::jsonb
  ) AS owner_privileges,
  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantee_norm', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
          'grantor_norm', CASE WHEN a.grantor = c.relowner THEN '<OWNER>' ELSE COALESCE(r_grantor.rolname, a.grantor::text) END,
          'privilege', a.privilege_type,
          'is_grantable', a.is_grantable
        )
        ORDER BY
          CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
          a.privilege_type,
          COALESCE(r_grantor.rolname, a.grantor::text),
          a.is_grantable,
          a.grantee,
          a.grantor
      )
      FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('S', c.relowner))) a
      LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
      LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
      WHERE a.grantee <> c.relowner
    ),
    '[]'::jsonb
  ) AS grantee_privileges
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
WHERE n.nspname = 'public'
  AND c.relkind = 'S'
ORDER BY c.relname, r_own.rolname;

-- Q5b (Category 10): All 26 non-internal non-extension active triggers across public.* and auth.users
-- Note: Trigger relation is always schema-qualified by pg_get_triggerdef(); regexp_replace strips only
--       any search_path-dependent `public.` prefix on EXECUTE FUNCTION so output stays search_path-invariant.
SELECT
  n.nspname AS table_schema,
  c.relname AS table_name,
  t.tgname,
  t.tgenabled::text AS tgenabled,
  nf.nspname AS fn_schema,
  p.proname AS fn_name,
  pg_catalog.regexp_replace(
    pg_catalog.pg_get_function_identity_arguments(p.oid),
    '\mpublic\.user_role\M',
    'user_role',
    'g'
  ) AS fn_identity_args,
  pg_catalog.regexp_replace(
    pg_catalog.pg_get_triggerdef(t.oid),
    '\mEXECUTE (FUNCTION|PROCEDURE) public\.',
    'EXECUTE FUNCTION ',
    'g'
  ) AS tgdef_norm
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
JOIN pg_catalog.pg_namespace nf ON nf.oid = p.pronamespace
WHERE NOT t.tgisinternal
  AND (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
  AND NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_depend d
    WHERE d.classid = 'pg_catalog.pg_trigger'::regclass
      AND d.objid = t.oid
      AND d.deptype = 'e'
  )
ORDER BY n.nspname, c.relname, t.tgname;

-- ==============================================================================
-- Q6 (Zero-Row Assertion — MUST RETURN 0 ROWS IN ALL TOPOLOGIES A, B, C1, C2):
-- Verifies exact presence, owner='postgres', raw grantor='postgres', symmetric-diff
-- non-owner table ACL masks (proving service_role CANNOT UPDATE/DELETE equipment),
-- exact symmetric-diff column ACLs on equipment (3) & technician_profiles (18),
-- zero attacl overrides on service_history/technician_reviews/M1 hour tables, and total 53 attacl cols.
-- ==============================================================================
WITH expected_target_tables (table_name) AS (
  VALUES
    ('equipment'),
    ('service_history'),
    ('technician_profiles'),
    ('technician_reviews'),
    ('equipment_hour_logs'),
    ('equipment_hour_corrections')
),
expected_non_owner_relacl (table_name, grantee, privilege_type) AS (
  VALUES
    ('equipment', 'authenticated', 'SELECT'),
    ('equipment', 'authenticated', 'INSERT'),
    ('equipment', 'service_role', 'SELECT'),
    ('equipment', 'service_role', 'INSERT'),
    ('service_history', 'anon', 'SELECT'),
    ('service_history', 'anon', 'INSERT'),
    ('service_history', 'authenticated', 'SELECT'),
    ('service_history', 'authenticated', 'INSERT'),
    ('service_history', 'service_role', 'SELECT'),
    ('service_history', 'service_role', 'INSERT'),
    ('technician_reviews', 'authenticated', 'SELECT'),
    ('technician_reviews', 'authenticated', 'INSERT'),
    ('technician_reviews', 'service_role', 'SELECT'),
    ('technician_reviews', 'service_role', 'INSERT'),
    ('technician_profiles', 'authenticated', 'INSERT'),
    ('technician_profiles', 'service_role', 'SELECT'),
    ('technician_profiles', 'service_role', 'INSERT'),
    ('technician_profiles', 'service_role', 'DELETE'),
    ('equipment_hour_logs', 'authenticated', 'SELECT'),
    ('equipment_hour_corrections', 'authenticated', 'SELECT')
),
actual_non_owner_relacl AS (
  SELECT
    c.relname AS table_name,
    r_own.rolname AS table_owner,
    CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END AS grantee,
    a.privilege_type,
    COALESCE(r_grantor.rolname, a.grantor::text) AS grantor,
    a.is_grantable
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  JOIN expected_target_tables ett ON ett.table_name = c.relname
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
  LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND a.grantee <> c.relowner
),
expected_col_acls (table_name, column_name, grantee, privilege_type) AS (
  VALUES
    ('equipment', 'photo_url', 'authenticated', 'UPDATE'),
    ('equipment', 'primary_crop', 'authenticated', 'UPDATE'),
    ('equipment', 'updated_at', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'id', 'authenticated', 'SELECT'),
    ('technician_profiles', 'profile_id', 'authenticated', 'SELECT'),
    ('technician_profiles', 'is_verified', 'authenticated', 'SELECT'),
    ('technician_profiles', 'rating', 'authenticated', 'SELECT'),
    ('technician_profiles', 'jobs_completed', 'authenticated', 'SELECT'),
    ('technician_profiles', 'created_at', 'authenticated', 'SELECT'),
    ('technician_profiles', 'review_count', 'authenticated', 'SELECT'),
    ('technician_profiles', 'kyc_verified', 'authenticated', 'SELECT'),
    ('technician_profiles', 'verified_skills', 'authenticated', 'SELECT'),
    ('technician_profiles', 'phone', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'phone', 'service_role', 'UPDATE'),
    ('technician_profiles', 'workshop_name', 'authenticated', 'SELECT'),
    ('technician_profiles', 'workshop_name', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'workshop_name', 'service_role', 'UPDATE'),
    ('technician_profiles', 'brands', 'authenticated', 'SELECT'),
    ('technician_profiles', 'brands', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'brands', 'service_role', 'UPDATE'),
    ('technician_profiles', 'skills', 'authenticated', 'SELECT'),
    ('technician_profiles', 'skills', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'skills', 'service_role', 'UPDATE'),
    ('technician_profiles', 'distance_km', 'authenticated', 'SELECT'),
    ('technician_profiles', 'distance_km', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'distance_km', 'service_role', 'UPDATE'),
    ('technician_profiles', 'eta_minutes', 'authenticated', 'SELECT'),
    ('technician_profiles', 'eta_minutes', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'eta_minutes', 'service_role', 'UPDATE'),
    ('technician_profiles', 'is_available', 'authenticated', 'SELECT'),
    ('technician_profiles', 'is_available', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'is_available', 'service_role', 'UPDATE'),
    ('technician_profiles', 'updated_at', 'authenticated', 'SELECT'),
    ('technician_profiles', 'updated_at', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'updated_at', 'service_role', 'UPDATE'),
    ('technician_profiles', 'primary_facility_id', 'authenticated', 'SELECT'),
    ('technician_profiles', 'primary_facility_id', 'authenticated', 'UPDATE'),
    ('technician_profiles', 'primary_facility_id', 'service_role', 'UPDATE')
),
actual_target_col_acls AS (
  SELECT
    c.relname AS table_name,
    att.attname AS column_name,
    r_own.rolname AS table_owner,
    CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END AS grantee,
    a.privilege_type,
    COALESCE(r_grantor.rolname, a.grantor::text) AS grantor,
    a.is_grantable
  FROM pg_catalog.pg_attribute att
  JOIN pg_catalog.pg_class c ON c.oid = att.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  JOIN expected_target_tables ett ON ett.table_name = c.relname
  CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
  LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND att.attnum > 0
    AND NOT att.attisdropped
    AND att.attacl IS NOT NULL
),
violations AS (
  -- 6.1 Every aligned-4 & M1-2 table must exist with owner='postgres'
  SELECT 'MISSING_OR_WRONG_OWNER_TARGET_TABLE' AS check_id,
         ett.table_name AS object_name,
         pg_catalog.format('actual_owner=%s', COALESCE(r_own.rolname, '<MISSING>')) AS detail
  FROM expected_target_tables ett
  LEFT JOIN pg_catalog.pg_class c
    ON c.relname = ett.table_name
   AND c.relkind IN ('r', 'p')
   AND c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
  LEFT JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  WHERE c.oid IS NULL OR r_own.rolname <> 'postgres'

  UNION ALL

  -- 6.2 Owner 'postgres' must hold all 7 core table privileges with grantor='postgres' on all 6 tables
  SELECT 'MISSING_OR_DRIFTED_OWNER_TABLE_PRIV', ett.table_name,
         pg_catalog.format('missing_or_wrong_grantor_priv=%s', req.priv)
  FROM expected_target_tables ett
  JOIN pg_catalog.pg_class c
    ON c.relname = ett.table_name
   AND c.relkind IN ('r', 'p')
   AND c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
  CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS req(priv)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
    JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
    WHERE r_g.rolname = 'postgres'
      AND r_grantor.rolname = 'postgres'
      AND a.privilege_type = req.priv
  )

  UNION ALL

  -- 6.3 Missing expected non-owner table ACL grant (or wrong grantor / unexpected grant option)
  SELECT 'MISSING_EXPECTED_NON_OWNER_RELACL', e.table_name,
         pg_catalog.format('expected=(%s:%s, grantor=postgres, is_grantable=false)', e.grantee, e.privilege_type)
  FROM expected_non_owner_relacl e
  WHERE NOT EXISTS (
    SELECT 1 FROM actual_non_owner_relacl a
    WHERE a.table_name = e.table_name
      AND a.grantee = e.grantee
      AND a.privilege_type = e.privilege_type
      AND a.table_owner = 'postgres'
      AND a.grantor = 'postgres'
      AND a.is_grantable = FALSE
  )

  UNION ALL

  -- 6.4 Unexpected non-owner table ACL grant (e.g., UPDATE/DELETE leak to service_role/authenticated/anon/PUBLIC) or wrong grantor
  SELECT 'UNEXPECTED_NON_OWNER_RELACL_OR_GRANTOR', a.table_name,
         pg_catalog.format('actual=(owner=%s, grantee=%s, priv=%s, grantor=%s, grantable=%s)',
           a.table_owner, a.grantee, a.privilege_type, a.grantor, a.is_grantable)
  FROM actual_non_owner_relacl a
  WHERE a.table_owner <> 'postgres'
     OR a.grantor <> 'postgres'
     OR a.is_grantable IS TRUE
     OR NOT EXISTS (
       SELECT 1 FROM expected_non_owner_relacl e
       WHERE e.table_name = a.table_name
         AND e.grantee = a.grantee
         AND e.privilege_type = a.privilege_type
     )

  UNION ALL

  -- 6.5 Missing expected column-level ACL on equipment (3 cols) or technician_profiles (18 cols)
  SELECT 'MISSING_EXPECTED_COL_ACL', ec.table_name || '.' || ec.column_name,
         pg_catalog.format('expected=(%s:%s, grantor=postgres, is_grantable=false)', ec.grantee, ec.privilege_type)
  FROM expected_col_acls ec
  WHERE NOT EXISTS (
    SELECT 1 FROM actual_target_col_acls ac
    WHERE ac.table_name = ec.table_name
      AND ac.column_name = ec.column_name
      AND ac.grantee = ec.grantee
      AND ac.privilege_type = ec.privilege_type
      AND ac.table_owner = 'postgres'
      AND ac.grantor = 'postgres'
      AND ac.is_grantable = FALSE
  )

  UNION ALL

  -- 6.6 Unexpected column-level ACL (e.g., protected equipment col, extra role, or wrong grantor) or non-53 total attacl cols
  SELECT 'UNEXPECTED_TARGET_COL_ACL_OR_GRANTOR', ac.table_name || '.' || ac.column_name,
         pg_catalog.format('actual=(owner=%s, grantee=%s, priv=%s, grantor=%s, grantable=%s)',
           ac.table_owner, ac.grantee, ac.privilege_type, ac.grantor, ac.is_grantable)
  FROM actual_target_col_acls ac
  WHERE ac.table_owner <> 'postgres'
     OR ac.grantor <> 'postgres'
     OR ac.is_grantable IS TRUE
     OR NOT EXISTS (
       SELECT 1 FROM expected_col_acls ec
       WHERE ec.table_name = ac.table_name
         AND ec.column_name = ac.column_name
         AND ec.grantee = ac.grantee
         AND ec.privilege_type = ac.privilege_type
     )

  UNION ALL

  SELECT 'TOTAL_PUBLIC_ATTACL_COL_COUNT_MISMATCH', 'public',
         pg_catalog.format('actual_attacl_col_count=%s (expected=53)', pg_catalog.count(*))
  FROM pg_catalog.pg_attribute att
  JOIN pg_catalog.pg_class c ON c.oid = att.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND att.attnum > 0
    AND NOT att.attisdropped
    AND att.attacl IS NOT NULL
  HAVING pg_catalog.count(*) <> 53
)
SELECT check_id, object_name, detail
FROM violations
ORDER BY check_id, object_name, detail;

-- ==============================================================================
-- Q7 (Zero-Row Assertion — MUST RETURN 0 ROWS IN ALL TOPOLOGIES A, B, C1, C2):
-- Verifies exact 19 M1 routines (schema, proname, identity_args, prosecdef, proconfig,
-- owner='postgres', grantor='postgres', exact symmetric-diff proacl grantees) AND exact
-- 65 untouched Pre-M1 routines preserving per-topology expected_pre_m1_owner & grantor,
-- with zero unexpected non-extension routines in public/app_security.
-- PARAMETER (psql CLI variable, NO hardcoded default):
--   Pass `-v expected_pre_m1_owner=supabase_admin` for Topologies A, C1, C2;
--   Pass `-v expected_pre_m1_owner=postgres`       for Topology B.
--   (Standalone non-psql editors without :-vars must substitute the literal string explicitly.)
-- ==============================================================================
WITH params AS (
  SELECT :'expected_pre_m1_owner'::name AS expected_pre_m1_owner
),
expected_m1_routines (schema_name, routine_name, identity_args, expected_secdef, acl_profile) AS (
  VALUES
    ('public', 'admin_moderate_equipment_hours', 'p_equipment_id uuid, p_moderated_hours integer, p_moderation_category text, p_reason text, p_evidence_reference text', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'approve_repair_cancellation', 'p_repair_request_id uuid, p_resolution_note text', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'cancel_repair_request', 'p_repair_request_id uuid, p_reason text, p_note text', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'complete_repair', 'p_repair_request_id uuid, p_notes text, p_photo text, p_tested boolean', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'create_breakdown_repair_request', 'p_equipment_id uuid, p_symptoms text[], p_description text, p_location text, p_is_immobile boolean, p_photos text[], p_assessment jsonb, p_gps_lat double precision, p_gps_lng double precision, p_gps_acc double precision, p_farmer_id uuid', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'decline_repair_request', 'p_repair_request_id uuid, p_reason text', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'delete_user_account', '', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'fn_log_initial_equipment_hours', '', TRUE, 'TRIGGER_ALL'),
    ('public', 'fn_sync_equipment_immobility', '', TRUE, 'TRIGGER_ALL'),
    ('public', 'guard_equipment_hour_corrections_mutation', '', FALSE, 'TRIGGER_ALL'),
    ('public', 'guard_equipment_hour_logs_mutation', '', FALSE, 'TRIGGER_ALL'),
    ('public', 'guard_equipment_mutation', '', FALSE, 'TRIGGER_ALL'),
    ('public', 'handle_new_user', '', TRUE, 'AUTH_ONLY'),
    ('public', 'notify_admin_on_technician_registration', '', TRUE, 'TECH_REG_TRIGGER'),
    ('public', 'record_equipment_hours', 'p_equipment_id uuid, p_recorded_hours integer, p_repair_request_id uuid, p_notes text', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'request_equipment_hour_correction', 'p_equipment_id uuid, p_proposed_hours integer, p_reason text, p_repair_request_id uuid', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'reset_demo_data', '', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'review_equipment_hour_correction', 'p_correction_id uuid, p_decision text, p_review_note text', TRUE, 'RPC_AUTH_SVC'),
    ('public', 'submit_workshop_dropoff_repair', 'p_equipment_id uuid, p_facility_id uuid, p_symptoms text[], p_description text, p_location text, p_photos text[], p_assessment jsonb, p_gps_lat double precision, p_gps_lng double precision, p_gps_acc double precision, p_farmer_id uuid, p_is_immobile boolean', TRUE, 'RPC_AUTH_SVC')
),
expected_m1_proacl AS (
  SELECT em.schema_name, em.routine_name, em.identity_args, g.grantee
  FROM expected_m1_routines em
  JOIN (
    VALUES
      ('RPC_AUTH_SVC', 'postgres'), ('RPC_AUTH_SVC', 'authenticated'), ('RPC_AUTH_SVC', 'service_role'),
      ('TRIGGER_ALL', 'PUBLIC'), ('TRIGGER_ALL', 'postgres'), ('TRIGGER_ALL', 'anon'), ('TRIGGER_ALL', 'authenticated'), ('TRIGGER_ALL', 'service_role'),
      ('AUTH_ONLY', 'postgres'), ('AUTH_ONLY', 'service_role'), ('AUTH_ONLY', 'supabase_auth_admin'),
      ('TECH_REG_TRIGGER', 'postgres'), ('TECH_REG_TRIGGER', 'service_role')
  ) AS g(acl_profile, grantee)
    ON g.acl_profile = em.acl_profile
),
expected_pre_m1_routines (schema_name, routine_name, identity_args) AS (
  VALUES
    ('app_security', 'can_view_profile', 'target_profile_id uuid'),
    ('public', 'accept_facility_invitation', 'p_membership_id uuid'),
    ('public', 'adjust_service_centre_part_stock', 'p_part_id uuid, p_change_quantity integer, p_reason text'),
    ('public', 'admin_dispatch_technician', 'p_repair_request_id uuid, p_technician_id uuid, p_reassignment_reason text, p_expected_current_technician_id uuid'),
    ('public', 'admin_provision_staff', 'p_full_name text, p_email text, p_role user_role, p_phone text, p_village text, p_workshop_name text'),
    ('public', 'admin_repair_corrupted_diagnostic', 'p_repair_request_id uuid, p_target_status text'),
    ('public', 'admin_set_technician_verification', 'p_technician_profile_id uuid, p_is_verified boolean'),
    ('public', 'approve_technician_skill', 'p_technician_profile_id uuid, p_skill text'),
    ('public', 'authorize_equipment_handover', 'p_repair_request_id uuid, p_authorization_notes text'),
    ('public', 'check_table_rls', ''),
    ('public', 'claim_repair_visual_diagnostic', 'p_repair_request_id uuid, p_force_rescan boolean'),
    ('public', 'confirm_farmer_equipment_collection', 'p_repair_request_id uuid'),
    ('public', 'confirm_service_centre_part_handoff', 'p_request_id uuid'),
    ('public', 'create_quote_atomic', 'p_repair_request_id uuid, p_labour_description text, p_labour_amount numeric, p_tax_percent numeric, p_estimated_completion text, p_warranty_terms text, p_items jsonb'),
    ('public', 'current_profile_id', ''),
    ('public', 'current_user_role', ''),
    ('public', 'dismiss_technician_skill', 'p_technician_profile_id uuid, p_skill text'),
    ('public', 'execute_equipment_handover_release', 'p_repair_request_id uuid, p_release_notes text'),
    ('public', 'execute_workshop_dropoff_checkin', 'p_repair_request_id uuid, p_notes text'),
    ('public', 'farmer_request_technician', 'p_repair_request_id uuid, p_technician_id uuid'),
    ('public', 'finalize_repair_visual_diagnostic_failure', 'p_repair_request_id uuid, p_claim_token uuid, p_error_code text, p_error_message text, p_is_terminal boolean'),
    ('public', 'fn_validate_repair_request_facility_drop_off', ''),
    ('public', 'get_facility_capacity_breakdown', 'p_facility_id uuid'),
    ('public', 'get_facility_handover_location', 'p_repair_request_id uuid'),
    ('public', 'get_facility_management_profile', 'p_facility_id uuid'),
    ('public', 'get_repair_assignment_history', 'p_repair_request_id uuid'),
    ('public', 'get_session_profile', ''),
    ('public', 'get_storage_buckets', ''),
    ('public', 'get_technician_private_profile', 'p_technician_profile_id uuid'),
    ('public', 'get_technician_workshop_profile', 'p_profile_id uuid'),
    ('public', 'grant_repair_visual_consent', 'p_repair_request_id uuid'),
    ('public', 'guard_completed_repair_relationships', ''),
    ('public', 'guard_facility_drop_off_approval', ''),
    ('public', 'guard_owner_membership_mutation', ''),
    ('public', 'guard_repair_completion_load_test', ''),
    ('public', 'guard_repair_messages_update', ''),
    ('public', 'guard_service_history_immutability', ''),
    ('public', 'guard_technician_profile_mutation', ''),
    ('public', 'handle_facility_owner_membership', ''),
    ('public', 'handle_facility_ownership_transfer', ''),
    ('public', 'invite_technician_to_facility', 'p_facility_id uuid, p_technician_phone text, p_role text'),
    ('public', 'is_active_facility_member', 'p_facility_id uuid'),
    ('public', 'protect_profile_role', ''),
    ('public', 'protect_technician_verification', ''),
    ('public', 'recalculate_technician_rating', ''),
    ('public', 'receive_service_centre_stock', 'p_part_id uuid, p_quantity integer, p_reason text'),
    ('public', 'record_load_test_signoff', 'p_repair_request_id uuid, p_passed boolean, p_notes text'),
    ('public', 'record_offline_payment_clearance', 'p_repair_request_id uuid, p_payment_method text, p_payment_reference text'),
    ('public', 'reject_facility_invitation', 'p_membership_id uuid'),
    ('public', 'release_cancelled_workshop_equipment', 'p_repair_request_id uuid, p_notes text'),
    ('public', 'release_workshop_bay_reservation', 'p_repair_request_id uuid, p_reason text'),
    ('public', 'remove_facility_member', 'p_facility_id uuid, p_technician_profile_id uuid'),
    ('public', 'renew_workshop_bay_reservation', 'p_reservation_id uuid, p_extension_interval interval, p_notes text'),
    ('public', 'request_service_centre_part', 'p_repair_request_id uuid, p_part_id uuid, p_quantity integer, p_notes text'),
    ('public', 'reserve_workshop_bay', 'p_repair_request_id uuid, p_facility_id uuid, p_expiry_interval interval'),
    ('public', 'return_service_centre_part', 'p_repair_request_id uuid, p_part_id uuid, p_quantity integer, p_reason text'),
    ('public', 'revise_quote_atomic', 'p_previous_quote_id uuid, p_repair_request_id uuid, p_labour_description text, p_labour_amount numeric, p_tax_percent numeric, p_estimated_completion text, p_warranty_terms text, p_technician_explanation text, p_items jsonb'),
    ('public', 'revoke_facility_invitation', 'p_membership_id uuid'),
    ('public', 'revoke_repair_visual_consent', 'p_repair_request_id uuid'),
    ('public', 'save_repair_visual_diagnostic', 'p_repair_request_id uuid, p_claim_token uuid, p_executed_by_profile_id uuid, p_diagnostic_payload jsonb'),
    ('public', 'set_current_timestamp_updated_at', ''),
    ('public', 'transfer_facility_ownership', 'p_facility_id uuid, p_new_owner_profile_id uuid'),
    ('public', 'trg_enforce_technician_part_request_fields', ''),
    ('public', 'update_service_centre_part_request_eta', 'p_request_id uuid, p_estimated_arrival_at timestamp with time zone, p_notes text'),
    ('public', 'verify_technician_kyc', 'p_technician_profile_id uuid, p_document_type text, p_masked_id text, p_remarks text')
),
actual_app_routines AS (
  SELECT
    p.oid,
    n.nspname AS schema_name,
    p.proname AS routine_name,
    pg_catalog.regexp_replace(
      pg_catalog.pg_get_function_identity_arguments(p.oid),
      '\mpublic\.user_role\M',
      'user_role',
      'g'
    ) AS identity_args,
    r_own.rolname AS routine_owner,
    p.prosecdef,
    p.proconfig,
    COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner)) AS effective_proacl
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_catalog.pg_roles r_own ON r_own.oid = p.proowner
  WHERE n.nspname IN ('public', 'app_security')
    AND p.prokind IN ('f', 'p')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_depend d
      WHERE d.classid = 'pg_catalog.pg_proc'::regclass
        AND d.objid = p.oid
        AND d.deptype = 'e'
    )
),
violations AS (
  -- 7.0 Validate explicit expected_pre_m1_owner parameter
  SELECT 'INVALID_EXPECTED_PRE_M1_OWNER_PARAM' AS check_id,
         'params.expected_pre_m1_owner' AS object_name,
         pg_catalog.format('actual=%s (expected supabase_admin or postgres)', p.expected_pre_m1_owner) AS detail
  FROM params p
  WHERE p.expected_pre_m1_owner NOT IN ('supabase_admin'::name, 'postgres'::name)

  UNION ALL

  -- 7.1 Missing or misconfigured M1 routine (schema, signature, owner, prosecdef, proconfig)
  SELECT 'M1_ROUTINE_MISSING_OR_CONFIG_DRIFT' AS check_id,
         em.schema_name || '.' || em.routine_name || '(' || em.identity_args || ')' AS object_name,
         pg_catalog.format('owner=%s secdef=%s config=%s',
           COALESCE(ar.routine_owner, '<MISSING>'), ar.prosecdef, ar.proconfig::text) AS detail
  FROM expected_m1_routines em
  LEFT JOIN actual_app_routines ar
    ON ar.schema_name = em.schema_name
   AND ar.routine_name = em.routine_name
   AND ar.identity_args = em.identity_args
  WHERE ar.oid IS NULL
     OR ar.routine_owner <> 'postgres'
     OR ar.prosecdef IS DISTINCT FROM em.expected_secdef
     OR COALESCE(ar.proconfig, '{}'::text[]) IS DISTINCT FROM ARRAY['search_path=""']::text[]

  UNION ALL

  -- 7.2 Missing expected EXECUTE grant on M1 routine (or wrong grantor)
  SELECT 'MISSING_M1_ROUTINE_EXECUTE_GRANT',
         ep.schema_name || '.' || ep.routine_name,
         pg_catalog.format('expected=(grantee=%s, grantor=postgres)', ep.grantee)
  FROM expected_m1_proacl ep
  WHERE NOT EXISTS (
    SELECT 1
    FROM actual_app_routines ar
    CROSS JOIN LATERAL pg_catalog.aclexplode(ar.effective_proacl) a
    LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
    LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
    WHERE ar.schema_name = ep.schema_name
      AND ar.routine_name = ep.routine_name
      AND ar.identity_args = ep.identity_args
      AND (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END) = ep.grantee
      AND a.privilege_type = 'EXECUTE'
      AND COALESCE(r_grantor.rolname, '') = 'postgres'
      AND a.is_grantable = FALSE
  )

  UNION ALL

  -- 7.3 Unexpected EXECUTE grant or non-postgres grantor on M1 routine
  SELECT 'UNEXPECTED_M1_ROUTINE_ACL_OR_GRANTOR',
         ar.schema_name || '.' || ar.routine_name,
         pg_catalog.format('actual=(owner=%s, grantee=%s, priv=%s, grantor=%s, grantable=%s)',
           ar.routine_owner,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
           a.privilege_type,
           COALESCE(r_grantor.rolname, a.grantor::text),
           a.is_grantable)
  FROM actual_app_routines ar
  JOIN expected_m1_routines em
    ON em.schema_name = ar.schema_name
   AND em.routine_name = ar.routine_name
   AND em.identity_args = ar.identity_args
  CROSS JOIN LATERAL pg_catalog.aclexplode(ar.effective_proacl) a
  LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE COALESCE(r_grantor.rolname, '') <> 'postgres'
     OR a.privilege_type <> 'EXECUTE'
     OR a.is_grantable IS TRUE
     OR NOT EXISTS (
       SELECT 1 FROM expected_m1_proacl ep
       WHERE ep.schema_name = ar.schema_name
         AND ep.routine_name = ar.routine_name
         AND ep.identity_args = ar.identity_args
         AND ep.grantee = CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END
     )

  UNION ALL

  -- 7.4 Missing untouched Pre-M1 routine (exact 65)
  SELECT 'MISSING_PRE_M1_ROUTINE',
         epr.schema_name || '.' || epr.routine_name || '(' || epr.identity_args || ')',
         'missing_from_catalog'
  FROM expected_pre_m1_routines epr
  WHERE NOT EXISTS (
    SELECT 1 FROM actual_app_routines ar
    WHERE ar.schema_name = epr.schema_name
      AND ar.routine_name = epr.routine_name
      AND ar.identity_args = epr.identity_args
  )

  UNION ALL

  -- 7.5 Pre-M1 routine ownership or grantor drift (must remain expected_pre_m1_owner, preserving BLK-B04 in A/C1/C2)
  SELECT 'PRE_M1_ROUTINE_OWNER_OR_GRANTOR_DRIFT',
         ar.schema_name || '.' || ar.routine_name,
         pg_catalog.format('expected_owner=%s actual_owner=%s grantor=%s',
           p.expected_pre_m1_owner, ar.routine_owner, COALESCE(r_grantor.rolname, a.grantor::text))
  FROM actual_app_routines ar
  JOIN expected_pre_m1_routines epr
    ON epr.schema_name = ar.schema_name
   AND epr.routine_name = ar.routine_name
   AND epr.identity_args = ar.identity_args
  CROSS JOIN params p
  CROSS JOIN LATERAL pg_catalog.aclexplode(ar.effective_proacl) a
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE ar.routine_owner <> p.expected_pre_m1_owner
     OR COALESCE(r_grantor.rolname, '') <> p.expected_pre_m1_owner

  UNION ALL

  -- 7.6 Any unexpected non-extension routine / duplicate overload in public or app_security
  SELECT 'UNEXPECTED_APP_ROUTINE',
         ar.schema_name || '.' || ar.routine_name || '(' || ar.identity_args || ')',
         pg_catalog.format('owner=%s', ar.routine_owner)
  FROM actual_app_routines ar
  WHERE NOT EXISTS (
          SELECT 1 FROM expected_m1_routines em
          WHERE em.schema_name = ar.schema_name AND em.routine_name = ar.routine_name AND em.identity_args = ar.identity_args
        )
    AND NOT EXISTS (
          SELECT 1 FROM expected_pre_m1_routines epr
          WHERE epr.schema_name = ar.schema_name AND epr.routine_name = ar.routine_name AND epr.identity_args = ar.identity_args
        )
)
SELECT check_id, object_name, detail
FROM violations
ORDER BY check_id, object_name, detail;

-- ==============================================================================
-- Q8 (Zero-Row Assertion — MUST RETURN 0 ROWS IN ALL TOPOLOGIES A, B, C1, C2):
-- Verifies exact 19 untouched Pre-M1 tables (zero missing/extra public tables, exact
-- per-topology owner & grantor, service_role arwd retained, PRE_M1 attacl grantor=owner)
-- AND public.drop_off_receipt_seq per-topology owner/grantor & exact non-owner ACLs.
-- PARAMETER (psql CLI variable, NO hardcoded default):
--   Pass `-v expected_pre_m1_owner=supabase_admin` for Topologies A, C1, C2;
--   Pass `-v expected_pre_m1_owner=postgres`       for Topology B.
--   (Standalone non-psql editors without :-vars must substitute the literal string explicitly.)
-- ==============================================================================
WITH params AS (
  SELECT :'expected_pre_m1_owner'::name AS expected_pre_m1_owner
),
expected_pre_m1_tables (table_name) AS (
  VALUES
    ('facility_bay_reservations'), ('facility_memberships'), ('notifications'),
    ('profile_auth_secrets'), ('profile_contacts'), ('profiles'),
    ('quote_items'), ('quotes'), ('repair_assignment_history'),
    ('repair_dispatch_locations'), ('repair_facilities'), ('repair_messages'),
    ('repair_notes'), ('repair_requests'), ('repair_timeline'),
    ('service_centre_part_requests'), ('service_centre_part_sales'),
    ('service_centre_parts'), ('service_centre_stock_audit')
),
expected_all_25_tables (table_name) AS (
  SELECT table_name FROM expected_pre_m1_tables
  UNION ALL
  VALUES ('equipment'), ('service_history'), ('technician_profiles'), ('technician_reviews'),
         ('equipment_hour_logs'), ('equipment_hour_corrections')
),
expected_seq_non_owner_acl (grantee, privilege_type) AS (
  VALUES
    ('authenticated', 'SELECT'),
    ('authenticated', 'USAGE'),
    ('service_role', 'SELECT'),
    ('service_role', 'USAGE')
),
violations AS (
  -- 8.0 Validate explicit expected_pre_m1_owner parameter
  SELECT 'INVALID_EXPECTED_PRE_M1_OWNER_PARAM' AS check_id,
         'params.expected_pre_m1_owner' AS object_name,
         pg_catalog.format('actual=%s (expected supabase_admin or postgres)', p.expected_pre_m1_owner) AS detail
  FROM params p
  WHERE p.expected_pre_m1_owner NOT IN ('supabase_admin'::name, 'postgres'::name)

  UNION ALL

  -- 8.1 Missing untouched Pre-M1 table or unexpected ownership change
  SELECT 'PRE_M1_TABLE_MISSING_OR_OWNER_DRIFT' AS check_id,
         ept.table_name AS object_name,
         pg_catalog.format('expected_owner=%s actual_owner=%s', p.expected_pre_m1_owner, COALESCE(r_own.rolname, '<MISSING>')) AS detail
  FROM expected_pre_m1_tables ept
  CROSS JOIN params p
  LEFT JOIN pg_catalog.pg_class c
    ON c.relname = ept.table_name
   AND c.relkind IN ('r', 'p')
   AND c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
  LEFT JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  WHERE c.oid IS NULL OR r_own.rolname <> p.expected_pre_m1_owner

  UNION ALL

  -- 8.2 Unexpected extra table in public schema (outside exact 25)
  SELECT 'UNEXPECTED_PUBLIC_TABLE', c.relname, pg_catalog.format('owner=%s', r_own.rolname)
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT EXISTS (SELECT 1 FROM expected_all_25_tables a25 WHERE a25.table_name = c.relname)

  UNION ALL

  -- 8.3 Pre-M1 table relacl grantor drift (must equal expected_pre_m1_owner)
  SELECT 'PRE_M1_TABLE_GRANTOR_DRIFT', c.relname,
         pg_catalog.format('owner=%s grantee=%s grantor=%s expected=%s',
           r_own.rolname,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
           COALESCE(r_grantor.rolname, a.grantor::text),
           p.expected_pre_m1_owner)
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  JOIN expected_pre_m1_tables ept ON ept.table_name = c.relname
  CROSS JOIN params p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
  LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND (r_own.rolname <> p.expected_pre_m1_owner OR COALESCE(r_grantor.rolname, '') <> p.expected_pre_m1_owner)

  UNION ALL

  -- 8.4 Pre-M1 tables must preserve service_role arwd (so postgres-owned M1 routines retain DML)
  SELECT 'PRE_M1_SERVICE_ROLE_DML_LOST', ept.table_name, pg_catalog.format('missing_service_role_priv=%s', req.priv)
  FROM expected_pre_m1_tables ept
  JOIN pg_catalog.pg_class c
    ON c.relname = ept.table_name
   AND c.relkind IN ('r', 'p')
   AND c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
  CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS req(priv)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
    WHERE r_g.rolname = 'service_role' AND a.privilege_type = req.priv
  )

  UNION ALL

  -- 8.5 Remaining 32 Pre-M1 column attacl entries must preserve expected_pre_m1_owner & self-grantor
  SELECT 'PRE_M1_COL_ACL_OWNER_OR_GRANTOR_DRIFT', c.relname || '.' || att.attname,
         pg_catalog.format('owner=%s grantor=%s expected=%s',
           r_own.rolname, COALESCE(r_grantor.rolname, a.grantor::text), p.expected_pre_m1_owner)
  FROM pg_catalog.pg_attribute att
  JOIN pg_catalog.pg_class c ON c.oid = att.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  JOIN expected_pre_m1_tables ept ON ept.table_name = c.relname
  CROSS JOIN params p
  CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND att.attnum > 0
    AND NOT att.attisdropped
    AND att.attacl IS NOT NULL
    AND (r_own.rolname <> p.expected_pre_m1_owner OR COALESCE(r_grantor.rolname, '') <> p.expected_pre_m1_owner)

  UNION ALL

  -- 8.6 Sequence presence, unexpected sequences, and drop_off_receipt_seq owner/grantor
  SELECT 'SEQUENCE_MISSING_OR_UNEXPECTED',
         COALESCE(c.relname, 'drop_off_receipt_seq'),
         pg_catalog.format('actual_owner=%s', COALESCE(r_own.rolname, '<MISSING>'))
  FROM (VALUES ('drop_off_receipt_seq')) AS req_s(seq_name)
  FULL OUTER JOIN (
    SELECT c2.relname, c2.relowner
    FROM pg_catalog.pg_class c2
    JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace
    WHERE n2.nspname = 'public' AND c2.relkind = 'S'
  ) c ON c.relname = req_s.seq_name
  LEFT JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
  CROSS JOIN params p
  WHERE c.relname IS NULL OR req_s.seq_name IS NULL OR r_own.rolname <> p.expected_pre_m1_owner

  UNION ALL

  -- 8.7 drop_off_receipt_seq missing expected owner/non-owner ACLs or wrong grantor
  SELECT 'SEQUENCE_ACL_MISSING_OR_GRANTOR_DRIFT', 'drop_off_receipt_seq',
         pg_catalog.format('expected=(%s:%s, grantor=%s)', exp_s.grantee, exp_s.privilege_type, p.expected_pre_m1_owner)
  FROM params p
  CROSS JOIN (
    SELECT grantee, privilege_type FROM expected_seq_non_owner_acl
    UNION ALL
    SELECT p2.expected_pre_m1_owner::text, priv
    FROM params p2 CROSS JOIN (VALUES ('SELECT'), ('UPDATE'), ('USAGE')) AS op(priv)
  ) AS exp_s
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('S', c.relowner))) a
    LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
    LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
    WHERE n.nspname = 'public'
      AND c.relkind = 'S'
      AND c.relname = 'drop_off_receipt_seq'
      AND (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END) = exp_s.grantee
      AND a.privilege_type = exp_s.privilege_type
      AND COALESCE(r_grantor.rolname, '') = p.expected_pre_m1_owner
      AND a.is_grantable = FALSE
  )

  UNION ALL

  -- 8.8 drop_off_receipt_seq unexpected non-owner grant (e.g., anon/PUBLIC/UPDATE) or wrong grantor
  SELECT 'SEQUENCE_UNEXPECTED_ACL', 'drop_off_receipt_seq',
         pg_catalog.format('grantee=%s priv=%s grantor=%s grantable=%s',
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
           a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable)
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN params p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('S', c.relowner))) a
  LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
  LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
  WHERE n.nspname = 'public'
    AND c.relkind = 'S'
    AND c.relname = 'drop_off_receipt_seq'
    AND (
      COALESCE(r_grantor.rolname, '') <> p.expected_pre_m1_owner
      OR a.is_grantable IS TRUE
      OR (a.grantee <> c.relowner AND NOT EXISTS (
           SELECT 1 FROM expected_seq_non_owner_acl es
           WHERE es.grantee = CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END
             AND es.privilege_type = a.privilege_type
         ))
    )
)
SELECT check_id, object_name, detail
FROM violations
ORDER BY check_id, object_name, detail;

-- ==============================================================================
-- Q9 (Zero-Row Assertion — MUST RETURN 0 ROWS IN ALL TOPOLOGIES A, B, C1, C2):
-- Verifies all 25 public tables retain RLS enabled (relrowsecurity=true,
-- relforcerowsecurity=false) AND exact symmetric-diff set equality across all 76 RLS
-- policies including policy name, cmd, permissive, sorted roles, qual, and with_check
-- from the authoritative migration definitions (#01-#47).
--
-- NULL & Representation Normalization Rules:
--   1. SQL NULL is preserved distinctly (CASE WHEN ... IS NULL THEN NULL::text) and
--      compared via IS NOT DISTINCT FROM (never conflating NULL with '' or 'true').
--   2. Only PostgreSQL pg_get_expr() session search_path schema-visibility differences
--      are normalized: strip \mpublic\. (schema qualification omitted when public is in
--      search_path) and normalize \mauth\.uid\( -> uid( (omitted when auth is in
--      search_path, as in catalog_parsed.json under supabase_admin, vs. kept when
--      search_path = 'public'). app_security.can_view_profile(id) stays schema-qualified;
--      parentheses, casts, operators, subquery whitespace, and literals stay exact.
-- ==============================================================================
WITH expected_rls_tables (table_name) AS (
  VALUES
    ('equipment'), ('equipment_hour_corrections'), ('equipment_hour_logs'),
    ('facility_bay_reservations'), ('facility_memberships'), ('notifications'),
    ('profile_auth_secrets'), ('profile_contacts'), ('profiles'),
    ('quote_items'), ('quotes'), ('repair_assignment_history'),
    ('repair_dispatch_locations'), ('repair_facilities'), ('repair_messages'),
    ('repair_notes'), ('repair_requests'), ('repair_timeline'),
    ('service_centre_part_requests'), ('service_centre_part_sales'),
    ('service_centre_parts'), ('service_centre_stock_audit'),
    ('service_history'), ('technician_profiles'), ('technician_reviews')
),
expected_policies (tablename, policyname, cmd, permissive, roles, expected_qual, expected_with_check) AS (
  VALUES
    ('equipment_hour_corrections', 'Corrections view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR (requested_by = current_profile_id()) OR (EXISTS ( SELECT 1\n   FROM equipment e\n  WHERE ((e.id = equipment_hour_corrections.equipment_id) AND (e.farmer_id = current_profile_id())))) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.equipment_id = equipment_hour_corrections.equipment_id) AND (r.technician_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''REQUESTED''::repair_status, ''CANCELLATION_REQUESTED''::repair_status, ''COMPLETED''::repair_status, ''CANCELLED''::repair_status]))))))', NULL::text),
    ('equipment_hour_logs', 'Hour logs view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM equipment e\n  WHERE ((e.id = equipment_hour_logs.equipment_id) AND (e.farmer_id = current_profile_id())))) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.equipment_id = equipment_hour_logs.equipment_id) AND (r.technician_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''REQUESTED''::repair_status, ''CANCELLATION_REQUESTED''::repair_status, ''COMPLETED''::repair_status, ''CANCELLED''::repair_status]))))))', NULL::text),
    ('equipment', 'Equipment view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '((farmer_id = current_profile_id()) OR (current_user_role() = ANY (ARRAY[''technician''::user_role, ''admin''::user_role])))', NULL::text),
    ('equipment', 'Farmers can insert own equipment', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, '(farmer_id = current_profile_id())'),
    ('equipment', 'Farmers can update own equipment', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(farmer_id = current_profile_id())', '(farmer_id = current_profile_id())'),
    ('facility_bay_reservations', 'p_admin_select_all_reservations', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text]))', NULL::text),
    ('facility_bay_reservations', 'p_facility_member_select_reservations', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(EXISTS ( SELECT 1\n   FROM facility_memberships fm\n  WHERE ((fm.facility_id = facility_bay_reservations.facility_id) AND (fm.technician_profile_id = current_profile_id()) AND (fm.status = ''ACTIVE''::text))))', NULL::text),
    ('facility_bay_reservations', 'p_farmer_select_own_reservations', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '(farmer_profile_id = current_profile_id())', NULL::text),
    ('facility_memberships', 'facility_memberships_delete_policy', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((technician_profile_id = current_profile_id()) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])) OR (EXISTS ( SELECT 1\n   FROM facility_memberships m\n  WHERE ((m.facility_id = facility_memberships.facility_id) AND (m.technician_profile_id = current_profile_id()) AND (m.role = ''OWNER''::text) AND (m.status = ''ACTIVE''::text)))) OR ((role = ''TECHNICIAN''::text) AND (EXISTS ( SELECT 1\n   FROM facility_memberships m\n  WHERE ((m.facility_id = facility_memberships.facility_id) AND (m.technician_profile_id = current_profile_id()) AND (m.role = ''MANAGER''::text) AND (m.status = ''ACTIVE''::text))))))', NULL::text),
    ('facility_memberships', 'facility_memberships_select_policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '((technician_profile_id = current_profile_id()) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])) OR is_active_facility_member(facility_id))', NULL::text),
    ('notifications', 'Notifications insert policy', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'((current_user_role() = ''admin''::user_role) OR ((current_user_role() = ''technician''::user_role) AND ((recipient_role = ''admin''::user_role) OR ((recipient_role = ''farmer''::user_role) AND (recipient_user_id IS NOT NULL) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE (((r.technician_id = current_profile_id()) OR (current_profile_id() = ANY (r.declined_by))) AND (r.farmer_id = notifications.recipient_user_id))))))) OR ((current_user_role() = ''farmer''::user_role) AND ((recipient_role = ''admin''::user_role) OR ((recipient_role = ''technician''::user_role) AND (recipient_user_id IS NOT NULL) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.farmer_id = current_profile_id()) AND (r.technician_id = notifications.recipient_user_id))))))))'),
    ('notifications', 'Notifications update read status', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((recipient_user_id = current_profile_id()) OR ((recipient_user_id IS NULL) AND (recipient_role = current_user_role())) OR (current_user_role() = ''admin''::user_role))', NULL::text),
    ('notifications', 'Notifications view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '((recipient_user_id = current_profile_id()) OR ((recipient_user_id IS NULL) AND (recipient_role = current_user_role())) OR (current_user_role() = ''admin''::user_role))', NULL::text),
    ('profile_auth_secrets', 'profile_auth_secrets_delete_own', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(auth_user_id = auth.uid())', NULL::text),
    ('profile_auth_secrets', 'profile_auth_secrets_insert_own', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, '(auth_user_id = auth.uid())'),
    ('profile_auth_secrets', 'profile_auth_secrets_select_own', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '(auth_user_id = auth.uid())', NULL::text),
    ('profile_auth_secrets', 'profile_auth_secrets_update_own', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(auth_user_id = auth.uid())', '(auth_user_id = auth.uid())'),
    ('profile_contacts', 'profile_contacts_delete_policy', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((profile_id = current_profile_id()) OR (current_user_role() = ''admin''::user_role))', NULL::text),
    ('profile_contacts', 'profile_contacts_insert_policy', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, '((profile_id = current_profile_id()) OR (current_user_role() = ''admin''::user_role))'),
    ('profile_contacts', 'profile_contacts_select_policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((profile_id = current_profile_id()) OR ((current_user_role() = ''admin''::user_role) AND ((EXISTS ( SELECT 1\n   FROM profiles p\n  WHERE ((p.id = profile_contacts.profile_id) AND (p.role = ''technician''::user_role)))) OR (EXISTS ( SELECT 1\n   FROM repair_requests rr\n  WHERE (rr.farmer_id = profile_contacts.profile_id))))) OR (EXISTS ( SELECT 1\n   FROM repair_requests rr\n  WHERE ((((rr.farmer_id = profile_contacts.profile_id) AND (rr.technician_id = current_profile_id())) OR ((rr.technician_id = profile_contacts.profile_id) AND (rr.farmer_id = current_profile_id()))) AND (rr.status <> ALL (ARRAY[''COMPLETED''::repair_status, ''CANCELLED''::repair_status])) AND ((rr.declined_by IS NULL) OR (NOT (current_profile_id() = ANY (rr.declined_by))))))))', NULL::text),
    ('profile_contacts', 'profile_contacts_update_policy', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((profile_id = current_profile_id()) OR (current_user_role() = ''admin''::user_role))', '((profile_id = current_profile_id()) OR (current_user_role() = ''admin''::user_role))'),
    ('profiles', 'Profiles are viewable by authenticated users', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], 'true', NULL::text),
    ('profiles', 'profiles_delete_policy', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', NULL::text),
    ('profiles', 'profiles_select_policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], 'app_security.can_view_profile(id)', NULL::text),
    ('profiles', 'profiles_update_policy', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((id = current_profile_id()) OR (current_user_role() = ''admin''::user_role))', '((id = current_profile_id()) OR (current_user_role() = ''admin''::user_role))'),
    ('quote_items', 'Quote items manage policy', 'ALL', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((EXISTS ( SELECT 1\n   FROM (quotes q\n     JOIN repair_requests r ON ((r.id = q.repair_request_id)))\n  WHERE ((q.id = quote_items.quote_id) AND (r.technician_id = current_profile_id())))) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))', NULL::text),
    ('quote_items', 'Quote items view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((EXISTS ( SELECT 1\n   FROM (quotes q\n     JOIN repair_requests r ON ((r.id = q.repair_request_id)))\n  WHERE ((q.id = quote_items.quote_id) AND ((r.technician_id = current_profile_id()) OR (r.farmer_id = current_profile_id()))))) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))', NULL::text),
    ('quotes', 'Authorized users can update quotes', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = quotes.repair_request_id) AND ((r.technician_id = current_profile_id()) OR (r.farmer_id = current_profile_id()))))) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))', NULL::text),
    ('quotes', 'Quotes view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = quotes.repair_request_id) AND ((r.technician_id = current_profile_id()) OR (r.farmer_id = current_profile_id()))))) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))', NULL::text),
    ('quotes', 'Technicians can create quotes', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'(((technician_id = current_profile_id()) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = quotes.repair_request_id) AND (r.technician_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''COMPLETED''::repair_status, ''CANCELLED''::repair_status, ''CANCELLATION_REQUESTED''::repair_status])))))) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))'),
    ('quotes', 'Technicians can delete orphan quotes', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((((technician_id = current_profile_id()) AND (current_user_role() = ''technician''::user_role)) OR (current_user_role() = ''admin''::user_role)) AND (status = ''PENDING''::quote_status) AND (NOT (EXISTS ( SELECT 1\n   FROM quote_items qi\n  WHERE (qi.quote_id = quotes.id)))))', NULL::text),
    ('repair_assignment_history', 'Admins can view all repair assignment history', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text]))', NULL::text),
    ('repair_assignment_history', 'Farmers can view assignment history for their repairs', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(EXISTS ( SELECT 1\n   FROM repair_requests rr\n  WHERE ((rr.id = repair_assignment_history.repair_request_id) AND (rr.farmer_id = current_profile_id()))))', NULL::text),
    ('repair_assignment_history', 'Technicians can view assigned repair history', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(EXISTS ( SELECT 1\n   FROM repair_requests rr\n  WHERE ((rr.id = repair_assignment_history.repair_request_id) AND (rr.technician_id = current_profile_id()))))', NULL::text),
    ('repair_dispatch_locations', 'Admins and ticket farmers can delete repair dispatch location', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_dispatch_locations.repair_request_id) AND (r.farmer_id = current_profile_id())))))', NULL::text),
    ('repair_dispatch_locations', 'Authorized viewers can view repair dispatch location', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_dispatch_locations.repair_request_id) AND ((r.farmer_id = current_profile_id()) OR ((r.technician_id = current_profile_id()) AND (r.status <> ''CANCELLED''::repair_status)))))))', NULL::text),
    ('repair_dispatch_locations', 'Farmers and admins can update own repair dispatch location', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_dispatch_locations.repair_request_id) AND (r.farmer_id = current_profile_id())))))', E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_dispatch_locations.repair_request_id) AND (r.farmer_id = current_profile_id())))))'),
    ('repair_dispatch_locations', 'Farmers can insert repair dispatch location for own repair', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_dispatch_locations.repair_request_id) AND (r.farmer_id = current_profile_id())))))'),
    ('repair_facilities', 'repair_facilities_insert_policy', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, '(((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text, ''technician''::text])) AND (owner_profile_id = current_profile_id()))'),
    ('repair_facilities', 'repair_facilities_select_policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(((drop_off_approved = true) AND (is_active = true)) OR (owner_profile_id = current_profile_id()) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])) OR (EXISTS ( SELECT 1\n   FROM facility_memberships\n  WHERE ((facility_memberships.facility_id = repair_facilities.id) AND (facility_memberships.technician_profile_id = current_profile_id()) AND (facility_memberships.status = ''ACTIVE''::text)))))', NULL::text),
    ('repair_facilities', 'repair_facilities_update_policy', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((owner_profile_id = current_profile_id()) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])) OR (EXISTS ( SELECT 1\n   FROM facility_memberships\n  WHERE ((facility_memberships.facility_id = repair_facilities.id) AND (facility_memberships.technician_profile_id = current_profile_id()) AND (facility_memberships.role = ANY (ARRAY[''OWNER''::text, ''MANAGER''::text])) AND (facility_memberships.status = ''ACTIVE''::text)))))', NULL::text),
    ('repair_messages', 'Admins can delete repair messages', 'DELETE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', NULL::text),
    ('repair_messages', 'Authorized participants and admins can send repair messages', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'((sender_id = current_profile_id()) AND (sender_id <> recipient_id) AND (((current_user_role() = ''admin''::user_role) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_messages.repair_request_id) AND ((r.farmer_id = repair_messages.recipient_id) OR (r.technician_id = repair_messages.recipient_id)))))) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_messages.repair_request_id) AND (((r.farmer_id = current_profile_id()) AND ((r.technician_id = repair_messages.recipient_id) OR (EXISTS ( SELECT 1\n           FROM profiles p\n          WHERE ((p.id = repair_messages.recipient_id) AND (p.role = ''admin''::user_role)))))) OR ((r.technician_id = current_profile_id()) AND ((r.farmer_id = repair_messages.recipient_id) OR (EXISTS ( SELECT 1\n           FROM profiles p\n          WHERE ((p.id = repair_messages.recipient_id) AND (p.role = ''admin''::user_role))))))))))))'),
    ('repair_messages', 'Authorized participants and admins can view repair messages', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_messages.repair_request_id) AND ((r.farmer_id = current_profile_id()) OR (r.technician_id = current_profile_id()))))))', NULL::text),
    ('repair_messages', 'Recipients can update message read status', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(recipient_id = current_profile_id())', '(recipient_id = current_profile_id())'),
    ('repair_notes', 'Repair notes insert policy', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'((author_id = current_profile_id()) AND (((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])) OR ((current_user_role() = ''technician''::user_role) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_notes.repair_request_id) AND (r.technician_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''REQUESTED''::repair_status, ''CANCELLATION_REQUESTED''::repair_status, ''COMPLETED''::repair_status, ''CANCELLED''::repair_status]))))))))'),
    ('repair_notes', 'Repair notes view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_notes.repair_request_id) AND ((r.farmer_id = current_profile_id()) OR (r.technician_id = current_profile_id()) OR ((current_user_role() = ''technician''::user_role) AND (r.technician_id IS NULL) AND (r.status = ''REQUESTED''::repair_status)) OR (current_user_role() = ''admin''::user_role)))))', NULL::text),
    ('repair_requests', 'Admins have full operational update access', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', '(current_user_role() = ''admin''::user_role)'),
    ('repair_requests', 'Farmers can create repair requests', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, '(farmer_id = current_profile_id())'),
    ('repair_requests', 'Farmers can directly cancel unassigned repairs', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((farmer_id = current_profile_id()) AND (status = ''REQUESTED''::repair_status) AND (technician_id IS NULL))', '((farmer_id = current_profile_id()) AND (status = ''CANCELLED''::repair_status) AND (technician_id IS NULL))'),
    ('repair_requests', 'Farmers can update active repair requests', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((farmer_id = current_profile_id()) AND (status <> ALL (ARRAY[''CANCELLATION_REQUESTED''::repair_status, ''CANCELLED''::repair_status, ''COMPLETED''::repair_status])))', '((farmer_id = current_profile_id()) AND (status <> ALL (ARRAY[''CANCELLED''::repair_status, ''COMPLETED''::repair_status])))'),
    ('repair_requests', 'Repair requests view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '((farmer_id = current_profile_id()) OR (technician_id = current_profile_id()) OR ((current_user_role() = ''technician''::user_role) AND (technician_id IS NULL) AND (status = ''REQUESTED''::repair_status)) OR (current_user_role() = ''admin''::user_role))', NULL::text),
    ('repair_requests', 'Technicians can update assigned repairs and accept jobs', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(((technician_id = current_profile_id()) AND (status <> ALL (ARRAY[''CANCELLATION_REQUESTED''::repair_status, ''CANCELLED''::repair_status, ''COMPLETED''::repair_status]))) OR ((current_user_role() = ''technician''::user_role) AND (technician_id IS NULL) AND (status = ''REQUESTED''::repair_status)))', '(((technician_id = current_profile_id()) AND (status <> ALL (ARRAY[''CANCELLED''::repair_status, ''CANCELLATION_REQUESTED''::repair_status]))) OR ((current_user_role() = ''technician''::user_role) AND (technician_id = current_profile_id()) AND (status = ''ACCEPTED''::repair_status)) OR ((current_user_role() = ''technician''::user_role) AND (technician_id IS NULL) AND (status = ''REQUESTED''::repair_status) AND (current_profile_id() = ANY (declined_by))))'),
    ('repair_timeline', 'Repair timeline insert policy', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'(((created_by_id IS NULL) OR (created_by_id = current_profile_id())) AND (((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])) OR (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_timeline.repair_request_id) AND (((current_user_role() = ''farmer''::user_role) AND (r.farmer_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''COMPLETED''::repair_status, ''CANCELLED''::repair_status]))) OR ((current_user_role() = ''technician''::user_role) AND (r.technician_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''REQUESTED''::repair_status, ''CANCELLATION_REQUESTED''::repair_status, ''COMPLETED''::repair_status, ''CANCELLED''::repair_status])))))))))'),
    ('repair_timeline', 'Repair timeline view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = repair_timeline.repair_request_id) AND ((r.farmer_id = current_profile_id()) OR (r.technician_id = current_profile_id()) OR ((current_user_role() = ''technician''::user_role) AND (r.technician_id IS NULL) AND (r.status = ''REQUESTED''::repair_status)) OR (current_user_role() = ''admin''::user_role)))))', NULL::text),
    ('service_centre_part_requests', 'Admins can manage part requests', 'ALL', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', '(current_user_role() = ''admin''::user_role)'),
    ('service_centre_part_requests', 'Admins can update part requests', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', '(current_user_role() = ''admin''::user_role)'),
    ('service_centre_part_requests', 'Admins can view all part requests', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', NULL::text),
    ('service_centre_part_requests', 'Assigned technicians or admins can update part request ETA', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], E'((current_user_role() = ''admin''::user_role) OR ((current_user_role() = ''technician''::user_role) AND (status = ''PENDING''::text) AND (EXISTS ( SELECT 1\n   FROM repair_requests rr\n  WHERE ((rr.id = service_centre_part_requests.repair_request_id) AND (rr.technician_id = current_profile_id()))))))', E'((current_user_role() = ''admin''::user_role) OR ((current_user_role() = ''technician''::user_role) AND (status = ''PENDING''::text) AND (EXISTS ( SELECT 1\n   FROM repair_requests rr\n  WHERE ((rr.id = service_centre_part_requests.repair_request_id) AND (rr.technician_id = current_profile_id()))))))'),
    ('service_centre_part_requests', 'Technicians can cancel own pending part requests', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((current_user_role() = ''technician''::user_role) AND (requested_by = current_profile_id()) AND (status = ''PENDING''::text))', '(status = ''CANCELLED''::text)'),
    ('service_centre_part_requests', 'Technicians can request parts for assigned repairs', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'(((current_user_role() = ''technician''::user_role) AND (requested_by = current_profile_id()) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = service_centre_part_requests.repair_request_id) AND (r.technician_id = current_profile_id()) AND (r.status = ANY (ARRAY[''ACCEPTED''::repair_status, ''QUOTE_PENDING''::repair_status, ''QUOTE_REVISED''::repair_status, ''IN_PROGRESS''::repair_status, ''WAITING_FOR_PARTS''::repair_status])))))) OR (current_user_role() = ''admin''::user_role))'),
    ('service_centre_part_requests', 'Technicians can request parts for their assigned repairs', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'(((current_user_role() = ''technician''::user_role) AND (requested_by = current_profile_id()) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = service_centre_part_requests.repair_request_id) AND (r.technician_id = current_profile_id()) AND (r.status <> ALL (ARRAY[''COMPLETED''::repair_status, ''CANCELLED''::repair_status])))))) OR (current_user_role() = ''admin''::user_role))'),
    ('service_centre_part_requests', 'Technicians can view part requests for their assigned repairs', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(((current_user_role() = ''technician''::user_role) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = service_centre_part_requests.repair_request_id) AND (r.technician_id = current_profile_id()))))) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))', NULL::text),
    ('service_centre_part_sales', 'Admins can view and manage part sales', 'ALL', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', '(current_user_role() = ''admin''::user_role)'),
    ('service_centre_parts', 'Admins can manage parts catalog', 'ALL', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', '(current_user_role() = ''admin''::user_role)'),
    ('service_centre_parts', 'Staff and technicians can view parts catalog', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ANY (ARRAY[''admin''::user_role, ''technician''::user_role]))', NULL::text),
    ('service_centre_stock_audit', 'Admins can insert stock audit log', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, '(current_user_role() = ''admin''::user_role)'),
    ('service_centre_stock_audit', 'Admins can view stock audit log', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', NULL::text),
    ('service_history', 'Service history insert policy', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'(((current_user_role())::text = ANY (ARRAY[''technician''::text, ''admin''::text, ''service_centre''::text])) AND (EXISTS ( SELECT 1\n   FROM repair_requests r\n  WHERE ((r.id = service_history.repair_request_id) AND (r.status = ''COMPLETED''::repair_status) AND ((r.technician_id = current_profile_id()) OR ((current_user_role())::text = ANY (ARRAY[''admin''::text, ''service_centre''::text])))))))'),
    ('service_history', 'Service history view policy', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], E'(EXISTS ( SELECT 1\n   FROM equipment e\n  WHERE ((e.id = service_history.equipment_id) AND ((e.farmer_id = current_profile_id()) OR (current_user_role() = ANY (ARRAY[''technician''::user_role, ''admin''::user_role]))))))', NULL::text),
    ('technician_profiles', 'Admins can update technician profiles', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(current_user_role() = ''admin''::user_role)', '(current_user_role() = ''admin''::user_role)'),
    ('technician_profiles', 'tech_update_own', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '((profile_id = current_profile_id()) OR (id = auth.uid()))', '((profile_id = current_profile_id()) OR (id = auth.uid()))'),
    ('technician_profiles', 'Technician profiles are viewable by authenticated users', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], 'true', NULL::text),
    ('technician_profiles', 'Technicians can update own profile', 'UPDATE', 'PERMISSIVE', ARRAY['authenticated']::name[], '(profile_id = current_profile_id())', NULL::text),
    ('technician_reviews', 'Farmers can insert reviews for completed repairs with service h', 'INSERT', 'PERMISSIVE', ARRAY['authenticated']::name[], NULL::text, E'((farmer_profile_id = current_profile_id()) AND (EXISTS ( SELECT 1\n   FROM (service_history sh\n     JOIN repair_requests r ON ((r.id = sh.repair_request_id)))\n  WHERE ((sh.id = technician_reviews.service_history_id) AND (r.id = technician_reviews.repair_id) AND (r.farmer_id = current_profile_id()) AND (r.technician_id = technician_reviews.technician_profile_id) AND (r.status = ''COMPLETED''::repair_status)))))'),
    ('technician_reviews', 'Public and authenticated users can view published reviews', 'SELECT', 'PERMISSIVE', ARRAY['authenticated']::name[], '(is_published = true)', NULL::text)
),
normalized_expected AS (
  SELECT
    ep.tablename,
    ep.policyname,
    ep.cmd,
    ep.permissive,
    COALESCE(
      (
        SELECT pg_catalog.array_agg(r_el ORDER BY r_el::text)
        FROM pg_catalog.unnest(ep.roles) AS u(r_el)
      ),
      ARRAY[]::name[]
    ) AS roles_norm,
    CASE
      WHEN ep.expected_qual IS NULL THEN NULL::text
      ELSE pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(ep.expected_qual, '\mpublic\.', '', 'g'),
        '\mauth\.uid\(',
        'uid(',
        'g'
      )
    END AS qual_norm,
    CASE
      WHEN ep.expected_with_check IS NULL THEN NULL::text
      ELSE pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(ep.expected_with_check, '\mpublic\.', '', 'g'),
        '\mauth\.uid\(',
        'uid(',
        'g'
      )
    END AS with_check_norm
  FROM expected_policies ep
),
normalized_actual AS (
  SELECT
    p.tablename,
    p.policyname,
    p.cmd,
    p.permissive,
    COALESCE(
      (
        SELECT pg_catalog.array_agg(r_el ORDER BY r_el::text)
        FROM pg_catalog.unnest(p.roles) AS u(r_el)
      ),
      ARRAY[]::name[]
    ) AS roles_norm,
    CASE
      WHEN p.qual IS NULL THEN NULL::text
      ELSE pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(p.qual, '\mpublic\.', '', 'g'),
        '\mauth\.uid\(',
        'uid(',
        'g'
      )
    END AS qual_norm,
    CASE
      WHEN p.with_check IS NULL THEN NULL::text
      ELSE pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(p.with_check, '\mpublic\.', '', 'g'),
        '\mauth\.uid\(',
        'uid(',
        'g'
      )
    END AS with_check_norm
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
),
violations AS (
  -- 9.1 Exact 25 public tables with relrowsecurity = true and relforcerowsecurity = false
  SELECT 'TABLE_RLS_FLAG_OR_PRESENCE_MISMATCH' AS check_id,
         COALESCE(ert.table_name, c.relname) AS object_name,
         pg_catalog.format('expected_present=%s relrowsecurity=%s relforcerowsecurity=%s',
           (ert.table_name IS NOT NULL), c.relrowsecurity, c.relforcerowsecurity) AS detail
  FROM expected_rls_tables ert
  FULL OUTER JOIN (
    SELECT c2.relname, c2.relrowsecurity, c2.relforcerowsecurity
    FROM pg_catalog.pg_class c2
    JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace
    WHERE n2.nspname = 'public' AND c2.relkind IN ('r', 'p')
  ) c ON c.relname = ert.table_name
  WHERE ert.table_name IS NULL
     OR c.relname IS NULL
     OR c.relrowsecurity IS DISTINCT FROM TRUE
     OR c.relforcerowsecurity IS DISTINCT FROM FALSE

  UNION ALL

  -- 9.2 Missing or altered expected policy among the 76 (attributes + qual + with_check)
  SELECT 'MISSING_OR_DRIFTED_RLS_POLICY',
         ne.tablename || '.' || ne.policyname,
         pg_catalog.format(
           'expected=(cmd=%s, permissive=%s, roles=%s, qual=%s, with_check=%s)',
           ne.cmd, ne.permissive, ne.roles_norm::text,
           COALESCE(ne.qual_norm, '<NULL>'), COALESCE(ne.with_check_norm, '<NULL>')
         )
  FROM normalized_expected ne
  WHERE NOT EXISTS (
    SELECT 1 FROM normalized_actual na
    WHERE na.tablename = ne.tablename
      AND na.policyname = ne.policyname
      AND na.cmd = ne.cmd
      AND na.permissive = ne.permissive
      AND na.roles_norm = ne.roles_norm
      AND na.qual_norm IS NOT DISTINCT FROM ne.qual_norm
      AND na.with_check_norm IS NOT DISTINCT FROM ne.with_check_norm
  )

  UNION ALL

  -- 9.3 Any unexpected extra policy or expression/attribute drift in public schema
  SELECT 'UNEXPECTED_OR_DRIFTED_RLS_POLICY',
         na.tablename || '.' || na.policyname,
         pg_catalog.format(
           'actual=(cmd=%s, permissive=%s, roles=%s, qual=%s, with_check=%s)',
           na.cmd, na.permissive, na.roles_norm::text,
           COALESCE(na.qual_norm, '<NULL>'), COALESCE(na.with_check_norm, '<NULL>')
         )
  FROM normalized_actual na
  WHERE NOT EXISTS (
    SELECT 1 FROM normalized_expected ne
    WHERE ne.tablename = na.tablename
      AND ne.policyname = na.policyname
      AND ne.cmd = na.cmd
      AND ne.permissive = na.permissive
      AND ne.roles_norm = na.roles_norm
      AND ne.qual_norm IS NOT DISTINCT FROM na.qual_norm
      AND ne.with_check_norm IS NOT DISTINCT FROM na.with_check_norm
  )
)
SELECT check_id, object_name, detail
FROM violations
ORDER BY check_id, object_name, detail;

-- ==============================================================================
-- Q10 (Zero-Row Assertion — MUST RETURN 0 ROWS IN ALL TOPOLOGIES A, B, C1, C2):
-- Verifies all 26 active non-internal non-extension triggers across public.* (25)
-- and auth.users (1):
--   - Exact presence & zero missing/unexpected triggers
--   - Enabled mode tgenabled = 'O' (explicitly detects disabled/replica triggers)
--   - Exact bound function (fn_schema, fn_name, fn_identity_args) and normalized
--     tgdef (guarding auth.users.on_auth_user_created & BLK-B04 trigger
--     trg_recalculate_technician_rating, critical on zero-TRUNCATE Topology C1)
-- ==============================================================================
WITH expected_triggers (
  table_schema, table_name, tgname, expected_enabled, fn_schema, fn_name, fn_identity_args, expected_tgdef
) AS (
  VALUES
    ('auth', 'users', 'on_auth_user_created', 'O', 'public', 'handle_new_user', '', 'CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user()'),
    ('public', 'equipment', 'handle_equipment_updated_at', 'O', 'public', 'set_current_timestamp_updated_at', '', 'CREATE TRIGGER handle_equipment_updated_at BEFORE UPDATE ON public.equipment FOR EACH ROW EXECUTE FUNCTION set_current_timestamp_updated_at()'),
    ('public', 'equipment', 'trg_guard_equipment_mutation', 'O', 'public', 'guard_equipment_mutation', '', 'CREATE TRIGGER trg_guard_equipment_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.equipment FOR EACH ROW EXECUTE FUNCTION guard_equipment_mutation()'),
    ('public', 'equipment', 'trg_log_initial_equipment_hours', 'O', 'public', 'fn_log_initial_equipment_hours', '', 'CREATE TRIGGER trg_log_initial_equipment_hours AFTER INSERT ON public.equipment FOR EACH ROW EXECUTE FUNCTION fn_log_initial_equipment_hours()'),
    ('public', 'equipment_hour_corrections', 'trg_guard_equipment_hour_corrections_mutation', 'O', 'public', 'guard_equipment_hour_corrections_mutation', '', 'CREATE TRIGGER trg_guard_equipment_hour_corrections_mutation BEFORE DELETE OR UPDATE ON public.equipment_hour_corrections FOR EACH ROW EXECUTE FUNCTION guard_equipment_hour_corrections_mutation()'),
    ('public', 'equipment_hour_logs', 'trg_guard_equipment_hour_logs_mutation', 'O', 'public', 'guard_equipment_hour_logs_mutation', '', 'CREATE TRIGGER trg_guard_equipment_hour_logs_mutation BEFORE DELETE OR UPDATE ON public.equipment_hour_logs FOR EACH ROW EXECUTE FUNCTION guard_equipment_hour_logs_mutation()'),
    ('public', 'facility_memberships', 'trg_guard_owner_membership_mutation', 'O', 'public', 'guard_owner_membership_mutation', '', 'CREATE TRIGGER trg_guard_owner_membership_mutation BEFORE INSERT OR DELETE OR UPDATE ON public.facility_memberships FOR EACH ROW EXECUTE FUNCTION guard_owner_membership_mutation()'),
    ('public', 'profiles', 'handle_profiles_updated_at', 'O', 'public', 'set_current_timestamp_updated_at', '', 'CREATE TRIGGER handle_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION set_current_timestamp_updated_at()'),
    ('public', 'profiles', 'tr_protect_profile_role', 'O', 'public', 'protect_profile_role', '', 'CREATE TRIGGER tr_protect_profile_role BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION protect_profile_role()'),
    ('public', 'quotes', 'handle_quotes_updated_at', 'O', 'public', 'set_current_timestamp_updated_at', '', 'CREATE TRIGGER handle_quotes_updated_at BEFORE UPDATE ON public.quotes FOR EACH ROW EXECUTE FUNCTION set_current_timestamp_updated_at()'),
    ('public', 'repair_facilities', 'trg_facility_owner_membership', 'O', 'public', 'handle_facility_owner_membership', '', 'CREATE TRIGGER trg_facility_owner_membership AFTER INSERT ON public.repair_facilities FOR EACH ROW EXECUTE FUNCTION handle_facility_owner_membership()'),
    ('public', 'repair_facilities', 'trg_facility_ownership_transfer', 'O', 'public', 'handle_facility_ownership_transfer', '', 'CREATE TRIGGER trg_facility_ownership_transfer AFTER UPDATE OF owner_profile_id ON public.repair_facilities FOR EACH ROW EXECUTE FUNCTION handle_facility_ownership_transfer()'),
    ('public', 'repair_facilities', 'trg_guard_facility_drop_off_approval', 'O', 'public', 'guard_facility_drop_off_approval', '', 'CREATE TRIGGER trg_guard_facility_drop_off_approval BEFORE UPDATE ON public.repair_facilities FOR EACH ROW EXECUTE FUNCTION guard_facility_drop_off_approval()'),
    ('public', 'repair_messages', 'trg_guard_repair_messages_update', 'O', 'public', 'guard_repair_messages_update', '', 'CREATE TRIGGER trg_guard_repair_messages_update BEFORE UPDATE ON public.repair_messages FOR EACH ROW EXECUTE FUNCTION guard_repair_messages_update()'),
    ('public', 'repair_requests', 'handle_repair_requests_updated_at', 'O', 'public', 'set_current_timestamp_updated_at', '', 'CREATE TRIGGER handle_repair_requests_updated_at BEFORE UPDATE ON public.repair_requests FOR EACH ROW EXECUTE FUNCTION set_current_timestamp_updated_at()'),
    ('public', 'repair_requests', 'trg_guard_completed_repair_relationships', 'O', 'public', 'guard_completed_repair_relationships', '', 'CREATE TRIGGER trg_guard_completed_repair_relationships BEFORE UPDATE ON public.repair_requests FOR EACH ROW EXECUTE FUNCTION guard_completed_repair_relationships()'),
    ('public', 'repair_requests', 'trg_guard_repair_completion_load_test', 'O', 'public', 'guard_repair_completion_load_test', '', 'CREATE TRIGGER trg_guard_repair_completion_load_test BEFORE UPDATE ON public.repair_requests FOR EACH ROW EXECUTE FUNCTION guard_repair_completion_load_test()'),
    ('public', 'repair_requests', 'trg_sync_equipment_immobility', 'O', 'public', 'fn_sync_equipment_immobility', '', 'CREATE TRIGGER trg_sync_equipment_immobility AFTER INSERT OR UPDATE OF status, is_immobile ON public.repair_requests FOR EACH ROW EXECUTE FUNCTION fn_sync_equipment_immobility()'),
    ('public', 'repair_requests', 'trg_validate_repair_request_facility_drop_off', 'O', 'public', 'fn_validate_repair_request_facility_drop_off', '', 'CREATE TRIGGER trg_validate_repair_request_facility_drop_off BEFORE INSERT OR UPDATE OF delivery_mode, facility_id, is_immobile ON public.repair_requests FOR EACH ROW EXECUTE FUNCTION fn_validate_repair_request_facility_drop_off()'),
    ('public', 'service_centre_part_requests', 'trg_protect_technician_part_request_fields', 'O', 'public', 'trg_enforce_technician_part_request_fields', '', 'CREATE TRIGGER trg_protect_technician_part_request_fields BEFORE UPDATE ON public.service_centre_part_requests FOR EACH ROW EXECUTE FUNCTION trg_enforce_technician_part_request_fields()'),
    ('public', 'service_history', 'trg_guard_service_history_immutability', 'O', 'public', 'guard_service_history_immutability', '', 'CREATE TRIGGER trg_guard_service_history_immutability BEFORE UPDATE ON public.service_history FOR EACH ROW EXECUTE FUNCTION guard_service_history_immutability()'),
    ('public', 'technician_profiles', 'handle_technician_profiles_updated_at', 'O', 'public', 'set_current_timestamp_updated_at', '', 'CREATE TRIGGER handle_technician_profiles_updated_at BEFORE UPDATE ON public.technician_profiles FOR EACH ROW EXECUTE FUNCTION set_current_timestamp_updated_at()'),
    ('public', 'technician_profiles', 'trg_guard_technician_profile_mutation', 'O', 'public', 'guard_technician_profile_mutation', '', 'CREATE TRIGGER trg_guard_technician_profile_mutation BEFORE UPDATE ON public.technician_profiles FOR EACH ROW EXECUTE FUNCTION guard_technician_profile_mutation()'),
    ('public', 'technician_profiles', 'trg_notify_admin_on_technician_registration', 'O', 'public', 'notify_admin_on_technician_registration', '', 'CREATE TRIGGER trg_notify_admin_on_technician_registration AFTER INSERT ON public.technician_profiles FOR EACH ROW EXECUTE FUNCTION notify_admin_on_technician_registration()'),
    ('public', 'technician_profiles', 'trg_protect_technician_verification', 'O', 'public', 'protect_technician_verification', '', 'CREATE TRIGGER trg_protect_technician_verification BEFORE UPDATE ON public.technician_profiles FOR EACH ROW EXECUTE FUNCTION protect_technician_verification()'),
    ('public', 'technician_reviews', 'trg_recalculate_technician_rating', 'O', 'public', 'recalculate_technician_rating', '', 'CREATE TRIGGER trg_recalculate_technician_rating AFTER INSERT OR DELETE OR UPDATE ON public.technician_reviews FOR EACH ROW EXECUTE FUNCTION recalculate_technician_rating()')
),
actual_triggers AS (
  SELECT
    n.nspname::text AS table_schema,
    c.relname::text AS table_name,
    t.tgname::text AS tgname,
    t.tgenabled::text AS tgenabled,
    nf.nspname::text AS fn_schema,
    p.proname::text AS fn_name,
    pg_catalog.regexp_replace(
      pg_catalog.pg_get_function_identity_arguments(p.oid),
      '\mpublic\.user_role\M',
      'user_role',
      'g'
    ) AS fn_identity_args,
    pg_catalog.regexp_replace(
      pg_catalog.pg_get_triggerdef(t.oid),
      '\mEXECUTE (FUNCTION|PROCEDURE) public\.',
      'EXECUTE FUNCTION ',
      'g'
    ) AS tgdef_norm
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
  JOIN pg_catalog.pg_namespace nf ON nf.oid = p.pronamespace
  WHERE NOT t.tgisinternal
    AND (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_depend d
      WHERE d.classid = 'pg_catalog.pg_trigger'::regclass
        AND d.objid = t.oid
        AND d.deptype = 'e'
    )
),
violations AS (
  -- 10.1 Missing, disabled, or drifted expected trigger across all 26 active triggers
  SELECT 'MISSING_OR_DRIFTED_TRIGGER' AS check_id,
         et.table_schema || '.' || et.table_name || '.' || et.tgname AS object_name,
         pg_catalog.format(
           'expected=(enabled=%s, fn=%s.%s(%s), tgdef=%s) actual=(enabled=%s, fn=%s, tgdef=%s)',
           et.expected_enabled, et.fn_schema, et.fn_name, et.fn_identity_args, et.expected_tgdef,
           COALESCE(at.tgenabled, '<MISSING>'),
           COALESCE(at.fn_schema || '.' || at.fn_name || '(' || at.fn_identity_args || ')', '<MISSING>'),
           COALESCE(at.tgdef_norm, '<MISSING>')
         ) AS detail
  FROM expected_triggers et
  LEFT JOIN actual_triggers at
    ON at.table_schema = et.table_schema
   AND at.table_name = et.table_name
   AND at.tgname = et.tgname
  WHERE at.tgname IS NULL
     OR at.tgenabled IS DISTINCT FROM et.expected_enabled
     OR at.fn_schema IS DISTINCT FROM et.fn_schema
     OR at.fn_name IS DISTINCT FROM et.fn_name
     OR at.fn_identity_args IS DISTINCT FROM et.fn_identity_args
     OR at.tgdef_norm IS DISTINCT FROM et.expected_tgdef

  UNION ALL

  -- 10.2 Unexpected or drifted trigger in public.* or auth.users
  SELECT 'UNEXPECTED_OR_DRIFTED_TRIGGER' AS check_id,
         at.table_schema || '.' || at.table_name || '.' || at.tgname AS object_name,
         pg_catalog.format(
           'actual=(enabled=%s, fn=%s.%s(%s), tgdef=%s)',
           at.tgenabled, at.fn_schema, at.fn_name, at.fn_identity_args, at.tgdef_norm
         ) AS detail
  FROM actual_triggers at
  WHERE NOT EXISTS (
    SELECT 1 FROM expected_triggers et
    WHERE et.table_schema = at.table_schema
      AND et.table_name = at.table_name
      AND et.tgname = at.tgname
      AND et.expected_enabled = at.tgenabled
      AND et.fn_schema = at.fn_schema
      AND et.fn_name = at.fn_name
      AND et.fn_identity_args = at.fn_identity_args
      AND et.expected_tgdef = at.tgdef_norm
  )
)
SELECT check_id, object_name, detail
FROM violations
ORDER BY check_id, object_name, detail;
```

### 3.5 Deterministic Cross-Topology Catalog Export & Automated Comparison Protocol

Upon implementation authorization, verification of `A`, `B`, `C1`, and `C2` must **not** rely on visual inspection of query tables. Execute the following reproducible export and automated machine-readable comparison workflow:

1. **Canonical Per-Topology Artifact Layout (`scratch/phase-15/m1-crit-01-verify/`) & Quiet Parameterized Export Specification:**
   Create four completely isolated topology directories (`A/`, `B/`, `C1/`, `C2/`). Against each topology's finished PostgreSQL 17 database, execute all `11` queries (`Q1–Q5`, `Q5b`, `Q6–Q10`) via **`psql -X --no-psqlrc -q -v ON_ERROR_STOP=1 -v expected_pre_m1_owner=<supabase_admin|postgres>`** inside an explicit quiet read-only session (passing `-v expected_pre_m1_owner=supabase_admin` for `A`, `C1`, `C2`, and `-v expected_pre_m1_owner=postgres` for `B`), serialized with canonical `jsonb` key ordering, LF line endings, and UTF-8 without BOM.

   **Intentional Outer Export Wrapper Template** *(this block is a parameterized SQL template, not a standalone copy-paste query: supply the **2 explicit SQL substitution slots** `<outer_order_by_from_table_col_3>` verbatim from Column 3 below and `<query_Qi_sql_from_section_3_4_without_semicolon>` verbatim from `§3.4` with only its trailing semicolon removed — zero edits inside `Q1–Q10` SQL needed — plus the **1 required `psql` CLI `-v expected_pre_m1_owner=...` binding** consumed by `Q7` and `Q8`; both `-q` on CLI and `\set QUIET on` before `\pset`/`BEGIN READ ONLY` are mandatory so command tags `BEGIN`/`SET`/`COMMIT` and `\pset` status lines never corrupt `.json` files):*
   ```sql
   -- DOCUMENTED EXPORT WRAPPER TEMPLATE (2 verbatim SQL slots from §3.4/table + 1 psql -v variable)
   \set QUIET on
   \pset format unaligned
   \pset tuples_only on
   BEGIN READ ONLY;
   SET LOCAL search_path = 'public';
   SELECT COALESCE(
     pg_catalog.jsonb_agg(
       pg_catalog.to_jsonb(q)
       ORDER BY <outer_order_by_from_table_col_3>
     ),
     '[]'::jsonb
   )::text
   FROM (
     <query_Qi_sql_from_section_3_4_without_semicolon>
   ) AS q;
   COMMIT;
   ```
   *(Where `-q` + `\set QUIET on` suppress `BEGIN`, `SET`, `COMMIT`, and `\pset` messages so stdout is valid single-line JSON for `JSON.parse()`, and `SET LOCAL search_path = 'public';` ensures `pg_policies` in `Q3` renders `auth.uid()` and `app_security.can_view_profile(id)` identically across all topologies regardless of role defaults.)*

   Every `Q1–Q10` (and `Q5b`) export **must** use the concrete outer sort keys and exact nested array/`pg_catalog.jsonb_agg` ordering/normalization expressions specified below (verified verbatim against `§3.4`; zero unstable aggregations, zero positional `ORDER BY <int>`):

   | Query | Output File | Outer Export Sort Keys (`pg_catalog.to_jsonb(q)` Ordering) | Exact Nested Array / `pg_catalog.jsonb_agg` / Normalization Expressions Inside `Q_i` *(Verbatim from `§3.4`)* |
   | :---: | :--- | :--- | :--- |
   | **`Q1`** | `q1_tables.json` | `q.table_group, q.table_name, q.table_owner` | **`owner_privileges` (`WHERE a.grantee = c.relowner`) & `grantee_privileges` (`WHERE a.grantee <> c.relowner`) — identical in both branches:**<br>`ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END, a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor` |
   | **`Q2`** | `q2_col_acls.json` | `q.table_group, q.table_name, q.column_name, q.table_owner` | **`owner_col_privileges` (`WHERE a.grantee = c.relowner`):**<br>`ORDER BY COALESCE(r_g.rolname, a.grantee::text), a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor`<br>**`grantee_col_privileges` (`WHERE a.grantee <> c.relowner`):**<br>`ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END, a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor` |
   | **`Q3`** | `q3_policies.json` | `q.schemaname, q.tablename, q.policyname, q.cmd, q.permissive` | **`roles`:** `pg_catalog.array_agg(r_el ORDER BY r_el::text)` |
   | **`Q4`** | `q4_routines.json` | `q.routine_group, q.schema_name, q.routine_name, q.identity_args, q.routine_owner, q.prosecdef` | **`identity_args`:** `pg_catalog.regexp_replace(pg_catalog.pg_get_function_identity_arguments(p.oid), '\mpublic\.user_role\M', 'user_role', 'g')`<br>**`proconfig` (`NULL` preserved):** `CASE WHEN p.proconfig IS NULL THEN NULL::text[] ELSE COALESCE((SELECT pg_catalog.array_agg(cfg_el ORDER BY cfg_el) FROM pg_catalog.unnest(p.proconfig) AS u(cfg_el)), ARRAY[]::text[]) END`<br>**`owner_privileges` (`WHERE a.grantee = p.proowner`):**<br>`ORDER BY COALESCE(r_g.rolname, a.grantee::text), a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor`<br>**`grantee_privileges` (`WHERE a.grantee <> p.proowner`):**<br>`ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END, a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor` |
   | **`Q5`** | `q5_sequence.json` | `q.sequence_name, q.sequence_owner` | **`owner_privileges` (`WHERE a.grantee = c.relowner`):**<br>`ORDER BY COALESCE(r_g.rolname, a.grantee::text), a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor`<br>**`grantee_privileges` (`WHERE a.grantee <> c.relowner`):**<br>`ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END, a.privilege_type, COALESCE(r_grantor.rolname, a.grantor::text), a.is_grantable, a.grantee, a.grantor` |
   | **`Q5b`** | `q5b_triggers.json` | `q.table_schema, q.table_name, q.tgname` | **`fn_identity_args`:** `pg_catalog.regexp_replace(pg_catalog.pg_get_function_identity_arguments(p.oid), '\mpublic\.user_role\M', 'user_role', 'g')`<br>**`tgdef_norm`:** `pg_catalog.regexp_replace(pg_catalog.pg_get_triggerdef(t.oid), '\mEXECUTE (FUNCTION\|PROCEDURE) public\.', 'EXECUTE FUNCTION ', 'g')` |
   | **`Q6`** | `q6_aligned_and_m1_acls.json` | `q.check_id, q.object_name, q.detail` | Zero-row assertion *(empty `[]` expected; verifies `OWNER`/`grantor = 'postgres'`)* |
   | **`Q7`** | `q7_routines_assert.json` | `q.check_id, q.object_name, q.detail` | Zero-row assertion *(consumes `-v expected_pre_m1_owner=supabase_admin` on `A`/`C1`/`C2` or `postgres` on `B`)* |
   | **`Q8`** | `q8_pre_m1_and_seq_assert.json` | `q.check_id, q.object_name, q.detail` | Zero-row assertion *(consumes `-v expected_pre_m1_owner=supabase_admin` on `A`/`C1`/`C2` or `postgres` on `B`)* |
   | **`Q9`** | `q9_rls_and_policies_assert.json` | `q.check_id, q.object_name, q.detail` | **`roles_norm` (`normalized_expected` & `normalized_actual`):** `pg_catalog.array_agg(r_el ORDER BY r_el::text)`; **`qual_norm` & `with_check_norm`:** `NULL`-safe `IS NOT DISTINCT FROM` |
   | **`Q10`** | `q10_triggers_assert.json` | `q.check_id, q.object_name, q.detail` | Zero-row assertion *(empty `[]` expected; verifies all `26` triggers across `public.*` & `auth.users`, `tgenabled = 'O'`, bound functions & `tgdef_norm`)* |

   - **Intentional Notation vs. Executable SQL:** In `Q1–Q10` (`§3.4`), string tokens `'<OWNER>'`, `'<MISSING>'`, and `'<NULL>'` are executable SQL sentinel/diagnostic literals emitted by those queries, **not** template placeholders; `:'expected_pre_m1_owner'::name` inside `Q7`/`Q8` is a standard `psql` variable substitution bound via `-v expected_pre_m1_owner=...` on the `psql` command line (`supabase_admin` or `postgres`, validated by checks `7.0`/`8.0`). Only the two explicitly delimited SQL slots in the `§3.5` wrapper template above (`<outer_order_by_from_table_col_3>`, `<query_Qi_sql_from_section_3_4_without_semicolon>`), the CLI `-v` flag parameter (`<supabase_admin|postgres>`), explanatory prose markers (`<int>`, `<owner>`, `<custom_owner>`), and execution-time CLI workdir/URI parameters in `§7` (`<tmp_probe_workdir>`, `<tmp_probe_workdir_A>`, `<tmp_probe_workdir_B>`, `<pw>`, `<port>`, `<db>`, `<probe_port_a>`, `<probe_db_a>`, `<probe_port_b>`, `<probe_db_b>`, `<alt_port>`, `<url>`) are intentional non-literal notation.
   - Record provenance & integrity per topology directory: `metadata.json` (`topology`, `expected_pre_m1_owner`, `server_version`, `git_head`, `exported_at_utc`) and `sha256sums.txt` (SHA-256 digests over all `11` exports `q1`–`q5`, `q5b`, `q6`–`q10` and topology evidence reports).

2. **Strict Separation of `C1` Preservation Evidence vs. `C2` Full Regression Evidence (and `A` Smoke vs. `B` Full Regression):**
   - `C1/stateful_preservation_report.json` captures pre-upgrade vs. post-upgrade operational row counts, preserved primary keys/FKs, `'MIGRATION_BASELINE'` hour-log backfill counts, `is_immobile` recomputation counts, and non-destructive M1 RPC probe outcomes — with **`TRUNCATE` suite execution recorded as `"not_run (prohibited on C1)"`**, making `Q5b`/`Q10` trigger parity especially critical on `C1`.
   - `C2/regression_test_results.json` captures the clean post-upgrade `27`-suite / `443`-test regression run independently of `C1`.
   - `A/smoke_test_results.json` captures the `4` targeted smoke suites (`phase-15-hours-and-rls`, `phase-14-m3-live-db`, `phase-14-live-postgres`, `phase-14-m4-dropoff-lifecycle`) + isolated `reset_demo_data()` probe; `B/regression_test_results.json` captures the `27`-suite / `443`-test fresh non-superuser regression run.

3. **Automated Cross-Topology Comparison Rules & Machine-Readable Verdict (`comparison_summary.json`):**
   A deterministic read-only Node comparison script ingests `{A, B, C1, C2}` bundles, validates every `sha256sums.txt` digest and parses all `11` JSON exports cleanly (`JSON.parse()`), and fails immediately (`overall_verdict: "FAIL"`) unless **all** checks below pass:
   - **Zero-Row Acceptance Gate (`Q6–Q10`):** `q6`, `q7`, `q8`, `q9`, and `q10` array length `=== 0` in every topology `A`, `B`, `C1`, `C2`.
   - **Categories `1–6` & Category `10` Automated Invariant Equality (`A == B == C1 == C2`):**
     - **Categories `1–3` (`ALIGNED_4`, `M1_NEW_2`, `M1_19`):** Exact deep equality across `A`, `B`, `C1`, `C2` of `owner` (`'postgres'`), raw `grantor` (`'postgres'`), `owner_privileges`, `grantee_privileges`, `prosecdef`, and `proconfig` (`["search_path=\"\""]`).
     - **Category `4` (`Q3` Policies & `Q1` RLS flags):** Exact `76`-row canonical deep equality across `A`, `B`, `C1`, `C2` (`schemaname`, `tablename`, `policyname`, `permissive`, deterministically sorted `roles`, `cmd`, exact `qual` & `with_check` including `NULL` vs. string distinction — normalized solely across `search_path` if needed via `\mpublic\.` / `\mauth\.uid\(`) and `relrowsecurity = true` / `relforcerowsecurity = false` across all `25` tables.
     - **Category `5` (`Q1` Table ACLs across `25` tables):** Exact deep equality across `A`, `B`, `C1`, `C2` of normalized `(table_group, table_name, owner_privileges[].{grantee_norm, grantor_norm, privilege, is_grantable}, grantee_privileges[].{grantee_norm, grantor_norm, privilege, is_grantable})`.
     - **Category `6` (`Q2` Column ACLs across `53` columns):** Exact deep equality across `A`, `B`, `C1`, `C2` of normalized `(table_name, column_name, owner_col_privileges[].{grantee_norm, grantor_norm, privilege, is_grantable}, grantee_col_privileges[].{grantee_norm, grantor_norm, privilege, is_grantable})`, PLUS exact raw `grantor = 'postgres'` on `equipment` (`3`) & `technician_profiles` (`18`) in all 4 topologies (`A`, `B`, `C1`, `C2`) and `grantor = expected_pre_m1_owner` on the remaining `32` `PRE_M1` column ACLs.
     - **Category `10` (`Q5b` `26` Active Triggers across `public.*` and `auth.users`):** Exact `26`-row deep equality across `A`, `B`, `C1`, `C2` of `(table_schema, table_name, tgname, tgenabled = 'O', fn_schema, fn_name, fn_identity_args, tgdef_norm)`, explicitly asserting `auth.users.on_auth_user_created` (`handle_new_user`) and `BLK-B04` trigger `public.technician_reviews.trg_recalculate_technician_rating` (`recalculate_technician_rating`).
   - **Categories `7–9` Topology-Specific Expected Ownership Parity (`PRE_M1_19` tables, `PRE_M1_65` routines, `drop_off_receipt_seq`):**
     - Assert exact unnormalized raw JSON equality across `A == C1 == C2` (all owners and self-grantors = `'supabase_admin'`).
     - Assert Topology `B` matches expected owner = `'postgres'` and raw grantor = `'postgres'` on every Category `7–9` object, AND assert normalized `(owner_privileges_norm, grantee_privileges_norm, prosecdef, proconfig)` matches `A == C1 == C2 == B` 1:1.

4. **Preserved Outputs:**
   Save the machine-readable report at `scratch/phase-15/m1-crit-01-verify/comparison_summary.json` (recording per-topology `Q6–Q10` row counts, per-category `1–10` boolean PASS/FAIL status, exact JSON diff paths on any failure, verified bundle SHA-256 digests, and `overall_verdict`) paired with a concise PASS/FAIL summary table in the closeout verification report.

---

## 4. Proposed SQL Correction, Verified PG17 Preconditions, and Rationale

### 4.1 Options Analysis

| Option | Approach | Decision | Rationale |
| :---: | :--- | :---: | :--- |
| **1** | Grant `UPDATE`/`DELETE` on `equipment` back to `service_role` (allowing `postgres` to inherit via `service_role`) | **REJECTED** | Violates `BLK-B02` DAC hardening and lets raw `service_role` clients mutate protected columns if `guard_equipment_mutation()` were ever bypassed; breaks `TEST-15-01B(d)` and diverges from Topology `B`. |
| **2** | Change `#47`'s `19` routines from `OWNER TO postgres` to `OWNER TO supabase_admin` | **REJECTED** | Breaks `guard_equipment_mutation()` (`CURRENT_USER <> 'postgres'`), fails [`phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs), and fails non-superuser `postgres` baselines (`42501` attempting `ALTER ... OWNER TO supabase_admin`). |
| **3** | Blanket `$tb_owner_norm$` loop over all `public`/`app_security` tables/routines swallowing `insufficient_privilege` via `EXCEPTION ... THEN NULL` *(previous interrupted attempt)* | **REJECTED** | Over-broad (`19` unaffected tables + `65` Phase 1–14 routines unnecessarily reassigned, masking `BLK-B04`); silent `NULL` exception handler masks broken non-superuser upgrades until runtime RPCs crash. |
| **4** | **Widened Read-Only Top-of-File Preflight (Before `L39`) + Scoped `4`-Table Ownership Alignment (Right After `L635`) with Exact PG17 Preconditions** | **RECOMMENDED** | Minimal write blast radius (actual `OWNER TO postgres` alignment stays strictly scoped to the `4` restricted tables mutated by `#47` in [`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact)); top-of-file read-only preflight [`§4.4.1`](#441-top-of-file-read-only-ownership--precondition-preflight-block-before-4739--proposed-specification-only-not-applied) inspects `public` schema/target `'postgres'` prerequisites, all `4` alignment targets, all `4` non-transferred `#47`-modified pre-existing tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`), conditional `auth.users` trigger preconditions, optional already-present M1 objects, and all `5` pre-M1 modified routines *without* short-circuiting custom non-superusers on `v_owner = 'postgres'`; aborts before *any* DDL/DML on misconfigured or partially aligned upgrades; preserves intentional `supabase_admin` ownership of untouched pre-M1 objects (`A`/`C1`/`C2`); and runs as a clean no-op in Topology `B`. |

### 4.2 Two-Point Placement Inside [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) and Execution-Order Rationale

1. **Placement 1 — Top-of-File Read-Only Ownership & Precondition Preflight (Statement `1`, Strictly Before [`#47:39`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L39)):**  
   Insert `$m1_crit_01_owner_preflight$` at the very beginning of `#47`, before any DDL or DML statement.
   - **Why Checking Only the `4` Target Tables (or `L635+` Alone) Is Insufficient:** Earlier statements inside `#47` require PostgreSQL ownership and/or privileges on pre-existing objects outside the `4` aligned tables — specifically [`L39`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L39) (`ALTER TABLE public.profiles`), [`L44`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L44) (`DROP TRIGGER ... ON public.profiles`), [`L46–191`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L46-L191) (`handle_new_user()` `CREATE OR REPLACE`, `OWNER TO postgres`, `REVOKE`/`GRANT`), conditional [`L193–218`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L193-L218) (`auth.users.on_auth_user_created`), [`L221–273`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L221-L273) (`notify_admin_on_technician_registration()`), [`L275–279`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L275-L279) (`DROP/CREATE TRIGGER ... ON public.technician_profiles`), [`L285–306`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L285-L306) (`ALTER TABLE public.equipment` + `REFERENCES public.profiles`), [`L312–420`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L312-L420) (`CREATE TABLE` in `public`, `OWNER TO postgres` mid-migration followed immediately by `REVOKE`/`GRANT`/`ENABLE RLS`/`CREATE POLICY`), [`L565–609`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L565-L609) (`equipment` backfill), [`L616–635`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L616-L635) (`equipment` policies/`REVOKE`/`GRANT`), [`L900–954`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L900-L954) (`repair_requests` triggers + `repair_notes`/`repair_timeline` policies), and [`L1570–3043`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1570-L3043) (`submit_workshop_dropoff_repair`, `delete_user_account`, `reset_demo_data`). Consequently:
     - On an unaligned `supabase_admin`-owned `#01–#46` DB run by non-superuser `postgres` (`§7.2A`), failure without preflight would occur as early as `L39`.
     - On a **partially aligned** DB (where the `4` target tables were already aligned to `postgres`, while `profiles`, `repair_requests`, `repair_notes`, `repair_timeline`, or those `5` pre-M1 routines stayed owned by `supabase_admin`), a naive `4`-table preflight using `IF v_owner = 'postgres' THEN CONTINUE;` would pass Statement `1` and crash mid-file at `L39`!
     - On a **custom non-superuser executor (`CURRENT_USER <> 'postgres'`)** running atop already-`postgres`-owned tables, short-circuiting on `v_owner = 'postgres'` would miss missing `USAGE`/`SET` on `postgres` or missing `CREATE` on `public`, crashing mid-file at `L285`, `L312`, or `L359` (immediately after `L358` transfers `OWNER TO postgres`).
   - **Fail-Before-Mutation Property:** Placing the widened read-only PG17 preflight before `L39` without blind `v_owner = 'postgres'` short-circuiting guarantees that any misconfigured or partially aligned executor fails with comprehensive Statement-1 diagnostics **before *any* DDL or DML mutates the schema or ACLs**.

2. **Placement 2 — Retained Scoped `OWNER TO postgres` Alignment Block (Immediately After [`#47:635`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L635) and Strictly Before [`#47:638`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L638)):**  
   Retain the accepted `$m1_crit_01_owner_align$` `DO` block unchanged immediately after `GRANT UPDATE (photo_url, primary_crop, updated_at) ON TABLE public.equipment TO authenticated;` and strictly before `guard_equipment_mutation()`, `fn_sync_equipment_immobility()`, and Sections `7–9` RPCs — **altering ownership ONLY on the exact `4` target tables** (`public.equipment`, `public.service_history`, `public.technician_profiles`, `public.technician_reviews`).
   - **Why Actual `ALTER TABLE ... OWNER TO postgres` Stays After `L635`:** `#47:625-635` executes `REVOKE`/`GRANT` on `public.equipment` under its existing owner (`supabase_admin` in `A`/`C1`/`C2`; `postgres` in `B`). Running `ALTER TABLE public.%I OWNER TO postgres` right after `L635` invokes PostgreSQL internal helper `aclnewowner()` atomically on the finalized `relacl` and `attacl` (rewriting grantors on the `3` column grants from `supabase_admin` to `postgres`).
   - **Why Section 4 Backfill (`L565-L609`) Remains Safe:** Section 4 runs after preflight has already verified superuser (`A`/`C1`/`C2`) or pre-existing `postgres` ownership (`B`), and prior to attaching `trg_guard_equipment_mutation` at `L810`, so it succeeds cleanly in all valid topologies.

### 4.3 Corrected PostgreSQL 17 Ownership-Transfer & Preflight Preconditions

In the earlier `v1` draft, the precondition used:

```sql
pg_catalog.pg_has_role(CURRENT_USER, v_owner, 'MEMBER')
AND pg_catalog.pg_has_role(CURRENT_USER, 'postgres', 'MEMBER')
```

That predicate is **insufficient under PostgreSQL 17** `ALTER TABLE ... OWNER TO` (`ATExecChangeOwner`) and full-migration DDL semantics:

1. **Why `'MEMBER'` is wrong for the current object owner (`v_owner`):**  
   PostgreSQL checks `"You must own the table/function to use ALTER ..."` (`object_ownercheck` -> `has_privs_of_role`), which maps to **`'USAGE'`** (inherited privileges immediately active in `CURRENT_USER` without `SET ROLE`), **not** `'MEMBER'`. Since PostgreSQL 16 separated `INHERIT` and `SET` role-membership options, a role granted membership `WITH INHERIT FALSE` (even with `WITH SET TRUE`) returns `true` for `'MEMBER'` yet **fails** direct `ALTER TABLE`/`DROP TRIGGER`/`CREATE POLICY`/`CREATE OR REPLACE FUNCTION` (`42501: must be owner of ...`) unless `SET ROLE` is explicitly executed first. Migration DDL checks **`CURRENT_USER`** (`GetUserId()`), not `SESSION_USER`, so both `$m1_crit_01_owner_preflight$` and `$m1_crit_01_owner_align$` enforce:
   ```sql
   (v_owner = CURRENT_USER)
   OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE')
   ```
   and surface `owner_set_only` in error diagnostics if `USAGE` is `false` while `pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET')` is `true`.
2. **Why `'MEMBER'` is wrong for the target owner (`'postgres'`) — and why custom executors also need `USAGE` on `'postgres'`:**  
   PostgreSQL 17 requires a non-superuser executor running `ALTER ... OWNER TO postgres` to be able to **`SET ROLE`** to `'postgres'` (`member_can_set_role` -> `pg_has_role(CURRENT_USER, v_target_owner_oid, 'SET')`). Furthermore, because `#47` transfers `OWNER TO postgres` **mid-migration** on new/modified objects and immediately runs subsequent DDL/ACL statements on them (`L189->190-191`, `L271->272-279`, `L358->359-364`, `L405->406-411`, `L635+->L810/841`), any non-superuser executor with `CURRENT_USER <> 'postgres'` must hold **both `'SET'` AND `'USAGE'` on `'postgres'`** (satisfied inherently when `CURRENT_USER = 'postgres'`).
3. **Executor & Target Schema Privilege Checks (`public` + `REFERENCES` + conditional `auth.users`):**  
   For every non-superuser executor (`NOT COALESCE(v_exec_is_super, FALSE)`):
   - `CURRENT_USER` must hold **`USAGE` and `CREATE` on schema `public`** (needed for `L312`/`L383` tables, indexes, and `14` new M1 routines) plus **`REFERENCES` on `public.profiles` and `public.repair_requests`** (FK targets at `L287`/`L315`/`L317`/`L325`/`L393`/`L395`).
   - Target owner **`'postgres'` must hold `CREATE` on schema `public`** (`pg_catalog.has_schema_privilege(v_target_owner_oid, v_public_oid, 'CREATE')` — required by PG17 `ATExecChangeOwner`).
   - **`auth.users` conditional branch (`#47:193-218`):**
     - If `auth.users.on_auth_user_created` already points to `public.handle_new_user()`, `#47:193-218` executes zero DDL on `auth.users` (zero `auth.users` ownership/trigger mutation required).
     - If `on_auth_user_created` is absent (`NULL`), `#47:206-209` executes `CREATE TRIGGER`, requiring `USAGE` on schema `auth` plus `TRIGGER` privilege (or owner `USAGE`) on `auth.users` (`supabase_base_schemas.sql#L5263` grants `postgres` `TRIGGER` on `auth.users`).
     - If `on_auth_user_created` exists pointing to a *different* function OID, `#47:211-215` executes `DROP TRIGGER` + `CREATE TRIGGER`, requiring active/inherited ownership (`USAGE`) of `auth.users`'s owner (`supabase_auth_admin`).
4. **No Blind `v_owner = 'postgres'` Short-Circuit in Preflight (`§4.4.1`) vs. Write-Step Skip in `§4.4.2`:**
   - Inside **read-only `$m1_crit_01_owner_preflight$` (`§4.4.1`, before `L39`)**: Never short-circuit `IF v_owner = 'postgres' THEN CONTINUE;`. Whenever `v_exec_is_super = FALSE`, always check: **(a)** schema `public` (`USAGE`, `CREATE`), target `postgres` (`CREATE` on `public`, plus `USAGE` & `SET` when `CURRENT_USER <> 'postgres'`), **(b)** `USAGE` on current owner of all `4` aligned tables (plus target `SET`/`CREATE` if `v_owner <> 'postgres'`), **(c)** `USAGE` on current owner of the `4` non-transferred `#47`-modified tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`) and `REFERENCES` on `profiles`/`repair_requests`, **(d)** optional already-present M1 tables/routines, **(e)** any existing instances of the `5` pre-M1 routines redefined/transferred by `#47` (`handle_new_user`, `notify_admin_on_technician_registration`, `submit_workshop_dropoff_repair`, `delete_user_account`, `reset_demo_data`), and **(f)** conditional `auth.users` trigger preconditions.
   - Inside **retained `$m1_crit_01_owner_align$` (`§4.4.2`, after `L635`)**: Keeps `IF v_owner = 'postgres' THEN CONTINUE;` solely as the idempotent write-step skip before issuing `ALTER TABLE public.%I OWNER TO postgres` on ONLY the `4` aligned tables (since Statement-1 preflight + `L39–635` already executed).

| Runner / Baseline Scenario | Pre-M1 Owners at `#47` Entry (`< L39`) | `v_exec_is_super` | Schema/Role Prereqs | Object `USAGE` (`aligned_4` + `pre_m1_4` + `routines_5`) | Preflight Outcome (`< L39`) & Final Result |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`supabase_admin` (`A`, `C1`, `C2`)** | `supabase_admin` | `true` | *(bypassed)* | *(bypassed)* | Preflight passes -> `#47:39–635` runs -> `L635+` `OWNER TO postgres` on `4` tables only -> **PASS** |
| **Non-superuser `postgres` (`B` / re-run)** | `postgres` | `false` | `true` | `true` (`v_owner = CURRENT_USER`) | Preflight passes all checks -> `#47` runs -> `L635+` skips `4` already-`postgres` tables -> **Clean No-Op (`PASS`)** |
| **Unaligned upgrade (`postgres` atop `supabase_admin` `#01–#46`)** | `supabase_admin` | `false` | `public` ok | **`false`** on all `4` aligned + `4` pre-M1 tables + `5` routines | **Fails at Statement `1` (`< L39`):** raises **`42501: M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED`** before any DDL/DML (`§7.2A`) |
| **Partial alignment (`4` aligned=`postgres`, `profiles`/pre-M1=`supabase_admin`) as `postgres`** | `4`=`postgres`, rest=`supabase_admin` | `false` | `public` ok | **`true`** on `4`, **`false`** on `profiles`, `repair_*`, `5` routines | **Fails at Statement `1` (`< L39`):** catches unaligned `pre_m1_ddl_table` & `routine` before `#47:39` (`F-02` closed) |
| **Custom non-super `CURRENT_USER <> 'postgres'` lacking `USAGE` on `'postgres'`** | `postgres` | `false` | `use_target_postgres=false` | **`false`** on `postgres`-owned objects | **Fails at Statement `1` (`< L39`):** catches missing `'USAGE'` on `'postgres'` & objects despite `v_owner = 'postgres'` |
| **Custom role w/ `INHERIT FALSE, SET TRUE` on owner** | `<owner>` | `false` | checked | **`false`** (`owner_set_only=true`) | **Fails at Statement `1` (`< L39`):** raises **`42501`** noting `owner_usage=false (owner_set_only=true)` |
| **Non-super owner, `postgres` lacks `CREATE` on `public`** | `<custom_owner>` | `false` | `target_postgres_public_create=false` | `true` | **Fails at Statement `1` (`< L39`):** raises **`42501`** (`target_schema_create=false`) |

### 4.4 Proposed SQL Specification (`PROPOSED SPECIFICATION ONLY — NOT APPLIED`)

#### 4.4.1 Top-of-File Read-Only Ownership & Precondition Preflight Block (Before `#47:39` — `PROPOSED SPECIFICATION ONLY, NOT APPLIED`)

```sql
-- ==============================================================================
-- PROPOSED SPECIFICATION ONLY — NOT APPLIED IN THIS PLANNING TURN
-- TARGET LOCATION: #47 (20261110000000_phase15_m1_hours_lifecycle_auth.sql) BEFORE LINE 39 (STATEMENT 1)
-- M1-CRIT-01 PREFLIGHT: Read-Only PG17 Ownership & Privilege Precondition Check
-- Checks:
--   0. Required schemas/role/relations + public CREATE/USAGE + postgres SET/USAGE/CREATE
--   1. All 4 alignment-target tables (equipment, service_history, technician_profiles, technician_reviews)
--   2. Non-transferred #47-modified tables (profiles, repair_requests, repair_notes, repair_timeline) + FKs
--   3. Optional already-present M1 tables (equipment_hour_logs, equipment_hour_corrections)
--   4. Pre-M1 routines modified by #47 (5 routines) + optional already-present 14 new M1 routines
--   5. Conditional auth.users.on_auth_user_created trigger branch (#47:193-218)
-- Performs ZERO DDL, ZERO DML, ZERO EXCEPTION swallowing; never short-circuits custom executors on v_owner='postgres'.
-- ==============================================================================
DO $m1_crit_01_owner_preflight$
DECLARE
  v_public_oid OID;
  v_auth_schema_oid OID;
  v_auth_users_oid OID;
  v_target_owner_oid OID;
  v_exec_is_super BOOLEAN := FALSE;
  v_exec_pub_usage BOOLEAN;
  v_exec_pub_create BOOLEAN;
  v_target_pub_create BOOLEAN;
  v_can_set_target BOOLEAN;
  v_can_use_target BOOLEAN;
  v_rel TEXT;
  v_rel_oid OID;
  v_owner_oid OID;
  v_owner NAME;
  v_can_act_as_owner BOOLEAN;
  v_has_owner_set_only BOOLEAN;
  v_can_set_postgres BOOLEAN;
  v_target_has_schema_create BOOLEAN;
  v_req_ref_ok BOOLEAN;
  v_proc RECORD;
  v_auth_owner_oid OID;
  v_auth_owner NAME;
  v_existing_auth_trig_fn OID;
  v_expected_handle_new_user_oid OID;
  v_auth_schema_usage BOOLEAN;
  v_auth_has_trig_priv BOOLEAN;
  v_failures TEXT[] := ARRAY[]::TEXT[];
BEGIN
  SELECT n.oid INTO v_public_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'public';

  IF v_public_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_SCHEMA: Required schema public does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  SELECT n.oid INTO v_auth_schema_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'auth';

  IF v_auth_schema_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_SCHEMA: Required schema auth does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  SELECT c.oid, c.relowner, r.rolname
  INTO v_auth_users_oid, v_auth_owner_oid, v_auth_owner
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
  WHERE c.relnamespace = v_auth_schema_oid
    AND c.relname = 'users'
    AND c.relkind IN ('r', 'p');

  IF v_auth_users_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_RELATION: Required table auth.users does not exist.'
      USING ERRCODE = '42P01';
  END IF;

  SELECT r.oid INTO v_target_owner_oid
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = 'postgres';

  IF v_target_owner_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_ROLE: Target owner role postgres does not exist.'
      USING ERRCODE = '42704';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE)
  INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = CURRENT_USER;

  -- Verify all 8 mandatory pre-existing public tables exist unconditionally
  FOREACH v_rel IN ARRAY ARRAY[
    'equipment',
    'service_history',
    'technician_profiles',
    'technician_reviews',
    'profiles',
    'repair_requests',
    'repair_notes',
    'repair_timeline'
  ]
  LOOP
    SELECT c.relowner, r.rolname
    INTO v_owner_oid, v_owner
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
    WHERE c.relnamespace = v_public_oid
      AND c.relname = v_rel
      AND c.relkind IN ('r', 'p');

    IF v_owner_oid IS NULL THEN
      RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_MISSING_RELATION: Required table public.% does not exist.',
        v_rel
        USING ERRCODE = '42P01';
    END IF;
  END LOOP;

  -- Non-superuser PG17 precondition verification (superuser supabase_admin bypasses DAC/ownership checks).
  -- Never short-circuit on v_owner = 'postgres', ensuring custom executors and partial-alignment DBs are caught before #47:39.
  IF NOT COALESCE(v_exec_is_super, FALSE) THEN
    -- 0. Schema public + target role 'postgres' prerequisites (needed for new M1 tables/routines & post-transfer DDL)
    v_exec_pub_usage := pg_catalog.has_schema_privilege(CURRENT_USER, v_public_oid, 'USAGE');
    v_exec_pub_create := pg_catalog.has_schema_privilege(CURRENT_USER, v_public_oid, 'CREATE');
    v_target_pub_create := pg_catalog.has_schema_privilege(v_target_owner_oid, v_public_oid, 'CREATE');
    v_can_set_target := (CURRENT_USER = 'postgres'::name) OR pg_catalog.pg_has_role(CURRENT_USER, v_target_owner_oid, 'SET');
    v_can_use_target := (CURRENT_USER = 'postgres'::name) OR pg_catalog.pg_has_role(CURRENT_USER, v_target_owner_oid, 'USAGE');

    IF NOT (v_exec_pub_usage AND v_exec_pub_create AND v_target_pub_create AND v_can_set_target AND v_can_use_target) THEN
      v_failures := pg_catalog.array_append(
        v_failures,
        pg_catalog.format(
          'schema_role_prereq(public_usage=%s, public_create=%s, target_postgres_public_create=%s, set_target_postgres=%s, use_target_postgres=%s)',
          v_exec_pub_usage, v_exec_pub_create, v_target_pub_create, v_can_set_target, v_can_use_target
        )
      );
    END IF;

    -- 1. All 4 alignment-target tables (must always satisfy active owner USAGE; also target SET/CREATE when v_owner <> 'postgres')
    FOREACH v_rel IN ARRAY ARRAY[
      'equipment',
      'service_history',
      'technician_profiles',
      'technician_reviews'
    ]
    LOOP
      SELECT c.relowner, r.rolname
      INTO v_owner_oid, v_owner
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
      WHERE c.relnamespace = v_public_oid
        AND c.relname = v_rel
        AND c.relkind IN ('r', 'p');

      v_can_act_as_owner :=
        (v_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET');
      v_can_set_postgres := (v_owner = 'postgres'::name) OR v_can_set_target;
      v_target_has_schema_create := (v_owner = 'postgres'::name) OR v_target_pub_create;

      IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'aligned_target:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
            v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          )
        );
      END IF;
    END LOOP;

    -- 2. Non-transferred pre-existing tables modified by #47 DDL (#47:39,44,900,909,929) & FK targets (#47:287,315,317,325,393,395)
    FOREACH v_rel IN ARRAY ARRAY[
      'profiles',
      'repair_requests',
      'repair_notes',
      'repair_timeline'
    ]
    LOOP
      SELECT c.oid, c.relowner, r.rolname
      INTO v_rel_oid, v_owner_oid, v_owner
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
      WHERE c.relnamespace = v_public_oid
        AND c.relname = v_rel
        AND c.relkind IN ('r', 'p');

      v_can_act_as_owner :=
        (v_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET');
      v_req_ref_ok := TRUE;
      IF v_rel IN ('profiles', 'repair_requests') THEN
        v_req_ref_ok := pg_catalog.has_table_privilege(CURRENT_USER, v_rel_oid, 'REFERENCES');
      END IF;

      IF NOT (v_can_act_as_owner AND v_req_ref_ok) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'pre_m1_ddl_table:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, references_priv=%s)',
            v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_req_ref_ok
          )
        );
      END IF;
    END LOOP;

    -- 3. Optional already-present M1 hour tables (catches partial retry under mismatched ownership before L312/L383)
    FOREACH v_rel IN ARRAY ARRAY[
      'equipment_hour_logs',
      'equipment_hour_corrections'
    ]
    LOOP
      SELECT c.relowner, r.rolname
      INTO v_owner_oid, v_owner
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
      WHERE c.relnamespace = v_public_oid
        AND c.relname = v_rel
        AND c.relkind IN ('r', 'p');

      IF v_owner_oid IS NOT NULL THEN
        v_can_act_as_owner :=
          (v_owner = CURRENT_USER)
          OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE');
        v_has_owner_set_only :=
          (NOT v_can_act_as_owner)
          AND pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET');
        v_can_set_postgres := (v_owner = 'postgres'::name) OR v_can_set_target;
        v_target_has_schema_create := (v_owner = 'postgres'::name) OR v_target_pub_create;

        IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
          v_failures := pg_catalog.array_append(
            v_failures,
            pg_catalog.format(
              'existing_m1_table:public.%I(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
              v_rel, v_owner, v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
            )
          );
        END IF;
      END IF;
    END LOOP;

    -- 4. Existing instances of the 5 pre-M1 routines redefined & reassigned OWNER TO postgres by #47
    --    (plus any already-present instance of the 14 new M1 routines on partial retry)
    FOR v_proc IN
      SELECT
        exp.proname,
        exp.arg_types,
        p.proowner AS owner_oid,
        r.rolname AS owner_name
      FROM (
        VALUES
          ('handle_new_user', ''),
          ('notify_admin_on_technician_registration', ''),
          ('submit_workshop_dropoff_repair', 'uuid, uuid, text[], text, text, text[], jsonb, double precision, double precision, double precision, uuid, boolean'),
          ('delete_user_account', ''),
          ('reset_demo_data', ''),
          ('guard_equipment_hour_logs_mutation', ''),
          ('guard_equipment_hour_corrections_mutation', ''),
          ('guard_equipment_mutation', ''),
          ('fn_log_initial_equipment_hours', ''),
          ('fn_sync_equipment_immobility', ''),
          ('record_equipment_hours', 'uuid, integer, uuid, text'),
          ('request_equipment_hour_correction', 'uuid, integer, text, uuid'),
          ('review_equipment_hour_correction', 'uuid, text, text'),
          ('admin_moderate_equipment_hours', 'uuid, integer, text, text, text'),
          ('create_breakdown_repair_request', 'uuid, text[], text, text, boolean, text[], jsonb, double precision, double precision, double precision, uuid'),
          ('complete_repair', 'uuid, text, text, boolean'),
          ('cancel_repair_request', 'uuid, text, text'),
          ('approve_repair_cancellation', 'uuid, text'),
          ('decline_repair_request', 'uuid, text')
      ) AS exp(proname, arg_types)
      JOIN pg_catalog.pg_proc p
        ON p.pronamespace = v_public_oid
       AND p.proname = exp.proname
       AND pg_catalog.oidvectortypes(p.proargtypes) = exp.arg_types
      JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
    LOOP
      v_can_act_as_owner :=
        (v_proc.owner_name = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_proc.owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_proc.owner_oid, 'SET');
      v_can_set_postgres := (v_proc.owner_name = 'postgres'::name) OR v_can_set_target;
      v_target_has_schema_create := (v_proc.owner_name = 'postgres'::name) OR v_target_pub_create;

      IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'routine:public.%I(%s)(owner=%s, owner_usage=%s, owner_set_only=%s, set_target_postgres=%s, target_schema_create=%s)',
            v_proc.proname, v_proc.arg_types, v_proc.owner_name,
            v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          )
        );
      END IF;
    END LOOP;

    -- 5. Conditional auth.users trigger preconditions matching #47:193-218 branches
    SELECT t.tgfoid
    INTO v_existing_auth_trig_fn
    FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = v_auth_users_oid
      AND t.tgname = 'on_auth_user_created'
      AND NOT t.tgisinternal;

    SELECT p.oid
    INTO v_expected_handle_new_user_oid
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = v_public_oid
      AND p.proname = 'handle_new_user'
      AND pg_catalog.oidvectortypes(p.proargtypes) = '';

    IF v_existing_auth_trig_fn IS NULL THEN
      v_auth_schema_usage := pg_catalog.has_schema_privilege(CURRENT_USER, v_auth_schema_oid, 'USAGE');
      v_auth_has_trig_priv :=
        (v_auth_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_auth_owner_oid, 'USAGE')
        OR pg_catalog.has_table_privilege(CURRENT_USER, v_auth_users_oid, 'TRIGGER');

      IF NOT (v_auth_schema_usage AND v_auth_has_trig_priv) THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'auth_trigger_create:auth.users(auth_owner=%s, auth_schema_usage=%s, trigger_or_owner_priv=%s)',
            v_auth_owner, v_auth_schema_usage, v_auth_has_trig_priv
          )
        );
      END IF;
    ELSIF v_expected_handle_new_user_oid IS NULL OR v_existing_auth_trig_fn IS DISTINCT FROM v_expected_handle_new_user_oid THEN
      v_can_act_as_owner :=
        (v_auth_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_auth_owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_auth_owner_oid, 'SET');

      IF NOT v_can_act_as_owner THEN
        v_failures := pg_catalog.array_append(
          v_failures,
          pg_catalog.format(
            'auth_trigger_replace:auth.users(auth_owner=%s, existing_tgfoid=%s, owner_usage=%s, owner_set_only=%s)',
            v_auth_owner, v_existing_auth_trig_fn, v_can_act_as_owner, v_has_owner_set_only
          )
        );
      END IF;
    END IF;
  END IF;

  IF pg_catalog.cardinality(v_failures) > 0 THEN
    RAISE EXCEPTION
      'M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED: Preflight blocked before any #47 DDL/DML as CURRENT_USER % (SESSION_USER %, superuser=false): %.',
      CURRENT_USER, SESSION_USER, pg_catalog.array_to_string(v_failures, '; ')
      USING ERRCODE = '42501',
            HINT = 'Run Phase 15 M1 migration #47 as supabase_admin (superuser), or ensure executing role holds public USAGE/CREATE, inherits current owners of all #47-modified tables/routines (USAGE), can SET/USAGE postgres, and postgres holds CREATE on schema public.';
  END IF;
END
$m1_crit_01_owner_preflight$;
```

#### 4.4.2 Retained Scoped `OWNER TO postgres` Alignment Block (After `#47:635` — Accepted Design Intact)

```sql
-- ==============================================================================
-- PROPOSED SPECIFICATION ONLY — NOT APPLIED IN THIS PLANNING TURN
-- TARGET LOCATION: #47 (20261110000000_phase15_m1_hours_lifecycle_auth.sql) RIGHT AFTER LINE 635
-- M1-CRIT-01: Scoped Fail-Loud Ownership Alignment for Restricted Pre-M1 Tables
-- ==============================================================================
DO $m1_crit_01_owner_align$
DECLARE
  v_public_oid OID;
  v_target_owner_oid OID;
  v_exec_is_super BOOLEAN := FALSE;
  v_rel TEXT;
  v_owner_oid OID;
  v_owner NAME;
  v_can_act_as_owner BOOLEAN;
  v_has_owner_set_only BOOLEAN;
  v_can_set_postgres BOOLEAN;
  v_target_has_schema_create BOOLEAN;
BEGIN
  SELECT n.oid
  INTO v_public_oid
  FROM pg_catalog.pg_namespace n
  WHERE n.nspname = 'public';

  IF v_public_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_MISSING_SCHEMA: Required schema public does not exist.'
      USING ERRCODE = '3F000';
  END IF;

  SELECT r.oid
  INTO v_target_owner_oid
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = 'postgres';

  IF v_target_owner_oid IS NULL THEN
    RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_MISSING_ROLE: Target owner role postgres does not exist.'
      USING ERRCODE = '42704';
  END IF;

  SELECT COALESCE(r.rolsuper, FALSE)
  INTO v_exec_is_super
  FROM pg_catalog.pg_roles r
  WHERE r.rolname = CURRENT_USER;

  FOREACH v_rel IN ARRAY ARRAY[
    'equipment',
    'service_history',
    'technician_profiles',
    'technician_reviews'
  ]
  LOOP
    SELECT c.relowner, r.rolname
    INTO v_owner_oid, v_owner
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
    WHERE c.relnamespace = v_public_oid
      AND c.relname = v_rel
      AND c.relkind IN ('r', 'p');

    IF v_owner_oid IS NULL THEN
      RAISE EXCEPTION 'M1_OWNERSHIP_ALIGNMENT_MISSING_RELATION: Required table public.% does not exist.',
        v_rel
        USING ERRCODE = '42P01';
    END IF;

    -- Already owned by postgres (e.g., Topology B / idempotent re-run): clean no-op
    IF v_owner = 'postgres' THEN
      CONTINUE;
    END IF;

    -- PG17 ATExecChangeOwner rules: superuser bypasses checks; non-superuser requires:
    --   1) Active ownership / inherited USAGE of current table owner (without SET ROLE),
    --   2) Ability to SET ROLE to target role 'postgres' (PG16+ SET option), and
    --   3) Target role 'postgres' holding CREATE privilege on schema public.
    IF NOT COALESCE(v_exec_is_super, FALSE) THEN
      v_can_act_as_owner :=
        (v_owner = CURRENT_USER)
        OR pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE');
      v_has_owner_set_only :=
        (NOT v_can_act_as_owner)
        AND pg_catalog.pg_has_role(CURRENT_USER, v_owner_oid, 'SET');
      v_can_set_postgres :=
        pg_catalog.pg_has_role(CURRENT_USER, v_target_owner_oid, 'SET');
      v_target_has_schema_create :=
        pg_catalog.has_schema_privilege(v_target_owner_oid, v_public_oid, 'CREATE');

      IF NOT (v_can_act_as_owner AND v_can_set_postgres AND v_target_has_schema_create) THEN
        RAISE EXCEPTION
          'M1_OWNERSHIP_ALIGNMENT_FAILED: Cannot alter public.% owner from % to postgres as CURRENT_USER % (SESSION_USER %): superuser=false, owner_usage=% (owner_set_only=%), set_target_postgres=%, target_schema_create(public)=%.',
          v_rel, v_owner, CURRENT_USER, SESSION_USER,
          v_can_act_as_owner, v_has_owner_set_only, v_can_set_postgres, v_target_has_schema_create
          USING ERRCODE = '42501',
                HINT = 'Run Phase 15 M1 migration #47 as supabase_admin (superuser), or ensure executing role inherits current owner (USAGE), can SET ROLE postgres (SET), and postgres holds CREATE on schema public.';
      END IF;
    END IF;

    EXECUTE pg_catalog.format('ALTER TABLE public.%I OWNER TO postgres', v_rel);
  END LOOP;
END
$m1_crit_01_owner_align$;
```

---

## 5. RLS and `equipment` DAC Impact Assessment

1. **`service_role` Remains Strictly Blocked on `public.equipment` (`UPDATE` / `DELETE`):**  
   In PostgreSQL, role membership is strictly directed: `postgres` is a member of `service_role`, **not** the reverse (`service_role` has `member_of = []`). Transferring `public.equipment` `OWNER TO postgres` updates `relowner` and grantors to `postgres`, while `service_role`'s `relacl` entry stays strictly `service_role=ar/postgres` with zero column `UPDATE` grants. Raw `service_role` `UPDATE` or `DELETE` DML on `public.equipment` continues failing with `SQLSTATE 42501` (`TEST-15-01B(d)` preserved).
2. **`authenticated` & `anon` DAC Preserved 1:1:**  
   `authenticated` retains `SELECT, INSERT` and column-scoped `UPDATE (photo_url, primary_crop, updated_at)`; `anon` retains zero privileges on `equipment`; [`equipment_hour_logs`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L405-L407) and [`equipment_hour_corrections`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L358-L360) remain `OWNER TO postgres` with `#03` overridden (`authenticated` `SELECT`-only).
3. **RLS Policies (`76/76`) Unaffected:**  
   Table ownership does not alter `relrowsecurity` (`25/25` `true`), `relforcerowsecurity` (`25/25` `false`), or any `pg_policies` definition (`0` changes). Inside `#47` `SECURITY DEFINER` RPCs, explicit SQL `WHERE` / role checks remain authoritative while direct client/PostgREST access continues passing through unchanged RLS + narrowed DAC.
4. **Three-Layer `guard_equipment_mutation()` Enforced Uniformly Across All Topologies:**  
   In [`guard_equipment_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L638-L805), all `(a)–(g)` invariants now evaluate cleanly on `supabase_admin`-origin baselines. In `TEST-15-01B(f)` (`SET LOCAL ROLE postgres; UPDATE public.equipment SET operating_hours = 555 ...` at [`phase-15-hours-and-rls.test.mjs#L702`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L702)), execution passes PG DAC (`aclchk.c`) as `postgres` owner and hits Layer 3 trigger guard `L726`, raising `42501: UNSCOPED_EQUIPMENT_MUTATION`.
5. **`service_history`, `technician_profiles`, and `technician_reviews` DAC Preserved:**  
   `authenticated` and `service_role` retain their exact restricted privilege sets (`ar` on `service_history` and `technician_reviews`; `#40` column restrictions on `technician_profiles`), while `reset_demo_data()` (`OWNER TO postgres`) gains table-owner DAC for teardown cleanup *(subject to separate `BLK-B04` trigger boundary when deleting populated `technician_reviews` rows; §8.1)*.

---

## 6. Fresh-Install and Upgrade-Path Implications

| Execution Scenario | Runner Role | Object Ownership at `#47` Entry (`< L39`) | Outcome Under Proposed Fix |
| :--- | :--- | :--- | :--- |
| **Fresh Install (`supabase_admin` — Topology `A`)** (`#01–#47`) | `supabase_admin` (`rolsuper = true`) | `supabase_admin` on pre-M1 objects | **PASS:** Widened top-of-file preflight passes via superuser; `#47:39–635` completes; `$m1_crit_01_owner_align$` (`L635+`) aligns ONLY the `4` target tables to `postgres`; `Q6–Q10` return `0` rows (`Q5b` verifies `26` triggers); `§3.5` comparison & targeted smoke suites + `reset_demo_data()` probe pass (redundant `443`-test run omitted). |
| **Fresh Install (`postgres` Non-Superuser — Topology `B`)** (`#01–#47`) | `postgres` (`rolsuper = false`) | Already `postgres` across pre-M1 objects | **PASS (Clean No-Op Alignment):** Statement-1 preflight validates all schema/role/`public.CREATE`/`4`+`4` table/`5`-routine/conditional-`auth.users` checks with `v_owner = CURRENT_USER`; `L635+` skips cleanly on `v_owner = 'postgres'`; `Q6–Q10` return `0` rows (`-v expected_pre_m1_owner=postgres`); full `443`-test regression suite passes. |
| **Stateful Upgrade (`#01–#46` as `supabase_admin` + Operational Rows -> `#47` — Topology `C1`)** | `supabase_admin` (`rolsuper = true`) | `supabase_admin` on populated tables | **PASS:** Preflight passes; pre-existing rows survive; Section 4 backfill (`L565-L609`) runs as superuser; `L635+` alignment succeeds before `#47:638+` compiles triggers & RPCs; `Q6–Q10` return `0` rows (**`Q5b` + `Q10` verify all `26` triggers enabled & intact** while `TRUNCATE` suites stay `"not_run"`). |
| **Clean Upgrade Regression (`#01–#46` as `supabase_admin` -> `#47` — Topology `C2`)** | `supabase_admin` (`rolsuper = true`) | `supabase_admin` on pre-M1 objects | **PASS:** Validates `Q6–Q10` (`0` rows), `§3.5` `A == C2` catalog parity across Categories `1–10`, and full `443`-test regression suite independently of `C1` operational data preservation. |
| **Misconfigured or Partially Aligned Non-Superuser Upgrade (`postgres` / custom non-super -> `#47`)** | `postgres` or `<custom_owner>` (`rolsuper = false`) | `supabase_admin` (full or partial pre-M1 remainder) or lacking `USAGE`/`SET`/`CREATE` | **FAILS BEFORE MUTATION AT STATEMENT `1`:** `$m1_crit_01_owner_preflight$` (`< L39`) checks schema/role prereqs, all `4` aligned targets, `4` non-transferred `#47`-modified tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`), `5` pre-M1 routines + conditional `auth.users` without blind `v_owner = 'postgres'` skips, and aborts with `SQLSTATE 42501: M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED` before `L39` mutates anything ([`§7.2A`](#72a-preflight-fail-before-mutation-negative-probe-statement-1-on-47)). Whole-file runner transaction behavior is verified separately ([`§7.2B`](#72b-separate-empirical-migration-runner-atomicity-test-isolated-synthetic-probe)). |
| **Future `M2–M6` Forward Migrations** (`#48+` executed as `supabase_admin` or `postgres`) | `supabase_admin` or `postgres` | `postgres` on M1/aligned tables; `supabase_admin` `pg_default_acl` in `public` | **Safe / Required Convention:** Superuser `supabase_admin` can run DDL (`ALTER TABLE public.equipment ADD COLUMN ...`) on `postgres`-owned `equipment`; every new `M2–M5` table must continue `#47`'s `ALTER TABLE ... OWNER TO postgres; REVOKE ALL ...;` convention because `pg_default_acl` in `public` stays attached to `supabase_admin`. |

---

## 7. Verification Topologies (`A, B, C1, C2`), Preflight Probe & Runner Atomicity Test *(Deferred Until Authorization)*

> [!NOTE]
> No database replay or test suite execution was performed during this documentation revision. Notice why **Topology `C1` (upgrade-preservation) and Topology `C2` (post-upgrade regression) MUST be separate isolated databases**: six automated suites ([`phase-14-live-postgres.test.mjs#L88`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs#L88), [`phase-14-m3-live-db.test.mjs#L84`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L84), [`phase-14-m4-dropoff-lifecycle.test.mjs#L82`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L82), [`phase-14-m5-dispatch.test.mjs#L82`](file:///d:/Projects/TerraByte/tests/phase-14-m5-dispatch.test.mjs#L82), [`phase-15-auth-registration-regression.test.mjs#L47`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs#L47), and [`phase-15-hours-and-rls.test.mjs#L117-L142`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L117-L142)) execute `TRUNCATE TABLE ... profiles, auth.users CASCADE;` and `ALTER SEQUENCE public.drop_off_receipt_seq RESTART WITH 1;`, which would destroy all `C1` pre-existing operational data. Also note `TEST_DATABASE_URL` must use `localhost` (not `127.0.0.1:<alt_port>`) because [`phase-14-m4-dropoff-lifecycle.test.mjs#L1333`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333) checks `DB_URL.includes("127.0.0.1:54332") || DB_URL.includes("localhost")`.

When Project Owner authorizes `M1-CRIT-01` implementation, execute against **isolated disposable local PG17 databases** (never touching `54332`, preserved baseline container `54436` unless separately authorized, Staging, or Production).

### 7.1 Four-Topology Execution Matrix (No Redundant Full Regression)

To eliminate redundant `443`-test execution while maintaining complete coverage across every ownership and upgrade dimension:
- **Topology `A`** proves `supabase_admin` fresh-install migration parity (`Q1–Q10`/`Q5b` via `§3.5`) and targeted smoke resolution for every suite broken/hung in `M1-BV-05A` (omitting redundant full `27`-suite execution).
- **Topology `B`** serves as the **full fresh-install `443`-test regression gate** (under non-superuser `postgres`) plus `Q1–Q10`/`Q5b` (`-v expected_pre_m1_owner=postgres`) & `§3.5`.
- **Topology `C1`** serves as the **non-destructive stateful upgrade preservation gate** (`0` `TRUNCATE` suites) plus `Q1–Q10`/`Q5b` (specifically proving `26`-trigger parity including `auth.users.on_auth_user_created` & `BLK-B04` `trg_recalculate_technician_rating` where automated suites cannot run) & `§3.5`.
- **Topology `C2`** serves as the **full `supabase_admin`-origin `443`-test post-upgrade regression gate** atop `#01–#46 -> #47` plus `Q1–Q10`/`Q5b` & `§3.5`.

| Topology & Role | Replay Setup & Operational Fixture State | Execution & Mandatory Acceptance Checks |
| :--- | :--- | :--- |
| **Topology A**<br>*Clean `supabase_admin` Replay + Catalog Invariants + Targeted Smoke* | Empty PG17 DB initialized with base Supabase schemas, replaying `#01–#47` strictly as **`supabase_admin`**. | 1. `47 / 47` migrations pass cleanly.<br>2. Export `Q1–Q10` & `Q5b` via quiet `psql -q` in `§3.5` (`-v expected_pre_m1_owner=supabase_admin`): `Q6–Q10` return **`0` rows** across Categories `1–10`.<br>3. **Targeted smoke tests ONLY (no redundant full `27`-suite run):** [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs), [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) (`< 2 s`, no `30 s` hang), [`phase-14-live-postgres.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs), and [`phase-14-m4-dropoff-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs) -> all `PASS`, `0 FAIL` (`A/smoke_test_results.json`).<br>4. **Isolated `reset_demo_data()` probe:** with populated demo `service_history` + `technician_profiles` + `equipment_hour_logs` (`0` demo `technician_reviews`), `reset_demo_data()` succeeds (`0` `42501`), verifying table DAC on `technician_reviews` cleanly within §8.1 `BLK-B04` boundary. |
| **Topology B**<br>*Clean Non-Superuser `postgres` Replay + Invariants + Full Regression* | Empty PG17 DB replaying `#01–#47` strictly as non-superuser **`postgres`**. | 1. `47 / 47` migrations pass cleanly (Statement-1 preflight passes all checks without short-circuit; `L635+` alignment hits idempotent `v_owner = 'postgres'` no-op).<br>2. Export `Q1–Q10` & `Q5b` via quiet `psql -q` in `§3.5` (`-v expected_pre_m1_owner=postgres`): `Q6–Q10` return **`0` rows**.<br>3. **Full fresh-install regression gate:** complete `npm test` (`27` suites, `TEST_DATABASE_URL=...@localhost:...`): **`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`** (`B/regression_test_results.json`). |
| **Topology C1**<br>*Stateful Upgrade Preservation (`#01–#46 ->` Operational Data `-> #47`)* | Replay `#01–#46` strictly as **`supabase_admin`**; populate realistic pre-M1 operational records (farmers, verified/unverified technicians, admin, operational & in-repair `equipment`, open mobile & immobile `repair_requests`, completed repair + `service_history` row, `technician_profiles` custom ratings/KYC/skills, quotes, notifications, `technician_reviews` row); capture deterministic pre-`#47` snapshot; **then apply `#47` as `supabase_admin`**. **Strictly NO `TRUNCATE` test suites.** | 1. **`#47` applies cleanly (`0` errors)** atop populated `supabase_admin`-owned pre-M1 tables.<br>2. **Zero data loss & FK integrity:** All pre-existing rows in `equipment`, `repair_requests`, `service_history`, `technician_profiles`, `technician_reviews`, `quotes`, `notifications`, and `profiles` match pre-`#47` IDs/relationships 1:1 (`C1/stateful_preservation_report.json`).<br>3. **Upgrade backfill & sync:** Pre-existing `equipment` rows receive `'MIGRATION_BASELINE'` entries in `equipment_hour_logs`, populated `baseline_hours`/`baseline_established_at`, and accurate `is_immobile` recomputation for open immobile repairs.<br>4. **Catalog & `26`-trigger invariants:** Export `Q1–Q10` & `Q5b` via quiet `psql -q` in `§3.5` (`-v expected_pre_m1_owner=supabase_admin`): `Q6–Q10` return **`0` rows** (specifically verifying all `26` triggers enabled & intact via `Q10`/`Q5b` even with `0` `TRUNCATE` test suites run).<br>5. **Non-destructive live M1 RPC & teardown checks** (inside savepoint rollback or on dedicated disposable non-operational fixture rows created *only* for those checks): `record_equipment_hours`, `request_equipment_hour_correction` + `review_equipment_hour_correction`, `create_breakdown_repair_request`, `submit_workshop_dropoff_repair`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `fn_sync_equipment_immobility`, non-facility-owner `delete_user_account()`, and `reset_demo_data()` on seeded demo `service_history` + `technician_profiles` (keeping `BLK-B04` separated per §8.1). |
| **Topology C2**<br>*Clean Upgrade Regression (`#01–#46 -> #47` as `supabase_admin`)* | Fresh independent PG17 DB (zero `C1` operational state mixed in): replay `#01–#46` as **`supabase_admin`**, commit, then apply `#47` as **`supabase_admin`**. | 1. Two-stage upgrade `#01–#46 -> #47` completes cleanly.<br>2. Export `Q1–Q10` & `Q5b` via quiet `psql -q` in `§3.5` (`-v expected_pre_m1_owner=supabase_admin`): `Q6–Q10` return **`0` rows**; automated comparator confirms Categories `1–10` match `A` 1:1 (`comparison_summary.json`).<br>3. **Full post-upgrade regression gate:** complete `npm test` (`27` suites, including all `6` `TRUNCATE` suites): **`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`** (`C2/regression_test_results.json`; `M1-HIGH-01..02` and `M1-MED-01..04` remain outside `M1-CRIT-01` scope). |

### 7.2 Negative-Probe Verification vs. Empirical Runner Atomicity Test

> [!IMPORTANT]
> **Critical Distinction:**  
> - **Test `7.2A` (Preflight Fail-Before-Mutation Probe)** proves that `#47`'s top-of-file `$m1_crit_01_owner_preflight$` block rejects misconfigured, partially aligned, or privilege-deficient upgrades at **Statement `1` (before `#47:39`)**, preventing partial mutations even *without* relying on multi-statement runner transaction rollback.  
> - **Test `7.2B` (Separate Empirical Migration-Runner Atomicity Test)** independently tests whether the actual Supabase CLI `v3.1.0` runner rolls back a multi-statement migration when a *later* statement fails after earlier DDL succeeded.  
> **Never cite Test `7.2A` as proof of whole-file transaction atomicity, and never claim whole-file transaction atomicity before running Test `7.2B`.**

#### Workspace Isolation & Temp-Config Sanitization Safeguard for Both CLI Tests (`7.2A` & `7.2B`)
Workspace [`supabase/.temp/`](file:///d:/Projects/TerraByte/supabase/.temp) holds linked-project metadata (`project-ref`, `linked-project.json`, `pooler-url`, `remote_migrations.json`), [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml#L1) sets `project_id = "hwdrypkvszwrcraujctw"` (Production ref), and workspace `cli-latest` pins CLI **`v3.1.0`** (`supabase.exe --version` = `3.1.0`). Before running either CLI probe:
1. Materialize a fresh disposable `--workdir <tmp_probe_workdir>` strictly **outside the repository working tree**, copying only `supabase/config.toml` and targeted `supabase/migrations/` files;
2. Verify `!(Test-Path "<tmp_probe_workdir>/supabase/.temp")` (`0` linked-project metadata);
3. **Sanitize the copied temp `config.toml`:** rewrite `project_id = "hwdrypkvszwrcraujctw"` to disposable `project_id = "terrabyte_m1_probe"` inside `<tmp_probe_workdir>/supabase/config.toml`, while asserting via `git diff -- supabase/config.toml` (and SHA-256 comparison) that the repository's [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml) remains untouched;
4. Target **only localhost disposable ports** (`--remote="postgresql://postgres:<pw>@localhost:<port>/<db>"`), never pass bare `--remote`, and record CLI `v3.1.0` behavior honestly if `--remote=<url>` scoped API auth forces CLI local-stack execution or `psql --single-transaction` comparison.

#### 7.2A Preflight Fail-Before-Mutation Negative Probe (Statement `1` on `#47`)

1. **Setup:** Disposable local PG17 probe DB (`#01–#46` applied as `supabase_admin` -> `46` rows in `supabase_migrations.schema_migrations` from `'20260930000001'` to `'20261109000000'`, minimal fixtures populated, pre-probe catalog/ledger snapshot saved). Copy `#01–#47` into `<tmp_probe_workdir_A>/supabase/migrations/` with no `.temp/` and `project_id = "terrabyte_m1_probe"`.
2. **Dry-Run Check:** `supabase db push --workdir <tmp_probe_workdir_A> --remote="postgresql://postgres:<pw>@localhost:<probe_port_a>/<probe_db_a>" --dry-run` -> lists ONLY `20261110000000_phase15_m1_hours_lifecycle_auth.sql`.
3. **Negative Probe Execution as Non-Superuser `postgres` (Plus Optional Partial-Alignment Sub-Probe):**  
   `supabase migration up --workdir <tmp_probe_workdir_A> --remote="postgresql://postgres:<pw>@localhost:<probe_port_a>/<probe_db_a>" --yes`
   - **Expected Failure Location:** Statement `1` (`$m1_crit_01_owner_preflight$` strictly before [`#47:39`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L39)), **NOT** `L39`, **NOT** `L285–306`, and **NOT** `L635+`.
   - **Expected Diagnostic (Unaligned `#01–#46` as `supabase_admin`):** `SQLSTATE 42501: M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED` listing failing `aligned_target` (`public.equipment`, `public.service_history`, `public.technician_profiles`, `public.technician_reviews`), `pre_m1_ddl_table` (`public.profiles`, `public.repair_requests`, `public.repair_notes`, `public.repair_timeline`), and `routine` (`handle_new_user`, `notify_admin_on_technician_registration`, `submit_workshop_dropoff_repair`, `delete_user_account`, `reset_demo_data`) entries with `owner=supabase_admin, owner_usage=false`.
   - **Optional Edge-Case Sub-Probes (`F-02`):** Also test on a disposable DB where **(a)** only the `4` aligned tables are pre-transferred to `postgres` while `profiles`/`repair_*`/`5` routines remain `supabase_admin`-owned (verifying Statement-1 block still fires before `L39`), and **(b)** a custom non-superuser role (`CURRENT_USER <> 'postgres'`) lacking `USAGE` on `'postgres'` or `CREATE` on `public` runs atop already-`postgres`-owned objects (verifying Statement-1 block still fires before `L39`).
4. **Post-Failure Read-Only Verification Queries (Confirming Zero `#47` Mutations Occurred):**

```sql
-- 7.2A Assertion 1: Preflight stopped before #47:39 (zero DDL/DML/policy/function changes from #47)
SELECT
  to_regclass('public.equipment_hour_logs') IS NULL AS hour_logs_absent,           -- MUST BE true
  to_regclass('public.equipment_hour_corrections') IS NULL AS corrections_absent,   -- MUST BE true
  to_regprocedure('public.guard_equipment_mutation()') IS NULL AS guard_absent,     -- MUST BE true
  (SELECT r.rolname FROM pg_catalog.pg_proc p
   JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
   WHERE p.oid = 'public.handle_new_user()'::regprocedure) AS handle_new_user_owner, -- MUST BE 'supabase_admin'
  (SELECT count(*) FROM pg_catalog.pg_attribute a
   JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
   WHERE c.oid = 'public.equipment'::regclass AND a.attnum > 0 AND NOT a.attisdropped
     AND a.attname IN ('hours_updated_at', 'hours_updated_by', 'last_meter_source',
                       'baseline_hours', 'baseline_established_at', 'is_immobile', 'primary_crop')
  ) AS leftover_m1_equipment_cols,                                                -- MUST BE 0
  EXISTS (SELECT 1 FROM pg_catalog.pg_policies
          WHERE schemaname = 'public' AND tablename = 'equipment'
            AND policyname = 'Authorized participants can update equipment'
  ) AS pre_m1_equipment_policy_intact,                                            -- MUST BE true
  EXISTS (SELECT 1 FROM pg_catalog.pg_policies
          WHERE schemaname = 'public' AND tablename = 'equipment'
            AND policyname = 'Farmers can update own equipment'
  ) AS has_m1_farmer_equipment_policy;                                            -- MUST BE false

-- 7.2A Assertion 2: Zero partial privilege or object-ownership drift on any target table
SELECT
  c.relname AS table_name,
  r_own.rolname AS table_owner,                                                   -- MUST BE 'supabase_admin' for all 4
  c.relacl::text AS table_relacl                                                  -- MUST match pre-probe #01-#46 ACL
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
WHERE n.nspname = 'public'
  AND c.relname IN ('equipment', 'service_history', 'technician_profiles', 'technician_reviews')
ORDER BY c.relname;
-- Plus external diff of post-failure pg_class / pg_attribute / pg_proc / pg_policies snapshot vs. pre-probe snapshot: MUST BE 0 diffs.

-- 7.2A Assertions 3 & 4: #47 NOT recorded in ledger AND pre-existing #01-#46 ledger + fixtures intact
SELECT
  pg_catalog.count(*) FILTER (WHERE version = '20261110000000') AS failed_47_rows, -- MUST BE 0
  pg_catalog.count(*) AS total_applied_migrations,                                 -- MUST BE 46
  pg_catalog.min(version) AS min_version,                                          -- MUST BE '20260930000001'
  pg_catalog.max(version) AS max_version                                           -- MUST BE '20261109000000'
FROM supabase_migrations.schema_migrations;
```

#### 7.2B Separate Empirical Migration-Runner Atomicity Test (Isolated Synthetic Probe)

Because `#47` intentionally places `ALTER TABLE ... OWNER TO postgres` at `L635+` (after `L39–635` DDL/DML and `REVOKE`/`GRANT`) without inline `BEGIN;`/`COMMIT;`, empirical whole-file transaction behavior of the actual migration runner must be tested **separately** using a synthetic multi-statement failure after Statement `1` succeeds:

1. **Setup:** On a second isolated disposable probe DB (`#01–#46` applied -> `46` ledger rows) and isolated `<tmp_probe_workdir_B>` (zero `.temp/`), copy `#01–#46` plus **one temporary synthetic migration file** (`20261110000001_runner_atomicity_probe.sql`, **never** created inside the project repository tree) containing:
   ```sql
   CREATE TABLE public.__m1_runner_atomicity_probe (id INT PRIMARY KEY);
   DO $$ BEGIN RAISE EXCEPTION 'M1_RUNNER_ATOMICITY_PROBE_ABORT'; END $$;
   ```
2. **Execute via Actual Migration Runner:** Run `supabase migration up --workdir <tmp_probe_workdir_B> --remote="postgresql://postgres:<pw>@localhost:<probe_port_b>/<probe_db_b>" --yes` (or record any CLI `v3.1.0` `--remote=<url>` auth limitation and test CLI `local` path against an isolated disposable CLI container, never conflating `psql -1` with the Supabase CLI runner).
3. **Post-Failure Empirical Atomicity Query:**

```sql
SELECT
  to_regclass('public.__m1_runner_atomicity_probe') IS NULL AS stmt1_rolled_back,         -- true ONLY if runner rolled back entire file
  pg_catalog.count(*) FILTER (WHERE version = '20261110000001') AS probe_ledger_rows,     -- MUST BE 0
  pg_catalog.count(*) AS intact_preexisting_migrations                                    -- MUST BE 46
FROM supabase_migrations.schema_migrations;
```

4. **Honest Reporting & Escalation Rule:**
   - **Only** if `stmt1_rolled_back = true` and `probe_ledger_rows = 0` under the tested runner may the verification report record empirical multi-statement rollback for that specific CLI version/mode.
   - If `stmt1_rolled_back = false` (proving non-atomic per-statement/batch submission in the tested runner mode), record that limitation explicitly (`runner_atomic = false`), note that `7.2A` top-of-file preflight still prevents partial mutations for ownership mismatches, and flag that mid-file failures under other error classes (if a non-atomic runner mode were used) require single-transaction runner invocation (`psql --single-transaction` / CLI batch mode verification) before production rollout.

---

## 8. `BLK-B04` Separation, Remaining Technical Uncertainties, Risks & Rollback

### 8.1 Strict Separation Between `M1-CRIT-01` and Pre-Existing Phase 13 `BLK-B04`

| Dimension | `M1-CRIT-01` (In Scope — Fixed Here) | Phase 13 `BLK-B04` (Out of Scope — Strictly Deferred) |
| :--- | :--- | :--- |
| **Affected Object & Layer** | **Table-level DAC** on `public.technician_reviews` (`#40:2146` revoked `DELETE` from `service_role`; `reset_demo_data()` at `#47:2850` executes `DELETE FROM public.technician_reviews` as `postgres`). | **Routine-to-Trigger Ownership Mismatch**: `AFTER INSERT OR UPDATE OR DELETE` trigger `trg_recalculate_technician_rating` calls `public.recalculate_technician_rating()` ([`#40:430-503`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L430-L503), owned by **`supabase_admin`** in `A`/`C1`/`C2`), which updates `public.technician_profiles`, tripping [`guard_technician_profile_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) (`CURRENT_USER = 'postgres'`). |
| **Execution Behavior Before Fix** | Even with `0` demo review rows, `#47:2850` aborts immediately in `aclchk.c` with `42501: permission denied for table technician_reviews`. | Only triggered when an actual row in `public.technician_reviews` is inserted, updated, or deleted via `supabase_admin`-owned Phase 13 routines or review row triggers (`42501: FORBIDDEN_MUTATION` on `technician_profiles`). |
| **Execution Behavior After `M1-CRIT-01`** | `public.technician_reviews` is `OWNER TO postgres`: PostgreSQL table-level DAC (`aclchk.c`) succeeds for `reset_demo_data()`, and `reset_demo_data()` passes cleanly whenever `0` matching demo review rows exist (plus all `service_history` / `technician_profiles` / `equipment` resets). | Deliberately **unchanged** in `A`/`C1`/`C2` (`65` pre-M1 routines retain `supabase_admin` ownership). If an operational or demo dataset contains a `>= 1` demo `technician_reviews` row and `reset_demo_data()` deletes it in `A`/`C1`/`C2`, table DAC passes and the `AFTER DELETE` trigger fires `BLK-B04` (`FORBIDDEN_MUTATION`). |
| **Mandatory Handling Rule** | Transfer **only** table ownership (`OWNER TO postgres`) on `public.technician_reviews` and the other `3` target tables (`§4.4.2`). | **Do NOT** disable `trg_recalculate_technician_rating` (verified active & unchanged in `Q5b` & `Q10`), **do NOT** weaken `guard_technician_profile_mutation()`, **do NOT** edit `#40`, and **do NOT** transfer `65` pre-M1 routines. If any populated-review test hits `FORBIDDEN_MUTATION` under `A`/`C1`/`C2`, **report it separately as pre-existing Phase 13 `BLK-B04`**, never mask or suppress triggers to force a passing test. |

### 8.2 Risks & Remaining Technical Uncertainties

| Risk / Technical Uncertainty | Severity | Detail & Mitigation |
| :--- | :---: | :--- |
| **`M1-HIGH-02` Future Privilege Revocation on `repair_requests` / `quotes`** | **MEDIUM** | Today `service_role` holds `arwdDxtm`/`arwd` on `repair_requests` and `quotes`. If the upcoming `M1-HIGH-02` patch revokes `UPDATE`/`DELETE` from `service_role` on either table while mutating it inside `postgres`-owned RPCs, **`M1-HIGH-02` must transfer those tables `OWNER TO postgres`** in its patch to avoid creating a second `M1-CRIT-01`. |
| **Preflight, Alignment, `Q1–Q10`/`Q5b`, `§3.5`, `A/B/C1/C2`, & Probes `7.2A`/`7.2B` Untested Live Until Authorized** | **LOW** *(Process Gate)* | Per Project Owner instruction, neither the top-of-file `$m1_crit_01_owner_preflight$` SQL, `$m1_crit_01_owner_align$`, `Q1–Q10`/`Q5b`, automated `§3.5` comparison, Topologies `A/B/C1/C2`, nor CLI probes `7.2A`/`7.2B` have been executed on PostgreSQL 17 yet. All remain strictly pending Project Owner implementation authorization. |
| **Supabase CLI `v3.1.0` Runner Atomicity & `--remote=<url>` Auth Behavior** | **MEDIUM** *(Not Assumed)* | CLI `v3.1.0` `--help` flags indicate `--remote` may request scoped API permissions even with URL targets, and whole-file multi-statement transaction wrapping is **not** assumed before executing empirical probe [`§7.2B`](#72b-separate-empirical-migration-runner-atomicity-test-isolated-synthetic-probe). Moving widened preflight validation to Statement `1` (`< L39`) ensures broken, partial, or privilege-deficient ownership fails before mutation regardless of runner transaction behavior, while sanitizing temp `--workdir` `config.toml` (`project_id = "terrabyte_m1_probe"`) prevents accidental Production project-ref coupling. |
| **Uninspected `public` Schema `nspowner`/`nspacl` Across Target Environments** | **LOW** *(Explicitly Mitigated)* | Cached [`supabase_base_schemas.sql`](file:///d:/Projects/TerraByte/scratch/phase-15/supabase_base_schemas.sql) dumped only `auth` and `storage` schemas, and [`catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json) did not inspect `pg_namespace` ACLs for `public`. Statement-1 `$m1_crit_01_owner_preflight$` explicitly checks executor `USAGE` & `CREATE` on `public`, target `'postgres'` `CREATE` on `public` (and `'USAGE'`/`'SET'` when `CURRENT_USER <> 'postgres'`), `REFERENCES` on `profiles`/`repair_requests`, and `$m1_crit_01_owner_align$` re-checks `target_schema_create`, catching any custom-environment variance loudly. |
| **`BLK-B04` Encounter During Populated `technician_reviews` Deletion** | **MEDIUM** *(Pre-Existing Phase 13 Debt)* | Documented in §8.1: must be reported separately as `BLK-B04` if a populated demo review row exists during `reset_demo_data()` in `A`/`C1`/`C2`; `Q5b`/`Q10` verify `trg_recalculate_technician_rating` stays active and untouched. |
| **Future `public` Tables Inherit `#03` `pg_default_acl`** | **LOW** | Aligning `4` table owners leaves `supabase_admin`'s `pg_default_acl` unchanged. All future `M2–M5` migrations must retain `#47`'s explicit `ALTER TABLE ... OWNER TO postgres; REVOKE ALL ...;` block on new tables. |
| **Pre-Existing Other M1 Findings (`M1-HIGH-01..02`, `M1-MED-01..04`, `M1-LOW-01`)** | **INFO** | Passing `M1-CRIT-01` restores `443/443` regression parity on `B`/`C2` (plus targeted smoke suites on `A`), while M1 remains blocked overall until all remaining approved findings are separately remediated. |

### 8.3 Rollback Strategy *(Local / Disposable Replay Only)*

`#47` has never been pushed to Staging or Production and remains uncommitted on `phase-15`. If `M1-CRIT-01` requires rollback in a disposable local PG17 database after approval/application, either:
1. Discard the disposable container/database and revert the `#47` hunks in git, **or**
2. Run:
   ```sql
   ALTER TABLE public.equipment OWNER TO supabase_admin;
   ALTER TABLE public.service_history OWNER TO supabase_admin;
   ALTER TABLE public.technician_profiles OWNER TO supabase_admin;
   ALTER TABLE public.technician_reviews OWNER TO supabase_admin;
   ```
   *(PG `aclnewowner()` restores `supabase_admin` as owner/grantor while preserving all `#40`/`#47` `REVOKE` and `GRANT` masks intact, returning `#47` RPCs to the pre-fix state until `#47` itself is reverted.)*

---

## 9. Acceptance Criteria & Files Requiring Modification When Authorized

### 9.1 Mandatory Acceptance Criteria for Closing `M1-CRIT-01`

1. **Two-Point Scoped Alignment Applied Cleanly in [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql):**
   - Top-of-file read-only PG17 preflight `$m1_crit_01_owner_preflight$` ([`§4.4.1`](#441-top-of-file-read-only-ownership--precondition-preflight-block-before-4739--proposed-specification-only-not-applied)) placed strictly before [`#47:39`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L39), inspecting schema/role prereqs, all `4` aligned target tables, all `4` non-transferred `#47`-modified tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`), conditional `auth.users` trigger preconditions, optional already-present M1 objects, and existing instances of `#47`-modified routines without short-circuiting custom non-superusers on `v_owner = 'postgres'`.
   - Accepted `4`-table `OWNER TO postgres` alignment block `$m1_crit_01_owner_align$` ([`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact)) retained immediately after [`#47:635`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L635) `REVOKE`/`GRANT` hardening with zero `EXCEPTION` suppression, altering ownership **strictly on the `4` target tables only**.
2. **All Four Isolated Topologies (`A, B, C1, C2`) Pass Without Redundant Full Re-Runs:**
   - **Topology `A`** passes `47/47` migrations, `Q6–Q10` (`0` rows, `-v expected_pre_m1_owner=supabase_admin`), targeted smoke resolution for all `4` previously failing/hanging suites ([`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs), [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) `< 2 s`, [`phase-14-live-postgres.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs), [`phase-14-m4-dropoff-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs)), and isolated `reset_demo_data()` probing (omits redundant full `27`-suite execution).
   - **Topology `B`** passes `47/47` migrations, `Q6–Q10` (`0` rows, `-v expected_pre_m1_owner=postgres`), and the full fresh-install regression suite (**`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`**).
   - **Topology `C1` (Stateful Upgrade Preservation)** preserves pre-existing operational rows (`C1/stateful_preservation_report.json`), backfills `'MIGRATION_BASELINE'` + `is_immobile`, passes `Q6–Q10` (`0` rows) & `Q5b` (`26` active triggers intact), and passes targeted M1 RPC + non-owner teardown + demo-reset probes with strictly **zero `TRUNCATE` suites** executed on `C1`.
   - **Topology `C2` (Isolated Clean Upgrade Regression)** passes `#01–#46 -> #47`, `Q6–Q10` (`0` rows), and the full post-upgrade regression suite (**`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`**) independently of `C1`.
3. **Programmatic Zero-Row Assertions & Quiet Deterministic Cross-Topology Comparison (`Q1–Q10`, `Q5b`, `§3.5`):**
   - **`Q6–Q10` return `0` rows** across all topologies (`A, B, C1, C2`), proving without visual inspection: exact non-owner table ACL masks on all `4` aligned tables (specifically `service_role` cannot `UPDATE`/`DELETE` `equipment`) and `2` M1 hour tables (`authenticated: SELECT` only); exact column ACLs on `equipment` (`3` cols) & `technician_profiles` (`18` cols, `53` total `attacl`); exact presence/signature/config/owner/grantor/`proacl` of all `19` M1 routines (`Q4`/`Q7` both normalizing `user_role`); exact presence & expected per-topology owner/grantor of all `19` untouched pre-M1 tables, `65` untouched pre-M1 routines, and `drop_off_receipt_seq`; all `25` public RLS tables (`relrowsecurity = true`, `relforcerowsecurity = false`); symmetric-diff 1:1 parity across all `76` RLS policies (`Q3`/`Q9`) including policy name, `cmd`, `permissive`, sorted `roles`, and exact authoritative `qual` & `with_check` expressions (`NULL::text` + `IS NOT DISTINCT FROM` + minimal `search_path` prefix normalization); and **all `26` active triggers (`Q5b`/`Q10`) enabled (`tgenabled = 'O'`) with exact bound functions & `tgdef_norm` across `public.*` and `auth.users`** (explicitly guarding `auth.users.on_auth_user_created` and `BLK-B04` `trg_recalculate_technician_rating`).
   - Deterministic [`§3.5`](#35-deterministic-cross-topology-catalog-export--automated-comparison-protocol) exports (`q1_tables.json`–`q5_sequence.json`, `q5b_triggers.json`, `q6_aligned_and_m1_acls.json`–`q10_triggers_assert.json`) executed via quiet **`psql -X --no-psqlrc -q -v ON_ERROR_STOP=1 -v expected_pre_m1_owner=...`** with **`\set QUIET on`** (producing pure parseable single-line JSON with zero `BEGIN`/`SET`/`COMMIT` command tags), instantiated from the documented two-slot SQL wrapper template + `psql -v` variable binding, stored under `scratch/phase-15/m1-crit-01-verify/{A,B,C1,C2}/` with `sha256sums.txt`, and verified by `comparison_summary.json` (`overall_verdict: "PASS"`) across Categories `1–10`.
4. **Separated Negative Preflight & Empirical Runner Atomicity Tests (`§7.2A` & `§7.2B`):**
   - **Test `7.2A` (Preflight Fail-Before-Mutation):** Fails at Statement `1` (before `#47:39`) inside an outside-repo disposable `--workdir` with `.temp/` omitted and temp `config.toml` sanitized to `project_id = "terrabyte_m1_probe"` (while repo [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml) stays byte-identical), raising `42501: M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED` with zero `#47` DDL/DML/ACL changes and `0` `'20261110000000'` ledger rows (`46` `#01–#46` intact).
   - **Test `7.2B` (Empirical Runner Atomicity):** Executed separately via synthetic 2-statement migration probe under actual CLI `v3.1.0` runner using the same sanitized temp `--workdir`; whole-file atomicity claimed only if empirically observed (`stmt1_rolled_back = true`, `probe_ledger_rows = 0`).
5. **`BLK-B04` Integrity Preserved:** Zero changes to `#40` triggers/routines; `Q5b`/`Q10` prove `trg_recalculate_technician_rating` intact; any populated `technician_reviews` trigger hit reported separately as pre-existing `BLK-B04`.

### 9.2 Explicit File Scope When Authorized

1. **Required SQL Edit (Single File):**
   - [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) — **(a)** insert the [`§4.4.1`](#441-top-of-file-read-only-ownership--precondition-preflight-block-before-4739--proposed-specification-only-not-applied) read-only `$m1_crit_01_owner_preflight$` `DO` block strictly before [`L39`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L39); and **(b)** insert the retained [`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact) `$m1_crit_01_owner_align$` `DO` block immediately after [`L635`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L635) and strictly before [`L638`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L638).
2. **Optional Verification Test / Evidence Additions (Only When Authorized):**
   - [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) — optionally append an assertion verifying `postgres` ownership + non-`service_role`-bypassable DAC on `{equipment, service_history, technician_profiles, technician_reviews, equipment_hour_logs, equipment_hour_corrections}` and verifying `reset_demo_data()` succeeds with populated `service_history` + `technician_profiles`.
   - Verification bundles under `scratch/phase-15/m1-crit-01-verify/` per `§3.5`.
3. **Explicitly Untouched Files During `M1-CRIT-01`:**
   - Zero edits to [`src/`](file:///d:/Projects/TerraByte/src), [`supabase/migrations/20260930000001_initial_schema.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql)–[`20261109000000`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql) (including `BLK-B04` in `#40`), [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml), [`supabase/seed.sql`](file:///d:/Projects/TerraByte/supabase/seed.sql), or legacy test suites.
   - [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](./PHASE15_M1_IMPLEMENTATION_REPORT.md) and [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](./PHASE15_M1_MANUAL_TESTING_CHECKLIST.md) remain untouched until authorized `M1-MED-04` / final M1 closure.

---

## 10. Revision Change Log

### `v6 -> v7` (Current Revision)

| Section | v6 Independent Review Finding | Summary of Changes in `v7` |
| :---: | :--- | :--- |
| **Header, §§3.4 (`Q7`/`Q8`), 3.5, 6, 7.1, 8.2, 9.1** | **`F-01` — `psql` Quiet Suppression & Parameterized `expected_pre_m1_owner` Slot** | Added `-q` to [`§3.5`](#35-deterministic-cross-topology-catalog-export--automated-comparison-protocol) `psql -X --no-psqlrc -q -v ON_ERROR_STOP=1 -v expected_pre_m1_owner=<supabase_admin\|postgres>` and placed `\set QUIET on` at the top of the wrapper template before `\pset`/`BEGIN READ ONLY` so `BEGIN`/`SET`/`COMMIT` command tags and `\pset` messages never corrupt `.json` outputs (`JSON.parse()` compatibility). Replaced hardcoded `'supabase_admin'::name` inside `Q7`/`Q8` `params` CTEs with explicit `psql` variable `:'expected_pre_m1_owner'::name` validated by new checks `7.0`/`8.0` (`INVALID_EXPECTED_PRE_M1_OWNER_PARAM` against `{'supabase_admin', 'postgres'}`), and updated `§3.5`/`§7.1`/`§9.1` docs to document the two verbatim SQL wrapper slots plus the one CLI `-v` variable cleanly without manual SQL editing. |
| **Header, Metadata, §§4.1–4.4.1, 6, 7.2A, 8.2, 9.1–9.2** | **`F-02` — Widen Statement-1 Preflight Without Expanding `4`-Table Write Alignment** | Replaced the short-circuiting `IF v_owner = 'postgres' THEN CONTINUE;` inside [`§4.4.1`](#441-top-of-file-read-only-ownership--precondition-preflight-block-before-4739--proposed-specification-only-not-applied) (`$m1_crit_01_owner_preflight$`) with a read-only Statement-1 precondition check (still zero DDL/DML and zero `EXCEPTION` swallowing) verifying `public` `USAGE`/`CREATE`, target `'postgres'` `CREATE` on `public` plus `USAGE` & `SET` when `CURRENT_USER <> 'postgres'`, active owner `USAGE` across all `4` aligned targets + `4` non-transferred `#47`-modified tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`) + `REFERENCES` on `profiles`/`repair_requests`, optional existing M1 tables/routines, all `5` pre-M1 routines redefined by `#47`, and conditional `auth.users.on_auth_user_created` branches — **while keeping [`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact) (`L635+` `ALTER TABLE ... OWNER TO postgres`) strictly limited to ONLY the `4` target tables**. |
| **Header, Metadata, §§3.2, 3.4 (`Q5b`, `Q10`), 3.5, 6, 7.1, 8.1, 9.1** | **`F-03` — Add `pg_trigger` Assertions Across All `26` Active Triggers** | Expanded [`§3.2`](#32-ten-category-catalog-security-invariant-matrix) with **Category `10`** (`26` Active Triggers), added structured export [`Q5b`](#34-exact-read-only-catalog-verification--zero-row-acceptance-queries-q1q10-pg17-sql) (`q5b_triggers.json`) and zero-row bidirectional parity query **`Q10`** (`q10_triggers_assert.json`) asserting `tgenabled = 'O'`, bound function signatures (`fn_schema`, `fn_name`, `fn_identity_args`), and search-path-normalized `tgdef_norm` across `public.*` (`25`) and `auth.users` (`on_auth_user_created` -> `handle_new_user`), explicitly protecting `BLK-B04` `trg_recalculate_technician_rating` on zero-`TRUNCATE` Topology `C1`. |
| **Header, §§7.2, 8.2, 9.1–9.2** | **`F-04` — Sanitize Temporary `--workdir` `config.toml`** | Updated [`§7.2`](#72-negative-probe-verification-vs-empirical-runner-atomicity-test) isolation safeguard so outside-repo disposable `--workdir` copies rewrite `project_id = "hwdrypkvszwrcraujctw"` -> `project_id = "terrabyte_m1_probe"` alongside omitting `.temp/`, while asserting workspace [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml) stays byte-identical and CLI targets localhost ports only. |
| **Header, §§1.1, 3.4 (`Q4`), 3.5, 9.1** | **`F-05` — Role Completeness (`authenticator`), `Q4` Search-Path Parity & Formatting** | Added the `7`th role **`authenticator`** (`rolinherit = false`) to [`§1.1`](#11-exact-pg17-role-model-pg_roles), applied `\mpublic\.user_role\M` normalization to `Q4.identity_args` matching `Q7` (while preserving `SET LOCAL search_path = 'public'` documentation), and aligned `Q4`/`§3.5` `proconfig` expression formatting verbatim. |

### `v5 -> v6` (Prior Revision Summary)

| Section | v6 Finding Addressed | Summary of Changes in `v6` |
| :---: | :--- | :--- |
| **Header, §§3.5, 9.1** | **Final Correction — Replace Unresolved ACL Ordering Shorthand in `§3.5` & Clarify Export Wrapper Template** | Inspected `Q1–Q5` in [`§3.4`](#34-exact-read-only-catalog-verification--zero-row-acceptance-queries-q1q10-pg17-sql) and replaced all unresolved ACL ordering shorthand in [`§3.5`](#35-deterministic-cross-topology-catalog-export--automated-comparison-protocol) with the verbatim PostgreSQL expressions inside each `pg_catalog.jsonb_agg(...) ORDER BY` clause, explicitly accounting separately for `owner_*` (`COALESCE(r_g.rolname, a.grantee::text)`) vs. non-owner `grantee_*` (`CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END`) branches in `Q2`, `Q4`, and `Q5` (and noting both `Q1` branches use the `CASE` expression) while preserving `a.privilege_type`, `COALESCE(r_grantor.rolname, a.grantor::text)`, `a.is_grantable`, `a.grantee`, and `a.grantor`. Explicitly documented the `§3.5` `psql` block as an export wrapper template bound verbatim to Column 3 and `§3.4`, added an explicit classification distinguishing SQL sentinel literals (`'<OWNER>'`, `'<MISSING>'`, `'<NULL>'`), prose notation, and `§7` CLI URI parameters from template slots, and removed inaccurate claims of zero remaining placeholders. |

### `v4 -> v5` (Prior Revision Summary)

| Section | v5 Review Point Addressed | Summary of Changes in `v5` |
| :---: | :--- | :--- |
| **Header, §§3.2, 3.4 (`Q9`), 9.1** | **1 — Strengthen `Q9` RLS Policy Verification (`qual` & `with_check`)** | Expanded `Q9` `expected_policies` from 5 columns to 7 (`tablename`, `policyname`, `cmd`, `permissive`, `roles`, `expected_qual`, `expected_with_check`) with all **`76` authoritative expressions** from migrations [`#01`–`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (verified against PG17 catalog snapshots: `16` `qual IS NULL`, `42` `with_check IS NULL`, `18` both non-`NULL`). Added `normalized_expected` / `normalized_actual` CTEs preserving SQL `NULL` explicitly (`NULL::text`, `CASE WHEN ... IS NULL`, `IS NOT DISTINCT FROM`), sorting `roles_norm` deterministically via `array_agg(r_el ORDER BY r_el::text)`, and normalizing **only** PG17 `pg_get_expr()` session `search_path` prefix variance (`\mpublic\.` -> `''`, `\mauth\.uid\(` -> `'uid('`) while keeping `app_security.can_view_profile(id)`, parentheses, casts, operators, subquery whitespace, and literals exact. Updated symmetric-diff checks `9.2` (`MISSING_OR_DRIFTED_RLS_POLICY`) and `9.3` (`UNEXPECTED_OR_DRIFTED_RLS_POLICY`) while preserving all `25`-table `relrowsecurity`/`relforcerowsecurity` flag checks (`9.1`). |
| **Header, §§3.4 (`Q1–Q5`), 3.5, 9.1** | **2 — Make Deterministic Export Ordering Executable** | Replaced prior `v4` unspecified `ORDER BY` ellipsis notation in [`§3.5`](#35-deterministic-cross-topology-catalog-export--automated-comparison-protocol) with a `psql -X` `BEGIN READ ONLY; SET LOCAL search_path = 'public';` wrapper plus export specification defining exact outer `pg_catalog.jsonb_agg` sort keys (`q1_tables.json` through `q9_rls_and_policies_assert.json`) and deterministic nested `array_agg`/`jsonb_agg` ordering inside `Q1–Q5`, canonical `jsonb` serialization, and SHA-256 verification (`sha256sums.txt`). |
| **Header, §§4.1–4.4, 6, 7.1–7.2B, 8.1, 9.1–9.2** | **3 — Preserve All `v4` Decisions Without Regression** | Kept `v4` scope and architecture completely intact: `4`-table ownership alignment only (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`); [`§4.4.1`](#441-top-of-file-read-only-ownership--precondition-preflight-block-before-4739--proposed-specification-only-not-applied) top-of-file read-only PG17 preflight before `#47:39`; retained [`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact) `OWNER TO postgres` block after `#47:635`; `Q6–Q8` invariants; `A/B/C1/C2` topology separation (`C1` zero-`TRUNCATE`); [`§7.2A`](#72a-preflight-fail-before-mutation-negative-probe-statement-1-on-47) vs. [`§7.2B`](#72b-separate-empirical-migration-runner-atomicity-test-isolated-synthetic-probe); and strict exclusion of `BLK-B04` and remaining M1 findings. |

### `v3 -> v4` (Earlier Revision Summary)

| Section | v4 Finding Addressed | Summary of Changes in `v4` |
| :---: | :--- | :--- |
| **Header, §§4.1–4.4, 6, 7.2, 8.2, 9.1, 9.2** | **1 — Correct Negative-Probe Execution Order & Top-of-File Read-Only Preflight** | Documented why earlier `#47` statements (`L39` `profiles`, `L46` `handle_new_user()`, `L275` `technician_profiles`, `L285–306` `equipment` DDL, `L565–609` backfill, `L616–635` hardening) require pre-existing ownership before `L635+` is reached. Added the read-only Statement-1 preflight specification [`§4.4.1`](#441-top-of-file-read-only-ownership--precondition-preflight-block-before-4739--proposed-specification-only-not-applied) (`$m1_crit_01_owner_preflight$` before `#47:39`) verifying PG17 conditions (`USAGE`, `SET`, `CREATE`, `rolsuper`) and aborting before any mutation (`42501: M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED`), while retaining accepted [`§4.4.2`](#442-retained-scoped-owner-to-postgres-alignment-block-after-47635--accepted-design-intact) (`L635+` `ALTER TABLE ... OWNER TO postgres`) verbatim. Split `§7.2` cleanly into **Statement-1 Preflight Probe (`7.2A`)** vs. **Separate Empirical Runner Atomicity Test (`7.2B`)**, eliminating unwarranted whole-file atomicity claims. |
| **Header, §§3.2, 3.4, 6, 7.1, 9.1** | **2 — Strengthen Catalog Acceptance Assertions (`Q6–Q9`)** | Replaced single `Q6` with four comprehensive, zero-row symmetric-diff acceptance queries (**`Q6–Q9`**) covering: exact non-owner table ACLs for all `4` aligned + `2` M1 hour tables (explicitly proving `service_role` cannot `UPDATE`/`DELETE` `equipment` and hour tables allow only `authenticated: SELECT`); exact `equipment` (`3`) & `technician_profiles` (`18`) `attacl` masks (`38` exact role/privilege tuples, `53` total cols); exact `19` M1 routine signatures/configs/`proacl`; exact `19` untouched pre-M1 tables + `65` untouched pre-M1 routines + `drop_off_receipt_seq` per-topology ownership/grantors/ACLs (`A/C1/C2` vs. `B`); and all `25` RLS tables + all `76` RLS policies intact. |
| **Header, §§3.5, 7.1, 9.1, 9.2** | **3 — Specify Deterministic Cross-Topology Comparison Evidence (`§3.5`)** | Added [`§3.5`](#35-deterministic-cross-topology-catalog-export--automated-comparison-protocol) specifying canonical per-topology `Q1–Q9` JSON exports (`scratch/phase-15/m1-crit-01-verify/{A,B,C1,C2}/` + SHA-256 checksums), automated comparator verification across Categories `1–6` (`A == B == C1 == C2`) and Categories `7–9` (`expected_pre_m1_owner` parity + normalized ACL equality) gated by `Q6–Q9 == 0` rows, machine-readable `comparison_summary.json` + Markdown PASS/FAIL summary output, and strict separation between `C1/stateful_preservation_report.json` (`0` `TRUNCATE`) and `C2/regression_test_results.json`. |

### `v2 -> v3` (Prior Revision Summary)

| Section | Final Correction Addressed | Summary of Changes in `v3` |
| :---: | :--- | :--- |
| **§§3.2, 3.4, 9.1** | **1 — Fix Catalog ACL Verification Queries** | Updated `Q1`, `Q2`, `Q4`, `Q5` to resolve `aclexplode().grantor` OIDs to role names, retain both raw (`grantee`, `grantor`) and normalized (`grantee_norm`, `grantor_norm`) keys without masking `'postgres'` grantors, separate owner vs. grantee privileges, remove `ORDER BY 1`, and add initial zero-row assertion query `Q6` (expanded to `Q6–Q9` in `v4`). |
| **Header, §§6, 7.1, 8.2, 9.1** | **2 — Remove Redundant Full Regression Execution** | Scoped Topology **`A`** strictly to migration replay, invariants, targeted smoke runs of the `4` previously broken suites, and isolated `reset_demo_data()` probing — assigning full `443/443` regression runs strictly to **`B`** and **`C2`**, while keeping **`C1`** zero-`TRUNCATE`. |
| **Header, §§4.3, 6, 7.2, 8.2, 9.1** | **3 — Prove Negative-Probe Transaction Behavior Without Assuming Atomicity** | Eliminated unverified whole-file rollback claims; specified isolated Supabase CLI `v3.1.0` `--workdir` probing without `.temp/` link metadata and documented CLI `--remote=<url>` caveats (further split into `§7.2A` vs `§7.2B` with top-of-file preflight in `v4`). |

### `v1 -> v2` (Earlier Revision Summary)

| Section | Review Comment Addressed | Summary of Changes in `v2` |
| :---: | :--- | :--- |
| **§§4.3, 4.4, 6** | **Comment 1 — Correct PG17 Ownership-Transfer Preconditions** | Replaced insufficient `pg_has_role(..., 'MEMBER')` check with verified PG17 `ATExecChangeOwner` preconditions (`v_owner = 'postgres'` no-op, `rolsuper` bypass, `'USAGE'` active/inherited owner check, `'SET'` target check, schema `CREATE` check). |
| **§§3.1–3.4, 9.1** | **Comment 2 — Accurate Security-Invariant Catalog Acceptance Criteria** | Replaced over-broad global catalog equality claims with the 9-category security-invariant matrix (`Categories 1–6` uniform vs. `7–9` per-topology preservation) and PG17 queries `Q1–Q5`. |
| **Metadata, §§6, 7, 9.1** | **Comment 3 — Separate `C1` Upgrade-Preservation & `C2` Post-Upgrade Regression** | Split Topology C into isolated `C1` (stateful preservation, zero `TRUNCATE`) and `C2` (clean upgrade full `443`-test regression). |
| **§§2.4, 3.1, 8.1, 8.2, 9.1** | **Comment 4 — Keep `BLK-B04` Strictly Separate** | Separated `technician_reviews` table DAC (`M1-CRIT-01`) from Phase 13 `BLK-B04` triggers/routines; prohibited touching `#40` or `65` pre-M1 routines. |
| **§§1.4, 5, 8.2** | **Precision & Honesty Fixes** | Corrected `reset_demo_data()` test reference (`#L1154`) and disclosed pre-execution uncertainties honestly. |
