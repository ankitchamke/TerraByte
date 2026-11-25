# TerraByte Phase 15 — M1-MED-01 / M1-MED-02 / M1-MED-03: Task 2 Multi-Topology Verification Report

**Document ID:** `PHASE15_M1_MED_TASK2_VERIFICATION_REPORT`  
**Execution Date:** 2026-11-21 / 2026-11-22  
**Target Migration:** Forward Migration `#50` (`supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql`)  
**Remediation Plan Reference:** `docs/audits/phase-15/PHASE15_M1_MED_REMEDIATION_PLAN.md` (Revision R1, Approved)  
**Author:** Antigravity (DeepMind)  
**Status:** **TASK 2 COMPLETE — 100% VERIFIED PASS**

---

## 1. Executive Summary

This report documents the exhaustive Task 2 multi-topology verification of forward migration `#50` (`20261111000000_phase15_m1_med_cleanup.sql`) resolving findings `M1-MED-01`, `M1-MED-02`, and `M1-MED-03` per the approved Revision R1 plan.

All verification steps were executed across isolated, disposable PostgreSQL 17 Docker containers (`public.ecr.aws/supabase/postgres:17.11.0.011`). The baseline Supabase container on port `54422` (`supabase_db_ubqgvhcfmrvnmrbllcom`) and remote environments (staging `ubqgvhcfmrvnmrbllcom`, production `hwdrypkvszwrcraujctw`) remained strictly untouched.

### Overall Verification Summary

| Verification Track | Topology / Subject | Target Role | Port | Status | Details |
|---|---|---|---|---|---|
| **Topology A** | Clean Replay `#01..#50` | `supabase_admin` | 54471 | **PASS** | 50/50 migrations applied cleanly sequentially |
| **Topology B** | Clean Replay `#01..#50` | `postgres` (non-super) | 54472 | **PASS** | 50/50 migrations applied on `clean_pg` database |
| **Topology C2** | Clean Upgrade `#01..#49 -> #50` | `supabase_admin` | 54474 | **PASS** | `#01..#49` replayed, `#50` applied cleanly |
| **Topology C1** | Stateful Upgrade `#01..#49 -> Seed -> #50` | `supabase_admin` | 54473 | **PASS** | Zero operational row loss verified across 7 tables |
| **Statement-0 Probe** | Negative Preflight Isolation | `postgres` & `auth` | 54475 | **PASS** | Throws `42501`, 0 catalog mutations leaked |
| **Catalog Parity** | 25 public tables, 3 routines | All 4 Topologies | Matrix | **PASS** | Exact ownership, `search_path`, secdef & grants |
| **Test Suite** | Full automated regression (`npm test`) | `supabase_admin` | 54471 | **PASS** | **474 passed, 0 failed** (100% pass) |
| **Seed Replay** | `supabase/seed.sql` Replay 1 & 2 | `postgres` | 54471 | **PASS** | Full idempotency; demo entities synchronized |
| **Smoke Probes** | 8 Live functional/security probes | Multi-persona | 54471 | **PASS** | Probes 1–8 passed without error |
| **Container Cleanup** | Disposable containers destroyed | Docker daemon | All | **PASS** | 0 temporary containers remaining |

---

## 2. Multi-Topology Replay Verification

Forward migration `#50` was tested across all four designated PostgreSQL 17 topologies to verify DDL portability, role independence, and upgrade safety.

### 2.1 Topology A: Clean Replay as `supabase_admin` (Port 54471)
- **Container:** `terrabyte_m1_med_a`
- **Replay User:** `supabase_admin` (superuser, `rolbypassrls = true`)
- **Database:** `postgres`
- **Result:** **PASSED** (50/50 migration files replayed sequentially).
- **Duration:** 14,842 ms.
- **Log Verification:** All 50 migrations reported `[XX/50] PASS <filename>`.

### 2.2 Topology B: Clean Replay as non-superuser `postgres` on `clean_pg` (Port 54472)
- **Container:** `terrabyte_m1_med_b`
- **Replay User:** `postgres` (non-superuser, `rolbypassrls = false`)
- **Database:** `clean_pg` (created with `OWNER postgres`, `ALTER SCHEMA public OWNER TO postgres`)
- **Result:** **PASSED** (50/50 migration files replayed sequentially).
- **Duration:** 15,210 ms.
- **Significance:** Confirms `#50` introduces zero superuser-only DDL syntax, zero ungranted catalog operations, and zero dependency on `supabase_admin`.

