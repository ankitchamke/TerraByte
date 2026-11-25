# TerraByte Phase 15 — M1-MED-01 / M1-MED-02 / M1-MED-03 Consolidated Remediation Plan
## Forward Migration #50: Decline Attribution, Demo Reset Scoping & Account Deletion Audit Preservation (Revision R1)

**Document Reference:** `docs/audits/phase-15/PHASE15_M1_MED_REMEDIATION_PLAN.md`  
**Milestone Findings Covered:**  
- `M1-MED-01` (`decline_repair_request()` admin attribution to admin UUID instead of assigned technician, unassigned decline bypass, and omitted `service_role` grant)  
- `M1-MED-02` (`reset_demo_data()` broadcast `/admin` and demo staff notification leaks, plus carried-forward `supabase/seed.sql` drift)  
- `M1-MED-03` (`delete_user_account()` hard-delete `ELSE` branch deletes audit rows across *any* equipment by actor IDs instead of setting actor foreign keys to `NULL`)  
**Target Migration:** Forward Migration `#50` (`supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql`)  
**Author:** Antigravity (DeepMind)  
**Creation Date:** 2026-11-21  
**Status:** **PROPOSED (Revision R1 Awaiting Project Owner Review & Approval)**  

---

## 1. Executive Summary & Scope Boundary

With findings `M1-CRIT-01` (Superuser baseline ownership alignment), `M1-HIGH-01` (Facility owner account deletion failure / Migration `#48`), and `M1-HIGH-02` (Pre-acceptance `'REQUESTED'` lock & column DAC / Migration `#49`) fully remediated and verified, findings **`M1-MED-01`**, **`M1-MED-02`**, and **`M1-MED-03`** represent the **final three open code and schema defects** gating overall Phase 15 Milestone 1 sign-off.

This consolidated remediation plan outlines the architecture, SQL specifications, test strategies, and multi-topology verification plan to resolve all three findings atomically in forward migration `#50` (`20261111000000_phase15_m1_med_cleanup.sql`) and aligned configuration in `supabase/seed.sql`.

### Core Remediation Objectives
1. **`M1-MED-01`**: In `decline_repair_request()`, require `technician_id IS NOT NULL` (raising `CANNOT_DECLINE_UNASSIGNED`), append the assigned technician's UUID (`v_rep.technician_id`) to `declined_by` rather than the caller UUID (ensuring admin-initiated declines attribute properly to the technician), and grant execute permissions to `service_role`.
2. **`M1-MED-02`**: In `reset_demo_data()`, extend notification cleanup to wipe orphaned broadcast `/admin` hour-correction notices matching demo equipment models and demo staff accounts (`v_demo_tech_id`, `v_demo_admin_id`, and Nagpur demo evaluation users) without deleting non-demo notifications. Synchronize `supabase/seed.sql` entities (`e2` Power Tiller VST Shakti 130 DI, `e3` Harvester John Deere W70, and `ON CONFLICT (service_centre_id, part_number)`).
3. **`M1-MED-03`**: In `delete_user_account()`, preserve 100% of `#48`'s verified `M1-HIGH-01` architecture (F1–F4 gates, D1 two-step solo closure, Step 2 advisory locking, Step 3 canonical acyclic lock hierarchy, Step 3g post-lock transfer re-checks, and GUC teardown wrappers), while correcting the hard-delete `ELSE` branch: update cross-equipment hour logs and corrections (`SET submitted_by = NULL`, `SET requested_by = NULL / reviewed_by = NULL`) before profile deletion, restricting row deletion strictly to equipment owned by the departing user.

### Scope Boundary & Safety Invariants
- **Immutable Migrations**: Migrations `#47` (`42756D0E...`), `#48` (`60714569...`), and `#49` (`304CAF43...`) remain strictly immutable and read-only.
- **Zero-Remote Invariant**: No Docker operations, database connections, or remote commands against staging (`ubqgvhcfmrvnmrbllcom`) or production (`hwdrypkvszwrcraujctw`) occur during planning.
- **Milestone Gating**: Milestone Phase 15 M1 sign-off remains deferred until Tasks 1–5 of this plan are completed and verified.

---

## 2. Complete Open M1 Findings Audit

The following audit quotes exact finding identifiers, severities, classifications, and line references from `docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md`:

