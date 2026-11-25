# TerraByte Phase 15 — Milestone M4 Implementation Report

**Report ID:** `PHASE15_M4_IMPLEMENTATION_REPORT`  
**Date:** 2026-11-25  
**Target Branch:** `phase-15` (working tree atop local M3 baseline — zero Git commit/push actions taken)  
**Approved Decisions Executed:** `M4-D1` (`Option 1A`), `M4-D2` (`Option 2A`), `M4-D3` (`Option 3A`), `D7`, `D8`, `D9`, `#36`, `B3`  
**Verification Verdict:** **PASS (`506 / 506` tests across `30` suites; `0` failures, `0` skipped on PG17 Topologies A, B & C2)**

---

## 1. Executive Summary

Milestone **M4 (Digital Maintenance Checklists & Technician Offline Read Cache)** is complete and verified against disposable PG17 containers (`A`, `B`, `C1`, `C2`), ESLint, `tsc --noEmit`, `npm run build:staging`, and `npm run build:production`:

1. **Database & RPC Layer (`#53`, `30 -> 32` Public Tables):** Added `public.checklist_templates` (`is_active DEFAULT false`, `chk_checklist_tpl_verified_before_activation`, `0` pre-seeded rows) and `public.repair_checklist_items` (`M4-D2` `Option 2A`: `#03` ACL revoked to `authenticated SELECT` only; `SELECT`-only RLS), alongside `seed_repair_checklist()`, `update_repair_checklist_item()` (`40001` OCC), `add_custom_checklist_item()`, `get_repair_checklist()`, and forward-updated `complete_repair()` (`P0001 CHECKLIST_INCOMPLETE` gate preserving checklist-less breakdowns), `reset_demo_data()`, and `delete_user_account()`.
2. **Client Services, PWA Read-Only Shell & Offline Privacy:** Added `src/lib/services/checklists.ts`, profile-partitioned IndexedDB `terrabyte-field-offline-v1` (`src/lib/offline/read-cache.ts` excluding `profile_auth_secrets`, JWTs, unassigned queue GPS, and depot cost matrices), static zero-plugin `public/sw.js` + `public/manifest.webmanifest` registered in `src/routes/__root.tsx`, complete cache/SW purges in `signOut()`, `handleExecuteReset()`, `deleteUserAccount()`, and cross-profile `recordActiveProfileId()`.
3. **UI, `Shell` Banner & Trilingual Localization (`M4-D3` Option 3A & `D9`):** Updated `Shell` offline banner (`src/components/tb.tsx`) and `common.offlineBanner` (`en`/`hi`/`mr`), cleaned unsafe non-demo `tb.repairs` mock fallbacks in `src/routes/technician/job/$id.tsx`, added `PHASE15_DICTIONARIES.{en,hi,mr}.phase15.checklists`, built `<TechnicianChecklistPanel />` and `<FarmerChecklistSummaryCard />`, and wired `/technician`, `/technician/job/$id`, and `/farmer/repair/$id` with cached offline snapshot badges (`"Saved Xm ago"` + `> 15m` stale warning).

---

## 2. File Inventory & Immutable Migration Integrity (`#47`–`#53`)

### 2.1 Migration Checksums
All upstream Phase 15 migrations (`#47`–`#52`) and M4 forward migration `#53` remain byte-for-byte immutable:

| Migration | File | SHA-256 | Status |
|---|---|---|---|
| `#47` | `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | Immutable baseline preserved |
| `#48` | `supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | Immutable baseline preserved |
| `#49` | `supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | Immutable baseline preserved |
| `#50` | `supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | Immutable baseline preserved |
| `#51` | `supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` | Immutable baseline preserved |
| `#52` | `supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` | Immutable baseline preserved |
| `#53` | `supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql` | `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142` | Delivered (`1,859` lines) |

