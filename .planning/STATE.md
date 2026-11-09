# TerraByte — Master Project State

## 1. Project Reference & System Overview

- **Project**: TerraByte — Agricultural Equipment Repair Coordination Ecosystem
- **Anchor Region**: Nagpur District & Vidarbha Agrarian Heartland, Maharashtra (Katol, Saoner, Umred, Hingna)
- **Core Mission**: Dramatically compress the time between agricultural machinery breakdown and getting back to work in the field.
- **Technology Stack**: React 19 SPA + TanStack Start / Router + Vite 8 + Nitro (`vercel` preset) + Supabase (Auth, PostgreSQL 17, Storage, Realtime) + Google Gemini API (Visual Diagnostics).
- **Free-Tier Constraint**: 100% Free-Tier compatible ($0.00 spend). Zero paid fallback services, zero automatic billing upgrades, and zero unexpected charges.

---

## 2. Current Position & Milestone Status

- **Current Phase**: **Phase 15 — Preventive Maintenance Intelligence & Offline Field Reliability (DISCOVERY COMPLETE — IMPLEMENTATION NOT STARTED; PENDING UNRESOLVED PRODUCT DECISIONS & PLAN APPROVAL)**
- **Last Completed Phase**: **Phase 14 — Smart Dispatch & Emergency Response (CLOSED WITH DEFERRED ITEMS — Milestones 1–5 Signed Off; 4 QA Checks Deferred to Phase 17 Staging QA)**
- **Branch**: `phase-15` (Branched from pushed `phase-14` closure @ HEAD `09fd6ce`; strictly additive Git history; commits & pushes managed manually via GitHub Desktop)
- **Status Summary**:
  - Phases 1–10: **COMPLETED & VERIFIED**
  - Phase A (Auth Recovery): **COMPLETED & VERIFIED** — Resolved all 18 `get_session_profile` call sites across 14 modules with safe column fallback (`profiles.id, role, full_name, phone, village`), zero DB modifications, and verified mock client recovery.
  - Phase 11 (Visual Diagnostics): **COMPLETED & VERIFIED ON STAGING** — Dedicated Supabase staging (`ubqgvhcfmrvnmrbllcom`), `repair_requests.assessment->visualDiagnostics` JSONB state, interactive `DefectAnnotationCanvas`, multi-portal `VisualDefectDiagnosticViewer`, fail-closed consent opt-in, fail-open breakdown submission, live catalogue tractor compatibility matching, and staff force rescan lifecycle verified end-to-end. Production (`hwdrypkvszwrcraujctw`) strictly air-gapped and untouched.
  - Phase 12 (Multilingual Experience): **COMPLETED & VERIFIED ON STAGING** — Trilingual Farmer Portal (English, Hindi, Marathi), Noto Sans Devanagari typography, compact top-nav segmented selector (`EN` / `हिं` / `म`), canonical Groq Whisper Large V3 voice transcription preservation, responsive 320px–1440px overflow immunity, and verified staging Reset Demo RPC paired authorization (`20261106153000`, staging-only).
  - Phase 13: **COMPLETED — LOCAL INTEGRATION VERIFIED; PENDING REMOTE STAGING GATE (ALL MILESTONES 1–6 COMPLETE)** (Technician Trust, Shared Workshops, Verified Reviews & Digital Handover: M1 `20261106160000_phase13_database_foundations.sql` committed `80537c6`, M2 Shared Workshop Governance `e0aeaa0`, M3 Physical KYC `45121f5`, M4 Verified Reviews `5483fd8` / `bbdff3c`, M5 Digital Handover `f3865a1`, M6 Integration QA. Remote staging `ubqgvhcfmrvnmrbllcom` migration queued for **Checkpoint S1 Batch A**).
  - Phase 14: **CLOSED WITH DEFERRED ITEMS (ALL MILESTONES 1–5 FORMALLY SIGNED OFF BY USER)**
    - **Milestone 1 (Database Foundation & Domain Invariants)**: Formally approved and signed off (22 live PostgreSQL integration tests pass, sequence `drop_off_receipt_seq`, table `facility_bay_reservations`, 6 `SECURITY DEFINER` RPCs with search path hardening, server-side transactional FIFO priority queue).
    - **Milestone 2 (Workshop-Origin OSRM Routing & Matching Integration)**: **FORMALLY SIGNED OFF BY USER APPROVAL** (15/15 tests in `tests/phase-14-routing-and-matching.test.mjs`, 21/21 in `tests/route-estimate.test.mjs`). Implements Option C Qualification-First Ranking (Brand 40, Skill 30, Availability 20; max 90; proximity 0), registered workshop origin (`primary_facility_id` -> `repair_facilities`), `NO_COORDINATES` zero-fetch gate, `OUTAGE` graceful non-disqualification, strict zero Haversine ban, Extended Travel (> 50 km) tag, mandatory rural traffic disclaimer, and deterministic 6-tier tie-breaking.
    - **M2 Live Read-Only Staging Manual QA Execution (2026-11-08)**: Staging auth succeeded (`ubqgvhcfmrvnmrbllcom.supabase.co`). All three live checks were BLOCKED due to zero active staging repair/job data. All four follow-up checks (`Deferred M2-QA-01` through `M2-QA-04`) remain **active and formally deferred to Phase 17 Staging QA** in `docs/audits/phase-14/PHASE14_MILESTONE2_MANUAL_TESTING_CHECKLIST.md` and `docs/audits/phase-14/PHASE14_FINAL_CLOSURE_AUDIT.md`, and must NOT be silently closed.
    - **Milestone 3 (Farmer Intake Wizard Dual Delivery & Immobile Machinery Lock)**: **FORMALLY SIGNED OFF BY USER APPROVAL** (Dual delivery selection, immobile machinery lock to `DOORSTEP`, 6-scenario forged submission database attack guards in `20261108180000_phase14_m3_strict_dropoff_integrity.sql`, 7/7 intake tests, 21/21 live DB test units [20 attack scenarios + 1 suite] in `tests/phase-14-m3-live-db.test.mjs`, 100% trilingual dictionary parity across 270 keys).
    - **Milestone 4 (Workshop Drop-Off Lifecycle, Check-in Receipt & Bay Occupancy)**: **FORMALLY SIGNED OFF BY USER APPROVAL** (`src/lib/services/facility-capacity.ts`, custody receipt `RCP-TB-YYYYMMDD-XXXX`, check-in/extension/rerouting/release dialogs, `/admin/facilities` desk, 18/18 live PostgreSQL tests in `tests/phase-14-m4-dropoff-lifecycle.test.mjs`; max reservation extension duration cap explicitly deferred per user direction).
    - **Milestone 5 (Manual Technician Dispatch & Reassignment)**: **FORMALLY SIGNED OFF BY USER APPROVAL** (`20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql`, `repair_assignment_history`, DAC revoking direct `technician_id` updates, OCC-guarded `admin_dispatch_technician`, `farmer_request_technician`, `get_repair_assignment_history`, hardened RLS on `quotes`/`quote_items`/`service_centre_part_requests`, `ManualDispatchDialog` and `AssignmentHistoryCard` on `/admin/repair/$id`, 15/15 live PostgreSQL tests in `tests/phase-14-m5-dispatch.test.mjs`, 131 Phase 14 tests / 430 documented closure tests passed at closure).
    - **Remote Staging Schema Catch-Up Reality**: Staging (`ubqgvhcfmrvnmrbllcom`) still holds Phase 12 (`20261106153000`); Phase 13 (`20261106160000`) and Phase 14 (`6` files `20261108*`–`20261109000000`) are verified locally on PG17 (`127.0.0.1:54332`) and queued for decoupled staging catch-up under proposed **Checkpoint S1**.
  - **Phase 15 (Preventive Maintenance Intelligence & Offline Field Reliability)**: **DISCOVERY COMPLETE — NOT STARTED** (5 proposed milestones identified; blocked on resolving 9 open product decisions in [`.planning/DECISIONS.md`](DECISIONS.md) `#27–#35` & formal plan approval).
  - **Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Checkpoint**: **PROPOSED (`ADR-009` — Pending Project Owner Approval)** *(Strictly separate from Phase 17 and NOT numbered `Phase 17A` — separates staging DB migrations on `ubqgvhcfmrvnmrbllcom` [Batch A Phase 13+14 catch-up -> Batch B Phase 15] under mandatory backup verification, migration compatibility inspection, prepared recovery plan & post-migration Phase 13/14 invariant verification from `build:staging` preview deploy, controlled fixtures seeding, multi-portal functional audit & baseline screenshots before Phase 16 redesign; Production untouched)*.
  - **Phase 16 (Complete UI/UX Redesign, Interactive Polish & Responsive Localisation)**: **PROPOSED SEQUENCE (`ADR-009`) / PLANNED** *(Depends on Phase 15 + Gate S1 completion; redesigns Farmer, Technician, Service Centre / Admin `/admin/*` & `/` Homepage [then EN/HI/MR localizes `/`], zero backend feature sprawl)*.
  - **Phase 17 (Master QA, Independent Security Audit & Exclusive Production Release)**: **PLANNED** *(Master regression, `M2-QA-01..04`, proposed 13-point Independent Final Security Audit [`ADR-010`, Pending Project Owner Approval] with forward-migration-only legacy RPC hardening, **provisional** build/perf targets `< 2.0s` SSR / `< 10.0s` full clean build pending repeatable baseline measurements, and exclusive governed production cutover `hwdrypkvszwrcraujctw`)*.
  - **Post-Hackathon**: **DEFERRED** (Payments, WhatsApp bot, OEM telematics, FPO networks, towing/flatbed recovery, external ERP inventory)

