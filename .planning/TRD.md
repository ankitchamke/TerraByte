# TerraByte — Technical Requirements Document (TRD)

## 1. Project Overview & Operational Context

TerraByte is a specialized digital agricultural equipment repair operating system engineered to coordinate the complete journey from machinery breakdown to verified repair and back into the field.

- **Core Problem**: In rural agriculture—particularly across Vidarbha's cotton, soybean, and citrus belts—machinery breakdown (tractors, harvesters, power tillers, irrigation pumps) during critical seasonal sowing (*kharif*) and harvest windows causes catastrophic yield and financial loss. The conventional repair process is fragmented across unvetted mechanics, lack of diagnostic clarity, opaque parts markups, zero downtime visibility, and nonexistent service records.
- **Core Mission**: **DRAMATICALLY COMPRESS THE TIME BETWEEN MACHINERY BREAKDOWN AND GETTING BACK TO WORK IN THE FIELD.**
- **Target Geography**: Nagpur District and the broader Vidarbha agrarian region, Maharashtra (Tahsils: Katol, Saoner, Umred, Hingna, Narkhed, Ramtek, Kalmeshwar, Bhivapur, Kuhi, Kamptee, Mouda, Parseoni).
- **Core Machinery Fleet**: Mahindra 575 DI / Yuvo 575, Swaraj 744 FE / 855 FE, VST Shakti 130 DI Power Tiller, John Deere 5050 D / W70 Combine Harvester, Kirloskar 5 HP Diesel & Submersible Irrigation Pumpsets.
- **Operating Constraint**: Strict **$0.00 Free-Tier Budget Constraint**. All services must run on free-tier infrastructure (Supabase PostgreSQL free tier, Vercel Hobby serverless, Google Gemini 3.5 Flash-Lite free tier, and public OSRM routing) with zero paid fallbacks and zero billing surprise risk.

---

## 2. Technical Stack & Architectural Foundation

