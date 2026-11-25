# TerraByte — Testing Strategy & Verification Matrix

## 1. Testing Philosophy & Continuous Quality Assurance

TerraByte adheres to a strict test-driven development and continuous backpressure model:
- **Zero Test Cheating**: Existing test suites and assertions are never deleted, commented out, or weakened to force a passing build. Application code must be genuinely corrected.
- **Two-Layer Continuous Security & Verification *(Proposed Governance `ADR-009` / `ADR-010` — Pending Project Owner Approval)***: Existing Phase 1–14 continuous security testing (RLS, DAC, `SET search_path = ''`, `current_profile_id()`, negative cross-role tests) continues on every milestone (Layer 1). Proposed **ADR-009** (`Checkpoint S1` strictly before Phase 16) and **ADR-010** (formalizing Layer 1 per-milestone offline/security gates + Layer 2 dedicated 13-point Independent Final Security Audit in **Phase 17**, alongside `Deferred M2-QA-01..04` and exclusive production cutover `hwdrypkvszwrcraujctw`) remain **Proposed / Pending Project Owner Approval**.
- **Empirically Verified Baseline**: Test results recorded below reflect live executed commands verified against local PG17 (`localhost:54432/postgres` clean + M1 and `localhost:54432/upgrade_m1` upgrade + M1) and Vite 8 + Nitro builds after all Phase 15 M1 source, migration, and test edits.

---

## 2. Documented Closure & Phase 15 M1–M4 Verification Baseline (`2026-11-25`)

### 2A. Phase 15 Milestones M1–M4 Live PG17 Verification (`2026-11-25` — Post-`#53`)

- **Automated Test Suite (`npm test` -> `node --test tests/*.test.mjs`)**:
  - **PG17 Topologies A, B & C2 (`#01..#53`)**: **506 passing test assertions (`0` failed, `0` skipped, `0` cancelled)** across all **30 tracked `.test.mjs` files on disk** (`Topology A` `#01..#53` clean: `8976.4ms`; `Topology B` non-superuser `postgres` `#01..#53`: `9230.4ms`; `Topology C2` `#01..#52 -> #53` clean upgrade: `8566.3ms`; covering `TEST-15-01A..I` in `tests/phase-15-hours-and-rls.test.mjs`, `TEST-15-02A..H` in `tests/phase-15-preventive-rules-and-alerts.test.mjs`, `TEST-15-03A..G` in `tests/phase-15-packages-and-booking.test.mjs`, `TEST-15-04A..E` in `tests/phase-15-checklists-and-sw.test.mjs`, `7` units in `tests/phase-15-auth-registration-regression.test.mjs`, and all Phase 1–14 suites).
  - **Multi-Topology `#50`–`#53` Task 2 Replay Coverage**: Task 2 additionally verified Topology C1 stateful upgrade (`0` operational row loss), Statement-0 `42501` negative preflight probes (`0` catalog mutations), `supabase/seed.sql` double-replay idempotency, `32`-table ownership/RLS parity, and all `5` live M4 smoke probe groups (`docs/audits/phase-15/PHASE15_M4_TASK2_VERIFICATION_REPORT.md`).
- **Dynamic PG17 RLS & Function Parity**: **32 / 32** `public.*` tables verified with `rowsecurity = t` and `>= 1` policy (`30` M3 tables + `checklist_templates` & `repair_checklist_items` overriding `#03 pg_default_acl` with strict `PUBLIC`/`anon`/`service_role` revocation + `SELECT`-only RLS on checklists); all `#47`–`#53` routines verified (`OWNER TO postgres` `SECURITY DEFINER` with `search_path=""` + `SECURITY INVOKER` guards, `7` `#53` routines revoking `PUBLIC`/`anon` execute across all topologies). All temporary containers destroyed cleanly; Stage 2 clean baseline (`supabase_db_ubqgvhcfmrvnmrbllcom` @ `54422`), `terrabyte_phase14_m1_test` (`54332`), and `scratch/phase-15/*` preserved untouched.
- **Staging & Production Builds (`npm run build:staging` / `npm run build:production`)**:
  - `npm run build:staging`: **PASS** (`2.83s` client, `2.29s` SSR, `949ms` Nitro `.vercel/output`, `0` errors).
  - `npm run build:production`: **PASS** (`2.79s` client, `2.27s` SSR, `946ms` Nitro `.vercel/output`, `0` errors).
- **M1–M4 TypeScript / ESLint**: `0` errors and `0` warnings across all M4 new/non-legacy files (`checklists.ts`, `read-cache.ts`, `technician-checklist-panel.tsx`, `farmer-checklist-summary.tsx`, `__root.tsx`, `auth.ts`, `profile.ts`, `phase15.ts`, `dictionaries/{en,hi,mr}.ts`, `technician/index.tsx`, `tests/phase-15-hours-and-rls.test.mjs`, `tests/phase-15-checklists-and-sw.test.mjs` — `npx eslint`); `0` M4 `tsc --noEmit` errors (pre-existing legacy diagnostics remain on untouched lines in `tb.tsx(833)`, `profile.ts(183,184,242)`, and untouched facility/farmer files).

### 2B. Phase 14 Historical Closure Baseline (`2026-11-09` @ `09fd6ce`)

- **Automated Test Suite at Ph 14 Closure**: **430 / 430** (`~2.75s–2.82s`) across **25 tracked `.test.mjs` files on disk** (including **131 passing units** across 7 `tests/phase-14*.test.mjs` files).
- **Production Build at Ph 14 Closure**: **1.32s SSR / 3.35s–3.42s client build**, 0 errors, 0 warnings.
- **Historical Staging & Acceptance Suites (Phases 11–12 on `ubqgvhcfmrvnmrbllcom`)**:
  - `scratch/phase-11/run_real_image_acceptance.mjs`: **18/18 PASS**
  - `scratch/phase-11/run_phase11_acceptance.mjs`: **24/24 PASS**
  - `scratch/phase-12/test_responsive_viewports.mjs`: **15/15 PASS** (320px–1440px across EN, HI, MR)
  - Phase 14 Staging Read-Only QA Audit (`2026-11-08`): Three live checks **BLOCKED** by zero active staging repairs; `Deferred M2-QA-01` through `M2-QA-04` retained actively for **Phase 17**.