```text
Progress: [████████████████░░░░] Phase 14 Closed (w/ Deferred M2-QA-01..04) -> Phase 15 Discovery Complete -> Gate S1 -> Phase 16 -> Phase 17
```

---

## 3. Documented Empirical Test & Build Health (Phase 14 Closure Baseline)

> [!NOTE]
> The figures below reflect live execution verified on **2026-11-09** at Phase 14 closure (prior to branching `phase-15` @ `09fd6ce`). **Zero application source, migration, database, test, or build commands were run during this documentation and governance revision pass.**

- **Automated Test Suite (`npm test` -> `node --test tests/*.test.mjs`)**:
  - Documented Passing Tests at Closure: **430 / 430** (0 failures, 0 skipped, 0 cancelled; ~2.75s–2.82s)
  - Tracked Test Suites on Disk: **25 files in `tests/*.test.mjs`** (`auth-production-compatibility`, `cleanup-verification`, `diagnostics-contract`, `i18n-dictionary-parity`, `parts-desk`, `parts-matching`, `profile-security-architecture`, `route-estimate`, `visual-defect-frontend`, `phase-13-db-invariants`, `phase-13-workshop-management`, `phase-13-demo-remediation`, `phase-13-kyc-and-skills`, `phase-13-reviews-and-ratings`, `phase-13-auth-review-security`, `phase-13-quote-lifecycle`, `phase-13-handover-and-collection`, `phase-13-milestone6-integration-e2e`, `phase-14-db-invariants`, `phase-14-live-postgres`, `phase-14-routing-and-matching`, `phase-14-intake-and-immobile`, `phase-14-m3-live-db`, `phase-14-m4-dropoff-lifecycle`, `phase-14-m5-dispatch`) *(Note: Phase 14 closure prose listed 24 suite names by omitting `phase-13-quote-lifecycle`, whereas `package.json` runs all 25 tracked files)*.