| Layer | Technology | Status | Architecture & Constraints |
| :--- | :--- | :---: | :--- |
| **Frontend Framework** | TanStack Start v1 (React 19) | **Implemented** | Full-stack React SSR/client hybrid with Vite 8 bundler |
| **Routing & Navigation** | TanStack Router v1 | **Implemented** | Type-safe route trees, dynamic params, and role-based guards |
| **Language & Typings** | TypeScript 5 (Strict) | **Implemented** | Strict typing across components, service layer, and Supabase client |
| **Styling & Design System** | Tailwind CSS 4 | **Implemented** | High-contrast agricultural palette (`soil`, `primary`, `accent`, `warning`) |
| **UI Components & Icons** | Radix UI + Lucide React | **Implemented** | Accessible headless primitives, responsive sheets, agricultural icons |
| **State & Cache Management**| TanStack Query v5 | **Implemented** | Query deduplication, cache invalidation, and optimistic UI updates |
| **Authentication & IAM** | Supabase Auth (Native) | **Implemented** | Email/Password, decoupled profiles (`profile_auth_secrets`), role guards |
| **Database & Schema** | Supabase (PostgreSQL 17) | **Implemented (33 Public Tables)** | 23 tables (Ph 1–14) + **2 M1 tables** (`equipment_hour_logs`, `equipment_hour_corrections`) + **4 M2 tables** (`preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`) + **1 M3 table** (`preventive_service_packages`) + **2 M4 tables** (`checklist_templates`, `repair_checklist_items`) + **1 M5 table** (`offline_mutation_receipts`), **`55` migrations cumulative** (`#01..#55`, M7 `#55` adds `equipment.archived_at` & `technician_profiles.bio` with `0` new tables), strict `#03` ACL override, RLS/DAC & 3-layer `terrabyte.equipment_op` guard |
| **Real-Time Synchronization**| Supabase Realtime (WebSocket)| **Implemented** | Scoped `postgres_changes` with 300ms client debouncing & OCC |
| **AI Visual Diagnostics** | Google Gemini 3.5 Flash-Lite | **Implemented (Ph 11)** | Server-side `/api/assess-visual-defect`, claim token verification, fail-closed consent, fail-open submission |
| **Routing & Distance Engine**| OSRM (Open Source Routing) | **Implemented (Ph 8 & 14)** | Registered workshop driving distance and travel ETA via OSRM; Haversine strictly banned |
| **Localization & Fonts** | English, Hindi & Marathi (`en` \| `hi` \| `mr`) | **Implemented (Ph 12 + Ph 15 M1–M5)** | Farmer Portal trilingual parity (`phase15.ts` M1–M4 namespaces) + Noto Sans Devanagari typography; canonical Whisper voice input preserved |
| **Preventive Intelligence & Offline** | Operating Hours (M1), Rules/Alerts/Calendar (M2), Packages (M3), Checklists/Read Cache (M4), Offline Outbox (M5), Env Reconciliation (M6) & Catalog/Self-Service Completeness (M7) | **Completed & Staging DB Verified (`M1–M7`)** | **M1 (`#47`–`#50`)**: Option A hour ledger/corrections & audited moderation, uniform `'REQUESTED'` lock, server lifecycle & `decline_repair_request()` + `submit_workshop_dropoff_repair()` RPCs, revoked tech/client `equipment` status DAC/RLS, Strategy B `on_auth_user_created`. **M2 (`#51`)**: `equipment.maintenance_profile` (`'AUTO'\|'THRESHER'`), `'Thresher'` isolation, Vidarbha calendar (`PRE_KHARIF`/`MID_SEASON`/`HARVEST_PRE_RABI`), inactive-by-default rules/advisories (`M2-D1=1A`), `'TRACKING'` carryover (`M2-D2=2A`), `external_maintenance_logs`, `'BREAKDOWN'` non-reset (`M2-D3=3A`). **M3 (`#52`)**: `preventive_service_packages`, `repair_requests` preventive extensions + spoofing guard/DAC (`M3-D1=1A`, `M3-D2=2A`), `book_preventive_service_package()`, `release_cancelled_workshop_equipment()` B3 lock, `fn_unlink_cancelled_preventive_alert()`, `<PreventivePackagesCard />` & `/farmer/repair/$id`. **M4 (`#53`)**: `checklist_templates` (`M4-D1=1A`) & `repair_checklist_items` (`M4-D2=2A`), `seed_repair_checklist()`/`update_repair_checklist_item()`/`add_custom_checklist_item()`/`get_repair_checklist()`, `complete_repair()` `CHECKLIST_INCOMPLETE` gate, IndexedDB `v1` read cache + static `public/sw.js` & `public/manifest.webmanifest` + purges. **M5 (`#54`)**: `offline_mutation_receipts` (`M5-D2=2A`), `repair_notes.is_internal` + internal note RLS/timeline suppression (`M5-D1=1A`), `replay_offline_checklist_item()`/`replay_offline_repair_note()`/`prune_old_offline_mutation_receipts()` (`LIMIT 500`, `>= 90d` `status_since`), IndexedDB `v2` `mutation_outbox`, FIFO `sync-queue.ts` strictly restricted to `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE`, `<SyncOutboxDrawer />` (`M5-D3=3A`), `Shell` queue badge & `PrototypeStatusCard` M5 copy. **M6 (`TEST-15-06A..06E`)**: Staging `ubqgvhcfmrvnmrbllcom` reconciled (`#40`–`#54`, `85` ledger rows, `33 / 33` RLS, `BLK-B04` live verified, `ADR-010` `0`-row catalogs), `facility-capacity.ts` `4`-bay mask removed (`M6-D2=2A`). **M7 (`#55`, `TEST-15-07A..07F`)**: `equipment.archived_at` clean-delete vs history-archive (`M7-D2=2A`), external-log amend/delete, `/admin/farmers` directory (`0` `profile_auth_secrets` access), 4-tab `/admin/catalog` (`ADR-010`), `update_technician_self_profile()`, `HourGovernancePanel` guard, `<DemoTag />` + `tb.*` mock cleanup (`M7-D3=3A`), Staging pushed (`86` ledger rows, `cliMigrationListExit = 0`), Phase 17 Prod manifest prepared (`NOT EXECUTED`) |
| **Hosting & Serverless** | Nitro / Vercel Serverless | **Implemented** | `vercel` serverless preset via `vite build` (`2.90s` SSR / `3.28s` client staging; `2.53s` SSR / `3.10s` client production verified post-M7) |

---

## 3. Role-Based Access Control & Identity Architecture

TerraByte enforces least-privilege data access governed by PostgreSQL Row Level Security (RLS) driven by native Supabase Auth identities (`auth.uid()`). Clerk is permanently excluded.

### 3.1 Primary Roles
1. **Farmer (`'farmer'`)**:
   - Manages personal equipment fleet.
   - Reports equipment breakdowns with coarse location and optional device GPS.
   - Reviews assistive diagnostics and selects matched technicians.
   - Formally approves or requests revision on itemized quotations.
   - Tracks live repair stages and parts blocker ETAs.
   - Signs off on repairs and leaves verified reviews after completion.
