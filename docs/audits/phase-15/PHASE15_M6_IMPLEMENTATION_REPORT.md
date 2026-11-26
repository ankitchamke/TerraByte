# TerraByte Phase 15 — Milestone M6 & Gate S1 DB Reconciliation Report

**Report ID:** `PHASE15_M6_IMPLEMENTATION_REPORT`  
**Date:** `2026-11-26`  
**Branch / Working Tree:** `phase-15` (no Git commit/push actions taken by agent)  
**Approved Decisions Executed:** `M6-D1` (`Option 1A`), `M6-D2` (`Option 2A`), `M6-D3` (`Option 3A`), `ADR-009` (Staging DB Reconciliation + Gate S1 DB Verification), `ADR-010` (`0` active catalog rows)  
**Target Staging Project:** `ubqgvhcfmrvnmrbllcom` (**Reconciled at `#54`; `85` ledger rows; `33 / 33` RLS public tables**)  
**Production Isolation:** `hwdrypkvszwrcraujctw` (**100% UNTOUCHED / AIR-GAPPED — Exclusive to Phase 17**)  
**Final Gate Verdict:** **PASS (`518 / 518` tests passing across `32` `.test.mjs` suites; `0` failures, `0` skipped)**

---

## 1. Executive Summary

Phase 15 **Milestone M6 (Environment Reconciliation, Gate S1 Staging DB Verification & Phase 15 Closure)** is complete across Task 1 (read-only audit + restorable backup + Drift-Clone D), Task 2 (live Staging reconciliation on `ubqgvhcfmrvnmrbllcom`), Task 3 (`M6-D2=2A` drift-fallback removal + permanent `TEST-15-06A..06E` suite + `518 / 518` clean PG17 gate + clean builds), and Task 4 (Phase 15 closure archive & `.planning/` synchronization):

1. **Staging Database Reconciliation (`ubqgvhcfmrvnmrbllcom` — Task 2):**
   - Verified `pg_dump` backup `scratch/phase-15/m6-verify/backups/staging_pre_m6_20261126075014.sql` (`450,933` bytes; SHA-256 `B62926BF2EE9A322A0CB0A59F20FD28AD367BCD2BA4465E177DE049E4C6BDC4A`) before any remote DDL.
   - Sequentially applied **Batch A (`#40`–`#46`, Phase 13–14 catch-up, `7` files)** and **Batch B (`#47`–`#54`, Phase 15 M1–M5, `8` files)** directly against `STAGING_DB_URL` (`postgres`, PostgreSQL `17.11`), reconciled `supabase_migrations.schema_migrations` (`85` total rows = `31` historical `20261105*` Phase 12 rows + all `54` local versions `#01..#54`), and confirmed `npx supabase migration list --db-url` exits `0` with `0` unapplied local migrations.
   - Reloaded PostgREST schema (`NOTIFY pgrst, 'reload schema'`), verified `33 / 33` `public.*` tables (`rowsecurity = true`, `>= 1` policy each), confirmed `0` non-`SELECT` grants on all `10` Phase 15 tables (`#03 pg_default_acl` override), verified `BLK-B04` (`on_auth_user_created` active -> `handle_new_user()` + all `16` audited Phase 13–15 routines owned by `postgres`, `SECURITY DEFINER`, `search_path=""`), verified `ADR-010` (`0` active & `0` total rows in all `4` M2/M3/M4 catalogs), ran non-destructive PostgREST + M1–M5 RPC smoke probes, and restored the canonical Staging baseline via `reset_demo_data()`.