### 2.1 Finding `M1-MED-01` — `decline_repair_request()` Admin Attribution & `service_role` Grants
- **Severity / Classification:** Medium / Real Defect
- **Locations in Source:** 
  - `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`: Lines 2958–3053 (`public.decline_repair_request`)
  - `src/lib/services/repair-requests.ts`: Lines 1082–1145 (`declineRepairRequest`)
- **Quoted Finding Summary (`PHASE15_M1_INDEPENDENT_REVIEW.md#L147-L157`):**
  > *"1. Lines 2959, 2966, 3003-3006: When an `admin` / `service_centre` invokes `decline_repair_request()` on behalf of an assigned technician, `declined_by` records the **admin's UUID**, failing to record the declined technician in `declined_by` and also permitting an unassigned (`v_rep.technician_id IS NULL`) `'REQUESTED'` ticket to be "declined" by admin without an assigned technician.*  
  > *2. Unlike `submit_workshop_dropoff_repair`, `delete_user_account`, and `reset_demo_data`, the four new RPCs (`complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`) and `create_breakdown_repair_request` omit `GRANT EXECUTE ... TO service_role`.*  
  > *Required Remediation: In `decline_repair_request()`, require `v_rep.technician_id IS NOT NULL` (matching client check context and meaningful decline semantics), append `v_rep.technician_id` to `declined_by` (matching `tb-store.ts:751` behavior), and explicitly grant execute to `service_role`."*

### 2.2 Finding `M1-MED-02` — `reset_demo_data()` Leaks Broadcast `/admin` & Demo Staff Notifications (`seed.sql` Drift Carried Forward)
- **Severity / Classification:** Medium / Real Defect
- **Locations in Source:**
  - `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql`: Lines 1384–1396 (`reset_demo_data` notification deletion block)
  - `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`: Lines 1661–1671 (`request_equipment_hour_correction` admin broadcast)
  - `supabase/seed.sql`: Lines 139–161 (`e2`/`e3` equipment mismatch), Line 532 (`ON CONFLICT (part_number)`)
- **Quoted Finding Summary (`PHASE15_M1_INDEPENDENT_REVIEW.md#L159-L167`):**
  > *"1. `request_equipment_hour_correction()` inserts admin broadcast notifications with `recipient_role = 'admin', recipient_user_id = NULL, link_target = '/admin'`. `reset_demo_data()` only deletes `WHERE recipient_user_id = v_demo_farmer_id OR link_target LIKE '%<demo_repair_id>%'`, leaving broadcast `/admin` hour-correction notices and `v_demo_tech_id` / `v_demo_admin_id` non-repair-linked notifications orphaned across resets (live `Group F` observed **14 surviving notifications** on `upgrade_m1` after two consecutive resets).*  
  > *2. Minor ledger-scope asymmetry: lines 2835-2841 clear `equipment_hour_logs` / `equipment_hour_corrections` by `v_demo_eq_ids` (`WHERE farmer_id = v_demo_farmer_id`), whereas lines 2951-2984 re-claim canonical IDs `'0010-...0001..03'` via `ON CONFLICT (id) DO UPDATE` and append `'DEMO_SEED'` rows.*  
  > *3. Pre-existing `seed.sql` drift carried forward: `supabase/seed.sql#L139-L161` seeds `e2 = Harvester Kubota DC-68G (680h)` and `e3 = Pump Kirloskar KDS 5HP (2210h)`, whereas `reset_demo_data()` overwrites `e2 = Power Tiller VST Shakti 130 DI (3120h)` and `e3 = Harvester John Deere W70 (890h)`, and `seed.sql#L532` still uses invalid `ON CONFLICT (part_number)`.*  
  > *Required Remediation: Scope `notifications` deletion inside `reset_demo_data()` to clean demo technician/admin `recipient_user_id` notifications AND demo-related `/admin` correction notices without wiping non-demo admin/farmer notices. Align `seed.sql` (`e2`/`e3` & `ON CONFLICT (service_centre_id, part_number)`) in a clean forward/seed pass if local `supabase db reset` relies on it."*

### 2.3 Finding `M1-MED-03` — `delete_user_account()` Hard-Delete Branch Deletes Audit Rows by Actor IDs Instead of Scoped Equipment Only
- **Severity / Classification:** Medium / Real Defect
- **Locations in Source:**
  - `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql`: Lines 820–829 (`delete_user_account` `ELSE` branch)
  - `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`: Lines 3175–3184 (`#47` historical location)