2. **Field / Workshop Technician (`'technician'`)**:
   - Belongs to a physical workshop (`repair_facilities`).
   - Receives and accepts/declines job dispatches based on workshop location.
   - On-site workbench: inspects symptoms, runs diagnostics, creates itemized quotes.
   - Requisitions spare parts from Nagpur central parts depot (`/admin/parts-desk`).
   - Performs mechanical repairs, puts jobs on `WAITING_FOR_PARTS` hold when necessary.
   - Conducts operational load testing and executes digital sign-off.
3. **Service Centre Administrator (`'service_centre'`)**:
   - Central operations dispatcher for the district.
   - Triages incoming breakdowns and manages manual/override dispatches.
   - Conducts physical in-person KYC verification of technicians.
   - Approves workshops for public farmer drop-offs (`drop_off_approved`).
   - Reviews and approves AI-suggested technician expertise and brand tags.
   - Operates Nagpur spare parts depot: manages inventory, fulfills technician requisitions, records stock movements.

### 3.2 Decoupled Profile Security (Phase 10)
- `public.profiles`: Contains public display information (`full_name`, `role`, `village`, `tahsil`, `is_verified`). Decoupled from `auth.users.id`.
- `public.profile_auth_secrets`: Contains authentication linkage and sensitive credentials. Strictly quarantined from client access; zero read permissions granted to administrators.
- `public.get_session_profile()`: Security definer RPC resolving the current caller's profile row safely.

---

## 4. Functional Requirements

### 4.1 Farmer Journey & Breakdown Reporting
- **FR-F01 (Fleet Management)**: Farmer registers machinery with brand, model, horsepower, serial/chassis number, and operational status.
- **FR-F02 (Breakdown Intake)**: 2-minute reporting wizard: machine selection, symptom toggles, problem description (keyboard or voice typing), coarse location (village + Nagpur tahsil), optional device GPS coordinates, and photo evidence.
- **FR-F03 (Assistive Visual AI Diagnostics — Phase 11)**:
  - Multimodal assessment of equipment photos via Google Gemini 3.5 Flash-Lite.
  - **Fail-Closed Consent**: Explicit opt-in checkbox required. Without opt-in, image is never sent to Gemini.
  - **Fail-Open Submission**: AI failure, timeout, missing key, or rate-limit 429 must never block breakdown ticket creation.
  - **Photo-Only Uploads**: Restricted strictly to photos (max 4 photos, $\le 4\text{ MB}$ each); dead video handlers eliminated.
  - **Diagnostics UI**: Reusable `<VisualDiagnosticsCard />` rendered across Farmer, Technician, and Admin views.
  - Generates structured hypothesis: affected component, visual defect summary, severity rating, and safety advisories.
- **FR-F04 (Dual Service Delivery Selection)**:
  - Farmer chooses between Flow A (Doorstep / On-Field Service) and Flow B (Workshop Drop-Off).
  - **Immobile Machine Decision Gate**: If `is_immobile = true`, Workshop Drop-Off is strictly disabled; system mandates Doorstep service.
- **FR-F05 (Technician Matching)**:
  - Matched technicians displayed with workshop driving distance and ETA calculated via OSRM.
  - Displays verified ratings and admin-approved brand expertise tags.
- **FR-F06 (Quote Review & Approval)**:
  - Transparent itemized quote review (line-item parts, labor charges, estimated completion).
  - Supports 1-click approval or quote revision request with line-by-line diffing (`<QuoteComparison />`).
- **FR-F07 (Live Tracking & Downtime Visibility)**:
  - 7-step repair stepper tracking progress.
  - Prominent alert when repair is on `WAITING_FOR_PARTS` hold, showing missing part name and revised sourcing ETA.
- **FR-F08 (Verified Reviews & Ratings)**:
  - Upon verified completion (`service_history`), farmer can submit a rating (1–5 stars) and review.
  - Unrated technicians display `NULL` / *"New / Unrated"*.

### 4.2 Technician Workbench & Field Execution
- **FR-T01 (Job Intake Feed)**: Review incoming requests with breakdown location, machine details, symptoms, and assistive diagnostics.
- **FR-T02 (Accept / Decline)**: Accept assignments with estimated arrival time, or decline with reason to return to triage.
- **FR-T03 (OSRM Driving Route)**: View authoritative road driving distance and navigation ETA from registered workshop coordinates (`repair_facilities.latitude/longitude`) to breakdown site. Straight-line distance strictly prohibited. No continuous live GPS tracking of technicians.
- **FR-T04 (Itemized Quote Formulation)**: Formulate quotes with catalog-linked spare parts, labor costs, and estimated completion time.
- **FR-T05 (Parts Depot Requisitions — Phase 9)**:
  - Request parts from central Nagpur depot against approved quotes.
  - Sourcing ETAs synchronized to `parts_hold` when parts are out of stock.
