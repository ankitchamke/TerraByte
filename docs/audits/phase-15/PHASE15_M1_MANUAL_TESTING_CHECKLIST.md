# TerraByte — Phase 15 Milestone M1 Manual Testing Checklist

**Date:** 2026-11-09  
**Scope:** Local verification of Phase 15 Milestone M1 (Operating-Hour Ledger & Governance, Option A & `'REQUESTED'` Lock, Server Lifecycle & `decline_repair_request()` RPCs, `submit_workshop_dropoff_repair()` Hardening, `equipment` DAC/RLS & Strategy B Auth Restoration)  
**Target Environment:** Local app + Local PostgreSQL 17 only (do **not** test against staging `ubqgvhcfmrvnmrbllcom` or production `hwdrypkvszwrcraujctw`)

---

## Preconditions

- [ ] Local Supabase PG17 instance has all `47` migrations applied (`#01..#46` + [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](../../../supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql)).
- [ ] Seeded demo personas accessible (`farmer.nagpur@terrabyte.demo`, `tech.nagpur@terrabyte.demo`, `admin.nagpur@terrabyte.demo`).
- [ ] Browser DevTools Console + Network tab open to verify HTTP/RPC behavior and zero runtime errors.

---

## Section 1 — Authentication & Strategy B Registration (`on_auth_user_created`)

- [ ] **AUTH-M1-01 (Farmer Self-Signup):** Register a fresh farmer account with Strategy B user metadata (`full_name`, `role: 'farmer'`, `phone`, `village`). Confirm `public.profiles`, `public.profile_contacts`, and `public.profile_auth_secrets` are created with decoupled UUIDs (`profiles.id != auth.users.id`) and `role = 'farmer'`.
- [ ] **AUTH-M1-02 (Technician Self-Signup & Single Admin Bell Notification):** Register a fresh technician (`role: 'technician'`). Confirm `public.technician_profiles` exists with `is_verified = false`, `rating = NULL`, and Service Centre Admin notifications contain **1** pending verification notification linking to `/admin/technicians`.
- [ ] **AUTH-M1-03 (Role Escalation Block):** Attempt self-signup supplying metadata `role: 'admin'`. Verify resulting profile role is clamped strictly to `'farmer'`.
- [ ] **AUTH-M1-04 (Pre-Provisioned Admin Stub):** Provision a stub via SQL/Admin RPC with `role = 'admin'`, then sign up with matching email. Confirm linked profile retains `'admin'` without creating a duplicate profile row.

---

## Section 2 — Farmer Portal Fleet & Operating-Hour Workflows

- [ ] **FARM-M1-01 (Fleet View & Optional Primary Crop):** Open `/farmer/equipment`. Verify each machine displays its whole-hour integer `operating_hours` badge (e.g., `420 hrs`) and optionally edit/save `primary_crop` and `photo_url` on `/farmer/equipment/$id`.
- [ ] **FARM-M1-02 (Allowed vs. Blocked Direct Equipment Writes):** Confirm saving `photo_url`/`primary_crop` succeeds (`200/204`), whereas attempting via console/API client to `supabase.from('equipment').update({ status: 'In Repair', operating_hours: 999 })` fails with PostgreSQL `42501` permission denied.
- [ ] **FARM-M1-03 (Monotonic Forward Hour Log):** On `/farmer/equipment/$id`, open the Log Operating Hours modal, enter a higher integer reading (e.g., `+15` hours) with optional note, and submit. Verify header counter updates immediately and Meter Audit History appends a `'FARMER_LOG'` row (`previous_hours -> recorded_hours`).
- [ ] **FARM-M1-04 (Downward Correction Request Flow):** Open the Log Operating Hours modal and enter a value strictly *less* than current hours. Confirm UI automatically transitions into the Downward Correction mode, enforces a reason `>= 10` characters, submits a `'PENDING'` correction without altering the live meter, and renders the pending badge in Correction Requests.
- [ ] **FARM-M1-05 (Trilingual EN / HI / MR & Identity Preservation):** Toggle language selector across `EN`, `हिं`, and `म` on `/farmer/equipment` and `/farmer/equipment/$id`. Verify all M1 labels, buttons, empty states, and modals render clean Devanagari with zero raw `phase15.*` key strings and zero horizontal overflow on `320px`/`375px` mobile viewports, while brand/model/numbers remain intact.
- [ ] **FARM-M1-06 (Server-Authoritative Breakdown Intake, Drop-Off & Cancel):**
  - Submit an immobile **Doorstep** breakdown on `/farmer/report-breakdown`: confirm ticket reaches `'REQUESTED'`, `equipment.status = 'In Repair'`, and `equipment.is_immobile = true` atomically.
  - Submit a mobile **Workshop Drop-Off** repair: confirm `submit_workshop_dropoff_repair()` grants 24h bay reservation and `equipment.status = 'In Repair'`, while attempting drop-off for an immobile tractor fails closed (`IMMOBILE_LOCK`).
  - Cancel the unassigned `'REQUESTED'` breakdown as the farmer: verify atomic restoration to `Operational` / `is_immobile = false`.