- **Quoted Finding Summary (`PHASE15_M1_INDEPENDENT_REVIEW.md#L169-L186`):**
  > *"In the hard-delete `ELSE` branch (lines 821-828 in `#48`), `delete_user_account()` runs:*
  > ```sql
  > DELETE FROM public.equipment_hour_logs
  > WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
  >    OR submitted_by = v_profile.id;
  >
  > DELETE FROM public.equipment_hour_corrections
  > WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
  >    OR requested_by = v_profile.id
  >    OR reviewed_by = v_profile.id;
  > ```
  > *Although foreign keys on `submitted_by`, `requested_by`, and `reviewed_by` declare `ON DELETE SET NULL` to preserve another owner's immutable equipment meter ledger when an external actor is deleted, lines 823 & 827-828 delete rows on ANY equipment referenced by those actor columns instead of setting them to NULL prior to `DELETE FROM public.profiles`. (For example, if an uninvolved technician had a log/correction row without triggering `v_has_restrictive_dependencies`, deleting that technician would erase a farmer's hour history.)*  
  > *Required Remediation: Restrict hard-delete `DELETE` strictly to `WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)`, and run `UPDATE ... SET submitted_by = NULL` / `SET requested_by = ..., reviewed_by = ...` for any cross-equipment references before deleting `public.profiles`."*

### 2.4 Status of Other Findings in Phase 15 Milestone 1
| Finding ID | Title | Severity | Classification | Current Status | Remediation Reference |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`M1-CRIT-01`** | Ownership alignment under `supabase_admin` baselines | Critical | Defect | **CLOSED** | Revision R7 (`PHASE15_M1_CRIT_01_IMPLEMENTATION_REPORT.md`) |
| **`M1-HIGH-01`** | Facility owner account deletion `23503` failure | High | Defect | **CLOSED** | Migration `#48` (`PHASE15_M1_HIGH_01_IMPLEMENTATION_REPORT.md`) |
| **`M1-HIGH-02`** | Pre-acceptance `'REQUESTED'` & column DAC bypasses | High | Defect | **CLOSED** | Migration `#49` (`PHASE15_M1_HIGH_02_IMPLEMENTATION_REPORT.md`) |
| **`M1-MED-01`** | `decline_repair_request()` admin attribution & `service_role` grants | Medium | Defect | **OPEN** | Addressed in this plan (Migration `#50`) |
| **`M1-MED-02`** | `reset_demo_data()` broadcast leak & `seed.sql` drift | Medium | Defect | **OPEN** | Addressed in this plan (Migration `#50` & `seed.sql`) |
| **`M1-MED-03`** | `delete_user_account()` hard-delete audit nullification | Medium | Defect | **OPEN** | Addressed in this plan (Migration `#50`) |
| **`M1-MED-04`** | Implementation report & testing checklist factual discrepancies | Medium | Documentation | **OPEN (Non-Code)** | To be reconciled upon overall M1 sign-off |
| **`M1-LOW-01`** | Dead client helper, error swallowing & hardcoded English strings | Low | Code Hygiene | **OPEN (Non-Blocker)** | Low hygiene; service dead helper cleanup included |
| **`BLK-B04`** | Phase 13 ownership mismatch on technician profile mutation guard | Blocker (Deferred) | Architecture | **DEFERRED** | Formally deferred to M6/Phase 17 (`PHASE15_IMPLEMENTATION_PLAN.md#L505`) |

> [!NOTE]
> **Definitive Open Blocker Assessment:** Once `M1-MED-01`, `M1-MED-02`, and `M1-MED-03` are remediated and verified under this plan, **zero code or database schema blockers will remain for Phase 15 Milestone 1**. The only remaining items are documentation alignment (`M1-MED-04`) and non-blocking low-level UI string polish (`M1-LOW-01`).

---

## 3. Exact Target Specification for Forward Migration `#50`

Forward migration file:  
`supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql`

### 3.1 Migration Header & Invariants
- **Character Encoding:** Pure 7-bit ASCII only (zero non-ASCII UTF-8 quotes or characters).
- **Execution Privileges:** Runs under `postgres` or `supabase_admin`.
- **Search Path:** Strict `SET search_path = ''` on all routines.
- **Ownership:** `ALTER FUNCTION ... OWNER TO postgres;` on all modified routines.
- **Grants:** Explicit `REVOKE ALL FROM PUBLIC, anon;` and explicit `GRANT EXECUTE TO authenticated, service_role;`.
- **Catalog Preservation:** Zero `ALTER TABLE ... OWNER TO` on `excluded19Tables`.

