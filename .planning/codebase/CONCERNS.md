# Codebase Concerns, Risks & Technical Debt

**Initial Analysis Date:** 2026-11-04  
**Phase 15 M1 Implementation Refresh:** 2026-11-09 (`phase-15` working tree atop `034c377`)

## 1. Tech Debt

**Monolithic In-Memory Fallback Store (`tb-store.ts`):**
- Issue: `src/lib/tb-store.ts` is over 1,700 lines (74 KB). It contains mock seed data, in-memory state mutation functions, and catalog fixtures duplicating live database schemas.
- Files: `src/lib/tb-store.ts`
- Impact: High cognitive overhead and risk of divergence between live PostgreSQL behaviors and offline mock implementations.
- Fix approach: Modularize `tb-store.ts` into discrete sub-stores (`mock-parts.ts`, `mock-repairs.ts`, `mock-profiles.ts`) or keep mock stores strictly bounded to fallback/demo formatting while Phase 15 M4/M5 builds user-scoped IndexedDB offline caches backed by real PostgreSQL snapshots.

**Application-Level Dual Write for Profile Contacts:**
- Issue: Updating user profile details in `src/lib/services/profile.ts` performs separate writes to `public.profiles` and `public.profile_contacts` in client code.
- Files: `src/lib/services/profile.ts`
- Impact: If the second write fails, profile metadata and contact information can fall out of sync.
- Fix approach: Encapsulate profile and contact updates in an atomic PostgreSQL stored procedure (e.g. `update_user_profile_and_contacts()`).