- **FR-T06 (Load Testing & Sign-Off)**: Advance repair to `IN_PROGRESS (Testing)`, perform field run under operational load, record completion notes, and execute "Complete & sign off", auto-generating permanent `service_history` record (`INV-TB-xxxx`).
- **FR-T07 (Workshop Association — Phase 13)**: Belongs to a registered physical workshop (`repair_facilities`) as an active member via `facility_memberships` (`OWNER`, `MANAGER`, `TECHNICIAN` roles). No live GPS tracking.

### 4.3 Service Centre Operations & Spare Parts Depot
- **FR-A01 (Operations Dispatch Board)**: Real-time overview of district repairs with dedicated Active, Closed, and Cancelled queues.
- **FR-A02 (Physical In-Person KYC Verification — Phase 13)**: Verify technician identity documents physically at Nagpur Service Centre. Execute admin-only verification RPC `verify_technician_kyc()`. Zero full Aadhaar numbers stored.
- **FR-A03 (Workshop Drop-Off Certification — Phase 13)**: Inspect and approve physical workshops for public farmer drop-offs (`drop_off_approved = true`).
- **FR-A04 (AI Expertise Approval — Phase 13)**: Review AI-suggested technician brand and skill tags and approve before public display.
- **FR-A05 (Central Parts Depot Management — Phase 9)**:
  - Manage stock levels in `service_centre_parts` with atomic row locking (`FOR UPDATE`).
  - Fulfill technician requisitions via atomic RPC `confirm_service_centre_part_handoff()`.
  - Maintain immutable stock movement ledger (`RECEIVED`, `ISSUED_TO_REPAIR`, `RETURNED`, `ADJUSTMENT`).
  - Quarantine internal wholesale costs and inventory counts from farmers.

---

## 5. Domain Logic & State Machine Architecture

### 5.1 The 7-Step Repair Lifecycle
All repair tickets transition through a strictly enforced state machine:

```mermaid
stateDiagram-v2
    [*] --> REQUESTED: Breakdown Reported
    REQUESTED --> ASSIGNED: Technician Assigned / Accepted
    ASSIGNED --> DIAGNOSED: Physical Inspection Done
    DIAGNOSED --> QUOTE_PENDING: Itemized Quote Submitted
    QUOTE_PENDING --> QUOTE_REVISED: Revision Requested by Farmer
    QUOTE_REVISED --> QUOTE_PENDING: Revised Quote Submitted
    QUOTE_PENDING --> IN_PROGRESS: Quote Approved by Farmer
    IN_PROGRESS --> WAITING_FOR_PARTS: Spare Part Sourcing Hold
    WAITING_FOR_PARTS --> IN_PROGRESS: Part Delivered / Picked Up
    IN_PROGRESS --> COMPLETED: Load Testing Passed & Sign-Off
    COMPLETED --> [*]: Service History Auto-Committed
    
    REQUESTED --> CANCELLED: Farmer Direct Cancellation
    ASSIGNED --> CANCELLED: Governed Service Centre Cancellation
    DIAGNOSED --> CANCELLED: Governed Service Centre Cancellation
    QUOTE_PENDING --> CANCELLED: Governed Service Centre Cancellation
```

1. **`REQUESTED`**: Breakdown logged by farmer; awaiting technician acceptance or admin dispatch.
2. **`ASSIGNED`**: Technician accepted job; travel ETA calculated via OSRM.
3. **`DIAGNOSED`**: Technician arrived on-site / workshop; initial physical inspection completed.
4. **`QUOTE_PENDING`**: Itemized quote formulated; awaiting mandatory farmer authorization.
5. **`IN_PROGRESS`**: Farmer approved quote; physical disassembly and mechanical repair underway. (Sub-state `WAITING_FOR_PARTS` triggered if parts are missing).
6. **`IN_PROGRESS (Testing)`**: Mechanical repair complete; machine undergoing field testing under operational load.
7. **`COMPLETED`**: Final sign-off executed; permanent immutable `service_history` record (`INV-TB-xxxx`) committed instantly; equipment restored to `Operational`.