### 2.2 Client, Service Worker & Test Artifacts
- `src/integrations/supabase/types.ts`: Added `checklist_templates`, `repair_checklist_items`, and RPC typings (`seed_repair_checklist`, `update_repair_checklist_item`, `add_custom_checklist_item`, `get_repair_checklist`).
- `src/lib/services/checklists.ts` *(New)*: Checklist RPC wrappers, state summarization, error mapping (`CHECKLIST_INCOMPLETE`, `CONFLICT_VERSION`, `UNAUTHORIZED_PRE_ACCEPTANCE`), and optional UI starter check suggestions (client-side only; zero SQL pre-seeding).
- `src/lib/offline/read-cache.ts` *(New)*: Profile-partitioned IndexedDB `terrabyte-field-offline-v1` (`job_snapshots`, `job_list_snapshots`), `cachedAt` / `> 15m` stale helpers, and `clearAllOfflineUserData()` / `recordActiveProfileId()` shared-device safeguards.
- `public/sw.js` & `public/manifest.webmanifest` *(New)*: Static asset + font caching with hard `NetworkOnly` bypass for `/api/*`, `*.supabase.co/*`, `/auth/v1/*`, `/rest/v1/*`, `Authorization` headers, and SSR HTML navigations (`vite.config.ts` untouched).
- `src/routes/__root.tsx`, `src/lib/auth.ts`, `src/components/tb.tsx`, `src/lib/services/profile.ts`: Manifest link, `/sw.js` registration, `recordActiveProfileId()`, purge hooks in `signOut()`, `handleExecuteReset()`, and `deleteUserAccount()`, plus updated `Shell` offline banner.
- `src/lib/i18n/phase15.ts`, `src/lib/i18n/dictionaries/{en,hi,mr}.ts`: Added `checklists` EN/HI/MR keys and aligned `common.offlineBanner`.
- `src/components/checklists/technician-checklist-panel.tsx` & `farmer-checklist-summary.tsx` *(New)*.
- `src/routes/technician/index.tsx`, `src/routes/technician/job/$id.tsx`, `src/routes/farmer/repair/$id.tsx`: Offline read-cache integration, non-demo `tb.repairs` cleanup, checklist UI wiring, and `CHECKLIST_INCOMPLETE` sign-off guidance.
- `tests/phase-15-hours-and-rls.test.mjs` (`TEST-15-01F` extended to `32` public tables & `7` `#53` routines) & `tests/phase-15-checklists-and-sw.test.mjs` (`TEST-15-04A..04E`).

---

## 3. Decision & Architectural Traceability Matrix

| ID | Policy / Decision | Verified Behavior |
|---|---|---|
| `M4-D1` | `Option 1A` (`checklist_templates` + `repair_checklist_items`) | `32` RLS-protected public tables (`checklist_templates` `is_active DEFAULT false`, `0` pre-seeded rows, `23514` verified guard). |
| `M4-D2` | `Option 2A` (RPC-only checklist writes + `#03` override) | `REVOKE ALL` -> `authenticated SELECT` only on both tables; direct `INSERT`/`UPDATE`/`DELETE` fails `42501` for `authenticated`/`anon`/`service_role`. |
| `M4-D3` | `Option 3A` (`Shell` offline banner + `tb.repairs` mock cleanup) | Farmers/Admins see `"Offline — reconnect to submit changes"`; Technicians see `"Offline read cache active — viewing saved assigned jobs (queued sync coming in M5)"`; real UUID tickets never fall back silently to `tb.repairs`. |
| `D7` & `#36` | Pre-acceptance `'REQUESTED'` lock & package seeding | `'REQUESTED'` tech fails `UNAUTHORIZED_PRE_ACCEPTANCE` (`42501`); post-acceptance package checklist seeding is idempotent; breakdowns without checklists still complete cleanly. |
| `D8` | Profile-partitioned offline privacy & teardown purge | IndexedDB keys isolated by `${profileId}::${repairId}`, `technician_id === profileId` enforced, and caches purge on logout, demo reset, account deletion, and profile switch. |
| `D9` | EN/HI/MR Farmer read-only progress vs EN Tech UI | Farmer sees EN/HI/MR checklist progress summary (`checklists` 1:1 parity + Devanagari verified); Technician workbench stays English. |

---

## 4. Verification Matrix & Tool Evidence

