# TerraByte Phase 15 — Milestone M2 (Preventive Maintenance Intelligence & Vidarbha Calendar) Implementation Report

**Document ID:** `PHASE15_M2_IMPLEMENTATION_REPORT`  
**Date:** 2026-11-25  
**Target Milestone:** Phase 15 Milestone M2 (`docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_PLAN.md`, Revision R1)  
**Approved Design Decisions:** `M2-D1` (`Option 1A`), `M2-D2` (`Option 2A`), `M2-D3` (`Option 3A`)  
**Target Forward Migration:** `#51` (`supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql`)  
**Scope Exclusion:** Phase 15 Milestones **M3** (Preventive Service Packages), **M4** (Checklists & SW Cache), **M5** (Tech-only Offline Sync), and **M6** (Staging Reconciliation & Gate S1), plus **Phase 16** / **Phase 17**, were **not** started or altered. Zero unverified OEM/ICAR maintenance rules or crop advisories are pre-seeded (`is_active = false` until primary source archival).

---

## 1. Executive Summary

Milestone M2 delivers **Preventive Maintenance Intelligence & the Vidarbha Seasonal/Crop Advisory Calendar** on top of Milestone M1's tamper-resistant operating-hour ledger (`#47`–`#50`), closing implementation Tasks 1–5 with `0` failures and `0` skipped tests across all automated gates:

1. **Database & Governance Layer (`#51` — `29` Total RLS-Protected `public` Tables):**
   - Added `public.equipment.maintenance_profile TEXT NOT NULL DEFAULT 'AUTO' CHECK (maintenance_profile IN ('AUTO', 'THRESHER'))` with `GRANT UPDATE (maintenance_profile) TO authenticated` and synchronized `public.guard_equipment_mutation()` so farmers can update `maintenance_profile` (`v_profile_changed`) while identity, operating-hour, baseline, lifecycle, and immobility locks remain strictly enforced.
   - Created `4` new `OWNER TO postgres` tables in chronological dependency order (`preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`), each overriding `#03 pg_default_acl` (`REVOKE ALL ... FROM PUBLIC, anon, authenticated, service_role`), enabling RLS (`>= 1` policy each), and enforcing `M2-D1` verification gates (`chk_rule_verified_before_activation`, `chk_advisory_validated_before_activation`).
   - Delivered all M2 routines (`resolve_maintenance_profile()`, `evaluate_equipment_maintenance_alerts()`, `snooze_preventive_alert()`, `record_external_maintenance()`, `get_equipment_vidarbha_advisories()`), `fn_resolve_preventive_alerts_on_service_history()` (`M2-D3` Option 3A dynamic M3 readiness + `'BREAKDOWN'` non-reset), `guard_external_maintenance_logs_mutation()`, and synchronized `admin_moderate_equipment_hours()` (`M2-D2` Option 2A `'TRACKING'` carryover), `reset_demo_data()`, and `delete_user_account()`.
2. **Application & Trilingual UI Layer (`EN` / `HI` / `MR`):**
   - Updated generated/client DB typings (`src/integrations/supabase/types.ts`), equipment service (`src/lib/services/equipment.ts`), preventive intelligence client service (`src/lib/services/preventive-maintenance.ts`), and trilingual dictionary (`src/lib/i18n/phase15.ts`).
   - Updated the Farmer Portal (`/farmer`, `/farmer/equipment`, `/farmer/equipment/$id`) with the `maintenance_profile` selector and `"Thresher Profile"` badge, Preventive Maintenance Alerts card with `7d/14d/30d` snooze controls and clean dormant notice, Vidarbha Seasonal & Crop Advisories card (`PRE_KHARIF`, `MID_SEASON` with August `core_peak_month = 8`, `HARVEST_PRE_RABI`) and clean dormant notice, External Maintenance Log form/history with `"Farmer-Reported External Service (Unverified)"` badge and `'HISTORICAL_CONFLICT_RETAINED'` banner, and compact fleet due badges.
3. **Permanent Regression Verification (`494 / 494` Tests Across `28` Suites on PG17 Topologies A, B, and C2):**
   - Extended `TEST-15-01F` for all `29` RLS-protected public tables, `equipment` column ACL parity (`maintenance_profile`), and `#51` routine/trigger parity.
   - Authored permanent `TEST-15-02A..02H` regression suite (`tests/phase-15-preventive-rules-and-alerts.test.mjs`).
   - Verified `eslint`, `tsc --noEmit` (`0` M2 errors), `npm run build:staging`, `npm run build:production`, and full `npm test` (`494 / 494`, `0` fail, `0` skip) across disposable PG17 Topologies A, B, and C2 with clean container teardown.

