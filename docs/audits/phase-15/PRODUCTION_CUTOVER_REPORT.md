# TerraByte Phase 15 — Final Closure & Governed Production Database Cutover Report

**Report ID:** `PRODUCTION_CUTOVER_REPORT`  
**Date:** `2026-11-27`  
**Branch / Working Tree:** `phase-15` (all changes left unstaged for manual Project Owner commit)  
**Target Production Project:** `hwdrypkvszwrcraujctw` (`ap-south-1`, PostgreSQL `17.11`)  
**Parity Target (Staging):** `ubqgvhcfmrvnmrbllcom` (`ap-southeast-1`, PostgreSQL `17.11`)  
**Final Verdict:** **COMPLETED & PRODUCTION VERIFIED (`#01`–`#56` in sync across Local PG17, Staging `ubqgvhcfmrvnmrbllcom`, and Production `hwdrypkvszwrcraujctw`; `33 / 33` RLS public tables; `526 / 526` tests passing across all `33` `.test.mjs` suites)**

---

## 1. Executive Summary

Phase 15 is formally **CLOSED & PRODUCTION VERIFIED** across all engineering workstreams (`Milestones M1–M7` + Environment-Aware Quick-Demo Fix + Migration `#56` `SEC-17-02` + Governed Production Cutover `#01`–`#56` excluding `#39`):