- **Real-Image Acceptance Suite (`scratch/phase-11/run_real_image_acceptance.mjs`)**:
  - Live Tests: **18/18 PASS** (Genuine tractor engine bay photograph, CC BY 4.0, zero PII, 2.84 MB, farmer consent, live `gemini-3.5-flash-lite` 4324ms, zero defect hallucination, non-authoritative zero spurious parts commitment, multi-portal queries, 30s cooldown enforcement, staff force rescan, audit history archival)
- **Staging & Gemini Acceptance Suite (`scratch/phase-11/run_phase11_acceptance.mjs`)**:
  - Live Tests: **24/24 PASS** (GoTrue auth sessions, fail-closed consent, concurrency locks, live `gemini-3.5-flash-lite` multimodal response, catalogue compatibility filtering, technician force rescan, admin corruption recovery)
- **Phase 12 Responsive Viewport Suite (`scratch/phase-12/test_responsive_viewports.mjs`)**:
  - Viewports: **15/15 PASS** (320x568, 375x667, 768x1024, 1024x768, 1440x900 across English, Hindi, and Marathi with 0px horizontal scroll overflow)
- **Production Build (`npm run build:production`)**:
  - Status: **SUCCESS** at Phase 14 closure (Vite 8.1.5 + Nitro `vercel` serverless preset, `1.32s SSR / 3.35s–3.42s client build`, 0 errors, 0 warnings; Output Target: `.vercel/output`)

---

## 4. Phase-by-Phase Roadmap Status (Phases 1–17 + Gate S1)

