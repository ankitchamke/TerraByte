# TerraByte Phase 15 — Milestone M5 Implementation Report

**Report ID:** `PHASE15_M5_IMPLEMENTATION_REPORT`  
**Date:** 2026-11-25  
**Target Branch:** `phase-15` (working tree atop local M4 baseline — zero Git commit/push actions taken)  
**Approved Decisions Executed:** `M5-D1` (`Option 1A`), `M5-D2` (`Option 2A`), `M5-D3` (`Option 3A`), `D7`, `D8`, `#36`  
**Verification Verdict:** **PASS (`512 / 512` tests across `31` suites; `0` failures, `0` skipped on PG17 Topologies A, B & C2)**

---

## 1. Executive Summary

Milestone **M5 (Technician Offline Mutation Queue & Conflict-Safe Replay)** is complete and verified across disposable PG17 containers (`A`, `B`, `C1`, `C2`), ESLint, `tsc --noEmit` (`0` M5 errors), `npm run build:staging`, and `npm run build:production`:

1. **Database & Idempotent Replay RPC Layer (`#54`, `32 -> 33` Public Tables):** Added `public.offline_mutation_receipts` (`M5-D2` `Option 2A`: `#03` ACL revoked to `authenticated SELECT`-only, persisting `'APPLIED'` and `'NEEDS_REVIEW'` receipts with `server_snapshot = NULL` on reassignment and `42501 DUPLICATE_MUTATION_ID_CONFLICT` on cross-actor/cross-repair/cross-type collisions), extended `public.repair_notes` (`M5-D1` `Option 1A`: `is_internal BOOLEAN NOT NULL DEFAULT FALSE`, `chk_repair_notes_text_length`, farmer `SELECT` RLS hiding internal notes, timeline `'NOTE'` suppression when internal), and shipped `OWNER TO postgres` `SECURITY DEFINER` routines `replay_offline_checklist_item()`, `replay_offline_repair_note()`, `prune_old_offline_mutation_receipts()` (bounded `LIMIT 500`, strictly `>= 90` days post-terminal `status_since`), `reset_demo_data()`, and `delete_user_account()`.
2. **IndexedDB `v2` Outbox, FIFO Auto-Replay & Conflict Recovery (`M5-D3` `Option 3A`, `D7`, `D8`, `#36`):** Upgraded IndexedDB (`terrabyte-field-offline-v1`) to `DB_VERSION = 2` with profile-partitioned `mutation_outbox` (`${profileId}::${clientMutationId}`), implemented sequential per-item FIFO RPC replay in `src/lib/offline/sync-queue.ts` strictly restricted to `OFFLINE_ALLOWED_MUTATION_TYPES = ["UPSERT_CHECKLIST_ITEM", "ADD_REPAIR_NOTE"]` (`SAVE_DIAGNOSIS_FINDINGS` and all workflow transitions remain online-only), built `<SyncOutboxDrawer />` (Keep Server / Overwrite with fresh UUIDv4 on `NEEDS_REVIEW`), wired auto-replay on `online`/`focus` + manual Sync Now across `Shell`, `/technician`, `<TechnicianChecklistPanel />`, and `/technician/job/$id` (including Internal vs Farmer-Visible note toggle), updated `Shell` banner counts and `PrototypeStatusCard` M5 copy (`"Verified preventive rule & package catalog + technician offline sync (staging)"`), and ensured full outbox wipe on logout, Demo Reset, account deletion, and cross-profile switch.
3. **Automated & Multi-Topology Verification (`TEST-15-01F` + `TEST-15-05A..05E`):** Extended `TEST-15-01F` (`33` RLS public tables + `5` `#54` routines) and authored `tests/phase-15-offline-sync.test.mjs` (`TEST-15-05A..05E`). Full workspace `npm test` (`512 / 512` across `31` suites) passed `0` failures / `0` skips on Topologies A, B, and C2.

---

## 2. File Inventory & Immutable Migration Integrity (`#47`–`#54`)

### 2.1 Migration Checksums
All upstream Phase 15 migrations (`#47`–`#53`) and M5 forward migration `#54` remain byte-for-byte immutable:

| Migration | File | SHA-256 | Status |
|---|---|---|---|
| `#47` | `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | Immutable baseline preserved |
| `#48` | `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | Immutable baseline preserved |
| `#49` | `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | Immutable baseline preserved |
| `#50` | `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | Immutable baseline preserved |
| `#51` | `supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` | Immutable baseline preserved |
| `#52` | `supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` | Immutable baseline preserved |
| `#53` | `supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql` | `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142` | Immutable baseline preserved |
| `#54` | `supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql` | `197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606` | Delivered (`1,544` lines) |