**Accumulated SQL Migration Footprint, Remote Staging Lag & Drift Masks:**
- Issue: `supabase/migrations/` holds **47 tracked forward migration files** (`46` Phases 1–14 baseline files repaired for clean-install compatibility via Stage 1 Option B + **`20261110000000_phase15_m1_hours_lifecycle_auth.sql`**). Remote Staging (`ubqgvhcfmrvnmrbllcom`) is **last known/inferred to sit at Phase 12 (`20261106153000`)** (pending M6 read-only live `schema_migrations` ledger inspection), whereas **Phase 13 (`20261106160000`)**, **Phase 14 (6 files)**, and **Phase 15 M1** exist locally only. Several services (`facilities.ts`, `technicians.ts`, `reviews.ts`, `auth.ts`) show explicit migration-pending fallbacks, while `facility-capacity.ts` (`isMigrationPending()`) silently masks missing Phase 14 capacity tables/RPCs with synthetic 4-bay responses; `20261106153000` contains staging-only demo UUID pairs unsuitable for Production (`hwdrypkvszwrcraujctw`).
- Files: `supabase/migrations/*.sql`, `src/lib/services/{facilities,facility-capacity,technicians,reviews}.ts`
- Impact: Deploying Phase 15+ frontend bundles to staging without catch-up migrations causes workshop/KYC/review/hour-ledger failures or silent capacity masks; hosted `auth.users` trigger ownership for `on_auth_user_created` also requires verification before remote staging/production DDL application (`20261110000000` restores `on_auth_user_created` cleanly on local PG17).
- Fix status & remaining work: Phase 15 **M1 (COMPLETED & LOCALLY VERIFIED ON PG17)** eliminated client `equipment.update({ status })` and `declineRepairRequest()` (`technician_id = NULL`) via `OWNER TO postgres` server-authoritative lifecycle RPCs (`create_breakdown_repair_request`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`, plus M1-hardened `submit_workshop_dropoff_repair` [`BLK-B01`]), revoked ALL technician `UPDATE` RLS & protected column/`service_role` DAC on `equipment`, enforced `equipment -> repair_facilities -> repair_requests -> child` canonical total lock order (`B3`), separated `SECURITY INVOKER` 3-layer `terrabyte.equipment_op` guard triggers from `OWNER TO postgres` `SECURITY DEFINER` RPCs/sync triggers (`B2`), hardened multi-repair `fn_sync_equipment_immobility()` + full `delete_user_account()` FK graph + `repair_request_id`-scoped `reset_demo_data()`, tightened `repair_notes`/`repair_timeline` `INSERT` RLS, and restored `on_auth_user_created` (`Strategy B`); **M6 (Environment Reconciliation & Release Migration — PENDING)**, sharing **one cumulative staging rollout** with proposed **Checkpoint S1 (`ADR-009` — Pending Approval)**, will verify hosted `auth.users` trigger ownership, test drift-clone replay, run read-only live `schema_migrations` inspection + verified `pg_dump` backup + recovery plan before Batch A + Batch B staging apply, clear drift masks, and prepare the scrubbed Phase 17 cutover package while keeping Production (`hwdrypkvszwrcraujctw`) untouched until **Phase 17**. Pre-existing Phase 13 `BLK-B04` (`guard_technician_profile_mutation()` ownership mismatch) remains tracked outside M1 for M6/Phase 17.

---

## 2. Known Bugs & Operational Fragilities

**Premature Offline Sync Claim in Shell Banner & Mock Job Contamination:**
- Symptoms: When offline, the global `Shell` header (`src/components/tb.tsx#L429-L433`) currently renders `"Offline — your entries are saved on this phone and will sync when signal returns"` for all non-farmer roles prior to M4/M5 implementation. Separately, `src/routes/technician/job/$id.tsx` (`L177-L249`, `L354-L367`) silently falls back to static `tb.repairs` fixtures when live queries reject/omit quotes and checks `profile?.role === "service_centre"` (`L331`) instead of `"admin"`.
- Files: `src/components/tb.tsx`, `src/routes/technician/job/$id.tsx`, `src/lib/i18n/dictionaries/`
- Impact: Misleads technicians/admins today and risks blending real offline technician caches with stale mock fixtures during M4/M5 sync.
- Fix approach: Per Approved Decision **D7** (initial offline sync strictly bounded to Technician Workbench checklists and notes — `UPSERT_CHECKLIST_ITEM` & `ADD_REPAIR_NOTE`, excluding diagnosis findings; breakdowns/hours/quotes/handover online-only), Phase 15 **M4–M5** updates `Shell` copy per role, isolates offline technician snapshots cleanly in profile-partitioned IndexedDB, eliminates `tb.repairs` mock contamination, tightens legacy `repair_notes` & `repair_timeline` `INSERT` RLS while enforcing uniform `'REQUESTED'` lock across checklists/notes/hours, and verifies across M6 / Gate S1 and Phase 16.

**Public OSRM Rate Throttling:**
- Symptoms: Occasional HTTP 429 or timeout errors when calculating route estimates for field technician dispatches.
- Files: `src/lib/services/routing.ts`, `src/routes/api/route-estimate.ts`
- Trigger: Multiple concurrent dispatches or high traffic against the free public OSRM endpoint (`router.project-osrm.org`).
- Workaround: Under the `$0.00` free-tier invariant, never treat Google Maps paid routes as a silent fallback; fail safely to `"Road Distance Temporarily Unavailable"` without Haversine substitution.

**SSR Error Normalization in Nitro:**
- Files: `src/server.ts`, `src/lib/error-capture.ts`
- Why fragile: Nitro/h3 swallows uncaught server exceptions into 500 JSON bodies (`{"unhandled":true,"message":"HTTPError"}`), preventing standard try/catch wrappers from triggering.
- Current mitigation: `normalizeCatastrophicSsrResponse()` wrapper in `src/server.ts` catches and unwraps these payloads into styled error pages.

**Lovable VCS History Synchronization:**
- Files: `AGENTS.md`, `.git`
- Why fragile: Repository is bi-directionally connected to Lovable. Force pushing, amending commits, or rebasing destroys history synchronization on the Lovable platform.
- Safe modification: Always create additive conventional commits; never run `git push --force`.

---

## 3. Security Considerations & Privacy Boundaries

**Offline Cache, Service Worker & Shared-Device Privacy (Phase 15 M4/M5 Surface):**
- Risk: Rural field technicians and farmers often share mobile devices; naive Service Worker (`public/sw.js`) or IndexedDB caching could leak another user's cached repair tickets, customer contact details, or queued mutations across logins, demo resets, or account deletions.
- Files: Future Phase 15 M4/M5 SW/IndexedDB modules, `src/lib/auth.ts`, `src/lib/services/profile.ts`, `src/routes/profile.tsx`, `src/components/tb.tsx`
- Mitigation plan: Partition IndexedDB/SW caches strictly by `profileId` for **Technician Workbench only** (`D7`, outbox strictly `UPSERT_CHECKLIST_ITEM` + `ADD_REPAIR_NOTE`, fail-closed cross-actor/cross-repair duplicate `client_mutation_id` rejection with zero payload disclosure, 90-day post-terminal `r.status_since` bounded `LIMIT 500` receipt pruning leaving terminal repairs fail-closed and preserving permanent checklists/notes/timeline/service history), purge all cached entries and queued items on `signOut()`, user/profile switch, demo-ID-scoped `reset_demo_data()`, AND in browser client immediately after `delete_user_account()` succeeds, exclude SSR auth HTML/`/api/*`/`profile_auth_secrets`/unassigned GPS, enforce `NEEDS_REVIEW` conflict isolation without cross-tech transfer (`D8`), run Layer 1 negative tests in Phase 15 M4/M5, and verify in Phase 17 Security Audit (#9–#10).

**Legacy `SECURITY DEFINER` Search-Path Drift:**
- Risk: Newer Phase 14 RPCs enforce hardened `SET search_path = ''`, whereas certain earlier historical migrations (e.g. `20261103120000_phase11_visual_defect_diagnostics.sql` line 23) use `set search_path = public, pg_temp`.
- Files: `supabase/migrations/*.sql`
- Mitigation plan: Tracked in `DECISIONS.md` Question `#4`; under proposed `ADR-010` (`Pending Project Owner Approval`), audit and standardize every legacy and new `SECURITY DEFINER` function in Phase 17 Independent Security Audit (`Workstream B #2`). **Historical `SECURITY DEFINER` functions already applied in migration history must be hardened strictly through new forward migrations (`ALTER FUNCTION` / `CREATE OR REPLACE FUNCTION` + `REVOKE`/`GRANT`), NEVER by editing or rewriting already-applied SQL migration files.**

**Server Credential Leaks via Vite Prefixing:**
- Risk: Inadvertently adding `VITE_` prefix to sensitive credentials (`GOOGLE_MAPS_SERVER_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`) would bundle secrets into client JavaScript.
- Files: `.env.example`, `src/routes/api/*.ts`
- Current mitigation: Environment templates explicitly document that server keys must not be prefixed with `VITE_`; tests enforce authorization boundaries.
- Recommendations: Verify compiled client bundles during Phase 17 Security Audit (`Workstream B #11`) for zero secret strings.

**Farmer Geolocation Privacy:**
- Risk: Exposing exact field GPS coordinates to unauthorized third parties or unassigned technicians.
- Files: `src/routes/farmer/repair/$id.tsx`, `src/routes/technician/job/$id.tsx`, `src/lib/services/routing.ts`
- Current mitigation: PostgreSQL RLS on `repair_dispatch_locations` limits reads to the farmer, assigned technician, and admin; UI partitions visibility into 3 explicit categories (`determineGpsVisibilityCategory`). Open queue cards render coarse location only.

**Farmer Privacy Quarantine on Spare Parts:**
- Risk: Exposing depot wholesale prices, supplier origins, or internal inventory telemetry to farmers.
- Current mitigation: PostgreSQL RLS denies farmers SELECT on `service_centre_parts` and `service_centre_part_requests`. Farmer UI relies solely on the high-level `WAITING_FOR_PARTS` status.

---

## 4. Performance Bottlenecks

**Supabase Realtime Subscription Frequency:**
- Problem: Mounting real-time WebSocket channels on multiple active ticket and list views can saturate client network and cause re-render storms.
- Files: `src/hooks/use-repair-realtime.ts`
- Cause: Unbounded `postgres_changes` events firing on rapid status or message updates.
- Improvement path: Coalescing window (currently 300ms debounce) is implemented; maintain debounced invalidation and avoid payload broadcasting.

**Large Voice Recording Payloads:**
- Problem: Raw audio capture in mobile browsers (e.g. uncompressed WAV) can exceed the Groq 10 MB payload limit or fail on 2G/3G rural networks.
- Files: `src/lib/services/transcription-service.ts`
- Cause: Variable media recorder MIME support across Android browsers.
- Improvement path: Enforce client-side Opus compression and max recording duration limit (e.g. 60 seconds) before initiating upload.

---

## 5. Scaling Limits & Geographic Anchors

**Nagpur District Geographic Scope:**
- Current capacity: 14 Tahsils within Nagpur District hardcoded in `src/lib/location.ts` (Katol, Saoner, Umred, Hingna, etc.).
- Limit: Expanding service to other districts in Maharashtra (e.g. Wardha, Amravati, Chandrapur) requires refactoring.
- Scaling path: Transition from static TypeScript records to a dynamic `districts` and `tahsils` relational table in PostgreSQL.

---

## 6. Dependencies at Risk

**Nitro Beta Runtime:**
- Package: `nitro: "3.0.260603-beta"`
- Risk: Pre-release build required by TanStack Start; potential upstream API breaking changes between beta revisions.
- Impact: Build or SSR failure upon package upgrades.
- Migration plan: Pin exact version in `package.json` until TanStack Start stabilizes on a GA release of Nitro.

---

## 7. Deferred Features (Phase 15 Near-Term vs. Post-Hackathon)

Capabilities across **Phase 15 (`D1–D10`, Option A, `'REQUESTED'` Restriction & `decline_repair_request()` Approved; [`PHASE15_IMPLEMENTATION_PLAN.md`](../../docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md))**:
- **Implemented in M1 (`COMPLETED & LOCAL PG17 VERIFIED`)**: Machinery operating-hour ledger (`equipment_hour_logs`, `equipment_hour_corrections`), Option A & `'REQUESTED'` pre-acceptance lock, server lifecycle & `decline_repair_request()` + `submit_workshop_dropoff_repair()` (`BLK-B01`) RPCs, 3-layer `terrabyte.equipment_op` & `equipment` DAC/RLS hardening, bidirectional Admin moderation w/ `METER_REPLACEMENT` evidence, `baseline_hours` / multi-repair `fn_sync_equipment_immobility()`, full FK-ordered `delete_user_account()` / demo-scoped `reset_demo_data()`, tightened `repair_notes` & `repair_timeline` `INSERT` RLS, Strategy B `on_auth_user_created` restoration, and Farmer/Tech/Admin EN/HI/MR UI. *(Online `addRepairNote()`, `technician/job/$id.tsx`, and `tb-store.ts` `'REQUESTED'` guards already enforced; `Shell` banner & SW/IndexedDB offline sync await M4–M5.)*
- **Pending in Phase 15 M2–M6 (`NOT STARTED`)**: Vidarbha Crop Calendar & Provisional Inactive-by-Default Preventive Alerts (`M2`, pending OEM/ICAR & agronomy docs), Curated 1-Click Immediate Preventive Packages (`M3`), Technician Structured Checklists & SW/IndexedDB Read Cache (`M4`, including removing `tb.repairs` mock leakage & role typo in `technician/job/$id.tsx`), Idempotent Offline Sync (`M5`, bounded to `UPSERT_CHECKLIST_ITEM` + `ADD_REPAIR_NOTE`, excluding diagnosis findings; duplicate-ID isolation, 90d `r.status_since` pruning & accurate `Shell` banner), and Environment Reconciliation (`M6`, including hosted `auth.users` trigger gate & `BLK-B04` reconciliation) (*`public/sw.js` does not exist yet*).

Capabilities deliberately deferred **Post-Hackathon**:
1. **Integrated Payment Processing (UPI / Razorpay Escrow):** Offline cash/receipt clearance implemented in Phase 13; payment gateway integration remains deferred.
2. **Flatbed / Heavy Towing Vehicle Dispatch:** Farmer/doorstep modes only under ADR-002.
3. **IoT Telematics & CAN Bus Dongles (J1939 Protocol):** Visual assessment and manual/service operating-hour tracking replace hardware dongles.
4. **SMS / WhatsApp Webhook Bot (Twilio / Gupshup):** In-app real-time notifications only under the `$0.00` free-tier constraint.
5. **Multi-Depot Inter-Store Inventory Transfers & Cooperative/FPO Federation:** Single centralized Nagpur depot baseline.

---

## 8. Test Coverage & Staging Exposure Gaps

**Browser DOM, Live Multi-Portal Staging Exposure & Stale Prototype Copy:**
- What's not tested in Node runner: Real browser DOM interactions, modal focus traps, `PrototypeStatusCard` (`src/components/prototype-status-card.tsx` still lists already-shipped features like doorstep repair and technician certification as *"Still under development"*), and end-to-end staging flows (`Deferred M2-QA-01..04`).
- Files: `src/components/*.tsx`, `src/routes/**/*.tsx`, `src/routes/service-centre.tsx` (`/service-centre` redirects to `/admin/*`)
- Risk: Missing UI triggers, responsive breakages (`320px–375px`), or hydration mismatches could persist until late release.
- Verified local test coverage: **443 automated test assertions across 27 tracked `tests/*.test.mjs` files** verified post-M1 against both clean `#01..#46 -> M1` PG17 and upgrade-path PG17 (covering DB contracts, live PG17 integration, RLS/DAC security, 3-layer GUC matrix `(a)–(g)`, Strategy B auth registration, routing, i18n, and pure domain logic).
- Mitigation path: **Proposed Checkpoint S1 (`ADR-009` — Pending Project Owner Approval, gating M6/S1 staging rollout only; strictly separate from Phase 17)** audits every staged Farmer/Technician/Service Centre/Admin screen under mandatory staging migration safety prerequisites (`pg_dump` backup, read-only live ledger check, recovery plan, `32`-table dynamic RLS verification, and hosted `auth.users` trigger ownership gate) and captures full screenshots prior to **Phase 16** redesign; **Phase 17** executes real-browser regression, `Deferred M2-QA-01..04`, the proposed 13-point Independent Security Audit (`ADR-010`, Pending Approval at the security-governance gate), and holds exclusive authority over production migrations (`hwdrypkvszwrcraujctw`).

---

*Concerns audit refreshed: 2026-11-09 (`phase-15` working tree atop `034c377` — Synchronized with **Phase 15 Milestone M1 Completion [`443 / 443` tests across `27` suites]**; `M2–M6` Pending, `ADR-009` & `ADR-010` Pending Approval)*