### 3.2 Statement-0 Read-Only PG17 Preflight
```sql
DO $$
DECLARE
  v_role TEXT := CURRENT_USER;
  v_owner TEXT;
  v_routine RECORD;
  v_expected_routines TEXT[] := ARRAY[
    'decline_repair_request',
    'reset_demo_data',
    'delete_user_account'
  ];
BEGIN
  -- 1. Enforce superuser / database owner execution role
  IF v_role NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'M1-MED Preflight: Unsupported migration execution role: %', v_role
      USING ERRCODE = '42501';
  END IF;

  -- 2. Verify table ownership on public tables touched by these routines
  FOR v_owner IN
    SELECT tableowner
    FROM pg_catalog.pg_tables
    WHERE schemaname = 'public'
      AND tablename IN ('repair_requests', 'equipment', 'notifications', 'equipment_hour_logs', 'equipment_hour_corrections')
  LOOP
    IF v_owner != 'postgres' AND v_role != 'supabase_admin' THEN
      RAISE EXCEPTION 'M1-MED Preflight: Tableowner is %, expected postgres', v_owner
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- 3. Verify existence and postgres ownership of target routines
  FOR v_routine IN
    SELECT p.proname, r.rolname AS routine_owner
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
    WHERE n.nspname = 'public'
      AND p.proname = ANY(v_expected_routines)
  LOOP
    IF v_routine.routine_owner != 'postgres' AND v_role != 'supabase_admin' THEN
      RAISE EXCEPTION 'M1-MED Preflight: Routine public.% owner is %, expected postgres',
        v_routine.proname, v_routine.routine_owner
        USING ERRCODE = '42501';
    END IF;
  END LOOP;
END $$;
```

---

### 3.3 Detailed SQL Specification: `decline_repair_request()` (`M1-MED-01`)
```sql
CREATE OR REPLACE FUNCTION public.decline_repair_request(
  p_repair_request_id UUID,
  p_reason TEXT
)
RETURNS public.repair_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID := public.current_profile_id();
  v_caller_role TEXT := public.current_user_role()::text;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_is_verified BOOLEAN := FALSE;
  v_rep public.repair_requests;
  v_declined_tech_id UUID;
  v_new_declined_by UUID[];
BEGIN
  IF v_caller_id IS NULL OR v_caller_role NOT IN ('technician', 'admin', 'service_centre') THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only technicians or administrators can decline repair jobs.'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_reason = '' THEN
    RAISE EXCEPTION 'REASON_REQUIRED: A reason is required to decline a repair job.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'technician' THEN
    SELECT COALESCE(is_verified, FALSE) INTO v_is_verified
    FROM public.technician_profiles
    WHERE profile_id = v_caller_id;

    IF NOT COALESCE(v_is_verified, FALSE) THEN
      RAISE EXCEPTION 'UNAUTHORIZED: Unverified technicians cannot decline repair jobs.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_rep
  FROM public.repair_requests
  WHERE id = p_repair_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Repair request not found.'
      USING ERRCODE = '02000';
  END IF;

  IF v_rep.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'INVALID_STATE: Cannot decline job in % status (must be REQUESTED).', v_rep.status
      USING ERRCODE = 'P0001';
  END IF;

  -- M1-MED-01 FIX: Cannot decline an unassigned ticket (no technician to decline)
  IF v_rep.technician_id IS NULL THEN
    RAISE EXCEPTION 'CANNOT_DECLINE_UNASSIGNED: Cannot decline an unassigned repair request.'
      USING ERRCODE = '22000';
  END IF;

  IF v_caller_role = 'technician' AND v_rep.technician_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED: You are not the assigned technician for this repair job.'
      USING ERRCODE = '42501';
  END IF;

  -- M1-MED-01 FIX: Always attribute decline to the assigned technician, never the admin caller UUID
  v_declined_tech_id := v_rep.technician_id;

  v_new_declined_by := CASE
    WHEN v_declined_tech_id = ANY(COALESCE(v_rep.declined_by, '{}'::UUID[])) THEN COALESCE(v_rep.declined_by, '{}'::UUID[])
    ELSE pg_catalog.array_append(COALESCE(v_rep.declined_by, '{}'::UUID[]), v_declined_tech_id)
  END;

  UPDATE public.repair_requests
  SET technician_id = NULL,
      status = 'REQUESTED',
      declined_by = v_new_declined_by,
      status_since = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_repair_request_id
  RETURNING * INTO v_rep;

  INSERT INTO public.repair_timeline (
    repair_request_id, status, note, created_by_role, created_by_id
  ) VALUES (
    p_repair_request_id,
    'REQUESTED',
    'Technician declined job (' || v_clean_reason || '). Returned to dispatch queue.',
    CASE WHEN v_caller_role = 'service_centre' THEN 'admin' ELSE v_caller_role END,
    v_caller_id
  );

  INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
  VALUES
    (
      'admin'::public.user_role,
      NULL,
      'Repair ' || v_rep.job_number || ' declined by technician (' || v_clean_reason || ') - needs reassignment.',
      '/admin/repair/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    ),
    (
      'farmer'::public.user_role,
      v_rep.farmer_id,
      'Technician declined repair ' || v_rep.job_number || ' (' || v_clean_reason || '). Reassignment in progress.',
      '/farmer/repair/' || v_rep.id::text,
      FALSE,
      pg_catalog.now()
    );

  RETURN v_rep;
END;
$$;

ALTER FUNCTION public.decline_repair_request(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.decline_repair_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_repair_request(UUID, TEXT) TO authenticated, service_role;
```

