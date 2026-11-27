# TerraByte — Architecture Decision Records (ADRs) & Open Questions

## Overview

This document records the architectural decision records (ADRs) governing TerraByte, capturing context, rationale, and consequences for approved product architecture. It also catalogs open architectural questions requiring stakeholder decision.

> [!IMPORTANT]
> **Implemented ADRs vs. Approved Phase 15 Product/Policy Scope & Proposed Governance Revisions**:  
> - **ADR-001 through ADR-008** were implemented across **Phases 12–14** (`Phase 12`: ADR-006 Farmer UI; `Phase 13`: ADR-001, ADR-004, ADR-007, ADR-008; `Phase 14`: ADR-002, ADR-003, ADR-005). Phase 13 and Phase 14 are locally verified and queued for remote staging catch-up under Phase 15 **M6** / proposed **Checkpoint S1**, while `Deferred M2-QA-01..04` remain assigned to **Phase 17**.  
> - **Approved Phase 15 Plan & M1–M5 Completion (`D1–D10` + Option A + `#36–#37` + `M2-D1..D3` + `M3-D1..D3` + `M4-D1..D3` + `M5-D1=1A`, `M5-D2=2A`, `M5-D3=3A`)**: [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md), [`PHASE15_M2_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M2_IMPLEMENTATION_PLAN.md), [`PHASE15_M3_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M3_IMPLEMENTATION_PLAN.md), [`PHASE15_M4_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M4_IMPLEMENTATION_PLAN.md), and [`PHASE15_M5_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M5_IMPLEMENTATION_PLAN.md) drove **Milestone M1 (`#47`–`#50`)**, **Milestone M2 (`#51`)**, **Milestone M3 (`#52`)**, **Milestone M4 (`#53`)**, and **Milestone M5 (`#54`, `54` cumulative migrations)**, all five now **COMPLETED & locally verified on PG17** (**`512 / 512`** tests across `31` tracked files on Topologies A, B & C2, **`33/33` RLS-protected public tables**; `BLK-B04` deferred to M6/Phase 17; hosted `auth.users` trigger ownership/privileges remain a mandatory M6 / Phase 17 pre-deployment gate; M2/M3 rules, advisories & packages and M4 `checklist_templates` stay **inactive-by-default [`M2-D1` / `M4-D1`]** until verified source archival before seed activation). **Milestone M6 remains PENDING.**  
> - **ADR-009 and ADR-010** remain **Proposed / Pending Project Owner Approval**: `ADR-009` specifically gates **M6 / Checkpoint S1 staging rollout & exposure**, `ADR-010` awaits formal sign-off at the appropriate security-governance gate prior to Phase 17 Workstream B ratification (while Phases 1–14 Layer 1 continuous controls apply on every milestone), and **Production (`hwdrypkvszwrcraujctw`) remains exclusively Phase 17**.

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
- **Context**: Executing Phase 16's full UI/UX redesign prior to deploying and inspecting Phase 13–15 functionality on remote staging risks polishing incomplete interfaces or uncovering missing UI workflows mid-redesign. Conversely, running remote staging migrations per-milestone inside Phase 15 multiplies manual operator approvals and exposes half-built UIs, while naming an early gate `Phase 17A` before `Phase 16` breaks monotonic phase numbering (`15 -> 17A -> 16 -> 17B`). Furthermore, remote Staging (`ubqgvhcfmrvnmrbllcom`) is **last known/inferred to hold Phase 12 (`20261106153000`)** (pending Phase 15 M6 read-only live `schema_migrations` inspection), lagging local PG17 (`Phase 14`).
- **Proposed Decision**:
  1. Insert a single non-numbered operational checkpoint — **Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Checkpoint** — strictly *between* **Phase 15** and **Phase 16**, completely separate from **Phase 17** (no `17A`/`17B` split across Phase 16, and no Phase 18).
  2. Keep Phase 15 M1–M5 development and testing anchored on local PG17 (`127.0.0.1:54332`) until Phase 15 is complete.
  3. Combine **Phase 15 M6** and **Checkpoint S1** into **one single cumulative staging rollout** (not two separate staging migration cycles) separating database migrations from application deployment under four mandatory staging migration safety prerequisites:
     - (a) obtain explicit staging authorization, execute **backup verification** (take a manual local `pg_dump` and verify it is non-empty, structurally valid, restorable, with recorded baseline row counts), complete **pre-execution migration compatibility inspection** (run read-only live inspection of `ubqgvhcfmrvnmrbllcom` `supabase_migrations.schema_migrations` ledger, constraints, rows, and staging demo bindings), and prepare a written **recovery plan** (restore-from-dump + reverse-DDL contingency runbook);
     - (b) apply Batch A (`Phase 13 + Phase 14` catch-up) and Batch B (approved Phase 15) SQL migrations -> `NOTIFY pgrst, 'reload schema'` -> execute immediate **post-migration Phase 13/14 invariant & full RLS verification** (`pg_catalog.pg_tables` / `pg_policies` dynamic coverage across all **`32`** public tables — since historical `check_table_rls()` checks only 10 Phase 1 tables — plus `repair_facilities`, `facility_memberships`, KYC admin locks, `technician_reviews`, `facility_bay_reservations`, `is_immobile`, `RCP-TB-*`, and Phase 14 M5 `repair_assignment_history`/DAC/OCC invariants);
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

