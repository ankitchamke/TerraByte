# TerraByte Phase 15 — `M1-CRIT-01` Implementation & Verification Report

> [!NOTE]
> **`M1-CRIT-01` REMEDIATION STATUS: COMPLETE — INDEPENDENT REVIEW VERDICT: `PASS`**
>
> - **Milestone Scope Clarifier:** This report documents the completed, bounded remediation of **`M1-CRIT-01`** only. **Phase 15 Milestone M1 as a whole remains blocked / not signed off** pending separate remediation of deferred M1 findings ([`BLK-B04`](#6-known-limitations--deferred-findings-unchanged), `M1-HIGH-01`, `M1-HIGH-02`, `M1-MED-01..04`, `M1-LOW-01`), fresh frontend build verification after remaining edits, and human UI execution.
> - **Staging & Production Statement:** Remote Staging (**`ubqgvhcfmrvnmrbllcom`**) and Production (**`hwdrypkvszwrcraujctw`**) were **NOT accessed, queried, pushed to, or modified in any way** during Tasks 1–5. All runtime verification ran strictly inside isolated disposable local PostgreSQL 17.11 containers on `127.0.0.1:54441–54446`, while preserving all pre-existing workspace containers/volumes (`54332`, `54421`, `54422`, `54434`, `54436`, `terrabyte_phase15_m1_baseline_bv_data`, `supabase_*_ubqgvhcfmrvnmrbllcom`) and uncommitted Phase 15 work.

---

## 1. Exact Scope, Files Changed & Cryptographic Provenance

### 1.1 Modified & New Repository Files (`M1-CRIT-01` Bounded Scope)

| File Path | Action | Before (`pre-Task-1 / pre-Task-3`) | After (`Current / Task 5`) | Scope Note |
| :--- | :--- | :--- | :--- | :--- |
| [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`#47`) | **Modified (Additive Only)** | `3,043` lines, `123,791` bytes, `114` statements<br>SHA-256: `9583A8595E8A4442375F4EA50EB86BCF670A69414C720E8B64ECEB18613A60DA` | `3,502` lines (`+459 / -0`), `143,114` bytes, `116` statements<br>SHA-256: `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | Inserted ONLY Statement-1 `$m1_crit_01_owner_preflight$` (`L35–L396`) and 4-table `$m1_crit_01_owner_align$` (`L999–L1095`). Reversing those 2 blocks matches `9583A8...` byte-for-byte. |
| [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) | **Modified (Task 3)** | `1,284` lines (`LF`)<br>SHA-256 (`LF`): `95211B45F41BCB457AFA0E958B4540ADC5F3FF02CA0A532500A27C2A526B2CA6`<br>SHA-256 (`CRLF`): `9876347EB7462F043A424E19F03712BEDC7EFA518E850E7CB7BD807B33A197AA` | `2,247` lines (`LF`, `+964 / -1`)<br>SHA-256 (`LF`): `C5FC0051B1111194D00102D11241AC06C77E032862904846F1DF75B1F330A12B` | Extended `TEST-15-01C` (`L1159–L1275`) for `reset_demo_data()` on `service_history`/`technician_profiles`, and added `TEST-15-01F` (`L1395–L2245`) (`6 -> 8` tests in file; `443 -> 445` total suite tests). |
| [`PHASE15_M1_CRIT_01_IMPLEMENTATION_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_IMPLEMENTATION_INDEPENDENT_REVIEW.md) | **Created (Task 5)** | — | Independent Implementation Review (`PASS` on `M1-CRIT-01`) | Audited `#47`, Task 3 tests, Task 2 + Task 4 evidence, and non-superuser logs. |
| [`PHASE15_M1_CRIT_01_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_IMPLEMENTATION_REPORT.md) | **Created (Task 5)** | — | This final implementation & checklist report | Documents implementation, evidence, limitations, and 5 verification checklists. |
| [`scratch/phase-15/m1-crit-01-verify/`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify) | **Created / Updated (Tasks 2 & 4)** | — | Harness scripts, `A`/`B`/`C1`/`C2` catalog + test logs, `probes/`, [`comparison_summary.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/comparison_summary.json) (`7FFCD3863AA303D6A047B21B8910FBAFAC557B279AF2E8637BBF317F44CC9609`) | [`run_suite_gates.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/run_suite_gates.mjs) synchronized to `445` expected tests (`6F94968FF6BA163B154AAC10DB80B463F603923839E241BFBA4755172F35504D`). |

### 1.2 Explicitly Preserved & Untouched Files / Environments

- **Approved Remediation Plan Preserved Verbatim:** [`PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md) (`v7`, SHA-256 `030F9C091ACFC1C28F3EEF5DFA783B4C5E1FAE23E89C8C63328A8B4394F1C51F`).
- **Project Configuration Unmodified:** [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml) (SHA-256 `807CE34AE691BA0CD4CB19E06A51C89B60A01EA4BA87E645B5567F3B5E2EBCF2`), `supabase/seed.sql`, `package.json`.
- **Pre-M1 Migrations & App Code Untouched:** Migrations `#01–#46` (including Phase 13 [`#40`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql) `BLK-B04` routines/triggers), `src/`, `.planning/`, all other `tests/*.test.mjs`, and all pre-existing uncommitted work (`23` modified files, `6` untracked paths) on branch `phase-15` with `git diff --cached --stat` kept **empty**.

---

## 2. Implementation Summary (Tasks 1–4)

### 2.1 Why `M1-CRIT-01` Occurred & Exact Remediation Architecture

In standard Supabase CLI and hosted environments, migrations `#01–#46` run as superuser `supabase_admin`, leaving pre-existing `public.*` tables owned by `supabase_admin`. Meanwhile, `postgres` in Supabase PostgreSQL 17 is a **non-superuser** (`rolsuper = false`, `CREATEROLE, CREATEDB, BYPASSRLS`, member of `service_role`/`authenticated`/`anon`). When `#47` revoked `UPDATE`/`DELETE` on `public.equipment` from `service_role` and `authenticated` (and prior `#40` restricted `service_history`, `technician_profiles`, `technician_reviews`) while setting `OWNER TO postgres` on M1 `SECURITY DEFINER` RPCs and triggers, `#47` triggers (`fn_sync_equipment_immobility()`), hour/lifecycle RPCs, and `reset_demo_data()` failed with `SQLSTATE 42501: permission denied for table equipment`.

### 2.2 Statement-1 Preflight & Task 1 `auth` Schema `USAGE` Hardening ([`#47:35–396`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L35-L396))

- Added read-only `DO $m1_crit_01_owner_preflight$` at Statement `1` (strictly before `ALTER TABLE public.profiles` at `#47:401`), containing `0` DDL, `0` DML, and `0` `EXCEPTION` blocks, and never short-circuiting custom executors when `v_owner = 'postgres'`.
- Verifies schema/role prerequisites (`public USAGE/CREATE`, target `postgres CREATE/SET/USAGE`), active owner `USAGE` + target prerequisites across the `4` aligned targets, `4` non-transferred `#47`-modified tables (`profiles`, `repair_requests`, `repair_notes`, `repair_timeline`) plus `REFERENCES` on `profiles`/`repair_requests`, optional partial M1 hour tables, all `19` `#47` routines (`5` pre-M1 redefined + `14` new M1), and conditional `auth.users.on_auth_user_created` trigger branches.
- **Documented Task 1 Hardening (`Step 5 ELSIF`, [`#47:366–384`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L366-L384)):** Per the Project Owner's condition adopting Note #2 of [`PHASE15_M1_CRIT_01_V7_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_V7_INDEPENDENT_REVIEW.md#L103) without altering the approved `v7` plan document, Task 1 added `v_auth_schema_usage := pg_catalog.has_schema_privilege(CURRENT_USER, v_auth_schema_oid, 'USAGE')` into the `ELSIF` branch alongside Branch 1 (`IF v_existing_auth_trig_fn IS NULL`). **Rationale:** if `auth.users.on_auth_user_created` already exists pointing to a foreign/stale function OID, `#47:565` (`DROP TRIGGER`/`CREATE TRIGGER` on `auth.users`) requires both owner `USAGE` on `auth.users` and schema `USAGE` on `auth`; checking `v_auth_schema_usage` inside `ELSIF` prevents a custom non-superuser holding role `USAGE` on `supabase_auth_admin` without schema `USAGE` on `auth` from bypassing Statement-1 preflight.

### 2.3 Scoped Four-Table Ownership Alignment ([`#47:999–1095`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L999-L1095))

- Placed immediately after `GRANT UPDATE (photo_url, primary_crop, updated_at) ON TABLE public.equipment TO authenticated;` ([`#47:997`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L997)) and strictly before `guard_equipment_mutation()` ([`#47:1097`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1097)).
- Transfers `OWNER TO postgres` **exclusively** on `ARRAY['equipment', 'service_history', 'technician_profiles', 'technician_reviews']`, performs an idempotent no-op when `v_owner = 'postgres'` (Topology `B` / re-run), and validates PG17 `USAGE` + `SET ROLE postgres` + `public` `CREATE` preconditions cleanly without exception swallowing.

### 2.4 Task 3 Automated Test Additions ([`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs))

- **`TEST-15-01C` Extension ([`L1159–L1275`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1159-L1275)):** Exercises `reset_demo_data()` deletion/reset of demo `service_history` (`1` row purged) and governed `technician_profiles` columns (`rating`, `review_count`, `kyc_verified`, `verified_skills`, `ai_suggested_skills`) with `0` demo `technician_reviews` rows (respecting `BLK-B04`), plus idempotent repeat execution (`0` further deletions) and non-demo preservation.
- **`TEST-15-01F` (`M1-CRIT-01` Suite, [`L1395–L2245`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1395-L2245)):** Verifies `25` public RLS tables, `postgres` ownership and resolved ACL grantors across the `4` aligned + `2` new M1 tables, column ACL parity on `equipment` (`3` cols) & `technician_profiles` (`18` cols), untouched excluded-table parity (`19` tables + `drop_off_receipt_seq`), `19` M1 routines (`OWNER TO postgres`, `search_path=""`, grants), `5` boundary triggers, live `SET LOCAL ROLE` `42501` privilege denials (`service_role`, `authenticated`, `anon`) alongside allowed writes (`profiles`, `workshop_name`), static SQL invariants of `#47`, custom non-superuser preflight failure (`use_target_postgres=f`), and `{ skip: !masterIsSuper }`-gated rollback probes (`OWNER TO supabase_admin`, `Step 5 ELSIF` `auth_schema_usage=f`, and PG17 `INHERIT FALSE` `owner_set_only=t`).

---

## 3. Isolated PG17 Topology (`A`, `B`, `C1`, `C2`) & Probe Results (`Tasks 2 & 4`)

| Topology / Probe | Executor / Setup | Migration Result | Test Suite / Functional Outcome | Catalog / Parity Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Topology `A`** (`127.0.0.1:54441`) | Clean `#01–#47` as `supabase_admin` | **`47 / 47 PASS`** (`490 ms`) | Targeted smoke `4/4 PASS` (`8/8` M1, `21/21` M3 in `803 ms < 2000 ms`, `22/22` P14-L1, `18/18` P14-M4) + isolated `reset_demo_data()` `PASS` (`service_history_deleted=1, reviews_deleted=0`) | [`A/smoke_test_results.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/A/smoke_test_results.json), [`A/replay.log`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/A/replay.log) |
| **Topology `B`** (`127.0.0.1:54442`, `clean_pg`) | Clean `#01–#47` as non-superuser `postgres` (`rolsuper=false`) | **`47 / 47 PASS`** (`480 ms`) + idempotent re-run `PASS` + absent-precondition checks `PASS` | **`445 / 445 PASS, 0 FAIL, 0 SKIP`** (`5,153 ms`, `supabase_admin` harness); direct non-superuser `postgres` URL: `442/445` (`fail 2` = `1` leaf `SET LOCAL SESSION AUTHORIZATION 'supabase_auth_admin'` + parent; `1` skipped `TEST-15-01F` `OWNER TO` rollback probe) | [`B/regression_test_results.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/B/regression_test_results.json), [`B/npm_test_nonsuper_postgres_url.log`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/B/npm_test_nonsuper_postgres_url.log), [`B/idempotency_and_precondition_checks.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/B/idempotency_and_precondition_checks.json) |
| **Topology `C1`** (`127.0.0.1:54443`, Read-Only after `#47`) | Stateful `#01–#46` (`supabase_admin`) + realistic pre-M1 operational rows (`5` eq, `4` repairs, `1` sh, `1` review) `-> #47` | **`47 / 47` (`#47`: `57 ms`)** | `TRUNCATE` suites **`not_run`**; `16/16` operational table counts preserved (`0` diffs); `5/5` `'MIGRATION_BASELINE'` hour logs + `is_immobile` sync verified; rollback RPCs & `reset_demo_data()` `PASS`; `0` leftover `__m1_%` objects | [`C1/stateful_preservation_report.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/C1/stateful_preservation_report.json), [`C1/replay.log`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/C1/replay.log) |
| **Topology `C2`** (`127.0.0.1:54444`) | Independent two-stage `#01–#46` commit `-> #47` as `supabase_admin` | **`47 / 47 PASS`** | **`445 / 445 PASS, 0 FAIL, 0 SKIP`** (`5,211 ms`) | [`C2/regression_test_results.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/C2/regression_test_results.json), [`C2/npm_test.log`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/C2/npm_test.log) |
| **Cross-Topology Catalog Parity (`Q1–Q10`, `Q5b`)** | Quiet parameterized `psql -X --no-psqlrc -q` (`§3.5`) across `A`, `B`, `C1`, `C2` | — | **`Q6–Q10 = 0` rows** in `A`, `B`, `C1`, `C2`; **`10/10` categories `true`, `diff_count = 0`** (`25` RLS tables, `76` policies, `53` col ACLs, `19` M1 + `65` pre-M1 routines, `drop_off_receipt_seq`, `26` enabled `O` triggers); `60/60` `sha256sums.txt` verified | [`comparison_summary.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/comparison_summary.json) |
| **Probe `§7.2A`** (Disposed `54445`) | CLI `v3.1.0` & autocommit `psql` negative preflight probes (outside-repo sanitized `--workdir`) | Aborts at **Statement `1`** (`42501`) | All `4` cases (`unaligned postgres`, `F-02 partial`, `custom nonsuper`, `ELSIF auth_schema_usage=f`) abort at Statement `1` with `0` `#47` mutations and `46` intact ledger rows (`0` `'20261110000000'` rows) | [`probes/probe_72a_report.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/probes/probe_72a_report.json) |
| **Probe `§7.2B`** (Disposed `54446`) | CLI `v3.1.0` (`migration up` & `db push --skip-vault`) synthetic 2-stmt abort probe | Aborts at statement index `1` | Empirical whole-file CLI rollback confirmed: `stmt1_rolled_back: true`, `probe_ledger_rows: 0`, `intact_preexisting_migrations: 46` | [`probes/probe_72b_report.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/probes/probe_72b_report.json) |

---

## 4. Independent Review Verdict

[`PHASE15_M1_CRIT_01_IMPLEMENTATION_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_IMPLEMENTATION_INDEPENDENT_REVIEW.md) returned:
- **`M1-CRIT-01` Verdict:** **`PASS`** (zero further DB execution required; authorized to run controlled teardown of `terrabyte_m1_crit01_{a,b,c1,c2}` and their associated `_data` volumes).
- **Review Confirmation:** Confirmed cryptographic match of `#47`'s non-CRIT-01 lines, Task 1 `Step 5 ELSIF` `auth` schema `USAGE` hardening, `10/10` catalog parity with `26/26` triggers enabled (`tgenabled = 'O'`), `C1` stateful preservation with zero `TRUNCATE` suites, `§7.2A`/`§7.2B` empirical atomicity, and forensic confirmation that `B`'s direct non-superuser `postgres` failure is solely `SET LOCAL SESSION AUTHORIZATION 'supabase_auth_admin'` (`tests/phase-15-auth-registration-regression.test.mjs:152`) separate from `TEST-15-01F`'s `{ skip: !masterIsSuper }` subtest.

---

## 5. Practical Verification Checklists

> [!IMPORTANT]
> **Status Separation:** Checklists below strictly distinguish controls **Already Executed** during `M1-CRIT-01` Tasks 2–4 from checks **Pending Human Operator** (no browser UI sessions were executed during DB-only `M1-CRIT-01` Tasks 1–4, and stale pre-Task-1 UI/build results are not claimed as post-Task-4 execution).

### Group 1 — Automated Tests

- [x] **[Already Executed — Task 4]** Full PG17 regression suite (`27` suites, `445` tests) on Topology `B` (non-superuser `postgres`-replayed `#01–#47`, `supabase_admin` harness): `TEST_DATABASE_URL=postgresql://supabase_admin:postgres@localhost:54442/clean_pg npm test` -> **`445 / 445 PASS, 0 FAIL, 0 SKIP`** (`5,153 ms`, [`B/regression_test_results.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/B/regression_test_results.json)).
- [x] **[Already Executed — Task 4]** Full PG17 regression suite (`27` suites, `445` tests) on Topology `C2` (`#01–#46 -> #47` `supabase_admin`): `TEST_DATABASE_URL=postgresql://supabase_admin:postgres@localhost:54444/postgres npm test` -> **`445 / 445 PASS, 0 FAIL, 0 SKIP`** (`5,211 ms`, [`C2/regression_test_results.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/C2/regression_test_results.json)).
- [x] **[Already Executed — Task 4]** Targeted smoke suites on Topology `A` (`supabase_admin` clean `#01–#47`): `phase-15-hours-and-rls.test.mjs` (`8/8`), `phase-14-m3-live-db.test.mjs` (`21/21`, `803 ms < 2000 ms`, zero hang), `phase-14-live-postgres.test.mjs` (`22/22`), `phase-14-m4-dropoff-lifecycle.test.mjs` (`18/18`) -> **`PASS`** ([`A/smoke_test_results.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/A/smoke_test_results.json)).
- [x] **[Already Executed — Task 4]** Direct non-superuser PG17 test diagnostic on Topology `B` (`TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:54442/clean_pg npm test`): `442/445 PASS`, `1` leaf test-harness `SET LOCAL SESSION AUTHORIZATION 'supabase_auth_admin'` (`42501`), `1` superuser-gated `TEST-15-01F` `OWNER TO` rollback skip ([`B/npm_test_nonsuper_postgres_url.log`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/B/npm_test_nonsuper_postgres_url.log)).
- [x] **[Already Executed — Task 4]** Targeted ESLint validation on modified test file: `npx eslint tests/phase-15-hours-and-rls.test.mjs` -> **`0` errors, `0` warnings**.
- [ ] **[Pending Next Milestone Gate — If Subsequent Code/M1 Fixes Land]** Re-run `npx tsc --noEmit`, targeted `npx eslint`, `npm run build:staging`, and `npm run build:production` once remaining M1 code fixes (`M1-HIGH-01..02`, `M1-MED-01..04`, `M1-LOW-01`) are implemented (`src/` was untouched during `M1-CRIT-01`).

### Group 2 — Manual Farmer UI Checks *(Pending Human Operator — Zero Browser Runs in Tasks 1–4)*

#### `MAN-FARM-01` — Allowed Machine Profile Update (`primary_crop` / `photo_url`) vs. Protected Column DAC Block
- **Status:** Pending Human Operator
- **Prerequisites:** Local Vite app running against a local PostgreSQL 17 instance replayed as `supabase_admin` (`#01–#47` applied); farmer demo account seeded (`farmer.nagpur@terrabyte.demo`) with at least one owned machine; browser DevTools Network/Console tabs open.
- **Role:** Farmer (`authenticated`, equipment owner).
- **Steps:**
  1. Sign in as farmer and navigate to `/farmer/equipment`, then open a machine at `/farmer/equipment/$id`.
  2. In the inline **Machine Profile & Primary Crop** card (`src/routes/farmer/equipment/$id.tsx`), select a **Primary Crop** (e.g., `Cotton`) and click **Save Profile**.
  3. Inspect the HTTP PATCH/PostgREST request in DevTools Network tab.
  4. From DevTools Console or REST client using the authenticated farmer JWT, attempt a direct table update mutating `operating_hours` or `status` (`PATCH /rest/v1/equipment?id=eq.<id>` with `{"operating_hours": 999}`).
- **Expected result:** Saving `primary_crop`/`photo_url` returns HTTP `200`/`204` with success toast (`Equipment profile updated.`); the forged direct update on `operating_hours`/`status` fails closed with PostgreSQL `SQLSTATE 42501` (`permission denied for table equipment`), leaving live `operating_hours` unchanged.
- **Evidence to capture:** Screenshot of `/farmer/equipment/$id` profile toast + Network HAR/response showing `200`/`204` for allowed column update and `403`/`42501` for blocked column mutation.

#### `MAN-FARM-02` — Monotonic Upward Hour Log & Downward Correction Request Flow
- **Status:** Pending Human Operator
- **Prerequisites:** Same local app & farmer session on `/farmer/equipment/$id` with current meter `operating_hours` noted (e.g., `420 hrs`).
- **Role:** Farmer (`authenticated`, equipment owner).
- **Steps:**
  1. Locate the always-visible inline **Log Operating Hours** card on `/farmer/equipment/$id` (no dialog/modal).
  2. Enter a higher whole number (`current + 15`), enter optional notes, and click **Save Operating Hours**.
  3. Verify the meter header (`Current Meter: <N> hrs`) and **Operating-Hour Audit Ledger** table update.
  4. Enter a lower integer (`< current`), observe the amber downward-correction panel (`correctionReasonLabel`), enter a reason `>= 10` characters, and click **Request Hour Correction**.
- **Expected result:** Upward reading succeeds via `record_equipment_hours` RPC, updates the live meter, and appends a `'FARMER_LOG'` row (`previous_hours -> recorded_hours`). Downward submission creates a `'PENDING'` row in **Hour Correction & Moderation History** without altering the live meter (`operating_hours` stays at the higher value).
- **Evidence to capture:** Screenshot showing both the updated **Operating-Hour Audit Ledger** row and the `'PENDING'` badge in **Hour Correction & Moderation History**, plus Network 200 RPC responses.

#### `MAN-FARM-03` — Trilingual `EN` / `हिं` / `म` Parity & Breakdown/Drop-Off Lifecycle
- **Status:** Pending Human Operator
- **Prerequisites:** Same local app & farmer session; at least one approved active repair facility for drop-off check; at least two operational farmer machines (or sequential breakdown/cancel).
- **Role:** Farmer (`authenticated`).
- **Steps:**
  1. Toggle language selector across `EN`, `हिं`, and `म` on `/farmer/equipment` and `/farmer/equipment/$id` at `375px` mobile viewport width.
  2. Open `/farmer/report-breakdown`, toggle immobile **Doorstep** breakdown on machine #1, submit, and inspect machine status + immobility badge.
  3. Cancel the unassigned `'REQUESTED'` breakdown as farmer, then submit a mobile **Workshop Drop-Off** repair (`submit_workshop_dropoff_repair`), and also confirm an immobile tractor is prevented from selecting Workshop Drop-Off.
- **Expected result:** Clean Devanagari text with zero raw `phase15.*` keys and zero horizontal overflow; Doorstep immobile submission atomically sets `equipment.status = 'In Repair'` and `is_immobile = true` without `42501`; farmer cancel atomically restores `'Operational'` / `is_immobile = false`; Workshop Drop-Off creates ticket + 24h bay reservation atomically.
- **Evidence to capture:** Mobile viewport screenshots (`EN`/`हिं`/`म`), DevTools RPC responses for `create_breakdown_repair_request`, `cancel_repair_request`, and `submit_workshop_dropoff_repair`.

### Group 3 — Manual Technician UI Checks *(Pending Human Operator — Zero Browser Runs in Tasks 1–4)*

#### `MAN-TECH-01` — Pre-Acceptance `'REQUESTED'` Lock & `decline_repair_request()` Attribution
- **Status:** Pending Human Operator
- **Prerequisites:** Unaccepted repair assigned to demo technician (`status = 'REQUESTED'`); technician signed in (`tech.nagpur@terrabyte.demo`). *(Note: sibling pre-acceptance bypasses on quote/parts/load-test/`VisualDefectDiagnosticViewer` remain tracked separately under deferred `M1-HIGH-02`.)*
- **Role:** Technician (`authenticated`, assigned tech).
- **Steps:**
  1. Open `/technician/job/$id` for the `'REQUESTED'` job.
  2. Verify visibility of the amber **Pre-Acceptance Restriction** banner, absence of `TechnicianHoursCard`, and presence of **Decline job** / **Accept job** actions.
  3. Attempt to add a repair note or invoke `record_equipment_hours` via DevTools while `'REQUESTED'`.
  4. Click **Decline job**, enter a decline reason, submit, and then attempt to re-open the same job URL `/technician/job/$id`.
- **Expected result:** `TechnicianHoursCard` stays hidden and direct note/hour calls fail closed (`42501` / `'REQUESTED'` rejection); declining via `decline_repair_request()` clears `technician_id`, appends the technician UUID to `declined_by`, notifies farmer and admin, and immediately blocks the former technician from reading the repair's protected records. *(Note: admin-triggered decline attribution defect remains tracked separately under deferred `M1-MED-01`.)*
- **Evidence to capture:** Screenshot of `'REQUESTED'` banner on `/technician/job/$id`, Network `42501` error on attempted pre-acceptance mutation, and post-decline access denial view.

#### `MAN-TECH-02` — Post-Acceptance Hour Logging & Atomic Completion (`complete_repair()`)
- **Status:** Pending Human Operator
- **Prerequisites:** Farmer has a repair assigned to technician; quote approved and job in `'IN_PROGRESS'` with zero blocking `'PENDING'` parts requisitions.
- **Role:** Technician (`authenticated`, active assigned technician).
- **Steps:**
  1. Accept a `'REQUESTED'` job via **Accept job** and verify `TechnicianHoursCard` (`Record Machine Operating Hours`) now appears.
  2. Submit an upward integer reading (`TECHNICIAN_WORKFLOW`) and confirm the ledger appends a row linked to `repair_request_id`.
  3. Advance job to `'IN_PROGRESS'`, run **Start testing**, ensure load test passes, enter completion notes, and click **Complete & sign off** (`complete_repair()`).
  4. After completion, verify equipment status (`'Operational'` / `is_immobile = false` if no other active repairs) and inspect `/farmer/equipment/$id` Service History timeline.
- **Expected result:** `TechnicianHoursCard` logs workflow hours cleanly without `42501` under `supabase_admin`-origin baselines; `complete_repair()` atomically completes the repair, creates the immutable `service_history` record (`INV-TB-*`), and restores equipment state; subsequent `record_equipment_hours` on the `'COMPLETED'` `repair_request_id` is rejected.
- **Evidence to capture:** DevTools RPC payload/response for `complete_repair()` (`200`), screenshot of `/technician/job/$id` completed state, and farmer Service History entry.

### Group 4 — Admin & Operator Checks

#### `MAN-ADMIN-01` — Admin Notification Bell & `<HourGovernancePanel />` Approval / Rejection / Stale Auto-Reject
- **Status:** Pending Human Operator *(UI portion; underlying SQL RPCs verified in `C1` & `TEST-15-01A`)*
- **Prerequisites:** Local app running against local PG17; farmer or technician submitted at least 2 `'PENDING'` downward hour corrections (`reqA` current, `reqB` stale after logging a higher meter reading); signed in as Service Centre Admin (`admin.nagpur@terrabyte.demo`).
- **Role:** Admin (`service_centre` / `admin`).
- **Steps:**
  1. Navigate to `/admin` and locate **Hour Governance & Meter Moderation** (`HourGovernancePanel`).
  2. Verify the banner states admins cannot submit routine hour logs and no routine meter-log form exists.
  3. Open notification bell and verify pending hour correction alert links to `/admin`.
  4. On `reqB` (stale), click **Approve Correction** and inspect toast + status; on `reqA` (current), enter optional review note and click **Approve Correction** (and test **Reject Correction** on a third request).
- **Expected result:** Attempting `record_equipment_hours()` as admin via Console raises `42501`; approving stale `reqB` returns `STALE_CORRECTION_REQUEST` warning toast without reverting newer hours; approving valid `reqA` updates `equipment.operating_hours` and appends an `'ADMIN_CORRECTION'` ledger row cleanly under aligned ownership.
- **Evidence to capture:** Screenshots of `/admin` `<HourGovernancePanel />` read-only notice, stale warning toast, approved correction toast, and updated farmer ledger.

#### `MAN-ADMIN-02` — Audited Direct Moderation (`TYPO_REVERSAL` vs. `METER_REPLACEMENT`)
- **Status:** Pending Human Operator *(UI portion; underlying SQL RPC verified in `TEST-15-01A`)*
- **Prerequisites:** Signed in as Service Centre Admin on `/admin`; target equipment selected in **Audited Direct Meter Moderation**.
- **Role:** Admin (`service_centre` / `admin`).
- **Steps:**
  1. Enter a reason `< 15` chars and click **Apply Audited Moderation** -> confirm client/DB validation blocks submission.
  2. Switch category to **Meter Replacement (Resets Baseline)**, leave Evidence Reference `< 5` chars -> confirm rejection.
  3. Enter moderated hours `0`, reason `>= 15` chars, and valid `evidence_reference` (e.g., `JOB-CLUSTER-09`), and submit.
- **Expected result:** `admin_moderate_equipment_hours()` succeeds (`200`), resets `operating_hours = 0`, `baseline_hours = 0`, `baseline_established_at = CURRENT_DATE`, logs `'ADMIN_CORRECTION'`, and dispatches farmer notification.
- **Evidence to capture:** Screenshot of validation error, success toast, updated machine counter (`0 hrs`, `Baseline Hours: 0 hrs`), and farmer notification.

#### `OP-CLI-01` — Local Disposable CLI Preflight & Atomicity Verification
- **Status:** **[Already Executed — Tasks 2 & 4]**
- **Prerequisites:** Sanitized outside-repo `--workdir` (`zero .temp/`, temp `config.toml` `project_id = "terrabyte_m1_probe"`), isolated PG17 probe DBs (`54445`, `54446`), localhost URIs only.
- **Role:** Database Operator (`postgres` non-superuser probe).
- **Steps Executed:** Executed `supabase db push --dry-run`, `supabase migration up --yes`, and `supabase db push --skip-vault --yes` against `54445` (`§7.2A`) and `54446` (`§7.2B`), then deleted temp workdirs and probe containers/volumes and verified repo [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml) SHA-256 unchanged.
- **Observed Result:** `§7.2A` aborted cleanly at Statement `1` (`42501`, `0` partial mutations, `46` ledger rows); `§7.2B` rolled back statement `0` on failure (`stmt1_rolled_back: true`, `probe_ledger_rows: 0`).
- **Evidence Captured:** [`probes/probe_72a_report.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/probes/probe_72a_report.json) & [`probes/probe_72b_report.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/probes/probe_72b_report.json).

#### `OP-CLI-02` — Future Staging Deployment Dry-Run & Rollout Discipline *(When Milestone M1 Is Later Signed Off)*
- **Status:** **Pending Human Operator** *(Do NOT execute until `M1-HIGH-01..02`, `M1-MED-01..04`, `M1-LOW-01`, and `BLK-B04` policy decision are closed)*
- **Prerequisites:** Full M1 closure approved; verified clean backup/snapshot of Staging; operator holding authorized Staging CLI credentials.
- **Role:** Release / Database Operator.
- **Steps:**
  1. Run `supabase db push --dry-run` against Staging and verify exact pending migration list.
  2. Apply forward migration using transactional runner (`supabase migration up` / `db push` or `psql -1 -v ON_ERROR_STOP=1` as `supabase_admin`). *(Never run raw non-transactional `psql` without `-1`.)*
  3. Capture pre/post row counts on `equipment`, `service_history`, `technician_profiles`, `technician_reviews`, and run Group 5 read-only catalog sanity queries.
- **Expected result:** `4/4` target tables and `2/2` new M1 tables show `tableowner = 'postgres'`, `Q6–Q10` equivalent catalog checks show `0` violations, `0` operational row loss, and `0` leftover `supabase` temp drift.
- **Evidence to capture:** CLI dry-run JSON, migration output log, and read-only catalog parity output.

### Group 5 — Database & Security Checks

- [x] **[Already Executed — Task 4]** Cross-topology catalog & privilege export (`Q1–Q10`, `Q5b`) across `A`, `B`, `C1`, `C2`: `25/25` `relrowsecurity = true`, `76/76` RLS policies, `53` column ACLs, `84` routines (`19` M1 `OWNER TO postgres`, `search_path=""`; `65` pre-M1 intact), `drop_off_receipt_seq` parity, `26/26` enabled (`'O'`) active triggers, `service_role` `UPDATE`/`DELETE` revoked on aligned tables -> **`10/10` categories `true`, `diff_count = 0`** ([`comparison_summary.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/comparison_summary.json)).
- [x] **[Already Executed — Task 2 & Task 4]** Stateful upgrade data preservation, backfill & `0`-leftover audit on `C1`: `16/16` operational tables intact, `5/5` `'MIGRATION_BASELINE'` backfills, `is_immobile` sync verified, `0` `__m1_%` roles/functions remaining ([`C1/stateful_preservation_report.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/C1/stateful_preservation_report.json)).
- [x] **[Already Executed — Task 2]** Non-superuser PG17 idempotency & absent-precondition fail-loud checks on `B`: second run of preflight + align no-op `PASS`, missing schema (`3F000`), missing relation (`42P01`), missing `handle_new_user` (`42501`) ([`B/idempotency_and_precondition_checks.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-verify/B/idempotency_and_precondition_checks.json)).
- [ ] **[Pending Human Operator — Post-Rollout on Any Newly Upgraded Target Environment]** Run read-only SQL check as operator (`psql -X --no-psqlrc -v ON_ERROR_STOP=1`):
  - **Prerequisites:** `#47` applied on target local-reset/staging DB.
  - **Role:** Database Operator (read-only session).
  - **Steps:** Execute [`Q1–Q10`/`Q5b`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L166-L1617) (`BEGIN READ ONLY`) with `-v expected_pre_m1_owner=supabase_admin` (or `postgres` if non-super reset).
  - **Expected result:** `Q6–Q10` return `0` rows; `Q5b` returns all `26` triggers with `tgenabled = 'O'`; `equipment`, `service_history`, `technician_profiles`, `technician_reviews`, `equipment_hour_logs`, `equipment_hour_corrections` report `table_owner = 'postgres'`.
  - **Evidence to capture:** Saved JSON/CSV query output alongside migration apply timestamp.

---

## 6. Known Limitations & Deferred Findings (Unchanged)

1. **Test-Harness Superuser Requirement (`B/npm_test_nonsuper_postgres_url.log`):** While `#47` replays `47/47` cleanly and application runtime/RLS/DAC assertions pass under non-superuser `postgres`, running the full `npm test` suite against a direct non-superuser `postgres` URL yields `442/445` because pre-existing [`phase-15-auth-registration-regression.test.mjs#L152`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs#L152) executes `SET LOCAL SESSION AUTHORIZATION 'supabase_auth_admin'` (`SQLSTATE 42501`) and [`TEST-15-01F#L2112`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L2112) skips superuser-only `ALTER TABLE ... OWNER TO` rollback simulations. Standard `npm test` execution requires a superuser `TEST_DATABASE_URL` (`supabase_admin`).
2. **Runner Atomicity for Non-Ownership Mid-File Failures:** CLI `v3.1.0` whole-file rollback is empirically verified (`§7.2B`); operators using `psql` directly must use `-1` / `--single-transaction`.
3. **Out-of-Scope Pre-Existing `BLK-B04` & Deferred M1 Items (Still Open):**
   - **`BLK-B04`:** Phase 13 [`#40`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql) `recalculate_technician_rating()` remains `supabase_admin`-owned in `A`/`C1`/`C2`; deleting populated demo `technician_reviews` rows during `reset_demo_data()` still triggers `FORBIDDEN_MUTATION` unless Phase 13 ownership/policy is separately resolved (`0` demo review rows kept during `M1-CRIT-01` `reset_demo_data()` probes).
   - **`M1-HIGH-01`:** `delete_user_account()` `23503` crash (`CANNOT_DELETE_FACILITY_OWNER`) when deleting a facility owner.
   - **`M1-HIGH-02`:** Sibling pre-acceptance `'REQUESTED'` paths (`create_quote_atomic()`, `Quotes` INSERT, `request_service_centre_part()`, `record_load_test_signoff()`, `claim_repair_visual_diagnostic()`, `<VisualDefectDiagnosticViewer>`) and direct `repair_requests` column DAC bypasses *(future privilege revocations on `repair_requests`/`quotes` must include `OWNER TO postgres` alignment)*.
   - **`M1-MED-01`–`M1-MED-04`, `M1-LOW-01`, `M2–M6`:** `decline_repair_request()` admin caller attribution + `service_role` grant parity, `reset_demo_data()` broadcast notification cleanup & `seed.sql` drift, `delete_user_account()` cross-equipment ledger nullification, legacy M1 docs accuracy, client UI hygiene/i18n items, and zero `M2–M6` work.

---

## 7. Disposable Environment Teardown Plan & Rollback Reference

- **Task 5 Controlled Teardown Scope (Executed Immediately After Report & Checksum Verification):** Remove **ONLY** the four Task 2 disposable containers (`terrabyte_m1_crit01_a`, `terrabyte_m1_crit01_b`, `terrabyte_m1_crit01_c1`, `terrabyte_m1_crit01_c2`) and their four verified associated volumes (`terrabyte_m1_crit01_a_data`, `terrabyte_m1_crit01_b_data`, `terrabyte_m1_crit01_c1_data`, `terrabyte_m1_crit01_c2_data`), while keeping `terrabyte_phase15_m1_baseline_bv` (`54436` + `_data`), `terrabyte_phase15_remediation_test` (`54434`), `terrabyte_phase14_m1_test` (`54332`), `6` `supabase_*_ubqgvhcfmrvnmrbllcom` containers (`54421`/`54422` + volumes), and `scratch/phase-15/m1-crit-01-verify/` intact.
- **Local Rollback Reference:** `#47` has never been pushed remotely. Local rollback in a disposable DB restores `OWNER TO supabase_admin` on ONLY the `4` aligned tables (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`) or reverts the two additive blocks in [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`L35–L396`, `L999–L1095`) plus Task 3 hunks in [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs).