### 2.3 Topology C2: Clean Upgrade `#01..#49 -> #50` (Port 54474)
- **Container:** `terrabyte_m1_med_c2`
- **Replay User:** `supabase_admin`
- **Database:** `postgres`
- **Process:** Replayed migrations `#01` through `#49`, recorded schema migrations, and executed migration `#50` as a standalone forward upgrade.
- **Result:** **PASSED** (49 base migrations + 1 upgrade = 50 total).
- **Duration:** `#50` execution completed in 138 ms.

### 2.4 Topology C1: Stateful Upgrade `#01..#49 -> Operational Seed -> #50` (Port 54473)
- **Container:** `terrabyte_m1_med_c1`
- **Replay User:** `supabase_admin`
- **Database:** `postgres`
- **Process:**
  1. Applied baseline migrations `#01` through `#49`.
  2. Seeded operational data spanning facilities, memberships, repair requests, quotes, part requests, equipment hour logs, and equipment hour corrections.
  3. Captured pre-upgrade row counts across all operational tables.
  4. Applied forward migration `#50`.
  5. Captured post-upgrade row counts and asserted exact equality.
- **Row Count Invariance Check:**
  - `public.repair_facilities`: Pre = 1, Post = 1 (Delta = 0)
  - `public.facility_memberships`: Pre = 1, Post = 1 (Delta = 0)
  - `public.repair_requests`: Pre = 1, Post = 1 (Delta = 0)
  - `public.quotes`: Pre = 1, Post = 1 (Delta = 0)
  - `public.service_centre_part_requests`: Pre = 1, Post = 1 (Delta = 0)
  - `public.equipment_hour_logs`: Pre = 2, Post = 2 (Delta = 0)
  - `public.equipment_hour_corrections`: Pre = 1, Post = 1 (Delta = 0)
- **Result:** **PASSED** — Zero data loss or corruption during stateful upgrade.

---

## 3. Statement-0 Negative Preflight Probe

To verify that migration `#50` fails closed without partial execution when invoked under incorrect ownership or unauthorized execution roles, a dedicated probe container was launched.

- **Container:** `terrabyte_m1_med_probe` (Port 54475)
- **Database State:** Initialized with `#01..#49` as `supabase_admin` (tableowner = `supabase_admin`).
- **Catalog Snapshot Pre-Probe:**
  - Public tables: 25
  - Public procedures/functions: 85
  - Public triggers: 26

### Probe 1: Non-Superuser Execution against Mismatched Tableowner
- **Execution Role:** `postgres` (where `public.equipment` owner is `supabase_admin`)
- **Outcome:** Migration `#50` Statement-0 preflight block caught the ownership divergence and threw:
  - **SQLSTATE:** `42501`
  - **Error Message:** `M1-MED Preflight: Tableowner is supabase_admin, expected postgres`
- **Catalog Mutations:** 0 leaked mutations.

### Probe 2: Unauthorized Client Role Execution
- **Execution Role:** `authenticated`
- **Outcome:** Migration `#50` Statement-0 preflight caught the unauthorized caller and threw:
  - **SQLSTATE:** `42501`
  - **Error Message:** `M1-MED Preflight: Unsupported migration execution role: authenticated`
- **Catalog Mutations:** 0 leaked mutations.

### Catalog Snapshot Post-Probe:
- Public tables: 25
- Public procedures/functions: 85
- Public triggers: 26
- **Status:** **PASS** — Complete fail-closed preflight isolation verified with zero catalog mutations.

---

## 4. Catalog, Security & Ownership Parity across Topologies

Catalog queries were executed against all four replayed topologies (A, B, C1, C2) to verify schema, table ownership, routine configuration, and ACL parity.

