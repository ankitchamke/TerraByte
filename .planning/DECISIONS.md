# TerraByte — Architecture Decision Records (ADRs) & Open Questions

## Overview

This document records the architectural decision records (ADRs) governing TerraByte, capturing context, rationale, and consequences for approved product architecture. It also catalogs open architectural questions requiring stakeholder decision.

> [!IMPORTANT]
> **Implemented ADRs vs. Pending Phase 15 Product Decisions & Proposed Governance Revisions**:  
> - **ADR-001 through ADR-008** were implemented across **Phases 12–14** (`Phase 12`: ADR-006 Farmer UI; `Phase 13`: ADR-001, ADR-004, ADR-007, ADR-008; `Phase 14`: ADR-002, ADR-003, ADR-005). Phase 13 and Phase 14 are locally verified and queued for remote staging catch-up under proposed **Checkpoint S1**, while `Deferred M2-QA-01..04` remain assigned to **Phase 17**.  
> - **ADR-009 and ADR-010** are **Proposed / Pending Project Owner Approval** covering the revised **Checkpoint S1**, **Phase 16**, **Phase 17**, and **Two-Layer Security Governance** sequence. Nothing in ADR-009 or ADR-010 should be treated as formally approved prior to stakeholder sign-off.  
> - **Phase 15 Engineering Designs & Unresolved Product Decisions (`#27–#35`)** also remain **UNAPPROVED**; discovery hypotheses must not be treated as approved requirements until stakeholder sign-off.

---

## Architecture Decision Records (ADRs)

### ADR-001: Shared Workshops & Facility Membership Architecture
- **Status**: **Implemented in Phase 13 (Local Verified; Remote Staging Catch-Up Queued in Checkpoint S1)**
- **Context**: Previously, technician records treated workshops as unstructured text, and the Nagpur Service Centre acted as the sole implicit facility. Real-world agrarian repair in Vidarbha involves independent local physical workshops with owners, managers, and multiple employed mechanics.
- **Decision**: 
  1. Introduce an independent `public.repair_facilities` table representing physical repair workshops across Vidarbha.
  2. Separate facility ownership from technician membership. The owner/manager (`owner_profile_id`) manages the facility profile, operating hours, and technician team.
  3. Technicians belong to a workshop via `public.facility_memberships` with explicit roles: `OWNER`, `MANAGER`, and `TECHNICIAN` (`status = 'ACTIVE'`). A technician does **not** automatically become a workshop administrator.
  4. Public drop-off certification (`drop_off_approved`) is controlled exclusively by Service Centre administrators. Workshop owners cannot self-certify their facility for public farmer drop-offs.
  5. **Registered Workshop Location Rule**: The technician's physical operational base is their registered workshop location (`repair_facilities.latitude/longitude`). There is **NO mandatory or continuous live GPS tracking of technicians**. All distance, dispatch matching, and travel estimates originate from the registered workshop coordinates.
- **Consequences**:
  - Requires clean RLS policies distinguishing owner management rights from technician membership rights in `facility_memberships`.
  - Decouples technician profiles from facility administration.
  - Respects technician privacy and works reliably in low-connectivity rural environments without live GPS tracking.
- **Target Phase**: Phase 13 (Technician Trust, Shared Workshops & Accountability).

---

### ADR-002: Immobile Agricultural Machinery Service Protocol
- **Status**: **Implemented in Phase 14 M3 (Local Verified; Remote Staging Catch-Up Queued in Checkpoint S1)**
- **Context**: Agricultural tractors and implements frequently suffer catastrophic mechanical immobilizations (engine seizure, axle shearing, wheel/hub failure, differential lock) directly in muddy fields. Farmers cannot transport immobile multi-ton machinery to distant workshops without heavy commercial equipment.
- **Decision**:
  1. If a farmer flags a machine as completely stopped (`is_immobile = true`), the system **locks the service delivery mode strictly to Doorstep / On-Field Service**.
  2. Workshop Drop-Off is strictly disabled in the intake wizard.
  3. The farmer is explicitly warned not to attempt hazardous road towing or field haulage.
  4. An eligible technician travels from their registered workshop directly to the farmer's field location.
  5. Commercial flatbed / heavy towing dispatch is explicitly deferred post-hackathon.
- **Consequences**:
  - Enforces field safety for rural operators.
  - Simplifies intake state machine by removing unfeasible drop-off options.
