# TerraByte Phase 15 — Milestone M3 (Curated Preventive Service Packages & Immediate 1-Click Booking) Implementation Report

**Document ID:** `PHASE15_M3_IMPLEMENTATION_REPORT`  
**Date:** 2026-11-25  
**Target Milestone:** Phase 15 Milestone M3 (`docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_PLAN.md`, Revision R1)  
**Approved Design Decisions:** `M3-D1` (`Option 1A`), `M3-D2` (`Option 2A`), `M3-D3` (`Option 3A`), `D6`, `D10`, `B1`, `B3`  
**Target Forward Migration:** `#52` (`supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql`)  
**Scope Exclusion:** Phase 15 Milestones **M4** (Checklists & SW Cache), **M5** (Tech-only Offline Sync), and **M6** (Staging Reconciliation & Gate S1), plus **Phase 16** / **Phase 17**, were **not** started or altered. Zero pre-seeded package rows exist (`is_active = false` until curated rule/package activation; zero guaranteed fixed package prices per `D6`).

---

## 1. Executive Summary

Milestone M3 delivers **Curated Preventive Service Packages & Immediate 1-Click Booking** on top of Milestone M2's preventive rule catalog and alert engine (`#47`–`#51`), closing implementation Tasks 1–5 with `0` failures and `0` skipped tests across all automated gates:

1. **Database & Governance Layer (`#52` — `30` Total RLS-Protected `public` Tables):**
   - Created `public.preventive_service_packages` (`OWNER TO postgres`, `#03 pg_default_acl` override, RLS `SELECT` for `authenticated` restricted by `is_active = TRUE` or `'admin'`/`'service_centre'` role, `requires_quote = TRUE` enforced by `CHECK`, `is_active DEFAULT FALSE`, `0` pre-seeded rows matching `M2-D1`) alongside `fn_validate_preventive_package()` (`BEFORE INSERT OR UPDATE`) verifying active, `source_verified`, profile-matched `covered_rule_ids`.
   - Extended `public.repair_requests` (`M3-D1` Option `1A`, preserving `excluded19Tables` owner intact) with `request_type` (`'BREAKDOWN' | 'PREVENTIVE'`), `preventive_package_id`, and `preventive_alert_id`, `chk_repair_request_type_package_consistency` constraint, revoked column `UPDATE` ACL for `authenticated`/`anon`, and `guard_repair_request_preventive_columns()` (`M3-D2` Option `2A` `BEFORE INSERT OR UPDATE` trigger rejecting spoofed `'PREVENTIVE'` writes while keeping direct `'BREAKDOWN'` inserts `100%` backward-compatible).
   - Delivered `public.book_preventive_service_package()` (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`, canonical lock order `equipment -> repair_facilities -> repair_requests`, server-derived `is_immobile` Doorstep lock, `24h` `WORKSHOP_DROPOFF` bay hold + atomic rollback, open alert linking without premature resolution) and forward-hardened `release_cancelled_workshop_equipment()`, `submit_workshop_dropoff_repair()`, `cancel_repair_request()`, `approve_repair_cancellation()`, `reset_demo_data()`, `delete_user_account()`, plus `fn_unlink_cancelled_preventive_alert()`.
2. **Application & Trilingual UI Layer (`EN` / `HI` / `MR`):**
   - Updated `src/integrations/supabase/types.ts`, `src/lib/services/preventive-maintenance.ts` (`fetchActivePreventivePackages()`, `bookPreventiveServicePackage()`, `parsePreventivePackageItems()`, `#52` error mappings), `src/lib/services/repair-requests.ts` (`preventive_package:preventive_package_id(*)` join in `getRepairRequestById()`), and `src/lib/i18n/phase15.ts` (`preventivePackages` namespace across EN/HI/MR with Devanagari text and `D6` `"Quote provided after technician inspection"` disclosure).
   - Delivered `<PreventivePackagesCard />` (`src/components/preventive-packages-card.tsx`), embedded it in `/farmer/equipment/$id` (`src/routes/farmer/equipment/$id.tsx`), added the `"Preventive Maintenance"` badge and curated package scope card on `/farmer/repair/$id` (`src/routes/farmer/repair/$id.tsx`), and updated `PrototypeStatusCard` (`src/components/prototype-status-card.tsx`, `M3-D3` Option `3A`) to `"Verified preventive rule & package catalog + offline sync (in progress)"`.
3. **Permanent Regression Verification (`502 / 502` Tests Across `29` Suites on PG17 Topologies A, B, and C2):**
   - Extended `TEST-15-01F` in `tests/phase-15-hours-and-rls.test.mjs` for `30` RLS-protected public tables, `preventive_service_packages` ACLs, `repair_requests` column DAC (`request_type`, `preventive_package_id`, `preventive_alert_id`), and all `10` `#52` routines & `3` M3 triggers.
   - Authored permanent `TEST-15-03A..03G` suite in `tests/phase-15-packages-and-booking.test.mjs` (`pg_advisory_lock(140001)` + full `t.after()` table cleanup).
   - Verified `eslint`, `tsc --noEmit` (`0` M3 errors), `npm run build:staging`, `npm run build:production`, and full `npm test` (`502 / 502`, `0` fail, `0` skip) across disposable PG17 Topologies A, B, and C2 with clean container teardown.

---

## 2. File Manifest & Immutable Migration Checksums (`#47`–`#52`)

### 2.1 M3 Deliverables (Modified & Added Files)

| Artifact | Role | Verification Status |
|---|---|---|
| `supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql` | Forward Migration `#52` (`2120` lines) | Passed Task 2 4-Topology PG17 + Negative Preflight + Final A/B/C2 Suites |
| `src/integrations/supabase/types.ts` | Added `preventive_service_packages` table/relationships, `repair_requests` 3 M3 columns + FK relationships, `book_preventive_service_package` RPC | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), builds (`exit 0`) |
| `src/lib/services/preventive-maintenance.ts` | Added `PreventiveServicePackageRow`, `PreventivePackageScopeItem`, `BookPreventivePackageInput/Result`, `parsePreventivePackageItems()`, `fetchActivePreventivePackages()`, `bookPreventiveServicePackage()`, `#52` error map | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), builds (`exit 0`) |
| `src/lib/services/repair-requests.ts` | Added optional `preventive_package` field to `RepairRequestDetail` and `preventive_package:preventive_package_id(*)` join in `getRepairRequestById()` | `eslint` (`0` errors), `0` M3 TS errors (retains pre-existing `TS2322` at line `425`), builds (`exit 0`) |
| `src/lib/i18n/phase15.ts` | Added EN/HI/MR `preventivePackages` namespace (Devanagari validated; `D6` inspect-before-quote disclosure) | `eslint` (`0` errors), `TEST-15-03G` (`PASS`) |
| `src/components/preventive-packages-card.tsx` | Curated Preventive Service Packages grid, dormant empty state, `D6` notice, and 1-click Booking Dialog (`DOORSTEP` vs `24h` `WORKSHOP_DROPOFF`, approved facility picker, `is_immobile` lock, open alert linker) | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), builds (`exit 0`), `TEST-15-03G` (`PASS`) |
| `src/routes/farmer/equipment/$id.tsx` | Renders `<PreventivePackagesCard />` cleanly above Preventive Alerts | `eslint` (`0` errors/warnings), `tsc --noEmit` (`0` errors), `TEST-15-02H` & `03G` (`PASS`) |
| `src/routes/farmer/repair/$id.tsx` | Adds `"Preventive Maintenance"` badge & Curated Preventive Package Scope card (`package_code`, `D6` disclosure, turnaround, scope checklist, alert link status) | Prettier `0` errors, `0` M3 TS errors (retains pre-existing `any` lint & legacy TS errors at lines `355`/`1807`), `TEST-15-03G` (`PASS`) |
| `src/components/prototype-status-card.tsx` | `M3-D3` (`Option 3A`) updated item text to `"Verified preventive rule & package catalog + offline sync (in progress)"` | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), `TEST-15-03G` (`PASS`) |
| `tests/phase-15-hours-and-rls.test.mjs` | Extended `TEST-15-01F` (`30` RLS public tables, `preventive_service_packages` ACL, `repair_requests` column DAC, `#52` `10` routines & `3` triggers) | `eslint` (`0` errors), PG17 A/B/C2 (`PASS`) |
| `tests/phase-15-packages-and-booking.test.mjs` | New permanent `TEST-15-03A..03G` suite (`pg_advisory_lock(140001)` + full `t.after()` cleanup) | `eslint` (`0` errors), PG17 A/B/C2 (`PASS`) |
| `docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_PLAN.md` | Approved M3 Implementation Plan (Revision R1) | Reference baseline |
| `docs/audits/phase-15/PHASE15_M3_TASK2_VERIFICATION_REPORT.md` | Task 2 4-Topology PG17 + Statement-0 + `seed.sql` + Live Probe Report | Reference baseline |
| `docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_REPORT.md` | Final Milestone M3 Implementation Report *(this document)* | Deliverable |

