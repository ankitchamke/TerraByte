# TerraByte Phase 15 -- Milestone M7 Task 1 & Task 2 Verification Report

**Report ID:** `PHASE15_M7_TASK2_VERIFICATION_REPORT`  
**Branch:** `phase-15` (atop `origin/phase-15` @ `30da305`)  
**Migration:** `supabase/migrations/20261113000000_phase15_m7_catalog_admin_and_self_service.sql` (`#55`)  
**Approved Decisions Applied:** `M7-D1` (Staging `ubqgvhcfmrvnmrbllcom` first; Production `hwdrypkvszwrcraujctw` untouched until Phase 17), `M7-D2` (`Option 2A`: hard-delete equipment with `0` repairs/`service_history` and soft-archive via `archived_at` when historical records exist), `M7-D3` (`Option 3A`: UI badges/scoping deferred to Task 3; `reset_demo_data()` preserved for designated demo accounts with `archived_at = NULL` restoration)

---

## 1. Migration `#55` Artifact & Immutability Verification

| Metric / Invariant | Observed Result |
|---|---|
| **Migration File** | `supabase/migrations/20261113000000_phase15_m7_catalog_admin_and_self_service.sql` |
| **Size / Line Count** | `2495` lines, `101653` bytes, `34` balanced `$$` tags, pure 7-bit ASCII |
| **SHA-256 (`#55`)** | `E75BC6E57324411B37A783F9DEA5A07AB2FB17D25E17DC03155B784431AD1BED` |
| **Static Validator** | `node scratch/phase-15/m7-verify/validate_migration_55.mjs` -> `OK 1`..`OK 7` PASS |
| **Immutable `#47`–`#54` SHA-256** | All `8` SHA-256 checksums byte-for-byte unchanged |
| **Staged / Tracked File Guard** | `git diff --cached --stat` empty; zero edits to `src/`, `public/`, `tests/`, `.planning/`, or `#01`–`#54` |
| **Staging / Production / Baseline `54422`** | Untouched in Tasks 1 & 2 |

### Schema & Routine Summary in `#55`
- **Additive Schema (`0` New Tables -> `33 / 33` Public RLS Tables Preserved):**
  - `public.technician_profiles.bio TEXT DEFAULT NULL` + constraint `technician_profiles_bio_length_check` (`<= 500` trimmed chars).
  - `public.equipment.archived_at TIMESTAMPTZ DEFAULT NULL` + partial active index `idx_equipment_farmer_active ON public.equipment(farmer_id) WHERE archived_at IS NULL`.
  - Pre-seeded rows across `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates`: **`0`** (`ADR-010`).
- **All `15` Functions (`2` Triggers + `13` RPCs) `OWNER TO postgres`, `SET search_path = ''`, `REVOKE ALL FROM PUBLIC, anon`:**
  - Triggers (`SECURITY INVOKER`): `guard_equipment_mutation()`, `guard_external_maintenance_logs_mutation()`.
  - Farmer Self-Service & Evaluator (`SECURITY DEFINER`): `evaluate_equipment_maintenance_alerts(UUID)`, `delete_farmer_equipment(UUID)`, `amend_farmer_external_maintenance(UUID, DATE, INTEGER, TEXT, UUID, TEXT)`, `delete_farmer_external_maintenance(UUID)`.
  - Technician Self-Profile (`SECURITY DEFINER`): `update_technician_self_profile(TEXT, TEXT, TEXT, TEXT[], TEXT[])`.
  - Admin Farmers Directory (`SECURITY DEFINER`, zero access to `profile_auth_secrets`): `admin_list_farmers(TEXT)`, `admin_get_farmer_detail(UUID)`.
  - Admin Catalog Manager (`SECURITY DEFINER`, `ADR-010` verified references): `admin_save_preventive_rule(...)`, `admin_save_vidarbha_advisory(...)`, `admin_save_preventive_package(...)`, `admin_save_checklist_template(...)`, `admin_delete_catalog_item(TEXT, UUID)`.
  - Demo Reset Continuity (`SECURITY DEFINER`): `reset_demo_data()` restores `archived_at = NULL` on canonical demo machines `e1`–`e3`.

---

## 2. Isolated PG17 4-Topology Verification Matrix (`run_task2_m7.mjs`)

