# TerraByte Phase 15 — Milestone M4 Tasks 1 & 2 Verification Report

**Report ID:** `PHASE15_M4_TASK2_VERIFICATION_REPORT`  
**Date:** 2026-11-25  
**Scope Executed:** Phase 15 Milestone M4 **Tasks 1 & 2 ONLY** (`M4-D1=Option 1A`, `M4-D2=Option 2A`, `M4-D3=Option 3A` plan alignment)  
**Target Migration (`#53`):** `supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql`  
**Status:** **PASS — Ready for Project Owner Authorization of Tasks 3, 4 & 5**

---

## 1. Boundary & Immutability Verification

- **Immutable Migrations (`#47`–`#52`):** Zero modifications (`SHA-256` verified byte-for-byte after Task 2 completion).
- **Non-DB Scope Isolation:** Zero changes to `src/*`, `public/*`, `tests/*.test.mjs`, or `.planning/*`. Zero Milestone M5 objects (`offline_mutation_receipts`) present.
- **Git & Environment Isolation:** Zero `git add`, `git commit`, `git push`, or `git merge` operations (`git diff --cached --stat` empty). Baseline container `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`), staging (`ubqgvhcfmrvnmrbllcom`), and production (`hwdrypkvszwrcraujctw`) untouched.

| Migration | File | SHA-256 | Status |
|---|---|---|---|
| `#47` | `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | Unchanged |
| `#48` | `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | Unchanged |
| `#49` | `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | Unchanged |
| `#50` | `20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | Unchanged |
| `#51` | `20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` | Unchanged |
| `#52` | `20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` | Unchanged |
| `#53` | `20261112000000_phase15_m4_checklists_and_read_cache.sql` | `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142` | Verified (`Task 1 & 2`) |

---

## 2. Task 1 — Static Validation Summary (`validate_migration_53.mjs`)

Executed `node scratch/phase-15/m4-verify/validate_migration_53.mjs`:
1. **Pure 7-bit ASCII:** Pass (`0` non-ASCII characters).
2. **PG17 Syntax & Role Casts:** Balanced `$$` / `$complete_repair$` dollar-quoting, zero `pg_catalog.{COALESCE,EXTRACT,GREATEST,LEAST}` calls, zero `'service_centre'::public.user_role` casts, zero M5 artifacts (`offline_mutation_receipts`).
3. **Statement-0 PG17 Preflight:** Present with fail-closed `SQLSTATE '42501'`.
4. **M4 Tables & `#03` DAC Overrides (`M4-D1=1A`, `M4-D2=2A`):**
   - `public.checklist_templates` & `public.repair_checklist_items`: `OWNER TO postgres`, `#03` `REVOKE ALL` from `PUBLIC, anon, authenticated, service_role`, `GRANT SELECT` to `authenticated`, RLS enabled, `0` pre-seeded template rows, `SELECT`-only RLS on `repair_checklist_items`, and `excluded19Tables` ownership untouched.
5. **Routine Security (`7` Routines):** `seed_repair_checklist`, `update_repair_checklist_item`, `add_custom_checklist_item`, `get_repair_checklist`, `complete_repair`, `reset_demo_data`, and `delete_user_account` all declare `OWNER TO postgres`, `SECURITY DEFINER`, `SET search_path = ''` (`7 / 7`), `REVOKE ALL FROM PUBLIC, anon`, and exact least-privilege `EXECUTE` grants.

---

## 3. Task 2 — Isolated 4-Topology PG17 & Smoke Matrix (`run_task2_m4.mjs`)

Run against disposable Docker PG17 (`public.ecr.aws/supabase/postgres:17.11.0.011`) containers (`terrabyte_m4_a`, `terrabyte_m4_b`, `terrabyte_m4_c1`, `terrabyte_m4_c2`, `terrabyte_m4_probe`):

### 3.1 Migration Replay Matrix & Statement-0 Negative Preflight
- **Topology A (Clean `#01`..`#53` as `supabase_admin`):** **PASS** (`53 / 53` files).
- **Topology B (Clean `#01`..`#53` as non-superuser `postgres` on `clean_pg`):** **PASS** (`53 / 53` files).
- **Topology C1 (Stateful `#01`..`#52` + operational seed -> `#53`):** **PASS** (`53 / 53` files; `preCounts === postCounts` across `equipment: 1`, `repair_requests: 1`, `rules: 1`, `packages: 1`, `alerts: 1`; `0` row loss).
- **Topology C2 (Clean `#01`..`#52` -> `#53` upgrade):** **PASS** (`53 / 53` files).
- **Statement-0 Negative Preflight Probes (`PROBE`):**
  - Probe 1 (non-superuser `postgres` against `supabase_admin`-owned catalog): rejected `42501` (`M4 Preflight: Tableowner is supabase_admin, expected postgres`).
  - Probe 2 (`authenticated` role calling Statement-0): rejected `42501` (`M4 Preflight: Unsupported migration execution role: authenticated`).
  - Catalog snapshot before vs after probes: identical (`tables: 30, procs: 96, triggers: 31` -> `0` catalog mutations).