---

## Section 3 — Technician Pre-Acceptance `'REQUESTED'` Lock, Decline & Completion

- [ ] **TECH-M1-01 (Pre-Acceptance `'REQUESTED'` Lock UI & API):** Assign a repair to the demo technician so status is `'REQUESTED'`. Open `/technician/job/$id`:
  - Verify the amber lock banner appears (*Accept repair before updating hours or notes*).
  - Verify `TechnicianHoursCard` is hidden.
  - Verify attempts to submit repair notes (`addRepairNote()` / `tb-store`), checklists, or direct `record_equipment_hours` RPC fail with `'REQUESTED'` rejection (`42501` / error toast).
- [ ] **TECH-M1-02 (`decline_repair_request()` RPC Migration):** On the `'REQUESTED'` job, click **Decline job**, enter a decline reason, and confirm:
  - Repair resets to `status = 'REQUESTED'`, `technician_id = NULL`, and includes technician ID in `declined_by`.
  - `'REQUESTED'` audit entry is recorded in `repair_timeline`.
  - Farmer and Admin both receive decline notifications.
  - Former declining technician loses RLS read/write access on the repair's notes and quotes (`repair_assignment_history` remains intact).
- [ ] **TECH-M1-03 (Post-Acceptance Workflow Hours & Correction):** Assign and click **Accept job**. Confirm `TechnicianHoursCard` appears for `'ACCEPTED'` / `'QUOTE_PENDING'` / `'QUOTE_REVISED'` / `'IN_PROGRESS'` / `'WAITING_FOR_PARTS'`:
  - Submit a higher integer reading (`TECHNICIAN_WORKFLOW`) -> verify `equipment_hour_logs` records `repair_request_id = repair.id`.
  - Submit a lower reading -> verify downward correction creates a `'PENDING'` row with `repair_request_id = repair.id`.
- [ ] **TECH-M1-04 (Atomic Completion, `service_history` & Post-Terminal Lock):** Advance an approved quote repair to `IN_PROGRESS`, run operational load testing (`Start testing` -> `is_testing = true`), ensure no blocking `PENDING` depot requisitions exist, enter completion notes (plus `tested = true`), and click **Complete & sign off**:
  - Verify `complete_repair()` atomically sets `repair_requests.status = 'COMPLETED'`, updates `equipment.status = 'Operational'` (when no other active repairs exist), clears `is_immobile = false` only if no other immobile open repair exists, and creates an immutable `service_history` record (`INV-TB-*`) with itemized parts formatted cleanly (`Copper Brush Set ×2`, `labour_cost`, `total_cost`).
  - Confirm subsequent attempts to log hours against the `'COMPLETED'` `repair_request_id` are rejected.