*(Scratch logs and runner scripts live exclusively under `scratch/phase-15/m3-verify/`: `validate_migration_52.mjs`, `run_task2_m3.mjs`, `run_tasks3_5_gates.mjs`, `tasks3_5_summary.json`, `npm_test_A.log`, `npm_test_B.log`, `npm_test_C2.log`. No generated files exist in the repository root.)*

### 2.2 Immutable Migration SHA-256 Checksums (`#47`–`#52`)

| Migration # | Filename | SHA-256 Checksum (`Get-FileHash -Algorithm SHA256`) |
|---|---|---|
| `#47` | `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` *(unchanged)* |
| `#48` | `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` *(unchanged)* |
| `#49` | `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` *(unchanged)* |
| `#50` | `20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` *(unchanged)* |
| `#51` | `20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` *(unchanged)* |
| `#52` | `20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` *(unchanged since Task 2)* |

---

## 3. Requirements, Decisions & Gap Traceability Matrix

| Design Item / Policy | Implementation in `#52` & `src/` | Verification Coverage (`TEST-15-*`) |
|---|---|---|
| **`M3-D1` (`Option 1A`) + `D6` Package Catalog & Inspect-First Quote Policy** | `preventive_service_packages` (`OWNER TO postgres`, `#03` ACL override, RLS `SELECT`, `requires_quote = TRUE` CHECK, `is_active DEFAULT FALSE`, `0` pre-seeded rows, `fn_validate_preventive_package()`); `repair_requests` extended with `request_type` (`'BREAKDOWN' \| 'PREVENTIVE'`), `preventive_package_id`, `preventive_alert_id`; UI renders dormant state and `"Quote provided after technician inspection"` disclosure | `TEST-15-01F`, `TEST-15-03A`, `TEST-15-03G` |
| **`M3-D2` (`Option 2A`) Spoofing Defense + Column DAC** | Revoked `UPDATE` on `request_type`, `preventive_package_id`, `preventive_alert_id` from `authenticated`/`anon`; `guard_repair_request_preventive_columns()` (`BEFORE INSERT OR UPDATE`) rejects direct `'PREVENTIVE'` inserts (`42501`) while keeping `'BREAKDOWN'` inserts `100%` backward-compatible | `TEST-15-01F`, `TEST-15-03C` |
| **`M3-D3` (`Option 3A`) `PrototypeStatusCard` Truthful Copy** | Updated item 3 in `src/components/prototype-status-card.tsx` to `"Verified preventive rule & package catalog + offline sync (in progress)"` | `TEST-15-03G` |
| **`D10` Immediate 1-Click Booking (`DOORSTEP` & `24h` `WORKSHOP_DROPOFF`), Server-Derived Immobility & Atomic Bay Rollback** | `book_preventive_service_package()` acquires canonical locks (`equipment -> repair_facilities -> repair_requests`), checks `EQUIPMENT_IN_REPAIR`, derives `is_immobile` server-side (`IMMOBILE_EQUIPMENT_DOORSTEP_ONLY`), reserves 24h bay (`reserve_workshop_bay`) with full rollback on capacity failure, and links open matching alerts without resolving them early; `<PreventivePackagesCard />` exposes 1-click booking modal with approved workshops & immobile lock | `TEST-15-03B`, `TEST-15-03C`, `TEST-15-03G` |
| **`M2-D3` Resolution Hook + Cancellation / `B3` Release Unlink + Teardown Parity** | Completing a `'PREVENTIVE'` booking via `complete_repair()` writes `service_history` and triggers `fn_resolve_preventive_alerts_on_service_history()` -> `RESOLVED_TERRABYTE` (`TERRABYTE_PREVENTIVE` / `anchor_service_history_id`); `cancel_repair_request()`, `approve_repair_cancellation()`, `release_cancelled_workshop_equipment()` (canonical lock + `OWNER TO postgres`), and `fn_unlink_cancelled_preventive_alert()` clear `linked_repair_request_id` cleanly; `reset_demo_data()` & `delete_user_account()` respect guard trigger | `TEST-15-03D`, `TEST-15-03E`, `TEST-15-03F` |
| **`D9` Trilingual `EN`/`HI`/`MR` Package & Ticket UI** | `phase15.ts` adds complete `preventivePackages` namespace across EN/HI/MR with Devanagari script coverage; `/farmer/equipment/$id` & `/farmer/repair/$id` display translated package scope, badge, and D6 disclosures | `TEST-15-03G` |