### 5.2 Immobile Machinery Protocol
- Machine marked `is_immobile = true` $\rightarrow$ System mandates Flow A (Doorstep / On-Field).
- Workshop Drop-Off option is disabled in intake UI.
- Technician matched based on road distance from workshop to field.

### 5.3 Routing Engine & OSRM Outage Invariant
- Driving distance and travel ETA calculated authoritatively from workshop coordinates to field location using public OSRM.
- **Strict Prohibition**: Straight-line Haversine calculations must **never** be displayed to users or used for matching decisions.
- **Outage Fallback**: If OSRM is unavailable, render `"Road Distance Temporarily Unavailable"`.

---

## 6. Database Schema & Migration Architecture

> [!IMPORTANT]
> **Completed Phase 15 (`M1–M7`) & Staging DB Parity Notice**:  
> Phase 15 (`D1–D10`, **Option A**, `#36`–`#37`, `M2-D1..D3`, `M3-D1..D3`, `M4-D1..D3`, `M5-D1..D3`, **`M6-D1..D3`**, and **`M7-D1=1A`, `M7-D2=2A`, `M7-D3=3A`**) is **COMPLETED & STAGING DB VERIFIED (`ubqgvhcfmrvnmrbllcom`)**: all **`55` migrations (`#01`–`#55`)** and **`33` RLS-protected public tables** are synchronized on Staging (`86` `schema_migrations` rows, `cliMigrationListExit = 0`), `BLK-B04` and all `15` M7 routines are verified (`postgres`-owned, `search_path=""`), and **`525 / 525`** tests pass across all **`33`** `.test.mjs` files on isolated PG17 Topologies A, B & C2. M2/M3/M4 catalogs stay inactive-by-default (`0` active/total rows per `ADR-010`) until OEM/ICAR & agronomy evidence archival or Admin `/admin/catalog` entry. Gate S1 (`build:staging` Preview deploy + multi-portal UI audit) follows next; **Production (`hwdrypkvszwrcraujctw`) remains 100% air-gapped and exclusive to Phase 17.**

### 6.1 Database Tables Overview (`33` Implemented Public Tables: `23` Ph 1–14 + `2` Ph 15 M1 + `4` Ph 15 M2 + `1` Ph 15 M3 + `2` Ph 15 M4 + `1` Ph 15 M5)

```mermaid
erDiagram
    PROFILES ||--o{ EQUIPMENT : owns
    PROFILES ||--o{ REPAIR_REQUESTS : reports
    PROFILES ||--o{ NOTIFICATIONS : receives
    PROFILES ||--o| TECHNICIAN_PROFILES : details
    REPAIR_FACILITIES ||--o{ FACILITY_MEMBERSHIPS : employs
    REPAIR_FACILITIES ||--o{ FACILITY_BAY_RESERVATIONS : allocates
    REPAIR_REQUESTS ||--o{ FACILITY_BAY_RESERVATIONS : holds
    REPAIR_REQUESTS ||--o{ REPAIR_ASSIGNMENT_HISTORY : audits
    REPAIR_REQUESTS ||--o| REPAIR_DISPATCH_LOCATIONS : locates
    REPAIR_REQUESTS ||--o{ REPAIR_MESSAGES : discusses
    REPAIR_REQUESTS ||--o{ REPAIR_TIMELINE : logs
    REPAIR_REQUESTS ||--o{ REPAIR_NOTES : annotates
    REPAIR_REQUESTS ||--o| SERVICE_HISTORY : completes
    REPAIR_REQUESTS ||--o{ SERVICE_CENTRE_PART_REQUESTS : requisitions
    SERVICE_CENTRE_PARTS ||--o{ SERVICE_CENTRE_PART_REQUESTS : supplies
    SERVICE_CENTRE_PARTS ||--o{ SERVICE_CENTRE_STOCK_AUDIT : audits
    SERVICE_CENTRE_PARTS ||--o{ SERVICE_CENTRE_PART_SALES : sells
    TECHNICIAN_PROFILES ||--o{ TECHNICIAN_REVIEWS : rates
```