### Part 3: Approved Phase 15 Product & Policy Decisions (`D1–D10` + Option A + `#36–#37`) *(Superseding Prior `#27–#35`)*
The prior discovery questions `#27–#35` are **RESOLVED AND APPROVED** via Project Owner decisions **`D1–D10`**, **Option A** (workshop check-in operating-hour authorization), **`#36`** (Uniform Pre-Acceptance `'REQUESTED'` Restriction), and **`#37`** (Server-Authoritative `decline_repair_request()` RPC Migration), with Critical Blockers (`B1–B4`) & Design Gaps (`5–9`) remediated across the six Phase 15 milestones (**M1–M6**) documented in [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md):

27. **Operating-Hour Governance (`D1` — Approved, Option A Confirmed)**:
    - **Equipment-Owning Farmer**: May submit routine `INTEGER` operating-hour readings for their own equipment and request Admin-reviewed downward corrections (`p_repair_request_id`, if supplied, is validated under `FOR KEY SHARE` against owning farmer, `equipment_id`, and active non-hold/non-terminal status).
    - **Currently Assigned Technician**: May submit routine readings (`p_repair_request_id` required and validated) during authorized accepted/active repair, service, or check-in workflows (`repair.technician_id = caller`, **blocked** when `'REQUESTED'` prior to acceptance, `'CANCELLATION_REQUESTED'` work-hold, `'COMPLETED'`, or `'CANCELLED'`). Direct client technician `UPDATE` RLS and client `UPDATE (status)` DAC on `public.equipment` are completely revoked; lifecycle transitions (`create_breakdown_repair_request`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, plus approved **`decline_repair_request`** per `#37`) execute via `postgres`-owned `SECURITY DEFINER` RPCs preserving Phase 13/14 handover/completion/decline gates and locking `equipment -> repair_facilities -> repair_requests -> child tables`.
    - **Admin**: May review/approve strictly downward requests (`requested_by = NULL` permitted solely under account anonymization while keeping moderation admin-locked) under canonical `equipment -> repair_facilities -> repair_requests -> child tables` lock order (revalidated under `FOR UPDATE`) and execute bounded **bidirectional** single-Admin audited moderation (`admin_moderate_equipment_hours` with `moderation_category IN ('TYPO_REVERSAL', 'METER_REPLACEMENT', 'DISPUTED_READING_FIX')`, mandatory `reason >= 15` chars, mandatory `evidence_reference` & automatic `baseline_hours` / alert cycle re-anchoring on `METER_REPLACEMENT`, paired `'ADMIN_CORRECTION'` ledger row, and farmer notification); **Admin must NOT submit routine readings** (`record_equipment_hours` rejects `admin`).
    - **Facility Owner / Manager**: May accept physical custody and complete workshop check-in (`execute_workshop_dropoff_checkin`, `RCP-TB-*`), **cannot independently submit operating-hour readings** unless also the assigned active `technician_id`. Physical custody authorization is strictly separated from meter-reading authorization in DB and UI.
    - Normal readings cannot decrease; provenance (`entry_type`) is derived strictly server-side (zero `p_entry_type` / `p_allow_correction` client flags). `guard_*` mutation triggers run **`SECURITY INVOKER`** whereas business RPCs & internal state-sync triggers run **`SECURITY DEFINER SET search_path = '' OWNER TO postgres`**, checking `CURRENT_USER = 'postgres'` with strict anonymization column allowlists. Initial `equipment` ledger rows receive idempotent `'MIGRATION_BASELINE'` backfill populating `baseline_hours` / `baseline_established_at`, multi-repair `fn_sync_equipment_immobility()` keeps `equipment.is_immobile` synced across repair lifecycles (paired with forward-updated `release_cancelled_workshop_equipment` & `submit_workshop_dropoff_repair`), and `delete_user_account()` audits all FK dependencies (`repair_requests`, `repair_assignment_history`, `repair_facilities`, `technician_reviews`, hour logs/corrections) while `reset_demo_data()` scopes cleanup strictly by `repair_request_id` / demo farmer equipment to preserve [`tests/cleanup-verification.test.mjs`](../tests/cleanup-verification.test.mjs).
