# TerraByte Phase 15 — M1-MED-01 / M1-MED-02 / M1-MED-03: Implementation & Closure Report

**Document ID:** `PHASE15_M1_MED_IMPLEMENTATION_REPORT`  
**Date:** 2026-11-25  
**Remediation Plan:** [`docs/audits/phase-15/PHASE15_M1_MED_REMEDIATION_PLAN.md`](PHASE15_M1_MED_REMEDIATION_PLAN.md) (Revision R1, Approved)  
**Target Migration:** `#50` (`supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql`)  
**Status:** **ALL TASKS (1–5) COMPLETE & VERIFIED — PHASE 15 M1 REMEDIATION CLOSED LOCALLY ON PG17**

---

## 1. Executive Summary & Scope Boundary

This report records the end-to-end implementation, verification, and closure of Phase 15 Milestone M1 medium-severity findings **`M1-MED-01`**, **`M1-MED-02`**, and **`M1-MED-03`** via forward migration **`#50`** (`20261111000000_phase15_m1_med_cleanup.sql`), synchronized `supabase/seed.sql`, client service guard (`src/lib/services/repair-requests.ts`), and automated regression coverage (`tests/phase-15-hours-and-rls.test.mjs`).

### Phase 15 M1 Overall Remediation Status
- **All M1-blocking independent-review findings are now REMEDIATED & LOCALLY PG17 VERIFIED**:
  - `M1-CRIT-01` (Ownership alignment & grantor parity on `#47`): **REMEDIATED & VERIFIED**
  - `M1-HIGH-01` (Facility owner deletion, solo closure & concurrency via `#48`): **REMEDIATED & VERIFIED**
  - `M1-HIGH-02` (Pre-acceptance `'REQUESTED'` lock & column DAC via `#49`): **REMEDIATED & VERIFIED**
  - `M1-MED-01` (`decline_repair_request()` assigned-tech attribution, unassigned guard & `service_role` grant via `#50` + client guard): **REMEDIATED & VERIFIED**
  - `M1-MED-02` (`reset_demo_data()` scoped broadcast `/admin` + demo staff notification cleanup & `supabase/seed.sql` sync via `#50`): **REMEDIATED & VERIFIED**
  - `M1-MED-03` (`delete_user_account()` hard-delete `ELSE` branch cross-equipment audit nullification via `#50`): **REMEDIATED & VERIFIED**
- **Deferred / Non-Blocking Boundaries Preserved**:
  - `BLK-B04` (Phase 13 ownership mismatch on technician profile mutation guard): Formally deferred to **M6 / Phase 17**.
  - `M1-LOW-01`: Non-blocking code hygiene.
  - **Phase 15 `M2–M6`**: Strictly **NOT STARTED** (`0` M2–M6 SQL tables, rules, packages, checklists, or offline SW modules added).
  - **Environment Isolation**: Baseline container on port `54422`, remote Staging (`ubqgvhcfmrvnmrbllcom`), and remote Production (`hwdrypkvszwrcraujctw`) remain **100% untouched**.

---

## 2. Exact Tracked File Manifest & Migration Checksums

### 2.1 Immutable & Forward Migration SHA-256 Checksums

| Migration | File Path | SHA-256 Checksum | Status |
|---|---|---|---|
| **#47** | `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | **UNMODIFIED** |
| **#48** | `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | **UNMODIFIED** |
| **#49** | `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | **UNMODIFIED** |
| **#50** | `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | **VERIFIED NEW** |

### 2.2 Modified & New Files Ready for Manual Commit

- **Database & Seed**:
  - `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql` (new forward migration `#50`)
  - `supabase/seed.sql` (`e2` VST Shakti 130 DI @ 3,120 hrs, `e3` John Deere W70 @ 890 hrs, `service_centre_parts` composite conflict target `(service_centre_id, part_number)`, and `service_history` `ON CONFLICT (id) DO NOTHING;`)
- **Application Service**:
  - `src/lib/services/repair-requests.ts` (`declineRepairRequest()` pre-RPC `!repair.technician_id` guard and `CANNOT_DECLINE_UNASSIGNED` RPC error mapping)