1. **Environment-Aware Quick-Demo Persona Fix ([`src/lib/demo.ts`](../../../src/lib/demo.ts), [`src/routes/index.tsx`](../../../src/routes/index.tsx), [`src/routes/login.tsx`](../../../src/routes/login.tsx)):**
   - Implemented `resolveDemoEnvironment()`, `isStagingDemoEnvironment()`, and `getQuickDemoAccounts()` in [`src/lib/demo.ts`](../../../src/lib/demo.ts) so `.staging@terrabyte.app` personas are resolved **only** when targeting Staging (`ubqgvhcfmrvnmrbllcom`) or `VITE_APP_ENV` / `MODE === "staging"` without a Production URL.
   - Default runtime and Production (`hwdrypkvszwrcraujctw`, even if `appEnv === "staging"`) resolve strictly to the `3` canonical `@terrabyte.demo` accounts (`farmer.nagpur@terrabyte.demo`, `tech.nagpur@terrabyte.demo`, `admin.nagpur@terrabyte.demo`), verified cleanly in `TEST-15-06F` and kept aligned with [`reset_demo_data()`](../../../supabase/migrations/20261113000000_phase15_m7_catalog_admin_and_self_service.sql#L2169-L2176).
2. **Additive Hardening Migration `#56` ([`20261113120000_prod_cutover_security_parity.sql`](../../../supabase/migrations/20261113120000_prod_cutover_security_parity.sql)):**
   - Authoring SHA-256: `FB17C58D2D377E13BD356FE3FF316F49829AA52586B01862E5AC96E402AD7274` (`4817` bytes, pure 7-bit ASCII; Statement-0 PG17 preflight).
   - Closed `SEC-17-02`: executed `REVOKE ALL ON FUNCTION public.recalculate_technician_rating() FROM PUBLIC, anon, authenticated;` and asserted `33 / 33` `public.*` tables hold `relrowsecurity = TRUE`.
   - Historical migrations `#01`–`#55` remain unmodified (`TEST-15-06A`).
3. **Verified Restorable Pre-Cutover Production Backup & Non-Superuser Dry-Run (`hwdrypkvszwrcraujctw`):**
   - Pre-cutover audit (`scratch/prod-cutover/prod_pre_cutover_audit.json`): `30` historical migrations (`20260930000001`..`20261103110000`), `16` RLS-enabled `public` tables, `3` canonical `@terrabyte.demo` users in `auth.users`, and live operational records (`equipment: 3, profiles: 3, repair_requests: 1, service_centre_parts: 5, notifications: 30, technician_profiles: 1`).
   - Full `pg_dump` backup (`schemas: public, supabase_migrations, app_security`) captured via IPv4 pooler into `scratch/prod-cutover/backups/prod_pre_cutover_20261127084814.sql` (`333,130` bytes; SHA-256 `000A0FA684B1B47F3F8BC7492103ECB9C41307AFF64F998E3FFB6B79A23FE9CC`).
   - Verified `ON_ERROR_STOP=1` restore inside disposable `terrabyte_prod_backup_verify` confirming exact pre-cutover counts (`16` tables, `30` migrations), then completed a non-superuser `postgres` dry-run replay across all pending migrations (`#01..#56` excluding `#39` SQL) before mutating Production.
4. **Live Governed Production Cutover (`hwdrypkvszwrcraujctw`) & Staging Parity (`ubqgvhcfmrvnmrbllcom`):**
   - Applied all **`28` unapplied local migrations** (`#20`, `#27`, `#28`, `#31..#38`, `#40..#56`) sequentially in lexical order against `hwdrypkvszwrcraujctw`.
   - **Strictly excluded `#39`** (`20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql`) from SQL execution, inserting only its version ledger entry via `ON CONFLICT (version) DO NOTHING`.
   - Executed `NOTIFY pgrst, 'reload schema'`, verified `59` Production `schema_migrations` rows (`cliMigrationListExit = 0`), synced `#56` onto Staging (`87` `schema_migrations` rows; `cliMigrationListExit = 0`), and verified `33 / 33` RLS tables, `#03` ACLs, `ADR-010` (`0` catalog rows), `BLK-B04`, `SEC-17-02`, exact `3` `@terrabyte.demo` `auth.users`, and read-only PostgREST RPC probes.

---

## 2. Production Pre-Cutover Backup & Dry-Run Evidence

| Metric | Verified Value |
|---|---|
| **Pre-Cutover Backup File** | `scratch/prod-cutover/backups/prod_pre_cutover_20261127084814.sql` |
| **Backup Size / SHA-256** | `333,130` bytes / `000A0FA684B1B47F3F8BC7492103ECB9C41307AFF64F998E3FFB6B79A23FE9CC` |
| **Disposable Restore Container** | `terrabyte_prod_backup_verify` (destroyed after verification) |
| **Restored Pre-Cutover Parity** | `16` public tables, `30` `schema_migrations`, `equipment: 3`, `profiles: 3`, `repair_requests: 1`, `service_centre_parts: 5`, `notifications: 30`, `technician_profiles: 1` |
| **Cloned Dry-Run Post Counts** | `33` public tables (`33 / 33` RLS), `59` `schema_migrations`, `3` `auth.users`, `equipment: 3`, `profiles: 3`, `repair_requests: 1`, `service_centre_parts: 5` |

---

## 3. Applied Migration Ledger & `#39` Exclusion Proof (`hwdrypkvszwrcraujctw`)

Recorded in `scratch/prod-cutover/prod_cutover_summary.json` (`59` total rows in Production `supabase_migrations.schema_migrations` = `3` historical remote entries [`20261102100000`, `20261103100000`, `20261103110000`] + all `56` local versions `#01..#56`):

| Range / Classification | Count | Handling on `hwdrypkvszwrcraujctw` |
|---|---|---|
| Already in Production Ledger (`#01..#19`, `#21..#26`, `#29`, `#30`) | `27` | Verified present; SQL execution skipped |
| Unapplied Catch-Up & Core (`#20`, `#27`, `#28`, `#31..#38`) | `11` | Executed SQL sequentially + recorded in `schema_migrations` (`45ms`–`120ms` each) |
| **Staging-Only (`#39` `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql`)** | **`1`** | **SQL EXCLUDED VERBATIM (`sqlExecuted: false`)**; `version`/`name` recorded `ON CONFLICT (version) DO NOTHING` only for CLI parity |
| Phase 13–14 Batch (`#40..#46`: `20261106160000` .. `20261109000000`) | `7` | Executed SQL sequentially + recorded in `schema_migrations` (`45ms`–`180ms` each) |
| Phase 15 M1–M7 (`#47..#55`: `20261110000000` .. `20261113000000`) | `9` | Executed SQL sequentially + recorded in `schema_migrations` (`64ms`–`177ms` each) |
| Phase 15 Closure Hardening (`#56`: `20261113120000_prod_cutover_security_parity.sql`) | `1` | Executed SQL (`55ms`) + recorded in `schema_migrations` |

### Immutable Phase 15 Migration Checksums (`#47`–`#56`)
- `#47` `20261110000000_phase15_m1_hours_lifecycle_auth.sql`: `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`
- `#48` `20261110120000_phase15_m1_high01_facility_owner_deletion.sql`: `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146`
- `#49` `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`: `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23`
- `#50` `20261111000000_phase15_m1_med_cleanup.sql`: `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62`
- `#51` `20261111120000_phase15_m2_preventive_intelligence.sql`: `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57`
- `#52` `20261111180000_phase15_m3_preventive_packages.sql`: `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0`
- `#53` `20261112000000_phase15_m4_checklists_and_read_cache.sql`: `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142`
- `#54` `20261112120000_phase15_m5_offline_mutation_sync.sql`: `197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606`
- `#55` `20261113000000_phase15_m7_catalog_admin_and_self_service.sql`: `E75BC6E57324411B37A783F9DEA5A07AB2FB17D25E17DC03155B784431AD1BED`
- `#56` `20261113120000_prod_cutover_security_parity.sql`: `FB17C58D2D377E13BD356FE3FF316F49829AA52586B01862E5AC96E402AD7274`

---

## 4. Post-Cutover Security, RLS & Parity Matrix (`hwdrypkvszwrcraujctw`)

| Audit Dimension | Production (`hwdrypkvszwrcraujctw`) Result | Staging (`ubqgvhcfmrvnmrbllcom`) Parity |
|---|---|---|
| **Public Tables & RLS** | **`33 / 33`** `public` tables (`rowsecurity = true`, `>= 1` policy each) | **`33 / 33`** |
| **Phase 15 `#03` ACL Overrides** | **`10 / 10`** tables grant `authenticated: SELECT` only (`0` anon/PUBLIC/service_role DML) | **`10 / 10`** |
| **`BLK-B04` Auth Trigger** | `on_auth_user_created` (`'O'`) -> `handle_new_user()` (`owner = postgres`, `prosecdef = true`, `search_path = ""`) | Verified |
| **`SEC-17-02` Rating Helper** | `recalculate_technician_rating()` (`owner = postgres`, `search_path = ""`, `anon_exec = false`, `auth_exec = false`, `public_exec = false`) | Verified (`#56` synced -> `87` ledger rows) |
| **`ADR-010` Seeded Catalogs** | **`0` active / `0` total** across rules, crop advisories, packages, checklist templates | **`0` active / `0` total** |
| **`auth.users` Hygiene** | **Exact 3 `@terrabyte.demo` accounts** (`farmer.nagpur@terrabyte.demo`, `tech.nagpur@terrabyte.demo`, `admin.nagpur@terrabyte.demo`; `0` `.staging@terrabyte.app` users) | Clean Staging `.app` set isolated |
| **Preserved Operational Rows** | `equipment: 3, profiles: 3, repair_requests: 1, service_centre_parts: 5` (`0` data loss) | Canonical `reset_demo_data()` baseline |
| **HTTPS PostgREST Probes (`anon`)** | `preventive_service_packages`, `admin_list_farmers`, `get_session_profile`, `delete_farmer_equipment`, `book_preventive_service_package`, `replay_offline_checklist_item` all fail-closed **`42501`** (`0` `PGRST202`) | Verified `42501` |
| **CLI `supabase migration list`** | `cliMigrationListExit = 0` (`59` ledger rows; `0` unapplied local migrations) | `cliMigrationListExit = 0` (`87` ledger rows) |

---

## 5. Local Verification Gates (`#01`–`#56`) & Build Metrics

- **3-Topology PG17 Full Test Suite (`scratch/prod-cutover/run_local_56_gate.mjs`):**
  - **Topology A** (fresh `#01..#56` as `supabase_admin`): **`526 / 526` PASS (`0` failed, `0` skipped)** across **`33`** `.test.mjs` suites.
  - **Topology B** (fresh `#01..#56` as non-superuser `postgres` on `clean_pg`): **`526 / 526` PASS (`0` failed, `0` skipped)** across **`33`** `.test.mjs` suites.
  - **Topology C2** (`#01..#55 -> #56` upgrade): **`526 / 526` PASS (`0` failed, `0` skipped)** across **`33`** `.test.mjs` suites.
  - Temporary containers `terrabyte_prod_gate_a`, `terrabyte_prod_gate_b`, `terrabyte_prod_gate_c2`, and `terrabyte_prod_backup_verify` all destroyed cleanly (`0` leftover cutover/gate containers; local baseline `54422` healthy).
- **ESLint, TypeScript & Vite 8 + Nitro Builds:**
  - `npx eslint` (`src/lib/demo.ts`, `src/routes/login.tsx`, `tests/phase-15-hours-and-rls.test.mjs`, `tests/phase-15-reconciliation-and-gate-s1.test.mjs`, plus `src/routes/index.tsx`): **0 errors, 0 warnings** (`index.tsx:88` keeps its pre-existing `as any` route search cast).
  - `npx tsc --noEmit` (modified M7/cutover files): **0 new errors**.
  - `npm run build:staging`: **PASS** (`4.30s` client, `3.74s` SSR, `1.38s` Nitro).
  - `npm run build:production`: **PASS** (`3.95s` client, `3.26s` SSR, `1.35s` Nitro).

---

## 6. Post-Deploy Production Manual Smoke Checklist (`hwdrypkvszwrcraujctw`)

After deploying `npm run build:production` to the Vercel Production deployment:

1. **Public Entry & Quick-Demo Personas (`/`, `/login`):**
   - Click **Farmer**, **Technician**, and **Service Centre** quick-demo buttons and confirm authentication resolves to `@terrabyte.demo` (`farmer.nagpur@terrabyte.demo`, `tech.nagpur@terrabyte.demo`, `admin.nagpur@terrabyte.demo`) — never `*.staging@terrabyte.app`.
2. **Demo Hygiene & Visibility (`M7-D3`):**
   - Confirm zero `<DemoTag />` (`"Demo data"`) badges or `"Assistive · Demo engine"` copy appear; confirm **Reset Demo** appears strictly for the `3` designated `@terrabyte.demo` accounts and restores cleanly (`reset_demo_data()`).
3. **End-to-End Portal Smoke Across Newly Promoted Features:**
   - **Farmer (`/farmer/equipment/$id`):** Log integer meter hours (`record_equipment_hours`), verify empty preventive catalog states (`ADR-010`), test external maintenance log create -> edit -> delete, and test clean vs. active-repair **Remove Machine** behavior.
   - **Technician (`/technician/job/$id`, `/profile`):** Verify `'REQUESTED'` pre-acceptance lock, post-acceptance digital checklist toggle & offline outbox queue/replay, and workshop `bio`/`brands`/`skills` self-editing.
   - **Service Centre (`/admin`, `/admin/farmers`, `/admin/catalog`, `/admin/facilities`):** Verify searchable `/admin/farmers` directory, `/admin/catalog` rule/package governance, equal-hour inline block in `HourGovernancePanel`, and bay reservation capacity views.