2. **Code Drift Remediation & Permanent Gate Suite (`M6-D2=2A` & `M6-D3=3A` — Task 3):**
   - Removed the synthetic `4`-bay `isMigrationPending()` fallback in [`src/lib/services/facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts) so facility capacity & bay failures surface explicitly via `handleFacilityError()` (`M6-D2` `Option 2A`), while leaving [`src/components/prototype-status-card.tsx`](../../../src/components/prototype-status-card.tsx) copy unchanged through M6 & Gate S1 (`M6-D3` `Option 3A`).
   - Authored permanent [`tests/phase-15-reconciliation-and-gate-s1.test.mjs`](../../../tests/phase-15-reconciliation-and-gate-s1.test.mjs) (`TEST-15-06A..06E`) and fixed latent `t.after()` role/GUC teardown guards in [`tests/phase-15-checklists-and-sw.test.mjs`](../../../tests/phase-15-checklists-and-sw.test.mjs) and [`tests/phase-15-offline-sync.test.mjs`](../../../tests/phase-15-offline-sync.test.mjs) (zero test assertions altered or relaxed).
3. **Isolated PG17 & Build Certification:**
   - Full `npm test` on clean isolated PG17 (`terrabyte_m6_gate_a`, destroyed cleanly afterward): **`518 / 518 PASS`** across all **`32`** tracked `.test.mjs` files (`0` fail, `0` skipped, `durationMs: 9605.0315`).
   - Clean `npm run build:staging` (`3.69s` client / `3.02s` SSR / `1.42s` Nitro) and `npm run build:production` (`3.82s` client / `2.85s` SSR / `1.21s` Nitro) passed with `0` errors; `eslint` passed `0` errors / `0` warnings; `tsc --noEmit` reported `0` errors across M6 modified/new files.

---

## 2. Decision & Governance Traceability Matrix

| ID | Policy / Decision | Verified Outcome |
|---|---|---|
| **`M6-D1`** | `Option 1A` (Read-only audit, backup, Drift-Clone D, single cumulative Staging push) | Executed across [`PHASE15_M6_TASK1_PREFLIGHT_REPORT.md`](./PHASE15_M6_TASK1_PREFLIGHT_REPORT.md) + live `ubqgvhcfmrvnmrbllcom` push (`#40`–`#54`) & ledger reconciliation (`85` rows; `cliMigrationListExit = 0`). |
| **`M6-D2`** | `Option 2A` (`ADR-010` inactive catalogs + remove `4`-bay synthetic drift mask) | Verified `0` active/total rows across `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates` on Staging & clean PG17; removed `isMigrationPending()` & fake `4`-bay fallbacks in [`facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts). |
| **`M6-D3`** | `Option 3A` (Preserve `PrototypeStatusCard` copy through M6 / Gate S1) | [`prototype-status-card.tsx`](../../../src/components/prototype-status-card.tsx) untouched (`"Verified preventive rule & package catalog + technician offline sync (staging)"`, `~60%`); asserted in `TEST-15-06A`. |
| **`ADR-009`** | DB-Before-Deploy & Single Cumulative Staging Rollout (`ubqgvhcfmrvnmrbllcom`) | Backup verified -> read-only audit -> recovery plan -> `#40`–`#54` applied cleanly -> dynamic `33`-table RLS & smoke verified -> ready for `build:staging` Preview UI audit (`§6`). |
| **`ADR-010`** | Inactive-by-default catalogs + immutable history (`#47`–`#54`) + Prod lock | All 8 Phase 15 migrations `#47`–`#54` unchanged byte-for-byte (`§4.1`); unverified catalog activation rejected `23514` (`TEST-15-06C`); `recalculate_technician_rating()` trigger default grant noted cleanly for Phase 17 `SEC-17-02` forward hardening. |
| **`BLK-B04`** | Hosted `auth.users` trigger & Phase 13 routine ownership | Verified live on Staging (`on_auth_user_created` active `'O'` -> `handle_new_user()` owned by `postgres`, `search_path=""`; all `16` Phase 13–15 routines owned by `postgres`). |

---

## 3. Live Staging Reconciliation Evidence (`ubqgvhcfmrvnmrbllcom`)

Recorded in `scratch/phase-15/m6-verify/task2_staging_push_summary.json` (exit code `0`):

- **Pre-Push Logical Backup & Recovery Plan:** `scratch/phase-15/m6-verify/backups/staging_pre_m6_20261126075014.sql` (`450,933` bytes; SHA-256 `B62926BF2EE9A322A0CB0A59F20FD28AD367BCD2BA4465E177DE049E4C6BDC4A`; 1:1 clean PG17 restore verified in Task 1).
- **Schema & Ledger Parity (`#01`–`#54`):**
  - `totalLedgerRows: 85` (`31` preserved `20261105*` historical Staging rows + all `54` local migration versions `#01..#54`).
  - `localVersionsAllRecorded: true`; `cliMigrationListExit: 0`.
- **Dynamic `33`-Table RLS & `#03` ACL Parity:**
  - `publicTables33: true` (`33 / 33` `public.*` tables with `rowsecurity = true` and `>= 1` RLS policy).
  - `phase15AclOverrides10: true` (`authenticated: SELECT` only on all `10` Phase 15 tables; `PUBLIC`, `anon`, `service_role` hold `0` privileges).
  - `blkB04AndRoutineParity: 16` (`16 / 16` Phase 13–15 audited routines owned by `postgres`, `SECURITY DEFINER`, `search_path=""`; `15 / 15` non-trigger RPCs revoke `PUBLIC`/`anon` `EXECUTE`; trigger function `recalculate_technician_rating()` retains PostgreSQL `#03` default grant and cannot be called directly over PostgREST, recorded for Phase 17 `SEC-17-02` forward `REVOKE` cleanup).
- **`ADR-010` Inactive Catalog Counts (Live Staging):**
  - `preventive_maintenance_rules`: `0` active / `0` total
  - `vidarbha_crop_advisories`: `0` active / `0` total
  - `preventive_service_packages`: `0` active / `0` total
  - `checklist_templates`: `0` active / `0` total
- **Non-Destructive Post-Push Staging Smoke & Baseline Restoration (`reset_demo_data()`):**
  - PostgREST HTTP + SQL checks (`preventive_service_packages` returns `0` rows as `authenticated` and `42501` as `anon`; `facility_bay_reservations` accessible under RLS; `replay_offline_checklist_item`, `replay_offline_repair_note`, and `get_repair_checklist` registered & fail-closed as `anon` `42501`; `evaluate_equipment_maintenance_alerts` returns `evaluated_machines: 1, active_alerts: 0`; `get_equipment_vidarbha_advisories` returns `[]`).
  - `reset_demo_data()` executed as `farmer.staging@terrabyte.app` (`00000000-0000-0000-0001-000000000001`) returned `success: true`, leaving exact baseline counts: `auth_users: 6, profiles: 6, equipment: 3, repair_requests: 0, service_history: 0, service_centre_parts: 5, notifications: 1, schema_migrations: 85, public_tables: 33`.

---

## 4. Code, Checksums, Builds & PG17 Verification Gate (Task 3)

### 4.1 Immutable Migration Checksums (`#47`–`#54`)
All 8 Phase 15 SQL migration files remain unchanged byte-for-byte:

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

### 4.2 Files Modified / Created in M6
- [`src/lib/services/facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts) *(Modified)*: Removed `isMigrationPending()` and fake `4`-bay capacity / `[]` fallback returns in `getFacilityCapacity()`, `getFacilityReservations()`, and `getFacilityPhysicalOccupancy()`; errors now delegate directly to `handleFacilityError()` (`M6-D2=2A`).
- [`tests/phase-15-reconciliation-and-gate-s1.test.mjs`](../../../tests/phase-15-reconciliation-and-gate-s1.test.mjs) *(New — `TEST-15-06A..06E`)*: Verifies 54-migration ledger integrity, `#47`–`#54` SHA-256 immutability, `supabase/config.toml` Production guard, `PrototypeStatusCard` M6-D3 copy, `facility-capacity.ts` fallback removal (`M6-D2`), live PG17 `BLK-B04` + `33`-table RLS + `#03` ACLs + `16`-routine parity, `ADR-010` `0`-row catalog & `23514` constraint guards, and M1–M5 smoke + `reset_demo_data()` baseline restoration.
- [`tests/phase-15-checklists-and-sw.test.mjs`](../../../tests/phase-15-checklists-and-sw.test.mjs) & [`tests/phase-15-offline-sync.test.mjs`](../../../tests/phase-15-offline-sync.test.mjs) *(Teardown Only)*: Added `SET LOCAL ROLE postgres;` (and `SET LOCAL terrabyte.repair_op = 'complete_repair';` in `TEST-15-04` `t.after()`) inside cleanup hooks so shared-DB suites never leak test fixtures (`T04-TR-250`) across execution schedules; zero assertions relaxed or altered.
- [`docs/audits/phase-15/PHASE15_M6_IMPLEMENTATION_PLAN.md`](./PHASE15_M6_IMPLEMENTATION_PLAN.md), [`PHASE15_M6_TASK1_PREFLIGHT_REPORT.md`](./PHASE15_M6_TASK1_PREFLIGHT_REPORT.md), and `PHASE15_M6_IMPLEMENTATION_REPORT.md` *(M6 Documentation)* + `.planning/{STATE,ROADMAP,TESTING,TRD,DECISIONS,PROJECT}.md` *(Task 4 Closure Sync)*.

### 4.3 Check & Build Results (`Task 3`)
- **`npx prettier --write` & `npx eslint`** on [`facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts), [`phase-15-reconciliation-and-gate-s1.test.mjs`](../../../tests/phase-15-reconciliation-and-gate-s1.test.mjs), [`phase-15-checklists-and-sw.test.mjs`](../../../tests/phase-15-checklists-and-sw.test.mjs), and [`phase-15-offline-sync.test.mjs`](../../../tests/phase-15-offline-sync.test.mjs): **0 errors, 0 warnings**.
- **`npx tsc --noEmit`**: **0 errors** in all M6 edited/new files (`facility-capacity.ts` and test files).
- **`npm run build:staging`**: **PASS** (`3.69s` client, `3.02s` SSR, `1.42s` Nitro `.vercel/output/nitro.json`).
- **`npm run build:production`**: **PASS** (`3.82s` client, `2.85s` SSR, `1.21s` Nitro `.vercel/output/nitro.json`).
- **Isolated Clean PG17 `npm test` (`scratch/phase-15/m6-verify/run_task3_local_pg17_gate.mjs` -> `task3_gate_summary.json`):**
  - **Exit Code:** `0`
  - **Totals:** **`518 / 518` tests passing (`0` failed, `0` skipped, `9605.03ms`)** across all **`32`** `.test.mjs` files (`0` `cleanup error` lines in `task3_gate_pg17_npm_test.log`).
  - **Teardown Proof:** `terrabyte_m6_gate_a` destroyed (`remainingM6Count: 0`); local baseline `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) verified `healthy`.

---

## 5. Prepared Phase 17 Production Cutover Manifest (`NOT EXECUTED — EXCLUSIVE TO PHASE 17`)

> [!CAUTION]
> **STATUS: PREPARED MANIFEST ONLY — NOT EXECUTED.**  
> Production (`hwdrypkvszwrcraujctw`) remains 100% air-gapped and untouched through Phase 15 M6, Gate S1, and Phase 16. Do **NOT** execute any item below until formal **Phase 17** Production Release authorization after Gate S1 UI QA, Phase 16 redesign, `M2-QA-01..04`, and the 13-point Independent Final Security Audit (`SEC-17-01..13`).

1. **Mandatory Pre-Cutover Gates on `hwdrypkvszwrcraujctw` (Phase 17 Workstream D):**
   - Capture verified logical `pg_dump` backup (`--clean --if-exists --no-owner` or full schema+data backup) + record exact Production row counts and SHA-256 checksum; verify restore cleanly on a disposable PG17 container before running DDL.
   - Execute read-only live ledger inspection (`supabase_migrations.schema_migrations`), role ownership (`postgres` vs `supabase_auth_admin`), `BLK-B04` (`on_auth_user_created`), and Staging/Prod UUID hygiene check (`SEC-17-13`).
2. **Ordered Migration Classification (`54` Tracked Files on Disk + Optional Phase 17 Audit Forward Migration):**
   - **Baseline `#01`–`#38` (`20260930000001_initial_schema.sql` .. `20261104130000_complete_phase5_3_technician_registration_notification.sql`):** Apply only unapplied deltas verified by pre-cutover live inspection (`#34` `20261103120000_phase11_visual_defect_diagnostics.sql` immutable; any `search_path` hardening applied strictly via forward migration in Phase 17 Workstream B).
   - **EXCLUDED VERBATIM (STAGING-ONLY — `SEC-17-13`):** `#39` `supabase/migrations/20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` **MUST NOT BE APPLIED TO PRODUCTION** (`00000000-0000-0000-000{1,2,3}-000000000001` hardcoded staging demo pairings). Any production-safe `reset_demo_data()` policy must be authored cleanly without staging persona UUID assumptions.
   - **Batch A (`#40`–`#46` — Phase 13 & Phase 14, `7` Files):** `20261106160000_phase13_database_foundations.sql`, `20261108100000_phase14_smart_dispatch_and_dropoff.sql`, `20261108180000_phase14_m3_strict_dropoff_integrity.sql`, `20261108210000_phase14_m4_atomic_dropoff_reservation.sql`, `20261108220000_phase14_m4_submit_dropoff_hardening.sql`, `20261108223000_phase14_m4_concurrency_and_admin_integrity.sql`, `20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql`.
   - **Batch B (`#47`–`#54` — Phase 15 M1–M5, `8` Files):** `20261110000000_phase15_m1_hours_lifecycle_auth.sql`, `20261110120000_phase15_m1_high01_facility_owner_deletion.sql`, `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`, `20261111000000_phase15_m1_med_cleanup.sql`, `20261111120000_phase15_m2_preventive_intelligence.sql`, `20261111180000_phase15_m3_preventive_packages.sql`, `20261112000000_phase15_m4_checklists_and_read_cache.sql`, `20261112120000_phase15_m5_offline_mutation_sync.sql`.
   - **Optional Phase 17 Security Audit Forward Migration (`SEC-17-02`):** Explicitly revoke unnecessary `PUBLIC`/`anon` `EXECUTE` on trigger function `public.recalculate_technician_rating()` and harden any historical pre-Phase-14 `SECURITY DEFINER` routines identified during Workstream B (`ADR-010`: forward-migration-only).
   - **Catalog Seed Guard (`ADR-010`):** Keep `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates` inactive until OEM/ICAR & Vidarbha agronomy evidence is formally archived.

---

## 6. Gate S1 Staging Exposure & Manual QA Checklist (Post-Preview Deploy)

While database reconciliation & dynamic security checks on `ubqgvhcfmrvnmrbllcom` are complete (`§3`), complete these browser checks after deploying `npm run build:staging` to Vercel Preview prior to starting Phase 16 UI/UX redesign:

1. **Public Entry & `PrototypeStatusCard` (`/`):** Confirm homepage loads cleanly against Staging, displaying unchanged `PrototypeStatusCard` copy (`"Verified preventive rule & package catalog + technician offline sync (staging)"`, `~60%`) per `M6-D3`.
2. **Farmer Portal (`/farmer`, `/farmer/equipment/$id`, `/farmer/repair/$id`):**
   - Log integer meter hours (`record_equipment_hours`) and verify downward correction request flow.
   - Verify empty preventive alerts / Vidarbha crop advisories / service package cards render clean localized EN/HI/MR empty states (`ADR-010` `0` unverified active rows).
   - Verify facility drop-off selector surfaces explicit backend errors if `getFacilityCapacity()` fails instead of showing fake `4`-bay capacity (`M6-D2=2A`).
3. **Technician Workbench (`/technician`, `/technician/job/$id`):**
   - Verify `'REQUESTED'` pre-acceptance lock disables hour logging, checklist mutations, and notes until accepted.
   - Toggle DevTools Offline -> queue `ADD_REPAIR_NOTE` (both `is_internal` & farmer-visible) -> observe `Shell` offline queue badge & `<SyncOutboxDrawer />` -> reconnect and confirm FIFO sync.
4. **Service Centre / Admin (`/admin`, `/admin/facilities`, `/admin/repair/$id`, `/admin/parts-desk`):**
   - Verify manual dispatch (`admin_dispatch_technician`), bay reservation capacity breakdown, hour correction approval, and clean `reset_demo_data()` restoration (`3` equipment, `5` parts, `0` repairs).