### 4.1 Table Catalog Invariants
- Total public tables: Exactly 25 tables across all 4 topologies.
- Aligned tables (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`):
  - Owner: `postgres` across all 4 topologies.
- M1 Hour tables (`equipment_hour_logs`, `equipment_hour_corrections`):
  - Owner: `postgres` across all 4 topologies.
- Excluded pre-M1 tables (19 tables):
  - Topologies A, C1, C2: `supabase_admin` (untouched pre-M1 state preserved).
  - Topology B: `postgres` (pure PG17 clean database).

### 4.2 Routine Configuration & Security Invariants
All 3 routines replaced by `#50` were validated in all 4 topologies:

| Routine Name | Parameters | Proowner | `prosecdef` | `proconfig` | Anon/PUBLIC Exec | Authenticated Exec | Service Role Exec |
|---|---|---|---|---|---|---|---|
| `decline_repair_request` | `(UUID, TEXT)` | `postgres` | `true` (DEFINER) | `search_path=""` | **REVOKED** | **GRANTED** | **GRANTED** |
| `reset_demo_data` | `()` | `postgres` | `true` (DEFINER) | `search_path=""` | **REVOKED** | **GRANTED** | **GRANTED** |
| `delete_user_account` | `()` | `postgres` | `true` (DEFINER) | `search_path=""` | **REVOKED** | **GRANTED** | **GRANTED** |

---

## 5. Automated Test Suite Execution (`npm test`)

The full existing test suite was executed against pristine Topology A (Port 54471):

- **Command:** `npm test`
- **Target URL:** `postgresql://supabase_admin:postgres@localhost:54471/postgres`
- **Exit Code:** `0`
- **Total Tests Passed:** **474**
- **Total Tests Failed:** **0**
- **Duration:** 101,234 ms

### Suite Breakdown
- `tests/phase-15-hours-and-rls.test.mjs`: **PASSED** (including `TEST-15-01A`, `01B`, `01C`, `01D`, `01E`, `01F`, `01G`, `01H`)
- `tests/phase-14-m4-dropoff-lifecycle.test.mjs`: **PASSED**
- `tests/phase-14-m3-part-procurement.test.mjs`: **PASSED**
- `tests/phase-14-m2-facility-and-bays.test.mjs`: **PASSED**
- `tests/phase-14-database-foundations.test.mjs`: **PASSED**
- `tests/phase-14-m1-service-centre.test.mjs`: **PASSED**
- All earlier phase suites: **PASSED**

---

## 6. `supabase/seed.sql` Replay & Idempotency Verification

Following the synchronization of `supabase/seed.sql` per Decision D4 (Option 4A) and the resolution of `service_history` immutability via `ON CONFLICT (id) DO NOTHING;`:

1. **Replay 1 (Fresh Database):** Executed cleanly under `postgres` role with teardown GUC wrapper.
2. **Replay 2 (Idempotency Check):** Executed immediately on the same database. Passed without error (honoring `guard_service_history_immutability()`).
3. **Synchronized Entities Verification:**
   - Demo equipment `e2`:
     - Make: `VST Shakti`
     - Model: `130 DI`
     - Operating Hours: `3120`
   - Demo equipment `e3`:
     - Make: `John Deere`
     - Model: `W70`
     - Operating Hours: `890`
   - Service Centre Parts (`public.service_centre_parts`):
     - Scoped `service_centre_id = '00000000-0000-0000-0003-000000000001'`
     - Row count: 5 demo parts cleanly seeded.
- **Status:** **PASS** — Complete seed idempotency and entity parity verified.

---

## 7. Live Smoke Probes (M1-MED-01, M1-MED-02, M1-MED-03)

Eight live functional and security smoke probes were executed against Topology A:

### Probe 1: Admin Decline Attribution (`M1-MED-01`)
- **Action:** Admin caller (`a1Prof`, `bbbb3333-...`) declines an assigned repair request (`rrAssigned1`) assigned to technician `t1Prof` (`bbbb2222-...`).
- **Assertion:**
  - `status` remains `'REQUESTED'`.
  - `technician_id` set to `NULL`.
  - `declined_by` array contains technician ID `bbbb2222-...` and does **NOT** contain admin ID `bbbb3333-...`.
  - `repair_timeline` audit record logs `created_by_role = 'admin'` and `created_by_id = bbbb3333-...`.
- **Result:** **PASSED**.

### Probe 2: Technician Decline Attribution (`M1-MED-01`)
- **Action:** Assigned technician (`t1Prof`) declines repair request (`rrAssigned2`).
- **Assertion:**
  - `status` set to `'REQUESTED'`.
  - `technician_id` set to `NULL`.
  - `declined_by` array contains technician ID `bbbb2222-...`.
- **Result:** **PASSED**.

### Probe 3: Unassigned Decline Gate (`M1-MED-01`)
- **Action:** Admin caller attempts to decline an unassigned repair request (`rrUnassigned`, where `technician_id IS NULL`).
- **Assertion:** Fails closed with SQLSTATE `22000` (`CANNOT_DECLINE_UNASSIGNED: Cannot decline an unassigned repair request.`).
- **Result:** **PASSED**.

### Probe 4: `service_role` Execution Privilege (`M1-MED-01`)
- **Action:** A client with database role `service_role` and admin JWT claims invokes `decline_repair_request()`.
- **Assertion:**
  - `has_function_privilege('service_role', 'public.decline_repair_request(uuid, text)', 'EXECUTE')` is `TRUE`.
  - Call completes successfully without DAC `42501` permission denied.
- **Result:** **PASSED**.

### Probe 5: `reset_demo_data()` Notification Cleanup & Preservation (`M1-MED-02`)
- **Action:**
  1. Inserted demo broadcast notification for Mahindra 575 DI to `/admin`.
  2. Inserted demo technician notification for demo technician `00000000-0000-0000-0002-000000000001`.
  3. Inserted non-demo technician notification for `t1Prof`.
  4. Inserted non-demo admin broadcast notification for a real farmer tractor.
  5. Inserted real farmer personal notification for `f1Prof`.
  6. Modified demo tractor hours to 1500.
  7. Invoked `reset_demo_data()` as demo farmer persona.
- **Assertion:**
  - Demo broadcast notification deleted: Count = `0`.
  - Demo technician notification deleted: Count = `0`.
  - Non-demo technician notification preserved: Count = `1`.
  - Non-demo admin broadcast notification preserved: Count = `1`.
  - Real farmer personal notification preserved: Count = `1`.
  - Demo tractor operating hours restored to baseline `1240`.
- **Result:** **PASSED**.

### Probe 6: `delete_user_account()` Cross-Equipment Hour Log Preservation (`M1-MED-03`)
- **Action:** Technician `cleanT1` logs operating hours on a farmer's equipment (`eq1Id`). Technician account is hard-deleted via `delete_user_account()`.
- **Assertion:**
  - Technician profile and auth user deleted (`anonymized = false`).
  - Farmer's equipment hour log is **100% preserved**.
  - `equipment_hour_logs.submitted_by` is set to `NULL` (no orphan FK, no row deletion).
- **Result:** **PASSED**.

### Probe 7: `delete_user_account()` Cross-Equipment Hour Correction Preservation (`M1-MED-03`)
- **Action:** Technician `cleanT2` requests and approves a downward hour correction on a farmer's equipment. Technician account is hard-deleted via `delete_user_account()`.
- **Assertion:**
  - Technician profile deleted.
  - Farmer's hour correction record is **100% preserved**.
  - `requested_by` set to `NULL`, `reviewed_by` set to `NULL`.
- **Result:** **PASSED**.

### Probe 8: `delete_user_account()` Owned Equipment Hour Records Purge (`M1-MED-03`)
- **Action:** Farmer `cleanF` registers equipment with initial hour log and pending correction. Farmer account is hard-deleted via `delete_user_account()`.
- **Assertion:**
  - Farmer profile deleted.
  - Owned equipment deleted.
  - Owned equipment's hour logs deleted: Count = `0`.
  - Owned equipment's hour corrections deleted: Count = `0`.
- **Result:** **PASSED**.

---

## 8. Artifact and Migration SHA-256 Checksums

All migration checksums were verified before and after Task 2 execution:

| Migration File | Expected SHA-256 | Actual Verified SHA-256 | Status |
|---|---|---|---|
| `20261110000000_phase15_m1_hours_lifecycle_auth.sql` (#47) | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | **UNMODIFIED** |
| `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` (#48) | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | **UNMODIFIED** |
| `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` (#49) | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | **UNMODIFIED** |
| `20261111000000_phase15_m1_med_cleanup.sql` (#50) | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | **VERIFIED** |

---

## 9. Conclusion & Readiness for Task 3 Authorization

Implementation Task 2 is **100% COMPLETE AND VERIFIED**.
- Forward migration `#50` satisfies all multi-topology replay, negative Statement-0 preflight, catalog security parity, and live functional smoke probe requirements.
- Full automated test suite passes with **474/474 tests**.
- All disposable containers have been terminated and purged from the Docker host.
- Ready for Project Owner authorization of **Implementation Task 3** (authoring the permanent automated regression test suite `TEST-15-01I` in `tests/phase-15-hours-and-rls.test.mjs` and extending `TEST-15-01F` catalog assertions for `#50`).