- [ ] **TECH-M1-05 (Work-Hold `'CANCELLATION_REQUESTED'` Lock):** Request governed cancellation on an active repair. Confirm technician hour logging, downward corrections, and notes are blocked while `status = 'CANCELLATION_REQUESTED'`, then verify Admin cancellation approval restores/preserves custody & immobility cleanly.

---

## Section 4 — Option A Custody Separation (Workshop Owner / Manager)

- [ ] **FAC-M1-01 (Workshop Check-In Custody Without Hour Submission):** Sign in as an active Facility `OWNER` or `MANAGER` (who is **not** the ticket's `assigned_technician_id`). Check in an arriving Workshop Drop-Off tractor on `/admin/facilities` (`execute_workshop_dropoff_checkin`):
  - Confirm official receipt (`RCP-TB-YYYYMMDD-XXXX`) is generated and custody transitions cleanly.
  - Confirm the non-assigned Facility `OWNER`/`MANAGER` sees **no** meter submission input on check-in and that invoking `record_equipment_hours()` from PostgreSQL / API fails closed (`42501`).

---

## Section 5 — Service Centre Admin Governance (`/admin`)

- [ ] **ADMIN-M1-01 (No Routine Hour Log Form & Bell Filter):** Sign in as `admin.nagpur@terrabyte.demo` and open `/admin`.
  - Verify `<HourGovernancePanel />` renders an explicit notice that Administrators cannot submit routine hour logs (attempting `record_equipment_hours()` as admin raises `42501`).
  - Open the Admin notification bell and verify pending hour correction requests appear and link to `/admin`.
- [ ] **ADMIN-M1-02 (Approve / Reject & Stale Correction Auto-Reject):**
  - Approve a valid pending downward correction -> verify `equipment.operating_hours` updates and an `'ADMIN_CORRECTION'` ledger entry appends while preserving the original log row untouched.
  - Reject another pending correction -> verify `operating_hours` remains unchanged.
  - Submit a downward correction (`400h`), log a routine upward reading (`450h`) on the same machine, then click **Approve** as Admin -> verify PostgreSQL auto-rejects with `STALE_CORRECTION_REQUEST` rather than rolling back newer hours.
- [ ] **ADMIN-M1-03 (Bounded Audited Moderation — `TYPO_REVERSAL` vs. `METER_REPLACEMENT`):**
  - Attempt `adminModerateEquipmentHours` with a reason `< 15` chars -> verify rejection.
  - Attempt category `METER_REPLACEMENT` without `evidence_reference` (`< 5` chars) -> verify rejection (`chk_meter_replacement_evidence` / validation).
  - Submit `METER_REPLACEMENT` (`0h`, `reason >= 15` chars, `evidence_reference = 'JOB-CLUSTER-09'`) -> verify `equipment.operating_hours = 0`, `equipment.baseline_hours = 0`, `equipment.baseline_established_at = CURRENT_DATE`, `'ADMIN_CORRECTION'` log created, and farmer receives a transparency notification.

---

## Section 6 — Database & Teardown Regression Sanity

- [ ] **DB-M1-01 (Dynamic 25-Table RLS Check):** Confirm every `public.*` table (`25` total post-M1) has `rowsecurity = true` and at least `1` RLS policy (`23` Phase 1–14 + `equipment_hour_logs` + `equipment_hour_corrections`).
- [ ] **DB-M1-02 (Multi-Repair Immobility Preservation):** Keep 2 open immobile repairs on 1 tractor; complete/cancel repair #1 -> confirm `equipment.is_immobile` stays `true` until repair #2 also reaches a terminal/non-immobile state.
- [ ] **DB-M1-03 (Account Deletion & Demo Reset Hygiene):** Run automated test check (`npm test` -> `tests/phase-15-hours-and-rls.test.mjs`) confirming hard-delete & anonymization paths inside `delete_user_account()` produce zero FK `23503` failures and `reset_demo_data()` preserves non-demo farmer equipment and logs.