1. **Core Profiles & Auth**: `public.profiles`, `public.profile_contacts`, `public.profile_auth_secrets` *(Phase 10)*.
2. **Fleet & Facilities**: `public.equipment` *(extended in Ph 15 M1 w/ `baseline_hours`, `baseline_established_at`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `is_immobile`, `primary_crop`, and Ph 15 M2 w/ `maintenance_profile` `'AUTO' | 'THRESHER'`)*, `public.equipment_hour_logs` *(Phase 15 M1)*, `public.equipment_hour_corrections` *(Phase 15 M1)*, `public.repair_facilities` *(Phase 13)*, `public.facility_memberships` *(Phase 13, roles `OWNER`, `MANAGER`, `TECHNICIAN`)*, `public.facility_bay_reservations` *(Phase 14)*.
3. **Repairs & Dispatch**: `public.repair_requests` *(stores Phase 11 visual diagnostics inside `assessment` JSONB under `visualDiagnostics`, Phase 14 `delivery_mode`, `is_immobile`, and `drop_off_receipt_number`, plus Ph 15 M3 `request_type` `'BREAKDOWN' \| 'PREVENTIVE'`, `preventive_package_id`, and `preventive_alert_id` with column DAC & `guard_repair_request_preventive_columns()`)*, `public.repair_dispatch_locations`, `public.repair_timeline`, `public.repair_messages`, `public.repair_notes`, `public.repair_assignment_history` *(Phase 14 M5)*, `public.quotes`, `public.quote_items`.
4. **Technicians & Reviews**: `public.technician_profiles`, `public.technician_reviews` *(Phase 13)*.
5. **Spare Parts Depot (Phase 9)**: `public.service_centre_parts`, `public.service_centre_part_requests`, `public.service_centre_stock_audit`, `public.service_centre_part_sales`.
6. **Operations & History**: `public.service_history`, `public.notifications`.
7. **Preventive Maintenance, Vidarbha Intelligence, Curated Packages, Digital Checklists & Offline Sync (Phase 15 M2–M5)**: `public.preventive_maintenance_rules` *(inactive-by-default + `chk_rule_verified_before_activation`)*, `public.vidarbha_crop_advisories` *(inactive-by-default + `chk_advisory_validated_before_activation`)*, `public.external_maintenance_logs` *(append-only chronological farmer external logs)*, `public.preventive_alert_states` *(supports `'TRACKING'` carryover, `'DUE_SOON' | 'DUE' | 'OVERDUE'`, `'SNOOZED'`, `'RESOLVED_*'`)*, `public.preventive_service_packages` *(Phase 15 M3 `#52` — `is_active DEFAULT false`, `requires_quote = TRUE`, `0` pre-seeded rows, `fn_validate_preventive_package()`)*, `public.checklist_templates` *(Phase 15 M4 `#53` — `is_active DEFAULT false`, `chk_checklist_tpl_verified_before_activation`, `0` pre-seeded rows)*, `public.repair_checklist_items` *(Phase 15 M4 `#53` — `M4-D2=2A` RPC-only writes, `#03` ACL `authenticated SELECT`-only, OCC `version`, `<= 500`-char `notes`, `last_client_mutation_id` in `#54`)*, `public.offline_mutation_receipts` *(Phase 15 M5 `#54` — `M5-D2=2A` idempotent receipt store, `#03` ACL `authenticated SELECT`-only, persists `'APPLIED'` & `'NEEDS_REVIEW'`)*.