28. **Maintenance Intervals (`D2` — Approved)**: Use equipment-specific maintenance intervals paired with calendar-based fallbacks for low-use machinery (`INTEGER` hours). `preventive_maintenance_rules` and `vidarbha_crop_advisories` default `is_active = false` with `chk_rule_verified_before_activation` / `chk_advisory_validated_before_activation` and zero unapproved SQL threshold defaults; intervals and provisional threshold heuristics remain documentation-only until primary OEM manuals / ICAR-CIAE source documentation are archived prior to M2 seed activation rather than blindly hardcoding `{50, 250, 500, 1000}` everywhere.
29. **Vidarbha Calendar, Optional Crop Scoping & Thresher Classification (`D3` & `D4` — Approved)**:
    - **D3 (Calendar)**: Mid-Season spans **July–September** as the broader Vidarbha window with **August** highlighted as core month (alongside Pre-Kharif May–Jun and Pre-Rabi Oct–Nov). Farmers may optionally link a primary crop per machine; when missing, serve relevant regional seasonal + equipment-matched advisories and suppress irrelevant ones. Crop-specific advisories & pest/agronomic recommendations remain **provisional** until regional agronomic validation before seeding.
    - **D4 (Thresher)**: Do **not** alter the PostgreSQL `equipment_type` enum in Phase 15. Support a distinct **Thresher** maintenance/advisory profile under existing broader classification; Thresher rules must **not** inherit Harvester rules and must not disrupt registration, dispatch, or matching.