| Check | Topology / Scope | Result | Evidence |
|---|---|---|---|
| **Topology A** | Clean `#01..#55` as `supabase_admin` (`postgres`, port `54571`) | **PASS (`55 / 55`)** | `scratch/phase-15/m7-verify/A/replay.log` |
| **Topology B** | Clean `#01..#55` as non-superuser `postgres` (`clean_pg`, port `54572`) | **PASS (`55 / 55`)** | `scratch/phase-15/m7-verify/B/replay.log` |
| **Topology C2** | Upgrade `#01..#54` -> `#55` as `supabase_admin` (port `54574`) | **PASS (`55 / 55`)** | `scratch/phase-15/m7-verify/C2/replay.log` |
| **Topology C1** | Stateful `#01..#54` -> seeded `equipment` / `technician_profiles` / `service_history` / `external_maintenance_logs` -> `#55` (port `54573`) | **PASS (`55 / 55`)** | `preCounts == postCounts` (`1/1/1/1`), `eq_unarchived = true`, `tech_bio_null = true` |
| **Statement-0 Negative Preflight** | Non-superuser `postgres` on `supabase_admin`-owned DB + `SET ROLE authenticated` (port `54575`) | **PASS (`42501`)** | Zero catalog drift (`33` tables, `103` procs, `31` triggers pre/post) |
| **33-Table / RLS / Parity** | Topologies A, B, C1, C2 inspected (`publicTables`, `relrowsecurity`, `policy_count`, ownership, `15` routines, `0` catalog rows) | **PASS (`4 / 4`)** | `33` tables enabled RLS (`>= 1` policy each), `15` routines verified, `0` catalog rows |
| **Idempotent `seed.sql`** | Applied twice on Topology A under governed teardown GUCs | **PASS (`2 / 2`)** | `runs: 2, idempotent: true` |

---

## 3. Existing `npm test` Run Against Pristine `#55` Topology A

- **Result:** `517 / 518` tests **PASS**, `0` skipped, **`1` expected failure** across `32` existing `.test.mjs` suites (`scratch/phase-15/m7-verify/test_run.log`).
- **Expected Pre-Task-3 Assertion Failure:**
  - `TEST-15-06A` (`tests/phase-15-reconciliation-and-gate-s1.test.mjs:85`): `AssertionError [ERR_ASSERTION]: Expected exact 54 migrations (#01..#54), found 55`.
  - Per M7 execution boundaries, `tests/*.test.mjs` remains untouched in Tasks 1 & 2 and will be updated alongside `TEST-15-07` in Task 3.

---

## 4. Live M7 Smoke Probes (Topology A Post-`seed.sql`)

| Smoke Probe | Verified Assertions | Result |
|---|---|---|
| `deleteAndArchiveEquipment` | Foreign farmer blocked (`42501`); active repair blocks delete (`P0001 ACTIVE_REPAIR_EXISTS`); clean machine (`0` repairs/history) hard-deleted (`action = 'DELETED'`); completed-history machine soft-archived (`action = 'ARCHIVED'`, `service_history` preserved); direct `archived_at` update blocked (`42501`); `evaluate_equipment_maintenance_alerts(archived)` returns `evaluated_machines = 0`. | **PASS** |
| `adminCatalogManager` | Non-admin blocked (`42501`); `< 5`-char source reference and unverified activation rejected (`22000`); `admin_save_preventive_rule`, `admin_save_vidarbha_advisory` (`MID_SEASON` auto-derives `7, 9, 8`), `admin_save_preventive_package` (`covered_rule_ids` validated), `admin_save_checklist_template` (rejects empty active `items`) succeeded; `admin_delete_catalog_item` blocks referenced rules (`CATALOG_ITEM_REFERENCED`) and deletes unreferenced drafts. | **PASS** |
| `externalLogAmendAndDelete` | Direct `UPDATE` on `external_maintenance_logs` blocked (`42501`); `amend_farmer_external_maintenance` updates unverified log (`meter_hours_at_service = 365`) cleanly; `delete_farmer_external_maintenance` removes log and recalculates alert anchors cleanly. | **PASS** |
| `technicianSelfProfile` | Farmer caller denied (`42501`); technician updates `workshop_name`, `phone`, `bio`, deduplicated `brands` & `skills` cleanly while `is_verified` and `rating` stay preserved; direct `UPDATE technician_profiles SET rating = 1.00` blocked (`42501`). | **PASS** |
| `adminFarmersDirectory` | Farmer denied (`42501`); admin sees zero-repair farmer contact & counts; escaped `_` LIKE search (`Sunita_Patil`) matches exact row; `admin_get_farmer_detail` includes archived machines & `service_history` (`INV-TB-M7001`) with zero secret keys (`auth_user_id`, `demo_code`, `clerk_user_id`, `email`). | **PASS** |
| `demoResetArchivedRestoration` | Archiving canonical `e1` followed by `reset_demo_data()` restores `e1.archived_at = NULL`. | **PASS** |

---

## 5. Container Teardown Proof

All five temporary PG17 containers were destroyed in `finally` at `2026-11-26T18:41:51.833Z` (`scratch/phase-15/m7-verify/task2_summary.json`):
- `terrabyte_m7_a`
- `terrabyte_m7_b`
- `terrabyte_m7_c1`
- `terrabyte_m7_c2`
- `terrabyte_m7_probe`

**Tasks 1 & 2 Complete — Stopped cleanly prior to Task 3.**