### 2.2 Client, Offline Outbox, UI & Test Artifacts
- `src/integrations/supabase/types.ts`: Added `repair_notes.is_internal`, `offline_mutation_receipts`, and RPC typings (`replay_offline_checklist_item`, `replay_offline_repair_note`, `prune_old_offline_mutation_receipts`).
- `src/lib/offline/read-cache.ts`: Upgraded to `DB_VERSION = 2` with `mutation_outbox` object store (`${profileId}::${clientMutationId}` key, `idx_outbox_profile`, `idx_outbox_repair`), CRUD/status helpers, and guaranteed store clearing inside `purgeProfileOfflineCache()` and `clearAllOfflineUserData()`.
- `src/lib/offline/sync-queue.ts` *(New)*: Strictly bounded `OFFLINE_ALLOWED_MUTATION_TYPES` (`UPSERT_CHECKLIST_ITEM`, `ADD_REPAIR_NOTE`), UUIDv4 `clientMutationId` lifecycle, sequential per-item FIFO RPC replay (`replayOfflineOutbox`), live summary listeners, and Keep Server / Overwrite with fresh UUIDv4 conflict resolution helpers.
- `src/lib/services/repair-notes.ts`: Added `isInternal` support while keeping `repairNotes` direct writes online-safe and preserving `'REQUESTED'` pre-acceptance gating.
- `src/components/offline/sync-outbox-drawer.tsx` *(New)*: Technician outbox inspection & conflict resolution drawer (`Keep Server` / `Overwrite` for `CONFLICT_VERSION` / `Sync Now` / discard resolved or stale entries).
- `src/components/checklists/technician-checklist-panel.tsx`: Integrated offline `enqueueChecklistMutation()` queueing when `!navigator.onLine` or network fetch fails, plus per-row Pending/Conflict pills and outbox sync hooks.
- `src/routes/technician/index.tsx` & `src/routes/technician/job/$id.tsx`: Integrated outbox pending/conflict badges, `Sync Now` & drawer trigger, offline `ADD_REPAIR_NOTE` queuing, and Internal vs Farmer-Visible work-note selector (`M5-D1`).
- `src/components/tb.tsx` & `src/components/prototype-status-card.tsx`: Updated `Shell` offline banner (`"Offline read cache active..."` with live `queued` / `needs review` counts + `<SyncOutboxDrawer />` trigger) and updated `PrototypeStatusCard` M5 status copy (`"Verified preventive rule & package catalog + technician offline sync (staging)"`).
- `tests/phase-15-hours-and-rls.test.mjs`, `tests/phase-15-offline-sync.test.mjs` *(New)*, `tests/phase-15-packages-and-booking.test.mjs`: Extended `TEST-15-01F` (`33` RLS public tables & `5` `#54` routines), authored `TEST-15-05A..05E`, and updated `TEST-15-03G` `PrototypeStatusCard` expectation to match M5 copy.

---

## 3. Decision & Architectural Traceability Matrix

| ID | Policy / Decision | Verified Behavior |
|---|---|---|
| `M5-D1` | `Option 1A` (`repair_notes.is_internal`) | `is_internal BOOLEAN NOT NULL DEFAULT FALSE` + `1..1000`-char length check; farmers never read `is_internal = TRUE` notes under RLS; internal notes skip `repair_timeline` broadcast. |
| `M5-D2` | `Option 2A` (`offline_mutation_receipts` & collision isolation) | `33` RLS public tables (`authenticated SELECT`-only on `offline_mutation_receipts`); `'NEEDS_REVIEW'` persisted with `server_snapshot = NULL` on reassignment; cross-actor/cross-repair/cross-type collisions fail closed `42501 DUPLICATE_MUTATION_ID_CONFLICT`. |
| `M5-D3` | `Option 3A` (Sequential FIFO replay + `<SyncOutboxDrawer />`) | Outbox replays sequentially via individual RPC calls; transient failures retain original `clientMutationId`; `CONFLICT_VERSION` supports Keep Server or Overwrite with fresh UUIDv4; pre-acceptance / reassigned / terminal entries fail closed without transferring work. |
| `D7` & `#36` | Strictly bounded Technician outbox & purge guarantees | `OFFLINE_ALLOWED_MUTATION_TYPES` restricted strictly to `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE` (`SAVE_DIAGNOSIS_FINDINGS` & workflow mutations excluded); pre-acceptance `'REQUESTED'` fails `CONFLICT_PRE_ACCEPTANCE`; 90-day post-terminal bounded `LIMIT 500` pruning leaves permanent tables intact. |
| `D8` | Cross-tech conflict isolation & draft preservation | Reassigned or cancelled tickets fail closed to `NEEDS_REVIEW` while unrelated valid tickets in the same outbox continue syncing cleanly; drafts never cross between technician accounts. |

---