| Phase | Milestone Name | Status | Verified Deliverables / Primary Evidence |
| :---: | :--- | :---: | :--- |
| **Phase 1** | Codebase Cleanup & Baseline Reset | **COMPLETED** | TanStack Start v1 + React 19 clean baseline, Vite 8 bundler, zero framework sprawl. |
| **Phase 2** | Domain Database & Security Hardening | **COMPLETED** | PostgreSQL 17 relational schema, 11 core tables, RLS policies, update triggers. |
| **Phase 3** | Core Repair & Quotation Workflows | **COMPLETED** | 2-min breakdown intake, preliminary triage rules, itemized quotes, mandatory farmer approval. |
| **Phase 4** | Operations & Notifications | **COMPLETED** | Service Centre dispatch board, role-specific notification queues, real-time toast alerts. |
| **Phase 5** | Product Polish, Demo Reset & Completion | **COMPLETED** | Subphases 5.1–5.6: Account deletion (`delete_user_account`), dual-key demo reset (`reset_demo_data`), ticket chat (`repair_messages`), quote revision diffing, service history auto-commit (`INV-TB-xxxx`). |
| **Phase 6** | Production Readiness & UI Hardening | **COMPLETED** | Component error boundaries (`<ComponentErrorBoundary />`), photo lightbox modal, SEO metadata (`27a1e69`). |
| **Phase 7** | Realtime Synchronization & OCC | **COMPLETED** | Debounced 300ms event coalescing on Supabase `postgres_changes`, Optimistic Concurrency Control guards (`91b7c83`). |
| **Phase 8** | Route Logistics (OSRM) & Health | **COMPLETED** | In-app OSRM driving distance/ETA (`/api/route-estimate`), village/tahsil intake, timing-safe Bearer health check (`/api/health`). |
| **Phase 9** | Spare-Parts Logistics & Sourcing | **COMPLETED** | Subphases 9.1–9.4: Central Nagpur Depot catalog (`service_centre_parts`), pickup requisitions, atomic stock decrement with row locking, movement audit ledger, sourcing ETAs (`parts_hold`), verified at closure across 105 tests. |
| **Phase 10** | Profile Security Separation | **COMPLETED** | Decoupled `public.profiles` from auth IDs, segregated secrets in `public.profile_auth_secrets` with zero admin read access, parameterless `get_session_profile()` RPC, verified at closure across 28 tests. |
| **Phase A** | Authentication Recovery & RPC Fallback | **COMPLETED** | Resilient production fallback across 14 modules resolving missing `get_session_profile` RPC / schema cache (`PGRST202`), safe column whitelist, persona reconstruction, 10 compatibility tests passed at closure. |
| **Phase 11** | Gemini AI Visual Diagnostics | **COMPLETED & STAGING VERIFIED** | Multimodal Gemini 3.5 Flash-Lite integration, `repair_requests.assessment->visualDiagnostics` JSONB state, interactive `DefectAnnotationCanvas`, `VisualDefectDiagnosticViewer` across portals, fail-closed consent, fail-open breakdown submission, live catalogue matching, staging acceptance report (`docs/audits/phase-11/PHASE_11_STAGING_ACCEPTANCE_REPORT.md`). |
| **Phase 12** | Multilingual Farmer Experience | **COMPLETED & STAGING VERIFIED** | Trilingual Farmer Portal (`en` \| `hi` \| `mr`), Noto Sans Devanagari typography, compact top nav selector (`EN` / `हिं` / `म`), canonical Groq Whisper Large V3 voice transcription preservation, 15/15 responsive viewport passes, staging Reset Demo RPC paired auth (`20261106153000`, staging-only). |
| **Phase 13** | Technician Trust, Physical KYC & Workshops | **COMPLETED (LOCAL VERIFIED; PENDING GATE S1 STAGING)** | In-person physical KYC at Nagpur Service Centre (zero Aadhaar storage), independent `repair_facilities`, multi-tech memberships, verified ratings (`NULL` default, recalculation triggers), load-test sign-off, offline payment clearance, digital handover & collection (`docs/audits/phase-13/PHASE13_MILESTONE6_INTEGRATION_QA_REPORT.md`). Remote staging catch-up queued for proposed **Gate S1**. |
| **Phase 14** | Smart Dispatch & Workshop Drop-Off | **CLOSED WITH DEFERRED ITEMS (M1–M5 SIGNED OFF)** | M1 DB invariants (`facility_bay_reservations`, 6 RPCs); M2 Workshop-origin OSRM & Option C ranking (`NO_COORDINATES`/`OUTAGE`/Haversine ban); M3 Intake dual delivery & immobile lock (`20261108180000`); M4 Drop-off lifecycle, `RCP-TB-YYYYMMDD-XXXX` custody receipt, `/admin/facilities` (max extension duration cap deferred per user direction); M5 Manual dispatch/reassignment (`repair_assignment_history`, OCC, DAC revocation). 131 Phase 14 tests / 430 workspace tests passed at closure. `Deferred M2-QA-01..04` remain tracked for **Phase 17 Staging QA**. |
| **Phase 15** | Preventive Maintenance & Offline Reliability | **PLANNED (DISCOVERY COMPLETE)** | Proposed 5 milestones: (1) Operating-hour tracking ledger, (2) Vidarbha crop advisory calendar & alerts, (3) Preventive service packages & 1-click booking, (4) Structured checklists & SW offline read cache, (5) IndexedDB optimistic mutation queue & idempotent sync + Layer 1 security gates. Awaits resolution of `DECISIONS.md` `#27–#35` & plan approval. |
| **Gate S1** | Pre-Phase 16 Staging Readiness & Exposure | **PROPOSED (`ADR-009` — Pending Approval)** | Non-numbered gate *(strictly separate from Phase 17, NOT Phase 17A)*: staging backup verification + pre-migration compatibility inspection + recovery plan -> Batch A (`Ph 13+14`) & Batch B (`Ph 15`) -> post-migration Phase 13/14 invariant verification -> `build:staging` deploy -> controlled fixtures -> multi-portal audit & screenshots. Prod (`hwdrypkvszwrcraujctw`) untouched. |
| **Phase 16** | Complete UI/UX Redesign & Localisation | **PROPOSED SEQUENCE (`ADR-009`) / PLANNED** | Complete frontend UI/UX redesign grounded in Gate S1 across Farmer Portal, Technician Workbench, Service Centre/Admin (`/admin/*` & `/service-centre` redirect) & Public Homepage (`/`, redesigned then EN/HI/MR localized), nav/IA simplification, `320px–375px`+ responsive, $\ge 44\text{px}$ touch targets, Devanagari resilience, state polish. Zero backend features or security regressions. |
| **Phase 17** | Master QA, Security Audit & Prod Release | **PLANNED (EXCLUSIVE RELEASE GATE)** | Multi-role regression, `M2-QA-01..04` live staging verification, proposed 13-point Independent Final Security & Privacy Audit (`ADR-010`, Pending Approval; forward-migration-only legacy RPC hardening), **provisional** `< 2.0s` SSR / `< 10.0s` clean build targets (pending repeatable baseline measurements), and exclusive governed production cutover (`hwdrypkvszwrcraujctw`) with verified `pg_dump` backup & reverse DDL rollback scripts. |

