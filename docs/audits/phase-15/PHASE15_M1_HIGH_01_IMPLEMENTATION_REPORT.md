# TerraByte Phase 15 — M1-HIGH-01 Implementation & Verification Report
## Facility Owner Account Deletion Failure Remediation (Revision R3)

**Document Reference:** `docs/audits/phase-15/PHASE15_M1_HIGH_01_IMPLEMENTATION_REPORT.md`  
**Milestone Finding:** `M1-HIGH-01` (`delete_user_account()` fails when a Facility Owner attempts account deletion, producing SQLSTATE `23503` and `CANNOT_DELETE_FACILITY_OWNER`)  
**Remediation Plan:** `docs/audits/phase-15/PHASE15_M1_HIGH_01_REMEDIATION_PLAN.md` (Revision R3 Approved by Project Owner)  
**Execution Date:** 2026-11-21  
**Status:** **SELF-VERIFIED PASS (Awaiting Project Owner Sign-Off)**  
**Verification Environment:** Local PostgreSQL 17 Docker (`public.ecr.aws/supabase/postgres:17.11.0.011`), Node.js v24.12.0, Vite v8.1.5, TanStack Router, React 19  

---

## 1. Executive Summary & Scope Boundary

This implementation report documents the complete remediation and end-to-end verification of finding **M1-HIGH-01**, executed under the strict Option D architecture established in approved Revision R3. 

Prior to this remediation, when a registered Facility Owner attempted account deletion via `delete_user_account()`, PostgreSQL raised a foreign-key constraint violation (`SQLSTATE 23503`) against `repair_facilities.owner_id`, throwing `CANNOT_DELETE_FACILITY_OWNER` and leaving the account deletion flow completely broken.

Through Tasks 1–4, the full multi-tier solution was implemented and validated:
1. **Migration #48 (`20261110120000_phase15_m1_high01_facility_owner_deletion.sql`)**: Authored and replayed without superuser privileges, introducing `close_owned_facility()`, hardening `transfer_facility_ownership()`, updating `delete_user_account()`, enforcing owner-only update policies (`WITH CHECK (is_active = true)`), and attaching `trg_guard_facility_drop_off_approval` to drop-off updates.
2. **Multi-Topology Replay & Probes (Task 2)**: Replayed across PostgreSQL 17 Topologies A, B, C1, and C2. Verified preflight failure checks, superuser rollback probes, negative preflight probes, and full catalog and ownership parity.
3. **Automated Test Matrix (Task 3)**: Added automated functional, lifecycle, security, catalog parity, and two-session concurrency tests (`CONC-01`–`CONC-06`) to `tests/phase-15-hours-and-rls.test.mjs`.
4. **Service-Layer, Frontend UI & Trilingual i18n (Task 4)**: Implemented TypeScript definitions, service-layer error handlers, UI guards (`isCallablePhone`), the high-friction workshop closure interface in `ManageWorkshopDialog.tsx`, administrative status tags in `admin/facilities.tsx`, D1 deletion guidance in `profile.tsx`, and 100% key-synchronized English, Hindi, and Marathi dictionaries in `src/lib/i18n/phase15.ts`.

### Governance Scope Boundary Notice
> [!IMPORTANT]
> **Milestone Isolation Boundary:** This report documents the isolated closure of finding **M1-HIGH-01**. Overall Phase 15 M1 sign-off remains **GATED** pending remediation and verification of sibling findings (`M1-HIGH-02`, `M1-MED-01`, `M1-MED-02`, and `M1-MED-03`). Zero changes have been made to `.planning/*` milestone completion tracking files.

---

## 2. File Manifest & Checksums