## 4. Verification Matrix & Tool Evidence

### 4.1 Code Quality & Builds
- **`npx eslint`:** **0 errors, 0 warnings** across M5 new/non-legacy files (`sync-outbox-drawer.tsx`, `sync-queue.ts`, `read-cache.ts`, `repair-notes.ts`, `technician-checklist-panel.tsx`, `prototype-status-card.tsx`, `routes/technician/index.tsx`, `tests/phase-15-offline-sync.test.mjs`, `tests/phase-15-packages-and-booking.test.mjs`, `tests/phase-15-hours-and-rls.test.mjs`). Pre-existing untouched legacy lint items remain isolated in untouched lines of `tb.tsx` and `technician/job/$id.tsx`.
- **`npx tsc --noEmit`:** **0 errors** in any M5 new or edited lines (pre-existing untouched diagnostic on `src/components/tb.tsx(892,77)` and untouched legacy facility/farmer/profile lines remain out of scope).
- **`npm run build:staging`:** **PASS** (`3.99s` client, `3.14s` SSR, `1.25s` Nitro -> `.vercel/output/nitro.json`, `0` errors).
- **`npm run build:production`:** **PASS** (`4.06s` client, `3.14s` SSR, `1.29s` Nitro -> `.vercel/output/nitro.json`, `0` errors).

### 4.2 Multi-Topology PG17 Full Suite (`npm test` -> `31` Files, `512` Tests)
Executed after all final source and test edits against freshly provisioned disposable Docker PG17 containers (`public.ecr.aws/supabase/postgres:17.11.0.011`) via `scratch/phase-15/m5-verify/run_task4_gate_m5.mjs`:

| Topology | Migration Replay Path | `npm test` Exit | Total | Pass | Fail | Skipped | Duration |
|---|---|---|---|---|---|---|---|
| **A** | Clean `#01`..`#54` (`supabase_admin` on `postgres`) | `0` | `512` | `512` | `0` | `0` | `11623.3ms` |
| **B** | Clean `#01`..`#54` (non-superuser `postgres` on `clean_pg`) | `0` | `512` | `512` | `0` | `0` | `10381.8ms` |
| **C2** | Clean `#01`..`#53` -> `#54` upgrade (`postgres`) | `0` | `512` | `512` | `0` | `0` | `10276.4ms` |

*(Task 2 verification across Topology C1 stateful upgrade, Statement-0 `42501` negative preflight probes, double `supabase/seed.sql` replay, and 8 live smoke groups passed cleanly in [`PHASE15_M5_TASK2_VERIFICATION_REPORT.md`](PHASE15_M5_TASK2_VERIFICATION_REPORT.md).)*

### 4.3 Temporary Container & Environment Isolation Proof
- Disposable gate containers `terrabyte_m5_gate_a`, `terrabyte_m5_gate_b`, and `terrabyte_m5_gate_c2` destroyed immediately upon completion (`0` `terrabyte_m5_*` containers remain).
- Baseline (`54422`), staging (`ubqgvhcfmrvnmrbllcom`), and production (`hwdrypkvszwrcraujctw`) remain untouched.

---

## 5. Manual QA Checklist (Technician Offline Outbox & Conflict Resolution)

1. **Offline Checklist & Work-Note Queueing (`/technician/job/$id`):**
   - Open an accepted assigned ticket -> toggle DevTools Network to **Offline**.
   - Update checklist item status (`PASS` / `REPLACED`) and submit both a **Farmer-Visible** note and an **Internal Workshop Only** note -> confirm immediate UI feedback (*"Queued offline"*), banner counter in `Shell` (*"Offline read cache active — N queued"*), and entries inside `<SyncOutboxDrawer />`.
   - Restore Network to **Online** -> trigger automatic reconnect replay or **Sync Now** -> confirm FIFO drain (`queuedCount -> 0`), persisted checklist version advance, and farmer visibility strictly excluding `is_internal` notes.
2. **Conflict Resolution (`NEEDS_REVIEW`):**
   - Modify a checklist item online from another session, then replay an offline stale-version update -> confirm `<SyncOutboxDrawer />` flags `CONFLICT_VERSION` (`Needs Review`) and test **Keep Server** vs **Overwrite** (fresh UUIDv4).
   - Reassign an assigned ticket via `/admin/repair/$id` while a technician has offline items queued -> reconnect the prior technician and verify items halt in `NEEDS_REVIEW` without overwriting the newly assigned technician's ticket.
3. **Shared-Device Purge:**
   - Leave queued mutations in IndexedDB (`terrabyte-field-offline-v1` `mutation_outbox`), click **Sign Out**, **Reset Demo**, or delete account -> confirm zero retained `job_snapshots`, `job_list_snapshots`, or `mutation_outbox` records.