---

## 2. File Manifest & Immutable Migration Checksums (`#47`–`#51`)

### 2.1 M2 Deliverables (Modified & Added Files)

| Artifact | Role | Verification Status |
|---|---|---|
| `supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql` | Forward Migration `#51` (`2309` lines) | Passed Task 2 4-Topology PG17 + Negative Preflight + Final A/B/C2 Suites |
| `src/integrations/supabase/types.ts` | Added `equipment.maintenance_profile`, 4 M2 tables, 5 M2 RPC signatures | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), `build:staging`/`production` (`exit 0`) |
| `src/lib/services/equipment.ts` | `MAINTENANCE_PROFILES` (`['AUTO', 'THRESHER']`), `MaintenanceProfile`, `updateEquipmentProfile()`, `createEquipment()` | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), builds (`exit 0`) |
| `src/lib/services/preventive-maintenance.ts` | M2 client service (`resolveMaintenanceProfileClient`, `evaluateEquipmentAlerts`, `getEquipmentAlerts`, `getFleetDueAlertCounts`, `snoozeAlert`, `getVerifiedRulesForProfile`, `recordExternalMaintenance`, `getEquipmentExternalLogs`, `getEquipmentVidarbhaAdvisories`, `mapPreventiveRpcError`) | `eslint` (`0` errors), `tsc --noEmit` (`0` errors), builds (`exit 0`) |
| `src/lib/i18n/phase15.ts` | EN/HI/MR namespaces (`maintenanceProfile`, `preventiveAlerts`, `vidarbhaAdvisories`, `externalMaintenance`) | `eslint` (`0` errors), `TEST-15-01D` & `TEST-15-02H` (`PASS`) |
| `src/routes/farmer/equipment/$id.tsx` | Profile selector, Thresher badge, Preventive Alerts + Snooze `7d/14d/30d`, Vidarbha Advisories + August peak badge, External Maintenance form/history | `eslint` (`0` errors/warnings), `tsc --noEmit` (`0` errors), `TEST-15-02H` (`PASS`) |
| `src/routes/farmer/equipment/index.tsx` | Thresher profile badge, fleet due/overdue alert badges, create-equipment profile support | `eslint` (`0` errors/warnings), `tsc --noEmit` (`0` errors), `TEST-15-02H` (`PASS`) |
| `src/routes/farmer/index.tsx` | Fleet due alert count summary & per-machine due badges | `0` M2 errors/warnings; retains `19` pre-existing legacy lint issues & line `253` legacy `TS2345` on untouched lines |
| `tests/phase-15-hours-and-rls.test.mjs` | Extended `TEST-15-01F` (`29` RLS public tables, `maintenance_profile` ACL, `#51` routine & trigger parity) | `eslint` (`0` errors), PG17 A/B/C2 (`PASS`) |
| `tests/phase-15-preventive-rules-and-alerts.test.mjs` | New permanent `TEST-15-02A..02H` suite (`pg_advisory_lock(140001)`, `t.after()` `T1502-%` cleanup) | `eslint` (`0` errors), PG17 A/B/C2 (`PASS`) |
| `docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_PLAN.md` | Approved M2 Implementation Plan (Revision R1) | Reference baseline |
| `docs/audits/phase-15/PHASE15_M2_TASK2_VERIFICATION_REPORT.md` | Task 2 4-Topology PG17 + Statement-0 + Smoke Probe Report | Reference baseline |
| `docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_REPORT.md` | Final Milestone M2 Implementation Report *(this document)* | Deliverable |

*(Scratch logs and runner scripts live exclusively under `scratch/phase-15/m2-verify/`: `validate_migration_51.mjs`, `run_task2_m2.mjs`, `run_tasks3_5_gates.mjs`, `tasks3_5_summary.json`, `npm_test_A.log`, `npm_test_B.log`, `npm_test_C2.log`, `eslint_m2.log`, `tsc_m2_filtered.log`. No generated files exist in the repository root.)*

### 2.2 Immutable Migration SHA-256 Checksums (`#47`–`#51`)

| Migration # | Filename | SHA-256 Checksum (`Get-FileHash -Algorithm SHA256`) |
|---|---|---|
| `#47` | `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` *(unchanged)* |
| `#48` | `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` *(unchanged)* |
| `#49` | `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` *(unchanged)* |
| `#50` | `20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` *(unchanged)* |
| `#51` | `20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` *(unchanged since Task 2)* |