- **Automated Tests**:
  - `tests/phase-15-hours-and-rls.test.mjs` (`TEST-15-01F` extended for `#50` routines + `TEST-15-01I.1`–`TEST-15-01I.10`)
- **Audit Reports & Planning Sync**:
  - `docs/audits/phase-15/PHASE15_M1_MED_REMEDIATION_PLAN.md`
  - `docs/audits/phase-15/PHASE15_M1_MED_TASK2_VERIFICATION_REPORT.md`
  - `docs/audits/phase-15/PHASE15_M1_MED_IMPLEMENTATION_REPORT.md`
  - `.planning/STATE.md`, `.planning/ROADMAP.md`, `.planning/TESTING.md`, `.planning/TRD.md`, `.planning/DECISIONS.md`, `.planning/PROJECT.md`

---

## 3. Revision R1 Acceptance Criteria & Test Traceability Matrix

| Approved Decision / Gate | Implementation Mechanism | Automated & Live Verification Evidence | Status |
|---|---|---|---|
| **D1 (Option 1A)** — `M1-MED-01` | `decline_repair_request()` fails closed with `CANNOT_DECLINE_UNASSIGNED` (`22000`) when `v_rep.technician_id IS NULL`; appends `v_rep.technician_id` (not admin caller) to `declined_by`; grants `EXECUTE` to `authenticated, service_role`; client `declineRepairRequest()` rejects `!repair.technician_id` & maps `CANNOT_DECLINE_UNASSIGNED`. | Task 2 Smoke Probes 1–4; `TEST-15-01F` (`#50` grants); `TEST-15-01I.1`–`I.4` + `TEST-15-01I.10`. | **PASS** |
| **D2 (Option 2A refined)** — `M1-MED-02` | `reset_demo_data()` snapshots `v_demo_correction_notif_texts` pre-teardown and cleans demo staff notices + scoped broadcast `/admin` hour-correction notices without touching real farmer/tech/admin notices. | Task 2 Smoke Probe 5; `TEST-15-01I.5` (including real farmer `Mahindra 575 DI` notice preservation). | **PASS** |
| **D3 (Option 3A)** — `M1-MED-03` | `delete_user_account()` hard-delete `ELSE` branch explicitly sets `submitted_by = NULL` on `equipment_hour_logs` and `requested_by = NULL`, `reviewed_by = NULL` on `equipment_hour_corrections` before profile deletion, restricting `DELETE` strictly to departing user's owned equipment. | Task 2 Smoke Probes 6–8; `TEST-15-01I.7`–`I.9`; `TEST-15-01G` Parts A.1–A.7 & `CONC-01`–`06` unchanged. | **PASS** |
| **D4 (Option 4A)** — `seed.sql` | `supabase/seed.sql` synced (`e2`, `e3`, parts composite conflict, `service_history` `DO NOTHING`). | `seed.sql` double-replay idempotency check (Task 2); `TEST-15-01I.6`. | **PASS** |
| **Multi-Topology & Preflight** | Statement-0 read-only PG17 preflight; 4-topology replay & parity (`A` `supabase_admin`, `B` non-super `postgres`, `C1` stateful upgrade, `C2` clean upgrade). | Task 2 Matrix (`A`/`B`/`C1`/`C2`, Statement-0 `42501` zero-mutation probes); Task 3 `TEST-15-01I` across `A` (`47/47`), `B` (`46/46`), `C2` (`47/47`). | **PASS** |
| **Final Post-Task-4 `npm test`** | Full `node --test tests/*.test.mjs` across all 27 suites on clean PG17 Topology A (`#01..#50`). | **`485 / 485` PASS** (`0` fail, `0` skipped, `0` cancelled; `7548.00ms`). | **PASS** |

---

## 4. Lint, TypeScript & Staging/Production Build Evidence