- **Target Phase**: Phase 14 (Smart Dispatch & Emergency Response).

---

### ADR-003: Workshop Bay Capacity Management & Drop-Off Limits
- **Status**: **Implemented in Phase 14 M1/M4 (Local Verified; Max Cumulative Extension Cap Deferred per User Direction)**
- **Context**: Rural repair shops have limited physical yard/bay capacity for large tractors and harvesters. Overcrowding leads to extended repair backlogs, parts misplacement, and field delays.
- **Decision**:
  1. Every repair facility has a configurable `max_equipment_capacity` field.
  2. Active workshop repairs are tracked dynamically (`current_active_repairs`).
  3. When `current_active_repairs >= max_equipment_capacity`, the workshop is flagged as *"At Capacity"* and excluded from receiving new farmer drop-off bookings.
- **Consequences**:
  - Prevents workshop yard congestion and machine abandonment.
  - Distributes repair load across available district facilities.
- **Target Phase**: Phase 14 (Smart Dispatch & Emergency Response).

---

### ADR-004: Privacy-Conscious In-Person Physical KYC Verification
- **Status**: **Implemented in Phase 13 M3 (Local Verified; Remote Staging Catch-Up Queued in Checkpoint S1)**
- **Context**: Verifying technician identity and workshop legitimacy is essential for farmer trust, but collecting and storing full 12-digit Aadhaar numbers or identity document scans introduces severe regulatory, privacy, and security liabilities.
- **Decision**:
  1. Zero full 12-digit Aadhaar numbers or government identity scans shall ever be uploaded, stored, or queried in TerraByte.
  2. KYC verification is conducted **physically in-person** at the central Nagpur Service Centre. Technicians present physical government credentials and workshop trade licenses to authorized officers.
  3. Account approval is executed via an admin-only SECURITY DEFINER RPC `public.verify_technician_kyc()`.
  4. The database stores strictly verification metadata: timestamp, verifying admin profile ID, and optional non-reversible cryptographic hash / last-4 digits for audit purposes.
- **Consequences**:
  - 100% compliance with identity privacy and data protection principles.
  - Eliminates external KYC vendor costs and API failure points, honoring the $0.00 free-tier constraint.
- **Target Phase**: Phase 13 (Technician Trust, Shared Workshops & Accountability).

---

### ADR-005: Authoritative OSRM Road Distance Routing & Strict Haversine Ban
- **Status**: **Implemented in Phase 14 M2 (Local Verified; Staging Manual Checks `M2-QA-01..04` Deferred to Phase 17)**
- **Context**: Straight-line (Haversine) distance misrepresents travel in rural Vidarbha due to river crossings, unpaved farm bunds, railway lines, and winding canal routes. Haversine calculations give farmers and technicians false expectations of travel duration.
- **Decision**:
  1. All technician travel distances and ETAs must be calculated authoritatively via the Open Source Routing Machine (OSRM) using actual road networks from the technician's **registered workshop coordinates** (`repair_facilities.latitude/longitude`). There is **NO continuous live GPS tracking of technicians**.
  2. **Strict Haversine Ban**: Straight-line Haversine calculations are **strictly prohibited** from the user interface, technician matching algorithms, and service-radius decisions.
  3. **Graceful Outage Fallback**: If OSRM routing is unreachable, times out, or returns an error, the interface must display:  
     `"Road Distance Temporarily Unavailable"`  
     Under no circumstances shall the application fall back to Haversine in the UI or reject qualified technicians.
  4. **Traffic Disclaimer**: OSRM driving duration is an estimated road driving duration based on standard road speeds without real-time traffic conditions.
- **Consequences**:
  - Provides realistic driving estimates reflecting actual rural road networks.
  - Guarantees deterministic, graceful degradation during upstream network outages.
- **Target Phase**: Phase 14 (Smart Dispatch & Emergency Response).

---