---

## 3. Requirements, Decisions & Gap Traceability Matrix

| Design Item / Policy | Implementation in `#51` & `src/` | Verification Coverage (`TEST-15-*`) |
|---|---|---|
| **`M2-D1` (`Option 1A`) + `§18` OEM/ICAR Gate** | Zero pre-seeded rows in `preventive_maintenance_rules` and `vidarbha_crop_advisories`; `is_active BOOLEAN NOT NULL DEFAULT false`; `chk_rule_verified_before_activation` & `chk_advisory_validated_before_activation` reject unverified/unvalidated activation (`23514`); UI renders clean dormant empty-state notices | `TEST-15-02A`, `TEST-15-02H` |
| **`M2-D4` / `D4` (`Thresher` Profile Isolation Without Enum Mutation)** | Added `equipment.maintenance_profile` (`'AUTO' \| 'THRESHER'`) with `GRANT UPDATE (maintenance_profile) TO authenticated` and `guard_equipment_mutation()` `v_profile_changed`; `public.equipment_type` PG enum preserved intact; `resolve_maintenance_profile('Harvester', 'THRESHER') = 'Thresher'` never inherits `'Harvester'` rules | `TEST-15-01F`, `TEST-15-02B`, `TEST-15-02H` |
| **`M2-D5` / `D2` / `D5` (Conservative Anchoring, Alert Lifecycle, Notification Dedup & Snooze Expiry)** | Anchors unserviced machines conservatively at `equipment.baseline_hours` / `baseline_established_at` (`'EQUIPMENT_BASELINE'`) so existing high-hour tractors do not emit Day-1 `OVERDUE` floods; progresses `DUE_SOON -> DUE -> OVERDUE` cleanly; deduplicates notifications per severity escalation (`$0.00` zero-cron design); `snooze_preventive_alert()` (`1–30d`) pauses notifications silently until `snoozed_until <= now()` then restores severity on next evaluation | `TEST-15-02C` |
| **`M2-D2` (`Option 2A`) + `Gap 7` (`METER_REPLACEMENT` Carryover)** | Extended `admin_moderate_equipment_hours()` to snapshot pre-overwrite progress into `'TRACKING'` (`carried_elapsed_hours`) for sub-threshold rules (`< DUE_SOON`) when `reason = 'METER_REPLACEMENT'`; `getEquipmentAlerts()` excludes internal `'TRACKING'` and resolved rows while UI never leaks `'TRACKING'` as a customer alert; threshold crossing promotes smoothly to `'DUE_SOON'`/`'DUE'` | `TEST-15-02D`, `TEST-15-02H` |
| **`Gap 8` (`external_maintenance_logs` Chronological DDL & Backdating Protection)** | Created `external_maintenance_logs` strictly **before** `preventive_alert_states`; `record_external_maintenance()` enforces `<= CURRENT_DATE` and `LEAST(created_at::date, baseline_established_at, make_date(year, 1, 1))` lower bound; same-day advance updates meter (`'ADVANCED_CURRENT_METER'`) without touching `service_history`; back-dated conflict preserves existing meter (`'HISTORICAL_CONFLICT_RETAINED'`, `rule_reset = false`); append-only immutability via `guard_external_maintenance_logs_mutation()` + `#03` ACL revoke | `TEST-15-01F`, `TEST-15-02E` |
| **`D3` (Vidarbha Seasonal & Crop Advisory Calendar)** | `vidarbha_crop_advisories` constrains `PRE_KHARIF` (`5–6`), `MID_SEASON` (`7–9`, `core_peak_month = 8`), and `HARVEST_PRE_RABI` (`10–11`); `get_equipment_vidarbha_advisories()` applies seasonal month matching, `'Thresher'` profile isolation, and case-insensitive crop filtering (`'ALL'` vs `equipment.primary_crop`) | `TEST-15-02F`, `TEST-15-02H` |
| **`M2-D3` (`Option 3A`) (`BREAKDOWN` Non-Reset + Teardown Continuity)** | Kept strict 4-table M2 boundary (`29` total public tables); `fn_resolve_preventive_alerts_on_service_history()` leaves open alerts untouched on `'BREAKDOWN'` repairs and resolves safely via `to_regclass` / `pg_attribute` once M3 adds `preventive_service_packages`; cross-farmer RLS isolation verified; `delete_user_account()` (anonymize & hard-delete) + `reset_demo_data()` clean child alert/external-log rows cleanly without `23503` FK errors | `TEST-15-01F`, `TEST-15-02G`, Task 2 Probe 6 |
| **`D9` (Trilingual EN/HI/MR UI & Services)** | Added synchronized `en`/`hi`/`mr` keys (`maintenanceProfile`, `preventiveAlerts`, `vidarbhaAdvisories`, `externalMaintenance`) with Devanagari completeness (`[\u0900-\u097F]`) on every `hi`/`mr` leaf string; updated `/farmer`, `/farmer/equipment`, `/farmer/equipment/$id` | `TEST-15-01D`, `TEST-15-02H` |