---

## 5. Phase 11 & Phase A Verified Implementation Status

### Completed in Phase 11 (Gemini AI Visual Defect Diagnostics)
- **Database Layer**: `supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql` (implements atomic claim token `claim_repair_visual_diagnostic`, fail-closed consent state machine `grant_repair_visual_consent` / `revoke_repair_visual_consent`, service-role finalizer `save_repair_visual_diagnostic`, and sanitized failure recorder `finalize_repair_visual_diagnostic_failure`).
- **Server Service Layer**: `src/lib/services/gemini-diagnostic.ts` (photo bounding to 4 MB / max 4 photos, prompt with Nagpur depot parts catalog context, Gemini 3.5 Flash-Lite REST execution, timeout abort controller, 750ms in-flight consent cancellation poller).
- **API Endpoint**: `src/routes/api/assess-visual-defect.ts` (Bearer auth validation, profile resolution with resilient fallback, claim verification).
- **Frontend Client Service**: `src/lib/services/visual-diagnostics-client.ts` (`assessRepairVisualDefect`, payload construction, error handling).
- **Interactive UI Components**: `src/components/diagnostics/defect-annotation-canvas.tsx` (SVG coordinate mapping, bounding boxes, severity badges) and `src/components/diagnostics/visual-defect-diagnostic-viewer.tsx` (findings, recommended depot parts, retry triggers).
- **Multi-Portal Integration**: Integrated into `src/routes/farmer/report-breakdown.tsx` (consent opt-in, fail-open submission), `src/routes/farmer/repair/$id.tsx`, `src/routes/technician/job/$id.tsx`, and `src/routes/admin/repair/$id.tsx`.
- **Automated Tests**: 11 tests passed at closure (5 backend contract tests in `diagnostics-contract.test.mjs` + 6 frontend tests in `visual-defect-frontend.test.mjs`).