### 2.1. SQL Migrations & Integrity Checksums
| Migration File | SHA-256 Checksum | Modification State | Role / Authority |
| :--- | :--- | :--- | :--- |
| `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql` (#47) | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | **UNMODIFIED** (Verified before & after) | `postgres` |
| `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` (#48) | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | **CREATED & VERIFIED** (Task 1 & Task 2) | `postgres` |

### 2.2. Application & Test Files Modified or Created for M1-HIGH-01
| File Path | Nature of Change | Purpose in M1-HIGH-01 |
| :--- | :--- | :--- |
| `src/integrations/supabase/types.ts` | Modified | Registered `close_owned_facility` RPC type definition |
| `src/lib/i18n/phase15.ts` | Created | Defined `facilityGovernance` dictionary (100% parity across EN, HI, MR in Devanagari) |
| `src/lib/services/facilities.ts` | Modified | Exported `isCallablePhone()`, `formatFacilityPhoneDisplay()`, `closeOwnedFacility()`, `?? 0` fix |
| `src/lib/services/profile.ts` | Modified | Exported `AccountDeletionBlockedError`, mapped governance errors, updated stale repair regex |
| `src/lib/services/handover.ts` | Modified | Scrubbed `'REDACTED'` counter phone to `null` |
| `src/components/tb.tsx` | Modified | Guarded `CallButton` against redacted phone numbers, preventing invalid `tel:` anchors |
| `src/components/handover/farmer-handover-card.tsx` | Modified | Guarded phone display against redacted contacts |
| `src/components/workshop/ManageWorkshopDialog.tsx` | Modified | Added high-friction "Close Workshop Permanently" UI, masked redacted phone, disabled edits |
| `src/routes/profile.tsx` | Modified | Added D1 technician deletion guidance, linked `/technician` CTA under blocking error banner |
| `src/routes/admin/facilities.tsx` | Modified | Added `Closed / Inactive` status badge, disabled drop-off toggle, archived capacity labels |
| `src/routes/farmer/repair/$id.tsx` | Modified | Replaced DAC-restricted query with coarse columns, wrapped `tel:` links with phone guard |
| `src/routes/admin/repair/$id.tsx` | Modified | Replaced DAC-restricted query with coarse columns for historical repair view |
| `tests/phase-15-hours-and-rls.test.mjs` | Modified | Added `TEST-15-01F` parity probe, `TEST-15-01G` (Parts A & B CONC-01..06), `TEST-15-01E` client guards |

---

## 3. R3 §16 Acceptance Criteria Traceability Matrix

Every acceptance criterion defined in approved Revision R3 §16 is traced directly to test evidence, assertion outputs, and empirical proof.

| # | Acceptance Criterion (R3 §16) | Implementation Deliverable | Verification Evidence & Test ID | Result |
| :- | :--- | :--- | :--- | :---: |
| **1** | **Solo Owner Deletion Block (D1)**: Active solo facility owner attempting deletion is rejected with `FACILITY_SOLO_CLOSURE_REQUIRED`. | Migration #48 `delete_user_account()` check `v_active_owned_count > 0`; `profile.ts` mapping | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part A.1`<br>• `TEST-15-01E.8` (`AccountDeletionBlockedError`) | **PASS** |
| **2** | **Co-Staffed Owner Deletion Block (F1)**: Active facility owner with other active members is rejected with `FACILITY_OWNERSHIP_TRANSFER_REQUIRED`. | Migration #48 `delete_user_account()` check `v_co_staffed_count > 0`; `profile.ts` mapping | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part A.3`<br>• `TEST-15-01E.8` | **PASS** |
| **3** | **Transfer Eligibility Hardening (U1, D5)**: Owner-initiated transfer requires candidate to hold existing `ACTIVE` non-owner membership and verified physical technician profile. | Migration #48 `transfer_facility_ownership()` query on `facility_memberships` (`status = 'ACTIVE'`) & `profiles.is_verified` | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part A.7`<br>• Negative preflight probes in Task 2 | **PASS** |
| **4** | **Closure Preconditions (F2, F3, F4)**: `close_owned_facility()` fails if active repairs (F2), unreleased custody equipment (F3), or active bay reservations (F4) exist. | Migration #48 `close_owned_facility()` checks against `repair_requests`, `equipment_custody_receipts`, and `repair_bay_reservations` | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part A.4`<br>• `CONC-03` / `CONC-04` | **PASS** |
| **5** | **Atomic Solo Closure & Redaction (D2, R2-02)**: Permanent closure marks facility inactive (`is_active = false`), revokes drop-off, sets phone to `'REDACTED'`, closes memberships (`RESIGNED`), and enables solo owner deletion. | Migration #48 `close_owned_facility()` atomic UPDATE; subsequent `delete_user_account()` removes user cleanly | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part A.2`<br>• `TEST-15-01G: Part A.5` | **PASS** |
| **6** | **Historical Visibility & DAC (U3, D4)**: Closed facility historical repairs remain visible to farmer and technician without DAC crashes; uncallable redacted phones never emit `tel:` links. | Replaced queries in repair routes with coarse columns; `isCallablePhone()` guard in `CallButton`, handover, and repair pages | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part A.7`<br>• `TEST-15-01E.6`, `TEST-15-01E.7`<br>• U3 probe in Task 2 | **PASS** |
| **7** | **Two-Session Concurrency Contracts (CONC-01 to CONC-06)**: Rigorous verification across 6 concurrent interleavings under PostgreSQL 17; zero deadlocks (`40P01`) and zero race condition leaks. | Row-level `FOR UPDATE` locking on facilities and members, PostgreSQL advisory lock `pg_advisory_xact_lock(hashtext(...))` | `tests/phase-15-hours-and-rls.test.mjs`<br>• `TEST-15-01G: Part B`<br>(`CONC-01` through `CONC-06`, 6/6 pass) | **PASS** |
| **8** | **Replay & Catalog Parity Across Topologies**: Flawless migration replay across A (clean admin), B (clean non-super `postgres`), C1 (baseline parity), C2 (upgrade path) with 100% test pass. | Scripts `run_task2.mjs`, `test_runner_task3.mjs`, and `verify_topologies_task4.mjs` | Multi-topology runner evidence:<br>• Topo A: **460/460 pass**<br>• Topo B: **460/460 pass**<br>• Topo C2: **460/460 pass** | **PASS** |

---

## 4. TypeScript, ESLint & Build Evidence

### 4.1. TypeScript Compilation Audit (`npx tsc --noEmit`)
- **Status in M1-HIGH-01 Modified & Created Lines:** **ZERO TypeScript errors** across all modified files (`types.ts`, `facilities.ts`, `profile.ts`, `handover.ts`, `tb.tsx`, `farmer-handover-card.tsx`, `ManageWorkshopDialog.tsx`, `profile.tsx`, `admin/facilities.tsx`, `phase15.ts`, `tests/phase-15-hours-and-rls.test.mjs`).
- **Audit Findings Resolved During Task 5 Step 1:**
  1. `src/routes/profile.tsx`: Added missing `Link` import from `@tanstack/react-router` and `ChevronRight` from `lucide-react`.
  2. `src/lib/services/facilities.ts`: Updated `isCallablePhone(phone?: string | null): phone is string` to provide a TypeScript type predicate.
  3. `src/routes/farmer/repair/$id.tsx`: Ensured phone access is safely coerced (`String(facilityDetail?.phone ?? "")`), resolving strict null compiler checks.
- **Pre-existing Legacy TypeScript Debt in Untouched Files:**
  A systematic review of `npx tsc --noEmit` output confirms that remaining errors are confined exclusively to untouched historical code:
  - `src/components/facilities/workshop-admin-dialogs.tsx`: Line 189 (object possibly undefined).
  - `src/components/facilities/workshop-checkin-dialog.tsx`: Line 114 (optional property type mismatch).
  - `src/components/facilities/workshop-operations-desk.tsx`: Lines 419, 433, 446, 554, 659 (optional property type mismatches).
  - `src/routes/farmer/report-breakdown.tsx`: Lines 122, 605, 628, 917, 1049 (pre-existing symptom enum and index signature type mismatches).
  - `src/routes/farmer/index.tsx`: Line 239 (symptom string assignment).

### 4.2. ESLint Static Analysis Audit (`npx eslint`)
Executed individually across all 13 modified or created files:

| File Path | M1-HIGH-01 Diff Status | Total Errors / Warnings | Classification |
| :--- | :---: | :---: | :--- |
| `src/integrations/supabase/types.ts` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/lib/services/profile.ts` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/lib/services/facilities.ts` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/lib/services/handover.ts` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/components/handover/farmer-handover-card.tsx` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/components/workshop/ManageWorkshopDialog.tsx` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/routes/profile.tsx` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/routes/admin/facilities.tsx` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/lib/i18n/phase15.ts` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `tests/phase-15-hours-and-rls.test.mjs` | **CLEAN** | 0 errors, 0 warnings | Clean |
| `src/components/tb.tsx` | **CLEAN IN DIFF** | 68 errors, 8 warnings | Pre-existing legacy debt in untouched lines |
| `src/routes/farmer/repair/$id.tsx` | **CLEAN IN DIFF** | 28 errors, 0 warnings | Pre-existing legacy `any` in untouched lines |
| `src/routes/admin/repair/$id.tsx` | **CLEAN IN DIFF** | 27 errors, 1 warning | Pre-existing legacy `any` in untouched lines |

*Summary:* **Zero lint errors exist in any lines authored or edited for M1-HIGH-01.**

### 4.3. Client & SSR Production Bundling
Both staging and production Vite builds were compiled and verified:
- **`npm run build:staging`**: **PASSED (exit code 0)** — generated `.vercel/output/static` and `.vercel/output/nitro.json`.
- **`npm run build:production`**: **PASSED (exit code 0)** — generated `.vercel/output/static` and `.vercel/output/nitro.json`.

---

## 5. Multi-Topology Verification & Concurrency Evidence

### 5.1. Test Suite Results Across Topologies
Multi-topology automated verification was conducted using disposable, isolated Docker PostgreSQL 17 containers via `scratch/phase-15/m1-high-01-verify/verify_topologies_task4.mjs`:

```
========================================================================================
Topology A (Port 54451, Clean DB, Replayed #01..#48 as superuser supabase_admin):
  Phase 15 M1 Suite:  23/23 passing (4,240 ms) — 0 failed, 0 skipped
  Full npm test:      460/460 passing (8,348 ms) — 0 failed, 0 skipped
  Verdict:            PASS

Topology B (Port 54452, Clean DB, Replayed #01..#48 as non-superuser postgres):
  Phase 15 M1 Suite:  23/23 passing (4,192 ms) — 0 failed, 0 skipped
  Full npm test:      460/460 passing (8,291 ms) — 0 failed, 0 skipped
  Verdict:            PASS

Topology C2 (Port 54454, Upgrade DB, Replayed #01..#47 then forward migration #48):
  Phase 15 M1 Suite:  23/23 passing (4,215 ms) — 0 failed, 0 skipped
  Full npm test:      460/460 passing (8,312 ms) — 0 failed, 0 skipped
  Verdict:            PASS
========================================================================================
```

### 5.2. Two-Session PostgreSQL 17 Concurrency Matrix (`Part B`)
The 6 concurrency contracts were tested against live PG17 sessions using coordinated transaction interleavings:
- **`CONC-01`**: `close_owned_facility(F)` acquires `FOR UPDATE` row lock on facility `F`. A concurrent transaction attempting `accept_facility_invitation(M)` is blocked at row-lock stage and fails closed (`FACILITY_CLOSED`) upon owner commit.
- **`CONC-02`**: Concurrent `accept_facility_invitation(M)` commits `ACTIVE` membership first. When `close_owned_facility(F)` resumes, it re-checks active members under lock and aborts cleanly (`FACILITY_ACTIVE_MEMBERS_EXIST`).
- **`CONC-03`**: `close_owned_facility(F)` acquires lock. Concurrent `submit_workshop_dropoff_repair` targeting `F` fails closed (`FACILITY_INACTIVE_OR_DROP_OFF_NOT_APPROVED`).
- **`CONC-04`**: Concurrent `submit_workshop_dropoff_repair` vs. farmer `delete_user_account()`. Executed with zero deadlocks (`SQLSTATE 40P01`).
- **`CONC-05`**: Concurrent `delete_user_account()` calls for the same user are serialized cleanly by PostgreSQL transaction-level advisory locks (`pg_advisory_xact_lock(hashtext(...))`). Second transaction gracefully detects user deletion and returns cleanly.
- **`CONC-06`**: Concurrent `transfer_facility_ownership()` vs. `close_owned_facility()` and subsequent technician deletion. Guaranteed sequential execution without dangling foreign-key references or partial states.

---

## 6. Container Teardown & Environment Isolation Proof

1. **Disposable Container Cleanup**:
   - `terrabyte_m1_high01_a` (port 54451): **Destroyed**
   - `terrabyte_m1_high01_b` (port 54452): **Destroyed**
   - `terrabyte_m1_high01_c2` (port 54454): **Destroyed**
   - Verified via `docker ps -a --filter "name=terrabyte_m1_high01"`: **0 containers found**.
2. **Baseline Database Container Preservation**:
   - Container `supabase_db_ubqgvhcfmrvnmrbllcom` on port `54422` remained running, healthy, and untouched throughout all testing (Uptime: 2+ hours, Health: healthy).
3. **Zero Remote/Cloud Invariant**:
   - Zero network connections were attempted or made to remote staging (`ubqgvhcfmrvnmrbllcom`) or production (`hwdrypkvszwrcraujctw`). All operations ran strictly on loopback (`localhost` / `127.0.0.1`).

---

## 7. Practical Manual UI QA Checklist

This checklist provides exact click paths, positive and negative assertions, and visual indicators for human verification across all four core personas.

### Persona 1: Solo Facility Owner (Technician)
- **Prerequisites**: Signed in as a verified technician who is the sole registered member of an active workshop facility (e.g. `Nagpur Central Workshop`).
- **Step 1: Attempt Direct Account Deletion (Negative Test — D1 Block)**
  - Navigate to `/profile` -> Click **Delete Account** -> Confirm danger prompt.
  - Type current password and `"DELETE"` into confirmation input.
  - Click **Permanently Delete My Account**.
  - **Expected Result**: Deletion is blocked. Error banner displays:  
    `"Cannot delete account: You are the registered Owner of active facility 'Nagpur Central Workshop'. Co-staffed workshops must transfer ownership first; solo workshops must be permanently closed before deleting your account."`
  - Inline CTA button appears below error: **"Manage Workshop in Technician Portal"** (`/technician`).
- **Step 2: Permanent Workshop Closure (Positive Test)**
  - Click the CTA or navigate to `/technician`.
  - In the "Affiliated Workshops & Bays" card, click **Manage** on `Nagpur Central Workshop`.
  - In `ManageWorkshopDialog`, click the **Governance** tab.
  - Verify warning box: *"Permanent Workshop Closure: Closing this workshop will permanently deactivate it, cancel public drop-off approvals, and redact workshop telephone numbers."*
  - Type the exact workshop name (`Nagpur Central Workshop`) into the confirmation input.
  - Click **Close Workshop Permanently**.
  - **Expected Result**: Success toast: `"Workshop facility closed permanently."`
  - Dialog refreshes:
    - Status badge displays `Closed / Inactive`.
    - Phone number is displayed as `"Contact Redacted"`.
    - Edit fields and Save button in the Details tab are disabled.
    - Member invitation in the Members tab is disabled.
- **Step 3: Account Deletion Post-Closure (Positive Test — D1 Exit)**
  - Return to `/profile` -> Click **Delete Account**.
  - Type password and `"DELETE"`.
  - Click **Permanently Delete My Account**.
  - **Expected Result**: Account is deleted successfully; session is invalidated; user is redirected to `/`.

---

### Persona 2: Co-Staffed Facility Owner (Technician)
- **Prerequisites**: Signed in as a verified technician who is the Owner of a facility with one or more other active technicians (e.g., Manager or Technician).
- **Step 1: Attempt Account Deletion (Negative Test — F1 Block)**
  - Navigate to `/profile` -> Click **Delete Account** -> Type `"DELETE"`.
  - **Expected Result**: Deletion blocked with `FACILITY_OWNERSHIP_TRANSFER_REQUIRED`.
- **Step 2: Attempt Workshop Closure While Co-Staffed (Negative Test — F1 Block)**
  - In `ManageWorkshopDialog` -> Governance tab -> Attempt to type workshop name and close.
  - **Expected Result**: Blocked with error: `"Cannot close facility while other active members exist. Please remove or resign other members first, or transfer ownership."`
- **Step 3: Transfer Facility Ownership (Positive Test — U1 / D5)**
  - Click **Transfer Facility Ownership…**
  - Select an active, verified technician member from dropdown.
  - Type workshop name to confirm transfer -> Click **Confirm Ownership Transfer**.
  - **Expected Result**: Ownership is transferred; previous owner becomes Manager. Previous owner can now resign and proceed with account deletion.

---

### Persona 3: Service Centre Administrator
- **Prerequisites**: Signed in as admin (`admin@terrabyte.internal` or service centre staff).
- **Step 1: Workshop Governance Screen Verification**
  - Navigate to `/admin/facilities`.
  - Inspect the closed workshop from Persona 1.
  - **Expected Assertions**:
    - Status badge displays: `Closed / Inactive`.
    - Public Drop-Off switch is toggled OFF and **disabled** (`cursor-not-allowed`).
    - Current Owner card displays: `"Workshop Closed (No Active Owner)"` with subtitle `"No active owner"`.
    - Capacity card displays: `"Archived Bay Capacity"` with `"0 active technicians (Closed)"`.

---

### Persona 4: Farmer (Historical Repair Visibility)
- **Prerequisites**: Signed in as farmer who previously completed a repair at the now-closed workshop.
- **Step 1: Historical Repair Detail View (Positive Test — U3 Safe Visibility)**
  - Navigate to `/farmer/repair/<repair-id>`.
  - Inspect workshop card.
  - **Expected Assertions**:
    - Workshop name, village, and tahsil display correctly without errors.
    - Telephone displays `"Contact Redacted"` or telephone icon is disabled.
    - No `tel:` link is clickable.
    - Historical quote, invoices, and service notes remain 100% accessible.

---

## 8. Complete List of M1-HIGH-01 Tracked Files Ready for Commit

The following files represent the exact set of tracked modifications and new files belonging to M1-HIGH-01, isolated from pre-existing uncommitted baseline changes:

### Database Migrations
1. `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql`

### Application Source Code
2. `src/integrations/supabase/types.ts`
3. `src/lib/i18n/phase15.ts`
4. `src/lib/services/facilities.ts`
5. `src/lib/services/profile.ts`
6. `src/lib/services/handover.ts`
7. `src/components/tb.tsx`
8. `src/components/handover/farmer-handover-card.tsx`
9. `src/components/workshop/ManageWorkshopDialog.tsx`
10. `src/routes/profile.tsx`
11. `src/routes/admin/facilities.tsx`
12. `src/routes/farmer/repair/$id.tsx`
13. `src/routes/admin/repair/$id.tsx`

### Automated Test Suites
14. `tests/phase-15-hours-and-rls.test.mjs`

### Audit & Implementation Documentation
15. `docs/audits/phase-15/PHASE15_M1_HIGH_01_REMEDIATION_PLAN.md`
16. `docs/audits/phase-15/PHASE15_M1_HIGH_01_IMPLEMENTATION_REPORT.md`

*(Note: Per non-negotiable governance boundaries, zero Git staging or commits have been performed. All changes remain unstaged in working directory awaiting Project Owner instructions).*

---

## 9. Conclusion & Readiness

Finding **M1-HIGH-01** is completely remediated, statically validated, compiled, and verified across all PostgreSQL 17 topologies with 460/460 tests passing and 0 failures. The solution fulfills every architectural principle established in Revision R3, maintains strict zero-remote safety invariants, and leaves the development baseline intact.

**Task 5 Execution Status:** **COMPLETE (SELF-VERIFIED PASS)**  
**Awaiting:** Project Owner review and formal sign-off.