---

### 3.4 Detailed SQL Specification: `reset_demo_data()` (`M1-MED-02`)
The routine preserves 100% of `#48`'s wrapper logic (`terrabyte.facility_op = 'demo_reset'`, `terrabyte.equipment_op = 'governed_teardown'`, `terrabyte.allow_governed_teardown = 'on'`), while expanding notification cleanup:

```sql
-- Inside reset_demo_data(), replace notification deletion block (lines 1384-1396 of #48):
    WITH del_notifs AS (
      DELETE FROM public.notifications
      WHERE recipient_user_id IN (
        v_demo_farmer_id,
        v_demo_tech_id,
        v_demo_admin_id,
        '00000000-0000-0000-0000-000000000001'::uuid,
        '00000000-0000-0000-0000-000000000004'::uuid,
        '00000000-0000-0000-0000-000000000005'::uuid
      )
      OR (
        v_demo_repair_ids IS NOT NULL
        AND pg_catalog.array_length(v_demo_repair_ids, 1) > 0
        AND EXISTS (
          SELECT 1 FROM pg_catalog.unnest(v_demo_repair_ids) r_id
          WHERE public.notifications.link_target LIKE '%' || r_id::text || '%'
        )
      )
      OR (
        recipient_role = 'admin'::public.user_role
        AND recipient_user_id IS NULL
        AND link_target = '/admin'
        AND (
          EXISTS (
            SELECT 1 FROM public.equipment eq
            WHERE (eq.farmer_id = v_demo_farmer_id OR eq.id = ANY(v_demo_eq_ids))
              AND public.notifications.notification_text LIKE '%' || eq.model || '%'
          )
          OR notification_text LIKE '%Mahindra 575 DI%'
          OR notification_text LIKE '%VST Shakti 130 DI%'
          OR notification_text LIKE '%John Deere W70%'
          OR notification_text LIKE '%Kubota DC-68G%'
          OR notification_text LIKE '%Kirloskar KDS 5HP%'
        )
      )
      RETURNING id
    ) SELECT pg_catalog.count(*) INTO v_notifications_deleted FROM del_notifs;
```
- **Preserved Safety Invariant:** Notifications belonging to real production/staging farmers, technicians, or real admins (where `recipient_user_id` is a real user and equipment model does not belong to demo seeds) remain completely untouched.

---

### 3.5 Detailed SQL Specification: `delete_user_account()` (`M1-MED-03`)
The routine preserves 100% of `#48`'s body:
- Step 1: Unlocked profile resolution
- Step 2: Advisory lock `pg_advisory_xact_lock(hashtext('terrabyte_delete_account'), hashtext(v_profile.id::text))`
- Step 3: Canonical acyclic lock order (`equipment` -> `repair_facilities` -> `repair_requests` -> `facility_bay_reservations` -> `facility_memberships` -> `profiles` LAST)
- Step 3g: Post-lock re-checks for concurrent ownership transfer commits
- Step 4: Active repair gate
- Step 5: Owned facility preconditions (F1–F4 gates, D1 strict two-step solo closure)
- Step 6: Restrictive dependencies check
- Teardown GUCs: `terrabyte.allow_governed_teardown = 'on'`, `terrabyte.equipment_op = 'governed_teardown'`, `terrabyte.facility_op = 'governed_closure'`
- Soft-delete `THEN` branch: 100% untouched

