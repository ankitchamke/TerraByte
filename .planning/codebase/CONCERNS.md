# Codebase Concerns, Risks & Technical Debt

**Initial Analysis Date:** 2026-11-04  
**Governance & Baseline Refresh:** 2026-11-09 (`phase-15` @ `09fd6ce`)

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

**Accumulated SQL Migration Footprint & Remote Staging Lag:**
- Issue: `supabase/migrations/` now holds **46 tracked forward migration files** (spanning Phases 1–14). Crucially, remote Staging (`ubqgvhcfmrvnmrbllcom`) is only migrated through **Phase 12 (`20261106153000`)**, whereas **Phase 13 (`20261106160000`)** and **Phase 14 (6 files: `20261108*`–`20261109*`)** have been verified solely against local PostgreSQL 17 (`127.0.0.1:54332`). Furthermore, `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql` contains staging demo account UUID/email bindings unsuitable for Production (`hwdrypkvszwrcraujctw`).
- Files: `supabase/migrations/*.sql`
- Impact: Deploying Phase 15+ frontend bundles to staging without first catching up Phase 13 + Phase 14 + Phase 15 schemas causes PostgREST RPC/table failures; pushing un-scrubbed demo UUIDs to Production would pollute production routines.
- Fix approach: Under proposed **Checkpoint S1 (`ADR-009` — Pending Project Owner Approval)**, keep staging exposure strictly separate from Phase 17 (with production migration `hwdrypkvszwrcraujctw` reserved exclusively for Phase 17) and decouple DB migrations on `ubqgvhcfmrvnmrbllcom` (`Batch A` Phase 13+14 catch-up before `Batch B` Phase 15) from `build:staging` app deployment, enforcing four mandatory pre/post safety prerequisites: **(1) verified logical `pg_dump` backup** (non-empty/restorable + baseline counts), **(2) pre-execution migration compatibility inspection**, **(3) prepared recovery plan**, and **(4) post-migration Phase 13/14 invariant verification** (`check_table_rls()`, facility/membership/KYC/bay/immobile/receipt/dispatch DAC & OCC checks). Keep `20261106153000` staging-only and audit/scrub production scripts in Phase 17 (`STATE.md` #16).

---

## 2. Known Bugs & Operational Fragilities

**Premature Offline Sync Claim in Shell Banner:**
- Symptoms: When offline, the global `Shell` header (`src/components/tb.tsx#L429-L433`) currently renders `"Offline — your entries are saved on this phone and will sync when signal returns"` for non-farmer roles even before Phase 15 M4/M5 IndexedDB queueing and background replay are implemented.
- Files: `src/components/tb.tsx`, `src/lib/i18n/dictionaries/`
- Impact: Could mislead technicians in low-signal Vidarbha fields into thinking offline entries are persisted for automatic replay prior to M5 completion.
- Fix approach: Align banner honesty immediately in Phase 15 M4/M5 and verify across **Checkpoint S1** and **Phase 16** state polish.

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

**Offline Cache, Service Worker & Shared-Device Privacy (Phase 15 Risk Surface):**
- Risk: Rural field technicians and farmers often share mobile devices; naive Service Worker (`public/sw.js`) or IndexedDB caching could leak another user's cached repair tickets, customer contact details, or queued mutations across logins or demo resets.
- Files: Future Phase 15 M4/M5 SW/IndexedDB modules, `src/components/tb.tsx`
- Mitigation plan: Partition IndexedDB/SW caches strictly by `profile_id`, purge all cached entries and queued items on logout/user switch/`reset_demo_data()`, exclude auth secrets (`profile_auth_secrets`) and unassigned GPS, enforce Layer 1 negative tests in Phase 15 M4/M5, and verify in Phase 17 Security Audit (#9–#10).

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

Capabilities actively queued for **Phase 15 (Pending Product Sign-Off & Plan Approval)**:
- **Machinery Operating-Hour Tracking, Vidarbha Crop Advisory Alerts & Preventive Service Packages** (*Phase 15 Proposed M1–M3*).
- **Offline Field Reliability — Service Worker Read Cache & IndexedDB Idempotent Mutation Sync** (*Phase 15 Proposed M4–M5; currently `public/sw.js` does not exist and offline writes are not yet persisted*).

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
- Historical coverage baseline: **430 documented automated test assertions across 25 tracked `tests/*.test.mjs` files** verified at Phase 14 closure (covering DB contracts, live PostgreSQL 17 integration, RLS/DAC security, routing, and pure domain logic; **not rerun** during this documentation governance update).
- Mitigation path: **Proposed Checkpoint S1 (`ADR-009` — Pending Project Owner Approval; strictly separate from Phase 17)** audits every staged Farmer/Technician/Service Centre/Admin screen under mandatory staging migration safety prerequisites and captures full screenshots prior to **Phase 16** redesign; **Phase 17** executes real-browser regression, `Deferred M2-QA-01..04`, the proposed 13-point Independent Security Audit (`ADR-010`, Pending Approval), and holds exclusive authority over production migrations (`hwdrypkvszwrcraujctw`).

---

*Concerns audit refreshed: 2026-11-09 (`phase-15` @ `09fd6ce`)*