### Completed in Phase A (Authentication Recovery & RPC Fallback)
- **18 Call Sites Resolved**: Audited and fixed all 18 occurrences of `get_session_profile` across 14 modules.
- **Resilient Fallback**: Every service gracefully catches missing RPC errors / `PGRST202` schema cache misses and queries `public.profiles` using a safe column whitelist (`id, role, full_name, phone, village`).
- **Zero Remote DB Mutations**: Un-migrated and production environments function safely without requiring remote DDL/DML.
- **Automated Tests**: 10 compatibility and simulation tests passed at closure in `tests/auth-production-compatibility.test.mjs`.

### Completed in Phase 12 (Multilingual Farmer Experience)
- **Trilingual Dictionaries (`src/lib/i18n/dictionaries/`)**: Complete key parity across `en.ts`, `hi.ts`, and `mr.ts` with 208 keys each, verified Devanagari script presence, and strict Free-Tier zero external cost compliance.
- **Farmer Portal Localisation**: Localised routes `/farmer`, `/farmer/report-breakdown`, `/farmer/equipment`, `/farmer/equipment/$id`, and `/farmer/repair/$id`.
- **Identity & Name Preservation**: Dynamic user names, tractor makes/models, job numbers, phone numbers, and dates remain untransliterated and uncorrupted.
- **Navigation Language Selector (`src/components/farmer-language-selector.tsx`)**: Single placement in the Farmer Portal top navigation bar. Clean segmented control displaying `EN` / `हिं` / `म` without Lucide globe icon, accessible ARIA attributes, and `localStorage` persistence (`terrabyte_farmer_lang`). Duplicate dashboard selector eliminated.
- **Typography & Responsive Resilience**: Integrated `Noto Sans Devanagari` font stack. Verified across 5 viewports (320px, 375px, 768px, 1024px, 1440px) with 0px horizontal overflow across all three languages.
- **Canonical Speech-to-Text Invariant**: Groq Whisper Large V3 service maintains automatic multilingual detection without forced language constraints. Voice transcripts appended raw to issue descriptions without machine overwriting.
- **Staging Reset Demo Authorization & Verification**: Applied `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` to staging (`ubqgvhcfmrvnmrbllcom`), pairing staging demo accounts (`*.staging@terrabyte.app`) with auth UUIDs. Verified single destructive execution restoring baseline fixtures: 3 equipment, 5 depot parts, 0 active repairs. Non-destructive regression check verified.
- **Automated Tests**: 11 Phase 12 tests passed at closure (6 key parity & integrity tests, 5 UI placement/rendering/invariant tests) within the historical 171-test automated suite.

### Phase 11 & Phase 12 Architectural Invariants
- **Consent Authorization**: **Fail-Closed**. Without explicit boolean `true` opt-in from the owning farmer, AI visual analysis is never executed. If consent is revoked in-flight, analysis is aborted and discarded.
- **Breakdown Submission**: **Fail-Open**. Gemini diagnostic failure, missing API key, timeout, or quota exhaustion must **never** block breakdown ticket creation. The breakdown proceeds with standard triage.
- **Assistive Non-Authority**: AI visual diagnostics provide decision support only. AI suggestions never commit repair status, parts orders, or quotations.

---

## 6. Approved Product Decisions vs. Proposed Governance Policies

> [!NOTE]
> **Approval Status Separation**: Decisions **1–8** (`ADR-001` – `ADR-008`) below are **approved and implemented** across Phases 12–14 (local PG17 verified; Phase 13–14 remote staging catch-up awaits authorization under proposed **Checkpoint S1**; `Deferred M2-QA-01..04` remain assigned to **Phase 17**). By contrast, **`ADR-009` and `ADR-010`** (Checkpoint S1 / Phase 16 / Phase 17 delivery revision & Two-Layer Security Governance) are **Proposed / Pending Project Owner Approval** and must not be represented as approved policy prior to explicit sign-off. **Phase 15 proposed milestones (`M1–M5`) and open product questions (`#20–#28` below / `#27–#35` in `DECISIONS.md`) also remain UNAPPROVED (`Status: Needs Decision`).**