30. **Preventive Alerts (`D5` — Approved)**: Lifecycle states **`Due Soon` / `Due` / `Overdue`** (`external_maintenance_logs` created prior to `preventive_alert_states` so inline FK resolves cleanly). Unserviced equipment without `'TERRABYTE_VERIFIED'` or chronology-eligible `'EXTERNAL_REPORTED'` anchors starts conservatively from `equipment.baseline_hours` / `baseline_established_at` (`anchor_source = 'EQUIPMENT_BASELINE'`) to prevent Day-1 `OVERDUE` floods on high-hour machinery. Supports non-destructive snoozing (`snoozed_until <= now()` clears snooze fields, recomputes live severity, and emits `<= 1` resume/escalation notification), deterministic rule-scoped `service_history` anchoring (`fn_resolve_preventive_alerts_on_service_history()` firing `AFTER INSERT ON service_history` across `covered_rule_ids` for completed `'PREVENTIVE'` repairs), chronological `external_maintenance_logs` (`meter_sync_status`: back-dated entries `< CURRENT_DATE` never mutate `equipment.operating_hours` or override newer anchors), and active-alert deduplication.
31. **Preventive Service Packages (`D6` — Approved)**: Curated platform packages (`is_active DEFAULT false` + `BEFORE INSERT OR UPDATE` validation ensuring active verified `covered_rule_ids` match `maintenance_profile`) defining service scope, **not guaranteed fixed prices**. One-click booking creates an **immediate** active service request (`DOORSTEP` or immediate **24-hour** `WORKSHOP_DROPOFF` bay hold via `reserve_workshop_bay`; future date-picker scheduling excluded per D10). Equipment immobility is derived strictly server-side from persisted state (`equipment.is_immobile` + multi-repair `fn_sync_equipment_immobility()` + forward-updated `submit_workshop_dropoff_repair`), enforcing Phase 14 `equipment_status` state machine (`'Operational' | 'Needs Attention' -> 'In Repair'`), full atomic TX rollback on bay failure, cancellation unlink (`fn_unlink_cancelled_preventive_alert()` keeping alerts active), itemized technician quotes, mandatory farmer approval, and Phase 13 load-test/payment/handover gates.
32. **Offline Scope (`D7` — Approved)**: Strictly **Technician Workbench only** (view assigned jobs & essential service info, queue **`UPSERT_CHECKLIST_ITEM`** and **`ADD_REPAIR_NOTE`** only — excluding offline `SAVE_DIAGNOSIS_FINDINGS` / `repair_requests.assessment` mutations unless separately approved — with clear pending/synced/failed/conflict states, plus tightened direct `repair_notes` / `repair_timeline` `INSERT` RLS and `'REQUESTED'` pre-acceptance standardization matching `addRepairNote()`). Duplicate `client_mutation_id` probes fail closed on `(actor_profile_id, repair_request_id, mutation_type)` mismatch (`DUPLICATE_MUTATION_ID_CONFLICT`) with zero foreign payload leakage; server receipts anchor 90-day post-terminal retention strictly to `r.status IN ('COMPLETED', 'CANCELLED') AND COALESCE(r.status_since, r.updated_at, omr.created_at)` and prune in bounded `LIMIT 500` batches without deleting permanent repair tables (stale replay > 90d returns `CONFLICT_COMPLETED` / `CONFLICT_CANCELLED_OR_HOLD` via `repair_requests` check first). Breakdown reporting, operating-hour updates, quotes & approvals, dispatch acceptance/reassignment/cancellation, payments, and final handover remain strictly **online-only**. Browser client (`src/lib/services/profile.ts` / `profile.tsx`) invokes full offline cache/outbox purge immediately after `delete_user_account()` succeeds, alongside `signOut()` and `reset_demo_data()`.
33. **Offline Conflict Policy (`D8` — Approved)**: Re-verify authorization server-side before every replay. If a ticket was reassigned (M5) or cancelled/`CANCELLATION_REQUESTED` or unaccepted `'REQUESTED'`, the previous/unaccepted technician's queued actions must not silently sync — move affected entries to **`NEEDS_REVIEW` / Conflict**, safely preserve local drafts, never transfer pending actions to another technician, allow unrelated valid queued actions to sync, and never bypass workflow/auth rules.
34. **Phase 15 Localization Scope (`D9` — Approved)**: Farmer Portal preventive features, alerts, crop calendar, packages, and hour logs support **EN / HI / MR**; Technician checklists/offline sync UI and Admin Portal remain English; `/` homepage localization remains deferred until after Phase 16 redesign.
35. **Bay Extension Cap Preservation (`D10` — Approved)**: Preserve Phase 14's 24h expiry, 1 farmer self-renewal (`renewal_count < 1`), Admin renewal with mandatory audit note, and **keep Open Question `#19` (maximum cumulative extension duration cap) deferred**.
36. **Uniform Pre-Acceptance `'REQUESTED'` Restriction (`M1–M5 Policy` — APPROVED)**:
    - *Status*: **APPROVED by Project Owner (2026-11-09)**
    - *Decision*: Technicians assigned to repairs in `'REQUESTED'` status cannot submit operating-hour readings (`record_equipment_hours`, `request_equipment_hour_correction`), repair notes (`repair_notes` `INSERT` RLS & online [`addRepairNote()`](../src/lib/services/repair-notes.ts#L169-L173)), or inspection checklists (`repair_checklist_items`, `seed_repair_checklist`). They must accept the repair (`ACCEPTED` or authorized active state `NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`) first. Applied uniformly across PostgreSQL RPCs, RLS, online UI/services, and offline queue/replay (`UPSERT_CHECKLIST_ITEM` / `ADD_REPAIR_NOTE` fail closed to `NEEDS_REVIEW`).
    - *Rationale*: Resolves divergence between M4's `'REQUESTED'` block and earlier M5/notes allowances, ensuring pre-acceptance technicians cannot leave unaccepted mutations or bypass post-acceptance workflow guarantees (`Gap 9`).
37. **Server-Authoritative `decline_repair_request()` RPC Migration (`M1 Policy` — APPROVED)**:
    - *Status*: **APPROVED by Project Owner (2026-11-09)**
    - *Decision*: Migrate client [`declineRepairRequest()`](../src/lib/services/repair-requests.ts#L1308-L1413) into `OWNER TO postgres` `SECURITY DEFINER SET search_path = ''` RPC `public.decline_repair_request(p_repair_request_id UUID, p_reason TEXT) RETURNS public.repair_requests` alongside the M1 `B1` lifecycle RPCs. Preserve existing decline authorization (`verified technician` with `technician_id = caller` or `admin`/`service_centre`), `'REQUESTED'`-only lifecycle transition resetting `technician_id = NULL`, unique actor append to `declined_by`, `status_since` update, `'REQUESTED'` `repair_timeline` audit insert, existing `repair_assignment_history` dispatch audit rows & post-decline former-tech RLS/dispatch exclusion, and best-effort `admin` + `farmer` decline notifications.
    - *Rationale*: Direct client `technician_id = NULL` breaks Phase 14 M5 `REVOKE UPDATE (technician_id)` (`20261109000000:42`), and client-side `repair_timeline` insertion after clearing `technician_id = NULL` breaks hardened timeline `INSERT` RLS (`Gap 9`); centralizing decline server-side guarantees atomic auditability without weakening Phase 14/15 DAC or RLS.

> [!NOTE]
> **Completed Phase 15 (`M1–M7`) Scope vs. Downstream Gates (`Gate S1 Preview` / `Phase 16` / `Phase 17`):**  
> Product decisions **`D1–D10`**, **Option A**, **`#36` Pre-Acceptance `'REQUESTED'` Restriction**, **`#37` `decline_repair_request()` RPC Migration**, **`M2-D1..D3`**, **`M3-D1..D3`**, **`M4-D1..D3`**, **`M5-D1..D3`**, **`M6-D1..D3`**, and **`M7-D1=1A` / `M7-D2=2A` / `M7-D3=3A`** inside [`PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) and [`PHASE15_M2..M7_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_M7_IMPLEMENTATION_PLAN.md) drove **Phase 15 (`M1–M7` — `COMPLETED & STAGING DB VERIFIED`**, `#47`–`#55`, `55` cumulative migrations reconciled into `86`-row Staging ledger `ubqgvhcfmrvnmrbllcom` with `cliMigrationListExit = 0`, `33 / 33` public tables RLS-protected, `BLK-B04` & M7 routines live verified, **`525 / 525`** passing tests across all **`33`** `.test.mjs` files on isolated PG17 Topologies A/B/C2):  
> 1. **Milestones M6 & M7 (`COMPLETED & STAGING DB VERIFIED`):** Batch A (`#40`–`#46`) & Batch B (`#47`–`#55`) pushed live to Staging (`ubqgvhcfmrvnmrbllcom`) atop verified backups (`staging_pre_m6_20261126075014.sql` & `staging_pre_m7_20261127072226.sql`), synthetic `4`-bay fallback removed in [`facility-capacity.ts`](../src/lib/services/facility-capacity.ts), Farmer clean-delete vs. `archived_at` soft-archival & external-log amend/delete implemented, `/admin/farmers` (`0` `profile_auth_secrets` access), 4-tab `/admin/catalog`, `update_technician_self_profile()`, `HourGovernancePanel` guard, `<DemoTag />` + `tb.*` mock cleanup (`M7-D3=3A`), Phase 17 Production Cutover Manifest updated through `#55` (`NOT EXECUTED`, excludes `20261106153000` verbatim), and `TEST-15-06A..06E` + `TEST-15-07A..07F` verified (`PHASE15_M7_IMPLEMENTATION_REPORT.md`).  
> 2. **Pre-M2/M3/M4 Verified Template & Agronomy Archival Gate *(Gates Default Seed Activation)***: Per **`M2-D1` / `M4-D1` (`Option 1A`)**, all 4 catalog tables hold `0` active/total rows on Staging & clean PG17 and enforce `is_active = false` + `chk_*_verified_before_activation` / `fn_validate_preventive_package()` until verified OEM/ICAR & agronomy evidence is formally archived or explicitly entered/cited in `/admin/catalog`.  
> 3. **Gate S1 Staging Preview Exposure (`ADR-009` — DB Sync Complete through `#55`; Preview UI QA Pending):** DB reconciliation, backup, recovery plan, and `33`-table RLS/invariant checks are complete on `ubqgvhcfmrvnmrbllcom`; deploy `npm run build:staging` Preview and complete multi-portal visual QA (`PHASE15_M7_IMPLEMENTATION_REPORT.md §6`) ahead of Phase 16 redesign.  
> 4. **Security Governance Gate (`ADR-010`):** Layer 1 controls verified through M7 (`recalculate_technician_rating()` trigger grant flagged for Phase 17 `SEC-17-02` forward `REVOKE`); formal Phase 17 Workstream B audit runs before Production cutover.  
> 5. **Production Isolation:** **Production (`hwdrypkvszwrcraujctw`) remains 100% air-gapped and exclusively Phase 17.**

---

*Decisions log updated: 2026-11-27 — **Phase 15 `M1–M7` COMPLETED & Staging DB Verified** (`#47`–`#55`, `55` cumulative migrations synced on `ubqgvhcfmrvnmrbllcom` [`86` ledger rows, `cliMigrationListExit = 0`, `33 / 33` RLS, `BLK-B04` & M7 routines live verified], `525 / 525` tests across `33` `.test.mjs` files on isolated PG17 Topologies A/B/C2, `M6-D1..D3`, `M7-D1=1A`, `M7-D2=2A`, `M7-D3=3A`; `ADR-010` `0` catalog rows preserved; Gate S1 Preview UI exposure next; Production `hwdrypkvszwrcraujctw` untouched until Phase 17)*