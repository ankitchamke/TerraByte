# TerraByte Phase 15 — Milestone M7 Implementation & Staging Rollout Report

**Report ID:** `PHASE15_M7_IMPLEMENTATION_REPORT`  
**Date:** `2026-11-27`  
**Branch / Working Tree:** `phase-15` (no Git commit/push/merge actions executed by agent)  
**Approved Decisions Executed:** `M7-D1` (`Option 1A` — Staging `ubqgvhcfmrvnmrbllcom` first; Production `hwdrypkvszwrcraujctw` air-gapped until Phase 17), `M7-D2` (`Option 2A` — clean hard delete vs. `archived_at` soft archival when history exists; `ACTIVE_REPAIR_EXISTS` lock), `M7-D3` (`Option 3A` — remove all visible `<DemoTag />` badges & `"Assistive · Demo engine"` text while keeping `reset_demo_data()` hidden except for designated demo accounts)  
**Target Staging Project:** `ubqgvhcfmrvnmrbllcom` (**Reconciled at `#55`; `86` ledger rows; `33 / 33` RLS public tables; `cliMigrationListExit = 0`**)  
**Production Isolation:** `hwdrypkvszwrcraujctw` (**100% UNTOUCHED / AIR-GAPPED — Exclusive to Phase 17**)  
**Final Gate Verdict:** **PASS (`525 / 525` tests passing across `33` `.test.mjs` suites on isolated PG17 Topologies `A`, `B`, and `C2`; `0` failures, `0` skipped)**

---

## 1. Executive Summary

Phase 15 **Milestone M7 (Equipment Removal, Admin Farmers & Catalog Manager, User-Owned Data Completeness & Rollout)** is complete across migration `#55` authoring & 4-topology Task 2 certification ([`PHASE15_M7_TASK2_VERIFICATION_REPORT.md`](./PHASE15_M7_TASK2_VERIFICATION_REPORT.md)), Task 3 permanent automated test suites, Task 4 frontend/service/EN-HI-MR UI deliverables, and live remote Staging (`ubqgvhcfmrvnmrbllcom`) `#55` rollout:

1. **Forward Migration `#55` (`20261113000000_phase15_m7_catalog_admin_and_self_service.sql`) & `33 / 33` Table Invariant:**
   - Added **0 new public tables** (`33 / 33` RLS-protected public tables and `#03 pg_default_acl` preserved).
   - Added nullable `public.equipment.archived_at TIMESTAMPTZ DEFAULT NULL` (plus filtered `idx_equipment_farmer_active`) and `public.technician_profiles.bio TEXT DEFAULT NULL` (`char_length <= 500` check).
   - Delivered `15` Postgres-owned (`OWNER TO postgres`, `SET search_path = ''`, `PUBLIC`/`anon` revoked) routines: forward-updated `guard_equipment_mutation()` & `guard_external_maintenance_logs_mutation()`, `evaluate_equipment_maintenance_alerts()`, `delete_farmer_equipment()`, `amend_farmer_external_maintenance()`, `delete_farmer_external_maintenance()`, `update_technician_self_profile()`, `admin_list_farmers()`, `admin_get_farmer_detail()` (zero reads against `public.profile_auth_secrets`), `admin_save_preventive_rule()`, `admin_save_vidarbha_advisory()`, `admin_save_preventive_package()`, `admin_save_checklist_template()`, `admin_delete_catalog_item()` (`CATALOG_ITEM_REFERENCED` fail-closed guard), and `reset_demo_data()` (`archived_at = NULL` reset parity).
