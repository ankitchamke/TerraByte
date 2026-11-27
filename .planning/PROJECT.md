# TerraByte — Project Vision & Requirements

## What This Is

TerraByte is an end-to-end digital agricultural equipment repair operating system connecting farmers, certified field technicians, and central service centres. Built for **Nagpur RISE 2026 (Stage 1)**, it coordinates the complete machinery maintenance lifecycle across Maharashtra's Vidarbha agrarian heartland: from rapid breakdown intake and assistive multimodal AI diagnostics to qualified workshop-based dispatch, transparent itemized quotation, live tracking with parts blocker visibility, physical handover verification, and permanent asset service logs.

## Core Value

**Dramatically compress the time between machinery breakdown and getting back to work in the field.**

---

## Strict Budget & Operating Constraints

- **$0.00 Free-Tier Budget Constraint**: TerraByte is engineered to operate strictly within 100% free-tier services. Zero paid external API dependencies, zero automatic billing upgrades, and zero risk of unexpected charges.
  - **Database & Auth**: Supabase Free Tier (PostgreSQL 17, native GoTrue auth, Row Level Security).
  - **Hosting & Serverless**: Vercel Hobby / Nitro serverless deployment.
  - **AI Diagnostics**: Google Gemini 3.5 Flash-Lite under free-tier quota limits (with strict rate-limit backpressure guards and non-blocking fail-open execution).
  - **Routing & Maps**: Free, unauthenticated Open Source Routing Machine (OSRM) driving route calculations.
- **VCS & Editor Sync**: Connected to Lovable (active Phase 15 branch: `phase-15`). Never execute destructive Git history commands (`push --force`, rebase, amend).
- **Security & Authorization**: All data access governed by PostgreSQL Row Level Security (RLS) driven by native Supabase Auth. Clerk is permanently banned.
- **Source of Truth**: Live Supabase PostgreSQL is the sole source of truth. Mock stores (`tb-store.ts`) serve strictly as offline fallback fixtures.
- **Farmer Privacy**: Farmers must never access internal depot inventory counts, wholesale costs, or staff audit notes. Exact GPS coordinates are restricted to assigned technicians. Full Aadhaar numbers and document uploads are strictly prohibited.

---

## Regional & Agrarian Context

- **Anchor Geography**: **Nagpur District & Vidarbha Region, Maharashtra**.
- **Key Agrarian Hubs & Tahsils**:
  - **Katol & Narkhed**: Orange and citrus heartland; extensive use of light tractors (35–45 HP), power tillers, and micro-irrigation pump sets.
  - **Saoner & Kalmeshwar**: Intensive cotton and soybean cultivation; high demand for 45–55 HP general-purpose tractors, multi-crop seed drills, and power weeders.
  - **Umred & Bhivapur**: Paddy and chili belt; high reliance on puddling equipment, combine harvesters, and high-pressure sprayers.
  - **Hingna, Ramtek, Kamptee, Kuhi, Mouda, Parseoni**: Mixed grain, pulse, and sugarcane farming.
- **Seasonal Maintenance Windows** *(Reconciled under Approved Decisions **D3 & D4**)*:
  - **Pre-Kharif Preparation (May–June)**: Urgent overhaul window for tractors, rotavators, and disc plows prior to monsoon arrival. Machine downtime during this window directly delays sowing.
  - **Mid-Season Operations (July–September; August Highlighted Core Month)**: Intensive monsoon spraying and inter-cultivation; sprayers, tillers, irrigation drainage, and tractor hydraulic pumps under peak load (`D3`; optional per-machine `primary_crop`, machine-filtered seasonal fallback when unset).
  - **Harvest & Rabi Sowing (October–November)**: Critical peak for combine harvesters, threshers (`D4`: distinct `Thresher` maintenance profile without modifying `equipment_type` PG enum or inheriting Harvester rules), and transport trolleys. Any breakdown can lead to unharvested crop spoilage.
- **Target Fleet Machinery**:
  - Mahindra 575 DI / Yuvo 575 (45–47 HP)
  - Swaraj 744 FE / 855 FE (48–52 HP)
  - VST Shakti 130 DI Power Tiller (13 HP)
  - John Deere 5050 D / W70 Combine Harvester
  - Kirloskar 5 HP Diesel / Submersible Irrigation Pumpsets
