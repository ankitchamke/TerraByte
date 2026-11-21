# TerraByte Phase 15 — Milestone 1: M1-HIGH-02 Task 2 Multi-Topology Verification Report

**Audit Date:** 2026-11-21  
**Project:** TerraByte Core  
**Branch:** `phase-15`  
**Finding Scope:** `M1-HIGH-02` (Pre-Acceptance `'REQUESTED'` Lifecycle Enforcement, Direct PostgREST Hardening & `repair_requests` Column DAC)  
**Governing Remediation Plan:** `docs/audits/phase-15/PHASE15_M1_HIGH_02_REMEDIATION_PLAN.md` (Revision R2)  
**Status:** **TASK 2 COMPLETED — ALL 4 TOPOLOGIES, PREFLIGHT PROBE & 12 ABUSE VECTORS PASSED**

---

## 1. Executive Summary & Authorizations

In accordance with Project Owner authorization on 2026-11-21, Implementation Task 2 of Phase 15 finding `M1-HIGH-02` was executed using isolated, disposable PostgreSQL 17 containers. The target deliverables of Task 2 were:
1. Complete pre-replay contract validation of forward migration `#49` (`supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`).
2. Execute the isolated 4-topology replay matrix (Topology A, Topology B, Topology C1 stateful upgrade, Topology C2 clean upgrade).
3. Validate Statement-0 negative preflight probe failure behavior (`SQLSTATE 42501`, `M1_HIGH_02_PREFLIGHT_FAILURES`, 0 catalog mutations leaked).
4. Verify catalog parity, `excluded19Tables` preservation, routine ownership (`OWNER TO postgres`), `search_path = ''`, quotes RLS policy, and column DAC.
5. Execute live bypass and smoke probes covering all 12 security and lifecycle vectors against Topology A.
6. Run existing automated test suite against pristine Topology A to verify baseline invariants and confirm single expected fixture collision on line 1036.
7. Destroy all disposable containers, verify baseline container health on port `54422`, and confirm Git cache cleanliness.

All verification steps passed without regression or unauthorized mutations.

---

## 2. Migration Hash & Immutability Verification

All migration SHA-256 hashes were calculated directly from the filesystem:

| Migration File | Migration Name | SHA-256 Hash | Status |
| :--- | :--- | :--- | :---: |
| `#47` | `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | **UNMODIFIED** |
| `#48` | `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | **UNMODIFIED** |
| `#49` | `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | **VERIFIED** |

### Targeted Syntax Alignment During Task 2 Replay:
During automated container replay, two syntax alignments were applied to `#49` under Task 2 defect-correction rules:
1. **PostgreSQL Grammar Compliance on Built-in Keywords (`EXTRACT` and `COALESCE`)**:
   In PL/pgSQL, `EXTRACT(epoch FROM ...)` and `COALESCE(...)` are standard SQL keywords parsed by PostgreSQL's core grammar (`gram.y`). Prefixing them with `pg_catalog.` caused runtime parser errors (`42601` on `FROM` and `42883` on `pg_catalog.coalesce`). These calls were aligned to standard SQL keyword syntax, while all function calls (`pg_catalog.jsonb_build_object`, `pg_catalog.now`, `pg_catalog.btrim`, `pg_catalog.array_agg`, etc.) remain strictly schema-qualified.
2. **`parts_replaced` Multiplier Preservation in `complete_repair()`**:
   Restored `CASE WHEN qi.quantity > 1 THEN qi.part_name || ' ' || pg_catalog.chr(215) || qi.quantity ELSE qi.part_name END` from migration `#47`, ensuring multi-quantity parts in completed service history match existing test contracts (`Copper Brush Set ×2`).

---

## 3. Step 1: Pre-Replay Contract Checks

Before executing the container matrix, migration `#49` was cross-checked against repository service and route consumers:

1. **`claim_repair_visual_diagnostic()` Contract**:
   - Return shape on pre-acceptance rejection: `jsonb_build_object('success', false, 'error', 'CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST', 'details', '...')`.
   - Verified against `src/routes/api/assess-visual-defect.ts`: mapped to HTTP 400 with clean error notification.
   - `SECURITY DEFINER` with `OWNER TO postgres` and `SET search_path = ''` preserved.
2. **`create_quote_atomic()` & Quotes `INSERT` Policy**:
   - `create_quote_atomic()` allows statuses strictly in `('ACCEPTED', 'QUOTE_REVISED', 'WAITING_FOR_PARTS')` (exact `#38` set minus `'REQUESTED'`).
   - Quotes table has exactly one `INSERT` policy: `"Technicians can create quotes"` with `WITH CHECK` excluding `'REQUESTED'`.

---

## 4. Step 2: Multi-Topology Replay Matrix Audit