**Hard-Delete `ELSE` Branch Correction (lines 820-829 in `#48`):**
```sql
    ELSE
      -- M1-MED-03: Nullify foreign key references on cross-equipment hour records before deleting profile
      UPDATE public.equipment_hour_logs
      SET submitted_by = NULL
      WHERE submitted_by = v_profile.id;

      UPDATE public.equipment_hour_corrections
      SET requested_by = CASE WHEN requested_by = v_profile.id THEN NULL ELSE requested_by END,
          reviewed_by = CASE WHEN reviewed_by = v_profile.id THEN NULL ELSE reviewed_by END
      WHERE requested_by = v_profile.id OR reviewed_by = v_profile.id;

      -- Delete hour records strictly for equipment OWNED by the departing user
      DELETE FROM public.equipment_hour_logs
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

      DELETE FROM public.equipment_hour_corrections
      WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id);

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
```

---

### 3.6 `supabase/seed.sql` Updates (`M1-MED-02`)
To resolve carried-forward drift between `supabase/seed.sql` and `reset_demo_data()`:
1. **Lines 137–161**: Replace `e2` (`Kubota DC-68G`) and `e3` (`Kirloskar KDS 5HP`) with:
   - `e2`: Power Tiller VST Shakti 130 DI, 2023, `VST130-23-009112`, 3120 operating hours.
   - `e3`: Harvester John Deere W70, 2020, `JD-W70-20-00192`, 890 operating hours.
2. **Line 532**: Update `ON CONFLICT (part_number) DO UPDATE SET` to:
   `ON CONFLICT (service_centre_id, part_number) DO UPDATE SET`.
3. **Audit of `tests/cleanup-verification.test.mjs`**: Confirmed that `tests/cleanup-verification.test.mjs` asserts historical migration files (`20261028110000...`, `20261031153000...`) and `tb-store.ts`, with zero brittle checks against the superseded `seed.sql` Kubota/Kirloskar models.

---

## 4. Frontend, Service & Test Impact Manifest

### 4.1 Client Service Updates (`src/lib/services/repair-requests.ts`)
In `declineRepairRequest(repairRequestId: string, reason: string)`:
- Add preflight client-side guard asserting `repair.technician_id` is not null:
  ```typescript
  if (!repair.technician_id) {
    throw new Error("Cannot decline job: Repair ticket has no assigned technician to decline.");
  }
  ```
- Map backend exception `CANNOT_DECLINE_UNASSIGNED` to a clear user-facing error message.

### 4.2 Dead Helper Cleanup (`M1-LOW-01` Hygiene)
- Check `src/lib/services/service-history.ts:createServiceHistoryFromRepair()`. If 0 callers exist in production code, add `@deprecated` JSDoc or remove cleanly.

### 4.3 Planned Tracked File Manifest
| File Path | Nature of Change | Purpose |
| :--- | :---: | :--- |
| `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql` | **New File** | Forward migration `#50` implementing `M1-MED-01`, `M1-MED-02`, and `M1-MED-03` |
| `supabase/seed.sql` | Modified | Synchronize `e2`, `e3`, and `service_centre_parts` conflict target |
| `src/lib/services/repair-requests.ts` | Modified | Add `repair.technician_id` guard in `declineRepairRequest()` |
| `tests/phase-15-hours-and-rls.test.mjs` | Modified | Add `TEST-15-01I` regression subsuite, extend `TEST-15-01F` catalog parity |
| `docs/audits/phase-15/PHASE15_M1_MED_REMEDIATION_PLAN.md` | **New File** | This approved consolidated remediation plan |

---

## 5. Verification Plan & Test Suite Matrix

### 5.1 Automated Regression Suite: `TEST-15-01I`
In `tests/phase-15-hours-and-rls.test.mjs`, author top-level subsuite `TEST-15-01I: M1-MED-01..03 Consolidated Remediation`:

#### `M1-MED-01` Regression Tests
1. **`TEST-15-01I.1` — Admin Decline Attribution**: Admin declines `'REQUESTED'` job assigned to Technician 1; verify `declined_by` records `[tech1.profileId]` (and does NOT contain admin's profile ID).
2. **`TEST-15-01I.2` — Technician Decline Attribution**: Technician 1 declines their assigned `'REQUESTED'` job; verify `declined_by` records `[tech1.profileId]`.
3. **`TEST-15-01I.3` — Unassigned Decline Rejection**: Admin or technician attempts to decline an unassigned `'REQUESTED'` job (`technician_id = NULL`); assert immediate failure with `CANNOT_DECLINE_UNASSIGNED` (`22000`).
4. **`TEST-15-01I.4` — `service_role` Execution Privilege**: Verify `service_role` client can invoke `decline_repair_request()` without permission denied.

#### `M1-MED-02` Regression Tests
5. **`TEST-15-01I.5` — Demo Broadcast Notification Cleanup**: Demo farmer requests downward hour correction on demo tractor (generating broadcast `/admin` notice). Call `reset_demo_data()`; verify that the broadcast notification is cleaned up (`0` surviving demo notices).
6. **`TEST-15-01I.6` — Non-Demo Notification Preservation**: Non-demo farmer requests hour correction on non-demo equipment. Call `reset_demo_data()`; verify that the non-demo `/admin` notification is **100% preserved**.
7. **`TEST-15-01I.7` — Nagpur Demo Personas Cleanup**: Create notification with `recipient_user_id` set to Nagpur demo technician/admin; call `reset_demo_data()`; verify clean removal.

#### `M1-MED-03` Regression Tests
8. **`TEST-15-01I.8` — Cross-Equipment Hour Log Preservation on Account Deletion**:
   - Create a clean non-restrictive user `cleanReviewer` (zero repairs, zero quotes, zero notes).
   - Log operating hours on Farmer 1's tractor with `submitted_by = cleanReviewer.id`.
   - Call `delete_user_account()` as `cleanReviewer` (triggers hard-delete `ELSE` branch).
   - Verify `cleanReviewer` is deleted from `profiles` and `auth.users`.
   - Verify Farmer 1's tractor hour log **survives** with `submitted_by IS NULL`.
9. **`TEST-15-01I.9` — Cross-Equipment Hour Correction Preservation on Account Deletion**:
   - Clean user requests or reviews an hour correction on Farmer 1's tractor.
   - Call `delete_user_account()` as clean user.
   - Verify Farmer 1's correction record **survives** with `requested_by IS NULL` / `reviewed_by IS NULL`.
10. **`TEST-15-01I.10` — Owned Equipment Hour Purge**:
    - Clean farmer user logs hours on their *own* equipment and deletes account.
    - Verify own equipment and its hour records are completely purged.

#### Catalog Parity (`TEST-15-01F` Extension)
11. **`TEST-15-01I.11` — Migration #50 Routine Parity**:
    - Assert `decline_repair_request`, `reset_demo_data`, and `delete_user_account` have `proowner = 'postgres'`, `search_path = ''`, and `service_role` execute grants.

---

### 5.2 Multi-Topology Verification Matrix
Execute via isolated, disposable PostgreSQL 17 Docker containers across all four topologies:

| Topology | Container Port | Base State | Execution Path | Target Verdict |
| :--- | :---: | :--- | :--- | :---: |
| **Topology A** | `54471` | Clean DB | Sequential `#01..#50` replay as superuser `supabase_admin` | **PASS (474+ tests)** |
| **Topology B** | `54472` | Clean DB | Sequential `#01..#50` replay as non-superuser `postgres` | **PASS (474+ tests)** |
| **Topology C1** | `54473` | Seeded DB | Replay `#01..#49` -> seed state -> forward migration `#50` | **PASS (474+ tests)** |
| **Topology C2** | `54474` | Upgrade DB | Replay `#01..#49` as `supabase_admin` -> forward migration `#50` | **PASS (474+ tests)** |

- **Statement-0 Negative Preflight Probe:** Execute `#50` as role `authenticated`; assert immediate `SQLSTATE 42501` exception and 0 catalog mutations.

---

## 6. Phased Implementation Task Breakdown

Upon Project Owner authorization, implementation will proceed through 5 discrete, reviewable tasks:

### Task 1 — Forward Migration `#50` & `seed.sql` Alignment
- Author `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql`.
- Update `supabase/seed.sql` entities (`e2`, `e3`, conflict target).
- Run local static syntax and SHA-256 validation.

### Task 2 — Multi-Topology Replay & Statement-0 Preflight Probes
- Launch isolated PG17 containers for Topologies A, B, C1, and C2.
- Execute Statement-0 negative preflight probe (`42501` under `authenticated`).
- Verify replay across all 4 topologies, catalog parity, and teardown containers.

### Task 3 — Automated Test Suite Authoring (`TEST-15-01I`)
- Modernize and extend `tests/phase-15-hours-and-rls.test.mjs` with subtests `TEST-15-01I.1` through `TEST-15-01I.11`.
- Verify 100% pass rate against clean PG17 test container.

### Task 4 — Client Service Integration, TypeScript & Production Builds
- Update `src/lib/services/repair-requests.ts:declineRepairRequest()`.
- Run `npx tsc --noEmit` (0 errors in modified code).
- Run `npx eslint` across modified files.
- Run `npm run build:staging` and `npm run build:production` (both exit 0).
- Run full multi-topology regression suite.

### Task 5 — Final Independent Review, Documentation & M1 Readiness
- Perform strict acceptance criteria verification against Revision R1 plan.
- Author `docs/audits/phase-15/PHASE15_M1_MED_IMPLEMENTATION_REPORT.md`.
- Confirm environment cleanliness and present final Milestone 1 readiness summary.

---

## 7. Open Decisions Requiring Project Owner Sign-Off

The following four explicit decisions are submitted for Project Owner approval prior to executing Task 1:

### Decision D1: `decline_repair_request()` Unassigned Ticket Handling
- **Option 1A (Recommended — Fail-Closed with Dedicated Error):** Raise `CANNOT_DECLINE_UNASSIGNED` (SQLSTATE `22000`) if `v_rep.technician_id IS NULL`. Enforces strict state integrity because declining an unassigned ticket has no meaningful actor to attribute to `declined_by`.
- **Option 1B (Silent No-Op):** Return `v_rep` without modifying `declined_by`. (Not recommended: masks dispatch logic errors).

### Decision D2: `reset_demo_data()` Broadcast Notification Scoping
- **Option 2A (Recommended — Hybrid Model Match + Known Demo Equipment Models):** Delete broadcast `/admin` notifications where `notification_text` matches models of `v_demo_eq_ids` (and explicit demo seeds: Mahindra 575 DI, VST Shakti 130 DI, John Deere W70, Kubota DC-68G, Kirloskar KDS 5HP). Preserves real admin notifications while cleaning 100% of demo reset residue.
- **Option 2B (Broad Text Match on '/admin'):** Delete all `/admin` notifications created today. (Not recommended: risks wiping real notifications in shared test environments).

### Decision D3: `delete_user_account()` Hard-Delete Audit Preservation
- **Option 3A (Recommended — Explicit Pre-Delete `UPDATE ... SET NULL`):** Explicitly run `UPDATE public.equipment_hour_logs SET submitted_by = NULL WHERE submitted_by = v_profile.id` and `UPDATE public.equipment_hour_corrections SET requested_by = NULL, reviewed_by = NULL` before profile deletion, matching the soft-delete `THEN` branch. Guarantees other farmers' immutable meter logs remain intact without depending implicitly on database foreign key triggers.
- **Option 3B (Rely Exclusively on FK `ON DELETE SET NULL`):** Remove the `OR submitted_by = v_profile.id` clause and let PostgreSQL FK cascade handle nullification. (Option 3A is safer and mirrors `#48:737-744`).

### Decision D4: Scope of `supabase/seed.sql` Update
- **Option 4A (Recommended — Update Concurrently in Task 1):** Update `supabase/seed.sql` (`e2`, `e3`, conflict target) concurrently with migration `#50` in Task 1, ensuring `supabase db reset` produces a baseline identical to `reset_demo_data()`.
- **Option 4B (Defer `seed.sql` to Post-M1 Polish):** Keep `seed.sql` untouched and fix only migration `#50`. (Not recommended: leaves carried-forward seed drift active).

---

## Author Self-Review & Readiness

- **Plan Completeness:** All 7 required sections thoroughly articulated with exact code references, architectural analysis, and SQL specifications.
- **Safety Boundary Adherence:** Zero code modified, zero migrations created, zero databases touched, zero Git staging.
- **Implementation Readiness:** Ready for immediate implementation of Task 1 upon Project Owner explicit authorization and decision approval.
