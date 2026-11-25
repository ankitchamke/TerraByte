# Roadmap: TerraByte

## Overview

TerraByte coordinates the agricultural equipment repair lifecycle from breakdown intake to verified completion. Development follows a strictly disciplined phased delivery model, advancing from database and state foundation to multi-role workflows, real-time coordination, spare parts logistics, AI diagnostics, trust & accountability, and smart dispatch.

The overarching design objective is to **dramatically compress the time between machinery breakdown and getting back to work in the field** across Maharashtra's Vidarbha agrarian region, under a strict **$0.00 Free-Tier Budget Constraint** (zero paid external services, zero billing surprise risks).

---

## Master Phase Summary

- [x] **Phase 1: Codebase Cleanup & Documentation Reset** — Establish project baseline, clean structure, TanStack Start + Vite 8.
- [x] **Phase 2: Domain Database Foundation & Security Hardening** — PostgreSQL 17 relational schema, triggers, initial RLS policies.
- [x] **Phase 3: Core Repair & Quotation Workflows** — Breakdown intake, diagnostic rules, technician matching, itemized quotes.
- [x] **Phase 4: Operations & Notifications** — Role-specific notification queues, real-time toast alerts, Service Centre dispatch board.
- [x] **Phase 5.1: Product Polish & Account Lifecycle** — Contextual navigation, profile management, atomic account deletion RPC (`a6ff2de`).
- [x] **Phase 5.2: Demo/Data Hygiene & Baseline Reset** — Dual-key atomic `public.reset_demo_data()` RPC, persona isolation, Nagpur geography.
- [x] **Phase 5.3: Notification & Product Communication Polish** — Copy alignment, bounded 25-item queries, user-switch state flushing.
- [x] **Phase 5.4: Governed Cancellation Approval** — Direct cancel for unassigned tickets; review workbench and technician work-holds for active repairs (`d39d821`).
- [x] **Phase 5.5: Communication & Quote Revision** — Ticket-scoped chat (`repair_messages`), Quote v1 vs v2 diffing (`<QuoteComparison />`), canonical `TB-4489` baseline.
- [x] **Phase 5.6: Handover & Completion Polish** — Immediate service history auto-commit upon load testing sign-off; dedicated Closed/Cancelled tabs.
- [x] **Phase 6: Production Readiness & Hardening** — Component error boundaries (`<ComponentErrorBoundary />`), lightbox modal, SEO metadata (`27a1e69`).
- [x] **Phase 7: Realtime Foundation & Concurrency Hardening** — Debounced event coalescing (300ms window) on `postgres_changes`, plus OCC guards (`91b7c83`).
- [x] **Phase 8: Logistics, Route Estimates & Health Monitoring** — Bearer-authenticated health checks (`/api/health`), coarse location intake, device GPS, OSRM route calculations.
- [x] **Phase 9.1: Service Centre Parts Pickup** — Centralized depot catalog, technician pickup requisitions, atomic handoff with row locking, stock audit trail.
- [x] **Phase 9.2: Stock Movement, Sales History & Quote Integration** — Movement ledger (`RECEIVED`, `ISSUED_TO_REPAIR`, `RETURNED`, `ADJUSTMENT`), repair sales history, `catalog_part_id`.
- [x] **Phase 9.3: Unavailable Parts Sourcing & ETA Coordination** — Per-item sourcing ETAs on requisitions, critical-path synchronization to `parts_hold`, out-of-stock handoff locks.
- [x] **Phase 9.4: Dedicated Parts Notifications** — Role-specific in-app notifications for Service Centre, assigned technician, and farmer with privacy boundaries.
- [x] **Phase 10: Profile Security Separation** — Decouple `public.profiles` from `auth.users.id`, segregating credentials in `public.profile_auth_secrets` with zero admin read access.
- [x] **Phase 11: Visual Defect Diagnostics (Google Gemini AI)** — Multimodal tractor damage assessment via Google Gemini 3.5 Flash-Lite, bounded token claims, fail-closed consent, and fail-open submission. *(Status: COMPLETED & STAGING VERIFIED)*
- [x] **Phase 12: Multilingual Farmer Experience (English + Hindi + Marathi)** — Trilingual farmer interface (English, Hindi, Marathi) with Noto Sans Devanagari typography, language switcher, and Marathi/Hindi/English voice transcription preservation. *(Status: COMPLETED & STAGING VERIFIED)*
- [x] **Phase 13: Technician Trust, Shared Workshops & Accountability** — Independent `repair_facilities`, workshop ownership vs technician membership separation via `facility_memberships`, in-person physical KYC, admin-verified AI skills, verified repair reviews (null defaults), digital handover & equipment collection. *(Status: COMPLETED — LOCAL INTEGRATION VERIFIED; PENDING REMOTE STAGING GATE — Milestones 1–6 Complete)*
- [x] **Phase 14: Smart Dispatch & Emergency Response** — Workshop-based OSRM road distance & driving duration matching, strict ban on straight-line Haversine, dual delivery modes (Doorstep vs Workshop Drop-Off), Immobile machinery lock (`is_immobile = true` -> Doorstep only), bay capacity limits, manual technician dispatch & reassignment. *(Status: CLOSED WITH DEFERRED ITEMS — Milestones 1–5 Formally Signed Off; 4 QA Checks Deferred to Phase 17 Staging)*
- [ ] **Phase 15: Preventive Maintenance Intelligence, Offline Field Reliability & Environment Reconciliation** — Approved 6-milestone scope ([`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md)): **M1–M5 COMPLETED & LOCAL PG17 VERIFIED** (`#47`–`#54` — `54` cumulative migrations, `33 / 33` RLS-protected public tables, **`512 / 512`** tests across `31` tracked `.test.mjs` files on PG17 Topologies A, B & C2: M1 Option A operating-hour ledger, `'REQUESTED'` lock, server lifecycle/`decline_repair_request()` RPCs, 3-layer `equipment_op` & Strategy B `on_auth_user_created` restoration [`BLK-B04` deferred to M6/Phase 17]; M2 `maintenance_profile` `'AUTO'\|'THRESHER'`, `'Thresher'` isolation, inactive-by-default `preventive_maintenance_rules` & `vidarbha_crop_advisories` per `M2-D1=1A`, `preventive_alert_states`, `'TRACKING'` carryover per `M2-D2=2A`, `external_maintenance_logs`, `'BREAKDOWN'` non-reset per `M2-D3=3A`, EN/HI/MR UI, `TEST-15-02A..H`; M3 `preventive_service_packages` [`M3-D1=1A`], `repair_requests` preventive extensions + spoofing guard/DAC [`M3-D2=2A`], `book_preventive_service_package()` `DOORSTEP`/`24h` `WORKSHOP_DROPOFF` + bay rollback, `release_cancelled_workshop_equipment()` B3 lock/owner hardening, `fn_unlink_cancelled_preventive_alert()`, `<PreventivePackagesCard />` + `/farmer/repair/$id` scope + `PrototypeStatusCard` [`M3-D3=3A`], and `TEST-15-03A..G`; M4 `checklist_templates` [`M4-D1=1A`] & `repair_checklist_items` [`M4-D2=2A`], `seed_repair_checklist()`/`update_repair_checklist_item()`/`add_custom_checklist_item()`/`get_repair_checklist()`, `complete_repair()` `CHECKLIST_INCOMPLETE` gate, profile-partitioned IndexedDB `terrabyte-field-offline-v1` + static `public/sw.js` & `public/manifest.webmanifest` + logout/reset/delete purge hooks, `Shell` offline banner & non-UUID mock fallback cleanup [`M4-D3=3A`], `<TechnicianChecklistPanel />` + `<FarmerChecklistSummaryCard />`, EN/HI/MR keys, `TEST-15-04A..04E`; plus M5 `offline_mutation_receipts` [`M5-D2=2A`], `repair_notes.is_internal` + internal note RLS/timeline suppression [`M5-D1=1A`], `replay_offline_checklist_item()`/`replay_offline_repair_note()`/`prune_old_offline_mutation_receipts()`, IndexedDB `v2` `mutation_outbox`, sequential FIFO RPC replay strictly bounded to `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE`, `<SyncOutboxDrawer />` [`M5-D3=3A`], `Shell` queue badge, `PrototypeStatusCard` M5 copy, and `TEST-15-05A..05E`); **M6 PENDING** (staging reconciliation; M2/M3/M4 catalog seed activation awaits OEM/ICAR & agronomy archival; `ADR-009` gates M6/S1 staging; Prod exclusive to Phase 17). *(Status: IN PROGRESS — **M1–M5 COMPLETED LOCAL PG17**; M6 Pending)*
- [ ] **Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Checkpoint** — Non-numbered operational gate between Phase 15 and Phase 16 *(Proposed under ADR-009 — Pending Project Owner Approval; strictly separate from Phase 17 and NOT numbered Phase 17A; shares **one cumulative staging rollout** with Phase 15 M6; **gates M6/S1 staging rollout only**)*. Separates DB migrations (`ubqgvhcfmrvnmrbllcom`, last known/inferred at Phase 12 pending M6 read-only live ledger inspection: Batch A Phase 13+14 catch-up + Batch B approved Phase 15, gated by **backup verification**, **pre-migration live ledger & compatibility inspection**, **prepared recovery plan**, and **post-migration Phase 13/14 invariant & dynamic `33`-table RLS verification** since `check_table_rls()` covers only 10 tables) from Vercel Preview/Staging deployment (`build:staging`), seeds controlled synthetic test fixtures, audits all Farmer/Technician/Service Centre/Admin routes/actions/forms/dialogs/tables/empty states, captures comprehensive baseline screenshots, and closes any functional gaps prior to Phase 16 UI/UX redesign. Production (`hwdrypkvszwrcraujctw`) remains strictly untouched and exclusively governed in Phase 17. *(Status: PROPOSED — Pending Project Owner Approval of ADR-009, Phase 15 Completion & Explicit Staging Authorization)*
- [ ] **Phase 16: Complete UI/UX Redesign, Interactive Polish & Responsive Localisation** — Full frontend UI/UX redesign and responsive polish built strictly from the live staged functional application & Gate S1 inventory (Farmer Portal, Technician Workbench, Service Centre / Admin Operations `/admin/*`, Public Homepage redesign + EN/HI/MR localisation, navigation simplification, component hierarchy & information architecture, mobile-first 320px–375px+, `>= 44px` touch targets, Devanagari resilience, forms/dialogs/tables/cards & state polish). Preserves all backend logic, DB contracts, RLS/DAC security policies, and workflow invariants. *(Status: PROPOSED SEQUENCE under ADR-009 — Pending Project Owner Approval; Depends on Phase 15 + Gate S1 Completion)*
- [ ] **Phase 17: Master QA, Independent Security Audit & Exclusive Production Release** — Multi-role end-to-end regression, Phase 14 deferred staging QA (`M2-QA-01..04`), proposed dedicated 13-point Independent Final Security & Privacy Audit (`ADR-010` — Pending Project Owner Approval at the security-governance gate; dynamic 33-table RLS, forward-migration-only hardening of historical `SECURITY DEFINER` RPCs, offline/IndexedDB privacy, idempotent replay, `VITE_` secret isolation), **provisional** performance/build targets (`< 2.0s` SSR / `< 10.0s` full clean build pending repeatable baseline measurements), and exclusive governed production cutover (`hwdrypkvszwrcraujctw`) with verified `pg_dump` backup & reverse DDL rollback scripts. *(Status: PLANNED — Exclusive Final Release Gate)*

---

## Detailed Phase Specifications

### Completed Baseline: Phases 1 through 10
*All items fully implemented in application source code, backed by applied Supabase PostgreSQL migrations, and verified through continuous automated testing (144 passing tests in 1.23s, 1.15s SSR / 2.51s client production build, verified on 2026-11-04).*
- **Phases 1–4**: Core architecture, domain relational schema, breakdown reporting, quotation engine, and role dispatch boards.
- **Phases 5.1–5.6**: Account lifecycle, atomic demo reset, notification hygiene, cancellation governance, quote comparison diffing, and permanent service history auto-commit.
- **Phases 6–7**: Component error boundaries, responsive image lightbox, debounced real-time coalescing (300ms window), and Optimistic Concurrency Control.
- **Phase 8**: Route logistics, Bearer-authenticated `/api/health` probes, Nagpur tahsil coordinate mapping, and OSRM driving calculations.
- **Phase 9 (9.1–9.4)**: Full spare-parts supply chain: centralized Nagpur parts depot, technician pickup requisitions with `FOR UPDATE` row locking, stock movement ledger, sourcing ETAs with `parts_hold` critical path, and role-quarantined notifications.
- **Phase 10**: Decoupled `public.profiles` from `auth.users.id`, credentials isolated in `public.profile_auth_secrets` with zero admin read access, and parameterless `get_session_profile()` RPC.

---

### Phase 11: Visual Defect Diagnostics (Google Gemini AI)
**Goal**: Integrate assistive multimodal AI visual diagnostics into equipment breakdown intake using Google Gemini 3.5 Flash-Lite under strict free-tier rate limits, bounded security claims, and robust fail-safe error handling.  
**Status**: **COMPLETED & STAGING VERIFIED**  
**Verification Baseline**: 11 automated tests passing (`tests/diagnostics-contract.test.mjs` and `tests/visual-defect-frontend.test.mjs`), 24 staging acceptance checks, 18 real-image acceptance checks, and 8-step live consent acceptance pass.

#### Completed Deliverables:
1. **Database Schema & Migrations**:
   - `supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql` applied on staging (`ubqgvhcfmrvnmrbllcom`).
   - Extended `public.repair_requests` (`assessment` JSONB `visualDiagnostics` state) with fail-closed consent metadata and audit integrity bound to repair and profile FKs.
   - Atomic SECURITY DEFINER RPC `claim_repair_visual_diagnostic()` validates single-use server-side claim tokens and prevents replay attacks.
   - `public.grant_repair_visual_consent()` and `public.revoke_repair_visual_consent()` manage fail-closed consent lifecycles.
   - RLS policies configured ensuring farmers view diagnostics only for their own tickets, while assigned technicians and service centre staff have authorized visibility.
2. **Server-Side API Route & Gemini Service**:
   - `src/routes/api/assess-visual-defect.ts` handles image ingestion via Nitro serverless endpoint with fail-closed configuration and anti-cross-contamination guards.
   - Authenticates session caller via Supabase Auth (rejects unauthenticated requests with HTTP 401).
   - Validates payload size (bounded $\le 4\text{ MB}$, max 4 photos) and MIME types (`image/jpeg`, `image/png`, `image/webp`).
   - `src/lib/services/gemini-diagnostic.ts` interfaces with Google Gemini 3.5 Flash-Lite with structured Zod schema output, 10s SLA ceiling, in-flight consent cancellation polling, and rate-limit backpressure guards.
3. **Frontend Intake Consent & Safe Submission**:
   - `src/routes/farmer/report-breakdown.tsx`: Implemented fail-closed consent opt-in checkbox (*"Allow AI visual analysis of equipment photos"*). If unselected, image bytes are never transmitted to Gemini.
   - **Fail-Open Breakdown Submission**: AI errors, timeouts, or rate limits never block ticket creation.
   - Cleaned up obsolete video file input and handler stubs; restricted strictly to photos ($\le 4\text{ MB}$).
4. **Interactive Diagnostics UI & Multi-Portal Views**:
   - Developed `<DefectAnnotationCanvas />` (`src/components/diagnostics/defect-annotation-canvas.tsx`) with SVG coordinate bounding boxes, severity badges, and interactive inspection.
   - Developed `<VisualDefectDiagnosticViewer />` (`src/components/diagnostics/visual-defect-diagnostic-viewer.tsx`) with live catalog tractor compatibility matching, assistive disclaimers, and re-scan triggers.
   - Embedded across:
     - Farmer Repair Detail view (`/farmer/repair/$id`)
     - Technician Job Workbench (`/technician/job/$id`)
     - Service Centre Dispatch Detail (`/admin/repair/$id`) with staff force rescan capability.
5. **Environment Separation & Build Isolation**:
   - Established strict staging (`ubqgvhcfmrvnmrbllcom`) vs production (`hwdrypkvszwrcraujctw`) separation.
   - Removed unsafe `"dev:production"` script. Local dev defaults to staging.
   - Automated Vercel build mode dispatcher (`scripts/vercel-build.mjs`) selects `build:staging` for preview and `build:production` for production.

---

### Phase 12: Multilingual Farmer Experience (English + Hindi + Marathi)
**Goal**: Deliver a culturally accessible, trilingual interface tailored to Vidarbha rural operators, focusing localization strictly on the farmer-facing experience while preserving English for technician and service centre administration.  
**Status**: **COMPLETED & STAGING VERIFIED**  
**Dependencies**: Phase 11 completion.  
**Verification Baseline**: 171 automated tests passing (`npm test` in ~1.20s), clean production build (1.20s), 15/15 responsive viewport passes (320px–1440px across EN/HI/MR with zero horizontal overflow), 100% dictionary key parity (208 keys across en/hi/mr), canonical Whisper Large V3 voice transcription preservation, single header selector (`EN` / `हिं` / `म`), and controlled staging demo reset verified.

#### Completed Deliverables:
1. **Trilingual Localization Architecture (`en`, `hi`, `mr`)**:
   - Zero-overhead, type-safe dictionary mapping (`src/lib/i18n/dictionaries/` for `en.ts`, `hi.ts`, `mr.ts`) with `TranslationKey` type safety.
   - 100% dictionary key parity across 208 keys, with verified Devanagari script presence for Hindi and Marathi.
   - Comprehensive coverage across Farmer Portal routes: `/farmer`, `/farmer/report-breakdown`, `/farmer/equipment`, `/farmer/equipment/$id`, and `/farmer/repair/$id`.
   - Name & Identity preservation: dynamic user names, equipment brands/models, job IDs, phone numbers, and dates remain untransliterated in canonical form.
2. **Compact Navigation Language Selector**:
   - Single placement exclusively in the Farmer Portal top navigation header (`src/components/farmer-language-selector.tsx`). Duplicate dashboard selector removed.
   - Compact segmented UI displaying `EN` / `हिं` / `म` with `aria-label` accessibility ("English", "Hindi", "Marathi") and zero Lucide globe icon.
   - Client-side reactive switching without page reloads; preference persisted in `localStorage` (`terrabyte_farmer_lang`).
3. **Typography & Layout Integrity (Noto Sans Devanagari)**:
   - Configured `Noto Sans Devanagari` font family in CSS and HTML root for correct rendering of Devanagari ligatures and conjuncts.
   - Responsive verification across 5 screen sizes (320px, 375px, 768px, 1024px, 1440px) confirmed zero horizontal scroll overflow across all 3 languages.
4. **Canonical Voice Transcription Preservation**:
   - Groq Whisper Large V3 service maintains automatic multi-language detection across Marathi, Hindi, and English without hardcoded language constraints.
   - Spoken farmer voice descriptions appended directly to text input as canonical record, never overwritten by machine translation.
   - Strict $0.00 Free-Tier guarantee with zero paid external translation APIs.
5. **Reset Demo Authorization & Staging Verification**:
   - Hardened `handleExecuteReset` in `src/components/tb.tsx` with explicit error propagation and strict `rpcResult.success` verification.
   - Applied staging forward migration `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` pairing staging demo accounts (`*.staging@terrabyte.app`) with canonical UUIDs.
   - Executed controlled staging reset exactly once, successfully restoring baseline: 3 equipment, 5 depot parts, 0 active repairs.
   - Documented production migration safety findings: migration is staging-specific and must not be applied as-is to production (`hwdrypkvszwrcraujctw`).

---

### Phase 13: Technician Trust, Shared Workshops & Accountability
**Goal**: Establish enterprise-grade trust, identity verification, shared facility management, and transparent reputation metrics across the technician network.  
**Status**: **COMPLETED — LOCAL INTEGRATION VERIFIED (PENDING REMOTE STAGING GATE)**  
**Dependencies**: Phase 12 completion.

#### Scope & Requirements:
1. **Shared Workshop & Facility Architecture (`repair_facilities`)**:
   - Introduce independent `public.repair_facilities` table representing physical workshops across Vidarbha.
   - **Role & Ownership Separation**:
     - Workshop Owner/Manager (`owner_profile_id`): Authorized to edit workshop business profile, operating hours, bay capacity, and manage technician memberships.
     - Technician Membership (`public.facility_memberships`): Technicians belong to a workshop as team members with explicit roles: `OWNER`, `MANAGER`, and `TECHNICIAN` (`status = 'ACTIVE'`). A technician does **not** automatically become a workshop administrator.
     - Public Drop-Off Gate (`drop_off_approved`): Controlled exclusively by Service Centre administrators. Workshop owners cannot self-certify their facility for public farmer drop-offs.
     - **Registered Workshop Location Rule**: The technician's operational base is their registered workshop location (`repair_facilities.latitude/longitude`). There is **NO mandatory or continuous live GPS tracking of technicians**.
2. **Privacy-Conscious In-Person Physical KYC**:
   - **Strict Privacy Rule**: Zero Aadhaar document uploads, zero full 12-digit Aadhaar storage, and zero third-party KYC API integrations.
   - **Physical Verification Flow**: Technicians present physical government identity documents in-person at the Nagpur Service Centre.
   - **Database Records**: Service Centre admin verifies identity and records physical verification timestamp, verifying officer ID, and optional non-reversible hash or last-4 digits strictly for auditing. KYC approval executed via admin-only RPC `public.verify_technician_kyc()`.
3. **AI-Assisted Expertise & Certification Verification**:
   - AI evaluates repair history and recommends brand tags (e.g., *Mahindra, Swaraj, John Deere*) and skill endorsements.
   - **Mandatory Admin Approval**: AI-suggested skills **never** automatically become verified profile attributes. They appear in the Service Centre admin approval workbench and require explicit manual sign-off before public display.
4. **Verified Ratings & Reputation System**:
   - **Repair-Gated Reviews**: Reviews can be submitted **only** by farmers who have an immutable, completed `service_history` record with the assigned technician.
   - **No Fake Ratings**: Default technician rating is `NULL` (rendered in UI as *"New / Unrated"*). Static 5.00 default rating is completely eliminated.
   - **Rating Recalculation Trigger**: PostgreSQL trigger recalculates technician average rating and total review count on review INSERT, UPDATE, or DELETE.
   - **Privacy Boundary**: Farmers' private feedback and staff notes are segregated from public aggregate rating displays.
5. **Digital Handover & Equipment Collection**:
   - Load testing verification and digital sign-off protocols for repair completion.
   - Equipment collection authorization validating repair ownership, facility membership, and payment/quote clearance before equipment release.
6. **Continuous Automated Testing**:
   - Test suite verifying RLS policies on `repair_facilities`, `facility_memberships`, and `technician_reviews`.
   - Security tests verifying unverified technicians cannot receive dispatches.
   - Integrity tests confirming unrated technicians display null/unrated without skewing averages.

---

### Phase 14: Smart Dispatch & Emergency Response
**Goal**: Implement intelligent, workshop-based technician dispatch using actual road distances and travel times, supporting both on-field doorstep service and workshop drop-off workflows.  
**Status**: **CLOSED WITH DEFERRED ITEMS** *(Milestones 1–5 Formally Signed Off by User Approval; 4 Live Staging QA Checks `M2-QA-01` through `M2-QA-04` Deferred to Phase 17 Staging QA)*  
**Dependencies**: Phase 13 completion.

#### Scope & Requirements:
1. **Registered Workshop-Based Routing**:
   - Dispatch distance and travel ETA calculated from the technician's **registered workshop location** (`repair_facilities.latitude/longitude`) to the farmer's breakdown site.
   - **No continuous live GPS tracking of technicians** (respects worker privacy and low-bandwidth environments).
2. **Authoritative OSRM Road Distance Only**:
   - **Strict Ban on Straight-Line Haversine**: Haversine straight-line distance is **strictly prohibited** from the user interface, technician matching algorithms, and service-radius decisions.
   - **Graceful OSRM Outage Fallback**: If the OSRM routing server is unreachable, times out, or returns an error, the UI must display:  
     `"Road Distance Temporarily Unavailable"`  
     *(Under no circumstances shall the system fall back to Haversine in the UI or reject qualified technicians).*
   - **Traffic Disclaimer**: OSRM driving duration is an estimated road driving duration based on standard road speeds without real-time traffic conditions.
3. **Dual Delivery Modes & Immobile Machinery Invariant**:
   - **Flow A: Doorstep / On-Field Service**: Technician travels from workshop to field. Required for immobile machinery.
   - **Flow B: Workshop Drop-Off**: Farmer transports equipment to an approved workshop (`drop_off_approved = true`).
   - **Immobile Machine Decision Gate**: If `is_immobile = true` (machine completely stopped/inoperable), the system **locks service mode to Doorstep only**. Workshop drop-off is disabled, and the farmer is advised not to attempt transport.
   - **Deferred Scope**: Flatbed/towing vehicle dispatch is deferred post-hackathon.
4. **Workshop Bay Capacity Management**:
   - Every facility has a configurable `max_equipment_capacity`.
   - System calculates `current_active_repairs`. If active repairs $\ge$ `max_equipment_capacity`, the workshop is flagged as *"At Capacity"* and temporarily excluded from new drop-off allocations.
5. **Continuous Automated Testing**:
   - Route calculation unit tests with mocked OSRM responses and outage scenarios.
   - State machine tests verifying immobile equipment blocks drop-off selection.
   - Capacity constraint tests ensuring full workshops reject drop-off bookings.

---

### Phase 15: Preventive Maintenance Intelligence, Offline Field Reliability & Environment Reconciliation
**Goal**: Equip farmers with seasonal predictive maintenance recommendations and curated preventive packages tuned to Vidarbha crop calendars, deliver Technician-only offline checklists and idempotent sync for low-connectivity rural work, and reconcile local PG17 vs. Staging schemas (`M6`) ahead of Phase 16 UI/UX redesign.  
**Status**: **IN PROGRESS — `MILESTONES M1–M5 COMPLETED & LOCAL PG17 VERIFIED` (`M6 Pending`)**  
**Dependencies**: Phase 14 closure (Phases 1–14 complete on `phase-15` @ `09fd6ce` / planning `034c377`; Stage 1–3 Option B 46-migration clean-install parity verified).

> [!IMPORTANT]
> **M1–M5 Completed vs. Pending M6 & Downstream Gates**:  
> Approved [`PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) (`D1–D10`, **Option A**, **`#36` Pre-Acceptance `'REQUESTED'` Restriction**, and **`#37` `decline_repair_request()` Server RPC Migration**) authorized **Milestone M1** (`#47`–`#50`, **`485 / 485`** across `27` suites; `BLK-B04` deferred to M6/Phase 17), **Milestone M2** (`#51`, **`M2-D1`=`1A`**, **`M2-D2`=`2A`**, **`M2-D3`=`3A`**, **`494 / 494`** across `28` suites), **Milestone M3** (`#52`, **`M3-D1`=`1A`**, **`M3-D2`=`2A`**, **`M3-D3`=`3A`**, **`502 / 502`** across `29` suites), **Milestone M4** (`#53`, **`M4-D1`=`1A`**, **`M4-D2`=`2A`**, **`M4-D3`=`3A`**, **`506 / 506`** across `30` suites; `32 / 32` public tables), and **Milestone M5** (`#54`, **`M5-D1`=`1A`**, **`M5-D2`=`2A`**, **`M5-D3`=`3A`**, `54` cumulative migrations, **`512 / 512`** tests across `31` suites on PG17 Topologies A, B, and C2; `33 / 33` public tables RLS-protected). M1–M5 are now **COMPLETED & LOCALLY VERIFIED ON PG17** (see [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md), [`PHASE15_M1_MED_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M1_MED_IMPLEMENTATION_REPORT.md), [`PHASE15_M2_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_REPORT.md), [`PHASE15_M3_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_REPORT.md), [`PHASE15_M4_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M4_IMPLEMENTATION_REPORT.md), and [`PHASE15_M5_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M5_IMPLEMENTATION_REPORT.md)). M2 rules/advisories, M3 packages, and M4 checklist templates remain **inactive-by-default (`M2-D1`/`M4-D1` Option 1A)** until primary OEM/ICAR & agronomy source archival prior to seed activation; hosted `auth.users` trigger ownership/privileges remain a mandatory M6 / Phase 17 pre-deployment gate. **Milestone M6 has NOT started**: **`ADR-009`** gates **M6 / Checkpoint S1** staging exposure; **`ADR-010`** awaits formal sign-off at the security-governance gate; **Production (`hwdrypkvszwrcraujctw`) remains exclusively Phase 17**.

#### Approved Six-Milestone Structure (`M1–M5` Completed; `M6` Pending):
1. **M1 — Operating-Hour Intelligence (`COMPLETED & VERIFIED LOCAL PG17`)**:
   - Implemented across [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](../supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`#47`), [`20261110120000_phase15_m1_high01_facility_owner_deletion.sql`](../supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql) (`#48`), [`20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql`](../supabase/migrations/20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql) (`#49`), and [`20261111000000_phase15_m1_med_cleanup.sql`](../supabase/migrations/20261111000000_phase15_m1_med_cleanup.sql) (`#50`) alongside Farmer/Tech/Admin UI, [`phase15.ts`](../src/lib/i18n/phase15.ts) EN/HI/MR strings, [`equipment.ts`](../src/lib/services/equipment.ts), [`repair-requests.ts`](../src/lib/services/repair-requests.ts), [`repair-notes.ts`](../src/lib/services/repair-notes.ts), [`notifications.ts`](../src/lib/services/notifications.ts), [`tb-store.ts`](../src/lib/tb-store.ts), [`tests/phase-15-hours-and-rls.test.mjs`](../tests/phase-15-hours-and-rls.test.mjs) (`TEST-15-01A..I`), and [`tests/phase-15-auth-registration-regression.test.mjs`](../tests/phase-15-auth-registration-regression.test.mjs) (**`485 / 485`** tests pass on PG17 at M1 closure). Includes Strategy B `on_auth_user_created` restoration, `equipment_hour_logs` + `equipment_hour_corrections`, `baseline_hours` / `baseline_established_at` / `is_immobile` / `primary_crop`, `'MIGRATION_BASELINE'` backfill, `'INITIAL_REGISTRATION'` trigger, Option A + `'REQUESTED'` lock, all M1 server lifecycle & decline RPCs, `SECURITY INVOKER` 3-layer `terrabyte.equipment_op` guards, revoked tech `UPDATE` RLS & protected column/`service_role` DAC on `equipment`, multi-repair `fn_sync_equipment_immobility()`, full FK-ordered `delete_user_account()` (including hard-delete audit nullification) / `reset_demo_data()` (scoped notification cleanup + `seed.sql` sync), tightened `repair_notes`/`repair_timeline` `INSERT` RLS, and `trg_protect_profile_role` cleanup.
2. **M2 — Preventive Maintenance Intelligence (`COMPLETED & VERIFIED LOCAL PG17`)**:
   - Implemented across [`20261111120000_phase15_m2_preventive_intelligence.sql`](../supabase/migrations/20261111120000_phase15_m2_preventive_intelligence.sql) (`#51`, `51` cumulative migrations) with [`preventive-maintenance.ts`](../src/lib/services/preventive-maintenance.ts), [`equipment.ts`](../src/lib/services/equipment.ts), [`types.ts`](../src/integrations/supabase/types.ts), [`phase15.ts`](../src/lib/i18n/phase15.ts) EN/HI/MR strings, Farmer Portal UI (`/farmer`, `/farmer/equipment`, `/farmer/equipment/$id`), extended `TEST-15-01F` (`29` RLS public tables, `maintenance_profile` ACL, `#51` routines/triggers), and [`tests/phase-15-preventive-rules-and-alerts.test.mjs`](../tests/phase-15-preventive-rules-and-alerts.test.mjs) (`TEST-15-02A..H`; **`494 / 494`** tests across `28` suites passing on PG17 Topologies A, B & C2). Delivers `equipment.maintenance_profile` (`'AUTO' | 'THRESHER'`, `equipment_type` PG enum intact, `resolve_maintenance_profile()` isolating `'Thresher'` from `'Harvester'`), `preventive_maintenance_rules` & `vidarbha_crop_advisories` (`M2-D1` Option 1A: `is_active = false`, `0` pre-seeded rows, `chk_rule_verified_before_activation` / `chk_advisory_validated_before_activation` until OEM/ICAR & agronomy source archival), `PRE_KHARIF`/`MID_SEASON` (`Aug` peak)/`HARVEST_PRE_RABI` crop filtering, conservative `baseline_hours` anchoring (`'EQUIPMENT_BASELINE'`), `DUE_SOON`/`DUE`/`OVERDUE` + `snoozed_until` expiry resume, `'TRACKING'` carryover across `METER_REPLACEMENT` (`M2-D2` Option 2A), chronological `external_maintenance_logs` (`'HISTORICAL_CONFLICT_RETAINED'` non-mutation), `'BREAKDOWN'` non-reset (`M2-D3` Option 3A dynamic M3 readiness), and `reset_demo_data()` / `delete_user_account()` teardown continuity.
3. **M3 — Preventive Service Packages (`COMPLETED & VERIFIED LOCAL PG17`)**:
   - Implemented across [`20261111180000_phase15_m3_preventive_packages.sql`](../supabase/migrations/20261111180000_phase15_m3_preventive_packages.sql) (`#52`, `30` RLS public tables, `502 / 502` tests across `29` suites): `preventive_service_packages` (`is_active DEFAULT false`, `requires_quote = TRUE` D6 check, `0` pre-seeded rows, `fn_validate_preventive_package()`), `repair_requests` M3 columns (`M3-D1=1A`, `M3-D2=2A` spoofing guard/DAC preserving `'BREAKDOWN'`), `book_preventive_service_package()` (`DOORSTEP` / `24h` `WORKSHOP_DROPOFF` bay hold + atomic rollback, server-derived `is_immobile`), B3-aligned `release_cancelled_workshop_equipment()`, `fn_unlink_cancelled_preventive_alert()`, EN/HI/MR UI, `PrototypeStatusCard` (`M3-D3=3A`), and `TEST-15-03A..03G`.
4. **M4 — Digital Checklists & Technician Offline Read Cache (`COMPLETED & VERIFIED LOCAL PG17`)**:
   - Implemented across [`20261112000000_phase15_m4_checklists_and_read_cache.sql`](../supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql) (`#53`, `M4-D1=1A`, `M4-D2=2A`, `M4-D3=3A`, **`32 / 32` RLS public tables**, **`506 / 506` tests across `30` suites** on Topologies A, B & C2): `checklist_templates` (`is_active DEFAULT false`, `0` pre-seeded rows pending verified template archival) & `repair_checklist_items` (`#03` ACL `authenticated SELECT`-only, RPC-only writes), `seed_repair_checklist()`, `update_repair_checklist_item()` (`40001` OCC), `add_custom_checklist_item()`, `get_repair_checklist()`, forward-updated `complete_repair()` (`P0001 CHECKLIST_INCOMPLETE` gate preserving checklist-less breakdowns), `reset_demo_data()` & `delete_user_account()` teardown, profile-partitioned IndexedDB `terrabyte-field-offline-v1` read cache (`read-cache.ts`), static zero-plugin `public/sw.js` + `public/manifest.webmanifest` (`vite.config.ts` untouched) excluding SSR HTML/`/api/*`/`profile_auth_secrets`/unassigned GPS (**D7**), logout/demo-reset/delete/profile-switch purge hooks, honest `Shell` offline banners + non-UUID mock fallback cleanup (`technician/job/$id.tsx`), EN/HI/MR `checklists` parity, `<TechnicianChecklistPanel />`, `<FarmerChecklistSummaryCard />`, and `TEST-15-04A..04E`.
5. **M5 — Offline Synchronization (`COMPLETED & VERIFIED LOCAL PG17`)**:
   - Implemented across [`20261112120000_phase15_m5_offline_mutation_sync.sql`](../supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql) (`#54`, `M5-D1=1A`, `M5-D2=2A`, `M5-D3=3A`, **`33 / 33` RLS public tables**, **`512 / 512` tests across `31` suites** on Topologies A, B & C2): `offline_mutation_receipts` (`#03` ACL `authenticated SELECT`-only, `'NEEDS_REVIEW'` persistence with `server_snapshot = NULL` on reassignment, `42501 DUPLICATE_MUTATION_ID_CONFLICT` cross-actor/cross-repair/cross-type collision rejection), `repair_notes.is_internal` + `chk_repair_notes_text_length` + farmer `SELECT` RLS exclusion + internal timeline skip, `replay_offline_checklist_item()`, `replay_offline_repair_note()`, `prune_old_offline_mutation_receipts()` (`LIMIT 500`, `>= 90d` post-terminal `status_since`), `reset_demo_data()` & `delete_user_account()` teardown, IndexedDB `v2` profile-partitioned `mutation_outbox`, sequential FIFO RPC replay in [`sync-queue.ts`](../src/lib/offline/sync-queue.ts) strictly allowlisting `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE` (`SAVE_DIAGNOSIS_FINDINGS` excluded), `<SyncOutboxDrawer />`, `Shell` offline queue counts, `PrototypeStatusCard` M5 completion copy, and `TEST-15-05A..05E`.
6. **M6 — Environment Reconciliation & Release Migration**:
   - Full `46+`-migration inventory & separate Local / Staging / Production tracking; audit of missing Phase 13/14/15 objects & masking UI drift helpers (`facilities.ts`, `facility-capacity.ts`, `technicians.ts`, `reviews.ts`, `auth.ts`); disposable clean + inferred Phase 12 drift-clone PG17 replay validation; verified restorable staging `pg_dump` backup + **read-only live `schema_migrations` ledger inspection** + recovery runbook; **single cumulative staging rollout** (`Batch A Ph13+14 + Batch B Ph15 -> build:staging`, gated on `ADR-009` + Checkpoint S1) verifying **dynamic `33`-table RLS** (`pg_tables`/`pg_policies` since `check_table_rls()` checks only 10 tables) + 4-portal verification (`Farmer`, `Technician`, `Service Centre`, `Admin`, keeping `M2-QA-01..04` in Deferred QA Register); and prepared Phase 17 production cutover package while keeping Production (`hwdrypkvszwrcraujctw`) strictly untouched (**Exclusive to Phase 17**) (`TEST-15-06`).

---

### Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Checkpoint *(Proposed `ADR-009` — Pending Project Owner Approval)*
**Goal**: Binding directly onto **Phase 15 M6's single cumulative staging rollout**, synchronize the remote Staging environment (`ubqgvhcfmrvnmrbllcom`) with local PG17 (`Phase 13 + Phase 14 + Phase 15`), validate the complete working application end-to-end with realistic fixtures, capture comprehensive visual/coverage baselines, and surface missing UI surfaces or functional bugs *before* Phase 16's UI/UX redesign begins (one combined staging rollout, **not** a second migration event).  
**Classification**: **Proposed Operational Checkpoint Gate (Strictly Separate from Phase 17 — NOT numbered `Phase 17A`)** — Preserves strict monotonic phase progression (`Phase 15 -> Checkpoint S1 -> Phase 16 -> Phase 17`) so Phase 16 redesign acts on live, database-backed features while leaving **production migration (`hwdrypkvszwrcraujctw`) exclusively inside Phase 17**.  
**Status**: **PROPOSED (`ADR-009` — Pending Project Owner Approval)** *(When approved, shares M6's single staging rollout; remote staging execution requires explicit operator authorization).*  
**Dependencies**: Project Owner approval of `ADR-009` + Phase 15 completion + explicit staging migration/deploy authorization.

> [!WARNING]
> **Critical Empirical Catch — Staging Schema Lag (Inferred `Phase 12` vs `Phase 14`)**:  
> Contrary to earlier roadmap assumptions, remote Staging (`ubqgvhcfmrvnmrbllcom`) is **last known/inferred to sit at Phase 12 (`20261106153000`)** (pending M6 read-only live `schema_migrations` inspection). Phase 13 (`20261106160000`) and Phase 14 (`6` migrations `20261108*`–`20261109000000`) have been verified **only** against local PostgreSQL 17 (`127.0.0.1:54332`). M6 / Checkpoint S1 must safely replay both cumulative catch-up batches under mandatory pre- and post-migration safety prerequisites **before** deploying Phase 15+ frontend bundles.

#### Mandatory Decoupled Execution Protocol & Staging Migration Safety Prerequisites (5 Steps):
1. **Step 1 — Explicit Staging Authorization, Backup Verification, Live Ledger Inspection & Recovery Plan**:
   - Confirm staging project target (`ubqgvhcfmrvnmrbllcom`; verify production `hwdrypkvszwrcraujctw` is never referenced).
   - **Backup Verification**: Take a manual logical backup (`pg_dump`) of staging strictly prior to DDL execution AND verify it is non-empty, structurally valid, restorable, and paired with recorded pre-migration table row counts.
   - **Live Ledger & Migration Compatibility Inspection**: Run read-only inspection of live `ubqgvhcfmrvnmrbllcom` `supabase_migrations.schema_migrations` ledger (verifying inferred Phase 12 baseline), existing constraints/triggers/RPC signatures, row data, and staging demo bindings (`20261106153000`) before executing Batch A or Batch B to detect any conflicts or drift.
   - **Recovery Plan**: Author and review a concrete contingency recovery plan (restore-from-verified-dump procedure + pre-tested reverse-DDL rollback steps + failed-batch halt rules) *prior* to applying any SQL migration.
2. **Step 2 — Decoupled Staging Database Migrations & Post-Migration Phase 13/14/15 Invariant Verification**:
   - Apply SQL migrations *before* deploying application bundles:
     - **Batch A (Catch-Up)**: Phase 13 (`20261106160000_phase13_database_foundations.sql`) + Phase 14 M1–M5 (`20261108100000` through `20261109000000`).
     - **Batch B (Phase 15)**: Approved Phase 15 migrations cleanly verified in order.
   - Issue `NOTIFY pgrst, 'reload schema'` and execute **Post-Migration Phase 13/14/15 Invariant Verification** on staging (**dynamic `pg_catalog.pg_tables`/`pg_policies` RLS check across all `33` public tables** since `check_table_rls()` checks only 10 Phase 1 tables, Phase 13 `repair_facilities`, `facility_memberships`, KYC admin locks, `technician_reviews`, digital handover; plus Phase 14 `facility_bay_reservations`, `is_immobile` locks, `RCP-TB-*` drop-off receipt RPCs, `repair_assignment_history`, `technician_id` DAC column revocations & OCC dispatch, and Phase 15 Option A/custody separation) *before* proceeding to Step 3 deployment.
3. **Step 3 — Staging App Deployment (`build:staging`) & Controlled Fixture Seeding**:
   - Build and deploy Vercel Preview (`scripts/vercel-build.mjs` -> `npm run build:staging`, noting `vercel.json` has `"git": { "deploymentEnabled": false }`).
   - Seed controlled, realistic test fixtures across **Farmer**, **Technician**, **Workshop Owner/Manager**, and **Service Centre Admin** staging personas so every queue, drop-off receipt, quote, preventive alert, and checklist state is inspectable (preserving Phase 14 deferred staging QA tracker governance).
4. **Step 4 — Comprehensive Multi-Portal Functional Audit & Screenshot Capture**:
   - Inspect live staged routes across all personas: **Farmer Portal** (`/farmer/*`), **Technician Workbench** (`/technician/*`), **Service Centre / Admin Operations** (`/admin/*` + `/service-centre` redirect), and **Public Entry / Homepage** (`/`, `/login`, `/register/*`).
   - Audit navigation links, forms, dialogs, tables, loading states, empty states, error boundaries, `PrototypeStatusCard` feature accuracy (updating obsolete *"Still under development"* items), `Shell` offline indicator behavior, and IndexedDB/SW multi-user switching.
   - Capture systematic desktop + mobile screenshots (`320px/375px` & `1280px`) and build the **Interface Coverage & Functional Gap Ledger** feeding Phase 16.
5. **Step 5 — Pre-Redesign Triage & Exclusive Production Isolation Boundary**:
   - **Functional blockers** (broken actions, missing forms, RPC errors, leaked errors, broken permissions) are fixed and re-verified on staging *before* exiting Gate S1.
   - **Pure visual/layout/information-architecture polish items** are logged directly into Phase 16's UI/UX backlog.
   - **Preserved Invariants**: Production (`hwdrypkvszwrcraujctw`) remains **100% air-gapped and untouched** (exclusive to Phase 17); Phase 14's four deferred staging QA items (`Deferred M2-QA-01` through `M2-QA-04`) remain formally tracked for **Phase 17** execution and are never silently closed here.

---

### Phase 16: Complete UI/UX Redesign, Interactive Polish & Responsive Localisation
**Goal**: Execute a complete frontend UI/UX redesign and responsive polish pass grounded directly in the live staged product and screenshot/coverage ledger captured in Checkpoint S1—elevating usability, visual hierarchy, and mobile field ergonomics without altering backend business logic or weakening security.  
**Status**: **PLANNED**  
**Dependencies**: Phase 15 completion + Checkpoint S1 pass & screenshot/coverage inventory.

#### Scope & Requirements:
1. **Redesign Grounded in Staged Reality (Zero Backend Feature Sprawl)**:
   - Covers every verified user surface from Gate S1: **Farmer Portal** (`/farmer/*`), **Technician Workbench** (`/technician/*`), **Service Centre / Admin Operations** (`/admin`, `/admin/facilities`, `/admin/technicians`, `/admin/parts-desk`, `/admin/repair/$id`, plus `/service-centre` redirect), and **Public Homepage (`/`)** + auth entry (`/login`, `/register/*`).
   - **Strict Guardrail**: Phase 16 must **not** turn into a backend feature-development phase. Existing PostgreSQL contracts, RPC signatures, RLS/DAC security policies, state machines, `is_immobile` locks, Haversine ban, and consent invariants must remain 100% intact.
2. **Public Homepage Redesign & Subsequent Trilingual Localisation (`/`)**:
   - Strictly follow two-stage sequence on `/`:
     1. Redesign visual hierarchy, agrarian value proposition, persona entry points, and remove/update stale `PrototypeStatusCard` claims.
     2. Implement trilingual localisation (`en`, `hi`, `mr`) against the finalized redesigned homepage with accessible language toggle and automated dictionary parity tests.
   - *Phase Boundary Invariant*: Phase 12 localized Farmer Portal routes only; `/` localisation executes here after homepage redesign.
3. **Navigation Simplification & Information Architecture**:
   - Declutter cross-portal header/nav structure, unify breadcrumb/back-navigation ergonomics, standardize action priority (primary vs secondary vs destructive/cancellation actions), and resolve missing component gaps identified in Gate S1.
4. **Component Hierarchy, Forms, Dialogs, Tables & Visual Language**:
   - Unified high-contrast daylight-readable palette (`soil`, `primary`, `accent`, `warning`), consistent card/badge/chip/modal/sheet styling across portals.
   - Streamlined breakdown intake wizard, 7-step tracking stepper, itemized `<QuoteComparison />` diff views, Workshop Operations Desk (`/admin/facilities`), Technician checklists, Preventive Maintenance & Conflict Drawer UX, and responsive Service Centre tabular views.
5. **Responsive Mobile-First Layouts (`320px–375px`+) & Devanagari Resilience**:
   - Zero horizontal overflow or text clipping across `320px`, `375px`, `414px`, `768px`, `1024px`, and `1440px` viewports.
   - Enforce minimum $\ge 44\text{px} \times 44\text{px}$ tap targets for outdoor field workers with wet/gloved hands.
   - Ensure `Noto Sans Devanagari` ligature/conjunct integrity and 20%–40% Hindi/Marathi text-expansion resilience.
6. **UI State Polish & Continuous Verification (`TEST-16-01` – `TEST-16-06`)**:
   - Domain-matched skeleton loaders, clear empty states with primary CTAs, accessible error retry cards, WCAG 2.1 AA contrast checks, and regression verification confirming Phase 14/15 security & business invariants remain unbroken.

---

### Phase 17: Master System-Wide QA, Independent Security Audit & Exclusive Production Release Gate
**Goal**: Execute final end-to-end system regression, the deferred Phase 14 staging QA protocol, a proposed independent 13-point Security, Privacy & Offline Audit (`ADR-010` — Pending Project Owner Approval), provisional production build/performance certification, and exclusive governed production cutover (`hwdrypkvszwrcraujctw`).  
**Status**: **PLANNED — EXCLUSIVE PRODUCTION RELEASE GATE**  
**Dependencies**: Phases 11 through 15, Checkpoint S1, and Phase 16 UI/UX Redesign all verified complete.

> [!IMPORTANT]
> **Single Cohesive Final Release Phase (No Phase 18 Needed — Proposed under `ADR-009` / `ADR-010`)**:  
> Under proposed **ADR-009** and **ADR-010** *(Pending Project Owner Approval)*, **Checkpoint S1** handles pre-redesign staging exposure strictly *before* Phase 16 (separate from Phase 17, avoiding an out-of-order `17A -> 16 -> 17B` split), continuous security engineering (Layer 1) runs inside every milestone, and **Phase 17** consolidates master regression, the Independent Final Security Audit (Layer 2), and exclusive production cutover into one unambiguous release gate.

#### Workstream A — Complete System Regression & Deferred Phase 14 QA (`M2-QA-01..04`):
1. **Multi-Role End-to-End Scenarios**:
   - **Scenario 1 (Standard Doorstep Lifecycle)**: Farmer intake -> Gemini fail-closed visual diagnostics -> Workshop-origin OSRM matching -> Tech acceptance -> Quote v1/v2 approval -> Depot parts requisition/handoff & `WAITING_FOR_PARTS` -> Load testing sign-off -> Immutable `service_history` (`INV-TB-*`) -> Verified review.
   - **Scenario 2 (Immobile Emergency)**: `is_immobile = true` locks out drop-off at UI and DB levels; doorstep dispatch completed.
   - **Scenario 3 (Workshop Drop-Off Lifecycle)**: Capacity-checked `drop_off_approved` booking -> bay reservation -> `RCP-TB-YYYYMMDD-XXXX` check-in receipt -> completion/clearance -> digital handover & collection release.
   - **Scenario 4 (Governed Cancellation & Reassignment)**: Farmer cancellation request -> technician work-hold -> Service Centre review; plus M5 `admin_dispatch_technician` OCC & reassignment access revocation.
   - **Scenario 5 (Preventive Maintenance & Offline Sync)**: Hour logging, seasonal Vidarbha triggers, 1-click preventive booking, offline checklist/note queueing, and idempotent replay + conflict handling.
2. **Formal Execution of Phase 14 Deferred QA Register**:
   - Execute and formally document `Deferred M2-QA-01` (Farmer candidate routing & Option C ranking), `Deferred M2-QA-02` (Technician route estimate & rural disclaimer), `Deferred M2-QA-03` (OSRM outage simulation), and `Deferred M2-QA-04` (Staging vs local technician identity reconciliation).

#### Workstream B — Proposed Independent Final Security, Privacy & Offline Audit (`ADR-010` — Pending Approval; 13 Mandatory Checks):
1. **Complete RLS Coverage**: Verify 100% of PostgreSQL public tables (`23` baseline tables + approved Phase 15 additions) enforce restrictive RLS with zero unguarded public/authenticated reads or writes.
2. **RPC & `SECURITY DEFINER` Hardening (Forward Migrations Only)**: Audit *all* new and legacy RPCs (explicitly evaluating historical applied exceptions like `20261103120000_phase11_visual_defect_diagnostics.sql` using `SET search_path = public, pg_temp`) for strict `SET search_path = ''`, explicit `REVOKE ALL`/`GRANT EXECUTE`, `current_profile_id()`, `current_user_role()`, and role/ownership assertions. **Historical `SECURITY DEFINER` functions already applied in migration history must be hardened strictly through new forward migrations, NEVER by rewriting or editing already-applied migration files.**
3. **Cross-Role & Cross-User Isolation**: Farmer-to-farmer, unassigned technician, former technician post-reassignment (`quotes`, `quote_items`, `service_centre_part_requests`, `repair_requests`), workshop `OWNER` vs `MANAGER` vs `TECHNICIAN` separation, and zero admin read access to `profile_auth_secrets`.
4. **Auth & Session Security**: Verify GoTrue/Supabase Auth profile decoupling (`profiles.id != auth.uid()` invariant), zero Clerk compatibility remnants, clean session expiry, and complete in-memory/query/IndexedDB/SW purge on logout/switch.
5. **Input Validation & SQL Injection Resistance**: Verify Zod request validation across all Nitro `/api/*` endpoints, strict parameterization in SQL/RPCs, and rejection of forged enums/negative quantities/malformed UUIDs.
6. **Privilege Escalation & DAC Column Protection**: Confirm direct table updates to protected columns (`role`, `is_verified`, `kyc_verified`, `drop_off_approved`, `technician_id`, `operating_hours` if server-gated) fail closed at PostgreSQL DAC/trigger layer.
7. **Privacy Boundaries & Minimal Data Exposure**: Exact GPS gated strictly to assigned technician/admin; wholesale parts counts/costs quarantined from farmers; zero full Aadhaar/ID uploads stored; no exact street/GPS exposure in unassigned public/queue feeds.
8. **Database Integrity & Concurrency Stress**: Concurrent bay reservations, parts handoffs, quote revisions, and technician reassignments tested under `FOR UPDATE` locking and OCC tokens with zero double-booking or negative stock.
9. **Offline Cache, Service Worker & IndexedDB Privacy**: Verify user-scoped cache keys (`profile_id`), exclusion of auth tokens/`profile_auth_secrets`/unassigned GPS, bounded cache sizes, and clean destruction on logout/user switch/`reset_demo_data()` on shared rural phones.
10. **Idempotent Mutation Replay & Conflict Resolution**: Verify duplicate `client_mutation_id` replays cause zero duplicate timeline/notes/actions, and stale queued writes against reassigned or `CANCELLATION_REQUESTED`/`CANCELLED` repairs fail closed into user-visible conflict review.
11. **API & Environment Secret Hygiene**: Scan client bundles (`.vercel/output`, `dist`) and `.env*` templates confirming zero `VITE_` leakage of `GEMINI_API_KEY`, `GROQ_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_MAPS_SERVER_KEY`, `CRON_SECRET`; validate timing-safe Bearer checks on `/api/health`.
12. **Storage Policies & Media Bounds**: Verify Supabase Storage bucket RLS policies, signed/private access rules, MIME type checks, and $\le 4\text{ MB}$ photo caps.
13. **Deployment Config & Production Hygiene Scrub**: Confirm zero hardcoded demo UUIDs/emails in production DDL routines (`20261106153000` staging-only excluded/rewritten) and `$0.00` free-tier compliance across all configs.

#### Workstream C — Provisional Performance, Bundle & Quality Sign-Off:
- **Provisional Build Performance Targets** (until repeatable clean-environment multi-run baseline measurements establish final release thresholds): clean `npm run build:production` provisionally targets **SSR bundle `< 2.0s`** and **total clean build `< 10.0s`** (informed by Phase 14 closure's single recorded Vite 8 + Nitro run of `1.32s SSR / 3.35s–3.42s client`, replacing earlier unrealistic `< 2.0s` total-build target).
- `100%` passing automated suite (`npm test`, 0 failed, 0 skipped) + clean lint on changed surfaces + zero React hydration/runtime/console errors across all portals.

#### Workstream D — Exclusive Governed Production Cutover (`hwdrypkvszwrcraujctw`):
- **Production Isolation Invariant**: Production remains strictly air-gapped and untouched through Phases 1–16 and Checkpoint S1; migration ledger currently unverified (direct prod queries prohibited during development).
- **Accurate Migration Inventory Classification**:
  - *Authored Forward Migrations on Disk (`Phases 11–14`, Pending Production Verification)*:
    - Phase 11: `20261103120000_phase11_visual_defect_diagnostics.sql` *(uses `assessment->visualDiagnostics` JSONB on `repair_requests`, NOT a separate diagnostics table; never edit this historical applied file in-place—deliver any `SET search_path` hardening strictly via a new forward migration if flagged during security audit)*.
    - Core Security/Parts/RPC Catch-up: `20261104100000_profile_security_separation.sql`, `20261104110000_complete_phase9_parts_desk_rpcs.sql`, `20261104120000_complete_phase9_realtime_and_eta.sql`, `20261104130000_complete_phase5_3_technician_registration_notification.sql`.
    - Phase 12 *(STAGING-ONLY — Do NOT apply verbatim to Production)*: `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` *(paired staging UUIDs/emails must be excluded or rewritten safely without synthetic IDs)*.
    - Phase 13: `20261106160000_phase13_database_foundations.sql`.
    - Phase 14 M1–M5: `20261108100000_phase14_smart_dispatch_and_dropoff.sql`, `20261108180000_phase14_m3_strict_dropoff_integrity.sql`, `20261108210000_phase14_m4_atomic_dropoff_reservation.sql`, `20261108220000_phase14_m4_submit_dropoff_hardening.sql`, `20261108223000_phase14_m4_concurrency_and_admin_integrity.sql`, `20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql`.
    - *Implemented Phase 15 M1 Migration*: `20261110000000_phase15_m1_hours_lifecycle_auth.sql` *(verified locally on clean + upgrade PG17; hosted `auth.users` trigger ownership gate checked prior to Staging/Prod apply)*.
    - *Planned Future Migrations (Phase 15 M2–M5, Reconciled in M6 / Gate S1)*: preventive rules/advisories/alerts/external logs, service packages & repair extensions, checklist items, and offline idempotency receipts (no speculative filenames/timestamps assigned prior to milestone authoring), reconciled in M6 alongside staging catch-up.
    - Optional Phase 17 forward security-audit remediation migration (if any historical RPC hardening or cleanup is identified; never rewriting applied history).
- **Free-Tier Backup Verification, Compatibility Inspection & Rollback ($0.00 Constraint)**:
  - Manual local `pg_dump` logical backup taken and verified non-empty/restorable strictly before production cutover (zero paid PITR), alongside pre-cutover compatibility inspection against `hwdrypkvszwrcraujctw`.
  - Pre-tested reverse DDL rollback scripts paired to every applied production migration.
  - Safe column whitelists & `PGRST202` schema-cache resilience verified; execute `scripts/production-smoke-test.mjs` immediately post-cutover.

---

## Proposed Cross-Cutting Governance: Two-Layer Security Model (`ADR-010` — Pending Project Owner Approval)

Existing Phase 1–14 continuous RLS/DAC security discipline continues on every milestone. Under **Proposed `ADR-010` *(Pending Project Owner Approval — [`.planning/DECISIONS.md`](DECISIONS.md))***, TerraByte proposes structuring security governance into two complementary layers rather than deferring security checks to Phase 17:

1. **Layer 1 — Continuous Per-Milestone Security Enforcement (Every Phase & PR)**:
   - Every table/migration in Phase 15+ ships with RLS enabled, least-privilege policies, `SET search_path = ''`, explicit `REVOKE`/`GRANT` permissions, `current_profile_id()`/`current_user_role()` identity checks, and negative cross-role/cross-user tests verified locally before milestone sign-off.
   - Offline features cannot be signed off without user-scoped cache isolation and fail-closed replay conflict tests.
   - Phase 16 frontend changes must pass security regression checks proving zero leakage of internal depot costs, unassigned GPS, or bypass of server/DB guards.
2. **Layer 2 — Independent Final Release Security & Privacy Audit (Phase 17 Workstream B)**:
   - Dedicated adversarial audit evaluating cross-phase interactions (offline cache + M5 reassignment + cancellation + staging/legacy RPC drift + `VITE_` env exposure + production script scrubbing) before production migration approval. Any hardening of historical `SECURITY DEFINER` functions must use **new forward migrations only**, **never** rewriting already-applied migration history.

---

## Master Progress Table

| Phase | Description | Deliverables / Milestone | Status | Verification Evidence |
| :--- | :--- | :--- | :---: | :--- |
| **Phase 1** | Codebase Cleanup & Doc Reset | Baseline cleanup, TanStack Start + Vite 8 | Completed | Baseline commit |
| **Phase 2** | Domain Database & Security | PostgreSQL 17 schema, initial RLS | Completed | Schema migrations |
| **Phase 3** | Repair & Quote Workflows | Breakdown intake, quote state machine | Completed | Core workflows verified |
| **Phase 4** | Operations & Notifications | Queues, toast alerts, dispatch board | Completed | Real-time events verified |
| **Phase 5.1**| Account Lifecycle & Deletion | Profile settings, atomic deletion RPC | Completed | Commit `a6ff2de` |
| **Phase 5.2**| Demo Hygiene & Reset RPC | Dual-key atomic `reset_demo_data()` | Completed | Persona isolation verified |
| **Phase 5.3**| Notification Polish | Copy alignment, bounded 25-item queries | Completed | Toast & query verification |
| **Phase 5.4**| Cancellation Approval | Governed cancellation, work-holds | Completed | Commit `d39d821` |
| **Phase 5.5**| Chat & Quote Revision | `<RepairChat />`, quote diffing | Completed | Canonical `TB-4489` |
| **Phase 5.6**| Completion & Service History | Auto-commit `service_history`, Closed tabs | Completed | Immediate commit verified |
| **Phase 6** | Production Hardening & SEO | Error boundaries, lightbox modal, SEO | Completed | Commit `27a1e69` |
| **Phase 7** | Realtime Coalescing & OCC | 300ms coalescing, OCC version guards | Completed | Commit `91b7c83` |
| **Phase 8** | Route Logistics (OSRM) & Health | Bearer `/api/health`, Nagpur tahsil OSRM | Completed | Commit `b4e4289` (21 tests) |
| **Phase 9.1**| Service Centre Parts Pickup | Depot inventory, pickup requisitions | Completed | 105 tests passed at closure |
| **Phase 9.2**| Stock Movements & Sales | Movement ledger, sales history, catalog IDs | Completed | Verified in historical suite |
| **Phase 9.3**| Unavailable Parts & ETAs | Sourcing ETAs, `parts_hold` synchronization | Completed | Verified in historical suite |
| **Phase 9.4**| Parts Notifications | Role-specific parts alerts & boundaries | Completed | Verified in historical suite |
| **Phase 10** | Profile Security Separation | Decoupled `profiles`, `profile_auth_secrets` | Completed | 28 tests passed at closure |
| **Phase 11** | Visual Defect Diagnostics (AI) | Gemini 3.5 Flash-Lite, `<DefectAnnotationCanvas />`, `<VisualDefectDiagnosticViewer />`, fail-closed consent, fail-open breakdown submission, staging separation | **Completed** | 160 tests passed at closure, 24 staging checks, 18 real-image checks, 8 consent checks |
| **Phase 12** | Multilingual Farmer Experience | Trilingual Farmer UI (English, Hindi, Marathi), Noto Sans Devanagari, voice input preserved, staging reset paired auth | **Completed** | 171 tests passed at closure, 15/15 responsive viewports, staging demo reset verified |
| **Phase 13** | Technician Trust & Workshops | `repair_facilities`, `facility_memberships` (OWNER/MANAGER/TECHNICIAN), registered workshop location, in-person KYC, admin AI approval, verified ratings, digital handover & collection | **Completed** *(Local Verified; Pending Proposed Gate S1 Staging)* | M1–M5 commits + M6 integration QA verified at Ph 13 closure (299 tests); remote staging migration queued for proposed Gate S1 |
| **Phase 14** | Smart Dispatch & Routing | Registered workshop OSRM routing, Haversine ban, Doorstep vs Drop-off, Immobile lock, bay capacity, manual technician dispatch & reassignment | **Closed with Deferred Items** | Milestones 1–5 formally signed off by user approval (430 documented workspace tests passed at Ph 14 closure; not rerun in docs pass); 4 QA items (`M2-QA-01..04`) deferred to Phase 17 |
| **Phase 15** | Preventive Maintenance, Offline & Reconciliation | Stage 1–3 Option-B 46-migration clean-install parity + **M1 COMPLETED** (`#47`–`#50`, `equipment_hour_logs`/`corrections`, server lifecycle & decline RPCs, DAC/3-layer guard, Strategy B auth, EN/HI/MR UI, `TEST-15-01A..I`) + **M2 COMPLETED** (`#51`, `maintenance_profile` `'AUTO'\|'THRESHER'`, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`, inactive-by-default rules/advisories per `M2-D1`, `'TRACKING'` carryover, EN/HI/MR UI, `TEST-15-02A..H`) + **M3 COMPLETED** (`#52`, `preventive_service_packages`, `repair_requests` preventive extensions + `M3-D2` spoofing guard/DAC, `book_preventive_service_package()`, `<PreventivePackagesCard />` + `/farmer/repair/$id` scope + `PrototypeStatusCard` [`M3-D3=3A`], `TEST-15-03A..G`) + **M4 COMPLETED** (`#53`, `checklist_templates` & `repair_checklist_items`, `seed_repair_checklist()`/`update_repair_checklist_item()`/`add_custom_checklist_item()`/`get_repair_checklist()`, `complete_repair()` `CHECKLIST_INCOMPLETE`, IndexedDB `v1` read cache + `public/sw.js` + purge hooks, `<TechnicianChecklistPanel />` + `<FarmerChecklistSummaryCard />`, `TEST-15-04A..04E`) + **M5 COMPLETED** (`#54` `20261112120000`, `offline_mutation_receipts`, `repair_notes.is_internal`, `replay_offline_*` / `prune_old_offline_mutation_receipts()`, IndexedDB `v2` `mutation_outbox`, FIFO RPC `sync-queue.ts` strictly restricted to `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE`, `<SyncOutboxDrawer />`, `Shell` counters, `PrototypeStatusCard` M5 copy, `TEST-15-05A..05E`); **M6 PENDING** (staging env reconciliation) | **In Progress — M1–M5 Completed Local PG17** *(`M6 Pending`)* | Clean `#01..#54` (Topologies A & B) + clean upgrade (`C2`) PG17 verified (`512 / 512` tests across `31` suites, `33/33` public table RLS); reports & QA checklists in `docs/audits/phase-15/` |
| **Gate S1** | Pre-Phase 16 Staging Exposure | Binds to M6's **single cumulative staging rollout**: staging backup verification + read-only live `schema_migrations` ledger & compatibility inspection + recovery plan -> staging DB catch-up (`ubqgvhcfmrvnmrbllcom`, inferred Ph 12) & **dynamic `33`-table RLS** + Phase 13/14/15 invariant verification -> `build:staging` deploy, seeded multi-portal inspection & screenshots | Proposed *(`ADR-009` — Pending Approval; Gates M6/S1 Staging Only)* | Strictly separate from Phase 17 (NOT Phase 17A); depends on `ADR-009` approval, Phase 15 completion & explicit staging authorization; Prod untouched |
| **Phase 16** | Complete UI/UX Redesign & Polish | Full UI/UX redesign grounded in Gate S1 across Farmer, Tech, Admin/Service Centre & `/` Homepage (EN/HI/MR), nav/IA & mobile polish | Proposed Sequence *(`ADR-009`)* / Planned | Depends on Phase 15 + Gate S1 completion (zero backend feature additions) |
| **Phase 17** | Master QA, Security Audit & Prod Release | E2E regression, `M2-QA-01..04`, proposed 13-point Independent Security Audit (`ADR-010`, forward-migration-only legacy hardening), provisional build targets (`< 2.0s` SSR / `< 10.0s` clean build pending baseline), exclusive governed prod cutover (`hwdrypkvszwrcraujctw`) | Planned *(Exclusive Release Gate)* | Exclusive final production migration & release gate |

---

*Roadmap updated: 2026-11-25 — Recorded Stage 1–3 Clean-Baseline Parity & **Phase 15 Milestones M1–M5 Completion (`#47`–`#54`, `512 / 512` tests across `31` suites on Topologies A, B & C2 PG17, `33/33` public table RLS; reports & manual QA checklists under `docs/audits/phase-15/`)**; M2/M3/M4 rules, advisories, packages & templates inactive-by-default (`M2-D1` / `M4-D1`) until OEM/ICAR & agronomy archival before seed activation; `M6` Pending, `ADR-009` / `ADR-010` Pending Project Owner Approval, Prod Exclusive to Phase 17 (`phase-15` working tree atop `034c377`)*