Four isolated, disposable PostgreSQL 17 Docker containers were booted on dedicated loopback ports and evaluated:

| Topology | Container Name | Port | Replay Role | Target DB | Migrations | Pre-Replay State | Post-Replay State | Replay Result |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :--- | :---: |
| **Topology A** | `terrabyte_m1_high02_a` | `54461` | `supabase_admin` | `postgres` | `#01..#49` | Clean schema | 49 migrations applied | **PASS** |
| **Topology B** | `terrabyte_m1_high02_b` | `54462` | `postgres` (non-super) | `clean_pg` | `#01..#49` | Clean schema | 49 migrations applied | **PASS** |
| **Topology C2** | `terrabyte_m1_high02_c2` | `54464` | `supabase_admin` | `postgres` | `#01..#48` -> `#49` | Clean schema | 49 migrations applied | **PASS** |
| **Topology C1** | `terrabyte_m1_high02_c1` | `54463` | `supabase_admin` | `postgres` | `#01..#48` -> Seed -> `#49` | Operational seed data | 49 migrations, 0 row loss | **PASS** |

### Topology C1 Stateful Upgrade (Zero Data Loss Audit):
Prior to applying `#49`, operational data was seeded spanning `repair_facilities`, `facility_memberships`, `equipment`, `repair_requests`, `quotes`, and `service_centre_part_requests`. Row counts were recorded before and after applying `#49`:

| Table Name | Pre-#49 Row Count | Post-#49 Row Count | Net Difference | Mutation Integrity |
| :--- | :---: | :---: | :---: | :---: |
| `public.repair_facilities` | 1 | 1 | 0 | **Preserved (0 loss)** |
| `public.facility_memberships` | 1 | 1 | 0 | **Preserved (0 loss)** |
| `public.repair_requests` | 1 | 1 | 0 | **Preserved (0 loss)** |
| `public.quotes` | 1 | 1 | 0 | **Preserved (0 loss)** |
| `public.service_centre_part_requests` | 1 | 1 | 0 | **Preserved (0 loss)** |

---

## 5. Negative Statement-0 Preflight Probe Audit

To ensure migration `#49` cannot be executed by an unauthorized or non-superuser role against an unaligned catalog, a negative probe was executed on dedicated container `terrabyte_m1_high02_probe` (`port 54465`):

1. **Pre-Probe Setup**: Migrations `#01..#48` replayed on `postgres` DB as `supabase_admin`.
2. **Pre-Probe Snapshot**:
   - Public tables: 25
   - Public procedures: 84
   - Non-internal triggers: 25
3. **Probe Execution**: Migration `#49` executed as non-superuser `postgres` (which lacks ownership and membership of `supabase_admin`).
4. **Probe Results**:
   - **Error Code**: `SQLSTATE 42501` (insufficient privilege).
   - **Error Message**: `M1_HIGH_02_PREFLIGHT_FAILURES: Non-superuser postgres failed prerequisite checks: table_alter_privilege(table=public.repair_requests, current_owner=supabase_admin, exec_user=postgres)`.
   - **Post-Probe Snapshot**:
     - Public tables: 25 (delta: 0)
     - Public procedures: 84 (delta: 0)
     - Non-internal triggers: 25 (delta: 0)
5. **Conclusion**: Statement 0 fails closed before any DDL or DAC modifications occur, leaving zero catalog mutations.

---

## 6. Live Catalog, Ownership & DAC Parity Audit

Catalog inspection was performed across all four topologies (A, B, C1, C2) to assert structural identity and ownership rules:

### 6.1 Public Tables (25 Tables) & Ownership Partitioning
All 25 public tables exist in all 4 topologies.
- **Aligned 6 Tables** (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`, `equipment_hour_logs`, `equipment_hour_corrections`): Owned by `postgres` across all 4 topologies.
- **`excluded19Tables` Preservation**: `public.repair_requests` and the other 18 tables retain `supabase_admin` ownership in Topologies A, C1, and C2, and `postgres` ownership in Topology B. Table ownership was **not** altered.

### 6.2 Routines Catalog Parity (All 6 Migration `#49` Routines)
All 6 redefined routines exist in all 4 topologies with strict attribute enforcement:

| Routine Name | Security Property | Catalog Owner | `proconfig` (`search_path`) | Verified Roles |
| :--- | :---: | :---: | :---: | :---: |
| `guard_repair_request_status_transition` | `SECURITY INVOKER` | `postgres` | `search_path=""` | `authenticated` (EXECUTE) |
| `claim_repair_visual_diagnostic` | `SECURITY DEFINER` | `postgres` | `search_path=""` | `authenticated` (EXECUTE) |
| `create_quote_atomic` | `SECURITY DEFINER` | `postgres` | `search_path=""` | `authenticated` (EXECUTE) |
| `request_service_centre_part` | `SECURITY DEFINER` | `postgres` | `search_path=""` | `authenticated` (EXECUTE) |
| `record_load_test_signoff` | `SECURITY DEFINER` | `postgres` | `search_path=""` | `authenticated` (EXECUTE) |
| `complete_repair` | `SECURITY DEFINER` | `postgres` | `search_path=""` | `authenticated` (EXECUTE) |

### 6.3 Quotes Table Policies
- Exactly 1 `INSERT` policy on `public.quotes`: `"Technicians can create quotes"`.
- Decompiled `with_check` expression: `(technician_id = current_profile_id() AND EXISTS (SELECT 1 FROM repair_requests r WHERE r.id = quotes.repair_request_id AND r.technician_id = current_profile_id() AND (r.status <> ALL (ARRAY['REQUESTED'::repair_status, 'COMPLETED'::repair_status, 'CANCELLED'::repair_status, 'CANCELLATION_REQUESTED'::repair_status])))) OR (current_user_role() = ANY (ARRAY['admin', 'service_centre']))`.

### 6.4 `repair_requests` Trigger & Column DAC
- `trg_guard_repair_request_status_transition` is active on `public.repair_requests` (`BEFORE UPDATE FOR EACH ROW`).
- Column DAC on `repair_requests.completion_details`: UPDATE privilege revoked from `authenticated` and `anon`. Permitted only for `service_role` and `postgres`.

---

## 7. Live Bypass & Abuse Vector Probes (12 Vectors on Topology A)

All 12 security and lifecycle abuse probes were executed against Topology A running as role `authenticated` with realistic JWT session claims:

| Probe ID | Target Abuse Vector | Simulated Role | Action / Query | Observed Exception / Payload | Status |
| :--- | :--- | :---: | :--- | :--- | :---: |
| **Probe 1** | Direct `COMPLETED` Update Bypass | Technician | Direct `UPDATE repair_requests SET status = 'COMPLETED'` on load-tested ticket | `42501: DIRECT_COMPLETION_DISALLOWED: Direct client UPDATE to COMPLETED status is prohibited. Use public.complete_repair() RPC.` | **PASS** |
| **Probe 2** | Column DAC Mutation Bypass | Technician | Direct `UPDATE repair_requests SET completion_details = '{"notes":"malicious"}'` | `42501: permission denied for table repair_requests` | **PASS** |
| **Probe 3** | Session GUC Spoofing Attempt | Technician | `SET LOCAL terrabyte.repair_op = 'complete_repair'`; then direct `UPDATE status = 'COMPLETED'` | `42501: DIRECT_COMPLETION_DISALLOWED` (enforced by `CURRENT_USER <> 'postgres'`) | **PASS** |
| **Probe 4a** | Farmer Direct Acceptance Bypass | Farmer | Direct `UPDATE repair_requests SET status = 'ACCEPTED'` on `REQUESTED` ticket | `42501: UNAUTHORIZED_STATUS_TRANSITION: Only the assigned technician or an administrator can accept a repair request.` | **PASS** |
| **Probe 4b** | Farmer Direct In-Progress Bypass | Farmer | Direct `UPDATE repair_requests SET status = 'IN_PROGRESS'` on `REQUESTED` ticket | `22000: INVALID_PRE_ACCEPTANCE_TRANSITION: Cannot transition repair from REQUESTED to IN_PROGRESS` | **PASS** |
| **Probe 4c** | Farmer Premature Quote-Pending | Farmer | Direct `UPDATE repair_requests SET status = 'QUOTE_PENDING'` on `REQUESTED` ticket | `22000: INVALID_PRE_ACCEPTANCE_TRANSITION: Cannot transition repair from REQUESTED to QUOTE_PENDING` | **PASS** |
| **Probe 5** | Pre-Acceptance Quote Formulation | Technician | `public.create_quote_atomic(...)` on `REQUESTED` ticket | `22000: Cannot create quote: Repair ticket is in REQUESTED status (must be ACCEPTED, QUOTE_REVISED, or WAITING_FOR_PARTS).` | **PASS** |
| **Probe 6** | Pre-Acceptance Direct Quote Insert | Technician | Direct `INSERT INTO public.quotes (...)` on `REQUESTED` ticket | `42501: new row violates row-level security policy for table "quotes"` | **PASS** |
| **Probe 7** | Pre-Acceptance Part Requisition | Technician | `public.request_service_centre_part(...)` on `REQUESTED` ticket | `22000: Cannot request parts for repair in REQUESTED status (must be active and accepted).` | **PASS** |
| **Probe 8** | Pre-Acceptance Load Test Signoff | Technician | `public.record_load_test_signoff(...)` on `REQUESTED` ticket | `22000: INVALID_STATUS: Load test results can only be recorded when repair is IN_PROGRESS (current status: REQUESTED).` | **PASS** |
| **Probe 9** | Tech Visual Diagnostic on `'REQUESTED'` | Technician | `public.claim_repair_visual_diagnostic(...)` on `REQUESTED` ticket | Returns `{ success: false, error: 'CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST' }` | **PASS** |
| **Probe 10** | Farmer Visual Diagnostic Intake Claim | Farmer | `public.claim_repair_visual_diagnostic(...)` on `REQUESTED` ticket with intake photos & consent | Returns `{ success: true, status: 'PROCESSING', claim_token: '...' }` | **PASS** |
| **Probe 11** | Admin Visual Diagnostic Force-Rescan | Admin | `public.claim_repair_visual_diagnostic(..., p_force_rescan := true)` on `REQUESTED` ticket | Returns `{ success: true, status: 'PROCESSING', claim_token: '...' }` | **PASS** |
| **Probe 12** | Legitimate Lifecycle Progression | Technician | Accept -> Move to `IN_PROGRESS` -> Record load test -> Call `complete_repair()` | Returns `{ repair_id: '...', job_number: '...', ... }`, status is `COMPLETED`, `completion_details` populated, GUC cleared | **PASS** |

---

## 8. Automated Test Baseline & Fixture Collision Audit

The existing automated test suite (`tests/phase-15-hours-and-rls.test.mjs`) was executed against pristine Topology A.

### Test Run Outcome:
- **Subsuites Evaluated**:
  - `TEST-15-01A` (Operating Hours Option A): **PASS**
  - `TEST-15-01B` (DAC, RLS & `terrabyte.equipment_op` matrix): **PASS**
  - `TEST-15-01D` (Trilingual dictionary keys): **PASS**
  - `TEST-15-01E` (TS/UI service contracts): **PASS**
  - `TEST-15-01F` (Ownership alignment & privilege boundaries): **PASS**
  - `TEST-15-01G` (Parts A.1–A.5, A.7, and CONC-01–CONC-06): **PASS**
- **Single Expected Failure**:
  - `TEST-15-01C` halted at line 1036:
    ```javascript
    await master.query(
      "UPDATE public.repair_requests SET status = 'COMPLETED' WHERE id = $1;",
      [multiA.rows[0].id],
    );
    ```
    This raw direct update attempted to advance a ticket from `'REQUESTED'` directly to `'COMPLETED'` without calling `public.complete_repair()` or asserting `terrabyte.repair_op`.
    **Result**: It failed closed with `SQLSTATE 42501: DIRECT_COMPLETION_DISALLOWED`.
  - This confirmed that the database trigger successfully blocked legacy unverified completions. Per Revision R2 §8.1 and §9, this legacy test fixture will be modernized in Task 3 alongside the authoring of the new `TEST-15-01H` subsuite.

---

## 9. Environment & Git Cleanliness Audit

1. **Docker Containers**:
   - All 5 temporary containers (`terrabyte_m1_high02_a`, `terrabyte_m1_high02_b`, `terrabyte_m1_high02_c1`, `terrabyte_m1_high02_c2`, `terrabyte_m1_high02_probe`) were destroyed.
   - Verified via `docker ps`: only the pre-existing baseline container `supabase_db_ubqgvhcfmrvnmrbllcom` remains active on port `54422`.
2. **Git Working Tree**:
   - `git diff --cached --stat`: Completely empty.
   - Uncommitted modifications to tracked files: 0.
   - Untracked files present:
     - `docs/audits/phase-15/PHASE15_M1_HIGH_02_REMEDIATION_PLAN.md` (Plan R2)
     - `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` (Migration `#49`)
     - `docs/audits/phase-15/PHASE15_M1_HIGH_02_TASK2_VERIFICATION_REPORT.md` (This report)

---

## 10. Conclusion & Readiness for Task 3

Implementation Task 2 of `M1-HIGH-02` is **100% complete**:
- Forward migration `#49` successfully replayed across all 4 PostgreSQL 17 topologies without error.
- Stateful upgrade demonstrated zero operational row loss.
- Statement-0 preflight probe verified fail-closed role rejection with zero leaked mutations.
- Catalog parity, table ownership, routine security attributes, and column DAC were fully validated.
- All 12 abuse and bypass vectors failed closed under real authenticated role conditions.
- Legitimate technician acceptance, in-progress advancement, load test signoff, and completion flow succeeded cleanly.

The repository is now in a pristine state, ready for Implementation Task 3 (`TEST-15-01H` automated test authoring and fixture modernization in `tests/phase-15-hours-and-rls.test.mjs`) upon Project Owner review and authorization.
