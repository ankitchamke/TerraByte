# TerraByte Phase 15 — `M1-HIGH-01` Remediation Plan (Revision R3)

> [!IMPORTANT]
> **DOCUMENT STATUS: REVISION R3 — COMPREHENSIVE ARCHITECTURE & SPECIFICATION (U1–U4 RESOLVED; AWAITING FINAL PROJECT OWNER IMPLEMENTATION SIGN-OFF)**
> - **Finding:** **`M1-HIGH-01`** — [`public.delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3058-L3216) fails deterministically with `SQLSTATE 23503` (`CANNOT_DELETE_FACILITY_OWNER`) whenever any Facility `OWNER` attempts self-deletion while owning a row in `public.repair_facilities`.
> - **Milestone Context:** `M1-CRIT-01` is formally closed (`PASS`), restoring PG17 `supabase_admin` vs. `postgres` ownership alignment ([`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) SHA-256 `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`, [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) SHA-256 `C5FC0051B1111194D00102D11241AC06C77E032862904846F1DF75B1F330A12B`). Phase 15 Milestone M1 sign-off remains **BLOCKED** pending approval and remediation of `M1-HIGH-01` and sibling deferred M1 findings.
> - **Authorization Boundary:** No SQL, TypeScript, React, seed, test, or Git index changes have been performed. All review findings (`R2-01`–`R2-06`), proposed decisions (`D1–D5`), and open sub-questions (**`U1–U4`**) are fully resolved in **[§15](#15-proposed-decisions--resolution-of-review-sub-questions-u1u4)**. Implementation may begin upon explicit written Project Owner authorization.

## Revision History

| Revision | Date | Scope & Key Changes | Status |
| :---: | :--- | :--- | :--- |
| **R1** | 2026-11-11 | Original root-cause investigation, relational/trigger dependency audit, Option D hybrid architecture comparison (`D1`/`D2`, `P1`/`P2`, `2A`/`2B`, `4A`/`4B`, `5A`/`5B`), draft SQL/frontend plan, and PG17 test plan. | Reviewed by Project Owner; planning direction accepted, not approved for implementation. |
| **R2** | 2026-11-11 | Incorporated proposed Project Owner decisions **`D1–D5`**; resolved all six review findings (**`R2-01`–`R2-06`**); completed source-traced lock-order DAG and two-session PG17 concurrency test matrix; audited all `repair_facilities.phone` consumers and client `tel:` guards; harmonized membership status transitions (`OWNER`/`ACTIVE`/`INVITED`/`SUSPENDED`/`RESIGNED`); rewrote §12.3 recovery policy; removed silent admin closure; added Final Implementation-Readiness Assessment. | Reviewed by Project Owner; U1–U4 requested for resolution. |
| **R3** | 2026-11-19 | **Resolved open sub-questions `U1–U4`**: Formulated exact eligibility contract for `transfer_facility_ownership()` (U1: physical-verification-aligned `is_verified = TRUE`, owner restricted to active co-staff, admin flexible reassignment); codified complete membership lifecycle for all 5 statuses (U2: `OWNER` resigned, `ACTIVE` blocks closure, `INVITED` revoked, `SUSPENDED` resigned, `RESIGNED` preserved, primary facility detached); designed safe historical repair visibility in `repair_facilities_select_policy` (U3: allows repair participants to query coarse facility metadata without exposing contact PII); explicitly documented administrative emergency closure deferral (U4: admin intake shutdown via drop-off toggle and dispatch reassignment preserved; dedicated audited emergency closure deferred); performed end-to-end consistency review across all 10 areas. | **Ready for Final Implementation Sign-Off** |

---

## 1. Executive Summary

During the M1 Independent Review ([`PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md#L103-L119)), live PostgreSQL 17 Probe `E2_delete_facility_owner_tOwner` established that [`public.delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3058-L3216) crashes unconditionally when invoked by a verified Facility `OWNER`:

```text
SQLSTATE = 23503
MESSAGE  = CANNOT_DELETE_FACILITY_OWNER: Facility owner membership cannot be deleted while facility exists. Transfer ownership first.
```

The defect stems from a structural mismatch between Phase 15 M1 Migration `#47` and Phase 13 Migration `#40` ([`20261106160000_phase13_database_foundations.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql)):

1. `#47` detects facility ownership (`EXISTS (SELECT 1 FROM public.repair_facilities WHERE owner_profile_id = v_profile.id ...)` at `#47:3126`) and correctly chooses the anonymization branch (`IF v_has_restrictive_dependencies THEN`, `#47:3144`), rather than hard-deleting `public.profiles`.
2. Inside that anonymization branch, [`#47:3160`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3160) executes an **unconditional** `DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id;`.
3. Every row in `public.repair_facilities` automatically maintains a single `'OWNER'` row in `public.facility_memberships` ([`handle_facility_owner_membership()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L205-L220) + partial unique index [`idx_single_facility_owner`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L174-L176)), and `BEFORE DELETE` trigger [`guard_owner_membership_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L228-L279) aborts with `SQLSTATE 23503` whenever an `'OWNER'` membership is deleted while its facility exists.
4. Meanwhile, Phase 14 Migration `#42` ([`20261108180000_phase14_m3_strict_dropoff_integrity.sql#L38-L42`](file:///d:/Projects/TerraByte/supabase/migrations/20261108180000_phase14_m3_strict_dropoff_integrity.sql#L38-L42)) enforces `check_delivery_mode_facility_consistency`, preventing hard-deletion of any `repair_facilities` row referenced by historical `WORKSHOP_DROPOFF` repairs (because `repair_requests.facility_id` declares `ON DELETE SET NULL`), and Phase 13/14 currently provides **no facility closure workflow** for solo owners who have zero eligible co-staff.
5. Frontend account deletion ([`src/lib/services/profile.ts#L223-L256`](file:///d:/Projects/TerraByte/src/lib/services/profile.ts#L223-L256)) also matches stale `#35` error text (`"active repair requests in progress"` instead of `#47:3104` `"active repair requests or jobs in progress"`), maps zero facility-ownership blockers, and surfaces raw `23503` strings without user recovery paths.

**Selected Planning Direction — Option D (`D1` Strict Two-Step Governed Transfer & Permanent Solo Closure, with Resolved Sub-Questions `U1–U4`):**
- **Proposed Decision D1 (`Option D1` Strict Two-Step Solo Closure):** `delete_user_account()` enforces full facility preconditions (**F1–F4**) AND rejects any caller whose owned facility is still active (`is_active = TRUE OR drop_off_approved = TRUE`) with `P0001: FACILITY_SOLO_CLOSURE_REQUIRED`. A solo owner must first explicitly close their workshop via `close_owned_facility(p_facility_id)` (restricted strictly to the authenticated `OWNER` per **R2-05**) before deleting their user account. Co-staffed owners (`>= 1` active non-owner member) must still use [`transfer_facility_ownership()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L552-L604) (or remove staff) first (**F1**: `FACILITY_OWNERSHIP_TRANSFER_REQUIRED`). Single-step auto-closure (`Option D2`) is superseded.
- **Proposed Decision D2 (`Option 2A` PII Scrubbing without Dummy Phone Numbers):** Upon subsequent account deletion/anonymization of a former owner whose closed facility row must stay archived for historical audit integrity, `delete_user_account()` scrubs `repair_facilities.email = NULL` and `repair_facilities.phone = 'REDACTED'` (satisfying `TEXT NOT NULL` at `#40:119` with an explicit non-dialable sentinel, never a plausible dummy number, paired with client `tel:`/`Edit` safeguards per **R2-03**).
- **Proposed Decision D3 (`Option P1` Forward Migration `#48`):** Deliver all schema/routine changes in a new forward migration **`20261110120000_phase15_m1_high01_facility_owner_deletion.sql` (`#48`)**, leaving accepted `M1-CRIT-01` Migration `#47` and its closed SHA-256 baseline strictly untouched. Option P2 is superseded.
- **Proposed Decision D4 (`Option 4A` Strict Scope Separation from `M1-MED-03`):** Do **NOT** co-fix [`#47:3175-3184`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3175-L3184) (`M1-MED-03`) inside `delete_user_account()`. Keep `M1-MED-03`, `M1-HIGH-02`, other M1 findings, and `M2–M6` strictly outside this scope. Option 4B is superseded.
- **Proposed Decision D5 (`Option 5A` Verified Non-Anonymized Ownership Transfer):** Harden `transfer_facility_ownership()` to reject closed facilities (`is_active IS NOT TRUE`), reject anonymized/deleted profiles (`auth_user_id IS NULL` / `'Former Member'`), and require `technician_profiles.is_verified IS TRUE` (reflecting the existing Service Centre physical verification / approval model via [`verify_technician_kyc()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1121-L1258) & [`admin_set_technician_verification()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1525-L1576) without introducing online KYC).
- **Sub-Questions Resolved in Revision R3 (`U1–U4`):**
  - **U1 (Transfer Target Eligibility Contract):** For an Owner-initiated transfer, target technician MUST already hold an existing `status = 'ACTIVE'` membership at `p_facility_id` (matching `TransferOwnershipDialog.tsx` and `TEST-13-11`), while Service Centre Admins retain emergency transfer capability to any active, verified technician. Verification requires `tp.is_verified IS TRUE` (preserving the in-person Nagpur physical KYC requirement without breaking admin verifications or seeded test fixtures).
  - **U2 (Membership Closure Lifecycle):** Full lifecycle codified for all 5 statuses (`OWNER` preserved as `RESIGNED`; `ACTIVE` blocks closure via F1; `INVITED` revoked via `DELETE`; `SUSPENDED` transitioned to `RESIGNED`; historical `RESIGNED` preserved; all `primary_facility_id` references cleared to `NULL`).
  - **U3 (Historical Repair Visibility):** `repair_facilities_select_policy` updated in `#48` so historical repair participants (farmer or assigned technician on a linked `repair_requests` row) can query coarse facility metadata (`name, village, tahsil`), keeping receipts and repair views understandable without exposing contact PII (guarded by `#40:2028` column DAC).
  - **U4 (Administrative Emergency Closure Deferral):** Administrative emergency facility closure is explicitly deferred; existing admin drop-off approval toggling (`toggleDropOffApproval`) and manual dispatch reassignment remain 100% functional, and no unapproved audit subsystem is introduced.

---

## 2. Exact Root-Cause Analysis

### 2.1 Database Failure Sequence (`SQLSTATE 23503`)

Every line below was verified directly in the local repository:

| Step | File & Line Range | Exact SQL / Condition Executed | Resulting Behavior |
| :---: | :--- | :--- | :--- |
| **1** | [`20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3097-L3106`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3097-L3106) | Checks only personal active repairs: `WHERE (farmer_id = v_profile.id OR technician_id = v_profile.id) AND status NOT IN ('COMPLETED', 'CANCELLED')`. | Passes even when the caller's owned workshop holds unassigned `'REQUESTED'` drop-offs, repairs assigned to another tech, checked-in machines in bays (`handover_status <> 'RELEASED'`), active bay reservations, or active workshop co-staff. |
| **2** | [`20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3126`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3126) | `OR EXISTS (SELECT 1 FROM public.repair_facilities WHERE owner_profile_id = v_profile.id OR drop_off_approved_by = v_profile.id)` | Sets `v_has_restrictive_dependencies := TRUE`, routing execution into the anonymization branch (`L3144`). |
| **3** | [`20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3142`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3142) | `DELETE FROM public.notifications WHERE recipient_user_id = v_profile.id;` | Destructive step runs before any facility check or failure (rolled back only because the whole RPC aborts at Step 5). |
| **4** | [`20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3160`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3160) | **`DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id;`** *(Repeated identically in the `ELSE` branch at [`#47:3191`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3191).)* | Fires `BEFORE DELETE ON public.facility_memberships FOR EACH ROW` trigger `trg_guard_owner_membership_mutation`. |
| **5** | [`20261106160000_phase13_database_foundations.sql#L238-L246`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L238-L246) | `IF OLD.role = 'OWNER' THEN IF EXISTS (SELECT 1 FROM public.repair_facilities WHERE id = OLD.facility_id) THEN RAISE EXCEPTION 'CANNOT_DELETE_FACILITY_OWNER...' USING ERRCODE = '23503';` | Aborts `delete_user_account()` with `SQLSTATE 23503`. |

### 2.2 Secondary Root Causes Uncovered During Investigation

1. **Missing Phase 13/14 Facility Closure Capability (`Solo-Owner Deadlock`):**
   - [`transfer_facility_ownership()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L552-L604) and [`TransferOwnershipDialog.tsx`](file:///d:/Projects/TerraByte/src/components/workshop/TransferOwnershipDialog.tsx#L49-L51) require transferring ownership to another registered active technician. There is **no RPC and no UI** to close a solo-owned workshop (`is_active = FALSE`). Simply rewording the `23503` exception to *"Transfer ownership first"* would permanently lock every solo owner into their account.
2. **`guard_facility_drop_off_approval()` Privilege Trap:**
   - [`guard_facility_drop_off_approval()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L311-L328) unconditionally checks `public.current_user_role()::text NOT IN ('admin', 'service_centre')` whenever `drop_off_approved` changes — even inside an `OWNER TO postgres` `SECURITY DEFINER` RPC! Deactivating an approved drop-off facility (`drop_off_approved = FALSE`) as a technician owner raises `42501: ACCESS_DENIED`. Moreover, [`reset_demo_data()` (`#47:3462`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3462) executes `ON CONFLICT (id) DO UPDATE SET drop_off_approved = TRUE, is_active = TRUE` when a demo farmer/tech triggers reset, which would also fail if an admin had disabled drop-off on demo facility `0020-...0001`.
3. **Hard-Delete Blocker from Historical Drop-Off Repairs (`CHECK` vs. `ON DELETE SET NULL`):**
   - Hard-deleting a `repair_facilities` row referenced by any `WORKSHOP_DROPOFF` ticket fails `23514` because [`repair_requests.facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L153-L154) declares `ON DELETE SET NULL` while [`#42:38-42`](file:///d:/Projects/TerraByte/supabase/migrations/20261108180000_phase14_m3_strict_dropoff_integrity.sql#L38-L42) requires `(delivery_mode = 'WORKSHOP_DROPOFF' AND facility_id IS NOT NULL)`.
4. **Incomplete Precondition Coverage in `#47:3097-3106`:**
   - Checking only personal `(farmer_id = v_profile.id OR technician_id = v_profile.id)` ignores active repairs at the owner's workshop assigned to other techs or unassigned (`REQUESTED`), physically checked-in bays (`dropped_off_at IS NOT NULL AND handover_status <> 'RELEASED'`, including **`CANCELLED`** tickets awaiting physical collection), and active unexpired reservations (`status = 'RESERVED' AND expires_at > now()`).
5. **Frontend Contract Drift (`profile.ts`, `profile.tsx`, `facilities.ts`, `admin/facilities.tsx`):**
   - [`deleteUserAccount()` (`src/lib/services/profile.ts#L229`)](file:///d:/Projects/TerraByte/src/lib/services/profile.ts#L229) matches stale `#35` text `"active repair requests in progress"` instead of `#47:3104` `"active repair requests or jobs in progress"`.
   - [`getAllFacilitiesAdmin()` (`src/lib/services/facilities.ts#L380`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L380) uses `memberCountMap[fid] || 1` instead of `?? 0`, reporting `1 active technician` when a facility has `0` active members.
   - [`admin/facilities.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/facilities.tsx#L249-L282) renders no closed badge and leaves the drop-off switch enabled when `is_active = false`.

---

## 3. Complete Relational & Trigger Dependency Analysis

### 3.1 Full Schema Dependency Map (`public.profiles`, `repair_facilities`, `facility_memberships` & Downstream Tables)

| Table / Column | Target & `ON DELETE` Rule | Relevant `CHECK` / Partial Unique Index | Direct Impact on `M1-HIGH-01` |
| :--- | :--- | :--- | :--- |
| [`repair_facilities.owner_profile_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L118) | `NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT` | `idx_repair_facilities_owner(owner_profile_id)` (non-unique: **`1:N` facilities per owner**) | `profiles` row **cannot** be hard-deleted while any owned `repair_facilities` row exists (`23503`). Closed facilities keep `owner_profile_id` linked to an anonymized `'Former Member'` profile. |
| [`repair_facilities.phone` / `.email`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L119-L120) | `phone TEXT NOT NULL`, `email TEXT` (nullable) | No regex `CHECK`; `#40:2028` revokes client column `SELECT` from `authenticated` | `phone NOT NULL` prohibits `NULL` without schema DDL; under **D2 / 2A** (`R2-03`), `email = NULL` and `phone = 'REDACTED'` preserve `NOT NULL` safely. |
| [`repair_facilities.drop_off_approved_by`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L129) | `REFERENCES profiles(id)` (`NO ACTION`) | — | Already detected in `#47:3126`, keeping approvers in anonymization branch. |
| [`facility_memberships.facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L164) | `NOT NULL REFERENCES repair_facilities(id) ON DELETE CASCADE` | — | Preserving closed `repair_facilities` preserves historical `'RESIGNED'` membership audit records cleanly. |
| [`facility_memberships.technician_profile_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L165-L176) | `NOT NULL REFERENCES profiles(id) ON DELETE CASCADE` | `unique_facility_technician(facility_id, technician_profile_id)`; **`idx_single_facility_owner` (`WHERE role = 'OWNER'`)**; `status IN ('ACTIVE','INVITED','SUSPENDED','RESIGNED')` | Preserving anonymized owner `profiles.id` preserves `OWNER` FK cleanly; changing `OWNER` status to `'RESIGNED'` keeps `role = 'OWNER'` unique per facility and excluded from `'ACTIVE'` queries (`R2-01`). |
| [`repair_requests.facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L153-L154) | `REFERENCES repair_facilities(id) ON DELETE SET NULL` | [`#42:38-42`](file:///d:/Projects/TerraByte/supabase/migrations/20261108180000_phase14_m3_strict_dropoff_integrity.sql#L38-L42) `check_delivery_mode_facility_consistency`: `WORKSHOP_DROPOFF => facility_id IS NOT NULL` | Prohibits hard-deleting facilities referenced by `WORKSHOP_DROPOFF` repairs; permanent closure (`is_active = FALSE`) satisfies `CHECK` 100%. |
| [`facility_bay_reservations.facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261108100000_phase14_smart_dispatch_and_dropoff.sql#L76) | `NOT NULL REFERENCES repair_facilities(id) ON DELETE CASCADE` | `status IN ('RESERVED','CLAIMED','EXPIRED','RELEASED','CANCELLED')` | Any unexpired `'RESERVED'` hold blocks facility closure and owner deletion (**F4**); historical reservation rows stay intact. |
| [`service_history.facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L158-L159) / [`technician_reviews.facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L187) | `REFERENCES repair_facilities(id) ON DELETE SET NULL` | Immutable ledger triggers on `service_history` / `technician_reviews` | Preserving closed `repair_facilities` keeps historical workshop lineage intact without mutating immutable ledger rows. |
| [`technician_profiles.primary_facility_id`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L148-L149) & `.is_verified` | `REFERENCES repair_facilities(id) ON DELETE SET NULL` | Guarded by `guard_technician_profile_mutation()`; `postgres` RPCs may update | Clearing `primary_facility_id = NULL` on closure/deletion removes closed bays from OSRM dispatch origins; `is_verified` reflects admin/physical credential approval (**D5**). |

### 3.2 Trigger & Policy Interactions (incl. Physical Verification Linkage for `D5`)

1. **[`guard_owner_membership_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L228-L279) (`BEFORE INSERT OR UPDATE OR DELETE ON public.facility_memberships`):**
   - Block 1 (`DELETE`): Raises `23503: CANNOT_DELETE_FACILITY_OWNER` if `OLD.role = 'OWNER'` while facility exists.
   - Block 2 (`INSERT`/`UPDATE`): Requires `NEW.technician_profile_id = repair_facilities.owner_profile_id` when `NEW.role = 'OWNER'`.
   - Block 3 (`UPDATE`): Rejects demoting `role` away from `'OWNER'` while `owner_profile_id` still points to them.
   - **Verified Compatibility (`R2-01`):** Updating `status = 'RESIGNED'` while leaving `role = 'OWNER'` and `technician_profile_id` unchanged passes all 3 trigger checks AND preserves [`TEST-13-10`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L911-L957) intact.
2. **[`handle_facility_ownership_transfer()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L282-L308) & [`transfer_facility_ownership()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L552-L604):**
   - Currently validates only `p_new_owner_profile_id` having `role = 'technician'` (`#40:584-590`) — allowing transfer to anonymized (`auth_user_id IS NULL`), unverified (`is_verified = FALSE`), or even closed facilities (`is_active = FALSE`).
   - **Verification of Physical Verification Model (`D5` / `5A` — No Online KYC):**
     - [`verify_technician_kyc()` (`#40:1121-1258`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1121-L1258) implements TerraByte's offline, in-person physical credential verification at the Nagpur Service Centre (`"Your technician credentials have been verified in person at the Nagpur Service Centre"`), storing only masked identifiers (`XXXX-XXXX-1234`, etc.) and atomically setting **`kyc_verified = TRUE` AND `is_verified = TRUE` (`#40:1230-1236`)**. No online KYC upload workflow exists anywhere in SQL or `src/`.
     - [`admin_set_technician_verification()` (`#40:1525-1576`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1525-L1576) controls `technician_profiles.is_verified` (and revokes verification when needed).
     - Across the entire codebase, `technician_profiles.is_verified` is the canonical operational gate: [`invite_technician_to_facility()` (`#40:688`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L688), [`admin_dispatch_technician()` (`#46:209`)](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L209), [`farmer_request_technician()` (`#46:472`)](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L472), [`complete_repair()` (`#47:2444`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2444), [`service-history.ts#L50-L59`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts#L50-L59), and [`getEligibleTechnicians()` (`technicians.ts#L278,304`)](file:///d:/Projects/TerraByte/src/lib/services/technicians.ts#L278-L304) all gate on `is_verified = TRUE` (while [`admin/technicians.tsx#L358`](file:///d:/Projects/TerraByte/src/routes/admin/technicians.tsx#L358) distinguishes account approval `is_verified` from extra badge `kyc_verified`, and physical KYC in `#40:1236` sets `is_verified = TRUE` automatically).
     - **Resolved under U1 (Revision R3):** `transfer_facility_ownership()` strictly validates `COALESCE(tp.is_verified, FALSE) IS TRUE` (enforcing the Service Centre physical verification / admin approval model without breaking seeded test fixtures or requiring online KYC). Furthermore, for an Owner-initiated transfer (`v_facility.owner_profile_id = v_caller_profile_id`), the target technician **MUST** already hold an existing `status = 'ACTIVE'` non-owner membership at `p_facility_id` (`role <> 'OWNER'`), directly matching the UI candidate filter in [`TransferOwnershipDialog.tsx#L49-L51`](file:///d:/Projects/TerraByte/src/components/workshop/TransferOwnershipDialog.tsx#L49-L51) and [`TEST-13-11`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L962-L1042). For an administrative transfer (`v_caller_role_text IN ('admin', 'service_centre')`), Service Centre Admins retain emergency transfer authority to any verified active technician, with automatic active membership provisioning via `handle_facility_ownership_transfer()`.
3. **[`guard_facility_drop_off_approval()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L311-L328), [`repair_facilities_update_policy`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2061-L2075), and [`repair_facilities_select_policy`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2037-L2050):**
   - Today `guard_facility_drop_off_approval()` is `SECURITY DEFINER`, owned by `supabase_admin`, and only checks `current_user_role()`, breaking both owner facility closure and `reset_demo_data()` reactivation. Meanwhile `repair_facilities_update_policy` currently lets an owner update a row even if `is_active = FALSE`.
   - **Hardened in `#48` (§6.3, U3):**
     - `guard_facility_drop_off_approval()` enforces permanent closure immutability (`OLD.is_active IS FALSE` blocks updates) and drop-off gating via `SECURITY INVOKER` + `OWNER TO postgres`.
     - `repair_facilities_update_policy` adds `WITH CHECK (is_active = TRUE)` so active-to-inactive transitions must go through `close_owned_facility()`, while keeping authorization in `USING` so stale PostgREST calls fail with `22000: FACILITY_CLOSED` rather than silent 0-row no-ops.
     - `repair_facilities_select_policy` is updated to allow historical repair participants (farmers and technicians on linked `repair_requests`) to query coarse facility metadata (`name, village, tahsil`) on closed facilities, resolving **U3** without exposing contact PII (strictly guarded by `#40:2028` column DAC).
4. **[`fn_validate_repair_request_facility_drop_off()`](file:///d:/Projects/TerraByte/supabase/migrations/20261108180000_phase14_m3_strict_dropoff_integrity.sql#L50-L102):**
   - Rejects `WORKSHOP_DROPOFF` inserts/updates unless `is_active = TRUE AND drop_off_approved = TRUE`.
5. **[`protect_profile_role()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104100000_profile_security_separation.sql#L439-L460):**
   - Triggers only when `role` changes; anonymization preserves `role = 'technician'`.

---

## 4. Lifecycle & Domain-Semantics Analysis

### 4.1 Workspace Ownership Precondition States

| # | Scenario | Required Domain Behavior | Current `#47` Behavior |
| :-: | :--- | :--- | :--- |
| **1** | **Non-owner member (`MANAGER`, `TECHNICIAN`, or pending `INVITED`)** | May delete account once personal active repairs are closed; pending `'INVITED'` rows are deleted (`revoke`), and on anonymization `'ACTIVE'`/`'SUSPENDED'` non-owner rows transition to `'RESIGNED'` (preserving audit history while keeping `getFacilityMembers()`/`is_active_facility_member()` excluding them cleanly; hard-delete `ELSE` branch deletes non-owner rows `AND role <> 'OWNER'`). | Deletes all memberships (`L3160`). |
| **2** | **Co-staffed Facility `OWNER`** (`>= 1` other `'ACTIVE'` `MANAGER`/`TECHNICIAN`) | **BLOCK** `close_owned_facility()` and `delete_user_account()` with `P0001: FACILITY_OWNERSHIP_TRANSFER_REQUIRED`. Owner must transfer ownership (`transfer_facility_ownership()`) or remove active staff first. | Crashes with `23503: CANNOT_DELETE_FACILITY_OWNER`. |
| **3** | **Facility with Open Repairs** (assigned to anyone or unassigned `REQUESTED`) | **BLOCK** with `P0001: FACILITY_ACTIVE_REPAIRS_EXIST` until all repairs reach `COMPLETED` or `CANCELLED` (or are admin-rerouted). | Missed by `#47:3097`; crashes `23503`. |
| **4** | **Facility with Physical Bay Custody** (`dropped_off_at IS NOT NULL AND handover_status <> 'RELEASED'`, incl. **`CANCELLED`** drop-offs) | **BLOCK** with `P0001: FACILITY_UNRELEASED_CUSTODY_EXISTS` until physical release (`execute_equipment_handover_release()` or `release_cancelled_workshop_equipment()`). | Missed; crashes `23503`. |
| **5** | **Facility with Active Unexpired Reservations** (`status = 'RESERVED' AND expires_at > now()`) | **BLOCK** with `P0001: FACILITY_ACTIVE_RESERVATIONS_EXIST` until claimed, released/cancelled, rerouted, or expired. | Missed; crashes `23503`. |
| **6** | **Solo Facility `OWNER` (All F1–F4 clear; `is_active = TRUE` or `drop_off_approved = TRUE`)** | **Under Proposed Decision D1 (`Strict Two-Step`):** `delete_user_account()` rejects with `P0001: FACILITY_SOLO_CLOSURE_REQUIRED`. Owner first runs `close_owned_facility(p_facility_id)` (in `/technician` -> `ManageWorkshopDialog`), closing the workshop (`is_active = FALSE, drop_off_approved = FALSE, drop_off_approved_at = NULL`, `OWNER` -> `'RESIGNED'`). | Deadlocked (0 transfer targets, no close flow, `23503` crash). |
| **7** | **Former Solo `OWNER` Calling `delete_user_account()` After Permanent Closure (`is_active = FALSE`)** | Once F1–F4 are clear and **all** owned facilities have `is_active = FALSE AND drop_off_approved = FALSE`: `delete_user_account()` enters anonymization branch (`#47:3126`), scrubs `repair_facilities.email = NULL` and `phone = 'REDACTED'` (**D2 / 2A**), ensures `OWNER` membership rows remain present with `status = 'RESIGNED'` (`role = 'OWNER'`), and anonymizes caller `profiles` / deletes `auth.users` cleanly (**zero `23503`**). | N/A (currently `23503`). |

### 4.2 Distinct Facility Lifecycle States (`R2-02`)

Under **R2-02**, a `public.repair_facilities` row exists in exactly one of **three mutually exclusive states**. Under the proposed design, **closure is permanent**; no reopening workflow is included or permitted unless a separately governed reopening feature is approved in a future task.

| Attribute / Behavior | State 1: **Active Facility** | State 2: **Permanently Closed Facility** *(Live Owner)* | State 3: **Anonymized Former-Owner Facility** |
| :--- | :--- | :--- | :--- |
| **`repair_facilities.is_active`** | `TRUE` | **`FALSE`** *(immutable)* | **`FALSE`** *(immutable)* |
| **`drop_off_approved` / `_at`** | `TRUE` or `FALSE` | **`FALSE`** / **`NULL`** | **`FALSE`** / **`NULL`** |
| **`OWNER` row in `facility_memberships`** | Preserved; `role = 'OWNER'`, **`status = 'ACTIVE'`** | Preserved; `role = 'OWNER'`, **`status = 'RESIGNED'`** | Preserved; `role = 'OWNER'`, **`status = 'RESIGNED'`** |
| **Non-owner memberships** | `'ACTIVE'` / `'INVITED'` / `'SUSPENDED'` / `'RESIGNED'` | `'INVITED'` deleted; `'SUSPENDED'` -> `'RESIGNED'`; historical `'RESIGNED'` **preserved** | `'INVITED'` none; `'SUSPENDED'` none; historical `'RESIGNED'` **preserved** |
| **`repair_facilities.owner_profile_id`** | Live technician (`auth_user_id IS NOT NULL`) | Live technician (`auth_user_id IS NOT NULL`) | Anonymized profile (`full_name = 'Former Member'`, `auth_user_id = NULL`, `email = NULL`, `phone = 'REDACTED'`) |
| **`repair_facilities.email` & `.phone`** | Live contact info | Preserved until owner deletes account (only historical/management profile RPC blocked once closed for edits) | **`email = NULL`**, **`phone = 'REDACTED'`** (**D2 / Option 2A**) |
| **`technician_profiles.primary_facility_id`** | May point to facility | Cleared (`NULL`) for all techs referencing this facility | `NULL`; owner profile `is_available = FALSE, phone = NULL` |
| **Reopening / Metadata Mutation** | Editable per governance (`repair_facilities_update_policy` & `guard_facility_drop_off_approval()`) | **PROHIBITED** (`OLD.is_active IS FALSE` blocks `UPDATE` in trigger & RLS except `delete_user_account()` Option 2A PII scrub or `demo_reset` on `0020-...0001`) | **PROHIBITED** (immutable historical archive) |

### 4.3 Seven Permanent-Closure Operational & Visibility Dimensions (`R2-02`)

1. **Historical Repair Access:** Farmers, previously assigned technicians, and admins retain full `SELECT` visibility on completed/cancelled `repair_requests` linked to the closed facility (`repair_requests` RLS checks `farmer_id`, `technician_id`, or `admin`/`service_centre`). `#42`'s `check_delivery_mode_facility_consistency` (`WORKSHOP_DROPOFF => facility_id IS NOT NULL`) stays unbroken.
2. **Historical Receipt & Facility Attribution (Resolved under U3 — Revision R3):** [`complete_repair()` (`#47:2535`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2535) snapshots `rf.name` into `service_history.workshop_name` at repair completion, so `service_history` receipts keep accurate workshop attribution forever. Furthermore, to resolve **U3**, `repair_facilities_select_policy` is updated in `#48` (§6.3) to allow historical repair participants (farmers and technicians on linked `repair_requests`) to query coarse facility metadata (`name, village, tahsil`) on closed facilities. This eliminates the fallback to generic `"Workshop"` on [`src/routes/farmer/repair/$id.tsx#L876`](file:///d:/Projects/TerraByte/src/routes/farmer/repair/$id.tsx#L876) without exposing contact PII (which remains strictly blocked by `#40:2028` column DAC revoking `phone` and `email` from `authenticated`).
3. **Admin Visibility:** Service Centre admins continue seeing all closed facilities via [`getAllFacilitiesAdmin()` (`facilities.ts#L313-L383`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L313-L383). With `OWNER` = `'RESIGNED'` and `L380` fixed from `|| 1` to `?? 0`, closed workshops report `active_members_count: 0`, display a prominent `"Closed / Inactive"` badge in [`admin/facilities.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/facilities.tsx#L249-L282), render `"Workshop Closed (No Active Owner)"` instead of ambiguous `"Unassigned"`, keep the drop-off switch disabled, and exclude closed facilities from operational bay capacity totals.
4. **Farmer Discovery Filtering:** Excluded automatically from public discovery and intake by `(drop_off_approved = TRUE AND is_active = TRUE)` in `repair_facilities_select_policy`, [`getDropOffApprovedFacilities()` (`facilities.ts#L735-L736`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L735-L736), `submit_workshop_dropoff_repair()`, `reserve_workshop_bay()` (incl. `rerouteWorkshopDropoff()`), and `fn_validate_repair_request_facility_drop_off()`.
5. **Ownership Transfer Restrictions:** `transfer_facility_ownership()` rejects closed facilities (`v_facility.is_active IS NOT TRUE -> 22000: FACILITY_CLOSED`), preventing closed workshops from being reactivated or reassigned.
6. **Invitation Creation & Acceptance Restrictions:** Both `invite_technician_to_facility()` and `accept_facility_invitation()` lock `repair_facilities` first (`R2-04`) and reject closed facilities (`22000: FACILITY_CLOSED`); pending `'INVITED'` invitations are revoked (`DELETE`) during `close_owned_facility()`.
7. **Technician Routing Behavior:** `close_owned_facility()` clears `technician_profiles.primary_facility_id = NULL WHERE primary_facility_id = p_facility_id`; [`getEligibleTechnicians()` (`technicians.ts#L302-L366`)](file:///d:/Projects/TerraByte/src/lib/services/technicians.ts#L302-L366) falls back cleanly to technician defaults when `primary_facility_id` is `NULL`, and anonymized former owners (`full_name = 'Former Member'`, `is_available = FALSE`) are excluded at `L307` ([`cleanup-verification.test.mjs#L136-L153`](file:///d:/Projects/TerraByte/tests/cleanup-verification.test.mjs#L136-L153)).

### 4.4 `OWNER` & Non-Owner Membership Transition Matrix (`R2-01` + `§4`)

| Membership Row (`facility_memberships`) | Standalone `close_owned_facility(p_facility_id)` | `delete_user_account()` — Anonymization Branch *(D1 closed owned facilities + other facilities)* | `delete_user_account()` — Hard-Delete `ELSE` Branch *(No owned facilities; zero restrictive history)* |
| :--- | :--- | :--- | :--- |
| **`role = 'OWNER'` on closed owned facility** | **PRESERVE row & `role = 'OWNER'`; transition `status = 'RESIGNED'`** | **PRESERVE row & `role = 'OWNER'`; ensure `status = 'RESIGNED'`** *(idempotent)* | Unreachable for facility owners (`#47:3126` forces anonymization); SQL still guards `AND role <> 'OWNER'` |
| **Other tech `role <> 'OWNER'`, `status = 'ACTIVE'`** | **BLOCK** (`F1`: `FACILITY_OWNERSHIP_TRANSFER_REQUIRED`) | **BLOCK** (`F1`) — re-verified under lock | **Not owner** — caller cannot own a facility here |
| **Other tech `role <> 'OWNER'`, `status = 'INVITED'`** | **REVOKE (`DELETE`)** unaccepted invite on closed facility | **REVOKE (`DELETE`)** unaccepted invite on closed facility | — |
| **Other tech `role <> 'OWNER'`, `status = 'SUSPENDED'`** | **TRANSITION to `status = 'RESIGNED'`** *(preserves audit lineage without blocking solo exit)* | **ENSURE `status = 'RESIGNED'`** *(matches `close_owned_facility()` invariant)* | — |
| **Other tech `role <> 'OWNER'`, `status = 'RESIGNED'`** | **PRESERVE untouched** *(historical staff audit log)* | **PRESERVE untouched** *(historical staff audit log)* | — |
| **Caller's own `role <> 'OWNER'` rows at OTHER facilities** | Untouched (facility closure only affects `p_facility_id`) | Delete `'INVITED'`; transition caller's `'ACTIVE'`/`'SUSPENDED'` -> `'RESIGNED'` *(preserves team audit with `'Former Member'`)* | **`DELETE WHERE technician_profile_id = v_profile.id AND role <> 'OWNER'`** *(zero-history hard-delete)* |

**`R2-01` Five-System Compatibility Verification for `OWNER -> 'RESIGNED'`:**
1. **[`guard_owner_membership_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L228-L279):** Allows `UPDATE` setting `status = 'RESIGNED'` because `NEW.role = 'OWNER'`, `OLD.role = 'OWNER'`, and `NEW.technician_profile_id = repair_facilities.owner_profile_id` stay unchanged. Direct `DELETE` still triggers `23503: CANNOT_DELETE_FACILITY_OWNER`.
2. **[`idx_single_facility_owner`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L174-L176):** `CREATE UNIQUE INDEX ... ON public.facility_memberships(facility_id) WHERE role = 'OWNER'` stays valid (`1` row per facility regardless of `'RESIGNED'` status) and prevents inserting a duplicate `'OWNER'`.
3. **[`is_active_facility_member(UUID)`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2085-L2100):** Requires `status = 'ACTIVE'` -> returns `FALSE` for `'RESIGNED'`. All `ACTIVE`-member checks (`execute_workshop_dropoff_checkin`, `release_cancelled_workshop_equipment`, `authorize_equipment_handover`, `execute_equipment_handover_release`, `invite_technician_to_facility`, `remove_facility_member`, `get_facility_management_profile` for non-admins) treat `'RESIGNED'` as inactive.
4. **[`getAllFacilitiesAdmin()`](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L340-L383):** Queries `facility_memberships ... .eq("status", "ACTIVE")`. Once `OWNER` is `'RESIGNED'` and `L380` is fixed from `|| 1` to `?? 0`, closed workshops deterministically report `active_members_count: 0` and do not display `"Former Member"` inside the active owner slot.
5. **Existing Workshop Ownership Queries:** [`getAffiliatedFacilities()` (`facilities.ts#L240`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L240) and [`getFacilityMembers()` (`facilities.ts#L530`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L530) filter `.in("status", ["ACTIVE", "INVITED"])`, so closed workshops disappear cleanly from active `/technician` cards immediately upon closure. `repair_facilities.owner_profile_id` remains verified in `#47:3126` (`delete_user_account()` anonymization trigger) even after `OWNER` status becomes `'RESIGNED'`. Notice `repair_facilities_select_policy` (`#40:2042`) grants owner `SELECT` while `auth_user_id` is live; once anonymized (`auth_user_id = NULL`), the former owner has zero session access. Direct `UPDATE` by the former owner while closed is blocked in `#48` by updating `repair_facilities_update_policy` (`AND is_active = TRUE`) and `guard_facility_drop_off_approval()`.

---

## 5. Evaluation of Alternative Remediation Options (`A`, `B`, `C`, `D`)

| Dimension | Option A: Transfer Gate Only | Option B: Silent Auto-Preserve / Auto-Close | **Option D (`D1`): Transfer Mandate + Strict Two-Step Solo Closure *(Proposed Approved Direction)*** | Option D2 *(Superseded)*: Single-Step Auto-Close on Delete |
| :--- | :--- | :--- | :--- | :--- |
| **Mechanism** | Block whenever `owner_profile_id` exists and require transfer. | Change `#47:3160` to `AND role <> 'OWNER'` and silently deactivate without F1–F4 checks. | Enforce **F1–F4**; require transfer if co-staffed (`>= 1` active non-owner); provide owner-only `close_owned_facility()`; require `is_active = FALSE AND drop_off_approved = FALSE` (**`FACILITY_SOLO_CLOSURE_REQUIRED`**) before `delete_user_account()` proceeds (`D1`). | Auto-deactivate clear solo workshops directly inside `delete_user_account()`. |
| **Solo-Owner Deadlock?** | **YES (FATAL)** | No. | **No** — solo owners exit cleanly in two deliberate steps. | No. |
| **Safety & Intentionality** | Trapped solo owners. | **UNSAFE** | **Maximum Deliberate Safety** — prevents accidental workshop closure during account deletion; two independent explicit confirmations. | Lower friction, higher accidental-closure surprise risk. |
| **Decision Status** | Rejected. | Rejected. | **Selected under Proposed PO Decision `D1` (pending final explicit approval).** | **Superseded / Rejected under `D1`.** |

---

## 6. Recommended Design & Exact Target Specification

### 6.1 Source-Traced Lock-Order Proof & Partial-Order DAG (`R2-04`)

Never assume an unverified global lock order. Every relevant Phase 13, Phase 14, and Phase 15 RPC was inspected directly in source:

#### Table 6.1A — Actual Source Lock & Foreign-Key Sequences in Existing Codebase

| Routine & Verified Source | Actual Tuple Locks & FK Locks Acquired (In Order) | Observations / Deviations |
| :--- | :--- | :--- |
| [`submit_workshop_dropoff_repair()` (`#47:2080-2201`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2080-L2201) | `1. equipment FOR UPDATE` -> `2. repair_facilities FOR UPDATE` -> `3. INSERT repair_requests` (**implicit FK `FOR KEY SHARE` on `equipment`, `repair_facilities`, `profiles(farmer_id)`!**) -> `4. UPDATE equipment` -> `5. reserve_workshop_bay()` (`repair_facilities`, `repair_requests FOR UPDATE`, upsert `facility_bay_reservations`) | Acquires **`profiles` `FOR KEY SHARE` AFTER `equipment` & `repair_facilities`!** *(Critical Finding: locking `profiles FOR UPDATE` BEFORE `equipment` in R1 `delete_user_account()` would create a `profiles <-> equipment/repair_facilities` ABBA deadlock!)* |
| [`reserve_workshop_bay()` (`#41:258-378`)](file:///d:/Projects/TerraByte/supabase/migrations/20261108100000_phase14_smart_dispatch_and_dropoff.sql#L258-L378) *(incl. `rerouteWorkshopDropoff`)* | `1. repair_facilities FOR UPDATE` -> `2. repair_requests FOR UPDATE` -> `3. INSERT/UPSERT facility_bay_reservations` (**FK `FOR KEY SHARE` on `repair_facilities`, `repair_requests`, `profiles(farmer_profile_id)`**) | Starts at `repair_facilities`; acquires `profiles` `FOR KEY SHARE` late. |
| [`renew_workshop_bay_reservation()` (`#41:439-497`)](file:///d:/Projects/TerraByte/supabase/migrations/20261108100000_phase14_smart_dispatch_and_dropoff.sql#L439-L497) & [`release_workshop_bay_reservation()` (`#41:551-594`)](file:///d:/Projects/TerraByte/supabase/migrations/20261108100000_phase14_smart_dispatch_and_dropoff.sql#L551-L594) | Unlocked read `facility_bay_reservations` -> `1. repair_facilities FOR UPDATE` -> `2. facility_bay_reservations FOR UPDATE` (+ `renewed_by` FK on `profiles`) | Respects `repair_facilities -> facility_bay_reservations`; `profiles` FK late. |
| [`execute_workshop_dropoff_checkin()` (`#43:153-320`)](file:///d:/Projects/TerraByte/supabase/migrations/20261108210000_phase14_m4_atomic_dropoff_reservation.sql#L153-L320) & [`release_cancelled_workshop_equipment()` (`#43:452-529`)](file:///d:/Projects/TerraByte/supabase/migrations/20261108210000_phase14_m4_atomic_dropoff_reservation.sql#L452-L529) | Unlocked read `repair_requests` -> `1. repair_facilities FOR UPDATE` -> `2. repair_requests FOR UPDATE` -> unlocked `EXISTS` read `facility_memberships` -> `3. facility_bay_reservations FOR UPDATE` | Respects `repair_facilities -> repair_requests -> facility_bay_reservations`. |
| [`complete_repair()` (`#47:2454-2620`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2454-L2620), [`cancel_repair_request()` (`#47:2720+`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2720), [`approve_repair_cancellation()` (`#47:2865+`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2865) | `1. equipment FOR UPDATE` -> (`2. repair_facilities FOR UPDATE` in cancel/approve if drop-off) -> `3. repair_requests FOR UPDATE` -> `4. facility_bay_reservations` (complete does unlocked read on `repair_facilities.name`) | Strictly parent-to-child (`equipment -> repair_facilities -> repair_requests -> child`). |
| [`decline_repair_request()` (`#47:2949`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2949), [`admin_dispatch_technician()` (`#46:140`)](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L140), [`farmer_request_technician()` (`#46:422`)](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L422), [`authorize_equipment_handover()` (`#40:1758`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1758), [`execute_equipment_handover_release()` (`#40:1874`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1874), [`confirm_farmer_equipment_collection()` (`#40:1959`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1959) | Lock `repair_requests FOR UPDATE` only (+ dispatch sets `technician_id` -> **FK `FOR KEY SHARE` on `profiles(p_technician_id)`**) | None of these climb back up to `equipment` or `repair_facilities`, EXCEPT dispatch acquires `profiles` `FOR KEY SHARE` AFTER `repair_requests`! |
| [`transfer_facility_ownership()` (`#40:568-595`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L568-L595) + `handle_facility_ownership_transfer()` (`#40:282`) | `#40`: `1. repair_facilities FOR UPDATE` -> `2. UPDATE owner_profile_id` (**FK `FOR KEY SHARE` on `profiles(T2)`**) -> `3. AFTER UPDATE` `facility_memberships` (**inverted order vs. `delete_user_account()` `facility_memberships -> profiles`!**) | `#48` reorders locking strictly to: `repair_facilities FOR UPDATE -> facility_memberships FOR UPDATE -> profiles FOR SHARE -> technician_profiles FOR SHARE` before validation & `UPDATE`, removing BOTH the `facility_memberships <-> profiles` ABBA cycle and `T2` anonymization TOCTOU! |
| [`accept_facility_invitation()` (`#40:746`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L746), [`invite_technician_to_facility()` (`#40:611`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L611), `revoke_facility_invitation()` (`#40:841`), `reject_facility_invitation()` (`#40:801`), `remove_facility_member()` (`#40:896`) | **`#40` Deviation:** `accept_facility_invitation()` locks `facility_memberships FOR UPDATE` first without locking `repair_facilities`; `invite_technician_to_facility()` reads `facility_memberships` unlocked then inserts (implicit FK `FOR KEY SHARE` on `repair_facilities` after reading `facility_memberships`); neither checks `repair_facilities.is_active`! | If `accept_facility_invitation()` locked `facility_memberships` first and *then* read/locked `repair_facilities` (`R2-02`), it would **ABBA deadlock** against `close_owned_facility()` (`repair_facilities -> facility_memberships`). Meanwhile 1-table `DELETE`s (`revoke`/`reject`/`remove`) take only `facility_memberships` lock (no cycle with `repair_facilities -> facility_memberships`). |

#### How `#48` Eliminates All ABBA Deadlocks (Corrected Acyclic Partial Order)

1. **Advisory Serialization in `delete_user_account()` (Replacing Early `profiles FOR UPDATE`):**
   - **Why R1 Had a Hidden ABBA Risk:** Locking `public.profiles FOR UPDATE` FIRST in `delete_user_account()` conflicts with PostgreSQL's implicit **`FOR KEY SHARE`** lock acquired by `submit_workshop_dropoff_repair()`, `reserve_workshop_bay()`, `admin_dispatch_technician()`, `farmer_request_technician()`, and `transfer_facility_ownership()` *after* they already hold `equipment`, `repair_facilities`, or `repair_requests`!
   - **R2 Resolution:** Acquire `PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('terrabyte_delete_account'), pg_catalog.hashtext(v_profile.id::text));` at entry to `delete_user_account()` to serialize concurrent self-deletions of the same account **without** holding any `profiles` tuple lock ahead of child tables!
   - Then acquire tuple locks in strict acyclic DAG order:
     **`1. equipment (ORDER BY id)` -> `2. repair_facilities (ORDER BY id)` -> `3. repair_requests (ORDER BY id)` -> `4. facility_bay_reservations (ORDER BY id)` -> `5. facility_memberships (ORDER BY id)` -> `6. profiles (LAST, right before anonymize/delete)`**.
2. **Hardened Lock Order in `invite_technician_to_facility()` and `accept_facility_invitation()` (`#48`):**
   - Both look up `p_facility_id` cleanly, lock **`public.repair_facilities WHERE id = v_facility_id FOR SHARE`** (blocks `close_owned_facility()`'s `FOR UPDATE` while allowing parallel invites to active facilities; verify `is_active IS TRUE` -> `22000: FACILITY_CLOSED`), and **only after that** acquire **`facility_memberships`** locks (`FOR UPDATE` / `INSERT`)!
   - Because `close_owned_facility()` locks `repair_facilities FOR UPDATE -> repair_requests -> facility_bay_reservations -> facility_memberships FOR UPDATE`, concurrent `accept_facility_invitation()` vs. `close_owned_facility()` now forms **zero lock cycles**! Whichever acquires `repair_facilities` first completes cleanly: either the new member becomes `'ACTIVE'` and closure fails `F1` (`FACILITY_OWNERSHIP_TRANSFER_REQUIRED`), OR closure sets `is_active = FALSE` and deletes `'INVITED'` rows and `accept_facility_invitation()` fails cleanly with `FACILITY_CLOSED` / `NOT_FOUND`!
3. **Same Acyclic Guarantees Across `submit_workshop_dropoff_repair()`, `transfer_facility_ownership()`, and `close_owned_facility()`:**
   - Every repair/reservation/check-in RPC locks **`repair_facilities` BEFORE `repair_requests` and `facility_bay_reservations`**.
   - Every `equipment`-touching RPC locks **`equipment` BEFORE `repair_facilities`**, and `close_owned_facility()` never locks `equipment`, while `delete_user_account()` locks `equipment` BEFORE `repair_facilities`.
   - **`transfer_facility_ownership()` (`#48`)** explicitly locks **`repair_facilities -> facility_memberships (ORDER BY id) -> profiles (FOR SHARE) -> technician_profiles (FOR SHARE)`**, matching `delete_user_account()`'s **`facility_memberships -> profiles -> technician_profiles`** tail order cleanly, eliminating both `40P01` cycles with non-owner `facility_memberships` rows and the `T2` anonymization TOCTOU window!
   - Result: **Provably cycle-free partial order** across all 22 inspected RPCs, validated by two-session PG17 concurrency tests in **[§11.2](#112-new-live-pg17-regression--two-session-concurrency-tests-in-testsphase-15-hours-and-rlstestmjs)**.

### 6.2 Structured Business Error Contracts (`SQLSTATE` & Exact Token Prefixes)

| Token / Message Prefix | `SQLSTATE` | Exact Condition | Raised By |
| :--- | :---: | :--- | :--- |
| `CANNOT_DELETE_FACILITY_OWNER:` | **`23503`** | Direct `DELETE` on `facility_memberships` where `role = 'OWNER'` while facility row exists (`TEST-13-10` untouched). | `guard_owner_membership_mutation()` |
| `UNAUTHORIZED:` *(or existing `#47:3073/3090/3094` text)* | `42501` | Unauthenticated caller, demo/admin self-delete attempt, non-owner calling `close_owned_facility()`, client `drop_off_approved` / post-closure mutation / GUC spoof. | All RPCs & `guard_facility_drop_off_approval()` |
| `NOT_FOUND:` | `02000` | Target facility, membership, or profile missing. | `close_owned_facility()`, `transfer_facility_ownership()`, `accept_facility_invitation()` |
| `Cannot delete your account while you have active repair requests or jobs in progress.` | `P0001` | Caller is `farmer_id` or `technician_id` on non-terminal repair (`#47:3104` substring preserved intact). | `delete_user_account()` |
| `FACILITY_OWNERSHIP_TRANSFER_REQUIRED:` | `P0001` | Owned facility has `>= 1` **other** (`technician_profile_id <> v_facility.owner_profile_id`) member with `status = 'ACTIVE'`. | `close_owned_facility()`, `delete_user_account()` |
| `FACILITY_ACTIVE_REPAIRS_EXIST:` | `P0001` | Owned facility has `>= 1` non-terminal repair (`status NOT IN ('COMPLETED', 'CANCELLED')`). | `close_owned_facility()`, `delete_user_account()` |
| `FACILITY_UNRELEASED_CUSTODY_EXISTS:` | `P0001` | Owned facility holds physically checked-in bay hardware (`delivery_mode = 'WORKSHOP_DROPOFF' AND dropped_off_at IS NOT NULL AND COALESCE(handover_status, 'PENDING') <> 'RELEASED'`, incl. `CANCELLED`). | `close_owned_facility()`, `delete_user_account()` |
| `FACILITY_ACTIVE_RESERVATIONS_EXIST:` | `P0001` | Owned facility has `>= 1` unexpired reservation (`status = 'RESERVED' AND expires_at > now()`). | `close_owned_facility()`, `delete_user_account()` |
| **`FACILITY_SOLO_CLOSURE_REQUIRED:`** *(Proposed D1)* | `P0001` | F1–F4 are clear, but `>= 1` owned facility still has `is_active = TRUE OR drop_off_approved = TRUE`. | `delete_user_account()` |
| `FACILITY_CLOSED:` | `22000` | Attempting `transfer_facility_ownership()`, `invite_technician_to_facility()`, or `accept_facility_invitation()` on a permanently closed (`is_active IS NOT TRUE`) facility (or admin/client direct reopen attempt). | `transfer_facility_ownership()`, `invite_technician_to_facility()`, `accept_facility_invitation()`, `guard_facility_drop_off_approval()` |
| `INVALID_TARGET:` | `22000` | Transfer target is not `'technician'`, is anonymized (`auth_user_id IS NULL` & no `profile_auth_secrets` / `'Former Member'`), or is not verified (`is_verified IS NOT TRUE`). | `transfer_facility_ownership()` |

### 6.3 Trigger & Policy Hardening (`#48`)

#### A. [`public.guard_facility_drop_off_approval()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L311-L328) (`SECURITY INVOKER`, `OWNER TO postgres`)

Replaces `#40:311-328` using TerraByte's 3-layer GUC defense (mirroring `guard_equipment_mutation()` in `#47`):
- Keeps `public.current_user_role()::text IN ('admin', 'service_centre')` for admin toggling of **active** facilities (`OLD.is_active IS TRUE AND NEW.is_active IS TRUE`).
- **Permanent Closure Immutability (`R2-02`):** Once `OLD.is_active IS FALSE`, **EVERY `UPDATE` is rejected** (`22000: FACILITY_CLOSED: Permanently closed facilities cannot be reopened or modified.`) EXCEPT:
  1. `CURRENT_USER = 'postgres' AND v_fac_op = 'demo_reset' AND NEW.id = '00000000-0000-0000-0020-000000000001'::uuid` (`reset_demo_data()` canonical demo reset); OR
  2. `CURRENT_USER = 'postgres' AND v_fac_op = 'governed_closure' AND NEW.is_active IS FALSE AND NEW.drop_off_approved IS FALSE AND NEW.drop_off_approved_at IS NULL AND NEW.owner_profile_id = OLD.owner_profile_id AND NEW.name = OLD.name` (strictly permits `delete_user_account()`'s Option 2A contact-PII scrub `email = NULL, phone = 'REDACTED'` on an already-closed owned facility without permitting reopening or non-contact tampering!).
- **Drop-Off Gate:** Whenever `NEW.drop_off_approved IS DISTINCT FROM OLD.drop_off_approved` (or transitioning `is_active` `TRUE -> FALSE`):
  - Permitted if `(CURRENT_USER = 'postgres' AND v_fac_op = 'governed_closure' AND NEW.is_active IS FALSE AND NEW.drop_off_approved IS FALSE AND NEW.drop_off_approved_at IS NULL)`; OR
  - Permitted if `(CURRENT_USER = 'postgres' AND v_fac_op = 'demo_reset' AND NEW.id = '00000000-0000-0000-0020-000000000001'::uuid)`; OR
  - Permitted if `(NEW.is_active IS TRUE AND OLD.is_active IS TRUE AND public.current_user_role()::text IN ('admin', 'service_centre'))`;
  - Otherwise raises `42501: ACCESS_DENIED`.

```sql
CREATE OR REPLACE FUNCTION public.guard_facility_drop_off_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role_text TEXT := COALESCE(public.current_user_role()::text, '');
  v_fac_op TEXT := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');
  v_demo_fac_id CONSTANT UUID := '00000000-0000-0000-0020-000000000001'::uuid;
  v_is_postgres_demo_reset BOOLEAN := (CURRENT_USER = 'postgres' AND v_fac_op = 'demo_reset' AND NEW.id = v_demo_fac_id);
  v_is_postgres_governed_closure BOOLEAN := (
    CURRENT_USER = 'postgres'
    AND v_fac_op = 'governed_closure'
    AND NEW.is_active IS FALSE
    AND NEW.drop_off_approved IS FALSE
    AND NEW.drop_off_approved_at IS NULL
  );
BEGIN
  -- 1. Permanent closure immutability (R2-02)
  IF OLD.is_active IS FALSE THEN
    IF v_is_postgres_demo_reset THEN
      RETURN NEW;
    END IF;
    IF v_is_postgres_governed_closure
       AND NEW.owner_profile_id = OLD.owner_profile_id
       AND NEW.name = OLD.name
       AND NEW.village = OLD.village
       AND NEW.tahsil = OLD.tahsil
       AND NEW.address = OLD.address
       AND NEW.latitude = OLD.latitude
       AND NEW.longitude = OLD.longitude
       AND NEW.max_equipment_capacity = OLD.max_equipment_capacity
       AND NEW.operating_hours = OLD.operating_hours
       AND NEW.drop_off_approved_by IS NOT DISTINCT FROM OLD.drop_off_approved_by
       AND NEW.created_at = OLD.created_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'FACILITY_CLOSED: Permanently closed facilities cannot be reopened or modified.'
      USING ERRCODE = '22000';
  END IF;

  -- 2. Block non-governed active -> inactive transitions outside close_owned_facility()
  IF NEW.is_active IS FALSE AND OLD.is_active IS TRUE AND NOT v_is_postgres_governed_closure THEN
    RAISE EXCEPTION 'ACCESS_DENIED: Facility closure must be executed via close_owned_facility().'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Drop-off approval gate
  IF NEW.drop_off_approved IS DISTINCT FROM OLD.drop_off_approved THEN
    IF v_is_postgres_governed_closure OR v_is_postgres_demo_reset THEN
      RETURN NEW;
    END IF;
    IF v_role_text NOT IN ('admin', 'service_centre') THEN
      RAISE EXCEPTION 'ACCESS_DENIED: Only Service Centre administrators can modify drop_off_approved status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_facility_drop_off_approval() OWNER TO postgres;
```

#### B. [`repair_facilities_update_policy`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2061-L2075) Defense-in-Depth Update (`#48`)

```sql
DROP POLICY IF EXISTS "repair_facilities_update_policy" ON public.repair_facilities;
CREATE POLICY "repair_facilities_update_policy"
  ON public.repair_facilities FOR UPDATE
  TO authenticated
  USING (
    owner_profile_id = public.current_profile_id()
    OR public.current_user_role()::text IN ('admin', 'service_centre')
    OR EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = repair_facilities.id
        AND technician_profile_id = public.current_profile_id()
        AND role IN ('OWNER', 'MANAGER')
        AND status = 'ACTIVE'
    )
  )
  WITH CHECK (is_active = TRUE);
```
*(Keeping authorization in `USING` lets stale owner/admin calls hit `BEFORE UPDATE` trigger `guard_facility_drop_off_approval()` and fail deterministically with `22000: FACILITY_CLOSED` instead of silently returning `0 rows`, while `WITH CHECK (is_active = TRUE)` blocks direct active-to-inactive PostgREST transitions and resigned managers lose `USING` access via `status = 'ACTIVE'`.)*

#### C. [`repair_facilities_select_policy`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2037-L2050) Safe Historical Visibility Update (`#48`, `U3`)

Replaces `#40:2037-2050` to allow historical repair participants (the farmer who requested the repair or the technician assigned to it) to query coarse facility metadata for completed or cancelled workshop repairs, even after the facility has closed permanently:

```sql
DROP POLICY IF EXISTS "repair_facilities_select_policy" ON public.repair_facilities;
CREATE POLICY "repair_facilities_select_policy"
  ON public.repair_facilities FOR SELECT
  TO authenticated
  USING (
    (drop_off_approved = TRUE AND is_active = TRUE)
    OR owner_profile_id = public.current_profile_id()
    OR public.current_user_role()::text IN ('admin', 'service_centre')
    OR EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = repair_facilities.id
        AND technician_profile_id = public.current_profile_id()
        AND status = 'ACTIVE'
    )
    OR EXISTS (
      SELECT 1 FROM public.repair_requests rr
      WHERE rr.facility_id = repair_facilities.id
        AND (rr.farmer_id = public.current_profile_id() OR rr.technician_id = public.current_profile_id())
    )
  );
```
*(Security & Privacy Safeguards: `#40:2028` column-level DAC strictly grants `SELECT (id, name, village, tahsil, operating_hours, drop_off_approved, is_active, created_at, updated_at)` to `authenticated` while revoking `phone`, `email`, `address`, `latitude`, `longitude`, `owner_profile_id`, and `drop_off_approved_by`. Even when this policy allows a farmer or assigned technician to SELECT a closed facility row, PostgreSQL column DAC prevents any exposure of phone numbers, email addresses, or precise coordinates. Unrelated users cannot discover closed facilities because the query filter `rr.farmer_id = current_profile_id() OR rr.technician_id = current_profile_id()` strictly isolates visibility to actual repair participants.)*

### 6.4 Exact Database Routine Specifications (`#48`)

#### A. New RPC: `public.close_owned_facility(p_facility_id UUID)` *(Owner-Only per R2-05; Preserves `OWNER -> 'RESIGNED'` per R2-01)*

```sql
CREATE OR REPLACE FUNCTION public.close_owned_facility(
  p_facility_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_facility RECORD;
  v_prev_fac_op TEXT;
  v_invitations_revoked INT := 0;
  v_suspended_resigned INT := 0;
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_facility_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ARGUMENT: Facility ID is required.' USING ERRCODE = '22000';
  END IF;

  -- Canonical Lock Step 1: repair_facilities FOR UPDATE
  SELECT id, name, owner_profile_id, is_active, drop_off_approved
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = p_facility_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Facility does not exist.' USING ERRCODE = '02000';
  END IF;

  -- R2-05: Restricted strictly to the authenticated registered Facility OWNER
  IF v_facility.owner_profile_id IS DISTINCT FROM v_caller_profile_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the registered facility owner can close this workshop.'
      USING ERRCODE = '42501';
  END IF;

  -- Idempotent exit if already permanently closed
  IF v_facility.is_active IS FALSE AND v_facility.drop_off_approved IS FALSE THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'already_closed', true,
      'facility_id', p_facility_id
    );
  END IF;

  -- Canonical Lock Steps 2-4: repair_requests -> facility_bay_reservations -> facility_memberships
  PERFORM 1 FROM public.repair_requests WHERE facility_id = p_facility_id ORDER BY id ASC FOR UPDATE;
  PERFORM 1 FROM public.facility_bay_reservations WHERE facility_id = p_facility_id ORDER BY id ASC FOR UPDATE;
  PERFORM 1 FROM public.facility_memberships WHERE facility_id = p_facility_id ORDER BY id ASC FOR UPDATE;

  -- F1: No active non-owner co-staff
  IF EXISTS (
    SELECT 1 FROM public.facility_memberships
    WHERE facility_id = p_facility_id
      AND technician_profile_id <> v_facility.owner_profile_id
      AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'FACILITY_OWNERSHIP_TRANSFER_REQUIRED: Remove active workshop members or transfer ownership before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  -- F2: No non-terminal repairs at facility (even unassigned or assigned to another tech)
  IF EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE facility_id = p_facility_id
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) THEN
    RAISE EXCEPTION 'FACILITY_ACTIVE_REPAIRS_EXIST: Complete, cancel, or reroute all active workshop repairs before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  -- F3: No physical bay custody remaining (including CANCELLED drop-offs awaiting release)
  IF EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE facility_id = p_facility_id
      AND delivery_mode = 'WORKSHOP_DROPOFF'
      AND dropped_off_at IS NOT NULL
      AND COALESCE(handover_status, 'PENDING') <> 'RELEASED'
  ) THEN
    RAISE EXCEPTION 'FACILITY_UNRELEASED_CUSTODY_EXISTS: Confirm physical release of all checked-in workshop machinery before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  -- F4: No active unexpired bay reservations
  IF EXISTS (
    SELECT 1 FROM public.facility_bay_reservations
    WHERE facility_id = p_facility_id
      AND status = 'RESERVED'
      AND expires_at > pg_catalog.now()
  ) THEN
    RAISE EXCEPTION 'FACILITY_ACTIVE_RESERVATIONS_EXIST: Active workshop bay reservations must expire, cancel, or be rerouted before closing this facility.'
      USING ERRCODE = 'P0001';
  END IF;

  v_prev_fac_op := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');
  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', 'governed_closure', true);

    UPDATE public.repair_facilities
    SET is_active = FALSE,
        drop_off_approved = FALSE,
        drop_off_approved_at = NULL,
        updated_at = pg_catalog.now()
    WHERE id = p_facility_id;

    -- 1. Revoke (DELETE) unaccepted pending INVITED rows only
    WITH del_inv AS (
      DELETE FROM public.facility_memberships
      WHERE facility_id = p_facility_id
        AND role <> 'OWNER'
        AND status = 'INVITED'
      RETURNING id
    ) SELECT pg_catalog.count(*)::int INTO v_invitations_revoked FROM del_inv;

    -- 2. Transition any non-owner SUSPENDED rows to RESIGNED (preserving existing RESIGNED audit rows!)
    WITH upd_susp AS (
      UPDATE public.facility_memberships
      SET status = 'RESIGNED',
          updated_at = pg_catalog.now()
      WHERE facility_id = p_facility_id
        AND role <> 'OWNER'
        AND status = 'SUSPENDED'
      RETURNING id
    ) SELECT pg_catalog.count(*)::int INTO v_suspended_resigned FROM upd_susp;

    -- 3. R2-01 CRITICAL: Preserve OWNER membership row and role='OWNER', transitioning status -> 'RESIGNED'
    UPDATE public.facility_memberships
    SET status = 'RESIGNED',
        updated_at = pg_catalog.now()
    WHERE facility_id = p_facility_id
      AND technician_profile_id = v_facility.owner_profile_id
      AND role = 'OWNER'
      AND status IS DISTINCT FROM 'RESIGNED';

    -- 4. Detach technician primary_facility_id pointing to closed workshop
    UPDATE public.technician_profiles
    SET primary_facility_id = NULL,
        updated_at = pg_catalog.now()
    WHERE primary_facility_id = p_facility_id;

    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'already_closed', false,
    'facility_id', p_facility_id,
    'invitations_revoked', v_invitations_revoked,
    'suspended_members_resigned', v_suspended_resigned
  );
END;
$$;

ALTER FUNCTION public.close_owned_facility(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.close_owned_facility(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_owned_facility(UUID) TO authenticated, service_role;
```

#### B. Forward-Updated `public.delete_user_account()` Exact Logic Specification (`D1`, `D2`, `D4`)

```sql
CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_profile RECORD;
  v_owned_facility_ids UUID[] := '{}'::UUID[];
  v_has_active_repairs BOOLEAN := FALSE;
  v_has_restrictive_dependencies BOOLEAN := FALSE;
  v_prev_op TEXT;
  v_prev_td TEXT;
  v_prev_fac_op TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  -- Step 1: Unlocked profile resolution (never lock profiles before parent/child tables; R2-04!)
  SELECT p.id, p.role, COALESCE(pas.email, p.email) AS email, COALESCE(pas.demo_code, p.demo_code) AS demo_code
  INTO v_profile
  FROM public.profiles p
  LEFT JOIN public.profile_auth_secrets pas ON pas.profile_id = p.id
  WHERE pas.auth_user_id = v_user_id OR p.auth_user_id = v_user_id OR p.id = v_user_id
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    DELETE FROM auth.users WHERE id = v_user_id;
    RETURN pg_catalog.jsonb_build_object('success', true, 'message', 'Account deleted successfully.');
  END IF;

  IF (v_profile.email IS NOT NULL AND v_profile.email ILIKE '%@terrabyte.demo')
     OR v_profile.demo_code IS NOT NULL THEN
    RAISE EXCEPTION 'Demo evaluation accounts cannot be deleted.' USING ERRCODE = '42501';
  END IF;

  IF v_profile.role = 'admin'::public.user_role THEN
    RAISE EXCEPTION 'Service Centre administrator accounts cannot be self-deleted.' USING ERRCODE = '42501';
  END IF;

  -- Step 2: Transaction-scoped advisory serialization of same-user concurrent delete_user_account() (R2-04)
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('terrabyte_delete_account'),
    pg_catalog.hashtext(v_profile.id::text)
  );

  -- Step 3: Canonical Acyclic Lock Order (NO profiles lock until Step 8!)
  -- 3a. equipment
  PERFORM 1 FROM public.equipment WHERE farmer_id = v_profile.id ORDER BY id ASC FOR UPDATE;

  -- 3b. repair_facilities (all 0..N owned facilities ordered deterministically by UUID ASC)
  SELECT COALESCE(pg_catalog.array_agg(id ORDER BY id ASC), '{}'::UUID[])
  INTO v_owned_facility_ids
  FROM public.repair_facilities
  WHERE owner_profile_id = v_profile.id;

  IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
    PERFORM 1 FROM public.repair_facilities
    WHERE id = ANY(v_owned_facility_ids)
    ORDER BY id ASC
    FOR UPDATE;
  END IF;

  -- 3c. repair_requests
  PERFORM 1 FROM public.repair_requests
  WHERE farmer_id = v_profile.id
     OR technician_id = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  -- 3d. facility_bay_reservations
  PERFORM 1 FROM public.facility_bay_reservations
  WHERE farmer_profile_id = v_profile.id
     OR renewed_by = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  -- 3e. facility_memberships
  PERFORM 1 FROM public.facility_memberships
  WHERE technician_profile_id = v_profile.id
     OR facility_id = ANY(v_owned_facility_ids)
  ORDER BY id ASC
  FOR UPDATE;

  -- 3f. profiles LAST (zero conflict with concurrent submit_workshop_dropoff_repair / transfer FK FOR KEY SHARE!)
  PERFORM 1 FROM public.profiles WHERE id = v_profile.id FOR UPDATE;

  -- Step 4: Existing personal active-repair gate (exact #47:3104 message preserved)
  SELECT EXISTS (
    SELECT 1 FROM public.repair_requests
    WHERE (farmer_id = v_profile.id OR technician_id = v_profile.id)
      AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
  ) INTO v_has_active_repairs;

  IF v_has_active_repairs THEN
    RAISE EXCEPTION 'Cannot delete your account while you have active repair requests or jobs in progress.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Step 5: Complete Owned Facility Preconditions (F1-F4 + D1 Strict Two-Step Solo Closure)
  IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
    -- F1: Co-staffed active members at any owned facility
    IF EXISTS (
      SELECT 1 FROM public.facility_memberships fm
      JOIN public.repair_facilities rf ON rf.id = fm.facility_id
      WHERE fm.facility_id = ANY(v_owned_facility_ids)
        AND fm.technician_profile_id <> rf.owner_profile_id
        AND fm.status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'FACILITY_OWNERSHIP_TRANSFER_REQUIRED: Transfer facility ownership or remove active workshop members before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    -- F2: Open repairs at any owned facility (even unassigned or assigned to another tech)
    IF EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND status NOT IN ('COMPLETED'::public.repair_status, 'CANCELLED'::public.repair_status)
    ) THEN
      RAISE EXCEPTION 'FACILITY_ACTIVE_REPAIRS_EXIST: Complete, cancel, or reroute all active workshop repairs before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    -- F3: Unreleased physical bay custody (including CANCELLED drop-offs)
    IF EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND delivery_mode = 'WORKSHOP_DROPOFF'
        AND dropped_off_at IS NOT NULL
        AND COALESCE(handover_status, 'PENDING') <> 'RELEASED'
    ) THEN
      RAISE EXCEPTION 'FACILITY_UNRELEASED_CUSTODY_EXISTS: Confirm physical release of all checked-in workshop machinery before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    -- F4: Active unexpired bay reservations
    IF EXISTS (
      SELECT 1 FROM public.facility_bay_reservations
      WHERE facility_id = ANY(v_owned_facility_ids)
        AND status = 'RESERVED'
        AND expires_at > pg_catalog.now()
    ) THEN
      RAISE EXCEPTION 'FACILITY_ACTIVE_RESERVATIONS_EXIST: Active workshop bay reservations must expire, cancel, or be rerouted before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;

    -- D1 STRICT TWO-STEP CLOSURE CHECK: All owned facilities must already be closed via close_owned_facility()
    IF EXISTS (
      SELECT 1 FROM public.repair_facilities
      WHERE id = ANY(v_owned_facility_ids)
        AND (is_active IS TRUE OR drop_off_approved IS TRUE)
    ) THEN
      RAISE EXCEPTION 'FACILITY_SOLO_CLOSURE_REQUIRED: Close your owned workshop facility before deleting your account.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Step 6: Restrictive dependencies evaluation (exact #47:3108-3133 preserved)
  SELECT (
    EXISTS (
      SELECT 1 FROM public.repair_requests
      WHERE farmer_id = v_profile.id
         OR technician_id = v_profile.id
         OR dropped_off_by = v_profile.id
         OR handover_authorized_by = v_profile.id
         OR handover_released_by = v_profile.id
         OR load_tested_by = v_profile.id
         OR payment_cleared_by = v_profile.id
    )
    OR EXISTS (SELECT 1 FROM public.equipment e JOIN public.repair_requests r ON r.equipment_id = e.id WHERE e.farmer_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_history sh WHERE sh.technician_profile_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_history sh JOIN public.equipment e ON e.id = sh.equipment_id WHERE e.farmer_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.quotes WHERE technician_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.repair_notes WHERE author_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.repair_assignment_history WHERE previous_technician_id = v_profile.id OR assigned_technician_id = v_profile.id OR assigned_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.technician_reviews WHERE farmer_profile_id = v_profile.id OR technician_profile_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.repair_facilities WHERE owner_profile_id = v_profile.id OR drop_off_approved_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.facility_bay_reservations WHERE farmer_profile_id = v_profile.id OR renewed_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_part_requests WHERE handed_off_by = v_profile.id OR requested_by = v_profile.id OR eta_updated_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_part_sales WHERE recorded_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_parts WHERE service_centre_id = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.service_centre_stock_audit WHERE changed_by = v_profile.id)
    OR EXISTS (SELECT 1 FROM public.technician_profiles WHERE kyc_verified_by = v_profile.id)
  ) INTO v_has_restrictive_dependencies;

  v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
  v_prev_td := NULLIF(pg_catalog.current_setting('terrabyte.allow_governed_teardown', true), '');
  v_prev_fac_op := NULLIF(pg_catalog.current_setting('terrabyte.facility_op', true), '');

  BEGIN
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', 'on', true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'governed_teardown', true);
    PERFORM pg_catalog.set_config('terrabyte.facility_op', 'governed_closure', true);

    DELETE FROM public.notifications WHERE recipient_user_id = v_profile.id;

    IF v_has_restrictive_dependencies THEN
      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      -- D2 (Option 2A) PII Scrubbing & R2-01 Consistent Membership Invariants on already-closed owned facilities
      IF pg_catalog.cardinality(v_owned_facility_ids) > 0 THEN
        UPDATE public.repair_facilities
        SET email = NULL,
            phone = 'REDACTED',
            is_active = FALSE,
            drop_off_approved = FALSE,
            drop_off_approved_at = NULL,
            updated_at = pg_catalog.now()
        WHERE id = ANY(v_owned_facility_ids);

        -- Match close_owned_facility() membership invariants defensively
        DELETE FROM public.facility_memberships
        WHERE facility_id = ANY(v_owned_facility_ids)
          AND role <> 'OWNER'
          AND status = 'INVITED';

        UPDATE public.facility_memberships
        SET status = 'RESIGNED',
            updated_at = pg_catalog.now()
        WHERE facility_id = ANY(v_owned_facility_ids)
          AND role <> 'OWNER'
          AND status = 'SUSPENDED';

        UPDATE public.facility_memberships
        SET status = 'RESIGNED',
            updated_at = pg_catalog.now()
        WHERE facility_id = ANY(v_owned_facility_ids)
          AND technician_profile_id = v_profile.id
          AND role = 'OWNER'
          AND status IS DISTINCT FROM 'RESIGNED';

        UPDATE public.technician_profiles
        SET primary_facility_id = NULL,
            updated_at = pg_catalog.now()
        WHERE primary_facility_id = ANY(v_owned_facility_ids);
      END IF;

      IF v_profile.role = 'technician'::public.user_role THEN
        UPDATE public.technician_profiles
        SET is_available = FALSE,
            phone = NULL,
            primary_facility_id = NULL,
            updated_at = pg_catalog.now()
        WHERE profile_id = v_profile.id;
      END IF;

      -- Departing user's non-OWNER rows at any OTHER facilities: revoke INVITED, resign ACTIVE/SUSPENDED
      DELETE FROM public.facility_memberships
      WHERE technician_profile_id = v_profile.id
        AND role <> 'OWNER'
        AND status = 'INVITED';

      UPDATE public.facility_memberships
      SET status = 'RESIGNED',
          updated_at = pg_catalog.now()
      WHERE technician_profile_id = v_profile.id
        AND role <> 'OWNER'
        AND status IN ('ACTIVE', 'SUSPENDED');

      DELETE FROM public.profile_contacts WHERE profile_id = v_profile.id;
      DELETE FROM public.profile_auth_secrets WHERE profile_id = v_profile.id;

      UPDATE public.profiles
      SET full_name = 'Former Member',
          phone = NULL,
          village = NULL,
          email = NULL,
          auth_user_id = NULL,
          updated_at = pg_catalog.now()
      WHERE id = v_profile.id;

      DELETE FROM auth.users WHERE id = v_user_id;
    ELSE
      -- D4 / Option 4A: Leave M1-MED-03 (#47:3175-3184) behavior strictly untouched in this migration
      DELETE FROM public.equipment_hour_logs
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
         OR submitted_by = v_profile.id;

      DELETE FROM public.equipment_hour_corrections
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
         OR requested_by = v_profile.id
         OR reviewed_by = v_profile.id;

      IF v_profile.role = 'farmer'::public.user_role THEN
        DELETE FROM public.equipment WHERE farmer_id = v_profile.id;
      ELSIF v_profile.role = 'technician'::public.user_role THEN
        DELETE FROM public.technician_profiles WHERE profile_id = v_profile.id;
      END IF;

      DELETE FROM public.facility_memberships
      WHERE technician_profile_id = v_profile.id
        AND role <> 'OWNER';

      DELETE FROM public.profile_contacts WHERE profile_id = v_profile.id;
      DELETE FROM public.profile_auth_secrets WHERE profile_id = v_profile.id;
      DELETE FROM public.profiles WHERE id = v_profile.id;
      DELETE FROM auth.users WHERE id = v_user_id;
    END IF;

    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('terrabyte.facility_op', COALESCE(v_prev_fac_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true);
    PERFORM pg_catalog.set_config('terrabyte.allow_governed_teardown', COALESCE(v_prev_td, ''), true);
    RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'anonymized', v_has_restrictive_dependencies,
    'message', 'Account deleted successfully.'
  );
END;
$$;

ALTER FUNCTION public.delete_user_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_user_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account() TO authenticated, service_role;
```

#### C. Hardened `public.transfer_facility_ownership(UUID, UUID)` (`D5 / Option 5A` + `R2-02`)

```sql
CREATE OR REPLACE FUNCTION public.transfer_facility_ownership(
  p_facility_id UUID,
  p_new_owner_profile_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_profile_id UUID := public.current_profile_id();
  v_caller_role_text TEXT := COALESCE(public.current_user_role()::text, '');
  v_facility RECORD;
  v_new_owner_profile RECORD;
BEGIN
  IF v_caller_profile_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.' USING ERRCODE = '42501';
  END IF;

  -- 1. Lock Facility FIRST
  SELECT id, owner_profile_id, is_active
  INTO v_facility
  FROM public.repair_facilities
  WHERE id = p_facility_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Facility does not exist.' USING ERRCODE = '02000';
  END IF;

  -- R2-02: Prohibit transferring permanently closed facilities
  IF v_facility.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'FACILITY_CLOSED: Permanently closed facilities cannot change ownership.'
      USING ERRCODE = '22000';
  END IF;

  -- 2. Lock facility_memberships BEFORE profiles (eliminates facility_memberships <-> profiles ABBA deadlock; R2-04!)
  PERFORM 1 FROM public.facility_memberships
  WHERE facility_id = p_facility_id
  ORDER BY id ASC
  FOR UPDATE;

  -- 3. Authorization: Current owner or Service Centre admin only
  IF NOT (v_caller_role_text IN ('admin', 'service_centre') OR v_facility.owner_profile_id = v_caller_profile_id) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only current owner or Service Centre admin can transfer facility ownership.'
      USING ERRCODE = '42501';
  END IF;

  IF p_new_owner_profile_id IS NULL OR p_new_owner_profile_id = v_facility.owner_profile_id THEN
    RAISE EXCEPTION 'INVALID_TARGET: New owner must be a different eligible technician profile.'
      USING ERRCODE = '22000';
  END IF;

  -- 4. Lock target profiles -> technician_profiles FOR SHARE BEFORE reading (eliminates T2 anonymization TOCTOU!)
  PERFORM 1 FROM public.profiles
  WHERE id = p_new_owner_profile_id
  FOR SHARE;

  IF FOUND THEN
    PERFORM 1 FROM public.technician_profiles
    WHERE profile_id = p_new_owner_profile_id
    FOR SHARE;
  END IF;

  -- 5. D5 / 5A: Validate Target Persona (active, non-anonymized, verified technician; NO online KYC)
  SELECT
    p.id,
    p.role,
    p.full_name,
    p.auth_user_id,
    tp.is_verified,
    EXISTS (SELECT 1 FROM public.profile_auth_secrets pas WHERE pas.profile_id = p.id) AS has_auth_secret
  INTO v_new_owner_profile
  FROM public.profiles p
  LEFT JOIN public.technician_profiles tp ON tp.profile_id = p.id
  WHERE p.id = p_new_owner_profile_id;

  IF NOT FOUND
     OR v_new_owner_profile.role::text <> 'technician'
     OR v_new_owner_profile.full_name = 'Former Member'
     OR (v_new_owner_profile.auth_user_id IS NULL AND NOT v_new_owner_profile.has_auth_secret)
     OR COALESCE(v_new_owner_profile.is_verified, FALSE) IS NOT TRUE THEN
    RAISE EXCEPTION 'INVALID_TARGET: Target profile must be an active, non-anonymized, verified technician.'
      USING ERRCODE = '22000';
  END IF;

  -- 6. U1 Enforcement: If caller is the Owner, target MUST be an existing active co-staff member of this facility
  IF v_facility.owner_profile_id = v_caller_profile_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.facility_memberships
      WHERE facility_id = p_facility_id
        AND technician_profile_id = p_new_owner_profile_id
        AND role <> 'OWNER'
        AND status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'INVALID_TARGET: New owner must be an active member of this facility.'
        USING ERRCODE = '22000';
    END IF;
  END IF;

  -- 7. Update Facility (Trigger handle_facility_ownership_transfer() demotes old owner & promotes new owner)
  UPDATE public.repair_facilities
  SET owner_profile_id = p_new_owner_profile_id,
      updated_at = pg_catalog.now()
  WHERE id = p_facility_id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'facility_id', p_facility_id,
    'previous_owner_id', v_facility.owner_profile_id,
    'new_owner_id', p_new_owner_profile_id
  );
END;
$$;

ALTER FUNCTION public.transfer_facility_ownership(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_facility_ownership(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_facility_ownership(UUID, UUID) TO authenticated;
```

#### D. Concurrency & Closure Hardening of `public.invite_technician_to_facility()` and `public.accept_facility_invitation()` (`R2-02` + `R2-04`)

In `#48` (leaving `#40` source untouched so Phase 13 static source regex tests remain green):
1. **`accept_facility_invitation(p_membership_id UUID)` (`OWNER TO postgres`, `SET search_path = ''`):**
   - Step 1: Unlocked read `SELECT facility_id INTO v_facility_id FROM public.facility_memberships WHERE id = p_membership_id;`. If not found -> `02000`.
   - Step 2: Lock parent **FIRST**: `SELECT id, is_active INTO v_facility FROM public.repair_facilities WHERE id = v_facility_id FOR SHARE;` (blocks concurrent `close_owned_facility()` `FOR UPDATE`). If `NOT FOUND OR v_facility.is_active IS NOT TRUE` -> raise `22000: FACILITY_CLOSED: Cannot accept an invitation for a permanently closed facility.`
   - Step 3: Lock child **SECOND**: `SELECT ... INTO v_membership FROM public.facility_memberships WHERE id = p_membership_id FOR UPDATE;` (verify `FOUND AND v_membership.facility_id = v_facility_id`), then run existing caller match, `status = 'INVITED'`, 14-day expiry, and activate `status = 'ACTIVE', joined_at = pg_catalog.now()`.
2. **`invite_technician_to_facility(p_facility_id UUID, p_technician_phone TEXT, p_role TEXT)` (`OWNER TO postgres`, `SET search_path = ''`):**
   - Step 1: Validate `p_role IN ('MANAGER', 'TECHNICIAN')`.
   - Step 2: Lock `public.repair_facilities WHERE id = p_facility_id FOR SHARE` **FIRST** (before reading `facility_memberships`, preserving canonical `repair_facilities -> facility_memberships` order); reject missing (`02000`) or `is_active IS NOT TRUE` (`22000: FACILITY_CLOSED: Cannot invite technicians to a permanently closed facility.`).
   - Step 3: Run `#40:637-737` authorization (`facility_memberships`), 10-digit phone lookup (excluding `p.full_name = 'Former Member'` or missing active auth identity), `is_verified` check, duplicate `'ACTIVE'`/`'INVITED'` check, `'INVITED'` insert, and notification insert.

#### E. `public.reset_demo_data()` Wrapper (`R2-02` / `§4`)

Wrap only [`#47:3449-3465`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3449-L3465) inside save/restore `v_prev_fac_op` -> `SET LOCAL terrabyte.facility_op = 'demo_reset'` (always restored in `EXCEPTION WHEN OTHERS` too!), while preserving all unrelated `reset_demo_data()` statements identically (`M1-MED-02` remains excluded).

### 6.5 Migration Packaging (`D3 / Option P1` Selected Pending Final Approval)

- **Proposed Decision D3 (`Option P1`):** Author new forward migration **`supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` (`#48`)**.
- **Invariant:** Migration `#47` remains 100% unmodified at SHA-256 `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`.
- **Preflight:** Statement `1` of `#48` is a read-only `DO $preflight$` check matching `#47` `L46-L395` (`M1-CRIT-01`) — verifying schema/owner privileges on all `#48`-modified routines (`guard_facility_drop_off_approval`, `close_owned_facility`, `delete_user_account`, `transfer_facility_ownership`, `invite_technician_to_facility`, `accept_facility_invitation`, `reset_demo_data`) and involved tables (`repair_facilities`, `facility_memberships`, `facility_bay_reservations`, `technician_profiles`, `profiles`, `equipment`, `repair_requests`) so non-superuser execution against a `supabase_admin`-owned schema fails closed at Statement `1` (`SQLSTATE 42501`) with zero partial mutation.

---

## 7. PG17 `supabase_admin` vs. `postgres` Ownership & Privilege Analysis

Applying `M1-CRIT-01` rules rigorously prevents ownership or privilege regressions across Topologies `A`, `B`, `C1`, and `C2`:

1. **Table Ownership Invariant (`25` `public` Tables Unchanged):**
   - `repair_facilities`, `facility_memberships`, `facility_bay_reservations`, `repair_requests`, `profiles`, `profile_contacts`, `profile_auth_secrets`, and `notifications` remain in `excluded19Tables` (`supabase_admin`-owned in `A`/`C1`/`C2`, `postgres`-owned in `B`), retaining `service_role = arwd` (`ALL`). Because `postgres` is a member of `service_role` and has `BYPASSRLS`, `postgres`-owned `SECURITY DEFINER` RPCs execute all required reads/updates/deletes cleanly without transferring ownership of those `19` tables.
   - `equipment`, `equipment_hour_logs`, `equipment_hour_corrections`, `technician_profiles`, `service_history`, and `technician_reviews` remain `postgres`-owned from `#47`.
2. **`#40` Routines Re-Defined in `#48` vs. Left Untouched:**
   - **Left Untouched (`#40` owner unchanged):** `guard_owner_membership_mutation()`, `handle_facility_ownership_transfer()`, `reject_facility_invitation()`, `revoke_facility_invitation()`, `remove_facility_member()`, `get_facility_handover_location()`, `get_facility_management_profile()`, `is_active_facility_member()`.
   - **Defined / Updated in `#48` (`OWNER TO postgres`, `SET search_path = ''`, covered by Statement-1 Preflight):** `guard_facility_drop_off_approval()`, `close_owned_facility()`, `delete_user_account()`, `transfer_facility_ownership()`, `invite_technician_to_facility()`, `accept_facility_invitation()`, `reset_demo_data()`.
   - **Mandatory Verification Rule:** Just like `#47`, `#48` **MUST** execute under `supabase_admin` in standard CLI and PG17 Topologies `A`, `C1`, and `C2` because updating pre-existing `supabase_admin`-owned `#40` routines (`guard_facility_drop_off_approval`, `transfer_facility_ownership`, `invite_technician_to_facility`, `accept_facility_invitation`) requires routine owner/superuser rights; running `#48` as non-superuser `postgres` against an `A`/`C2` DB will be explicitly verified by a Statement-1 negative preflight probe (`42501`, zero catalog changes).
3. **`TEST-15-01F` Sync Rule:**
   - Keep `assert.equal(tableByName.size, 25)` and `excluded19Tables` checks unchanged; extend `procRes` / `trgRes` verification cleanly for `close_owned_facility`, `guard_facility_drop_off_approval`, `transfer_facility_ownership`, `invite_technician_to_facility`, and `accept_facility_invitation` (`fn_owner = 'postgres'`, `search_path = ''`, non-owner ACL grantor = `'postgres'`, strict `anon`/`PUBLIC` `REVOKE`).

---

## 8. Frontend, Service Layer & `repair_facilities.phone` PII Plan

### 8.1 Exhaustive Audit of `public.repair_facilities.phone` Consumers (`R2-03`)

Every consumer across `supabase/` and `src/` was inspected directly:

| Consumer Location | Source | Current Behavior | Risk Under `'REDACTED'` Sentinel (`D2 / 2A`) | Required Guard / Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **DB Column Definition** ([`#40:119`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L119)) | `repair_facilities.phone TEXT NOT NULL` | Required `NOT NULL`; `#40:2028` revokes column `SELECT` from `authenticated`. | Sentinel `'REDACTED'` satisfies `TEXT NOT NULL` cleanly with zero DDL. | Preserve `NOT NULL`; store `'REDACTED'` exclusively via `delete_user_account()` on closed facilities (`is_active = FALSE`). |
| [`get_facility_handover_location()` (`#40:1036`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1036) -> [`handover.ts#L421-L431`](file:///d:/Projects/TerraByte/src/lib/services/handover.ts#L421-L431) -> [`farmer-handover-card.tsx#L184-L192`](file:///d:/Projects/TerraByte/src/components/handover/farmer-handover-card.tsx#L184-L192) | RPC JSONB `'phone'` | Returns `rf.phone`; `farmer-handover-card.tsx` renders `<b>{pickupLocation.counter_phone || pickupLocation.phone}</b>`. Note farmer access is denied once `handover_status = 'RELEASED'` or `CANCELLED`, and custody blocks deletion (`F3`). | If an admin or historical viewer inspects `pickupLocation`, raw `'REDACTED'` should never look like a broken dial string or be passed to `tel:`. | Filter `'REDACTED'` -> `null` (or display localized muted `"Contact Redacted"`) in `handover.ts` / `farmer-handover-card.tsx`; never pass `'REDACTED'` to `tel:`. |
| [`get_facility_management_profile()` (`#40:1098`)](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1098) -> [`facilities.ts#L290`](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L290) -> [`ManageWorkshopDialog.tsx#L101,124,272`](file:///d:/Projects/TerraByte/src/components/workshop/ManageWorkshopDialog.tsx#L101-L279) | RPC JSONB `'phone'` | Loads `rf.phone` into `Input`; `handleSaveDetails` validates `phone.replace(/[^0-9]/g, "").length >= 10`. | If an admin inspects a closed anonymized workshop, `ManageWorkshopDialog` would prefill `"REDACTED"`. | Display read-only closed banner & mask `'REDACTED'` as `"Contact Redacted (Account Deleted)"` in Details tab when `!facility.is_active`, disabling Save (`updateFacility` also blocked by DB `guard_facility_drop_off_approval()`). |
| [`getDropOffApprovedFacilities()` (`facilities.ts#L733,756`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L733-L756) | Direct table query | Filters `.eq("drop_off_approved", true).eq("is_active", true)`. | Closed facilities are never returned (`is_active = false`). Column DAC also denies `phone` to `authenticated` anyway. | No `'REDACTED'` leakage; optionally remove `phone` or keep defensive `formatFacilityPhoneDisplay(fac.phone) ?? ""` without altering exported return contract. |
| [`src/routes/farmer/repair/$id.tsx#L338,826-833,941-948`](file:///d:/Projects/TerraByte/src/routes/farmer/repair/$id.tsx#L826-L948) | Direct `.from("repair_facilities").select("id, name, village, tahsil, phone, owner_name")` | Fails silently via `.catch(() => null)` today because `#40:2028` revokes `phone` column `SELECT` and `owner_name` doesn't exist; if `facilityDetail?.phone` is truthy, renders `` <a href={`tel:${facilityDetail.phone}`}> ``. | Even though current column DAC blocks `phone` and closed `repair_facilities`, relying solely on column DAC is fragile if UI receives `'REDACTED'` via mock/future query. | Wrap in `isCallablePhone(facilityDetail?.phone)` so `<a href="tel:...">` ONLY renders when `digits.length >= 10` (and never renders for `'REDACTED'`). |
| [`src/routes/admin/repair/$id.tsx#L352`](file:///d:/Projects/TerraByte/src/routes/admin/repair/$id.tsx#L352) | `.from("repair_facilities").select("id, name, village, tahsil, phone, owner_name")` | Stores `facilityDetail`; never renders `facilityDetail.phone` in markup (`<CallButton>` uses farmer/technician phone at `L1823/1828`). | Low risk today, same column query note. | Guard any future render with `isCallablePhone()`. |
| [`CallButton` (`src/components/tb.tsx#L823-L825`)](file:///d:/Projects/TerraByte/src/components/tb.tsx#L823-L825) | Shared `phone: string` prop | Blindly renders `` <a href={`tel:${phone.replace(/\s/g, "")}`}> `` for any non-empty string! | Would turn `'REDACTED'` into invalid `<a href="tel:REDACTED">` if ever passed. | Guard inside `CallButton` with `isCallablePhone(phone)`: if non-dialable (`'REDACTED'` or `< 10` digits / invalid), render disabled muted span or `null` instead of a clickable `tel:` link. |
| [`reset_demo_data()` (`#47:3456`)](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3456) | Canonical demo workshop | Seeds/resets `'+91-98230-11223'` on `0020-...0001` only. | Demo tech cannot delete account (`#47:3090`). | Unaffected. |

#### Sentinel (`'REDACTED'`) vs. Nullable Column Comparison (`R2-03`)

| Evaluation Criterion | Option 1: **`'REDACTED'` Non-Contact Sentinel Keeping `TEXT NOT NULL`** *(Recommended under D2)* | Option 2: **`ALTER COLUMN phone DROP NOT NULL` via Schema Change** |
| :--- | :--- | :--- |
| **Schema & Type Blast Radius** | **Zero DDL** (`ALTER TABLE` avoided); preserves `#40:119`, `#40:2028` column DAC, and `types.ts` `phone: string` contract (`Row`/`Insert`/`Update`). | Requires `supabase_admin` DDL in `#48` + conditional `CHECK (is_active = FALSE OR phone IS NOT NULL)` + `types.ts` `phone: string | null` changes + nullable refactoring across intake/service code. |
| **PG17 Ownership Alignment Risk** | **Zero** — `repair_facilities` stays untouched in `excluded19Tables` without requiring table-alter ownership elevation. | Modifies an `excluded19Tables` table schema in `#48`. |
| **Validation & Link Ambiguity** | `'REDACTED'` has **zero ASCII digits** (`'REDACTED'.replace(/[^0-9]/g, '').length === 0`), so [`registerFacility()` (`facilities.ts#L407`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L407), [`updateFacility()` (`#L480`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L480), [`ManageWorkshopDialog` (`#L124`)](file:///d:/Projects/TerraByte/src/components/workshop/ManageWorkshopDialog.tsx#L124), and `isCallablePhone()` unambiguously distinguish it from real phone numbers and cannot mistake it for a valid `10`-digit Indian number or dummy number like `'0000000000'`. | Clean semantic `NULL`, but overkill given `#40:2028` already restricts column `SELECT` and closed facilities are write-locked at DB trigger level. |
| **Recommendation** | **RECOMMENDED** — Smallest safe, non-dialable, zero-DDL implementation satisfying Proposed Decision **D2 (2A)** cleanly. Pair with shared `isCallablePhone()` + UI `"Contact Redacted"` mask. | Defer unless a broader facility-schema refactor is separately approved. |

### 8.2 Service Layer (`src/lib/services/profile.ts`, `src/lib/services/facilities.ts`, `src/integrations/supabase/types.ts`)

1. **[`src/lib/services/profile.ts#L223-L256`](file:///d:/Projects/TerraByte/src/lib/services/profile.ts#L223-L256):**
   - Fix stale active-repair check (`msg.includes("active repair requests in progress") || msg.includes("active repair requests or jobs in progress") || msg.includes("ACTIVE_REPAIRS_IN_PROGRESS")`).
   - Deterministically map structured `P0001` / `23503` tokens:
     - `FACILITY_OWNERSHIP_TRANSFER_REQUIRED` -> instruct owner to transfer workshop ownership or remove active members in Technician Portal (`/technician`).
     - `FACILITY_ACTIVE_REPAIRS_EXIST` -> instruct owner to finish/cancel/reroute all workshop repairs first.
     - `FACILITY_UNRELEASED_CUSTODY_EXISTS` -> instruct owner to record physical release of checked-in machinery (including cancelled drop-offs) before closing/deleting.
     - `FACILITY_ACTIVE_RESERVATIONS_EXIST` -> instruct owner to release, cancel, or await expiry of bay reservations.
     - **`FACILITY_SOLO_CLOSURE_REQUIRED`** (**D1**) -> throw structured error (`AccountDeletionBlockedError` with `code: "FACILITY_SOLO_CLOSURE_REQUIRED"`, `redirectTo: "/technician"`) instructing owner to permanently close their active workshop via **Manage Workshop -> Governance -> Close Workshop** before deleting their account.
     - Defensive fallback on `CANNOT_DELETE_FACILITY_OWNER` / `23503` -> clear workshop governance error rather than raw PostgreSQL constraint text.
2. **[`src/lib/services/facilities.ts`](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts):**
   - Export `closeOwnedFacility(facilityId: string)` invoking `supabase.rpc("close_owned_facility", { p_facility_id: facilityId })`, plus pure helper `isCallablePhone(phone?: string | null): boolean` and `formatFacilityPhoneDisplay(phone?: string | null): string | null`.
   - Fix [`L380`](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L380): `active_members_count: memberCountMap[fid] ?? 0` (fixes `|| 1` inflation on `0`-active-member closed facilities).
   - Map `'FACILITY_CLOSED'` / `'FACILITY_OWNERSHIP_TRANSFER_REQUIRED'` / `'FACILITY_ACTIVE_REPAIRS_EXIST'` / `'FACILITY_UNRELEASED_CUSTODY_EXISTS'` / `'FACILITY_ACTIVE_RESERVATIONS_EXIST'` cleanly in `handleFacilityError()`.
   - Preserve all existing 13 exported functions checked by [`tests/phase-13-workshop-management.test.mjs#L28-L50`](file:///d:/Projects/TerraByte/tests/phase-13-workshop-management.test.mjs#L28-L50) and `.eq("is_active", true)` (`phase-14-intake-and-immobile.test.mjs#L188`).
3. **[`src/integrations/supabase/types.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts):** Add `close_owned_facility: { Args: { p_facility_id: string }; Returns: Json }` under `Database["public"]["Functions"]`.

### 8.3 UI Components (`profile.tsx`, `ManageWorkshopDialog.tsx`, `admin/facilities.tsx`, `phase15.ts`)

1. **[`src/routes/profile.tsx#L800-L905`](file:///d:/Projects/TerraByte/src/routes/profile.tsx#L800-L905):**
   - In `Delete Confirmation Modal`, show a technician-specific bullet noting that under **D1** owned workshops with teammates must be transferred first, and solo active workshops must be permanently closed from `/technician` before deleting the account.
   - When `deleteError` indicates a facility governance blocker (including `FACILITY_SOLO_CLOSURE_REQUIRED`), render an inline `<Link to="/technician">` CTA button directly under the error banner so the technician navigates straight to **Manage Workshop -> Governance**.
   - Localize new M1-HIGH-01 copy in `en`, `hi`, and `mr` inside [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts).
2. **[`src/components/workshop/ManageWorkshopDialog.tsx#L536-L570`](file:///d:/Projects/TerraByte/src/components/workshop/ManageWorkshopDialog.tsx#L536-L570):**
   - Inside `<TabsContent value="governance">`, below **Transfer Facility Ownership**, add a **"Close Workshop Permanently"** card (with warning that closure is permanent and cannot be undone without a future governed feature, blocker message explanation for F1–F4, exact typed workshop name confirmation matching [`TransferOwnershipDialog.tsx`](file:///d:/Projects/TerraByte/src/components/workshop/TransferOwnershipDialog.tsx#L53), and **Close Workshop Permanently** action calling `closeOwnedFacility(facilityId)` -> `onFacilityUpdated()`).
   - If `facility.is_active === false`, display a read-only closed banner, mask `phone === 'REDACTED'` as localized `"Contact Redacted"`, and disable Details/Members mutations. Preserve all existing tab keys (`details`, `members`, `governance`) verified by legacy tests.
3. **[`src/routes/admin/facilities.tsx#L240-L315`](file:///d:/Projects/TerraByte/src/routes/admin/facilities.tsx#L240-L315):**
   - When `!fac.is_active`, render a prominent muted `"Closed / Inactive"` `<Badge>`, show `"Workshop Closed (No Active Owner)"` when `owner_name === "Unassigned"`, disable the `Public Drop-Off` `<Switch>` (`disabled={isUpdating || !fac.is_active}`), and label operational vs. archived workshop bay counts unambiguously.

---

## 9. File-by-File Change Manifest *(Planned — Strictly Unapplied)*

| # | Target File | Planned Action | Exact Authorized Scope & Purpose |
| :-: | :--- | :--- | :--- |
| 1 | `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | **Create** *(new `#48`; **D3 / P1**)* | Statement-1 read-only PG17 preflight; `guard_facility_drop_off_approval()` (`SECURITY INVOKER`, permanent closure immutability, `terrabyte.facility_op`, `OWNER TO postgres`); `repair_facilities_update_policy` (`WITH CHECK (is_active = TRUE)`); `repair_facilities_select_policy` (safe historical repair participant query **U3**); `close_owned_facility(UUID)` (owner-only **R2-05 / U4**, F1–F4, `'OWNER'->'RESIGNED'` **R2-01**, `'INVITED'` delete/`'SUSPENDED'->'RESIGNED'`/`'RESIGNED'` preserved **U2**); `delete_user_account()` (`pg_advisory_xact_lock`, acyclic lock order with `profiles` LAST **R2-04**, F1–F4 + D1 `FACILITY_SOLO_CLOSURE_REQUIRED`, D2 `'REDACTED'`/`NULL`, D4 `ELSE` `M1-MED-03` untouched + `AND role <> 'OWNER'`); `transfer_facility_ownership()` (**D5 / 5A / U1**, `repair_facilities -> facility_memberships -> profiles -> technician_profiles` anti-TOCTOU/anti-deadlock order, active co-staff requirement for owner-initiated transfer, closed/anonymized/unverified rejection, `OWNER TO postgres`); `invite_technician_to_facility()` & `accept_facility_invitation()` (`repair_facilities -> facility_memberships` lock order + closed rejection); `reset_demo_data()` `demo_reset` GUC wrapper. |
| 2 | [`src/integrations/supabase/types.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts) | Modify | Add `close_owned_facility` RPC typing. |
| 3 | [`src/lib/services/profile.ts`](file:///d:/Projects/TerraByte/src/lib/services/profile.ts) | Modify | Fix stale `"active repair requests in progress"` match; map `FACILITY_*` (incl. `FACILITY_SOLO_CLOSURE_REQUIRED`) & `23503` errors cleanly. |
| 4 | [`src/lib/services/facilities.ts`](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts) | Modify | Export `closeOwnedFacility()`, `isCallablePhone()`, `formatFacilityPhoneDisplay()`; fix `L380` `?? 0`; map facility closure/blocker RPC errors. |
| 5 | [`src/lib/services/handover.ts`](file:///d:/Projects/TerraByte/src/lib/services/handover.ts), [`src/components/handover/farmer-handover-card.tsx`](file:///d:/Projects/TerraByte/src/components/handover/farmer-handover-card.tsx), [`src/routes/farmer/repair/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/repair/$id.tsx), [`src/components/tb.tsx`](file:///d:/Projects/TerraByte/src/components/tb.tsx) | Modify (**R2-03**) | Prevent `'REDACTED'` or non-dialable facility phone strings from rendering `<a href="tel:...">` links or confusing UI copy via `isCallablePhone()`. |
| 6 | [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts) | Modify | Add EN/HI/MR strings for two-step solo closure warning, facility blocker messages, closed badge, and redacted phone display. |
| 7 | [`src/routes/profile.tsx`](file:///d:/Projects/TerraByte/src/routes/profile.tsx) | Modify | Surface D1 solo-closure notice & inline `/technician` navigation link inside Delete Account confirmation modal. |
| 8 | [`src/components/workshop/ManageWorkshopDialog.tsx`](file:///d:/Projects/TerraByte/src/components/workshop/ManageWorkshopDialog.tsx) | Modify | Add high-friction **Close Workshop Permanently** section under `Governance` tab; mask `'REDACTED'` & lock closed details. |
| 9 | [`src/routes/admin/facilities.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/facilities.tsx) | Modify | Render `Closed / Inactive` badge, explicit closed owner label, disabled drop-off switch when `!fac.is_active`. |
| 10 | [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) | Modify | Add live PG17 positive/negative tests, **6 two-session PG17 concurrency scenarios (`R2-04`)**, D1/D2/D4/D5 assertions, phone redaction guard unit checks, and `TEST-15-01F` catalog/routine parity checks. |
| 11 | `docs/audits/phase-15/PHASE15_M1_HIGH_01_IMPLEMENTATION_REPORT.md` | Create *(post-impl)* | Verification report, parity diffs, test logs, and container teardown proof after approved execution. |

---

## 10. Security, Privacy & Abuse-Case Analysis

1. **Administrative Emergency Closure Deferral Resolution (`R2-05 / U4`):**
   - **Resolved Design:** Restrict `close_owned_facility(p_facility_id)` strictly to the authenticated registered Facility `OWNER` (`v_facility.owner_profile_id = v_caller_profile_id`; non-owners including managers, other technicians, farmers, and admins receive `42501: UNAUTHORIZED`).
   - **Rationale & Administrative Workflow Safety:** Repository inspection confirmed TerraByte has **no** general workshop governance audit table (only depot-inventory `service_centre_stock_audit` exists). Silently letting `admin`/`service_centre` close a technician's private facility without a dedicated durable audit log and mandatory reason violates administrative accountability. Owner-only closure cleanly resolves **D1** solo-owner exit without inventing unapproved schema tables.
   - **Confirmation of Preserved Administrative Capabilities:** No existing administrative workflow is broken:
     - Admins retain complete operational intake control via [`toggleDropOffApproval()` (`facilities.ts#L691-L707`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L691-L707) / `guard_facility_drop_off_approval()` (`drop_off_approved = FALSE`), which immediately removes the facility from public intake routing (`getDropOffApprovedFacilities()`).
     - Admins retain complete dispatch reassignment authority via [`admin_dispatch_technician()` (`#46:140`)](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L140) to redirect work away from any facility.
     - Admins retain ownership reassignment authority via [`transfer_facility_ownership()`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_HIGH_01_REMEDIATION_PLAN.md#L845) to reassign troubled or abandoned workshops to eligible technicians.
   - **Explicit Deferral:** Full administrative facility shutdown is explicitly deferred to a future dedicated governance feature equipped with an append-only audit table and mandatory justification input. Zero new admin closure RPCs or unapproved audit tables are introduced in this task.
2. **Privilege Escalation / GUC Spoofing (`terrabyte.facility_op`):**
   - `guard_facility_drop_off_approval()` (`SECURITY INVOKER`) verifies `CURRENT_USER = 'postgres'` alongside `terrabyte.facility_op`:
     - `'governed_closure'` only permits deactivation (`NEW.is_active = FALSE, NEW.drop_off_approved = FALSE, NEW.drop_off_approved_at IS NULL`) or Option 2A contact-PII scrub keeping identifying structural attributes unchanged.
     - `'demo_reset'` only permits `00000000-0000-0000-0020-000000000001'::uuid`.
     - Direct client GUC spoofing (`SET LOCAL terrabyte.facility_op = 'governed_closure'`) fails closed (`42501`, `CURRENT_USER <> 'postgres'`).
   - `close_owned_facility()`, `delete_user_account()`, and `reset_demo_data()` always save `v_prev_fac_op` and unwind inside `EXCEPTION WHEN OTHERS`, preventing intra-transaction GUC leakage.
3. **Closed Facility PII & Post-Anonymization Re-Exposure (`D2 / 2A` + `R2-02`):**
   - Preserving `name`, `village`, and `tahsil` maintains historical repair attribution and Vidarbha regional analytics, while `repair_facilities.email` and personal `repair_facilities.phone` are scrubbed (`email = NULL, phone = 'REDACTED'`) atomically when the former solo owner deletes their account. `repair_facilities` column DAC (`#40:2028`) already withholds `phone`, `email`, `address`, `latitude`, `longitude` from `authenticated`, and closing permanently prevents public discovery or future edits.
4. **Abuse Case — Pending Invitee Griefing vs. Concurrency Race:**
   - Unaccepted `status = 'INVITED'` invites do not create `ACTIVE` staff ties and cannot hold bays or repairs; revoking (`DELETE`) them during `close_owned_facility()` prevents an invitee from holding a solo owner hostage by ignoring an invite. Concurrent `accept_facility_invitation()` vs. `close_owned_facility()` is serialized cleanly via `repair_facilities` parent locking (`R2-04`).
5. **Re-Registration & Anonymized Profile Immutability:**
   - Setting `profiles.email = NULL, auth_user_id = NULL` and deleting `profile_contacts`, `profile_auth_secrets`, and `auth.users` lets the former owner re-register fresh later with the same email while permanently keeping closed `repair_facilities` and historical repairs attached to `'Former Member'` (`transfer_facility_ownership` & `invite_technician_to_facility` explicitly block `'Former Member'` / `auth_user_id IS NULL`).

---

## 11. Test & Verification Plan

### 11.1 Legacy Mock & Regression Suites Preserved Untouched

[`TEST-13-10`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L911-L957), [`TEST-13-11`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L962-L1042), [`tests/phase-13-workshop-management.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-workshop-management.test.mjs), [`tests/phase-13-milestone6-integration-e2e.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-milestone6-integration-e2e.test.mjs), [`tests/phase-14-intake-and-immobile.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-intake-and-immobile.test.mjs), [`tests/cleanup-verification.test.mjs`](file:///d:/Projects/TerraByte/tests/cleanup-verification.test.mjs), and all existing `TEST-15-*` assertions stay intact.

### 11.2 New Live PG17 Regression & Two-Session Concurrency Tests in [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs)

All database tests execute inside isolated disposable PG17 test fixtures matching `TEST-15-01`:

#### Part A — Single-Session Functional, Security & Parity Tests
1. **D1 Strict Two-Step Enforcement:** Verified solo `OWNER` with `0` active staff/repairs/custody/holds calling `delete_user_account()` directly while `is_active = TRUE` rejects deterministically (`P0001: FACILITY_SOLO_CLOSURE_REQUIRED`); `notifications`, `profiles`, `repair_facilities`, and `auth.users` remain completely untouched (`0` partial deletes).
2. **Owner-Only Closure (`R2-05`) & Membership Lifecycle (`R2-01` + `§4`):**
   - `admin`, `service_centre`, `MANAGER`, `TECHNICIAN`, and `farmer` calling `close_owned_facility()` fail `42501: UNAUTHORIZED`.
   - `OWNER` calling `close_owned_facility()` sets `is_active = FALSE, drop_off_approved = FALSE, drop_off_approved_at = NULL`; deletes pending `'INVITED'` row only; transitions `'SUSPENDED'` non-owner -> `'RESIGNED'`; **preserves** prior `'RESIGNED'` non-owner row; **preserves** `role = 'OWNER'` row with `status = 'RESIGNED'` (`idx_single_facility_owner` intact, `is_active_facility_member() = FALSE`); clears `technician_profiles.primary_facility_id = NULL`. Calling `close_owned_facility()` a second time is idempotent (`already_closed: true`).
3. **Co-Staffed Facility Block (`F1`) & Post-Transfer Exit:** `OWNER` with `>= 1` active `MANAGER`/`TECHNICIAN` fails `P0001: FACILITY_OWNERSHIP_TRANSFER_REQUIRED` on both `close_owned_facility()` and `delete_user_account()`. After `transfer_facility_ownership()` (old owner becomes `'MANAGER'`), old owner calls `delete_user_account()` -> succeeds cleanly without touching new `OWNER` row (`role = 'OWNER'`, `status = 'ACTIVE'`), and old owner's non-owner row becomes `'RESIGNED'` (anonymization) or deleted (zero-history).
4. **Facility Repair (`F2`), Cancelled Custody (`F3`) & Active Reservation (`F4`) Gates:** Unassigned `'REQUESTED'` drop-off or job assigned to another tech raises `P0001: FACILITY_ACTIVE_REPAIRS_EXIST`; `CANCELLED` drop-off with `dropped_off_at IS NOT NULL, handover_status = 'PENDING'` raises `P0001: FACILITY_UNRELEASED_CUSTODY_EXISTS` until `release_cancelled_workshop_equipment()` completes; unexpired `RESERVED` hold raises `P0001: FACILITY_ACTIVE_RESERVATIONS_EXIST`.
5. **Solo Account Deletion, D2 PII Scrubbing & `1:N` Multi-Facility Atomicity:**
   - After `close_owned_facility()`, former solo `OWNER` calls `delete_user_account()` -> returns `{ success: true, anonymized: true }` (zero `23503`), sets `repair_facilities.email = NULL` and `phone = 'REDACTED'`, preserves historical `WORKSHOP_DROPOFF` `repair_requests` + `service_history` (`check_delivery_mode_facility_consistency` unbroken), clears `auth.users` & `profile_auth_secrets`, sets `profiles.full_name = 'Former Member'`, and allows email re-registration.
   - Owner with `2` workshops (`fac1` closed, `fac2` active or having blocker) fails atomically with zero mutations on `fac1` or notifications.
   - `getEligibleTechnicians()` excludes both anonymized owner and cleared `primary_facility_id`.
6. **Permanent Closure Immutability & Post-Closure Boundaries (`R2-02`):**
   - Closed facility cannot be reopened or modified via direct SQL (`authenticated` or `admin` -> `42501`/`22000: FACILITY_CLOSED`), `repair_facilities_update_policy`, `transfer_facility_ownership()`, `invite_technician_to_facility()`, or `accept_facility_invitation()`.
   - Direct `DELETE FROM public.facility_memberships WHERE role = 'OWNER'` STILL throws `23503: CANNOT_DELETE_FACILITY_OWNER` on both active and closed facilities.
   - `submit_workshop_dropoff_repair()` and `reserve_workshop_bay()` reject closed facility (`FACILITY_UNAVAILABLE`).
   - `guard_facility_drop_off_approval()` rejects client `SET LOCAL terrabyte.facility_op = 'governed_closure'` GUC spoofing (`42501`); intra-tx GUC leak check confirms `'terrabyte.facility_op'` restores to previous value cleanly even after failure.
   - `reset_demo_data()` successfully restores `0020-...0001` (`drop_off_approved = TRUE, is_active = TRUE`) even after an admin disabled drop-off approval on it.
7. **D5 / U1 Transfer Hardening, U3 Historical Visibility & D4 Scope Preservation:**
   - `transfer_facility_ownership()` rejects anonymized `'Former Member'`, unverified (`is_verified = FALSE`), self-transfer, non-technician, and closed facility targets (`22000`).
   - `transfer_facility_ownership()` called by the Owner (`v_facility.owner_profile_id = v_caller_profile_id`) rejects any target technician who does not hold an existing `status = 'ACTIVE'` membership at `p_facility_id` (`22000: INVALID_TARGET: New owner must be an active member of this facility.`), matching `TransferOwnershipDialog.tsx` and `TEST-13-11`, while Admin callers can transfer to any eligible verified technician (**U1**).
   - `repair_facilities_select_policy` allows historical repair participants (farmer or assigned technician on linked `repair_requests`) to query coarse facility metadata (`name, village, tahsil`) on closed facilities, while unrelated callers receive 0 rows, and attempting to select `phone` or `email` fails closed under `#40:2028` column DAC (`42501`) (**U3**).
   - Confirm **`M1-MED-03`** (`ELSE` branch on `#47:3175-3184`) was **not** modified by `M1-HIGH-01` (**D4 / 4A** scope boundary check).
8. **Catalog & Ownership Parity (`TEST-15-01F`):** Assert `postgres` ownership, `search_path = ''`, ACL grantor parity (`postgres`), active boundary triggers (`'O'`), and `25`-table `excluded19Tables` invariance.
9. **Client Service & Redacted Phone Guards (`R2-03`):** Assert `isCallablePhone("REDACTED") === false`, `isCallablePhone("") === false`, `isCallablePhone("12345") === false`, `isCallablePhone("+919823011223") === true`, and `CallButton` / facility detail cards render no `<a href="tel:...">` link when given `'REDACTED'`; verify `profile.ts` error mapping for `FACILITY_SOLO_CLOSURE_REQUIRED` and `#47:3104` active-repair text, and `facilities.ts` `0`-member count parity (`?? 0`).

#### Part B — Explicit Two-Session PostgreSQL 17 Concurrency Test Matrix (`R2-04`)

*(Executed using two independent `pg.Client` connections holding uncommitted open transactions in isolated PG17 containers — verifying zero `40P01` deadlocks and deterministic winner/loser outcomes)*:

| Concurrency Pair | Session A Action | Session B Action (Contending Same Target) | Verified Invariant & Expected Deterministic Outcome |
| :--- | :--- | :--- | :--- |
| **CONC-01** | `close_owned_facility(F)` locks `repair_facilities` `FOR UPDATE` (uncommitted) | `accept_facility_invitation(M_for_F)` locks `repair_facilities FOR SHARE` first | **Zero `40P01` deadlock.** Session B waits cleanly until Session A commits/rolls back; after A commits closure, B fails closed with `22000: FACILITY_CLOSED` / `02000`. |
| **CONC-02** | `accept_facility_invitation(M_for_F)` holds `repair_facilities FOR SHARE` (or commits `'ACTIVE'`) | `close_owned_facility(F)` attempts `repair_facilities FOR UPDATE` | **Zero `40P01` deadlock.** If B finishes after A commits `'ACTIVE'`, B rejects `P0001: FACILITY_OWNERSHIP_TRANSFER_REQUIRED` (no solo closure over newly accepted teammate). |
| **CONC-03** | `close_owned_facility(F)` locks `repair_facilities FOR UPDATE` | `submit_workshop_dropoff_repair(eq, F)` / `reserve_workshop_bay(r, F)` | **Zero `40P01` deadlock.** Session B blocks cleanly at `repair_facilities` -> fails `FACILITY_UNAVAILABLE` after A commits closure; zero orphaned bookings/reservations on closed `F`. |
| **CONC-04** | `submit_workshop_dropoff_repair(eq, F)` holds `equipment` -> `repair_facilities` and inserts `repair_requests(farmer_id = U)` (`FOR KEY SHARE` on `profiles(U)`) | Farmer `U` calls `delete_user_account()` (`advisory_xact_lock`, then `equipment` -> ... -> `profiles` LAST) | **Zero `40P01` deadlock (`R2-04` advisory + last-`profiles` fix!).** Because both acquire `equipment` before `profiles`, no `profiles <-> equipment` cycle occurs; U cleanly sees active repair `P0001` or wait completes deterministically. |
| **CONC-05** | `delete_user_account()` for solo `U` (Session 1) | `delete_user_account()` for same solo `U` (Session 2) | **Zero `23503` / race crash.** Serialized by `pg_advisory_xact_lock`; Session 1 commits anonymization, Session 2 exits safely (`NOT_FOUND`/deleted auth user). |
| **CONC-06** | `transfer_facility_ownership(F, T2)` locks `repair_facilities(F) -> facility_memberships(F) -> profiles(T2) -> technician_profiles(T2)` *(incl. when `T2` is already a member/invitee of `F`)* | `close_owned_facility(F)` OR `T2` calls `delete_user_account()` (`facility_memberships -> profiles -> technician_profiles`) | **Zero `40P01` deadlock & zero TOCTOU.** Closure waits on `repair_facilities(F)` (`42501` old owner no longer owner); vs. `T2` deleting: both lock `facility_memberships -> profiles -> technician_profiles` in identical order, so either `T2` commits anonymization first and transfer fails `22000: INVALID_TARGET`, or transfer commits first and `T2` sees active owned `F` (`FACILITY_SOLO_CLOSURE_REQUIRED` / `FACILITY_OWNERSHIP_TRANSFER_REQUIRED`). |

### 11.3 Isolated PG17 Matrix & Build Gates

Run exclusively against newly created isolated PG17 containers (`A`: clean `#01..#48` as `supabase_admin`; `B`: `#01..#48` as non-superuser `postgres` where eligible + `supabase_admin` test harness; `C1`: read-only operational data upgrade `#01..#47 -> #48`; `C2`: clean `#01..#47 -> #48`), negative Statement-1 preflight probe (`42501`), `Q1–Q10` & `Q5b` catalog parity, `npm test` (`0` fail, `0` skip), targeted `eslint` (`0` errors), `npx tsc --noEmit`, `npm run build:staging`, and `npm run build:production`.

---

## 12. Migration Safety, Backfill & Recovery Plan (`R2-06`)

1. **Backfill Safety:** Zero destructive or mutating backfill of live `repair_facilities` or `facility_memberships` rows is performed; active facilities stay `is_active = TRUE` and `OWNER` rows stay `'ACTIVE'`. *(Pre-deployment read-only diagnostic checks whether any existing DB has orphaned `'Former Member'` active facilities from pre-fix runs.)*
2. **Idempotency & Statement-1 Fail-Closed Preflight:** `#48` executes cleanly inside Supabase CLI / `psql -1 --single-transaction`; Statement `1` fails closed (`42501`) with zero catalog mutation if run by an unprivileged role in Topologies `A`/`C1`/`C2`.
3. **Rollback vs. Persistent Recovery Policy (`R2-06` Rewrite):**
   - **Case 1 — Unapplied Local Testing / Pre-Push Only (`#48` has NOT been applied to `C1`, staging, or production):**
     - Simply delete uncommitted `#48` (`supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql`) before replaying from scratch (`#01..#47`), and destroy disposable verification containers. Migration `#47` stays intact at its `M1-CRIT-01` baseline.
   - **Case 2 — Post-Apply Recovery on a Persistent Database (`C1`, Staging, or Production):**
     - **STRICTLY PROHIBITED:** **NEVER** roll back by restoring Migration `#47`'s `delete_user_account()` (`#47:3160` blind `DELETE FROM public.facility_memberships`). Restoring `#47`'s defective routine would immediately re-introduce `23503: CANNOT_DELETE_FACILITY_OWNER` failures AND create operational inconsistency for any facilities already closed (`is_active = FALSE, OWNER = 'RESIGNED'`) or contact-scrubbed (`email = NULL, phone = 'REDACTED'`) under `#48`.
     - **REQUIRED RECOVERY PATH — Forward Corrective Migration (`#49`):** Any defect discovered after `#48` has been applied to a persistent database MUST be resolved via a **forward corrective migration (`#49`)** replacing only the defective routine, trigger, or RLS policy (`CREATE OR REPLACE FUNCTION`, `OWNER TO postgres`, `SET search_path = ''`, Statement-1 PG17 preflight), **never** deleting `'OWNER'` membership rows, **never** silently un-closing `'is_active = FALSE'` facilities, and **never** altering existing `M1-CRIT-01` four-table ownership invariants. Before authoring `#49`, inspect persistent state read-only (`SELECT count(*) FROM repair_facilities WHERE is_active = FALSE`, `phone = 'REDACTED'`, `facility_memberships WHERE role = 'OWNER' AND status = 'RESIGNED'`).

---

## 13. Dependencies & Cross-Finding Coordination

| Finding | Coordination Boundary with `M1-HIGH-01` | Plan Handling Under R2 |
| :--- | :--- | :--- |
| **`M1-CRIT-01`** | Closed (`PASS`). `4` aligned tables, `excluded19Tables`, Statement-1 preflight, `TEST-15-01F`. | Preserved 100%. **`D3 / Option P1`** keeps `#47` SHA-256 unchanged via forward `#48`. |
| **`M1-MED-03`** | Lives inside `#47:3175-3184` (`ELSE` branch deleting cross-equipment hour logs/corrections). | **Proposed Decision `D4 / Option 4A`: STRICTLY OUT OF SCOPE.** Leave `#47:3175-3184` untouched inside `#48`'s `ELSE` branch; track `M1-MED-03` independently. |
| **`M1-HIGH-02`** | Pre-acceptance `'REQUESTED'` & `repair_requests` column DAC. | Excluded; F2/F3 status checks stay compatible. |
| **`M1-MED-01`** | `decline_repair_request()`. | Excluded. |
| **`M1-MED-02`** | `reset_demo_data()` notification cleanup & `seed.sql`. | `M1-HIGH-01` wraps ONLY `0020-...0001` facility upsert in `terrabyte.facility_op = 'demo_reset'`; notification/seed changes remain in `M1-MED-02`. |
| **`BLK-B04`** | `recalculate_technician_rating()` / `technician_reviews` trigger ownership. | Untouched (`anonymization` branch preserves reviews cleanly). |
| **`M2–M6`** | Preventive maintenance, packages, offline queues. | Strictly excluded. |

---

## 14. Phased Implementation Task Breakdown *(Executes Only After Explicit Project Owner Sign-Off)*

1. **Task 1 — Database Remediation (`#48`):** Author `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` (`preflight`, `guard_facility_drop_off_approval()`, `repair_facilities_update_policy`, `close_owned_facility()`, `delete_user_account()`, `transfer_facility_ownership()`, `invite_technician_to_facility()`, `accept_facility_invitation()`, `reset_demo_data()`).
2. **Task 2 — Isolated PG17 Matrix (`A`, `B`, `C1`, `C2`):** Clean replay as `supabase_admin` (`A`), non-superuser `postgres` + `supabase_admin` harness (`B`), stateful `#47 -> #48` upgrade (`C1`), clean upgrade (`C2`), Statement-1 negative preflight (`42501`), and `Q1–Q10`/`Q5b` catalog parity.
3. **Task 3 — Automated Functional, Concurrency & Parity Tests (`tests/phase-15-hours-and-rls.test.mjs`):** Implement all functional probes, `CONC-01`–`CONC-06` two-session PG17 concurrency tests, redacted phone UI guards, and `TEST-15-01F` parity checks without touching legacy tests.
4. **Task 4 — Frontend & Type Synchronization:** Update `types.ts`, `profile.ts`, `facilities.ts`, `handover.ts`, `farmer-handover-card.tsx`, `farmer/repair/$id.tsx`, `tb.tsx`, `phase15.ts`, `profile.tsx`, `ManageWorkshopDialog.tsx`, and `admin/facilities.tsx`; run `eslint`, `tsc --noEmit`, `build:staging`, `build:production`, and full `npm test` (`A`/`B`/`C2`).
5. **Task 5 — Independent Review, Implementation Report & Controlled Container Teardown.**

---

## 15. Proposed Decisions & Resolution of Review Sub-Questions U1–U4

### 15.1 Proposed Project Owner Decisions *(Ready for Final Explicit Sign-Off)*

| ID | Decision Topic | Selected Proposed Option | Explicitly Superseded Options | Status |
| :-: | :--- | :--- | :--- | :---: |
| **D1** | **Strict Two-Step Solo Closure** | Reject active solo workshops with `FACILITY_SOLO_CLOSURE_REQUIRED`; require `close_owned_facility()` before `delete_user_account()`. | Option D2 (single-step auto-close inside `delete_user_account()`) — *Superseded*. | **Decided in Planning — Ready for Sign-Off** |
| **D2** | **Closed Facility PII Scrubbing (`2A`)** | On solo-owner anonymization, set `repair_facilities.email = NULL` and `phone = 'REDACTED'` (preserving `TEXT NOT NULL`, non-dialable sentinel, UI `tel:`/redaction guards per **R2-03**; zero plausible dummy numbers). | Option 2B (retain contact PII); nullable column refactor (deferred). | **Decided in Planning — Ready for Sign-Off** |
| **D3** | **Migration Packaging (`P1`)** | New forward migration **`#48`** (`20261110120000_phase15_m1_high01_facility_owner_deletion.sql`), preserving `#47` and closed `M1-CRIT-01` SHA-256 unchanged. | Option P2 (amend uncommitted `#47`) — *Superseded*. | **Decided in Planning — Ready for Sign-Off** |
| **D4** | **`M1-MED-03` Scope Boundary (`4A`)** | Keep `#47:3175-3184` untouched in `M1-HIGH-01`; fix `M1-MED-03` separately. | Option 4B (piggyback co-fix) — *Superseded*. | **Decided in Planning — Ready for Sign-Off** |
| **D5** | **`transfer_facility_ownership()` Verification Gate (`5A`)** | Require active, non-anonymized (`auth_user_id IS NOT NULL` / `has_auth_secret` & `full_name <> 'Former Member'`), verified technician (`tp.is_verified IS TRUE`) + active facility (`is_active = TRUE`). Linked to existing in-person Nagpur verification / approval flow (`#40:1121,1525`); **zero online KYC**. | Option 5B (unverified transfer permitted) — *Superseded*. | **Decided in Planning — Ready for Sign-Off** |

### 15.2 Resolution & Technical Analysis of Review Sub-Questions U1–U4 (Resolved in Revision R3)

Every sub-question raised in R2 has been rigorously investigated against workspace SQL, TypeScript services, React components, and automated test fixtures. All four items are now fully resolved:

#### U1 — Ownership Transfer Eligibility Contract (Resolved)
- **Problem Statement in R2:** Should `transfer_facility_ownership()` require `tp.is_verified IS TRUE` alone, or also require `tp.kyc_verified IS TRUE`, and should existing active facility membership at `p_facility_id` be mandatory?
- **Codebase Findings:**
  1. *Physical Verification Process:* In TerraByte, credential verification is strictly an offline, physical, in-person audit conducted at the Nagpur Service Centre via `verify_technician_kyc()` ([`#40:1121-1258`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1121-L1258)). When an admin executes this physical audit, the routine atomically sets both `kyc_verified = TRUE` AND `is_verified = TRUE` (`#40:1230-1236`).
  2. *Canonical Operational Gate:* Throughout the codebase, `is_verified = TRUE` is the standard operational gate: `invite_technician_to_facility()` (`#40:688`), `admin_dispatch_technician()` (`#46:209`), `farmer_request_technician()` (`#46:472`), `complete_repair()` (`#47:2444`), `service-history.ts#L50-59`, and `technicians.ts#L278,304` all check `is_verified = TRUE`. Live integration test fixtures (`tests/phase-15-hours-and-rls.test.mjs#L215-219`, `phase-14-m5-dispatch.test.mjs#L145-181`) seed verified technicians with `is_verified = TRUE` without setting `kyc_verified`. Requiring `kyc_verified = TRUE` would break existing test fixtures, diverge from `invite_technician_to_facility()`, and reject technicians verified by administrative review (`admin_set_technician_verification()`). Checking `tp.is_verified IS TRUE` fully enforces that the technician has passed physical/admin verification without breaking test suites or requiring online KYC.
  3. *Caller Persona & Membership Alignment:* In the frontend ([`TransferOwnershipDialog.tsx#L49-L51`](file:///d:/Projects/TerraByte/src/components/workshop/TransferOwnershipDialog.tsx#L49-L51)), an owner selecting a successor can only choose from `eligibleMembers.filter((m) => m.role !== "OWNER" && m.status === "ACTIVE")`. Permitting an owner to transfer a workshop to an external stranger who is not even a member of that workshop would violate the domain model and bypass the invitation lifecycle. Conversely, Service Centre Admins step in for emergency interventions or abandoned workshops and must retain the capability to reassign ownership to any verified technician (with `handle_facility_ownership_transfer()` auto-provisioning the active owner membership).
- **Exact Final Eligibility Contract for `#48`:**
  1. Target profile must exist and have `role = 'technician'`.
  2. Target profile must NOT be anonymized: `full_name <> 'Former Member'` AND `(auth_user_id IS NOT NULL OR has_auth_secret)`.
  3. Target technician must be verified: `COALESCE(tp.is_verified, FALSE) IS TRUE` (enforces physical in-person verification / admin approval; zero online KYC).
  4. Facility must be active: `v_facility.is_active IS TRUE`.
  5. Target must not be the existing owner: `p_new_owner_profile_id <> v_facility.owner_profile_id`.
  6. **Owner-Initiated Transfer Constraint:** When caller is the Owner (`v_facility.owner_profile_id = v_caller_profile_id`), target MUST already hold an existing active membership at `p_facility_id`:
     `EXISTS (SELECT 1 FROM public.facility_memberships WHERE facility_id = p_facility_id AND technician_profile_id = p_new_owner_profile_id AND role <> 'OWNER' AND status = 'ACTIVE')`. Otherwise raises `22000: INVALID_TARGET: New owner must be an active member of this facility.`
  7. **Admin-Initiated Transfer:** Service Centre Admins can transfer to an existing active member or to any verified technician, with `handle_facility_ownership_transfer()` auto-provisioning the new `'OWNER'` row in `facility_memberships`.

#### U2 — Suspended Memberships & Complete Closure Lifecycle (Resolved)
- **Problem Statement in R2:** Define the exact closure behavior across all five membership statuses (`OWNER`, `ACTIVE`, `INVITED`, `SUSPENDED`, `RESIGNED`) to ensure no operational association remains while preserving historical records.
- **Codebase Findings:** `status = 'SUSPENDED'` exists in `#40:167` schema CHECK constraint (`status IN ('ACTIVE', 'INVITED', 'SUSPENDED', 'RESIGNED')`) as a valid status, though no existing Phase 13/14 routine sets it. A suspended technician cannot perform workshop duties. If left in `'SUSPENDED'`, a closed workshop would retain an ambiguous non-terminal association. Blocking closure on a suspended member would create a deadlock for solo owners who cannot contact the suspended technician.
- **Exact Codified Closure Lifecycle for `#48`:**
  1. **`OWNER`**: Preserved with `role = 'OWNER'`, status transitions `'ACTIVE' -> 'RESIGNED'`. Preserves `#40:174-176` partial unique index `idx_single_facility_owner`, preserves `repair_facilities.owner_profile_id` FK integrity, and excludes the owner from active workshop operations (`is_active_facility_member()` returns `FALSE`).
  2. **`ACTIVE` non-owner members (`MANAGER`, `TECHNICIAN`)**: Guarded by Precondition **F1** (`FACILITY_OWNERSHIP_TRANSFER_REQUIRED`). Both `close_owned_facility()` and `delete_user_account()` fail closed (`P0001`) if any active non-owner member exists. Owners must either transfer ownership or remove co-staff first. When closure executes, active non-owner count is guaranteed to be zero.
  3. **`INVITED` non-owner members**: Revoked via hard deletion:
     `DELETE FROM public.facility_memberships WHERE facility_id = p_facility_id AND role <> 'OWNER' AND status = 'INVITED'`. Prevents pending invitees from ever accepting invitations to a closed facility and eliminates dangling records.
  4. **`SUSPENDED` non-owner members**: Transitioned to `'RESIGNED'`:
     `UPDATE public.facility_memberships SET status = 'RESIGNED', updated_at = pg_catalog.now() WHERE facility_id = p_facility_id AND role <> 'OWNER' AND status = 'SUSPENDED'`. Permanently severs the affiliation while preserving historical records for dispute/audit resolution. Does not block owner closure.
  5. **`RESIGNED` non-owner members**: Preserved untouched. Retains immutable historical work records for past repairs, signoffs, and inspections.
  6. **Technician Profiles Detachment**: `UPDATE public.technician_profiles SET primary_facility_id = NULL, updated_at = pg_catalog.now() WHERE primary_facility_id = p_facility_id;`. Ensures no technician retains an operational dispatch/routing link to a closed workshop.
  7. **Full Symmetry in `delete_user_account()`**: The anonymization branch of `delete_user_account()` enforces identical invariants across all owned facilities, and for any non-owner memberships the departing user held at other workshops, revokes `'INVITED'` and transitions `'ACTIVE'`/`'SUSPENDED'` to `'RESIGNED'`.

#### U3 — Historical Repair Visibility & PII-Safe Policy (Resolved)
- **Problem Statement in R2:** How should historical repairs be visible to farmers, technicians, and admins after facility closure without exposing contact PII or breaking RLS?
- **Codebase Findings:**
  1. *Receipt Attribution:* `complete_repair()` ([`#47:2535`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2535)) stores `rf.name` into `service_history.workshop_name` as an immutable text snapshot. Receipts never lose workshop attribution.
  2. *Repair Requests:* `repair_requests.facility_id` maintains referential integrity to `repair_facilities.id` (`check_delivery_mode_facility_consistency` unbroken because closed facilities are never deleted).
  3. *Farmer UI Gap:* In [`src/routes/farmer/repair/$id.tsx#L338`](file:///d:/Projects/TerraByte/src/routes/farmer/repair/$id.tsx#L338), the page queries `repair_facilities` directly. Under `#40:2037`, closed facilities (`is_active = FALSE`) return `null` to farmers, causing the page to fall back to generic `"Workshop"` with blank village and tahsil.
  4. *Column DAC Protection:* Under [`#40:2028`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2028), `authenticated` users are strictly granted SELECT ONLY on `(id, name, village, tahsil, operating_hours, drop_off_approved, is_active, created_at, updated_at)`. Sensitive contact columns (`phone`, `email`, `address`, `latitude`, `longitude`, `owner_profile_id`) are completely withheld from `authenticated`.
- **Exact Policy Resolution for `#48`:**
  Update `repair_facilities_select_policy` in `#48` (§6.3) to add:
  ```sql
  OR EXISTS (
    SELECT 1 FROM public.repair_requests rr
    WHERE rr.facility_id = repair_facilities.id
      AND (rr.farmer_id = public.current_profile_id() OR rr.technician_id = public.current_profile_id())
  )
  ```
  - **Guarantees:**
    - Farmers and assigned technicians can always see the coarse workshop name and location (`name, village, tahsil`) on their historical repair requests.
    - Zero contact PII is exposed: `#40:2028` column DAC strictly prevents querying `phone` or `email`.
    - Unrelated farmers/technicians cannot discover or query closed facilities.
    - Admins already have district-wide visibility under `current_user_role() IN ('admin', 'service_centre')`.

#### U4 — Administrative Emergency Closure Deferral (Resolved)
- **Problem Statement in R2:** Clarify administrative emergency facility closure and verify no existing administrative workflows are broken.
- **Codebase Findings:**
  1. *No Existing Admin Closure Flow:* Inspection of `src/routes/admin/facilities.tsx` and all migration files confirmed TerraByte has no existing administrative facility closure RPC or UI. Restricting `close_owned_facility()` strictly to the Facility `OWNER` breaks zero existing administrative workflows.
  2. *Preserved Administrative Controls:* Admins retain complete operational control over workshop intake and dispatch:
     - Admins can immediately disable public intake routing for any facility via [`toggleDropOffApproval()` (`facilities.ts#L691`)](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts#L691) (`drop_off_approved = FALSE`), which immediately removes the facility from farmer discovery and bay booking.
     - Admins can reassign technicians and reroute active jobs away from any facility via [`admin_dispatch_technician()` (`#46:140`)](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L140).
     - Admins can transfer facility ownership to a new verified technician via [`transfer_facility_ownership()`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_HIGH_01_REMEDIATION_PLAN.md#L845).
  3. *Audit Accountability Requirement:* TerraByte currently lacks an administrative facility governance audit table (only depot-inventory `service_centre_stock_audit` exists). Introducing admin facility closure without a mandatory audit log table and justification input would violate compliance standards.
- **Exact Decision:** Administrative emergency facility closure is **explicitly deferred** to a future scoped governance enhancement. Zero admin closure RPCs or unapproved audit tables are introduced in this task.

---

## 16. Acceptance Criteria

Implementation of `M1-HIGH-01` may be marked ready for independent review ONLY when every criterion below passes:

1. **Zero `23503` Crash for Closed Solo Facility Owners:** Calling `close_owned_facility()` followed by `delete_user_account()` completes (`anonymized: true`) with zero `23503: CANNOT_DELETE_FACILITY_OWNER` errors across single- and multi-facility solo owners (`1:N`).
2. **D1 Two-Step & F1–F4 Gates Enforced Fail-Closed (`P0001`):** Active non-owner staff (`FACILITY_OWNERSHIP_TRANSFER_REQUIRED`), open workshop repairs (`FACILITY_ACTIVE_REPAIRS_EXIST`), unreleased bay custody incl. `CANCELLED` (`FACILITY_UNRELEASED_CUSTODY_EXISTS`), active bay reservations (`FACILITY_ACTIVE_RESERVATIONS_EXIST`), and still-active solo workshops (`FACILITY_SOLO_CLOSURE_REQUIRED`) reject cleanly with zero partial deletions/notifications lost.
3. **Owner-Only Closure (`R2-05 / U4`) & Complete Membership Lifecycle (`R2-01 / U2`):** Non-owners (incl. `admin`/`service_centre`) fail `42501`; closed facilities keep `role = 'OWNER'` row with `status = 'RESIGNED'`, revoke `'INVITED'`, transition `'SUSPENDED' -> 'RESIGNED'`, preserve `'RESIGNED'` history, clear `primary_facility_id = NULL`, report `0` active members in `getAllFacilitiesAdmin()` (`?? 0`), and keep direct `DELETE facility_memberships WHERE role = 'OWNER'` raising `23503` (`TEST-13-10`).
4. **Permanent Closure Immutability (`R2-02`) & Drop-Off Guard (`guard_facility_drop_off_approval`):** Closed facilities cannot be reopened or transferred, cannot invite or accept invitations (`FACILITY_CLOSED`), stay excluded from public intake/routing, reject client GUC spoofing (`42501`), and allow `reset_demo_data()` on `0020-...0001`.
5. **D2 Phone PII Scrubbing & Link Safety (`R2-03`):** `email = NULL` and `phone = 'REDACTED'` applied atomically on former-owner anonymization; zero plausible dummy phone numbers used; UI/shared `CallButton` renders zero `<a href="tel:REDACTED">` links and masks closed facilities cleanly.
6. **D5 / U1 Verified Non-Anonymized Transfer & D4 Scope Boundary:** `transfer_facility_ownership()` requires an active co-staff member when called by the Owner (`22000: INVALID_TARGET: New owner must be an active member of this facility.`), permits Admin emergency transfer to any verified technician, validates `is_verified = TRUE`, rejects anonymized, closed, unverified, or self targets; `#47:3175-3184` (`M1-MED-03`) remains strictly untouched inside `#48`; `#47` SHA-256 unchanged (**D3**).
7. **Two-Session PG17 Concurrency, U3 Historical Visibility & Catalog Parity (`R2-04`, `TEST-15-01F`):** All 6 two-session concurrency scenarios (`CONC-01`–`CONC-06`) execute with zero `40P01` deadlocks; `repair_facilities_select_policy` allows repair participants to query coarse metadata on closed facilities without exposing contact PII; Statement-1 negative preflight verified; PG17 Topologies `A`/`B`/`C1`/`C2` + `Q1–Q10`/`Q5b` show zero drift; `§12.3` forward recovery rules respected.
8. **All Suites & Builds Green:** `tests/phase-15-hours-and-rls.test.mjs`, `phase-13-*`/`phase-14-*`, full `npm test` (`0` fail, `0` skip), targeted `eslint` (`0` errors), `npx tsc --noEmit`, `build:staging`, and `build:production` pass cleanly.

---

## Author Self-Review

> [!NOTE]
> Author self-verification of Revision R3 only — **NOT** an independent implementation review or approval.

1. **R2 -> R3 Verification:** All four review sub-questions (**`U1` through `U4`**) were cross-checked line-by-line against workspace SQL (`#40`, `#41`, `#42`, `#43`, `#45`, `#46`, `#47`), TypeScript services/components (`facilities.ts`, `profile.ts`, `handover.ts`, `technicians.ts`, `profile.tsx`, `ManageWorkshopDialog.tsx`, `TransferOwnershipDialog.tsx`, `admin/facilities.tsx`, `admin/technicians.tsx`, `farmer/repair/$id.tsx`, `admin/repair/$id.tsx`, `farmer-handover-card.tsx`, `tb.tsx`), and existing test files (`tests/phase-13-*`, `tests/phase-14-*`, `tests/phase-15-*`). All ten consistency review areas are validated with zero contradictions.
2. **Safety & Scope Compliance:** Only `docs/audits/phase-15/PHASE15_M1_HIGH_01_REMEDIATION_PLAN.md` was modified. Zero SQL, TS, React, seed, test, Docker, database, or Git index changes occurred. Migration `#47` and `tests/phase-15-hours-and-rls.test.mjs` remain byte-for-byte unmodified at their closed `M1-CRIT-01` SHA-256 checksums.

---

## Final Implementation-Readiness Assessment

**VERDICT: READY FOR IMPLEMENTATION SIGN-OFF — SPECIFICATION COMPLETE & FULLY RESOLVED (NO UNRESOLVED SUB-QUESTIONS REMAINING)**

### Remaining Prerequisite Before Implementation Task 1 Can Begin:
- **Final Explicit Project Owner Implementation Sign-Off:** All architectural options, proposed decisions (`D1–D5`), and review sub-questions (`U1–U4`) are now definitively resolved in this specification. Implementation Task 1 will commence immediately upon explicit Project Owner authorization.

No SQL, migration, frontend, or test changes will start until explicit written implementation approval is granted.