---

## 4. Verification Gate Results

### 4.1 Static Analysis, TypeScript & Production/Staging Builds

| Check | Outcome | Observed Evidence |
|---|---|---|
| `npx eslint` on clean touched M3 files | **PASS (`0` errors)** | `0` errors and `0` warnings across `types.ts`, `preventive-maintenance.ts`, `repair-requests.ts`, `phase15.ts`, `prototype-status-card.tsx`, `preventive-packages-card.tsx`, `farmer/equipment/$id.tsx`, `tests/phase-15-hours-and-rls.test.mjs`, and `tests/phase-15-packages-and-booking.test.mjs` (`npx prettier --write` passed across all 10 modified files including `farmer/repair/$id.tsx`, which retains only pre-existing legacy `@typescript-eslint/no-explicit-any` findings on untouched lines). |
| `npx tsc --noEmit` | **PASS (`0` M3 errors)** | `0` TypeScript errors across all M3 types, services, `i18n`, `prototype-status-card.tsx`, `preventive-packages-card.tsx`, and `farmer/equipment/$id.tsx` (pre-existing `repair-requests.ts(425)` & `farmer/repair/$id.tsx` legacy errors untouched). |
| `npm run build:staging` | **PASS (`exit 0`)** | Client built in `5.37s`, SSR built in `4.09s`, Nitro server `.vercel/output` built in `1.82s`. |
| `npm run build:production` | **PASS (`exit 0`)** | Client built in `6.29s`, SSR built in `4.12s`, Nitro server `.vercel/output` built in `1.82s`. |

### 4.2 Full PG17 Multi-Topology `npm test` Execution (`29` Tracked `.test.mjs` Files)

Executed full `npm test` (auto-discovering all `29` `tests/*.test.mjs` files) sequentially against fresh disposable local Docker PG17 (`public.ecr.aws/supabase/postgres:17.11.0.011`) containers (`scratch/phase-15/m3-verify/tasks3_5_summary.json`):

| Topology | Configuration | Tests | Passed | Failed | Skipped | Cancelled | Elapsed | Log |
|---|---|---|---|---|---|---|---|---|
| **Topology A** | Clean `#01..#52` replay as `supabase_admin` on `postgres` | `502` | **`502`** | `0` | `0` | `0` | `12367ms` | `scratch/phase-15/m3-verify/npm_test_A.log` |
| **Topology B** | Non-superuser `postgres` clean replay `#01..#52` on `clean_pg`; test runner connected as `supabase_admin` to `clean_pg` | `502` | **`502`** | `0` | `0` | `0` | `12447ms` | `scratch/phase-15/m3-verify/npm_test_B.log` |
| **Topology C2** | Clean upgrade `#01..#51 -> #52` as `supabase_admin` on `postgres` | `502` | **`502`** | `0` | `0` | `0` | `12927ms` | `scratch/phase-15/m3-verify/npm_test_C2.log` |