### ADR-006: Multilingual Scope Boundaries (English + Hindi Farmer UI)
- **Status**: **Superseded in part by Amendment below (Implemented in Phase 12 & Staging Verified)**
- **Historical Context**: To maximize accessibility for rural operators while maintaining code maintainability under initial hackathon delivery timelines, linguistic scope was originally bounded strictly to English and Hindi.
- **Original Decision (Historical Baseline)**:
  1. The Farmer Portal (`/farmer/*`, intake wizard, stepper, quotes, fleet) was planned for **English (`en`) and Hindi (`hi`)**.
  2. Configure **Noto Sans Devanagari** typography for Devanagari script integrity.
  3. **Original Marathi Web UI Deferral**: Proposed Marathi web UI localization was deferred from the initial two-language baseline, while preserving speech-to-text Marathi transcription independently via Whisper.
  4. **Voice Transcription Preservation**: Audio speech-to-text input retains Marathi transcription support independently via Whisper / Web Speech API.
  5. Technician and Service Centre administration interfaces remain in English for this release.
- **Consequences**:
  - Maintained tight delivery velocity during early development.
  - Required subsequent scope revisit to serve Vidarbha's core Marathi-speaking farming community.

#### ADR-006 Amendment: Trilingual Farmer Experience (English + Hindi + Marathi)
- **Status**: **Implemented in Phase 12 (Farmer Portal) & Phase 14 (Intake Parity); `/` Homepage Pending Phase 16**
- **Context**: In Vidarbha (Nagpur, Wardha, Amravati, Chandrapur), Marathi is the primary spoken and written language among rural equipment operators. Following the successful completion of Phase 11, the scope for Phase 12 has been officially confirmed as a trilingual farmer experience.
- **Amended Decision**:
  1. **Farmer Portal Languages**: The Farmer Portal (`/farmer/*`, breakdown reporting, tracking stepper, quote review, equipment fleet) shall support **English (`en`)**, **Hindi (`hi`)**, and **Marathi (`mr`)**.
  2. **Administration Scope Invariant**: Technician and Service Centre administration portals remain strictly in **English** for the current scope.
  3. **Typography**: Configure **Noto Sans Devanagari** typography to support native script rendering for both Hindi and Marathi ligatures and conjuncts.
  4. **Voice Transcription Canonical Record**: Groq Whisper Large V3 automatic language detection across Marathi, Hindi, and English remains unchanged. The original spoken language transcript is preserved as the canonical record and is **never** automatically overwritten with machine translations.
  5. **Cost Invariant**: All localization must remain 100% free of cost. Zero paid translation APIs, per-token MT services, or commercial runtime dependencies.
  6. **Architecture**: Lightweight, type-safe dictionary mapping (zero heavy runtime i18n bundle overhead). Language preference is persisted in `localStorage` and optionally synchronized with `profile.preferred_language`.
  7. **Testing & Verification**:
     - Automated dictionary key parity test verifying 100% parity across `en`, `hi`, and `mr`.
     - Mobile responsive verification across 320px–375px viewports ensuring zero overflow or clipping under Devanagari text expansion.
- **Target Phase**: Phase 12 (Farmer Portal) & Phase 16 (Public `/` Homepage post-redesign).

---

### ADR-007: Administrative Approval Gate for AI-Generated Technician Expertise
- **Status**: **Implemented in Phase 13 M3 (Local Verified; Remote Staging Catch-Up Queued in Checkpoint S1)**
- **Context**: AI models can analyze technician repair history and suggest brand and skill tags. However, unverified AI assertions presented as certified claims create liability and erode farmer trust.
- **Decision**:
  1. AI suggestions for technician brand certifications (e.g., *Mahindra Certified, Swaraj Hydraulics*) and skill tags are strictly advisory.
  2. AI-suggested tags **never** automatically become verified profile attributes or appear on public technician profiles.
  3. Suggestions flow to the Service Centre administrative approval workbench.
  4. An administrator must manually review, verify physical credentials, and explicitly sign off before any skill tag is rendered publicly.
- **Consequences**:
  - Protects platform credibility and prevents hallucinated qualifications.
  - Maintains human-in-the-loop governance for all trust-critical attributes.
- **Target Phase**: Phase 13 (Technician Trust, Shared Workshops & Accountability).

---

### ADR-008: Verified-Only Ratings Engine with Null Default Ratings
- **Status**: **Implemented in Phase 13 M4 (Local Verified; Remote Staging Catch-Up Queued in Checkpoint S1)**
- **Context**: Hardcoded default ratings (such as 5.00 stars for newly registered technicians) mislead farmers and dilute the value of genuine technician performance.
- **Decision**:
  1. Reviews and numeric ratings (1–5 stars) can be submitted **only** by farmers who have an immutable, completed `service_history` record associated with the assigned technician.
  2. The default rating for technicians without verified reviews is `NULL`, rendered in the interface as *"New / Unrated"*.
  3. Hardcoded or default 5.00-star ratings are completely banned.
  4. A PostgreSQL trigger atomically recalculates the technician's average rating and total review count upon review INSERT, UPDATE, or DELETE.
