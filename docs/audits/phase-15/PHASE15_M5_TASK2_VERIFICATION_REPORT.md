# TerraByte Phase 15 — Milestone M5 Tasks 1 & 2 Verification Report

**Report ID:** `PHASE15_M5_TASK2_VERIFICATION_REPORT`  
**Date:** 2026-11-25  
**Scope Executed:** Phase 15 Milestone M5 **Tasks 1 & 2 ONLY** (`M5-D1=Option 1A`, `M5-D2=Option 2A`, `M5-D3=Option 3A` plan alignment)  
**Target Migration (`#54`):** `supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql`  
**Status:** **PASS — Ready for Project Owner Authorization of Tasks 3, 4 & 5**

---

## 1. Boundary & Immutability Verification

- **Immutable Migrations (`#47`–`#53`):** Zero modifications (`SHA-256` verified byte-for-byte after Task 2 completion).
- **Non-DB Scope Isolation:** Zero changes to `src/*`, `public/*`, `tests/*.test.mjs`, or `.planning/*`. Zero `ALTER TABLE ... OWNER TO` statements on `public.repair_notes` or any pre-M1 `excluded19Tables`.
- **Git & Environment Isolation:** Zero `git add`, `git commit`, `git push`, or `git merge` operations (`git diff --cached --stat` empty). Baseline container `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`), staging (`ubqgvhcfmrvnmrbllcom`), and production (`hwdrypkvszwrcraujctw`) untouched.

| Migration | File | SHA-256 | Status |
|---|---|---|---|
| `#47` | `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | Unchanged |
| `#48` | `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | Unchanged |
| `#49` | `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | Unchanged |
| `#50` | `20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | Unchanged |
| `#51` | `20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` | Unchanged |
| `#52` | `20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` | Unchanged |
| `#53` | `20261112000000_phase15_m4_checklists_and_read_cache.sql` | `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142` | Unchanged |
| `#54` | `20261112120000_phase15_m5_offline_mutation_sync.sql` | `197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606` | Verified (`1,544` lines, Tasks 1 & 2) |

---

## 2. Task 1 — Static Validation Summary (`validate_migration_54.mjs`)

Executed `node scratch/phase-15/m5-verify/validate_migration_54.mjs`:
1. **Pure 7-bit ASCII:** Pass (`0` non-ASCII characters).
2. **PG17 Syntax & Role Casts:** Balanced `$$` dollar-quoting, zero `pg_catalog.{COALESCE,EXTRACT,GREATEST,LEAST}` calls, and zero `'service_centre'::public.user_role` casts.
3. **Statement-0 PG17 Preflight:** Present with fail-closed `SQLSTATE '42501'`.
4. **`public.offline_mutation_receipts` & `#03` DAC Override (`M5-D2=2A`):** `OWNER TO postgres`, `#03` `REVOKE ALL` from `PUBLIC, anon, authenticated, service_role`, `GRANT SELECT` strictly to `authenticated`, RLS enabled (`SELECT`-only).
5. **`public.repair_notes` (`M5-D1=1A`) & `excluded19Tables` Parity:** Added `is_internal BOOLEAN NOT NULL DEFAULT FALSE`, `chk_repair_notes_text_length` (`1..1000` trimmed chars), and hardened `"Repair notes view policy"` (`NOT repair_notes.is_internal` for farmers) without modifying ownership on `repair_notes` or any `excluded19Tables`.
6. **Routine Security (`5` Routines):** `replay_offline_checklist_item`, `replay_offline_repair_note`, `prune_old_offline_mutation_receipts`, `reset_demo_data`, and `delete_user_account` all declare `OWNER TO postgres`, `SECURITY DEFINER`, `SET search_path = ''` (`5 / 5`), `REVOKE ALL FROM PUBLIC, anon`, and exact least-privilege `EXECUTE` grants.
7. **Core M5 Contracts:** Verified `DUPLICATE_MUTATION_ID_CONFLICT`, `CONFLICT_REASSIGNED`, `CONFLICT_PRE_ACCEPTANCE`, `CONFLICT_CANCELLED_OR_HOLD`, `CONFLICT_COMPLETED`, `CONFLICT_VERSION`, `LIMIT 500` batch pruning, and child-before-parent `offline_mutation_receipts` teardown.

---

## 3. Task 2 — Isolated 4-Topology PG17 & Smoke Matrix (`run_task2_m5.mjs`)

Run against disposable Docker PG17 (`public.ecr.aws/supabase/postgres:17.11.0.011`) containers (`terrabyte_m5_a`, `terrabyte_m5_b`, `terrabyte_m5_c1`, `terrabyte_m5_c2`, `terrabyte_m5_probe`):

### 3.1 Migration Replay Matrix & Statement-0 Negative Preflight
- **Topology A (Clean `#01`..`#54` as `supabase_admin`):** **PASS** (`54 / 54` files).
- **Topology B (Clean `#01`..`#54` as non-superuser `postgres` on `clean_pg`):** **PASS** (`54 / 54` files).
- **Topology C1 (Stateful `#01`..`#53` + operational seed -> `#54`):** **PASS** (`54 / 54` files; `preCounts === postCounts` across `equipment: 1`, `repair_requests: 1`, `checklist_items: 1`, `repair_notes: 1`; pre-existing `repair_notes` verified `is_internal = FALSE`; `0` row loss).
- **Topology C2 (Clean `#01`..`#53` -> `#54` upgrade):** **PASS** (`54 / 54` files).
- **Statement-0 Negative Preflight Probes (`PROBE`):**
  - Probe 1 (non-superuser `postgres` against `supabase_admin`-owned `#01..#53` catalog): rejected `42501` (`M5 Preflight: Routine public.current_profile_id owner is supabase_admin, expected postgres`).
  - Probe 2 (`authenticated` role calling Statement-0): rejected `42501` (`M5 Preflight: Unsupported migration execution role: authenticated`).
  - Catalog snapshot before vs after probes: identical (`tables: 32, procs: 100, triggers: 31` -> `0` catalog mutations).