### 6.1 Approved Product Decisions (`ADR-001` – `ADR-008`)
1. **Technician Location = Registered Workshop Base**: Technicians register their physical workshop location (address + verified GPS coordinates). No continuous live GPS tracking. Registered workshop coordinates serve as the routing origin.
2. **Offline Physical KYC at Nagpur Service Centre**: In-person verification at Nagpur Service Centre (MIDC Hingna Road). Admin inspects original credentials and logs safe metadata (document type, masked last-4 ID, notes, timestamp). **Zero online Aadhaar uploads; zero full Aadhaar storage**.
3. **Independent Facility Architecture**: Workshops are independent `repair_facilities` owned by a facility principal. Technicians associate via `facility_memberships` (`OWNER`, `MANAGER`, `TECHNICIAN`). A technician does not automatically become an administrator. Drop-off capability is gated by Service Centre admin approval.
4. **Physical Workshop Bay Capacity**: Workshops configure `max_equipment_capacity`. Tracks physical machinery occupancy, not remote field jobs. Atomic check-in and collection release. Capacity downsizes pause new check-ins without crashing.
5. **Mandatory Doorstep Service for Immobile Equipment**: If machine is completely stopped/immobile (`is_immobile = true`), service is locked to `DOORSTEP`. Workshop Drop-off is disabled. Towing and flatbed recovery are excluded from current scope.
6. **OSRM Road Routing Only**: In-app road distance and estimated driving duration computed via OSRM. **Zero Haversine/crow-flies distance in UI**. If OSRM fails, display `"Road Distance Temporarily Unavailable"`. Never fabricate ETAs or use outages to reject technicians. Google Maps navigation links use verified coordinates.
7. **Verified Completed Repair Ratings**: Reviews restricted strictly to farmers with a completed `service_history` record. 1 review per repair. Unrated technicians display `"New / Unrated"`, never a fabricated 5.00 default.
8. **Farmer-Facing Trilingual Interface**: Farmer Portal localized in English, Hindi, and Marathi (`en` | `hi` | `mr`) using Noto Sans Devanagari typography. Technician and Admin portals remain English. Voice transcription continues preserving Hindi, Marathi, and English independently.

### 6.2 Proposed Governance Revisions (`ADR-009` & `ADR-010` — Pending Project Owner Approval)
9. **`PROPOSED` Checkpoint S1 Staging Exposure Gate & DB-Before-Deploy Separation (`ADR-009` — Pending Project Owner Approval)**: Proposes a non-numbered operational gate strictly between Phase 15 and Phase 16 *(separate from Phase 17, NOT Phase 17A)* enforcing four mandatory safety prerequisites — backup verification (`pg_dump` validated non-empty & restorable), pre-execution migration compatibility inspection, prepared recovery plan, and post-migration Phase 13/14 invariant verification — across Batch A (`Phase 13+14`) & Batch B (`Phase 15`) migrations prior to `build:staging` deploy, controlled seeding, multi-portal audit & screenshots, while keeping Production (`hwdrypkvszwrcraujctw`) untouched and exclusive to Phase 17.
10. **`PROPOSED` Two-Layer Security Governance (`ADR-010` — Pending Project Owner Approval)**: Formalizes continuing per-milestone RLS/DAC/`SET search_path = ''`/`current_profile_id()`/`current_user_role()` & negative offline/privacy checks across Phases 15–16 (Layer 1) alongside a dedicated 13-point Independent Final Security & Privacy Audit inside Phase 17 Workstream B (Layer 2), explicitly requiring any historical `SECURITY DEFINER` hardening to happen strictly through new forward migrations rather than rewriting already-applied migration history.

---

## 7. Open Architecture & Product Decisions (`Status: Needs Decision`)