- **Consequences**:
  - 100% authentic, tamper-proof reputation system.
  - Protects new technicians from unfair rating penalties while preventing unearned perfect scores.
- **Target Phase**: Phase 13 (Technician Trust, Shared Workshops & Accountability).

---

### ADR-009: Checkpoint S1 Pre-Phase 16 Staging Exposure Gate & DB-Before-Deploy Separation
- **Status**: **Proposed / Pending Project Owner Approval** *(Do not treat as formally approved)*
- **Context**: Executing Phase 16's full UI/UX redesign prior to deploying and inspecting Phase 13–15 functionality on remote staging risks polishing incomplete interfaces or uncovering missing UI workflows mid-redesign. Conversely, running remote staging migrations per-milestone inside Phase 15 multiplies manual operator approvals and exposes half-built UIs, while naming an early gate `Phase 17A` before `Phase 16` breaks monotonic phase numbering (`15 -> 17A -> 16 -> 17B`). Furthermore, remote Staging (`ubqgvhcfmrvnmrbllcom`) still holds Phase 12 (`20261106153000`), lagging local PG17 (`Phase 14`).
- **Proposed Decision**:
  1. Insert a single non-numbered operational checkpoint — **Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Checkpoint** — strictly *between* **Phase 15** and **Phase 16**, completely separate from **Phase 17** (no `17A`/`17B` split across Phase 16, and no Phase 18).
  2. Keep Phase 15 M1–M5 development and testing anchored on local PG17 (`127.0.0.1:54332`) until Phase 15 is complete.
  3. Strictly decouple database migrations from application deployment inside Checkpoint S1 under four mandatory staging migration safety prerequisites:
     - (a) obtain explicit staging authorization, execute **backup verification** (take a manual local `pg_dump` and verify it is non-empty, structurally valid, restorable, with recorded baseline row counts), complete **pre-execution migration compatibility inspection** (inspect live `ubqgvhcfmrvnmrbllcom` migration ledger, constraints, rows, and staging demo bindings), and prepare a written **recovery plan** (restore-from-dump + reverse-DDL contingency runbook);
     - (b) apply Batch A (`Phase 13 + Phase 14` catch-up) and Batch B (approved Phase 15) SQL migrations -> `NOTIFY pgrst, 'reload schema'` -> execute immediate **post-migration Phase 13/14 invariant verification** (`check_table_rls()`, `repair_facilities`, `facility_memberships`, KYC admin locks, `technician_reviews`, `facility_bay_reservations`, `is_immobile`, `RCP-TB-*`, and Phase 14 M5 `repair_assignment_history`/DAC/OCC invariants);
     - (c) deploy `npm run build:staging` to Vercel Preview;
     - (d) seed realistic controlled test fixtures, audit all portals (`Farmer`, `Technician`, `Service Centre / Admin /admin/*`, `/`) + capture screenshots, and resolve functional blockers prior to starting Phase 16 while sending pure visual polish to Phase 16's backlog.
  4. **Production (`hwdrypkvszwrcraujctw`) remains completely untouched and strictly exclusive to Phase 17 Workstream D.** Phase 14's four deferred staging checks (`Deferred M2-QA-01..04`) also remain formally deferred to Phase 17.
- **Expected Consequences (If Approved)**:
  - Guarantees Phase 16 redesigns a live, verified, schema-complete product without delaying local Phase 15 velocity, violating monotonic phase numbering, or risking unverified staging DDL changes.
- **Target Phase**: Proposed Gate between Phase 15 and Phase 16.

---