- **Evaluation Personas**:
  - Farmer: Balasaheb Patil (`farmer.nagpur@terrabyte.demo`)
  - Technician: Ramesh Kumar (`tech.nagpur@terrabyte.demo`)
  - Service Centre: Nagpur Service Centre (`admin.nagpur@terrabyte.demo`)

---

## Requirements

### Validated & Verified (Shipped in Phases 1–14)
*Historical closure baseline verified locally against PostgreSQL 17 (`127.0.0.1:54332`) at Phase 14 closure (2026-11-09) with 430 documented passing test assertions across `25` tracked test suites in `tests/` and a clean production build (`1.32s SSR / 3.35s–3.42s client`); not rerun during this documentation-only governance update. Staging verification (`ubqgvhcfmrvnmrbllcom`) was documented through Phase 12 (staging is last known/inferred to sit at Phase 12, pending Phase 15 M6 read-only live `schema_migrations` inspection); Phase 13 & Phase 14 remote staging migrations are queued under Phase 15 M6 / proposed Checkpoint S1.*

- ✓ **Clean Full-Stack Architecture**: TanStack Start v1 (React 19) + Vite 8 + Nitro (`vercel` preset) — *Phase 1*
- ✓ **Domain Database Foundation**: PostgreSQL 17 relational schema with strict Row Level Security (RLS) across 23 domain tables (`Phases 1–14`) — *Phases 2–14*
- ✓ **Core Breakdown Intake & Fleet Management**: 2-minute breakdown reporting, symptom selection, voice description via Web Speech API, and tractor fleet tracking — *Phase 3*
- ✓ **Quotation & Authorization State Machine**: Itemized parts & labour quotes requiring mandatory farmer approval prior to disassembly — *Phase 3*
- ✓ **Operations Triage & Notifications**: Role-specific dispatch queues, unread tracking, and real-time alerts — *Phase 4*
- ✓ **Account Lifecycle Management**: Contextual back navigation, profile management, and atomic account deletion (`public.delete_user_account()`) — *Phase 5.1*
- ✓ **Demo Hygiene & Deterministic Reset**: Dual-key authorized atomic RPC `public.reset_demo_data()` restoring baseline fixtures without touching real user records — *Phase 5.2*
- ✓ **Notification & Product Communication Polish**: Aligned completion copy (*"Repair Complete & Saved to Service History"*), bounded 25-item queries, and user-switch state flushing — *Phase 5.3*
- ✓ **Governed Cancellation Approval**: Direct cancellation for unassigned requests; structured Service Centre review and technician work-holds for active repairs — *Phase 5.4*
- ✓ **Ticket-Scoped Chat & Quote Revision**: Real-time messaging thread (`<RepairChat />`), line-by-line quote diffing (`<QuoteComparison />`), and canonical `TB-4489` baseline — *Phase 5.5*
- ✓ **Handover & Completion Sign-Off**: Technician "Complete & sign off", immediate auto-generation of immutable `service_history` (`INV-TB-xxxx`), and dedicated Closed/Cancelled tabs — *Phase 5.6*
- ✓ **Production Readiness & UI Hardening**: Component error boundaries (`<ComponentErrorBoundary />`), lightbox modal, and SEO metadata — *Phase 6*
- ✓ **Realtime WebSocket Synchronization**: Debounced event coalescing (300ms window) on `postgres_changes` across tickets and dashboards, plus Optimistic Concurrency Control (OCC) — *Phase 7*
- ✓ **Deployment Health & Route Logistics (OSRM)**: Timing-safe Bearer health check (`/api/health`), coarse village/tahsil location intake, optional device GPS capture, and OSRM in-app driving distance/ETA calculations — *Phase 8*
- ✓ **Service Centre Parts Desk & Requisitions**: Centralized Nagpur depot inventory (`/admin/parts-desk`), technician pickup requisitions (`/technician/job/:id`), and concurrency-safe atomic handoff with row locking — *Phase 9.1*
- ✓ **Stock Movements & Sales History**: Movement ledger (`RECEIVED`, `ISSUED_TO_REPAIR`, `RETURNED`, `ADJUSTMENT`), repair sales history, and quote item catalog linking (`catalog_part_id`) — *Phase 9.2*
- ✓ **Unavailable Parts Sourcing & ETA Coordination**: Per-item sourcing ETAs on requisitions, critical-path synchronization to `parts_hold`, and out-of-stock handoff locks — *Phase 9.3*
- ✓ **Parts-Specific Real-Time Notifications**: Role-specific alerts for Service Centre, assigned technician, and farmer with privacy boundaries — *Phase 9.4*
- ✓ **Profile Security Separation**: Decoupling `public.profiles` from `auth.users.id`, segregating credentials in `public.profile_auth_secrets` with zero admin read access — *Phase 10*
- ✓ **Visual Defect Diagnostics (Google Gemini AI)**: Multimodal tractor damage assessment via Google Gemini 3.5 Flash-Lite, bounded claim tokens, fail-closed consent, fail-open submission, `<DefectAnnotationCanvas />`, and `<VisualDefectDiagnosticViewer />` — *Phase 11 (Completed & Staging Verified)*
- ✓ **Multilingual Farmer Experience (English + Hindi + Marathi)**: Trilingual farmer interface (`en` | `hi` | `mr`) with Noto Sans Devanagari typography, compact top nav selector (`EN` / `हिं` / `म`), canonical voice transcription preservation (Groq Whisper Large V3), responsive 320px–1440px overflow immunity, and verified staging demo reset — *Phase 12 (Completed & Staging Verified)*
- ✓ **Technician Trust, Shared Workshops & Accountability**: Independent `repair_facilities`, ownership/manager/technician memberships (`facility_memberships`), in-person physical KYC, admin-verified AI skills, verified ratings (`NULL` default), operational load-test completion gates, offline payment clearance, digital handover & custody receipt — *Phase 13 (Completed Local; Pending Remote Staging Gate)*
- ✓ **Smart Dispatch & Emergency Response (Closed with Deferred Items)**: Workshop-origin OSRM road routing, Option C Qualification-First ranking, strict Haversine ban, graceful OSRM outage fallback, dual delivery modes (`DOORSTEP` vs `WORKSHOP_DROPOFF`), immobile machinery lock, atomic bay reservation & `RCP-TB-YYYYMMDD-XXXX` receipts, and manual technician dispatch/reassignment — *Phase 14 (Milestones 1–5 Signed Off; `M2-QA-01..04` Deferred to Phase 17 Staging)*