### 6.2 Key Security Definer RPCs
- `claim_repair_visual_diagnostic(p_repair_request_id, p_force_rescan)` & `grant_repair_visual_consent()` / `revoke_repair_visual_consent()` *(Phase 11)*: Fail-closed consent & single-use visual diagnostic claim orchestration.
- `reset_demo_data()`: Dual-key atomic reset restoring canonical demo personas without touching real users.
- `confirm_service_centre_part_handoff(p_request_id)`: Atomically decrements depot inventory with `FOR UPDATE` row locking *(Phase 9)*.
- `verify_technician_kyc(p_technician_profile_id, p_document_type, p_masked_id, p_remarks)`: Admin-only in-person KYC verification *(Phase 13)*.
- `get_session_profile()`: Parameterless profile resolution decoupled from `auth.users.id` *(Phase 10)*.
- `reserve_workshop_bay()` / `renew_workshop_bay_reservation()` / `execute_workshop_dropoff_checkin()` / `release_cancelled_workshop_equipment()` *(Phase 14 M1/M4)*: Atomic drop-off bay occupancy & `RCP-TB-*` custody management.
- `admin_dispatch_technician()` / `farmer_request_technician()` / `get_repair_assignment_history()` *(Phase 14 M5)*: OCC-guarded manual dispatch, reassignment & DAC-enforced audit trail.
- `record_equipment_hours()` / `request_equipment_hour_correction()` / `review_equipment_hour_correction()` / `admin_moderate_equipment_hours()` *(Phase 15 M1 + M2 `#51`)*: Option A operating-hour ledger, downward typo corrections & audited Admin moderation (extended in `#51` with `'TRACKING'` sub-threshold carryover across `'METER_REPLACEMENT'`).
- `submit_workshop_dropoff_repair()` / `create_breakdown_repair_request()` / `complete_repair()` / `cancel_repair_request()` / `approve_repair_cancellation()` / `decline_repair_request()` *(Phase 15 M1)*: `OWNER TO postgres` server-authoritative lifecycle & decline RPCs wrapped in 3-layer `terrabyte.equipment_op` guards and canonical total lock order (`equipment -> repair_facilities -> repair_requests -> child tables`).
- `evaluate_equipment_maintenance_alerts()` / `snooze_preventive_alert()` / `record_external_maintenance()` / `get_equipment_vidarbha_advisories()` & `resolve_maintenance_profile()` *(Phase 15 M2 `#51`)*: `'Thresher'` profile isolation, conservative baseline anchoring, silent expiry-resumed snooze, date-gated external maintenance sync (`'HISTORICAL_CONFLICT_RETAINED'`), and Vidarbha seasonal/crop filtering (alongside `fn_resolve_preventive_alerts_on_service_history()` M3-ready hook with `'BREAKDOWN'` non-reset).
- `book_preventive_service_package()` & forward-hardened `release_cancelled_workshop_equipment()` *(Phase 15 M3 `#52`)*: Server-authoritative 1-click booking (`DOORSTEP` / `24h` `WORKSHOP_DROPOFF` bay hold + atomic rollback), canonical `equipment -> repair_facilities -> repair_requests` locking, server-derived `is_immobile` Doorstep lock, open alert linking, and cancellation/B3 release alert unlinking (`fn_unlink_cancelled_preventive_alert()`).
- `seed_repair_checklist()` / `update_repair_checklist_item()` / `add_custom_checklist_item()` / `get_repair_checklist()` & forward-updated `complete_repair()` / `reset_demo_data()` / `delete_user_account()` *(Phase 15 M4 `#53`)*: `OWNER TO postgres` `#36`-locked & B3-locked checklist workflows, `40001 CONFLICT_VERSION` OCC guard, `P0001 CHECKLIST_INCOMPLETE` sign-off gate preserving checklist-less breakdowns, and `repair_checklist_items` teardown/anonymization parity.
- `replay_offline_checklist_item()` / `replay_offline_repair_note()` / `prune_old_offline_mutation_receipts()` & forward-updated `reset_demo_data()` / `delete_user_account()` *(Phase 15 M5 `#54`)*: `OWNER TO postgres` idempotent offline replay for `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE` (`42501 DUPLICATE_MUTATION_ID_CONFLICT` collision guard, `NEEDS_REVIEW` receipt persistence w/ `server_snapshot = NULL` on reassignment, `repair_notes.is_internal` RLS & timeline exclusion, `LIMIT 500` `>= 90`-day post-terminal pruning, and `offline_mutation_receipts` teardown parity).
- `delete_farmer_equipment()` / `amend_farmer_external_maintenance()` / `delete_farmer_external_maintenance()` / `update_technician_self_profile()` / `admin_list_farmers()` / `admin_get_farmer_detail()` / `admin_save_*` / `admin_delete_catalog_item()` *(Phase 15 M7 `#55`)*: `OWNER TO postgres` `SECURITY DEFINER SET search_path = ''` RPCs for clean-delete vs. `archived_at` soft-archival (`ACTIVE_REPAIR_EXISTS` lock), `'FARMER_REPORTED_UNVERIFIED'` external log self-service (`guard_external_maintenance_logs_mutation`), technician workshop/bio/skills self-editing, zero-secret Admin farmers directory, and `ADR-010` Admin catalog CRUD with `CATALOG_ITEM_REFERENCED` delete protection.