2. **Farmer Self-Service, Service Centre Admin Consoles, Technician Profile & UX Cleanup (`M7-D2=2A`, `M7-D3=3A`):**
   - **Farmer Equipment Removal & External Log Self-Service ([`src/routes/farmer/equipment/$id.tsx`](../../../src/routes/farmer/equipment/$id.tsx), [`equipment.ts`](../../../src/lib/services/equipment.ts), [`preventive-maintenance.ts`](../../../src/lib/services/preventive-maintenance.ts), [`phase15.ts`](../../../src/lib/i18n/phase15.ts)):** Added **Remove Machine** `<AlertDialog />` (blocking active repairs, hard-deleting clean machines, soft-archiving machines with `service_history` while excluding `archived_at IS NOT NULL` from active fleet reads) plus inline **Edit** / **Delete** controls on `'FARMER_REPORTED_UNVERIFIED'` external maintenance rows with complete EN/HI/MR (`Devanagari`) localization.
   - **Admin Farmers Directory ([`src/routes/admin/farmers.tsx`](../../../src/routes/admin/farmers.tsx), [`admin-farmers.ts`](../../../src/lib/services/admin-farmers.ts)):** Searchable registered-farmer directory + detail modal displaying phone, village, equipment fleet, repair requests, and `INV-TB-*` history strictly through `admin_list_farmers` / `admin_get_farmer_detail` (`0` mock fixtures, `0` secret disclosure).
   - **Admin Catalog Manager ([`src/routes/admin/catalog.tsx`](../../../src/routes/admin/catalog.tsx), [`admin-catalog.ts`](../../../src/lib/services/admin-catalog.ts)):** 4-tab Admin workbench (**Rules**, **Vidarbha Advisories**, **Packages**, **Checklist Templates**) enforcing `ADR-010` citation/verification checks and safe deactivation vs. referenced delete protection.
   - **Hour Moderation Guard ([`src/components/admin/hour-governance-panel.tsx`](../../../src/components/admin/hour-governance-panel.tsx)):** Disabled moderation submit whenever `parsedHours === selectedMachine.operating_hours` and rendered inline guidance (`reason >= 15` chars + `METER_REPLACEMENT` evidence hints) before RPC round-trip.
   - **Technician Self-Profile & Mock/Demo Cleanup ([`profile.tsx`](../../../src/routes/profile.tsx), [`profile.ts`](../../../src/lib/services/profile.ts), [`technician/index.tsx`](../../../src/routes/technician/index.tsx), [`tb.tsx`](../../../src/components/tb.tsx), [`repair-parts.tsx`](../../../src/components/repair-parts.tsx), [`parts-pickup-card.tsx`](../../../src/components/parts-pickup-card.tsx), [`parts-desk.tsx`](../../../src/routes/admin/parts-desk.tsx)):** Enabled technician `workshop_name`/`phone`/`bio`/`brands`/`skills` self-editing via `update_technician_self_profile()`, removed all `<DemoTag />` components and usages (`M7-D3=3A`), replaced `"Assistive · Demo engine"` with `"Assistive AI Assessment"`, eliminated `tb.repairs` / `tb.serviceCentreParts` mock fallbacks from parts UI paths, and restricted demo reset affordances via `isDesignatedDemoAccount(email)`.
3. **Isolated PG17 Certification & Live Staging Rollout (`ubqgvhcfmrvnmrbllcom`):**
   - **Clean 3-Topology PG17 Gate:** **`525 / 525` tests PASS (`0` failed, `0` skipped)** across all **`33`** `.test.mjs` suites on Topologies **A** (fresh `#01..#55` as `supabase_admin`), **B** (fresh `#01..#55` as non-superuser `postgres`), and **C2** (`#01..#54 -> #55` upgrade).
   - **Staging Rollout:** Captured and disposable-PG17-restore-verified `staging_pre_m7_20261127072226.sql` (`1,717,870` bytes; SHA-256 `E4F7AFD9E95C8FCF9627064D2D7B741914708B309C2CAE0E0CE95324BE6E622C`), applied `#55` (`455ms`), synced `86` `schema_migrations` rows (`cliMigrationListExit = 0`), verified `33 / 33` RLS tables, `15 / 15` M7 routines, `ADR-010` (`0` active/total catalog rows), PostgREST HTTPS probes (`42501`, zero `PGRST202`), rollback SQL smoke probes, and `reset_demo_data()` baseline restoration.

---

## 2. Decision Traceability Matrix

| ID | Approved Option | Verified Implementation |
|---|---|---|
| **`M7-D1`** | `Option 1A` (Staging `#55` rollout first; Production air-gapped until Phase 17) | Applied `#55` to Staging `ubqgvhcfmrvnmrbllcom` (`86` ledger rows, `cliMigrationListExit = 0`). Zero queries or mutations against Production `hwdrypkvszwrcraujctw`. |
| **`M7-D2`** | `Option 2A` (Hard delete when clean; soft-archive via `archived_at` when history exists; block active repairs) | Implemented in `delete_farmer_equipment()` + `equipment.archived_at` + `.is("archived_at", null)` fleet filter + `TEST-15-07A` PG17 verification. |
| **`M7-D3`** | `Option 3A` (Remove visible `<DemoTag />` badges & demo engine copy while keeping `reset_demo_data()` for designated demo personas) | Removed `DemoTag` from `tb.tsx`, `farmer/index.tsx`, `technician/index.tsx`, `admin/index.tsx`, `admin/facilities.tsx`, `admin/parts-desk.tsx`, `parts-pickup-card.tsx`; changed `"Assistive · Demo engine"` -> `"Assistive AI Assessment"` (`repair-parts.tsx`); preserved `isDesignatedDemoAccount(email)` gating; asserted in `TEST-15-07F`. |

---

## 3. Immutable Migration Checksums (`#47`–`#55`)