*(Task 2 additionally verified Stateful Upgrade **Topology C1** [`0` row loss across tracked tables], **Statement-0 Negative Preflight Probes** [`SQLSTATE 42501`, `0` catalog mutations], **`supabase/seed.sql` x2 idempotency**, `30`-table parity, and all **`7` live M3 smoke probes** — recorded in [`PHASE15_M3_TASK2_VERIFICATION_REPORT.md`](./PHASE15_M3_TASK2_VERIFICATION_REPORT.md).)*

### 4.3 Container Teardown & Environment Safety

- All disposable Task 2 containers (`terrabyte_m3_a`, `terrabyte_m3_b`, `terrabyte_m3_c1`, `terrabyte_m3_c2`, `terrabyte_m3_probe`) and Task 3/4 gate containers (`terrabyte_m3_t3_a`, `terrabyte_m3_t3_b`, `terrabyte_m3_t3_c2`) were destroyed (`docker ps -a` shows zero `terrabyte_m3_*` containers).
- Local baseline Supabase PostgreSQL container `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) remained Up/healthy and untouched throughout.
- Remote staging (`ubqgvhcfmrvnmrbllcom`) and production (`hwdrypkvszwrcraujctw`) remain untouched.

---

## 5. Manual QA Checklist (Farmer & Technician Portals — Post-Migration `#52`)

Use this checklist once local/staging integration verifies M3 with temporary seeded packages and EN/HI/MR language switches:

### 5.1 Default Dormant State & `PrototypeStatusCard` (`M2-D1` + `M3-D3`)
- [ ] Open `/farmer` and inspect the `"Prototype Status"` card: verify bullet 3 reads `"Verified preventive rule & package catalog + offline sync (in progress)"`.
- [ ] Open `/farmer/equipment/$id` when `preventive_service_packages` is unseeded/inactive: verify the **Curated Preventive Service Packages** card shows the `"Quote provided after technician inspection — no guaranteed fixed prices."` notice and the clean dormant empty state in **EN**, **HI**, and **MR**.

### 5.2 1-Click Preventive Package Booking (`DOORSTEP` & `24h` `WORKSHOP_DROPOFF`)
- [ ] Under a temporary verified package covering an open `DUE_SOON`/`OVERDUE` rule on `/farmer/equipment/$id`:
  - [ ] Click **"1-Click Book Service"**, confirm the linked open alert auto-populates, choose **Doorstep Service**, submit, and verify redirect to `/farmer/repair/$id`.
  - [ ] Verify `/farmer/repair/$id` displays the **"Preventive Maintenance"** badge, **Curated Preventive Package Scope** card (`package_code`, turnaround label, checklist items, D6 disclosure, alert-link note).
  - [ ] Return to `/farmer/equipment/$id` while active repair exists and verify the package booking button is disabled (`Active repair in progress`).
  - [ ] Repeat on an operable machine with **Workshop Drop-Off (24h Bay Hold)** and verify an approved workshop (`getDropOffApprovedFacilities()`) creates a `24h` bay hold (`expires_at` ~24h ahead).
  - [ ] Repeat on an immobile machine (`is_immobile = true`) and verify **Workshop Drop-Off** is disabled in the modal with the immobile Doorstep lock warning.

### 5.3 Completion, Cancellation & Alert Recovery
- [ ] Have the assigned technician inspect, issue an itemized quote (verified after inspection per `D6`), accept farmer approval, log load test, and complete the preventive repair: verify `service_history` is emitted and the linked preventive alert resolves to `RESOLVED_TERRABYTE`.
- [ ] Cancel an unassigned preventive booking cleanly via `/farmer/repair/$id` and verify the linked open alert remains open on `/farmer/equipment/$id` and can be re-booked.

---

**Scope Boundary Confirmation:** All Phase 15 Milestone M3 schema, RPC, service, i18n, UI, and automated PG17 test deliverables are complete and verified (`502 / 502` passing across Topologies A, B, and C2). Milestones **M4–M6** remain untouched; local changes remain uncommitted pending Project Owner review.