- **ESLint (`npx eslint src/lib/services/repair-requests.ts tests/phase-15-hours-and-rls.test.mjs`)**:
  - Exit code `0`: **0 errors, 0 warnings** across both `tests/phase-15-hours-and-rls.test.mjs` and `src/lib/services/repair-requests.ts`.
- **TypeScript (`npx tsc --noEmit`)**:
  - **0 TypeScript errors** in `declineRepairRequest()` (`src/lib/services/repair-requests.ts:1082-1152`) and Task 4 diff hunks.
  - Pre-existing untouched legacy errors remain confined to unrelated historical files (`src/components/facilities/*`, `src/routes/admin/facilities.tsx`, `src/routes/farmer/*`, and legacy lines `422`, `1380-1533` of `repair-requests.ts`).
- **Staging Build (`npm run build:staging`)**:
  - Exit code `0` (**PASS**): `3.26s` client, `3.40s` SSR, `1.45s` Nitro (`vercel`), `0` errors.
- **Production Build (`npm run build:production`)**:
  - Exit code `0` (**PASS**): `2.96s` client, `2.42s` SSR, `1.01s` Nitro (`vercel`), `0` errors.

---

## 5. Container Teardown & Environment Isolation Proof

- Disposable Topology A container `terrabyte_m1_task4_a` (port `54491`) was destroyed immediately upon completion of the post-Task-4 `npm test` run.
- `docker ps -a` confirms **0 temporary `terrabyte_m1_*` containers remain** on the Docker host.
- Baseline local Supabase stack (`supabase_db_ubqgvhcfmrvnmrbllcom` on port `54422`) remains healthy and untouched.
- Remote Staging (`ubqgvhcfmrvnmrbllcom`) and Production (`hwdrypkvszwrcraujctw`) were not accessed or modified.
- `git diff --cached --stat` is empty (no staged commits or history rewrites).

---

## 6. Practical Manual QA Checklist (Post-M1 Closure)

1. **Admin / Technician Decline Attribution & Unassigned Gate (`M1-MED-01`)**:
   - Assign a `REQUESTED` repair ticket to Technician A, then decline it as Service Centre Admin with a reason -> verify ticket returns to `REQUESTED` unassigned queue, Technician A is excluded from re-dispatch (`declined_by` contains Technician A's UUID, not Admin's), and timeline records the Admin actor.
   - Attempt to decline an unassigned `REQUESTED` ticket (`technician_id IS NULL`) as Admin -> verify UI rejects immediately with `"Cannot decline an unassigned repair job."` without mutating DB state.
2. **Demo Reset Notification Hygiene (`M1-MED-02`)**:
   - As a real non-demo farmer, request a downward hour correction (generating an `/admin` broadcast notice).
   - As the demo farmer persona, raise demo tractor hours above baseline, request a downward correction, and trigger **Reset Demo** -> verify demo tractor resets to `1,240` hrs, demo `/admin` broadcast notice and demo staff notices are cleared, and the real farmer's `/admin` notice remains intact.
3. **Zero-History Account Deletion Audit Preservation (`M1-MED-03`)**:
   - Have a zero-history technician log operating hours or review a correction on another farmer's equipment, then delete the technician's account via Profile -> Delete Account -> verify deletion succeeds (`anonymized: false`) and the farmer's equipment hour log/correction remains visible with nullified actor attribution.

---

## 7. Files Ready for Manual Commit

Do **not** auto-commit; stage and review manually in GitHub Desktop:
- `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql`
- `supabase/seed.sql`
- `src/lib/services/repair-requests.ts`
- `tests/phase-15-hours-and-rls.test.mjs`
- `docs/audits/phase-15/PHASE15_M1_MED_REMEDIATION_PLAN.md`
- `docs/audits/phase-15/PHASE15_M1_MED_TASK2_VERIFICATION_REPORT.md`
- `docs/audits/phase-15/PHASE15_M1_MED_IMPLEMENTATION_REPORT.md`
- `.planning/STATE.md`
- `.planning/ROADMAP.md`
- `.planning/TESTING.md`
- `.planning/TRD.md`
- `.planning/DECISIONS.md`
- `.planning/PROJECT.md`