Verified intact via `scratch/phase-15/m7-verify/validate_migration_55.mjs` and `TEST-15-06A`:

| # | Migration File | Verified SHA-256 |
|---|---|---|
| `#47` | `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` |
| `#48` | `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` |
| `#49` | `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` |
| `#50` | `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` |
| `#51` | `supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` |
| `#52` | `supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` |
| `#53` | `supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql` | `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142` |
| `#54` | `supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql` | `197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606` |
| `#55` | `supabase/migrations/20261113000000_phase15_m7_catalog_admin_and_self_service.sql` | `E75BC6E57324411B37A783F9DEA5A07AB2FB17D25E17DC03155B784431AD1BED` |

---

## 4. Verification Summary (PG17 Multi-Topology, Lint/Types, Builds & Live Staging)

### 4.1 Isolated PG17 Test Matrix (`scratch/phase-15/m7-verify/run_task3_gate.mjs` -> `task3_gate_summary.json`)
All three disposable PG17 containers passed across all **`33`** `.test.mjs` suites (`TEST-15-01F`, `TEST-15-06A`, and new `tests/phase-15-m7-catalog-and-self-service.test.mjs` `TEST-15-07A..07F`) and were destroyed cleanly afterward:

| Topology | Description | Result |
|---|---|---|
| **Topology A** | Fresh clean install `#01..#55` (`supabase_admin`) | **`525 / 525` PASS** (`0` fail, `0` skipped) |
| **Topology B** | Fresh non-superuser `postgres` install `#01..#55` | **`525 / 525` PASS** (`0` fail, `0` skipped) |
| **Topology C2** | Upgrade install `#01..#54 -> #55` | **`525 / 525` PASS** (`0` fail, `0` skipped) |

### 4.2 Static Validator, ESLint, TypeScript & Vite Builds
- **`node scratch/phase-15/m7-verify/validate_migration_55.mjs`**: **PASS** (`#47`–`#54` hashes intact; `#55` 7-bit ASCII `2495` lines / `101653` bytes / `34` `$$` tags; `15` routines `OWNER TO postgres`, `search_path=""`, least-privilege grants).
- **`npx eslint` (all M7 source, route, component, service, i18n, and test files)**: **PASS** (`0` errors, `0` warnings).
- **`npx tsc --noEmit` (M7 deliverables)**: **0 M7 errors** (`M7_TSC_ERRORS=0`; untouched legacy pre-existing files outside M7 scope were left undisturbed).
- **`npm run build:staging`**: **PASS** (`3.28s` client, `2.90s` SSR, `1.11s` Nitro `.vercel/output/nitro.json`, `0` errors).
- **`npm run build:production`**: **PASS** (`3.10s` client, `2.53s` SSR, `1.02s` Nitro `.vercel/output/nitro.json`, `0` errors).

### 4.3 Live Remote Staging Evidence (`ubqgvhcfmrvnmrbllcom` — `scratch/phase-15/m7-verify/staging_m7_summary.json`)
- **Pre-M7 Backup & Restore Verification:** `scratch/phase-15/m7-verify/backups/staging_pre_m7_20261127072226.sql` (`1,717,870` bytes; SHA-256 `E4F7AFD9E95C8FCF9627064D2D7B741914708B309C2CAE0E0CE95324BE6E622C`), restored cleanly on disposable PG17 (`33 / 33` tables; temporary container destroyed).
- **Schema & CLI Ledger Parity:** `#55` applied in `455ms`; `schema_migrations` = **`86`** rows (`31` preserved historical `20261105*` + `55` cumulative `#01..#55`); `npx supabase migration list --db-url` exited **`0`** (`cliMigrationListExit: 0`).
- **Dynamic Security & `ADR-010` State:** `33 / 33` `public.*` tables enforce RLS; `15 / 15` M7 routines owned by `postgres` with `search_path=""` and `anon`/`PUBLIC` revoked; all `4` M2/M3/M4 catalogs hold `0` active and `0` total unverified rows (`ADR-010`).
- **PostgREST Cache & Rollback Functional Smoke + Baseline Restore:** All `7` probed M7 PostgREST RPC endpoints (`delete_farmer_equipment`, `amend_farmer_external_maintenance`, `delete_farmer_external_maintenance`, `update_technician_self_profile`, `admin_list_farmers`, `admin_get_farmer_detail`, `admin_delete_catalog_item`) returned fail-closed `"42501"` as `anon` (zero `PGRST202`); rollback SQL smoke probes passed across farmer, technician, and admin roles; `reset_demo_data()` restored Staging cleanly (`auth_users: 6, profiles: 6, equipment: 3, repair_requests: 0, service_history: 0, service_centre_parts: 5, notifications: 1, schema_migrations: 86, public_tables: 33`).