---

## 4. Verification Gate Results

### 4.1 Static Analysis, TypeScript & Production/Staging Builds

| Check | Outcome | Observed Evidence |
|---|---|---|
| `npx eslint` on touched M2 files | **PASS (0 M2 errors)** | `0` errors and `0` warnings across `types.ts`, `equipment.ts`, `preventive-maintenance.ts`, `phase15.ts`, `farmer/equipment/$id.tsx`, `farmer/equipment/index.tsx`, `phase-15-hours-and-rls.test.mjs`, and `phase-15-preventive-rules-and-alerts.test.mjs`. `src/routes/farmer/index.tsx` retains `19` pre-existing legacy problems (`17` prettier + `2` `@typescript-eslint/no-explicit-any` on lines 115–116) on untouched lines and `0` M2 errors (`scratch/phase-15/m2-verify/eslint_m2.log`). |
| `npx tsc --noEmit` | **PASS (0 M2 errors)** | `0` TypeScript errors across all M2 types, services, `i18n`, `farmer/equipment/$id.tsx`, and `farmer/equipment/index.tsx`. Only pre-existing error matching touched files is `src/routes/farmer/index.tsx(253,54): error TS2345` on untouched legacy code (`scratch/phase-15/m2-verify/tsc_m2_filtered.log`). |
| `npm run build:staging` | **PASS (`exit 0`)** | Client built in `6.71s`, SSR built in `4.54s`, Nitro server `.vercel/output` built in `2.75s`. |
| `npm run build:production` | **PASS (`exit 0`)** | Client built in `5.87s`, SSR built in `4.63s`, Nitro server `.vercel/output` built in `2.07s`. |

### 4.2 Full PG17 Multi-Topology `npm test` Execution (`28` Test Suites)

Executed full `npm test` (auto-discovering all `28` `tests/*.test.mjs` files) sequentially against fresh disposable local Docker PG17 (`public.ecr.aws/supabase/postgres:17.11.0.011`) containers (`scratch/phase-15/m2-verify/tasks3_5_summary.json`):

| Topology | Configuration | Tests | Passed | Failed | Skipped | Cancelled | Elapsed | Log |
|---|---|---|---|---|---|---|---|---|
| **Topology A** | Clean `#01..#51` replay as `supabase_admin` on `postgres` | `494` | **`494`** | `0` | `0` | `0` | `9462ms` | `scratch/phase-15/m2-verify/npm_test_A.log` |
| **Topology B** | Non-superuser `postgres` clean replay `#01..#51` on `clean_pg`; test runner connected as `supabase_admin` to `clean_pg` | `494` | **`494`** | `0` | `0` | `0` | `9160ms` | `scratch/phase-15/m2-verify/npm_test_B.log` |
| **Topology C2** | Clean upgrade `#01..#50 -> #51` as `supabase_admin` on `postgres` | `494` | **`494`** | `0` | `0` | `0` | `8935ms` | `scratch/phase-15/m2-verify/npm_test_C2.log` |

*(In addition, Task 2 independently verified Stateful Upgrade **Topology C1** [`0` row loss across 8 tracked tables], **Statement-0 Negative Preflight Probes 1 & 2** [`SQLSTATE 42501`, `0` catalog mutations], **`supabase/seed.sql` x2 idempotency**, and all **`6` live M2 smoke probes** — recorded in [`PHASE15_M2_TASK2_VERIFICATION_REPORT.md`](./PHASE15_M2_TASK2_VERIFICATION_REPORT.md).)*

### 4.3 Container Teardown & Environment Safety

