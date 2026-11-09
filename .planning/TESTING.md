# TerraByte — Testing Strategy & Verification Matrix

## 1. Testing Philosophy & Continuous Quality Assurance

TerraByte adheres to a strict test-driven development and continuous backpressure model:
- **Zero Test Cheating**: Existing test suites and assertions are never deleted, commented out, or weakened to force a passing build. Application code must be genuinely corrected.
- **Two-Layer Continuous Security & Verification *(Proposed Governance `ADR-009` / `ADR-010` — Pending Project Owner Approval)***: Existing Phase 1–14 continuous security testing (RLS, DAC, `SET search_path = ''`, `current_profile_id()`, negative cross-role tests) continues on every milestone (Layer 1). Proposed **ADR-009** (`Checkpoint S1` strictly before Phase 16) and **ADR-010** (formalizing Layer 1 per-milestone offline/security gates + Layer 2 dedicated 13-point Independent Final Security Audit in **Phase 17**, alongside `Deferred M2-QA-01..04` and exclusive production cutover `hwdrypkvszwrcraujctw`) remain **Proposed / Pending Project Owner Approval**.
- **Empirically Verified Baseline**: Test results recorded as current must reflect live executed commands documented at the referenced baseline; no commands were executed during this docs-only pass.

---

## 2. Documented Closure Baseline (Phase 14 Closure on `2026-11-09`)

> [!NOTE]
> The metrics below were verified via live command execution at **Phase 14 closure (`2026-11-09`)** against local PostgreSQL 17 (`127.0.0.1:54332`) prior to branching `phase-15` @ `09fd6ce`. **No test suite or build commands were executed during this Phase 15 roadmap/governance documentation pass.**

- **Automated Test Suite (`npm test` -> `node --test tests/*.test.mjs`)**:
  - Documented Result at Closure: **430 passing test assertions (0 failed, 0 skipped, ~2.75s–2.82s)** across **25 tracked `.test.mjs` files on disk** *(Note: Phase 14 closure prose listed 24 suite names by omitting `tests/phase-13-quote-lifecycle.test.mjs`, whereas `npm test` runs all 25 tracked files)*.
  - Phase 14 Dedicated Suites Authoritative Breakdown (`PHASE14_FINAL_CLOSURE_AUDIT.md`): **131 passing units** across 7 `tests/phase-14*.test.mjs` files (`33 + 7 + 22 + 21 + 18 + 15 + 15`).
- **Production Bundle & Build Time (`npm run build:production`)**:
  - Empirical Closure Measurement: **1.32s SSR / 3.35s–3.42s client build** (TanStack Start + Vite 8.1.5 + Nitro `vercel` serverless preset, 0 errors, 0 warnings).
- **Historical Staging & Acceptance Suites (Phases 11–12 on `ubqgvhcfmrvnmrbllcom`)**:
  - `scratch/phase-11/run_real_image_acceptance.mjs`: **18/18 PASS**
  - `scratch/phase-11/run_phase11_acceptance.mjs`: **24/24 PASS**
  - `scratch/phase-12/test_responsive_viewports.mjs`: **15/15 PASS** (320px–1440px across EN, HI, MR)
  - Phase 14 Staging Read-Only QA Audit (`2026-11-08`): Three live checks **BLOCKED** by zero active staging repairs; `Deferred M2-QA-01` through `M2-QA-04` retained actively for **Phase 17**.

### Tracked Test Suites Inventory (25 `.test.mjs` Files on Disk)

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
| `tests/phase-14-m5-dispatch.test.mjs` | Phase 14 M5: live PG17 manual dispatch, OCC lock, mandatory reason, former tech revocation | **15 units passing** (`Ph 14 Closure`) |
| `tests/phase-14-routing-and-matching.test.mjs` | Phase 14 M2: workshop-origin OSRM, Option C ranking, zero Haversine ban, outage fallback | **15 passing** (`Ph 14 Closure`) |

*(Total documented passing workspace assertions at Phase 14 closure: **430 / 430** across all 25 tracked files).*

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