---

## 5. Updated Phase 17 Production Cutover Manifest (`NOT EXECUTED — EXCLUSIVE TO PHASE 17`)

> [!CAUTION]
> **STATUS: PREPARED MANIFEST ONLY — NOT EXECUTED.**  
> Production (`hwdrypkvszwrcraujctw`) remains 100% air-gapped and untouched through Phase 15 M7, Gate S1 Preview UI QA, and Phase 16 redesign. Execute strictly under Phase 17 Workstream D after `M2-QA-01..04` and the 13-point Independent Final Security Audit (`SEC-17-01..13`).

1. **Mandatory Pre-Cutover Gates on `hwdrypkvszwrcraujctw`:**
   - Capture and disposable-PG17-restore-verify a fresh logical `pg_dump` backup + SHA-256 checksum prior to DDL execution.
   - Run read-only live `schema_migrations`, role-ownership, `BLK-B04` (`on_auth_user_created`), and staging-UUID hygiene checks (`SEC-17-13`).
2. **Ordered Migration Inventory (`55` Tracked Files on Disk):**
   - **Baseline `#01`–`#38` (`20260930000001` .. `20261104130000`):** Apply missing forward deltas verified against pre-cutover ledger inspection (`#34` `20261103120000` immutable; any `search_path` tightening delivered strictly forward in Workstream B).
   - **EXCLUDED VERBATIM (STAGING-ONLY — `SEC-17-13`):** `#39` `supabase/migrations/20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` **MUST NOT BE APPLIED TO PRODUCTION**.
   - **Batch A (`#40`–`#46` — Phase 13–14, `7` Files):** `20261106160000` through `20261109000000`.
   - **Batch B (`#47`–`#55` — Phase 15 M1–M7, `9` Files):** `20261110000000`, `20261110120000`, `20261110180000`, `20261111000000`, `20261111120000`, `20261111180000`, `20261112000000`, `20261112120000`, and `20261113000000`.
   - **Optional Phase 17 Security Audit Forward Migration (`SEC-17-02`):** Explicitly revoke unnecessary `PUBLIC`/`anon` `EXECUTE` on `public.recalculate_technician_rating()` trigger function and any pre-Phase-14 `SECURITY DEFINER` exceptions via new forward DDL only.

---

## 6. Gate S1 Staging Preview Manual QA Checklist (`ubqgvhcfmrvnmrbllcom`)

Verify these M7 user flows after deploying `npm run build:staging` to Vercel Preview before initiating Phase 16 UI/UX redesign:

1. **Zero Demo Badges (`M7-D3`):** Log in across Farmer, Technician, and Service Centre portals and confirm zero `"Demo data"` badges or `"Assistive · Demo engine"` text appear, while `Reset Demo` remains hidden for non-demo real user accounts.
2. **Farmer Fleet Removal (`M7-D2`, `/farmer/equipment/$id`):**
   - Create a temporary clean tractor -> click **Remove Machine** -> confirm hard deletion (`DELETED`) removes it cleanly from `/farmer/equipment`.
   - Test removal on an equipment row with an active repair -> confirm `ACTIVE_REPAIR_EXISTS` blocks removal cleanly; on a machine with completed `service_history`, confirm archival (`ARCHIVED`) hides it from `/farmer/equipment` while preserving `INV-TB-*` records.
3. **Farmer External Maintenance Self-Service (`/farmer/equipment/$id`):** Log an unverified external service entry -> edit work summary/meter -> confirm `"HISTORICAL_CONFLICT_RETAINED"` protection on back-dated logs -> delete log and verify alerts recalculate cleanly.
4. **Admin Farmers Directory (`/admin/farmers`):** Search registered farmers, open detail modal, verify phone/village, active + archived fleet counts, repair history, and `INV-TB-*` history match Postgres truth (`0` errors).
5. **Admin Catalog Manager (`/admin/catalog`):** Author a draft rule (verify active toggle blocks without verified `source_reference >= 5` chars), activate with citation, link rule into a Preventive Package & Checklist Template, test delete protection (`CATALOG_ITEM_REFERENCED`) once referenced, then clean up Staging catalogs back to `0` (`ADR-010`) or invoke `reset_demo_data()` via demo account.
6. **Admin Hour Moderation UX (`HourGovernancePanel`):** Select any machine with `N` hours, keep `New Operating Hours = N`, confirm **Apply Moderation** stays disabled with inline guidance until `hours !== N` (`reason >= 15` chars).
7. **Technician Self-Profile (`/profile`, `/technician`):** Edit `workshop_name`, `phone`, `bio`, `brands`, and `skills` via **Save Workshop Profile**; reload `/profile` and confirm persistence without touching KYC or rating governance badges.