### 3.2 33-Table Catalog, Ownership, RLS & `#03` DAC Parity (`A`, `B`, `C1`, `C2`)
- **Public Tables:** Exact `33` RLS-protected tables across `A`, `B`, `C1`, and `C2` (`>= 1` RLS policy each).
- **Ownership & ACLs:** `offline_mutation_receipts` and all `13` prior `alignedAndPriorTables` owned by `postgres` across all topologies; `excluded19Tables` (including `repair_notes`) ownership preserved (`supabase_admin` on `A`/`C1`/`C2`, `postgres` on `B`); `offline_mutation_receipts` non-owner ACLs verified strictly `[{ grantee: "authenticated", privilege_type: "SELECT" }]`.
- **Routines (`5` verified across all `4` topologies):** `owner = postgres`, `prosecdef = true`, `search_path = ""`, `PUBLIC`/`anon` `EXECUTE` revoked, and exact `authenticated` / `service_role` grants verified.

### 3.3 `seed.sql` Replay & Live M5 Smoke Probes
- **`supabase/seed.sql` Replay (`2` consecutive runs):** **PASS** (idempotent with governed teardown GUCs).
- **Direct Write Denial & Constraints (`directWriteDenialAndConstraint`):** **PASS** — `authenticated`, `anon`, and `service_role` direct `INSERT` into `offline_mutation_receipts` fail `42501`; blank repair note rejected by `chk_repair_notes_text_length` (`23514`).
- **Idempotent Checklist Replay (`idempotentChecklistReplay`):** **PASS** — First `replay_offline_checklist_item()` returns `'APPLIED'`, sets `last_client_mutation_id`, and advances `version` (`1 -> 2`); identical retry returns `'DUPLICATE_NOOP'` with `version = 2`.
- **Cross-Collision Isolation (`crossCollisionIsolation`):** **PASS** — Reusing an existing `client_mutation_id` across another technician, different `repair_request_id`, or `replay_offline_repair_note()` fails closed (`42501 DUPLICATE_MUTATION_ID_CONFLICT`) with zero foreign payload leakage.
- **OCC Version Conflict & Overwrite (`occConflictAndFreshOverwrite`):** **PASS** — Stale `p_expected_version = 1` persists `'NEEDS_REVIEW'` (`CONFLICT_VERSION`) with current `server_snapshot` (`version = 2`) without mutating item; fresh UUIDv4 with `expected_version = 2` applies cleanly (`'APPLIED'`, `version = 3`).
- **Internal vs Farmer-Visible Note RLS (`internalVsPublicNoteRls`):** **PASS** — `p_is_internal = TRUE` hides note from farmer `SELECT` RLS and omits `repair_timeline` `'NOTE'` row; `p_is_internal = FALSE` is readable by farmer and inserts `'NOTE'` timeline entry; identical retry returns `'DUPLICATE_NOOP'`.
- **Pre-Acceptance `'REQUESTED'` & Reassignment Isolation (`preAcceptanceAndReassignmentBlocks`):** **PASS** — Unaccepted `'REQUESTED'` ticket fails closed (`NEEDS_REVIEW` / `CONFLICT_PRE_ACCEPTANCE`); after reassignment, former technician receives `NEEDS_REVIEW` (`CONFLICT_REASSIGNED`) with `server_snapshot = NULL` even when retrying previously-applied UUIDs.
- **90-Day Pruning & `> 90`-Day Stale Replay (`pruningAndStaleReplayProof`):** **PASS** — Non-admins rejected (`42501`); `< 90` days rejected (`22000 INVALID_RETENTION_DAYS`); `prune_old_offline_mutation_receipts(90)` deleted strictly the `>= 90`-day terminal repair receipt while keeping active (`> 95d`) and recent (`< 90d`) terminal receipts intact; replaying the pruned UUID > 90 days post-completion hit Step 1 terminal guard cleanly (`NEEDS_REVIEW` / `CONFLICT_COMPLETED`), never returning `'APPLIED'`.
- **Teardown Parity (`teardownParity`):** **PASS** — `reset_demo_data()` purged demo receipts while preserving uninvolved real user receipts; `delete_user_account()` anonymization (technician with receipts/notes after `decline_repair_request` + `close_owned_facility`) and hard-delete (fresh farmer) completed with `0` `23503` errors and `0` leftover `actor_profile_id` receipts.

### 3.4 Existing `npm test` Regression against Pristine Topology `A`
- Run with `TEST_DATABASE_URL=postgresql://supabase_admin:postgres@localhost:54621/postgres`:
  - `pass: 503`, `fail: 2` (TAP counter for `1` failing nested subtest + its outer suite wrapper), `skipped: 0` across all `30` tracked test files.
  - Sole failing assertion in `scratch/phase-15/m5-verify/test_run.log`: `TEST-15-01F` in `tests/phase-15-hours-and-rls.test.mjs:1693` (`Expected exact 32 RLS-protected public tables: 33 !== 32`), matching the expected table-count shift to be updated in Task 3.

### 3.5 Temporary Container Teardown Proof
- All `5` disposable containers (`terrabyte_m5_a`, `terrabyte_m5_b`, `terrabyte_m5_c1`, `terrabyte_m5_c2`, `terrabyte_m5_probe`) destroyed at `2026-11-25T17:57:55.362Z`.
- Verified via `docker ps -a`: `0` `terrabyte_m5_*` containers remain; existing `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) remains untouched.