### 4.1 Code Quality & Builds
- **`npx prettier --write` & `npx eslint`:** **0 errors, 0 warnings** across all M4 new & non-legacy files (`checklists.ts`, `read-cache.ts`, `technician-checklist-panel.tsx`, `farmer-checklist-summary.tsx`, `__root.tsx`, `auth.ts`, `profile.ts`, `phase15.ts`, `dictionaries/{en,hi,mr}.ts`, `technician/index.tsx`, `tests/phase-15-hours-and-rls.test.mjs`, `tests/phase-15-checklists-and-sw.test.mjs`). Pre-existing untouched legacy lint items remain isolated in untouched lines of `tb.tsx`, `farmer/repair/$id.tsx`, and `technician/job/$id.tsx`.
- **`npx tsc --noEmit`:** **0 errors** in any M4 new or modified lines (only pre-existing legacy diagnostics remain on untouched lines in `tb.tsx(833)`, `profile.ts(183,184,242)`, and untouched facility/farmer files).
- **`npm run build:staging`:** **PASS** (`2.83s` client, `2.29s` SSR, `949ms` Nitro -> `.vercel/output/nitro.json`, `0` errors).
- **`npm run build:production`:** **PASS** (`2.79s` client, `2.27s` SSR, `946ms` Nitro -> `.vercel/output/nitro.json`, `0` errors).

### 4.2 Multi-Topology PG17 Full Suite (`npm test` -> `30` Files, `506` Tests)
Executed after all source & test edits against freshly provisioned disposable Docker PG17 containers (`public.ecr.aws/supabase/postgres:17.11.0.011`) via `scratch/phase-15/m4-verify/run_task4_gate_m4.mjs`:

| Topology | Migration Replay Path | `npm test` Exit | Total | Pass | Fail | Skipped | Duration |
|---|---|---|---|---|---|---|---|
| **A** | Clean `#01`..`#53` (`supabase_admin` on `postgres`) | `0` | `506` | `506` | `0` | `0` | `8976.4ms` |
| **B** | Clean `#01`..`#53` (non-superuser `postgres` on `clean_pg`) | `0` | `506` | `506` | `0` | `0` | `9230.4ms` |
| **C2** | Clean `#01`..`#52` -> `#53` upgrade (`postgres`) | `0` | `506` | `506` | `0` | `0` | `8566.3ms` |

### 4.3 Temporary Container Teardown Proof
- Containers `terrabyte_m4_gate_a`, `terrabyte_m4_gate_b`, and `terrabyte_m4_gate_c2` destroyed cleanly at `2026-11-25T17:06:22.737Z`.
- Verified via `docker ps -a`: `0` `terrabyte_m4_*` containers exist; baseline `supabase_db_ubqgvhcfmrvnmrbllcom` (`54422`) remains untouched (`Up` and `healthy`). Staging (`ubqgvhcfmrvnmrbllcom`) and production (`hwdrypkvszwrcraujctw`) remain untouched.

---

## 5. Manual QA Checklist (Technician & Farmer — Pre-M5 Interactive Flow)

1. **Technician Pre-Acceptance Lock (`/technician/job/$id`):**
   - Open an assigned ticket in `REQUESTED` status -> verify `<TechnicianChecklistPanel />` displays locked pre-acceptance banner and zero edit controls.
   - Click **Accept job** -> verify checklist initialization becomes active (`Load Package Inspection Checklist` on preventive tickets; `Start Inspection Checklist` optional starter on breakdowns).
2. **Checklist Inspection & Sign-Off Gate:**
   - Mark one mandatory item `PASS` / `REPLACED` and add a short note -> click **Save note** -> confirm version increments (`v1 -> v2`).
   - Attempt **Complete & sign off** while another mandatory item remains `PENDING` -> confirm inline warning and server rejection (`CHECKLIST_INCOMPLETE`).
   - Complete all mandatory items -> confirm **Complete & sign off** succeeds and creates permanent `service_history`.
3. **Technician Offline Read Cache & Shared-Device Privacy:**
   - Open `/technician` and an assigned `/technician/job/$id` while online -> switch browser DevTools Network to **Offline**.
   - Reload `/technician` and the assigned `/technician/job/$id` -> verify `Shell` shows *"Offline read cache active..."* and route displays *"Cached snapshot · Saved just now"* (and switches to `> 15m` warning after 15m).
   - Sign out, trigger Demo Reset, or delete account -> inspect Application -> IndexedDB (`terrabyte-field-offline-v1`) and verify zero retained snapshots.
4. **Farmer Trilingual Read-Only Checklist View (`/farmer/repair/$id`):**
   - Switch language across `EN` / `हिं` / `म` -> confirm `<FarmerChecklistSummaryCard />` progress counters, `Mandatory`/`Optional` badges, state pills, and technician notes localize cleanly with zero internal depot fields exposed.