### 3.2 32-Table Catalog, Ownership, RLS & `#03` DAC Parity (`A`, `B`, `C1`, `C2`)
- **Public Tables:** Exact `32` RLS-protected tables across `A`, `B`, `C1`, and `C2` (`>= 1` RLS policy each; `0` pre-seeded rows in `checklist_templates`).
- **Ownership & ACLs:** `m4Tables` (`checklist_templates`, `repair_checklist_items`) and `alignedAndM123Tables` (`11` tables) owned by `postgres` across all topologies; `excluded19Tables` preserved; `m4Tables` non-owner ACLs verified strictly `[{ grantee: "authenticated", privilege_type: "SELECT" }]`.
- **Routines (`7` verified across all `4` topologies):** `owner = postgres`, `prosecdef = true`, `search_path = ""`, `PUBLIC`/`anon` `EXECUTE` revoked, exact `authenticated` / `service_role` grants verified.

### 3.3 `seed.sql` Replay & Live M4 Smoke Probes
- **`supabase/seed.sql` Replay (`2` consecutive runs):** **PASS** (idempotent with governed teardown GUCs).
- **Governance & Direct Write Lock:** Verified `chk_checklist_tpl_verified_before_activation` (`23514`) and `42501` rejection for direct `INSERT` by `authenticated`, `anon`, and `service_role` on both `checklist_templates` and `repair_checklist_items`.
- **`#36` Pre-Acceptance & Participant/Former-Tech Isolation:** Verified `REQUESTED` tech fails `seed_repair_checklist()` (`42501` `UNAUTHORIZED_PRE_ACCEPTANCE`), unassigned/unverified techs and farmers fail seeding, post-acceptance seeding from `preventive_service_packages.checklist_template` is idempotent, post-reassignment former tech sees `0` RLS rows and fails `get_repair_checklist()`/`update_repair_checklist_item()`, owning farmer reads cleanly, and unrelated farmers see `0` rows and fail `get_repair_checklist()`.
- **OCC (`40001`), Custom Items & `complete_repair()` Gate:** Verified stale `p_expected_version` fails `40001` (`CONFLICT_VERSION`), `add_custom_checklist_item` works (`is_required = FALSE` optional items supported), `complete_repair()` fails `P0001` (`CHECKLIST_INCOMPLETE`) while any mandatory item is `'PENDING'`, and succeeds once all mandatory items leave `'PENDING'` (resolving alerts cleanly).
- **Backward Compatibility:** Standard checklist-less `BREAKDOWN` repair with `0` attached checklist items completed cleanly.
- **Template Fallback & Teardown Parity:** Verified verified active `checklist_templates` seeding, `delete_user_account()` anonymization (`updated_by` scrubbed cleanly), fresh farmer hard deletion (`0` `23503` errors), and demo farmer `reset_demo_data()` teardown on demo repairs with attached checklist items (`0` `23503` errors).

### 3.4 Existing `npm test` Regression against Pristine Topology `A`
- Run with `TEST_DATABASE_URL=postgresql://supabase_admin:postgres@localhost:54601/postgres`:
  - `pass: 499`, `fail: 2` (TAP counter for `1` failing nested subtest + its parent wrapper), `skipped: 0` across existing suites.
  - Sole failing assertion in `scratch/phase-15/m4-verify/test_run.log`: `TEST-15-01F` in `tests/phase-15-hours-and-rls.test.mjs:1692` (`Expected exact 30 RLS-protected public tables: 32 !== 30`), matching expected pre-Task-3 table count shift prior to `tests/phase-15-hours-and-rls.test.mjs` update.

### 3.5 Temporary Container Teardown Proof
- All `5` disposable containers (`terrabyte_m4_a`, `terrabyte_m4_b`, `terrabyte_m4_c1`, `terrabyte_m4_c2`, `terrabyte_m4_probe`) destroyed at `2026-11-25T16:43:28.468Z`.
- Verified via `docker ps -a`: `0` `terrabyte_m4_*` containers remain; existing `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) remains untouched (`Up` & `healthy`).