### 6.3 Proposed Delivery Sequence & Two-Layer Security Governance (`ADR-009` / `ADR-010` — Pending Project Owner Approval)
- **Proposed Delivery Pipeline (`ADR-009` — Pending Project Owner Approval)**: `Phase 15 (Preventive & Offline)` $\rightarrow$ `Checkpoint S1 (Non-numbered Pre-Phase 16 Staging Gate, strictly separate from Phase 17, bound directly to Phase 15 M6's single cumulative staging rollout: Backup Verification + Live Ledger & Migration Compatibility Inspection + Recovery Plan + Decoupled Staging DB Catch-up [Phases 13+14+15] + Post-Migration Phase 13/14/15 Invariant & Dynamic 33-Table RLS Verification -> build:staging Deploy -> Multi-Portal Audit & Screenshots)` $\rightarrow$ `Phase 16 (Complete UI/UX Redesign & Homepage Localisation)` $\rightarrow$ `Phase 17 (Master QA, Independent Security Audit & Exclusive Prod Cutover hwdrypkvszwrcraujctw)`.
- **Proposed Security Layers (`ADR-010` — Pending Project Owner Approval)**: Basic security (RLS, DAC, `SET search_path = ''`, `current_profile_id()`/`current_user_role()`, negative tests) continues to be enforced on every milestone (Layer 1); proposed Layer 2 adds a dedicated 13-point Independent Final Security & Privacy Audit inside Phase 17 (including legacy RPC hardening audit, e.g. `20261103120000` `search_path`, and SW/IndexedDB shared-device hygiene). Historical `SECURITY DEFINER` functions must be hardened strictly through **new forward migrations**, **never** by rewriting or editing already-applied migration history.

---

## 7. Multilingual Architecture (Phase 12)

- **Scope**: Farmer Portal (`/farmer/*`, intake, stepper, quotes, fleet). Technician and Service Centre administration portals remain strictly in English.
- **Supported Languages**: English (`en`), Hindi (`hi`), and Marathi (`mr`).
- **Typography**: Noto Sans Devanagari web font stack supporting native script rendering for Hindi and Marathi ligatures and conjuncts.
- **Voice Transcription Canonical Invariant**: Groq Whisper Large V3 automatic language detection across Marathi, Hindi, and English is preserved without changes. Original spoken transcripts remain canonical and are never automatically overwritten with machine translations.
- **Zero Cost & Free-Tier Guard**: Strictly 100% free of cost. Zero paid translation APIs or services.
- **Architecture**: Lightweight, type-safe dictionary mapping (zero heavy runtime i18n bundle overhead). Language preference stored in `localStorage` and optionally synchronized with `profile.preferred_language`.
- **Responsive Mobile Invariant**: 320px–375px mobile viewport validation ensuring zero text clipping or horizontal layout breaking under Devanagari text expansion.

---

## 8. Verification & Provisional Release Criteria

- **Automated Test Suite (Verified Locally Post-Phase-15-M7 [`#47`–`#55`])**: **525 passing test assertions** across **33 tracked `tests/*.test.mjs` files** (`0` failures, `0` skipped) on isolated clean PG17 Topologies A, B & C2, alongside live Staging `ubqgvhcfmrvnmrbllcom` reconciliation (`86`-row `schema_migrations` ledger, `cliMigrationListExit = 0`, `33 / 33` public table RLS, `15 / 15` M7 routines, `ADR-010` `0`-row catalogs, PostgREST RPC smoke probes & `reset_demo_data()` parity; [`PHASE15_M7_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M7_IMPLEMENTATION_REPORT.md)).
- **Staging & Production Builds**: `npm run build:staging` (`3.28s` client, `2.90s` SSR, `1.11s` Nitro, `0` errors) and `npm run build:production` (`3.10s` client, `2.53s` SSR, `1.02s` Nitro, `0` errors) passed post-M7; Phase 17 release criteria currently carry **provisional** targets of `< 2.0s` SSR / `< 10.0s` full clean build until repeatable baseline measurements establish final release gates.
- **Security Audit**: `33/33` implemented tables verified dynamically with RLS enabled post-M7 on Staging & PG17 via `pg_catalog.pg_tables`/`pg_policies` (since historical `check_table_rls()` covers only 10 Phase 1 tables); Layer 1 continuous milestone discipline active, noting `recalculate_technician_rating()` trigger grant for Phase 17 `SEC-17-02` forward `REVOKE` cleanup before Production cutover (`hwdrypkvszwrcraujctw`).
- **Free-Tier Integrity**: `$0.00` spend verified; zero paid API keys or PITR dependencies required.

---

*TRD updated: 2026-11-27 — **Phase 15 `M1–M7` COMPLETED & Staging DB Verified** (`33` Public Tables / `55` Cumulative Migrations reconciled on `ubqgvhcfmrvnmrbllcom` [`86` ledger rows, `cliMigrationListExit = 0`], `525 / 525` Tests Across `33` `.test.mjs` Files on PG17 Topologies A/B/C2, `M7-D1=1A`, `M7-D2=2A`, `M7-D3=3A`, `BLK-B04` & M7 routines live verified; Production `hwdrypkvszwrcraujctw` untouched until Phase 17)*