- All disposable Task 2 containers (`terrabyte_m2_a`, `terrabyte_m2_b`, `terrabyte_m2_c1`, `terrabyte_m2_c2`, `terrabyte_m2_probe`) and final gate containers (`terrabyte_m2_t3_a`, `terrabyte_m2_t3_b`, `terrabyte_m2_t3_c2`) were destroyed (`docker ps -a` shows zero `terrabyte_m2_*` containers).
- Local baseline Supabase PostgreSQL container `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) remained Up/healthy and untouched throughout.
- Remote staging (`ubqgvhcfmrvnmrbllcom`) and production (`hwdrypkvszwrcraujctw`) remain untouched.

---

## 5. Manual QA Checklist (Farmer & Admin Portals — Post-Migration `#51`)

Use this checklist once local/staging integration exercises M2 with seeded fixtures and EN/HI/MR UI toggles:

### 5.1 Default Dormant State (`M2-D1` Option 1A Clean UX)
- [ ] Open `/farmer/equipment/$id` for an existing active machine while `preventive_maintenance_rules` and `vidarbha_crop_advisories` are inactive/empty (`0` pre-seeded rows).
- [ ] Confirm **zero** raw errors, spinner hangs, or Day-1 overdue floods render; verify the **Preventive Maintenance Alerts** and **Vidarbha Seasonal & Crop Advisories** cards display clean dormant notices in **EN**, **HI**, and **MR** (Devanagari script intact).
- [ ] Confirm `/farmer` and `/farmer/equipment` render cleanly with zero spurious due/overdue fleet badges.

### 5.2 Maintenance Profile (`AUTO` vs `THRESHER`) & Language Toggle
- [ ] Open `/farmer/equipment/$id` on a `'Harvester'` machine, change **Maintenance Profile** from `AUTO` to `THRESHER`, and save.
- [ ] Reload `/farmer/equipment/$id` and `/farmer/equipment`: verify `"Thresher Profile"` badge persists (`maintenance_profile = 'THRESHER'`), `equipment.type` remains `'Harvester'`, and toggle language across **English -> Hindi -> Marathi** verifying clean labels and layout without overflow.

### 5.3 External Maintenance Logging (Same-Day Advance vs Backdated Conflict)
- [ ] Log a **same-day** external maintenance entry at `current_hours + 15h` -> confirm success, meter advances to `current_hours + 15h`, log badge reads **"Farmer-Reported External Service (Unverified)"**, and zero rows are created in `service_history`.
- [ ] Attempt a **same-day** external log *below* current meter hours -> confirm client/server rejects with `DECREASE_REQUIRES_ADMIN_CORRECTION` guidance pointing to the Hour Correction workflow.
- [ ] Log a **back-dated** external maintenance entry (`service_date < today`, at or after `LEAST(created_at, baseline_established_at, make_date(year, 1, 1))`) with a conflicting hour reading -> confirm entry saves with `HISTORICAL_CONFLICT_RETAINED` notice banner and **does not** overwrite current `equipment.operating_hours`.

### 5.4 Rule Evaluation, Snooze & `METER_REPLACEMENT` Carryover (Test-Verified Fixture Verification)
- [ ] Under a temporary staging/local test-verified rule (`source_verified = true`, `is_active = true`) and Vidarbha advisory (`agronomic_validated = true`, `is_active = true`, `MID_SEASON` August peak):
  - [ ] Verify Thresher-profile equipment sees **only** `'Thresher'` advisories/rules and zero `'Harvester'` alerts.
  - [ ] Trigger `DUE_SOON` / `DUE` / `OVERDUE` on `/farmer/equipment/$id`, click **Snooze (`7d` / `14d` / `30d`)**, confirm alert enters `'SNOOZED'` state cleanly, and verify expiring `snoozed_until` restores the alert on next hour log/evaluation.
  - [ ] Have an Admin run `METER_REPLACEMENT` moderation resetting meter from sub-threshold hours (`< DUE_SOON`, e.g. `1450h` with `1250h` baseline on `250h`/`due_soon 25h` rule) to `0h`: verify **no** internal `'TRACKING'` row appears in the farmer's Preventive Alerts card, and logging `+25h` promotes cleanly to `'DUE_SOON'`.
- [ ] Confirm completing a `'BREAKDOWN'` repair order on the same machine does **not** clear active preventive maintenance alerts (`service_history` non-reset).

---

**Scope Boundary Confirmation:** All Phase 15 Milestone M2 schema, RPC, service, i18n, UI, and automated PG17 test deliverables are complete and verified (`494 / 494` passing across Topologies A, B, and C2). Milestones **M3–M6** remain untouched; local changes remain uncommitted pending Project Owner review.