### Active & Completed Scope (Phase 15 — **M1–M7 + PRODUCTION CUTOVER `#01`–`#56` COMPLETED & VERIFIED (`hwdrypkvszwrcraujctw` & `ubqgvhcfmrvnmrbllcom`)**)
- [x] **Phase 15: Preventive Maintenance Intelligence, Offline Field Reliability & Environment Reconciliation** ([`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md)):
  - **Milestone M1 (`COMPLETED & VERIFIED LOCAL PG17` — `#47`–`#50`, `50` migrations, `485 / 485` tests across `27` suites at M1 closure; `BLK-B04` deferred to M6/Phase 17)**:
    1. **M1 — Operating-Hour Intelligence (`COMPLETED`)**: Append-only `INTEGER` meter ledger (`equipment_hour_logs` + `equipment_hour_corrections`, `baseline_hours` / `baseline_established_at` / `hours_updated_at` / `hours_updated_by` / `last_meter_source` / `is_immobile` / `primary_crop`, `'MIGRATION_BASELINE'` backfill, `'INITIAL_REGISTRATION'` insert trigger); owning farmer + assigned active non-hold/accepted tech submissions (`status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`, `p_repair_request_id` validated for both roles); Admin blocked from routine logs and scoped to strictly downward stale-checked review (`equipment -> repair_facilities -> repair_requests -> child` canonical total lock order) + bounded bidirectional audited moderation (`admin_moderate_equipment_hours`, `>= 15`-char reason, `moderation_category`, mandatory `evidence_reference` & baseline re-anchoring on `'METER_REPLACEMENT'`); Facility `OWNER`/`MANAGER` custody-only; **server-authoritative lifecycle & decline RPCs (`create_breakdown_repair_request`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`, plus M1-hardened `submit_workshop_dropoff_repair` [`BLK-B01`]) replacing direct client `equipment.update({ status })` & `declineRepairRequest()` (`technician_id = NULL` + timeline) and revoking ALL technician `UPDATE` RLS + protected column/`service_role` `equipment` DAC**; `#03 pg_default_acl` override on both M1 tables; `SECURITY INVOKER` 3-layer `terrabyte.equipment_op` & anonymization mutation guards vs `OWNER TO postgres` `SECURITY DEFINER` RPCs/sync triggers (`fn_sync_equipment_immobility()` multi-repair recomputation); `ON DELETE CASCADE` + full `delete_user_account()` FK graph & `repair_request_id`-scoped `reset_demo_data()`; tightened `repair_notes` & `repair_timeline` `INSERT` RLS + `trg_protect_profile_role` cleanup; **Strategy B** `on_auth_user_created` trigger restoration (`handle_new_user()` + `notify_admin_on_technician_registration()`, `OWNER TO postgres`, `SET search_path = ''`, hardened grants; hosted `auth.users` ownership check gated for M6/Phase 17); EN/HI/MR localization ([`phase15.ts`](../src/lib/i18n/phase15.ts)); report & QA checklist under `docs/audits/phase-15/`.
  - **Milestone M2 (`COMPLETED & VERIFIED LOCAL PG17` — `#51` `20261111120000`, `51` cumulative migrations, `29 / 29` public tables RLS-protected, `494 / 494` tests across `28` suites on PG17 Topologies A, B & C2; `build:staging` & `build:production` pass)**:
    2. **M2 — Preventive Maintenance Intelligence (`COMPLETED` — Seeds Inactive-by-Default per `M2-D1=1A`)**: Added `equipment.maintenance_profile` (`'AUTO' | 'THRESHER'`, preserving `equipment_type` PG enum intact, `resolve_maintenance_profile()` isolating `'Thresher'` from `'Harvester'`), chronological `external_maintenance_logs` (created before `preventive_alert_states`, `'HISTORICAL_CONFLICT_RETAINED'` backdating non-mutation, `'FARMER_REPORTED_UNVERIFIED'` badge), `preventive_maintenance_rules` & `vidarbha_crop_advisories` (`0` pre-seeded rows, `is_active = false` + `chk_rule_verified_before_activation` / `chk_advisory_validated_before_activation` provisional until archived OEM/ICAR & agronomy validation before seed activation), `PRE_KHARIF`/`MID_SEASON` (`Aug` peak)/`HARVEST_PRE_RABI` seasonal & case-insensitive crop filtering, conservative `baseline_hours` initial anchor (`'EQUIPMENT_BASELINE'`), `DUE_SOON`/`DUE`/`OVERDUE` alerts with silent `snoozed_until` expiry resume, `'TRACKING'` carryover across `METER_REPLACEMENT` (`M2-D2=2A`), `fn_resolve_preventive_alerts_on_service_history()` (`M2-D3=3A` `'BREAKDOWN'` non-reset & dynamic M3 readiness), synchronized teardown in `reset_demo_data()`/`delete_user_account()`, [`preventive-maintenance.ts`](../src/lib/services/preventive-maintenance.ts), EN/HI/MR dictionary namespaces, Farmer UI (`/farmer`, `/farmer/equipment`, `/farmer/equipment/$id`), and `TEST-15-02A..02H`.
  - **Milestone M3 (`COMPLETED & VERIFIED LOCAL PG17` — `#52` `20261111180000`, `52` cumulative migrations, `30 / 30` public tables RLS-protected, `502 / 502` tests across `29` tracked files on PG17 Topologies A, B & C2; `build:staging` & `build:production` pass)**:
    3. **M3 — Preventive Service Packages (`COMPLETED` — `M3-D1=1A`, `M3-D2=2A`, `M3-D3=3A`, `D6`, `D10`)**: Curated `public.preventive_service_packages` (`is_active DEFAULT false`, `requires_quote = TRUE` D6 check, `0` pre-seeded rows, `fn_validate_preventive_package()` checking active verified `covered_rule_ids`), `public.repair_requests` M3 columns (`request_type`, `preventive_package_id`, `preventive_alert_id`) with column DAC + `guard_repair_request_preventive_columns()` keeping direct `'BREAKDOWN'` inserts `100%` compatible, `book_preventive_service_package()` immediate 1-click booking (`DOORSTEP` or **24h** `WORKSHOP_DROPOFF` bay hold + atomic TX rollback, server-derived `equipment.is_immobile`, open alert linking), forward-hardened `release_cancelled_workshop_equipment()` (B3 canonical lock + `OWNER TO postgres`), `fn_unlink_cancelled_preventive_alert()`, synchronized `submit_workshop_dropoff_repair()`, `cancel_repair_request()`, `approve_repair_cancellation()`, `reset_demo_data()`, `delete_user_account()`, `<PreventivePackagesCard />` (`/farmer/equipment/$id`), `/farmer/repair/$id` preventive badge/scope card, `PrototypeStatusCard` copy update, EN/HI/MR `preventivePackages` namespace, and `TEST-15-03A..03G`.
  - **Milestone M4 (`COMPLETED & VERIFIED LOCAL PG17` — `#53` `20261112000000`, `53` cumulative migrations, `32 / 32` public tables RLS-protected, `506 / 506` tests across `30` tracked files on PG17 Topologies A, B & C2; `build:staging` & `build:production` pass)**:
    4. **M4 — Digital Checklists & Technician Offline Read Cache (`COMPLETED` — `M4-D1=1A`, `M4-D2=2A`, `M4-D3=3A`, `D7`, `D8`, `D9`)**: `public.checklist_templates` (`is_active DEFAULT false`, `0` pre-seeded rows pending verified template archival) & `public.repair_checklist_items` (`#03` ACL `authenticated SELECT`-only, RPC-only writes), `#36`/B3-locked `seed_repair_checklist()`, `update_repair_checklist_item()` (`40001` OCC), `add_custom_checklist_item()`, `get_repair_checklist()`, forward-updated `complete_repair()` (`P0001 CHECKLIST_INCOMPLETE` preserving checklist-less breakdowns), `reset_demo_data()` & `delete_user_account()` teardown, profile-partitioned IndexedDB `terrabyte-field-offline-v1` read cache (`read-cache.ts`), static `public/sw.js` + `public/manifest.webmanifest` (`vite.config.ts` untouched), logout/demo-reset/delete/profile-switch purge hooks, `Shell` offline banners + non-UUID mock cleanup (`technician/job/$id.tsx`), EN/HI/MR `checklists` parity, `<TechnicianChecklistPanel />`, `<FarmerChecklistSummaryCard />`, and `TEST-15-04A..04E`.
  - **Milestone M5 (`COMPLETED & VERIFIED LOCAL PG17` — `#54` `20261112120000`, `54` cumulative migrations, `33 / 33` public tables RLS-protected, `512 / 512` tests across `31` tracked files on PG17 Topologies A, B & C2; `build:staging` & `build:production` pass)**:
    5. **M5 — Offline Synchronization (`COMPLETED` — `M5-D1=1A`, `M5-D2=2A`, `M5-D3=3A`, `D7`, `D8`, `#36`)**: `public.offline_mutation_receipts` (`#03` ACL `authenticated SELECT`-only, `'APPLIED'` & `'NEEDS_REVIEW'` w/ `server_snapshot = NULL` on reassignment, `42501 DUPLICATE_MUTATION_ID_CONFLICT` collision guard), `repair_notes.is_internal` + `chk_repair_notes_text_length` + farmer `SELECT` RLS exclusion + internal timeline skip, `replay_offline_checklist_item()`, `replay_offline_repair_note()`, `prune_old_offline_mutation_receipts()` (`LIMIT 500`, `>= 90d` post-terminal `status_since`), `reset_demo_data()` & `delete_user_account()` teardown, IndexedDB `v2` profile-partitioned `mutation_outbox`, FIFO RPC replay (`sync-queue.ts` strictly restricted to `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE`; `SAVE_DIAGNOSIS_FINDINGS` excluded), `<SyncOutboxDrawer />`, `Shell` offline queue counts, `PrototypeStatusCard` M5 copy, and `TEST-15-05A..05E`.
  - **Milestone M6 (`COMPLETED & STAGING DB VERIFIED` — `M6-D1=1A`, `M6-D2=2A`, `M6-D3=3A`, `TEST-15-06A..06E`)**:
    6. **M6 — Environment Reconciliation & Release Migration (`COMPLETED & STAGING DB VERIFIED`)**: Verified `staging_pre_m6_20261126075014.sql` backup (`450,933` bytes), applied **Batch A (`#40`–`#46`) + Batch B (`#47`–`#54`)** live on Staging `ubqgvhcfmrvnmrbllcom` (`85` `schema_migrations` rows, `cliMigrationListExit = 0`), verified `33 / 33` dynamic RLS tables, `#03` ACLs (`10 / 10`), `BLK-B04` + `16 / 16` Phase 13–15 routines, `ADR-010` `0`-row inactive catalogs, PostgREST/RPC smoke & `reset_demo_data()` restoration; removed synthetic `4`-bay `isMigrationPending()` fallback in [`facility-capacity.ts`](../src/lib/services/facility-capacity.ts) (`M6-D2=2A`), preserved `PrototypeStatusCard` copy (`M6-D3=3A`), prepared Phase 17 Production Cutover Manifest (`NOT EXECUTED`; excludes `20261106153000` verbatim), and passed **`518 / 518` tests across all `32` `.test.mjs` files** on clean isolated PG17 ([`PHASE15_M6_IMPLEMENTATION_REPORT.md`](../docs/audits/phase-15/PHASE15_M6_IMPLEMENTATION_REPORT.md)). Production (`hwdrypkvszwrcraujctw`) remains untouched (**Exclusive to Phase 17**).
  - **Milestone M7 & Governed Production Cutover (`#55`–`#56` — `M7-D1=1A`, `M7-D2=2A`, `M7-D3=3A`, `SEC-17-02`, `TEST-15-07A..07F`, `TEST-15-06F`) — `COMPLETED, STAGING & PRODUCTION VERIFIED`**:
    7. **M7 & Phase 15 Closure — Equipment Removal, Admin Consoles, Quick-Demo Env Routing & Production Cutover**: M7 (`#55`) added `equipment.archived_at` & `technician_profiles.bio` (`0` new tables -> `33 / 33` RLS), Farmer delete/archive & external-log amend/delete (EN/HI/MR), `/admin/farmers` (`0` `profile_auth_secrets` access), 4-tab `/admin/catalog` (`ADR-010`), `update_technician_self_profile()`, `HourGovernancePanel` guard, and `<DemoTag />` + `tb.*` mock cleanup. Closure added [`src/lib/demo.ts`](../src/lib/demo.ts) quick-demo env routing (`@terrabyte.demo` default/Prod vs `.staging@terrabyte.app` Staging) + additive `#56` [`20261113120000_prod_cutover_security_parity.sql`](../supabase/migrations/20261113120000_prod_cutover_security_parity.sql) (`SEC-17-02`), passing **`526 / 526` tests across `33` `.test.mjs` suites on PG17 Topologies A, B & C2**, backed up & restore-verified `prod_pre_cutover_20261127084814.sql` (`333,130` bytes), executed governed Production cutover (`hwdrypkvszwrcraujctw`, `59` ledger rows excluding `#39` SQL verbatim, `33 / 33` RLS, `cliMigrationListExit = 0`, exact `3` `@terrabyte.demo` `auth.users`, `0` data loss), and synced `#56` onto Staging (`87` ledger rows, `cliMigrationListExit = 0`); see [`PRODUCTION_CUTOVER_REPORT.md`](../docs/audits/phase-15/PRODUCTION_CUTOVER_REPORT.md).

### Proposed Delivery Gates & Roadmap Sequence (Post-Phase 15 — Pending Project Owner Approval)
> [!NOTE]
> The Checkpoint S1 / Phase 16 / Phase 17 sequencing and Two-Layer Security Governance model below (`ADR-009` and `ADR-010`) are **Proposed / Pending Project Owner Approval** in [`.planning/DECISIONS.md`](DECISIONS.md) and do not represent already-signed-off approvals. Existing Phase 1–14 continuous RLS/DAC security discipline remains active in the interim.

- **Checkpoint S1 (Gate): Pre-Phase 16 Staging Readiness & Functional Exposure Checkpoint** *(Proposed under ADR-009 — Pending Project Owner Approval; strictly separate from Phase 17 and NOT numbered Phase 17A; shares **one cumulative staging rollout** with Phase 15 M6)*: Decoupled DB migration batching on Staging (`ubqgvhcfmrvnmrbllcom`: cumulative Phase 13 + Phase 14 catch-up + approved Phase 15 migrations) gated by four mandatory safety prerequisites — **(1) backup verification** (non-empty, restorable local `pg_dump` + baseline row counts), **(2) pre-execution read-only live ledger & migration compatibility inspection**, **(3) prepared recovery plan** (restore + reverse-DDL rollback), and **(4) post-migration Phase 13/14/15 invariant & dynamic `33`-table RLS verification** (`pg_tables`/`pg_policies` since `check_table_rls()` covers only 10 tables) — followed by `build:staging` preview deploy, controlled seeded fixtures, full functional UI audit across Farmer/Technician/Service Centre/Admin routes, screenshot capture, and pre-redesign functional bug triage. **Production (`hwdrypkvszwrcraujctw`) remains strictly untouched here and is governed exclusively in Phase 17.**
- **Phase 16: Complete UI/UX Redesign, Interactive Polish & Responsive Localisation** *(Proposed Sequence — Pending Project Owner Approval under ADR-009)*: Visual & ergonomic redesign grounded in Checkpoint S1 across Farmer Portal, Technician Workbench, Service Centre / Admin Operations (`/admin/*` & `/service-centre` redirect), and Public Homepage (`/`, redesigned then localized EN/HI/MR), navigation simplification, component hierarchy, mobile-first (`320px–375px`+), $\ge 44\text{px}$ touch targets, Devanagari expansion resilience, and UI state polish — with zero backend feature changes or security weakening.
- **Phase 17: Master QA, Independent Security Audit & Exclusive Production Release** *(Proposed Two-Layer Audit Expansion under ADR-010 — Pending Project Owner Approval)*: Complete multi-role regression suite, offline/concurrency stress tests, Deferred Phase 14 QA items (`M2-QA-01` through `M2-QA-04`), dedicated 13-point Independent Final Security & Privacy Audit (hardening any historical `SECURITY DEFINER` functions strictly via forward migrations, never rewriting already-applied migration history), **provisional** build/performance targets (`< 2.0s` SSR / `< 10.0s` full clean build until repeatable baseline measurements establish final thresholds), exclusive governed production migration (`hwdrypkvszwrcraujctw`) with free-tier `pg_dump` backup & reverse DDL rollback scripts, and release sign-off.

*(Continuous Security Baseline: Existing Phase 1–14 RLS, DAC, `SET search_path = ''`, `current_profile_id()`/`current_user_role()`, and negative cross-role tests continue on every milestone while `ADR-009` and `ADR-010` await formal Project Owner approval.)*

---

## Dual Service Delivery Modes & Immobile Decision Gate

TerraByte coordinates two distinct physical repair service delivery modes:

```mermaid
flowchart TD
    Breakdown["Farmer Reports Breakdown"] --> CheckMobility{"Is Machine Immobile?<br/>(Engine seized, wheel off, stopped)"}
    
    CheckMobility -- "Yes (is_immobile = true)" --> LockDoorstep["LOCK SERVICE MODE: Doorstep / On-Field Only<br/>(Workshop Drop-Off Disabled)"]
    CheckMobility -- "No (is_immobile = false)" --> AllowChoice["Farmer Chooses Delivery Mode"]
    
    AllowChoice --> ModeA["Mode A: Doorstep / On-Field Service"]
    AllowChoice --> ModeB["Mode B: Workshop Drop-Off"]
    LockDoorstep --> ModeA
    
    ModeA --> RouteA["Technician travels from registered workshop to field<br/>(OSRM road distance & driving duration calculated)"]
    ModeB --> RouteB["Farmer transports equipment to approved workshop<br/>(Drop-off receipt RCP-TB-xxxx issued upon intake)"]
```

1. **Flow A: Doorstep / On-Field Service**:
   - Technician travels from their registered workshop location to the farmer's field/village.
   - Required whenever machinery cannot be safely moved.
   - Distance and driving duration calculated authoritatively via OSRM.
2. **Flow B: Workshop Drop-Off**:
   - Farmer brings operable equipment to an approved workshop (`drop_off_approved = true`).
   - Workshop equipment check-in receipt (`RCP-TB-xxxx`) generated upon intake, recording condition and intake odometer/hours.
   - Workshop capacity tracked against `max_equipment_capacity`.
3. **Immobile Decision Gate**:
   - If farmer marks machine as completely stopped (`is_immobile = true`), **Workshop Drop-Off is strictly disabled**.
   - Farmer is warned not to attempt dangerous field towing; an eligible technician is dispatched directly to the field.

---

## Approved Product-Level Architectural Decisions

> [!IMPORTANT]
> **Product Direction Approved — Implementation Pending**:  
> The 8 decisions below represent confirmed **product-level behaviors and operational policies**. Approval of these product decisions does **NOT** automatically approve specific database schemas, table definitions, RPCs, RLS policies, or migration scripts for future phases (Phases 12–15). All database implementation designs remain proposed engineering drafts subject to explicit technical review and approval prior to implementation in their respective future phases.

| Decision ID | Title | Summary of Approved Architecture | Target Phase |
| :--- | :--- | :--- | :---: |
| **ADR-001** | Shared Workshops & Membership | Independent `repair_facilities` entity. Explicit separation between workshop ownership (`owner_profile_id`), technician membership via `facility_memberships` (`OWNER`, `MANAGER`, `TECHNICIAN` roles), and admin drop-off approval gate (`drop_off_approved`). Technician dispatch location is strictly their registered workshop location (`repair_facilities.latitude/longitude`); **no continuous live GPS tracking of technicians**. | Phase 13 |
| **ADR-002** | Immobile Machinery Protocol | Immobile machinery (`is_immobile = true`) mandates Doorstep repair. Workshop Drop-Off is locked out. Heavy towing is deferred. | Phase 14 |
| **ADR-003** | Workshop Capacity Tracking | Workshops enforce `max_equipment_capacity`. Active repairs tracked; over-capacity workshops blocked from new drop-offs. | Phase 14 |
| **ADR-004** | Privacy-Conscious Physical KYC | Physical in-person KYC at Nagpur Service Centre only. Zero Aadhaar document uploads; zero full Aadhaar number storage. Admin-only RPC verification. | Phase 13 |
| **ADR-005** | Authoritative OSRM Road Routing | Road distance and driving duration calculated from registered workshop coordinates using OSRM with **no continuous live GPS tracking**. Straight-line Haversine distance strictly banned. Graceful outage fallback: *"Road Distance Temporarily Unavailable"*. OSRM driving duration is an estimated road duration without real-time traffic conditions. | Phase 14 |
| **ADR-006** | Multilingual Scope Boundaries | Farmer UI localized in English, Hindi, and Marathi (`en` \| `hi` \| `mr`) with Noto Sans Devanagari typography. Technician/admin portals remain English. Groq Whisper voice input preserves canonical native spoken transcripts. | Phase 12 |
| **ADR-007** | Admin Gate for AI Expertise | AI suggests technician brand and skill tags based on repair history; Service Centre admin must explicitly approve tags before public display. | Phase 13 |
| **ADR-008** | Verified-Only Ratings Engine | Reviews gated strictly by completed `service_history` records. Unrated technicians default to `NULL` (*"New / Unrated"*). No fake 5.00 ratings. | Phase 13 |

> [!NOTE]
> **Pending Governance Proposals (`ADR-009` & `ADR-010`)**: Proposed governance records `ADR-009` (Checkpoint S1 Staging Exposure Gate) and `ADR-010` (Two-Layer Continuous + Independent Final Security Governance) remain **Proposed / Pending Project Owner Approval** in [`.planning/DECISIONS.md`](DECISIONS.md) and are intentionally excluded from the approved ADR table above.

---

## Out of Scope & Deferred Roadmap (Post-Hackathon)

The following capabilities are deliberately deferred post-hackathon to maintain hyper-focus on core repair execution reliability:
1. **Integrated Payment Gateway (UPI / Razorpay Escrow)**: Offline / cash-on-delivery settlement with verifiable itemized receipts.
2. **Third-Party Towing / Flatbed Dispatch**: Farmer transport or on-field repair only; specialized flatbed logistics deferred.
3. **SMS / WhatsApp Webhook Bot (Twilio / Gupshup)**: In-app real-time notifications only; avoids external telephony recurring costs.
4. **Tractor CAN Bus J1939 Telematics**: Visual photo assessment and symptom reporting replace expensive OBD/CAN hardware dongles.
5. **Multi-Depot Inter-Store Transfers**: Single central Nagpur district depot handles all parts inventory movements.
6. **Government DigiLocker / Aadhaar Online API**: Replaced by robust, privacy-safe physical in-person KYC at the central service centre.

---

*Last updated: 2026-11-27 — **Phase 15 `M1–M7` + Governed Production Cutover (`#01`–`#56`) COMPLETED & VERIFIED** (`hwdrypkvszwrcraujctw` [`59` ledger rows, `#39` SQL excluded] & `ubqgvhcfmrvnmrbllcom` [`87` ledger rows] in sync at `56` migrations / `33 / 33` RLS / `cliMigrationListExit = 0`, `SEC-17-02` & `BLK-B04` live verified, `526 / 526` tests across all `33` `.test.mjs` files on PG17 Topologies A/B/C2, [`src/lib/demo.ts`](../src/lib/demo.ts) quick-demo env routing; [`PRODUCTION_CUTOVER_REPORT.md`](../docs/audits/phase-15/PRODUCTION_CUTOVER_REPORT.md))*