### Tracked Test Suites Inventory (30 `.test.mjs` Files on Disk)

| Suite File | Scope / Domain Covered | Status / Reference |
| :--- | :--- | :--- |
| `tests/auth-production-compatibility.test.mjs` | Phase A Auth Recovery: resilient `get_session_profile` fallback & `PGRST202` safety | Passing at Ph 14 Closure |
| `tests/cleanup-verification.test.mjs` | Demo hygiene, persona isolation boundaries, safe reset verification | Passing at Ph 14 Closure |
| `tests/diagnostics-contract.test.mjs` | Phase 11 Gemini contract: HTTP 401 auth, $\le 4\text{ MB}$ boundary, claim token replay, Zod schema | Passing at Ph 14 Closure |
| `tests/i18n-dictionary-parity.test.mjs` | Phase 12–14 Multilingual: 100% EN/HI/MR dictionary key parity & Devanagari integrity | Passing at Ph 14 Closure |
| `tests/parts-desk.test.mjs` | Phase 9 Parts Depot: catalog, requisitions, stock ledger, atomic `FOR UPDATE` handoff, farmer privacy | Passing at Ph 14 Closure |
| `tests/parts-matching.test.mjs` | Parts search matching, equipment compatibility, tahsil depot filtering | Passing at Ph 14 Closure |
| `tests/profile-security-architecture.test.mjs` | Phase 10 Profile Security: decoupled profiles, `profile_auth_secrets` zero admin read, RLS guards | Passing at Ph 14 Closure |
| `tests/route-estimate.test.mjs` | Phase 8 & 14 Routing: OSRM driving distance/ETA, tahsil coordinates, Bearer `/api/health` | Passing at Ph 14 Closure (21 units verified in Ph 14 M2) |
| `tests/visual-defect-frontend.test.mjs` | Phase 11 Frontend: image validation, fail-closed consent, fail-open breakdown submission | Passing at Ph 14 Closure |
| `tests/phase-13-auth-review-security.test.mjs` | Phase 13 M4 Security: profile ID vs auth UID decoupling, verified review RLS chain | Passing at Ph 14 Closure |
| `tests/phase-13-db-invariants.test.mjs` | Phase 13 M1: workshop/KYC/review schema invariants & trigger integrity | Passing at Ph 14 Closure |
| `tests/phase-13-demo-remediation.test.mjs` | Phase 13 Remediation: workshop readiness, farmer name projection, profile fallback | Passing at Ph 14 Closure |
| `tests/phase-13-handover-and-collection.test.mjs` | Phase 13 M5: load-test sign-off, payment clearance, handover authorization, collection release | Passing at Ph 14 Closure |
| `tests/phase-13-kyc-and-skills.test.mjs` | Phase 13 M3: in-person physical KYC, Aadhaar rejection, AI skill approval gate | Passing at Ph 14 Closure |
| `tests/phase-13-milestone6-integration-e2e.test.mjs` | Phase 13 M6: end-to-end simulation, cross-role security, demo reset cascade | Passing at Ph 14 Closure |
| `tests/phase-13-quote-lifecycle.test.mjs` | Phase 13 Remediation: farmer quote approval/revision locking & version immutability | Passing at Ph 14 Closure |
| `tests/phase-13-reviews-and-ratings.test.mjs` | Phase 13 M4: review eligibility, `NULL` default rating formatting, rating trigger recalculation | Passing at Ph 14 Closure |
| `tests/phase-13-workshop-management.test.mjs` | Phase 13 M2: shared workshops, ownership transfer, `OWNER`/`MANAGER`/`TECHNICIAN` hierarchy | Passing at Ph 14 Closure |
| `tests/phase-14-db-invariants.test.mjs` | Phase 14 M1: DDL/AST verification of bay reservations, checks & `types.ts` contracts | **33 passing** (`Ph 14 Closure`) |
| `tests/phase-14-intake-and-immobile.test.mjs` | Phase 14 M3: farmer intake delivery modes, immobile lock, trilingual key parity | **7 passing** (`Ph 14 Closure`) |
| `tests/phase-14-live-postgres.test.mjs` | Phase 14 M1: live PG17 integration for bay breakdown, reservations, renewals & FIFO standby | **22 units passing** (`Ph 14 Closure`) |
| `tests/phase-14-m3-live-db.test.mjs` | Phase 14 M3: live PG17 20-scenario forged drop-off intake attack defense & DAC/RLS guards | **21 units passing** (`Ph 14 Closure`) |
| `tests/phase-14-m4-dropoff-lifecycle.test.mjs` | Phase 14 M4: live PG17 custody receipt `RCP-TB-*`, downsized capacity, standby & release | **18 units passing** (`Ph 14 Closure`) |
| `tests/phase-14-m5-dispatch.test.mjs` | Phase 14 M5: live PG17 manual dispatch, OCC lock, mandatory reason, former tech revocation | **15 units passing** (`Ph 14 & Ph 15 M1`) |
| `tests/phase-14-routing-and-matching.test.mjs` | Phase 14 M2: workshop-origin OSRM, Option C ranking, zero Haversine ban, outage fallback | **15 passing** (`Ph 14 & Ph 15 M1`) |
| `tests/phase-15-hours-and-rls.test.mjs` | Phase 15 M1–M4: PG17 hour ledger (`TEST-15-01A..E`), `M1-CRIT-01` (`01F` extended in M4 for `32` RLS public tables, `checklist_templates` & `repair_checklist_items` ACLs, `#53` routines), `M1-HIGH-01` (`01G`), `M1-HIGH-02` (`01H`), `M1-MED-01..03` (`01I.1–I.10`), Option A & `'REQUESTED'` lock, DAC/RLS & 3-layer GUC matrix, server lifecycle & `decline_repair_request()` | **47 subtests passing** (`Ph 15 M1–M4 `#47`–`#53` PG17`) |
| `tests/phase-15-preventive-rules-and-alerts.test.mjs` | Phase 15 M2: `TEST-15-02A..H` — `M2-D1=1A` (`0` pre-seeded rules/advisories + `CHECK` guards), `M2-D4` `Thresher` isolation, `M2-D5` baseline anchoring & snooze hygiene, `M2-D2=2A` `'TRACKING'` `METER_REPLACEMENT` carryover, external log chronology/DAC, Vidarbha crop/season filter, `M2-D3=3A` `'BREAKDOWN'` non-reset & teardown, EN/HI/MR UI parity | **9 tests (2 static/suite + 7 subtests) passing** (`Ph 15 M2–M4 `#51`–`#53` PG17 A/B/C2`) |
| `tests/phase-15-packages-and-booking.test.mjs` | Phase 15 M3: `TEST-15-03A..G` — `preventive_service_packages` governance/D6/RLS, `book_preventive_service_package()` (`DOORSTEP` & `24h` `WORKSHOP_DROPOFF` capacity rollback & alert link), `M3-D2=2A` spoofing guard & `'BREAKDOWN'` compatibility, server-derived `is_immobile` lock, `complete_repair()` -> `RESOLVED_TERRABYTE`, cancellation/B3 release alert unlink, `reset_demo_data()`/`delete_user_account()` teardown, EN/HI/MR i18n/UI/`PrototypeStatusCard` (`M3-D3=3A`) | **8 tests (2 static/suite + 6 subtests) passing** (`Ph 15 M3–M4 `#52`–`#53` PG17 A/B/C2`) |
| `tests/phase-15-checklists-and-sw.test.mjs` | Phase 15 M4: `TEST-15-04A..E` — `checklist_templates` (`is_active DEFAULT false`, `0` pre-seeded rows, `23514` guard) & `repair_checklist_items` (`M4-D2=2A` RPC-only `42501`), `#36` `'REQUESTED'` lock & former-tech/farmer isolation, idempotent seeding, `40001` `CONFLICT_VERSION`, `complete_repair()` `P0001 CHECKLIST_INCOMPLETE` gate & checklist-less breakdown compatibility, teardown parity, static `public/sw.js` & `manifest.webmanifest`, IndexedDB `terrabyte-field-offline-v1` partitioning & purges, `Shell` banner & non-UUID mock cleanup (`M4-D3=3A`), EN/HI/MR Devanagari parity | **4 tests (2 static/suite + 2 subtests) passing** (`Ph 15 M4 `#53` PG17 A/B/C2`) |
| `tests/phase-15-auth-registration-regression.test.mjs` | Phase 15 M1 Strategy B: `on_auth_user_created` enabled on `auth.users`, `handle_new_user()`/`notify_admin_on_technician_registration()` `OWNER TO postgres` & `search_path=""`, hardened grants, farmer/tech/admin-stub/self-escalation/bare-insert regression | **7 units passing** (`Ph 15 M1–M4 PG17`) |

*(Total verified passing workspace assertions at Phase 15 M4 closure [`#47`–`#53`, `53` cumulative migrations]: **506 / 506** across all **30** tracked files on PG17 Topologies A, B & C2).*

---

## 3. Quick Evaluator & Hackathon Demo Walkthrough (5-Minute Interactive Demo)

All demo accounts use password: `[REDACTED]`. On `/login`, users can click the Quick Demo buttons or manually enter credentials:

| Persona | Login Email | Location | Pre-Configured Seeded Scenario |
| :--- | :--- | :--- | :--- |
| **Farmer 1** (Balasaheb Patil) | `farmer.nagpur@terrabyte.demo` | Katol, Nagpur | `TB-8841` (Mahindra 575 DI) — Paused on `WAITING_FOR_PARTS` (Bosch injector nozzle). |
| **Farmer 2** (Suresh Jadhav) | `farmer2.nagpur@terrabyte.demo` | Saoner, Nagpur | `TB-8902` (John Deere 5050D) — `QUOTE_PENDING` (Itemized quote ready for approval). |
| **Farmer 3** (Anil Pawar) | `farmer3.nagpur@terrabyte.demo` | Umred, Nagpur | `TB-8898` (Swaraj 744 FE) — Newly `REQUESTED` breakdown (Unassigned). |
| **Technician** (Ramesh Kumar) | `tech.nagpur@terrabyte.demo` | Nagpur Mobile Repairs | Active assigned jobs, quote builder, parts pickup card, load testing sign-off. |
| **Service Centre** (Admin) | `admin.nagpur@terrabyte.demo` | Nagpur Central Command | District dispatch board (`/admin`), cancellation review workbench, parts desk (`/admin/parts-desk`), facilities (`/admin/facilities`). |

### 5-Step Evaluator Script:
1. **Farmer View (`/farmer`)**:
   - Inspect `TB-8841` on `WAITING_FOR_PARTS` hold: see missing part details (*Bosch injector nozzle*) and revised sourcing ETA.
   - Inspect `TB-4489` with `<QuoteComparison />`: side-by-side Quote v1 vs v2 diffing with line-item breakdown.
   - Chat in `<RepairChat />`: send a message and observe instant real-time delivery.
2. **Technician Workbench (`/technician`)**:
   - Open job `TB-8841`: click **"Resume repair"** $\rightarrow$ transitions to `IN_PROGRESS`.
   - Click **"Start testing"** $\rightarrow$ transitions to `IN_PROGRESS (Testing)` indicating mechanical fix complete and load testing underway.
   - Click **"Complete & sign off"**: enter notes $\rightarrow$ auto-generates permanent `service_history` (`INV-TB-xxxx`), restores equipment to `Operational`, and notifies farmer and admin.
3. **Parts Desk Administration (`/admin/parts-desk`)**:
   - Inspect Nagpur central depot inventory across tractor brands (Mahindra, John Deere, Swaraj).
   - Review pending requisitions and click **"Confirm Handoff"** to execute atomic row-locked stock decrement.
4. **Operations Dispatch Board (`/admin`)**:
   - View active repairs filtered by Nagpur tahsils.
   - Click **"Completed"** and **"Cancelled"** tabs: verify closed records are isolated from active operational triage.
5. **Deterministic Demo Reset**:
   - Click the **Reset Demo** icon (`RotateCcw`) in the shell header.
   - RPC `reset_demo_data()` restores all canonical baseline fixtures in $< 500\text{ ms}$, leaving real user records untouched.

---

## 4. Phase-by-Phase Continuous Testing & Proposed Two-Layer Security Governance

Existing Phase 1–14 continuous security testing (RLS, DAC, `SET search_path = ''`, `current_profile_id()`/`current_user_role()`, negative cross-role/cross-user tests) continues uninterrupted on every milestone. Under **Proposed Governance Policies (`ADR-009` & `ADR-010` — Pending Project Owner Approval)**:
- **Layer 1 (Continuous Per-Milestone Gate)**: Proposed formalization extending per-milestone security gates across every Phase 15 offline/preventive milestone and Phase 16 frontend batch before milestone sign-off.
- **Layer 2 (Phase 17 Independent Final Security Audit)**: Proposed dedicated 13-point adversarial release audit inside Phase 17 prior to production migration (`hwdrypkvszwrcraujctw`), with historical `SECURITY DEFINER` hardening delivered strictly via forward migrations.

### Historical Completed Gates: Phases 11–14 *(Verified at Phase 14 Closure; Not Rerun in Docs Task)*
- **Phase 11 (`TEST-11-01` – `TEST-11-08`)**: **PASS & STAGING VERIFIED (Historical)** — Unauthenticated HTTP 401, $\le 4\text{ MB}$ photo validation, `claim_repair_visual_diagnostic` token security, Zod schema validation, fail-closed consent, fail-open submission, and staging acceptance (`docs/audits/phase-11/PHASE_11_STAGING_ACCEPTANCE_REPORT.md`).
- **Phase 12 (`TEST-12-01` – `TEST-12-05`)**: **PASS & STAGING VERIFIED (Historical)** — EN/HI/MR dictionary parity, Noto Sans Devanagari ligatures, 320px–1440px zero horizontal overflow, canonical Whisper transcript preservation, `$0.00` free-tier compliance.
- **Phase 13 (`TEST-13-01` – `TEST-13-07`)**: **PASS LOCAL AT CLOSURE (Pending Proposed Gate S1 Staging)** — Shared facility RLS (`OWNER`/`MANAGER`/`TECHNICIAN`), `drop_off_approved` gate, `verify_technician_kyc()` admin lock (zero Aadhaar storage), AI skill gate, `service_history`-gated reviews, `NULL` default ratings, trigger recalculation.
- **Phase 14 (`TEST-14-01` – `TEST-14-05` & M1–M5 Live PG Suites)**: **PASS LOCAL AT CLOSURE (131 Phase 14 tests; `Deferred M2-QA-01..04` retained for Phase 17)** — Workshop-origin OSRM, strict Haversine ban, OSRM outage fallback, `is_immobile` lock, atomic bay capacity, `RCP-TB-*` custody receipt, OCC manual dispatch & former-tech revocation.

### Phase 15: Preventive Maintenance, Offline Field Reliability & Environment Reconciliation *(`M1–M4 COMPLETED & LOCAL PG17 VERIFIED`; `M5–M6 Pending`)*
Detailed SQL, offline, and reconciliation test designs live in [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md), [`PHASE15_M2_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_PLAN.md), [`PHASE15_M3_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_PLAN.md), and [`PHASE15_M4_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M4_IMPLEMENTATION_PLAN.md), with M1–M4 empirical reports and manual QA checklists in [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md), [`PHASE15_M1_MED_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M1_MED_IMPLEMENTATION_REPORT.md), [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](../docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md), [`PHASE15_M2_TASK2_VERIFICATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M2_TASK2_VERIFICATION_REPORT.md), [`PHASE15_M2_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_REPORT.md), [`PHASE15_M3_TASK2_VERIFICATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M3_TASK2_VERIFICATION_REPORT.md), [`PHASE15_M3_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_REPORT.md), [`PHASE15_M4_TASK2_VERIFICATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M4_TASK2_VERIFICATION_REPORT.md), and [`PHASE15_M4_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M4_IMPLEMENTATION_REPORT.md). M1–M4 (`#47`–`#53`) executed locally across disposable PG17 Topologies A, B (non-superuser `postgres` replay), C1, and C2 (M2/M3 rules, advisories & packages plus M4 `checklist_templates` stay inactive-by-default [`M2-D1` / `M4-D1` Option 1A] waiting on verified source archival; **`ADR-009`** gates **M6 / Checkpoint S1** staging rollout; **`ADR-010`** awaits security-governance gate; Production exclusive to **Phase 17**):
- **TEST-15-01 (`PASS LOCAL PG17` — M1 Operating-Hour Ledger, Server Lifecycle & Decline RPCs, Option A Auth, DAC & Strategy B Auth Restoration)**: `tests/phase-15-hours-and-rls.test.mjs` (`TEST-15-01A..I`, extended in M2 for `29` RLS public tables, `equipment.maintenance_profile` ACL, and `#51` routines/triggers) + `tests/phase-15-auth-registration-regression.test.mjs` (**7/7 PASS**) verified append-only `equipment_hour_logs` (`INTEGER` hours, server-derived `entry_type` with zero `p_entry_type`/`p_allow_correction` params), `'MIGRATION_BASELINE'` backfill (`baseline_hours` / `baseline_established_at`) + insert trigger, **B1 server lifecycle RPCs + Approved `decline_repair_request()` RPC** (`create_breakdown_repair_request`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`, plus M1-hardened `submit_workshop_dropoff_repair` replacing client `equipment.update({ status })` & `technician_id = NULL` split-writes while preserving TS pre-flight checks in `parts-desk.test.mjs`, atomically syncing status/immobility/`service_history` with **zero technician `UPDATE` RLS & revoked `status` DAC on `equipment`**, and verifying `decline_repair_request()` preserves verified tech/admin auth, `'REQUESTED'` transition, `declined_by` exclusion, `repair_timeline` audit entry, intact `repair_assignment_history` & post-decline former-tech RLS denial, plus `admin`/`farmer` notifications), **Option A & Pre-Acceptance `'REQUESTED'` DB auth** (owning farmer + assigned accepted active tech succeed; **`admin` rejected from routine `record_equipment_hours`**; **active Facility `OWNER`/`MANAGER` rejected when not assigned `technician_id`**; **assigned tech rejected during `'REQUESTED'` & `'CANCELLATION_REQUESTED'`**; invalid/mismatched/terminal `p_repair_request_id` rejected for BOTH farmers and techs), **`SECURITY INVOKER` `guard_*` triggers vs `OWNER TO postgres` `SECURITY DEFINER` RPCs/sync triggers** (`SET LOCAL terrabyte.allow_governed_teardown = 'on'` + `(a)–(g)` GUC/`service_role`/column bypass attack checks + anonymization allowlists), `chk_correction_direction_and_scope` separating downward requests from bounded bidirectional `admin_moderate_equipment_hours` (`moderation_category`, `reason >= 15`, mandatory `evidence_reference` on `'METER_REPLACEMENT'`, anonymization parity), canonical **`equipment -> repair_facilities -> repair_requests -> child` total lock order** + stale-correction rejection, multi-repair `fn_sync_equipment_immobility()` trigger parity, `correction_id ON DELETE CASCADE` + full FK-ordered teardown in `delete_user_account()` / demo-ID-scoped `reset_demo_data()` with zero `23503` errors, Strategy B `on_auth_user_created` registration (Farmer, Technician, Pre-provisioned Admin stub, Self-signup escalation clamp, Bare insert), EN/HI/MR M1 localization parity, and zero M2 leak in `#47`.
- **TEST-15-02 (`PASS LOCAL PG17` — M2 Provisional Rules Engine, Vidarbha Calendar, Verification Anchoring & Alert Hygiene)**: `tests/phase-15-preventive-rules-and-alerts.test.mjs` (`TEST-15-02A..H`) + full workspace `npm test` (**`494 / 494`** across `28` suites on PG17 Topologies A, B & C2; `0` fail, `0` skip) + Task 2 live smoke probes verified: `M2-D1` Option `1A` (`0` pre-seeded `preventive_maintenance_rules` / `vidarbha_crop_advisories` rows, `is_active = false` default, `chk_rule_verified_before_activation` & `chk_advisory_validated_before_activation` `23514` guards), distinct `Thresher` profile via `equipment.maintenance_profile` (`'AUTO' | 'THRESHER'`, `resolve_maintenance_profile('Harvester', 'THRESHER') = 'Thresher'`, never inheriting `Harvester` rules, `equipment_type` PG enum intact), `PRE_KHARIF`/`MID_SEASON` (`Aug` peak)/`HARVEST_PRE_RABI` seasonal filtering with case-insensitive `primary_crop` matching, conservative `baseline_hours` / `baseline_established_at` initial anchor (`'EQUIPMENT_BASELINE'`, avoiding Day-1 `OVERDUE` floods on high-hour machines), `DUE_SOON`/`DUE`/`OVERDUE` transitions + notification deduplication + silent non-destructive `snoozed_until <= now()` expiration resume, **`M2-D2` (`Option 2A`) `METER_REPLACEMENT` sub-threshold `'TRACKING'` carryover (`carried_elapsed_hours`)**, date-gated `external_maintenance_logs` (created prior to `preventive_alert_states`; back-dated `< CURRENT_DATE` entries retained cleanly as `'HISTORICAL_CONFLICT_RETAINED'` without inflating `equipment.operating_hours` or resetting rules; append-only `guard_external_maintenance_logs_mutation()` + `#03` ACL), `M2-D3` (`Option 3A`) `fn_resolve_preventive_alerts_on_service_history()` leaving open preventive alerts untouched on `'BREAKDOWN'` repairs, cross-farmer RLS denial, `delete_user_account()` / `reset_demo_data()` teardown continuity, and EN/HI/MR Devanagari parity & clean Farmer UI empty states.
- **TEST-15-03 (`PASS LOCAL PG17` — M3 Curated Preventive Packages, Persisted Immobility & Immediate 1-Click Booking)**: Verified `#52` (`30` tables, `502 / 502` across `29` files).
- **TEST-15-04 (`PASS LOCAL PG17` — M4 Relational Checklists & Offline Service Worker / IndexedDB Read Cache)**: `tests/phase-15-checklists-and-sw.test.mjs` (`TEST-15-04A..04E`) + `TEST-15-01F` (`32` RLS public tables, `checklist_templates`/`repair_checklist_items` ACL, `7` `#53` routines) + full workspace `npm test` (**`506 / 506`** across `30` tracked files on PG17 Topologies A, B & C2; `0` fail, `0` skip) + Task 2 live smoke probes verified: `checklist_templates` (`is_active DEFAULT false`, `0` pre-seeded rows, `23514` verified guard), `repair_checklist_items` (`M4-D2=2A` RPC-only `42501` for `authenticated`/`anon`/`service_role`, `SELECT`-only RLS), `#36` `'REQUESTED'` pre-acceptance lock (`UNAUTHORIZED_PRE_ACCEPTANCE`), former-tech post-reassignment/unrelated-farmer isolation, idempotent `seed_repair_checklist()`, `update_repair_checklist_item()` (`40001` OCC), `add_custom_checklist_item()`, `complete_repair()` `P0001 CHECKLIST_INCOMPLETE` gate & backward-compatible checklist-less breakdown completion, `reset_demo_data()`/`delete_user_account()` teardown continuity, static `public/sw.js` exclusion of SSR auth HTML/`/api/*`/`profile_auth_secrets`/unassigned GPS, `manifest.webmanifest`, profile-partitioned IndexedDB `terrabyte-field-offline-v1` + purges on logout/demo-reset/delete/profile-switch, `Shell` offline banner + real-UUID `tb.repairs` mock cleanup (`M4-D3=3A`), EN/HI/MR Devanagari parity, and `<TechnicianChecklistPanel />` / `<FarmerChecklistSummaryCard />` integration. *(Remaining `M5–M6` test gates `TEST-15-05`..`TEST-15-06` below are PENDING.)*
- **TEST-15-05 (M5 — IndexedDB Optimistic Outbox, Idempotency & Conflict Replay)**: Simulation & live PG17 concurrency tests verifying strictly allowlisted Tech-only mutations (`UPSERT_CHECKLIST_ITEM`, `ADD_REPAIR_NOTE` only — asserting `SAVE_DIAGNOSIS_FINDINGS` / `repair_requests.assessment` edits are excluded/rejected), tightened `repair_notes` & `repair_timeline` `INSERT` RLS enforcing uniform `'REQUESTED'` / `'CANCELLATION_REQUESTED'` lock, `client_mutation_id` retry reuse (`0` duplicate notes/timeline events) vs fresh UUIDv4 on new edits after `NEEDS_REVIEW`, cross-actor/cross-repair/cross-type `DUPLICATE_MUTATION_ID_CONFLICT` rejection returning zero foreign payload, fail-closed conflict handling into `NEEDS_REVIEW` preserving drafts without transferring work across technicians on reassignment/`'REQUESTED'`/`'CANCELLATION_REQUESTED'`/`'CANCELLED'` (`D8`), unrelated batch isolation, 90-day post-terminal (`r.status_since`) bounded `LIMIT 500` cleanup inside `batch_replay_technician_mutations()` / `admin_prune_offline_receipts()` leaving permanent repair tables untouched (verifying pruned >90d terminal repairs cannot replay as `'APPLIED'`), online/focus/manual sync fallbacks, honest `Shell` offline banner ([`src/components/tb.tsx`](../src/components/tb.tsx#L429-L433)), and complete cache/outbox wipe on `signOut()`, Demo Reset, AND browser post-`deleteUserAccount()` completion.
- **TEST-15-06 (M6 — Environment Reconciliation & Release Migration Verification)**: Clean build (`npm run build:staging` & `npm run build:production`), `npm test` (0 skipped/0 failed), lint, full `46+` migration replay on clean PG17 AND inferred Phase 12 drift-clone PG17 (`20261106153000` -> Batch A Ph13/14 -> Batch B Ph15), **dynamic `33`-table RLS query** (`pg_tables`/`pg_policies`, noting 10-table limit of `check_table_rls()`), verified staging `pg_dump` backup + read-only live `schema_migrations` inspection + recovery plan + `ADR-009` staging rollout approval, and single cumulative staging rollout verification across Farmer, Technician, Service Centre, and Admin portals (keeping `M2-QA-01..04` tracked for Phase 17 and Production `hwdrypkvszwrcraujctw` untouched).

### Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Gate
*(Proposed under `ADR-009` — Pending Project Owner Approval; non-numbered gate strictly separate from Phase 17, between Phase 15 and Phase 16 — NOT Phase 17A; shares **one cumulative staging rollout** with Phase 15 M6)*:
- **GATE-S1-01 (Pre-Migration Safety Prerequisites, Single Cumulative Rollout & Post-Migration Invariants)**:
  - **Backup Verification**: Take a manual logical `pg_dump` backup of staging `ubqgvhcfmrvnmrbllcom` and verify it is non-empty, valid, restorable, and paired with baseline row counts.
  - **Live Ledger & Migration Compatibility Inspection**: Run read-only inspection of live `ubqgvhcfmrvnmrbllcom` `supabase_migrations.schema_migrations` (verifying inferred Phase 12 baseline), constraints, existing rows, and staging demo bindings (`20261106153000`) *before* executing Batch A/B.
  - **Recovery Plan**: Prepare and validate a restore-from-dump + reverse-DDL contingency plan *prior* to applying DDL.
  - **Decoupled Apply & Post-Migration Phase 13/14/15 Invariant Verification**: Apply Batch A (`Phase 13 + Phase 14` catch-up) and Batch B (`Phase 15`) migrations cleanly *before* deploying `build:staging`; run `NOTIFY pgrst, 'reload schema'`, execute **dynamic `pg_catalog.pg_tables` / `pg_policies` RLS check across all `32` public tables** (alongside Phase 13 `repair_facilities`, `facility_memberships`, KYC admin locks, `technician_reviews`, Phase 14 `facility_bay_reservations`, `is_immobile`, `RCP-TB-*`, `repair_assignment_history`, DAC & OCC, and Phase 15 Option A/custody separation invariants) immediately on staging.
- **GATE-S1-02 (Controlled Seeding & App Exposure)**: `npm run build:staging` deployed; synthetic fixtures populate Farmer, Technician, Workshop Owner/Manager, and Service Centre Admin queues (respecting Phase 14 `M2-QA-01..04` ledger isolation).
- **GATE-S1-03 (Multi-Portal Functional Coverage & Screenshots)**: Every interactive route verified live across **Farmer (`/farmer/*`)**, **Technician (`/technician/*`)**, **Service Centre / Admin (`/admin/*`, `/service-centre` redirect)**, and **Public Entry (`/`, `/login`, `/register/*`)** — covering navigation, forms, dialogs, tables, loading/empty states, `PrototypeStatusCard` factual updates, and desktop + mobile screenshots.
- **GATE-S1-04 (Pre-Redesign Bug Triage & Production Isolation)**: Functional defects resolved and re-verified on staging before exiting S1; pure visual/UX/IA items logged to Phase 16 backlog. Production (`hwdrypkvszwrcraujctw`) remains completely untouched and strictly exclusive to Phase 17.

### Phase 16: Complete UI/UX Redesign, Interactive Polish & Responsive Localisation
- **TEST-16-01 (Design System & Color Contrast Compliance)**: Automated accessibility contrast verification satisfying WCAG 2.1 AA across light/outdoor theme tokens.
- **TEST-16-02 (Mobile Viewport & Overflow Invariants)**: Layout verification ensuring zero horizontal scrolling or clipping at `320px`, `375px`, `768px`, `1024px`, and `1440px` across Farmer, Technician, and Admin routes.
- **TEST-16-03 (Touch Target Sizing $\ge 44\text{px}$)**: DOM inspection verifying all interactive buttons, action chips, and form controls meet minimum $44\text{px} \times 44\text{px}$ tap target bounds.
- **TEST-16-04 (Devanagari Font Rendering & Text Expansion Resilience)**: Visual checks ensuring Hindi and Marathi strings avoid clipping or collision under 20%–40% expansion.
- **TEST-16-05 (UI State Fidelity & Security Preservation)**: Verification that redesigned screens preserve Phase 14/15 RLS/DAC/state-machine boundaries, hide internal depot costs/unassigned GPS, and render contextual skeletons/empty states/error boundaries.
- **TEST-16-06 (Public Homepage Redesign UI & Trilingual Parity)**: Contract test verifying redesigned public homepage (`/`) achieves 100% EN/HI/MR dictionary key parity with accessible language switching after visual redesign completion.

---

## 5. Phase 17: Master QA, Independent Security Audit & Exclusive Production Release Gate

Phase 17 consolidates final release verification, Phase 14's deferred staging QA items, the proposed 13-point Independent Final Security Audit (`ADR-010` — Pending Project Owner Approval), and exclusive governed production cutover (`hwdrypkvszwrcraujctw`) into a single release phase.

### 5.1 Workstream A: Multi-Role End-to-End Regression & Deferred Phase 14 QA (`M2-QA-01..04`)
1. **Scenario 1 (Standard Doorstep Lifecycle)**: Farmer intake $\rightarrow$ Gemini fail-closed visual diagnostics $\rightarrow$ Workshop-origin OSRM matching $\rightarrow$ Tech accepts $\rightarrow$ Quote v1/v2 approved $\rightarrow$ Parts requisition/handoff & `WAITING_FOR_PARTS` $\rightarrow$ Load test sign-off $\rightarrow$ `service_history` (`INV-TB-*`) $\rightarrow$ Verified review.
2. **Scenario 2 (Immobile Machine Emergency)**: `is_immobile = true` blocks drop-off at UI and DB triggers; urgent field dispatch completes.
3. **Scenario 3 (Workshop Drop-Off Lifecycle)**: Approved workshop $\rightarrow$ capacity check & reservation $\rightarrow$ `RCP-TB-YYYYMMDD-XXXX` check-in receipt $\rightarrow$ completion & offline clearance $\rightarrow$ handover & collection release.
4. **Scenario 4 (Governed Cancellation & M5 Reassignment)**: Cancellation hold + admin approval/decline + OCC-guarded `admin_dispatch_technician` reassignment & prior technician revocation.
5. **Scenario 5 (Preventive Maintenance & Offline Sync)**: Operating-hour triggers, Vidarbha advisory alerts, 1-click preventive booking, offline checklist queueing, idempotent replay & conflict resolution.
6. **Phase 14 Deferred QA Register Execution**:
   - [ ] `Deferred M2-QA-01`: Live staging farmer candidate routing & Option C ranking.
   - [ ] `Deferred M2-QA-02`: Live staging technician route estimate & rural traffic disclaimer.
   - [ ] `Deferred M2-QA-03`: Live OSRM outage simulation via DevTools network blocking.
   - [ ] `Deferred M2-QA-04`: Staging (*Santosh Kale*, `tech.staging@terrabyte.app`) vs local (*Ramesh Kumar*, `tech.nagpur@terrabyte.demo`) identity reconciliation.

### 5.2 Workstream B: Proposed Independent Final Security, Privacy & Offline Audit (`ADR-010` — Pending Approval; 13 Mandatory Checks)
- [ ] **SEC-17-01 (Complete Table RLS Coverage)**: 100% of public tables (**`33` expected total post-M5**: `23` baseline tables + `9` implemented Phase 15 M1–M4 tables + `1` M5 `offline_mutation_receipts`) verified dynamically via `pg_tables`/`pg_policies` for restrictive RLS.
- [ ] **SEC-17-02 (Legacy & New `SECURITY DEFINER` Hardening — Forward Migrations Only)**: Every RPC audited for strict `SET search_path = ''`, explicit `REVOKE ALL`/`GRANT EXECUTE`, `current_profile_id()`, and `current_user_role()`. **Any hardening of historical `SECURITY DEFINER` functions already applied in migration history (e.g., `20261103120000_phase11_visual_defect_diagnostics.sql` `public, pg_temp`) must be applied strictly through new forward migrations, never by rewriting already-applied migration history.**
- [ ] **SEC-17-03 (Cross-Role & Cross-User Isolation)**: Farmer-to-farmer, unassigned technician, former technician post-reassignment (`quotes`, `quote_items`, `service_centre_part_requests`, `repair_requests`), workshop `OWNER` vs `MANAGER` vs `TECHNICIAN`, and zero admin read access to `profile_auth_secrets`.
- [ ] **SEC-17-04 (Auth & Session Security)**: Native Supabase Auth profile decoupling (`profiles.id != auth.uid()`), zero Clerk remnants, clean session expiry, and complete in-memory/query cache reset across switches.
- [ ] **SEC-17-05 (Input Validation & SQL Injection Checks)**: Zod validation on Nitro API routes (`/api/assess-visual-defect`, `/api/route-estimate`, etc.) and parameterized SQL/RPC bounds rejection.
- [ ] **SEC-17-06 (DAC Privilege Escalation Blocks)**: Direct client writes rejected on protected columns (`role`, `is_verified`, `kyc_verified`, `drop_off_approved`, `technician_id`).
- [ ] **SEC-17-07 (Sensitive Data Quarantines)**: Exact GPS gated to assigned technician/admin only; wholesale depot inventory/costs hidden from farmers; zero Aadhaar uploads or full numbers stored.
- [ ] **SEC-17-08 (Database Integrity & Concurrency Stress)**: Concurrent `FOR UPDATE` locks and OCC tokens tested across bay reservations, parts handoffs, quote versions, and technician dispatches.
- [ ] **SEC-17-09 (Offline Cache & IndexedDB Privacy)**: Verify `profile_id`-scoped cache partitioning, zero auth/secret or unassigned GPS persistence, and total wipe on logout/user switch/`reset_demo_data()`.
- [ ] **SEC-17-10 (Idempotent Replay & Conflict Handling)**: Verify `client_mutation_id` duplicate suppression and fail-closed rejection on reassigned/cancelled repairs.
- [ ] **SEC-17-11 (API & Environment Secret Checks)**: Compiled bundle scan confirms zero `VITE_` leakage of server secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_MAPS_SERVER_KEY`, `CRON_SECRET`); timing-safe `/api/health` verified.
- [ ] **SEC-17-12 (Supabase Storage Bucket Policies)**: Signed/private bucket RLS policies and $\le 4\text{ MB}$ MIME-validated media caps verified.
- [ ] **SEC-17-13 (Staging/Demo Hygiene & Free-Tier Scrub)**: Verify production DDL routines contain zero hardcoded demo UUIDs/emails (`20261106153000` excluded/rewritten) and `$0.00` free-tier compliance holds.

### 5.3 Workstream C: Performance & Build Verification *(Provisional Targets Pending Baseline)*
- [ ] **Provisional Build Targets**: Clean `npm run build:production` completes within **provisional targets of $< 2.0\text{s}$ SSR / $< 10.0\text{s}$ total clean build** (informed by Phase 14 closure's recorded Vite 8 + Nitro `1.32s SSR / 3.35s–3.42s client` run) **until repeatable clean-environment baseline measurements establish final release gates**, with zero TypeScript errors and zero bundle warnings.
- [ ] 100% of automated tests passing (`npm test`, 0 failed, 0 skipped).
- [ ] Real-browser multi-portal pass confirms zero unhandled promise rejections, zero React hydration errors, and zero console errors across all routes.

### 5.4 Workstream D: Exclusive Governed Production Database Migration (`hwdrypkvszwrcraujctw`)
- [ ] **Pre-Migration Integrity (`$0.00` Free-Tier Invariant)**:
  - Full manual logical SQL backup (`pg_dump`) executed locally and verified restorable strictly prior to any production schema changes.
  - Safe column whitelist & `PGRST202` schema cache reload resilience verified.
  - Production ledger remains **unverified** until formal cutover window; direct queries to production prohibited during development/staging phases.
- [ ] **Authoritative Production Migration Inventory Classification**:
  - *Existing Authored Forward Migrations Pending Production Cutover (`46` files cumulative on disk)*:
    1. Phases 1–10 baseline (`20260930*` – `20261101*` as needed against pre-cutover diff check).
    2. Phase 11 diagnostics (`20261103120000_phase11_visual_defect_diagnostics.sql` — uses `repair_requests.assessment` JSONB, *not* a separate diagnostics table; never edit this applied file in-place—deliver any `search_path` hardening strictly via a new forward migration if flagged by SEC-17-02).
    3. Security/Parts/RPC forward migrations (`20261104100000` through `20261104130000`).
    4. **[STAGING-ONLY — EXCLUDE/REWRITE]** `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` *(paired staging demo accounts/UUIDs — must NOT be applied verbatim to production)*.
    5. Phase 13 foundations (`20261106160000_phase13_database_foundations.sql`).
    6. Phase 14 M1–M5 (`20261108100000`, `20261108180000`, `20261108210000`, `20261108220000`, `20261108223000`, `20261109000000`).
  - *Phase 15 Migrations (`#47`–`#52` Verified Locally; Pending Staging/Prod Gate) & Remaining Future Migrations*:
    - [ ] `#47`–`#50` (`20261110000000`..`20261111000000`), `#51` (`20261111120000_phase15_m2_preventive_intelligence.sql`), & `#52` (`20261111180000_phase15_m3_preventive_packages.sql`) *(Phase 15 M1, M2 & M3 — implemented & verified locally on PG17 Topologies A, B & C2; hosted `auth.users` trigger ownership gate checked prior to Staging/Prod apply)*.
    - Additional future M4–M5 checklist/offline migrations & M6 Staging catch-up (`M4–M6` pending).
    - Optional Phase 17 forward security-audit remediation migration (if required by Workstream B; never modifying historical applied migrations).
- [ ] **Post-Migration Verification Smoke Suite (`scripts/production-smoke-test.mjs`)**:
  - GoTrue authentication, profile resolution, RLS boundary checks, Gemini AI diagnostics readiness, OSRM health probe, and preventive/offline endpoints.
- [ ] **Free-Tier Rollback & Contingency Procedures**:
  - Pre-tested manual reverse DDL rollback scripts authored for each applied production migration.
  - Pre-migration local `pg_dump` snapshot retained locally (zero reliance on paid PITR add-ons).

---

*Testing document updated: 2026-11-25 — Recorded Phase 15 Milestones M1, M2 & M3 Completion (`#47`–`#52`, `52` cumulative migrations, `502 / 502` tests across `29` tracked files verified on PG17 Topologies A, B & C2, `30/30` public table RLS, `build:staging` & `build:production` pass; `M2-D1..D3`, `M3-D1=1A`, `M3-D2=2A`, `M3-D3=3A`; `BLK-B04` deferred to M6/Phase 17, `M4–M6` Pending, `ADR-009` & `ADR-010` Pending Approval, Phase 17 Exclusive Prod Release)*