### ADR-010: Two-Layer Continuous + Independent Final Security Governance
- **Status**: **Proposed / Pending Project Owner Approval** *(Do not treat as formally approved)*
- **Context**: Phase 15 introduces sensitive client-side persistence (Service Worker cache and IndexedDB outbox on potentially shared rural phones) plus replay concurrency against Phase 14 reassignment/cancellation states, while Phase 17 serves as the final production cutover gate.
- **Proposed Decision**:
  1. **Layer 1 (Continuous Per-Milestone Security Gate)**: Every milestone in Phase 15 and every redesign change in Phase 16 enforces RLS, DAC column protections, `SET search_path = ''`, `current_profile_id()`/`current_user_role()`, negative cross-role/cross-user tests, and SW/IndexedDB user-isolation checks locally *before* milestone sign-off.
  2. **Layer 2 (Independent Final Security & Privacy Audit inside Phase 17)**: Phase 17 Workstream B executes a dedicated 13-point adversarial release security audit (covering cross-phase interactions, legacy RPC search-path drift such as `20261103120000`, `VITE_` secret scans, offline privacy, idempotent replay conflicts, storage RLS, and staging-only migration scrubbing such as `20261106153000`) *before* production cutover authorization.
  3. **Immutable Migration History & Forward-Only Hardening**: Any hardening of historical `SECURITY DEFINER` functions already applied in migration history (e.g., `20261103120000_phase11_visual_defect_diagnostics.sql`) must be delivered **strictly via new forward migrations** (`CREATE OR REPLACE FUNCTION` / `ALTER FUNCTION` + `REVOKE`/`GRANT`), **never by editing or rewriting already-applied migration history**.
- **Expected Consequences (If Approved)**:
  - Prevents technical security debt accumulation during Phase 15–16 while guaranteeing an independent pre-production gate inside Phase 17 without spawning an unnecessary Phase 18 or corrupting applied migration ledgers.
- **Target Phase**: Proposed Continuous Discipline across Phases 15–16; Master Gate in Phase 17.

---

## Open Architecture & Product Decisions (`Status: Needs Decision`)

### Part 1: The Original 18 Architecture Review Questions
The following 18 technical and architectural questions from the master architecture review are preserved for stakeholder tracking and Phase 17 audit reconciliation:

1. **Facility Ownership Divergence**: How to enforce in database constraints that `repair_facilities.owner_profile_id` and the `OWNER` membership row in `facility_memberships` never fall out of sync.  
   *Status*: **Needs Decision / Audit Reconciliation (Implemented via Phase 13 triggers/RPCs; verify in Phase 17)**
2. **Owner vs Manager Permissions**: Exact permission boundary between `OWNER` (can edit address, capacity, and delete shop) and `MANAGER` (can invite staff and manage daily bay check-ins, but cannot alter facility metadata).  
   *Status*: **Needs Decision / Audit Reconciliation**
3. **Physical KYC Document Audit Log**: Exact UI controls and validation in the admin KYC console to capture document type and masked last-4 ID without allowing freeform injection.  
   *Status*: **Needs Decision / Audit Reconciliation**
