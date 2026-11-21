# TerraByte Phase 15 — `M1-HIGH-02` Remediation Plan (Revision R2)
## Pre-Acceptance `'REQUESTED'` Lifecycle Lock & `repair_requests` Column DAC Hardening

**Document Reference:** `docs/audits/phase-15/PHASE15_M1_HIGH_02_REMEDIATION_PLAN.md`  
**Milestone Finding:** `M1-HIGH-02` (Architecture & Security Gap: Permissive pre-acceptance `'REQUESTED'` write paths across sibling RPCs/tables, and PostgREST column DAC & RLS completion bypasses on `public.repair_requests`)  
**Parent Review Reference:** [`docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md#L120-L138)  
**Author:** Antigravity Engineering Agent  
**Date:** 2026-11-21  
**Status:** **REVISION R2 — PROPOSED PLANNING DOCUMENT (Pre-Approval Audit Refinements Incorporated; Awaiting Project Owner Explicit Sign-Off Before Task 1 Execution)**  
**Planning Mode:** Strict planning-only (No code, SQL, test, or config edits; zero database mutations; zero Docker containers; zero staging/production contact)  

---

## 1. Executive Summary

Finding **`M1-HIGH-02`** was uncovered during the Phase 15 Milestone 1 independent architecture review. While Phase 15 M1 successfully locked operating-hour readings, repair notes, and technician checklists when a ticket is in `'REQUESTED'` status, the security model remains incomplete along two critical operational dimensions:

1. **Unclosed Pre-Acceptance `'REQUESTED'` Write Paths Across Sibling RPCs & RLS Policies:**
   An assigned technician on a ticket that remains in `'REQUESTED'` status (not yet accepted) can:
   - Invoke `public.create_quote_atomic()` ([`20261104120000#L632`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632)), which explicitly permits `status IN ('ACCEPTED', 'REQUESTED', ...)` and advances the ticket directly to `'QUOTE_PENDING'` without formal acceptance.
   - Execute direct `INSERT INTO public.quotes` under RLS policy `"Technicians can create quotes"` ([`20261109000000#L567-L582`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L567-L582)), which omits `'REQUESTED'` from its exclusion list.
   - Invoke `public.request_service_centre_part()` ([`20261104110000#L395`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395)), which only rejects `('COMPLETED', 'CANCELLED')`, allowing spare parts to be ordered from the central depot on unaccepted or cancellation-pending tickets.
   - Invoke `public.record_load_test_signoff()` ([`20261106160000#L1606-L1610`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1606-L1610)), which only rejects `'COMPLETED'`, permitting load testing sign-off on unaccepted tickets.
   - Invoke `public.claim_repair_visual_diagnostic()` ([`20261103120000#L59-L87`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L59-L87)), which selects zero status and enforces zero lifecycle checks, while the UI ([`src/routes/technician/job/$id.tsx#L807-L817`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L807-L817)) exposes interactive AI defect scan buttons while `'REQUESTED'`.

2. **Direct PostgREST `UPDATE public.repair_requests` Column Privilege & RLS Bypasses:**
   Role `authenticated` retains column-level `UPDATE` grants on sensitive lifecycle fields:
   `status, status_since, completion_details, is_testing, parts_hold, clarification_note, cancellation_*` ([`20261106160000#L2201-L2219`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2201-L2219)).
   Coupled with legacy RLS policies ([`20261006110000#L8-L46`](file:///d:/Projects/TerraByte/supabase/migrations/20261006110000_phase7_3_technician_decline_rls.sql#L8-L46) and [`20261004100000#L88-L110`](file:///d:/Projects/TerraByte/supabase/migrations/20261004100000_phase5_4_cancellation_approval_foundation.sql#L88-L110)):
   - An assigned technician can execute raw PostgREST `UPDATE repair_requests SET status = 'COMPLETED'` with arbitrary `completion_details`, completely bypassing the `complete_repair()` RPC, `service_history` ledger insertion, and `equipment.status` synchronization, leaving equipment permanently stuck in `'In Repair'`.
   - An assigned technician can directly flip `status = 'IN_PROGRESS'` on a `'REQUESTED'` ticket, skipping quote formulation and farmer approval.
   - A farmer can execute raw PostgREST `UPDATE repair_requests SET status = 'ACCEPTED'`, `status = 'QUOTE_PENDING'`, or `status = 'IN_PROGRESS'` on their own ticket because the farmer update policy only excludes `('CANCELLED', 'COMPLETED')`.

### Summary of Revision R2 Refinements
Revision R2 incorporates 5 concrete security and compatibility refinements directed by the Project Owner:
1. **Strict Allowlist on `OLD.status = 'REQUESTED'` & PostgREST Bypass Elimination:** Transition from `'REQUESTED'` is strictly restricted to `('REQUESTED', 'ACCEPTED', 'CANCELLATION_REQUESTED', 'CANCELLED')` across all callers. Transition to `'ACCEPTED'` strictly requires assigned technician or administrator (`public.current_user_role()::text IN ('admin', 'service_centre')`), eliminating the farmer PostgREST bypass completely.
2. **Role-Scoped Pre-Acceptance Gate in `claim_repair_visual_diagnostic()`:** Blocks pre-acceptance diagnostics strictly for technicians (`v_caller_role = 'technician'`), while preserving farmer intake diagnostics and admin force-rescans on `'REQUESTED'` tickets 100%. Hardens routine to `SECURITY DEFINER`, `OWNER TO postgres`, `SET search_path = ''` with standard JSONB return contract `{ success: false, error: 'CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST' }`.
3. **3-Layer GUC Spoof Protection & Exception Cleanup:** `guard_repair_request_status_transition()` runs as `SECURITY INVOKER`, `OWNER TO postgres`, `SET search_path = ''` and asserts `pg_catalog.current_setting('terrabyte.repair_op', true) = 'complete_repair'` AND `CURRENT_USER = 'postgres'`. `complete_repair()` wraps execution in transaction-local GUC scoping with `BEGIN ... EXCEPTION WHEN OTHERS THEN ... RAISE; END;` cleanup. Verified that `reset_demo_data()` deletes demo repairs and never modifies `COMPLETED` status or `completion_details`.
4. **Farmer Quote Approval & `excluded19Tables` Invariance:** Farmer status updates are mapped strictly to legitimate quote workflows (`QUOTE_PENDING -> IN_PROGRESS`, `QUOTE_PENDING -> QUOTE_REVISED`). `public.repair_requests` remains untouched in `excluded19Tables` (ownership and `service_role` DML unchanged); DAC revocation on `completion_details` targets only `authenticated, anon`.
5. **Full Task 2 PG17 Verification Matrix:** Expanded Task 2 to test all 4 topologies (`A`, `B`, `C1` stateful seed upgrade, `C2` clean upgrade), Statement-0 negative preflight probe (`42501`, 0 catalog mutations), and `TEST-15-01F` catalog parity extension for `#49`.

---

## 2. Exact Finding & Root-Cause Analysis

### 2.1 Codebase File & Line Manifest of Root Causes

| Component / Surface | Exact File & Line Reference | Verified Vulnerability / Gap |
| :--- | :--- | :--- |
| **`create_quote_atomic` RPC** | [`supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632-L634`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632-L634) | Status check explicitly includes `'REQUESTED'`: `IF v_repair.status NOT IN ('ACCEPTED', 'REQUESTED', 'QUOTE_REVISED', 'WAITING_FOR_PARTS') THEN ...`. Lines 719–725 advance status directly to `'QUOTE_PENDING'`. |
| **Quotes `INSERT` RLS Policy** | [`supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L567-L582`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L567-L582) | Policy `"Technicians can create quotes"` checks `r.status NOT IN ('COMPLETED', 'CANCELLED', 'CANCELLATION_REQUESTED')`. It fails to exclude `'REQUESTED'`, allowing direct client PostgREST quote insertion. |
| **`request_service_centre_part` RPC** | [`supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395-L398`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395-L398) | Only rejects closed tickets: `IF v_repair.status IN ('COMPLETED', 'CANCELLED') THEN ...`. Allows parts orders while `'REQUESTED'` or `'CANCELLATION_REQUESTED'`. |
| **`record_load_test_signoff` RPC** | [`supabase/migrations/20261106160000_phase13_database_foundations.sql#L1606-L1610`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1606-L1610) | Only rejects completed tickets: `IF v_repair.status = 'COMPLETED' THEN ...`. Permissive execution on `'REQUESTED'`, `'ACCEPTED'`, and `'WAITING_FOR_PARTS'`. |
| **`claim_repair_visual_diagnostic` RPC** | [`supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L59-L87`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L59-L87) | Selects `id, farmer_id, technician_id, photos, assessment` without selecting `status`. Omits technician lifecycle check, permitting premature AI claim on unaccepted ticket. |
| **Technician Job Route UI** | [`src/routes/technician/job/$id.tsx#L807-L817`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L807-L817) | Renders interactive `<VisualDefectDiagnosticViewer isAssignedTechnician={r.technician_id === profile?.id} />` on `'REQUESTED'` ticket alongside the Accept/Decline action banner. |
| **Column DAC on `repair_requests`** | [`supabase/migrations/20261106160000_phase13_database_foundations.sql#L2201-L2219`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2201-L2219) | `GRANT UPDATE (status, status_since, completion_details, is_testing, parts_hold, ...)` to `authenticated`. `completion_details` should never be client-writable. |
| **Technician UPDATE RLS Policy** | [`supabase/migrations/20261006110000_phase7_3_technician_decline_rls.sql#L27-L34`](file:///d:/Projects/TerraByte/supabase/migrations/20261006110000_phase7_3_technician_decline_rls.sql#L27-L34) | `WITH CHECK (technician_id = current_profile_id() AND status NOT IN ('CANCELLED', 'CANCELLATION_REQUESTED'))`. Permissive clause includes `'COMPLETED'` and allows skipping lifecycle steps. |
| **Farmer UPDATE RLS Policy** | [`supabase/migrations/20261004100000_phase5_4_cancellation_approval_foundation.sql#L104-L110`](file:///d:/Projects/TerraByte/supabase/migrations/20261004100000_phase5_4_cancellation_approval_foundation.sql#L104-L110) | `WITH CHECK (farmer_id = current_profile_id() AND status NOT IN ('CANCELLED', 'COMPLETED'))`. Permissive clause allows farmer to push `status = 'ACCEPTED'`, `QUOTE_PENDING'`, or `'IN_PROGRESS'`. |

---

## 3. Exhaustive `repair_requests` Mutation & Dependency Audit

A full AST and source scan across all 167 application files in `src/` identified exactly **20 client-side update call sites** targeting `repair_requests`. All 20 locations are encapsulated within services (`repair-requests.ts`, `quotes.ts`, `quote-action-handler.ts`, `parts-desk.ts`, and `repair-notes.ts`). Zero direct updates originate in UI route components (`src/routes/*`).

### 3.1 Audit Matrix of Client Update Call Sites

| Call Site (File & Line) | Calling Method | Target Columns Updated | Current Business Transition | Impact if Column DAC Revoked |
| :--- | :--- | :--- | :--- | :--- |
| `repair-requests.ts:1031` | `acceptRepairRequest()` | `status, status_since` | `REQUESTED -> ACCEPTED` | **Fails if status revoked** |
| `repair-requests.ts:558` | `requestCancellation()` | `status, cancellation_*` | `* -> CANCELLATION_REQUESTED` | **Fails if status revoked** |
| `repair-requests.ts:731` | `rejectCancellation()` | `status, cancellation_admin_response, status_since` | `CANCELLATION_REQUESTED -> prev` | **Fails if status revoked** |
| `repair-requests.ts:1404` | `requestParts()` | `status, is_testing, parts_hold` | `IN_PROGRESS -> WAITING_FOR_PARTS` | **Fails if status revoked** |
| `repair-requests.ts:1668` | `resumeRepair()` | `status, parts_hold, status_since` | `WAITING_FOR_PARTS -> IN_PROGRESS` | **Fails if status revoked** |
| `repair-requests.ts:1203` | `updateRepairTimeline()` | `updated_at` | Metadata touch | Fails if updated_at revoked |
| `repair-requests.ts:1544` | `updatePartsHold()` | `parts_hold` | Blocker update | Fails if parts_hold revoked |
| `repair-requests.ts:1799` | `startTesting()` | `is_testing` | Testing flag ON | Fails if is_testing revoked |
| `repair-requests.ts:1900` | `stopTesting()` | `is_testing` | Testing flag OFF | Fails if is_testing revoked |
| `repair-notes.ts:309` | `saveRepairAssessment()` | `assessment` | Note & symptom payload | Fails if assessment revoked |
| `quotes.ts:796` | `submitQuoteRevisionRequest()` | `status, clarification_note, status_since` | `QUOTE_PENDING -> QUOTE_REVISED` | **Fails if status revoked** |
| `quotes.ts:1069` | `respondToQuote()` | `status, status_since` | `QUOTE_PENDING -> IN_PROGRESS` | **Fails if status revoked** |
| `quotes.ts:1272` | `approveQuote()` | `status, status_since` | `QUOTE_PENDING -> IN_PROGRESS` | **Fails if status revoked** |
| `quotes.ts:1596` | `requestQuoteRevision()` | `status, clarification_note, status_since` | `QUOTE_PENDING -> QUOTE_REVISED` | **Fails if status revoked** |
| `quote-action-handler.ts:420` | `handleQuoteApprove()` | `status, status_since` | `QUOTE_PENDING -> IN_PROGRESS` | **Fails if status revoked** |
| `quote-action-handler.ts:534` | `handleQuoteReject()` | `status, clarification_note, status_since` | `QUOTE_PENDING -> QUOTE_REVISED` | **Fails if status revoked** |
| `parts-desk.ts:534` | `orderPartForRepair()` | `status, status_since, parts_hold` | `IN_PROGRESS -> WAITING_FOR_PARTS` | **Fails if status revoked** |
| `parts-desk.ts:890` | `touchRepair()` | `updated_at` | Requisition sync | Fails if updated_at revoked |
| `parts-desk.ts:1110` | `syncHoldState()` | `parts_hold` | Requisition sync | Fails if parts_hold revoked |
| `parts-desk.ts:1547` | `updateEtaHold()` | `parts_hold` | ETA update | Fails if parts_hold revoked |

### 3.2 Key Findings from Client Audit
1. **`completion_details` is NEVER written by client code:**  
   `completeRepair()` ([`src/lib/services/repair-requests.ts:2071`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L2071)) delegates exclusively to `public.complete_repair()` RPC. Direct client UPDATE on `completion_details` can be **immediately revoked** from `authenticated, anon` with zero client disruption!
2. **`status = 'COMPLETED'` is NEVER written by client code:**  
   The UI always calls `completeRepair()`. Direct client mutation to `status = 'COMPLETED'` is an illegitimate bypass and must be blocked.
3. **`status` cannot be completely revoked without rewriting 12 core client workflows:**  
   Quote approval, quote revision, parts hold, and cancellation requests all rely on direct client `.update({ status: ... })`.
   *Architectural Recommendation:* Rather than a disruptive blanket revocation of `UPDATE (status)` which would require rewriting multiple frontend services, TerraByte should implement **Defense-in-Depth Option D**:
   - Explicit column DAC revocation on `completion_details`.
   - A state-machine transition guard trigger `guard_repair_request_status_transition()` that strictly governs allowed status transitions.
   - Hardened RLS `WITH CHECK` policies disallowing illegal status mutations.

---

## 4. Proposed Target Architecture: Option D (Three-Layer Protection)

```
                                    CLIENT / POSTGREST LAYER
                                                │
                     ┌──────────────────────────┴──────────────────────────┐
                     ▼                                                     ▼
        RPC Calls (complete_repair,                         Direct Client UPDATE Calls
       cancel_repair, approve_cancel)                      (accept, quote approval, etc.)
                     │                                                     │
                     ▼                                                     ▼
     Sets session GUC (transaction-local):               Checks Column DAC:
     PERFORM pg_catalog.set_config(                      `completion_details` REVOKED (42501)
       'terrabyte.repair_op', 'complete_repair', true);                     │
                     │                                                     ▼
                     │                                   Checks Hardened RLS Policy:
                     │                                   Cannot set status = 'COMPLETED'
                     │                                   Cannot set status = 'IN_PROGRESS'
                     │                                   from 'REQUESTED' (42501)
                     │                                                     │
                     └──────────────────────────┬──────────────────────────┘
                                                ▼
                                    DATABASE TRIGGER LAYER
                        trg_guard_repair_request_status_transition
                                                │
                     ┌──────────────────────────┴──────────────────────────┐
                     ▼                                                     ▼
          If status -> 'COMPLETED':                             If status -> Other:
      Asserts terrabyte.repair_op = 'complete_repair'     Enforces Strict State Machine Graph:
      AND CURRENT_USER = 'postgres'                       • REQUESTED -> only in allowlist:
      (Direct client call fails closed: 42501)              ('REQUESTED','ACCEPTED','CANCELLATION_REQUESTED','CANCELLED')
                                                          • REQUESTED -> ACCEPTED requires tech/admin
                                                          • Farmer -> IN_PROGRESS strictly from QUOTE_PENDING
```

### 4.1 Layer 1: Column DAC Hardening & `excluded19Tables` Invariance
Execute in forward migration `#49`:
```sql
-- Revoke completion_details from untrusted client roles (only complete_repair RPC writes this)
REVOKE UPDATE (completion_details) ON public.repair_requests FROM authenticated, anon;
```
> [!IMPORTANT]
> **`excluded19Tables` Invariance:**  
> In `tests/phase-15-hours-and-rls.test.mjs:1587-1607` (`TEST-15-01F`), `public.repair_requests` is one of the 19 untouched historical tables audited for catalog ownership (`postgres`), RLS flags (`relrowsecurity = true`, `relforcerowsecurity = false`), and `service_role` full DML parity.  
> Forward migration `#49` **does NOT change table ownership** of `repair_requests` and **does NOT revoke any privileges from `service_role` or `postgres`**. The column DAC revocation is strictly scoped to `authenticated, anon`.

### 4.2 Layer 2: Scoped Transaction GUC & Transition Trigger
Following the exact established pattern of `terrabyte.equipment_op` from `#47` ([`#47:1104-1193`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1104-L1193)):

1. **Transaction-Local GUC Wrapping in `complete_repair()`:**
   ```sql
   DECLARE
     v_prev_op TEXT;
   BEGIN
     v_prev_op := NULLIF(pg_catalog.current_setting('terrabyte.repair_op', true), '');
     PERFORM pg_catalog.set_config('terrabyte.repair_op', 'complete_repair', true);

     BEGIN
       -- Execute completion logic, service_history ledger insert, equipment sync, and status update
       UPDATE public.repair_requests
       SET status = 'COMPLETED',
           completion_details = ...
       WHERE id = p_repair_request_id;

       PERFORM pg_catalog.set_config('terrabyte.repair_op', COALESCE(v_prev_op, ''), true);
     EXCEPTION WHEN OTHERS THEN
       PERFORM pg_catalog.set_config('terrabyte.repair_op', COALESCE(v_prev_op, ''), true);
       RAISE;
     END;
   END;
   ```

2. **Trigger Function Specification:**  
   `public.guard_repair_request_status_transition()`:
   - **Execution Context:** `SECURITY INVOKER`, `OWNER TO postgres`, `SET search_path = ''`.
   - **Attach:** `BEFORE UPDATE ON public.repair_requests FOR EACH ROW EXECUTE FUNCTION public.guard_repair_request_status_transition();`.
   - **Direct Completion Guard (Anti-Spoofing):**
     ```sql
     IF NEW.status = 'COMPLETED' THEN
       IF pg_catalog.current_setting('terrabyte.repair_op', true) IS DISTINCT FROM 'complete_repair'
          OR CURRENT_USER <> 'postgres' THEN
         RAISE EXCEPTION 'DIRECT_COMPLETION_DISALLOWED: Direct client UPDATE to COMPLETED status is prohibited. Use public.complete_repair() RPC.'
           USING ERRCODE = '42501';
       END IF;
     END IF;
     ```
     *Spoofing Immunity:* Direct client PostgREST calls run as `authenticated`, where `CURRENT_USER` is never `'postgres'`. Even if an attacker executed `SELECT set_config(...)`, the `CURRENT_USER = 'postgres'` check fails closed.
   - **Strict Allowlist on `OLD.status = 'REQUESTED'`:**
     ```sql
     IF OLD.status = 'REQUESTED' THEN
       -- Valid transitions from REQUESTED are strictly limited:
       IF NEW.status NOT IN ('REQUESTED', 'ACCEPTED', 'CANCELLATION_REQUESTED', 'CANCELLED') THEN
         RAISE EXCEPTION 'INVALID_PRE_ACCEPTANCE_TRANSITION: Cannot transition repair from REQUESTED to % (must be ACCEPTED, CANCELLATION_REQUESTED, or CANCELLED).', NEW.status
           USING ERRCODE = '22000';
       END IF;

       -- Eliminate Farmer PostgREST Acceptance Bypass:
       IF NEW.status = 'ACCEPTED' THEN
         IF NOT (
           (public.current_user_role()::text IN ('admin', 'service_centre'))
           OR (
             public.current_user_role()::text = 'technician'
             AND (NEW.technician_id = public.current_profile_id() OR OLD.technician_id = public.current_profile_id())
           )
         ) THEN
           RAISE EXCEPTION 'UNAUTHORIZED_STATUS_TRANSITION: Only the assigned technician or an administrator can accept a repair request.'
             USING ERRCODE = '42501';
         END IF;
       END IF;
     END IF;
     ```
   - **Farmer Lifecycle Guard (Zero-Regression for Quote Workflows):**
     ```sql
     IF public.current_user_role()::text = 'farmer' THEN
       IF NEW.status = 'IN_PROGRESS' THEN
         IF OLD.status NOT IN ('QUOTE_PENDING', 'IN_PROGRESS') THEN
           RAISE EXCEPTION 'UNAUTHORIZED_STATUS_TRANSITION: Farmers can only advance repair to IN_PROGRESS upon approving a pending quote.'
             USING ERRCODE = '42501';
         END IF;
       END IF;
     END IF;
     ```

3. **Audit of `reset_demo_data()` and other `SECURITY DEFINER` RPCs:**
   - Audited [20261110120000_phase15_m1_high01_facility_owner_deletion.sql#L1370](file:///d:/Projects/TerraByte/supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql#L1370): `reset_demo_data()` executes `DELETE FROM public.repair_requests WHERE id = ANY(v_demo_repair_ids)`. It never sets `status = 'COMPLETED'` and never writes `completion_details`.
   - Audited all other system RPCs (`cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`, `admin_dispatch_technician`, `submit_workshop_dropoff_repair`, `record_load_test_signoff`): zero routines update `status = 'COMPLETED'`.
   - `complete_repair()` is the **exclusive** routine setting `COMPLETED`, ensuring complete compatibility with zero breakage across the entire database catalog.

### 4.3 Layer 3: Sibling Pre-Acceptance RPC Hardening

1. **`create_quote_atomic()`** ([`20261104120000#L632`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632)):
   Replace permissive check:
   ```sql
   -- Strict pre-acceptance guard: REQUESTED disallows quote formulation
   IF v_repair.status NOT IN ('ACCEPTED', 'QUOTE_REVISED', 'WAITING_FOR_PARTS') THEN
     RAISE EXCEPTION 'Cannot create quote: Repair ticket is in % status (must be ACCEPTED, QUOTE_REVISED, or WAITING_FOR_PARTS).', v_repair.status
       USING ERRCODE = '22000';
   END IF;
   ```

2. **Quotes `INSERT` RLS Policy** ([`20261109000000#L567-L582`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L567-L582)):
   Replace `"Technicians can create quotes"` with:
   ```sql
   CREATE POLICY "Technicians can create quotes"
     ON public.quotes FOR INSERT
     TO authenticated
     WITH CHECK (
       (
         technician_id = public.current_profile_id()
         AND EXISTS (
           SELECT 1 FROM public.repair_requests r
           WHERE r.id = quotes.repair_request_id
             AND r.technician_id = public.current_profile_id()
             AND r.status NOT IN ('REQUESTED', 'COMPLETED', 'CANCELLED', 'CANCELLATION_REQUESTED')
         )
       )
       OR public.current_user_role()::text IN ('admin', 'service_centre')
     );
   ```

3. **`request_service_centre_part()`** ([`20261104110000#L395-L398`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395-L398)):
   Replace permissive check:
   ```sql
   IF v_repair.status IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED') THEN
     RAISE EXCEPTION 'Cannot request spare parts: Repair ticket is in % status (must be active and accepted).', v_repair.status
       USING ERRCODE = '22000';
   END IF;
   ```

4. **`record_load_test_signoff()`** ([`20261106160000#L1606-L1610`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1606-L1610)):
   Replace permissive check:
   ```sql
   IF v_repair.status NOT IN ('IN_PROGRESS') THEN
     RAISE EXCEPTION 'INVALID_STATUS: Load test results can only be recorded when repair is IN_PROGRESS (current status: %).', v_repair.status
       USING ERRCODE = '22000';
   END IF;
   ```

5. **`claim_repair_visual_diagnostic()`** ([`20261103120000#L59-L87`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L59-L87)):
   Hardened with:
   - Configuration: `SECURITY DEFINER`, `OWNER TO postgres`, `SET search_path = ''`.
   - Role-Scoped Pre-Acceptance Check:
     ```sql
     -- Technicians cannot run visual diagnostics before accepting the job request.
     -- Farmer intake diagnostics and admin force-rescans on REQUESTED tickets remain 100% permitted.
     IF v_caller_role = 'technician' AND v_record.status = 'REQUESTED' THEN
       RETURN pg_catalog.jsonb_build_object(
         'success', false,
         'error', 'CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST',
         'details', 'Technicians cannot initiate visual defect diagnostics before accepting the repair ticket.'
       );
     END IF;
     ```
   - Matches exact JSONB return contract handled by [`src/routes/api/assess-visual-defect.ts:190-205`](file:///d:/Projects/TerraByte/src/routes/api/assess-visual-defect.ts#L190-L205).
   - Preserves historical migration `#41` untouched, maintaining 100% pass rate in [`tests/diagnostics-contract.test.mjs`](file:///d:/Projects/TerraByte/tests/diagnostics-contract.test.mjs).

### 4.4 Layer 4: UI Guard in Technician Job Route
In `src/routes/technician/job/$id.tsx`:
1. Guard `<VisualDefectDiagnosticViewer>` at line 807 with `isAssignedTechnician={r.technician_id === profile?.id && r.status !== 'REQUESTED'}`.
2. If `r.status === 'REQUESTED'`, render an informational notice on the card:
   *"Accept this job request to run AI defect scans and annotate diagnostic photos."*

---

## 5. Security & Abuse-Case Matrix

| # | Attack Vector / Abuse Scenario | Unmitigated Outcome | Mitigated Outcome under Option D | Enforcing Layer |
| :- | :--- | :--- | :--- | :--- |
| **A1** | Assigned tech calls `create_quote_atomic()` on `'REQUESTED'` ticket | Quote created; ticket advanced to `'QUOTE_PENDING'` without acceptance | **Blocked**: SQLSTATE `22000` (`Cannot create quote: Repair ticket is in REQUESTED status`) | `create_quote_atomic` RPC |
| **A2** | Assigned tech runs direct PostgREST `INSERT INTO quotes` on `'REQUESTED'` ticket | Quote row inserted, bypassing acceptance | **Blocked**: SQLSTATE `42501` (`permission denied by RLS policy`) | Quotes `INSERT` RLS |
| **A3** | Tech calls `request_service_centre_part()` on `'REQUESTED'` or `'CANCELLATION_REQUESTED'` ticket | Depot parts reserved for unaccepted / cancelled job | **Blocked**: SQLSTATE `22000` (`Cannot request spare parts: Repair ticket is in REQUESTED status`) | `request_service_centre_part` RPC |
| **A4** | Tech or member calls `record_load_test_signoff()` on `'REQUESTED'` ticket | Machine marked tested before quote or physical inspection | **Blocked**: SQLSTATE `22000` (`INVALID_STATUS: Load test results can only be recorded when repair is IN_PROGRESS`) | `record_load_test_signoff` RPC |
| **A5** | Tech calls `claim_repair_visual_diagnostic()` on `'REQUESTED'` ticket | Gemini AI token consumed, claim recorded on unaccepted ticket | **Blocked**: Returns `{ success: false, error: 'CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST' }` | `claim_repair_visual_diagnostic` RPC |
| **A6** | Assigned tech runs direct `UPDATE repair_requests SET status = 'COMPLETED'` | Bypasses `complete_repair()`, leaves equipment stuck in `'In Repair'`, `service_history` has 0 rows | **Blocked**: SQLSTATE `42501` (`DIRECT_COMPLETION_DISALLOWED`) | Trigger + RLS |
| **A7** | Assigned tech runs direct `UPDATE repair_requests SET completion_details = '...'` | Falsifies completion notes without ledger record | **Blocked**: SQLSTATE `42501` (`permission denied for column completion_details`) | Column DAC |
| **A8** | Assigned tech runs direct `UPDATE repair_requests SET status = 'IN_PROGRESS'` from `'REQUESTED'` | Bypasses quote formulation and farmer approval | **Blocked**: SQLSTATE `22000` (`INVALID_PRE_ACCEPTANCE_TRANSITION`) | Trigger + RLS |
| **A9** | Farmer runs direct `UPDATE repair_requests SET status = 'ACCEPTED'` via PostgREST | Farmer accepts/advances their own ticket | **Blocked**: SQLSTATE `42501` (`UNAUTHORIZED_STATUS_TRANSITION`) | Trigger + RLS |
| **A10** | Farmer runs direct `UPDATE repair_requests SET status = 'IN_PROGRESS'` | Unilateral start of repair work | **Blocked**: SQLSTATE `42501` (`UNAUTHORIZED_STATUS_TRANSITION`) | Trigger + RLS |
| **A11** | Former/reassigned technician attempts post-unassignment mutation | Stale update leaks into ticket | **Blocked**: SQLSTATE `42501` (`r.technician_id = current_profile_id()`) | RLS |

---

## 6. Migration Specification: Forward Migration `#49`

All database alterations will be encapsulated in a new, atomic forward migration:  
`supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`.

### 6.1 Statement-0 Read-Only PG17 Preflight
In accordance with established TerraByte migration safety standards:
```sql
DO $$
DECLARE
  v_role TEXT := CURRENT_USER;
  v_owner TEXT;
  v_routine RECORD;
  v_expected_routines TEXT[] := ARRAY[
    'create_quote_atomic',
    'request_service_centre_part',
    'record_load_test_signoff',
    'claim_repair_visual_diagnostic',
    'complete_repair'
  ];
BEGIN
  -- 1. Enforce superuser execution role
  IF v_role NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'M1-HIGH-02 Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  -- 2. Verify table ownership on public.repair_requests (must remain postgres)
  SELECT tableowner INTO v_owner
  FROM pg_catalog.pg_tables
  WHERE schemaname = 'public' AND tablename = 'repair_requests';

  IF v_owner != 'postgres' AND v_role != 'supabase_admin' THEN
    RAISE EXCEPTION 'M1-HIGH-02 Preflight: repair_requests tableowner is %, expected postgres', v_owner
      USING ERRCODE = '42501';
  END IF;

  -- 3. Verify existence and postgres ownership of all routines being modified
  FOR v_routine IN
    SELECT p.proname, r.rolname AS routine_owner
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_expected_routines)
  LOOP
    IF v_routine.routine_owner != 'postgres' AND v_role != 'supabase_admin' THEN
      RAISE EXCEPTION 'M1-HIGH-02 Preflight: Routine public.% owner is %, expected postgres',
        v_routine.proname, v_routine.routine_owner
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
END $$;
```

### 6.2 Lock Ordering & Concurrency Protection
To prevent deadlocks (`40P01`), migration `#49` routines adhere to the strict canonical lock hierarchy:  
`repair_requests (FOR UPDATE)` -> `quotes (FOR UPDATE)` -> `service_centre_part_requests`.  
Zero reverse ordering.

---

## 7. Frontend, Service-Layer & TypeScript Change Manifest

### Planned Tracked File Modifications

| File Path | Nature of Change | Planned Scope |
| :--- | :---: | :--- |
| `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | **New File** | Forward migration `#49` implementing DAC, triggers, RPC updates, and RLS policies. |
| `src/routes/technician/job/$id.tsx` | Modified | Guard `<VisualDefectDiagnosticViewer>` with `r.status !== 'REQUESTED'`, show informational banner when `'REQUESTED'`. |
| `src/lib/services/repair-requests.ts` | Modified | Error handling enhancements for `INVALID_PRE_ACCEPTANCE_TRANSITION` and `DIRECT_COMPLETION_DISALLOWED`. |
| `src/components/diagnostics/visual-defect-diagnostic-viewer.tsx` | Modified | Handle `CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST` error cleanly in toast notifications. |
| `tests/phase-15-hours-and-rls.test.mjs` | Modified | Add `TEST-15-01H` test suite covering all 11 abuse cases, and extend `TEST-15-01F` for `#49` catalog parity. |
| `docs/audits/phase-15/PHASE15_M1_HIGH_02_REMEDIATION_PLAN.md` | **Tracked File** | This approved remediation plan. |

---

## 8. Test & Verification Plan

### 8.1 Automated Test Suite Additions (`TEST-15-01H`)
In `tests/phase-15-hours-and-rls.test.mjs`, add top-level subsuite:  
`TEST-15-01H: M1-HIGH-02 Pre-Acceptance 'REQUESTED' Lock, Column DAC & Direct PostgREST Hardening`:
1. `TEST-15-01H.1`: Sibling quote formulation fails on `'REQUESTED'` ticket (`create_quote_atomic` raises `22000`).
2. `TEST-15-01H.2`: Direct quote insertion fails on `'REQUESTED'` ticket (RLS policy blocks).
3. `TEST-15-01H.3`: Parts requisition fails on `'REQUESTED'` and `'CANCELLATION_REQUESTED'` tickets (`request_service_centre_part` raises `22000`).
4. `TEST-15-01H.4`: Load test signoff fails on `'REQUESTED'`, `'ACCEPTED'`, and `'WAITING_FOR_PARTS'` tickets (`record_load_test_signoff` raises `22000`).
5. `TEST-15-01H.5`: Visual diagnostic claim fails for technician on `'REQUESTED'` ticket (returns `CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST`).
6. `TEST-15-01H.6`: Visual diagnostic claim succeeds for farmer during intake and admin force-rescan on `'REQUESTED'` ticket.
7. `TEST-15-01H.7`: Direct client `UPDATE repair_requests SET status = 'COMPLETED'` fails closed (`DIRECT_COMPLETION_DISALLOWED`, `42501`).
8. `TEST-15-01H.8`: Direct client `UPDATE repair_requests SET completion_details = '...'` fails closed (column DAC `42501`).
9. `TEST-15-01H.9`: Direct client `UPDATE repair_requests SET status = 'IN_PROGRESS'` on `'REQUESTED'` ticket fails closed (`INVALID_PRE_ACCEPTANCE_TRANSITION`).
10. `TEST-15-01H.10`: Farmer direct `UPDATE repair_requests SET status = 'ACCEPTED'` fails closed (`UNAUTHORIZED_STATUS_TRANSITION`).
11. `TEST-15-01H.11`: Farmer direct `UPDATE repair_requests SET status = 'IN_PROGRESS'` fails closed (`UNAUTHORIZED_STATUS_TRANSITION`).
12. `TEST-15-01H.12`: Two-session concurrency test: concurrent `decline_repair_request` vs. `create_quote_atomic` executes without deadlock or corrupt transition.
13. `TEST-15-01H.13`: Full regression verification ensuring legitimate `acceptRepairRequest`, quote approvals, parts holds, and load tests succeed without error.

### 8.2 Multi-Topology Verification Harness & Extension of `TEST-15-01F`
Run via disposable Docker PostgreSQL 17 containers across all four topologies:
- **Topology A** (`port 54451`): Clean DB, replayed `#01..#49` sequentially as `supabase_admin`.
- **Topology B** (`port 54452`): Clean DB, replayed `#01..#49` as non-superuser `postgres` on `clean_pg`.
- **Topology C1 (Stateful Upgrade)** (`port 54453`): Replay `#01..#48` -> run `tests/fixtures/demo-seed.sql` state -> forward migration `#49` as `supabase_admin`.
- **Topology C2 (Clean Upgrade)** (`port 54454`): Replay `#01..#48` as `supabase_admin`, then forward migration `#49`.
- **Statement-0 Negative Preflight Probe:** Execute `#49` as role `authenticated`; assert immediate `42501` exception and 0 catalog mutations.
- **`TEST-15-01F` Catalog Parity Extension:**
  Assert `guard_repair_request_status_transition`, `claim_repair_visual_diagnostic`, `create_quote_atomic`, `request_service_centre_part`, `record_load_test_signoff`, and `complete_repair` have `proowner = 'postgres'`, strict `search_path = ''`, and expected security invoker/definer attributes.
- **Target Expectation:** `475+/475+ pass` across all topologies with 0 failures, 0 skips, clean staging & production builds, and 0 ESLint errors in modified lines.

---

## 9. Phased Implementation Task Breakdown

Upon explicit Project Owner sign-off, implementation will proceed through 5 discrete, reviewable tasks:

### Task 1 — Forward Migration `#49` Authoring
- Author `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`.
- Include Statement-0 preflight, trigger function, RLS policies, column DAC revocations, and sibling RPC updates.
- Verify SHA-256 integrity and SQL syntax.

### Task 2 — Multi-Topology Replay & Preflight Probes (Topologies A, B, C1, C2)
- Boot isolated PG17 containers for Topologies A, B, C1, and C2.
- Execute negative Statement-0 preflight probe (unsupported role rejection).
- Replay `#49` across all 4 topologies and verify catalog parity, `excluded19Tables` preservation, and ownership.
- Teardown disposable containers.

### Task 3 — Automated Test Authoring & Verification (`TEST-15-01H`)
- Author `TEST-15-01H` test cases in `tests/phase-15-hours-and-rls.test.mjs`.
- Extend `TEST-15-01F` routine catalog checks for `#49`.
- Run test suite against clean PG17 container.
- Confirm 100% pass across all abuse vectors and zero regressions on existing suites.

### Task 4 — UI & Service-Layer Integration & Production Builds
- Update `src/routes/technician/job/$id.tsx` and `src/components/diagnostics/visual-defect-diagnostic-viewer.tsx`.
- Update error handling in `src/lib/services/repair-requests.ts`.
- Run `npm run build:staging`, `npm run build:production`, and targeted `npx eslint`.
- Execute multi-topology test run across A, B, C1, and C2.

### Task 5 — Final Independent Review, Documentation & Acceptance Report
- Perform acceptance criteria audit against R2 plan.
- Author `docs/audits/phase-15/PHASE15_M1_HIGH_02_IMPLEMENTATION_REPORT.md`.
- Verify Git cleanliness and baseline preservation.

---

## 10. Decisions Recorded & Approved

The following decisions have been provisionally accepted by the Project Owner on 2026-11-21:

### Decision D1: Mechanism for Enforcing `complete_repair()` as Exclusive Path to `status = 'COMPLETED'`
- **Approved Choice:** **Option 1A (Three-Layer Scoped GUC + Trigger + DAC)**.
- **Specification:** Implement `trg_guard_repair_request_status_transition` checking `current_setting('terrabyte.repair_op', true) = 'complete_repair'` AND `CURRENT_USER = 'postgres'`, combined with revoking `UPDATE (completion_details)` from `authenticated, anon`. Matches the exact pattern of `terrabyte.equipment_op` from `#47`. Preserves all 12 client services.

### Decision D2: Status Gate for `record_load_test_signoff()`
- **Approved Choice:** **Option 2A (Strictly `IN_PROGRESS`)**.
- **Specification:** Allow load testing sign-off strictly when `status = 'IN_PROGRESS'`. Prevents premature testing while waiting for parts or before ticket acceptance.

### Decision D3: Visual Diagnostic UI Behavior on `'REQUESTED'` Tickets
- **Approved Choice:** **Option 3A (Read-Only Mode with Informational Notice)**.
- **Specification:** Allow assigned technicians to view breakdown photos, but disable interactive AI scanning / force rescan buttons until the ticket is accepted, rendering a banner: *"Accept this job request to enable AI visual defect scans."* Preserves farmer intake diagnostics and admin force-rescan 100%.

### Decision D4: Migration Packaging
- **Approved Choice:** **Option 4A (Forward Migration `#49`)**.
- **Specification:** Package all changes as new forward migration `#49` (`supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`). Preserves immutable migrations `#47` and `#48`.

---

## Author Self-Review & Readiness

- **Plan Completeness:** All 10 required sections thoroughly articulated with exact code references, architectural analysis, and R2 audit resolutions.
- **Safety Boundary Adherence:** Zero code modified, zero migrations created, zero databases touched, zero Git staging.
- **Implementation Readiness:** Ready for immediate implementation of Task 1 upon Project Owner explicit authorization.