### Phase 15: Preventive Maintenance Intelligence & Offline Field Reliability *(Proposed Milestones — Pending Decision Sign-Off)*
Every test gate below requires unresolved product decisions (`DECISIONS.md` `#27–#35`) to be approved before final SQL/runtime code is authored:
- **TEST-15-01 (M1 — Operating-Hour Ledger & Interval Validation)**: Live PostgreSQL tests verifying approved ownership rules (`#27`), valid hour increment/typo rules, RLS preventing cross-farmer tampering, and interval calculation against approved cadence (`#28`).
- **TEST-15-02 (M2 — Vidarbha Crop Calendar, Preventive Engine & Alerts)**: Rules engine suite testing reconciled regional seasonal windows & equipment taxonomy (`#29`), alert lead-time/dismissal logic (`#30`), and bounded notification deduplication without spamming.
- **TEST-15-03 (M3 — Preventive Packages & 1-Click Booking Invariants)**: Integration tests confirming approved package quoting/ownership rules (`#31`), Phase 14 `DOORSTEP`/`WORKSHOP_DROPOFF` bay capacity guards, and trilingual Farmer UI parity (`#34`).
- **TEST-15-04 (M4 — Checklists & Offline Service Worker Read Cache Isolation)**: Negative & shared-device security tests proving active job cards/checklists remain readable offline without exposing auth secrets (`profile_auth_secrets`) or unassigned GPS, and confirming SW/IndexedDB cache keys wipe cleanly on logout, user switch, or `reset_demo_data()`.
- **TEST-15-05 (M5 — IndexedDB Optimistic Outbox, Idempotency & Conflict Replay)**: Simulation & DB tests proving unique `client_mutation_id` idempotent replay causes zero duplicate actions, `Shell` offline banner accuracy (`src/components/tb.tsx#L429-L433`), and fail-closed rejection into conflict review when a queued update hits an M5 reassigned or `CANCELLATION_REQUESTED`/`CANCELLED` repair (`#33`).

### Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Gate
*(Proposed under `ADR-009` — Pending Project Owner Approval; non-numbered gate strictly separate from Phase 17, between Phase 15 and Phase 16 — NOT Phase 17A)*:
- **GATE-S1-01 (Pre-Migration Safety Prerequisites, Decoupled Migration & Post-Migration Invariants)**:
  - **Backup Verification**: Take a manual logical `pg_dump` backup of staging `ubqgvhcfmrvnmrbllcom` and verify it is non-empty, valid, restorable, and paired with baseline row counts.
  - **Migration Compatibility Inspection**: Inspect live `ubqgvhcfmrvnmrbllcom` migration ledger, constraints, existing rows, and staging demo bindings (`20261106153000`) *before* executing Batch A/B.
  - **Recovery Plan**: Prepare and validate a restore-from-dump + reverse-DDL contingency plan *prior* to applying DDL.
  - **Decoupled Apply & Post-Migration Phase 13/14 Invariant Verification**: Apply Batch A (`Phase 13 + Phase 14` catch-up) and Batch B (`Phase 15`) migrations cleanly *before* deploying `build:staging`; run `NOTIFY pgrst, 'reload schema'`, `check_table_rls()`, and verify Phase 13 (`repair_facilities`, `facility_memberships`, KYC admin locks, `technician_reviews`) and Phase 14 (`facility_bay_reservations`, `is_immobile`, `RCP-TB-*`, `repair_assignment_history`, DAC & OCC) invariants immediately on staging.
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
- [ ] **SEC-17-01 (Complete Table RLS Coverage)**: 100% of public tables (`23` baseline tables + approved Phase 15 tables) protected by restrictive RLS policies.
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
  - *Future Migrations to Be Authored & Verified in Phase 15 / Gate S1 / Phase 17*:
    - Approved Phase 15 preventive maintenance & offline sync migrations (no speculative filenames prior to design).
    - Optional Phase 17 forward security-audit remediation migration (if required by Workstream B; never modifying historical applied migrations).
- [ ] **Post-Migration Verification Smoke Suite (`scripts/production-smoke-test.mjs`)**:
  - GoTrue authentication, profile resolution, RLS boundary checks, Gemini AI diagnostics readiness, OSRM health probe, and preventive/offline endpoints.
- [ ] **Free-Tier Rollback & Contingency Procedures**:
  - Pre-tested manual reverse DDL rollback scripts authored for each applied production migration.
  - Pre-migration local `pg_dump` snapshot retained locally (zero reliance on paid PITR add-ons).

---

*Testing document updated: 2026-11-09 — Reconciled with Phase 14 Closure (`430` documented closure tests / `25` suites on `phase-15` @ `09fd6ce`; not rerun in docs pass), Proposed `ADR-009` / `ADR-010` Pending Project Owner Approval, Checkpoint S1 Safety Prerequisites & Phase 17 Exclusive Prod Release*