4. **Security Definer Function Hardening**: Auditing all legacy and new `SECURITY DEFINER` RPCs for strict `SET search_path = ''` (active standard for new Phase 14+ RPCs, vs historical applied exceptions such as `20261103120000` `public, pg_temp`) and explicit `REVOKE`/`GRANT` execution permissions. Any hardening of historical `SECURITY DEFINER` functions must be performed **strictly through new forward migrations, never by rewriting already-applied migration history**.  
   *Status*: **Needs Decision — Legacy Audit Scheduled in Phase 17 Security Audit (#2)**
5. **Facility Governance Trigger Protection**: Ensuring PostgreSQL update triggers cannot be circumvented if role resolution returns `NULL` or bypasses PostgREST context.  
   *Status*: **Needs Decision / Audit Reconciliation**
6. **Pre-Check-in Facility Binding**: The exact mechanism for binding `repair_requests.facility_id` when the farmer selects an approved workshop before equipment physically arrives.  
   *Status*: **Implemented in Phase 14 M1/M4 (`reserve_workshop_bay`); verify staging catch-up at Gate S1**
7. **Check-in State Validation**: Ensuring `execute_workshop_checkin` strictly rejects tickets not in `WORKSHOP_DROPOFF` mode or not in `AWAITING_ARRIVAL` state.  
   *Status*: **Implemented in Phase 14 M1/M4 (`execute_workshop_dropoff_checkin`); verify in Gate S1**
8. **Farmer Collection Confirmation**: Whether collection sign-off requires a farmer touch-canvas signature, an SMS OTP, or both.  
   *Status*: **Needs Decision**
9. **Collection Lifecycle Integrity**: Ensuring equipment collection cannot mark a ticket `COMPLETED` unless field/shop testing has passed and `service_history` is generated.  
   *Status*: **Implemented in Phase 13 M5 (`confirm_farmer_equipment_collection`); verify in Gate S1**
10. **Occupancy Invariant Enforcement**: Enforcing capacity limits strictly at check-in rather than silently clamping occupancy counts during downsized workshop capacity.  
    *Status*: **Implemented in Phase 14 M4 (`get_facility_capacity_breakdown`, standby FIFO); verify in Gate S1**
11. **Private Storage Policies**: Specific Supabase Storage bucket RLS policies for intake photos, check-in receipts, and handover signatures.  
    *Status*: **Needs Decision — Audited in Phase 17 Security Audit (#12)**
12. **Pre-Arrival Cancellation Lifecycle**: Authorization rules allowing farmers or admins to cancel a drop-off ticket before arrival without generating receipts or affecting occupancy.  
    *Status*: **Implemented in Phase 14 M1/M4 (`release_cancelled_workshop_equipment`); verify in Gate S1**
13. **Facility vs Technician Reviews**: Whether farmers should review only the assigned technician, or also provide a separate facility rating for the workshop.  
    *Status*: **Needs Decision**
14. **Primary Facility Redundancy**: Whether `technician_profiles.primary_facility_id` should be a distinct preferred base column or derived dynamically from `facility_memberships`.  
    *Status*: **Needs Decision / Audit Reconciliation**
15. **Seeded Facility Verification**: Verifying exact physical street addresses and GPS coordinates for Central Nagpur Agro Depot (MIDC Hingna) before seeding.  
    *Status*: **Needs Decision**
16. **Elimination of Hardcoded UUIDs**: Ensuring migrations contain zero hardcoded user UUIDs (such as staging demo account IDs in `20261106153000`) in production DDL routines.  
    *Status*: **Needs Decision — Audited in Phase 17 Security Audit (#13)**
17. **Hindi Translation Tone & Review**: Reviewing Hindi terminology with native speakers to ensure natural rural phrasing rather than machine translation.  
    *Status*: **Needs Decision**
18. **OSRM Traffic Disclaimer**: Explicitly documenting throughout the UI that OSRM driving duration is an estimated road duration without real-time traffic conditions.  
    *Status*: **Implemented in Phase 14 M2 (`RURAL_TRAFFIC_DISCLAIMER`); verify `Deferred M2-QA-02` in Phase 17**

---

### Part 2: Supplementary Operational Questions
The following additional operational questions identified during subsequent scoping audits are preserved for stakeholder guidance:

19. **Independent Technicians**: Can an independent field mechanic operate on TerraByte without being affiliated with a registered physical workshop entity?  
    *Status*: **Needs Decision**
20. **Multi-Workshop Membership**: Can a single certified technician belong to more than one workshop facility simultaneously, or is membership strictly one-to-one?  
    *Status*: **Needs Decision**
21. **Drop-Off Transit Liability**: In Flow B (Workshop Drop-Off), who holds formal equipment liability during farmer-operated road transit before the official Check-in Receipt (`RCP-TB-xxxx`) is signed?  
    *Status*: **Needs Decision**
22. **Emergency Capacity Override**: Should Service Centre dispatchers have administrative authority to override a workshop's `max_equipment_capacity` limit during peak seasonal breakdown surges (e.g., Kharif sowing peak)?  
    *Status*: **Needs Decision**
23. **Maximum Dispatch Radius**: What is the maximum allowable road distance radius for doorstep technician matching across Vidarbha (e.g., 35 km vs 50 km)?  
    *Status*: **Needs Decision**
24. **Voice Typing Fallback on Low-End Browsers**: On mobile browsers where the native Web Speech API lacks Hindi/Marathi language packs, should voice recording fall back to client-side audio capture with serverless Whisper processing, or revert gracefully to text-only input?  
    *Status*: **Needs Decision**
25. **Minimum Review Quorum**: How many verified reviews must a technician accumulate (e.g., 3 reviews vs 5 reviews) before their numeric star rating is rendered publicly rather than showing *"New / Unrated"*?  
    *Status*: **Needs Decision**
26. **Commercial Towing Integration Scheduling**: In which phase of the commercial post-hackathon roadmap should flatbed/towing vehicle dispatch integrations be scheduled?  
    *Status*: **Needs Decision**

---

### Part 3: Unresolved Phase 15 Product & Architecture Decisions (Discovery Baseline)
The following 9 decisions surfaced during Phase 15 discovery remain **unresolved** and must be decided with the project owner before authoring Phase 15 migrations or feature implementation:

27. **Operating-Hour Update Governance & Meter Corrections**: Who may update machine `operating_hours` (farmer self-reporting at any time vs. technician verified at intake/completion vs. both), and should decreasing meter edits be blocked outright or permitted as bounded typo corrections within an explicit audit trail?  
    *Status*: **Needs Decision**
28. **Service Interval Baseline & Low-Hour Equipment Model**: Should all machinery follow uniform `{50h, 250h, 500h, 1000h}` milestones, or require equipment-type-specific intervals and calendar-day fallbacks (e.g., for seasonal irrigation pumps/sprayers whose hour meters are missing or infrequently updated)?  
    *Status*: **Needs Decision**
29. **Vidarbha Crop Advisory Calendar & Implement Taxonomy Reconciliation**:  
    - Reconcile seasonal windows between `.planning/PROJECT.md` (*Mid-Season Operations: July–September*) and earlier `.planning/ROADMAP.md` (*Mid-Season: August*).  
    - Resolve `Thresher` / implement coverage against PostgreSQL enum `equipment_type` (`"Tractor" | "Harvester" | "Power Tiller" | "Pump" | "Sprayer"`): extend enum/taxonomy or scope preventive rules to current enum values?  
    - Determine regional crop scoping: fixed Vidarbha seasonal calendar views vs. per-equipment `primary_crop` / tahsil targeting?  
    *Status*: **Needs Decision**
30. **Preventive Alert Lead Time & Dismissal Semantics**: What lead-time thresholds trigger alerts (`25h` / `10%` before due hours, or `14–30` days before crop window), and can farmers snooze, dismiss, or record *"serviced externally / locally"* to reset an interval without creating a TerraByte booking?  
    *Status*: **Needs Decision**
31. **Preventive Package Ownership, Pricing & Completion Gate Rules**: Are preventive packages curated static definitions or admin-managed CRUD records; does 1-click booking submit a fixed pre-approved quote/rate or still flow through technician itemized quoting; and must standard preventive services enforce Phase 13 load-test sign-off / digital handover gates?  
    *Status*: **Needs Decision**
32. **Offline Mutation Scope Boundary (Role & Action Allowlist)**: Is Phase 15 offline optimistic mutation queueing restricted strictly to Field Technician Workbench operations (inspection checklists, diagnostic notes, safe status progress), or must it also allow Farmers to queue breakdown reports or hour updates while offline? *(Directly governs whether the premature claim in `Shell` `src/components/tb.tsx#L429-L433` is fulfilled for both roles or corrected).*  
    *Status*: **Needs Decision**
33. **Offline Sync Conflict & M5 Reassignment / Cancellation Policy**: Confirm fail-closed conflict resolution when a technician queues offline checklist/note updates on a ticket that was reassigned (`admin_dispatch_technician` in Phase 14 M5) or placed under `CANCELLATION_REQUESTED`/`CANCELLED` before signal returns (e.g., server rejection -> `"Needs Review / Discarded"` conflict drawer rather than blind overwrite).  
    *Status*: **Needs Decision**
34. **Phase 15 Localization Scope Confirmation (ADR-006 Consistency)**: Confirm that Farmer-facing hour tracking, Vidarbha crop advisories, alerts, and 1-click preventive booking require full EN/HI/MR trilingual parity, while Technician inspection checklists and offline sync diagnostics remain English per ADR-006.  
    *Status*: **Needs Decision**
35. **Bay Reservation Extension Cap Interaction (`STATE.md` #19 Carry-Forward)**: Confirm that Phase 14's deferred maximum reservation extension duration cap (`STATE.md` Open Question `#19`) remains untouched/deferred during Phase 15 unless explicitly resolved for 1-click Workshop Drop-Off preventive bookings.  
    *Status*: **Needs Decision**

---

*Decisions log updated: 2026-11-09 — Reconciled Phases 12–14 ADRs, Added Proposed ADR-009 (Checkpoint S1) & ADR-010 (Two-Layer Security) Pending Project Owner Approval, Logged Phase 15 Decisions `#27–#35`*