### Prior Architecture Review Decisions (`#1–#19`)
1. `Needs Decision` *(Audit in Ph 17)*: Enforcement mechanism preventing divergence between `repair_facilities.owner_profile_id` and the `OWNER` membership row in `facility_memberships`.
2. `Needs Decision` *(Audit in Ph 17)*: Exact permission matrix separating `OWNER` (address, capacity, shop deletion) from `MANAGER` (daily bay intake, mechanic assignments).
3. `Needs Decision` *(Audit in Ph 17)*: UI controls and validation in the admin KYC console to capture document type and masked last-4 ID safely.
4. `Needs Decision` *(Legacy Audit Open — Active Standard `SET search_path = ''`)*: Comprehensive audit of all legacy and new `SECURITY DEFINER` functions, search paths (evaluating historical applied functions such as Phase 11 `20261103120000` `public, pg_temp`), and explicit execution grants (`Phase 17 SEC-17-02`). **Any hardening of historical `SECURITY DEFINER` functions must be delivered strictly through new forward migrations, never by rewriting already-applied migration history.**
5. `Needs Decision` *(Audit in Ph 17)*: Safeguards ensuring facility governance triggers cannot be bypassed if role resolution returns `NULL` or circumvents PostgREST context.
6. *Implemented in Phase 14 M1/M4 (`reserve_workshop_bay`); verify Gate S1 catch-up*: Mechanism binding `repair_requests.facility_id` on drop-off selection.
7. *Implemented in Phase 14 M1/M4 (`execute_workshop_dropoff_checkin`); verify Gate S1*: Check-in mode/status validation rules.
8. `Needs Decision`: Verification requirements for farmer collection (touch-canvas signature, SMS OTP, or both).
9. *Implemented in Phase 13 M5 (`confirm_farmer_equipment_collection`); verify Gate S1*: Collection lifecycle preconditions (`load_test_passed` + `service_history`).
10. *Implemented in Phase 14 M4 (`get_facility_capacity_breakdown`, standby FIFO); verify Gate S1*: Check-in capacity enforcement on downsized capacity.
11. `Needs Decision` *(Audit in Ph 17 SEC-17-12)*: Private Supabase Storage bucket RLS policies for intake walkaround photos, check-in receipts, and handover signatures.
12. *Implemented in Phase 14 M1/M4 (`release_cancelled_workshop_equipment`); verify Gate S1*: Pre-arrival drop-off cancellation cleanup.
13. `Needs Decision`: Policy on whether workshops should receive a separate facility rating in addition to technician ratings.
14. `Needs Decision` *(Audit Reconciliation)*: Design of `primary_facility_id` on `technician_profiles` (preferred base vs dynamically derived from active memberships).
15. `Needs Decision`: Verification of physical street addresses and GPS coordinates for Central Nagpur Agro Depot (MIDC Hingna) prior to seeding.
16. `Needs Decision` *(Audit in Ph 17 SEC-17-13)*: Complete elimination of hardcoded demo user UUIDs (`20261106153000` staging-only) from production migration DDL routines.
17. `Needs Decision`: Review of Hindi terminology with native agricultural speakers to ensure natural rural phrasing.
18. *Implemented in Phase 14 M2 (`RURAL_TRAFFIC_DISCLAIMER`); verify `Deferred M2-QA-02` in Ph 17*: UI copy standards documenting OSRM duration estimates without real-time traffic.
19. `Needs Decision`: Maximum duration upper-bound cap for workshop bay reservation extensions in `renew_workshop_bay_reservation` (intentionally deferred per user direction; preserved untouched across Phase 14 & Phase 15 unless explicitly resolved).

### Unresolved Phase 15 Product Decisions (`#20–#28` -> `DECISIONS.md` `#27–#35`)
20. `Needs Decision` (`#27`): Operating-hour update governance (who updates hours and whether typo/meter decreases are allowed with audit vs blocked).
21. `Needs Decision` (`#28`): Service interval model (`{50h, 250h, 500h, 1000h}` uniform vs equipment-type specific + calendar fallback for low-hour pumps/sprayers).
22. `Needs Decision` (`#29`): Vidarbha crop advisory calendar reconciliation (`July–September` in `PROJECT.md` vs `August` in old `ROADMAP.md`), `Thresher`/implement taxonomy vs `equipment_type` enum, and district vs per-tractor primary crop scoping.
23. `Needs Decision` (`#30`): Preventive alert lead times and farmer snooze/dismiss/`serviced locally` behavior.
24. `Needs Decision` (`#31`): Preventive package ownership, pricing/itemized-quote path vs fixed rates, and load-test/handover gate rules.
25. `Needs Decision` (`#32`): Offline mutation scope boundary (Technician Workbench only vs also Farmer intake/hours; resolves premature `Shell` offline banner claim in `src/components/tb.tsx#L429-L433`).
26. `Needs Decision` (`#33`): Fail-closed offline conflict resolution when queued writes collide with Phase 14 M5 technician reassignment or `CANCELLATION_REQUESTED`/`CANCELLED`.
27. `Needs Decision` (`#34`): Confirmation of ADR-006 Phase 15 localization boundary (Farmer EN/HI/MR vs Technician English checklists).
28. `Needs Decision` (`#35`): Explicit confirmation that Open Question `#19` (Bay extension duration cap) remains deferred even under 1-click preventive Drop-Off bookings.

---

## 8. Deferred Post-Hackathon Scope

The following capabilities are explicitly deferred to post-hackathon commercial iterations:
- Integrated UPI / Razorpay payment gateway & escrow settlements.
- WhatsApp Meta Cloud API / SMS telephony bots (Twilio / Gupshup).
- Tractor CAN-bus J1939 telematics & OBD hardware dongles.
- Flatbed towing and transport recovery dispatch.
- Multi-depot cooperative and FPO federated networks.
- External distributor ERP inventory integrations (Mahindra Parts Smart, John Deere Parts Network).
- Online / automated digital KYC verification.

---

*Master project state refreshed: 2026-11-09 (`phase-15` @ `09fd6ce`)*
