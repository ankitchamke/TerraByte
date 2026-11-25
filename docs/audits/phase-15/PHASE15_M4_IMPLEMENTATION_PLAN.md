# TerraByte Phase 15 — Milestone M4 (Digital Maintenance Checklists & Offline Read Cache): Detailed Implementation Plan (Revision R1)

**Document ID:** `PHASE15_M4_IMPLEMENTATION_PLAN`  
**Revision:** `R1` (Planning-Only Blueprint — Pending Project Owner Decisions & Task 1 Authorization)  
**Date:** 2026-11-25  
**Target Branch:** `phase-15` (Post-M1/M2/M3 Baseline: `#01`–`#52`, `30` RLS-Protected `public` Tables, `502 / 502` Tests Passing Across `29` Suites)  
**Target Migration:** `#53` — `supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql`  
**Immutable Migrations Preserved:** `#47` (`42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`), `#48` (`60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146`), `#49` (`304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23`), `#50` (`BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62`), `#51` (`3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57`), `#52` (`7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0`).  
**Explicit Scope Exclusions:** Milestone **M5** (`offline_mutation_receipts`, IndexedDB outbox queue, `UPSERT_CHECKLIST_ITEM` / `ADD_REPAIR_NOTE` offline replay RPCs, `NEEDS_REVIEW` conflict drawer, 90-day receipt pruning), Milestone **M6** (Staging reconciliation & Checkpoint S1), **Phase 16** redesign, and **Phase 17** production release are strictly out of M4 scope.

---

## 1. Executive Summary & Approved Policy Alignment (`D7`, `D8`, `D9`, `M2-D1`, `#36`)

Milestone **M4** delivers **Structured Digital Inspection Checklists** for technicians and farmers alongside a strictly read-only, profile-partitioned **Technician Offline Read Cache & Static Service Worker** under TerraByte's `$0.00` free-tier architecture:

1. **Structured Inspection Checklists (`D7` & `#36` Pre-Acceptance Lock):**
   - **Template Governance (`M2-D1` Alignment):** Checklist templates follow TerraByte's established unverified-seed protection pattern (`is_active DEFAULT false`, verified source reference check, zero pre-seeded unverified defaults in SQL). Curated `'PREVENTIVE'` repairs pull checklist definitions from `preventive_service_packages.checklist_template` (already validated by `#52`'s `fn_validate_preventive_package()`), while verified active rows in `public.checklist_templates` (when curated & approved by admin/staff) support structured `'BREAKDOWN'` or fallback profile checklists.
   - **Online Inspection State & Remarks:** Assigned, verified technicians **post-acceptance** (`status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`) instantiate and update checklist items (`'PENDING' | 'PASS' | 'ATTENTION_NEEDED' | 'REPLACED' | 'NOT_APPLICABLE'`) with bounded technician notes (`<= 500` chars) and optimistic version counters (`version`). Unaccepted `'REQUESTED'` technicians, unassigned technicians, former technicians post-reassignment, and farmers are strictly blocked from mutating checklist items (`42501`).
   - **Farmer Read-Only Progress Visibility (`D9`):** Owning farmers see a read-only checklist progress summary and item outcomes localized in **EN / HI / MR** on `/farmer/repair/$id`. Internal-only depot pricing and private technician fields never leak.
2. **Safe `complete_repair()` Completion Gate (`#49` Compatibility):**
   - Forward-update `public.complete_repair()` (`#49`) so that if a repair ticket has attached mandatory checklist items (`is_required = TRUE`) still in `'PENDING'` state, completion fails closed with `SQLSTATE 'P0001'` (`CHECKLIST_INCOMPLETE`).
   - Repairs with **no attached checklist items** (e.g., all Phase 1–15 standard breakdowns without a seeded checklist) continue completing identically with **zero regression** across existing `29` test suites.
3. **Technician-Only Offline Read Cache & Static App Shell (`D7`, `D8` Privacy Foundation):**
   - **Static Service Worker (`public/sw.js`) + Manifest (`public/manifest.webmanifest`):** Registered cleanly in `src/routes/__root.tsx` client `useEffect` without modifying `vite.config.ts` or adding `vite-plugin-pwa` (preventing Vite 8 / Nitro `3.0.260603-beta` SSR conflicts). Pre-caches public static shell assets/fonts only; explicitly **never** caches personalized SSR HTML, Supabase Auth (`supabase.co/auth/v1/*`), Authorization headers, `/api/*` endpoints, `profile_auth_secrets`, unassigned dispatch GPS, or depot cost matrices.
   - **Profile-Partitioned IndexedDB Read Cache (`src/lib/offline/read-cache.ts`):** Database `terrabyte-field-offline-v1` (`job_snapshots` & `catalog_snapshots` stores keyed by `profileId`) caches **read-only** snapshots for assigned technician jobs (`repair.technician_id === profile.id`), equipment specs, recent verified `service_history` summaries, `repair_notes`, `repair_checklist_items`, and approved quote summaries—alongside a `"Cached snapshot · Saved <X>m ago"` indicator and `> 15m` stale-data banner.
   - **Shared-Device Privacy & Hygiene:** Browser offline caches wipe cleanly on `signOut()`, `handleExecuteReset()` (`reset_demo_data()`), `deleteUserAccount()` success, and cross-profile `profile_id` mismatch. Unsafe silent fallbacks from `technician/job/$id.tsx` to mock `tb.repairs` fixtures (`lines 184–255`, `360–373`) are cleaned up for real non-demo tickets.
   - **Offline Writes Strictly Deferred to M5:** In M4, checklist updates and repair notes remain **online-only** (showing an accurate online-required state when offline); M5 will add `offline_mutation_receipts`, IndexedDB `mutation_outbox`, and conflict-safe replay RPCs.

---

## 2. Open Architecture Decisions for Project Owner Sign-Off (`M4-D1` to `M4-D3`)

No `.sql`, `.ts`, `.tsx`, `.mjs`, or `public/*` edits will begin until Project Owner approves the following M4 design choices:

| Decision ID | Question | Options | Recommendation |
|---|---|---|---|
| **`M4-D1`** | **Checklist Template Catalog Table (`checklist_templates`) vs `repair_checklist_items`-Only (`30 -> 32` vs `30 -> 31` public tables)** | - **Option 1A (Recommended — `2` M4 Tables -> `32` public tables; `33` after M5):** Create `public.checklist_templates` (`maintenance_profile`, `request_type` `'BREAKDOWN' \| 'PREVENTIVE'`, `source_reference`, `source_verified BOOLEAN NOT NULL DEFAULT false`, `is_active BOOLEAN NOT NULL DEFAULT false`, `items JSONB`, `CHECK (NOT is_active OR source_verified)`) with `0` pre-seeded rows (`M2-D1` parity), **plus** `public.repair_checklist_items`.<br>- **Option 1B (`1` M4 Table -> `31` public tables; `32` after M5):** Create only `public.repair_checklist_items` in `#53` (matching earlier master plan `§7.1` count `32` post-M5) and seed only from `preventive_service_packages.checklist_template` (plus a static read-only fallback array in RPC). | **Option 1A** — Enforces identical DB-level `is_active DEFAULT false` & `source_verified` governance (`M2-D1`) on structured breakdown templates just like `preventive_maintenance_rules` and `preventive_service_packages`. *(Note: `.planning/` target total becomes `32` post-M4 / `33` post-M5 once updated in Task 5.)* |
| **`M4-D2`** | **Checklist Mutation Path (`RPC-Only` vs Direct PostgREST `INSERT`/`UPDATE` RLS)** | - **Option 2A (Recommended — RPC-Only + `#03` Override):** Keep `REVOKE ALL ON TABLE public.repair_checklist_items FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT TO authenticated;` and perform all seeding/state changes via `OWNER TO postgres` `SECURITY DEFINER` RPCs (`seed_repair_checklist()`, `update_repair_checklist_item()`, `get_repair_checklist()`). Direct `INSERT`/`UPDATE`/`DELETE` fails `42501`.<br>- **Option 2B:** Allow `INSERT`/`UPDATE` via RLS directly on `repair_checklist_items`. | **Option 2A** — Matches M1/M2/M3 DAC architecture (`equipment_hour_logs`, `preventive_alert_states`), prevents client spoofing of `is_required`, `version`, or `last_client_mutation_id`, and cleanly unlocks M5's offline replay wrapper. |
| **`M4-D3`** | **Technician `Shell` Banner & `/technician/job/$id` Mock `tb.repairs` Cleanup Scope** | - **Option 3A (Recommended):** Update `Shell` offline banner (`src/components/tb.tsx:432`) immediately in M4 so Farmers and Admins see `"Offline — reconnect to submit changes"` while Technicians see `"Offline mode — viewing cached job & checklist snapshots (changes require signal until M5 sync)"`, AND replace real-UUID `tb.repairs` fallback in `src/routes/technician/job/$id.tsx` with the IndexedDB read cache while keeping explicit `'demo-'`/legacy mock fallback only for unauthenticated demo store entries (plus `service_centre` / `admin` role parity).<br>- **Option 3B:** Leave `Shell` banner unchanged until M5. | **Option 3A** — Eliminates misleading promises ("will sync when signal returns") before M5's sync outbox exists, and satisfies `PHASE15_IMPLEMENTATION_PLAN.md §5 M4` mock-leak cleanup. |

---

## 3. Repository Audit Cross-Check Findings (`#49`–`#52` & `src/`)

Verification reads against the current repository established these exact integration constraints for `#53` and Task 4:

1. **Current Public Schema Inventory (`30` Tables Post-`#52`):**
   - `23` Phase 1–14 baseline tables + `2` M1 (`equipment_hour_logs`, `equipment_hour_corrections`) + `4` M2 (`preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`) + `1` M3 (`preventive_service_packages`) = **`30` RLS-protected public tables**.
2. **`complete_repair()` in `#49` (`20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql:277-557`):**
   - Signature: `public.complete_repair(p_repair_request_id UUID, p_notes TEXT, p_photo TEXT DEFAULT NULL, p_tested BOOLEAN DEFAULT FALSE) RETURNS JSONB`, `OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`, granted to `authenticated` ONLY (not `anon` or `PUBLIC`; note `#49` did not grant `service_role`).
   - Current guards: role IN `('technician', 'admin', 'service_centre')`, verified tech check (`technician_profiles.is_verified`), `v_clean_notes <> ''`, `p_tested = TRUE`, locks `equipment` -> `repair_requests`, checks `v_rep.technician_id = v_caller_id` for `technician`, blocks `COMPLETED` / `CANCELLED` / `CANCELLATION_REQUESTED` / `WAITING_FOR_PARTS`, requires `v_rep.load_test_passed = TRUE` and 0 `'PENDING'` part requests.
   - `#53` must preserve every existing check, lock order (including locking `repair_facilities` when `v_rep.facility_id IS NOT NULL` for `B3` canonical parity before `repair_requests` -> `repair_checklist_items`), `terrabyte.repair_op = 'complete_repair'`, `terrabyte.equipment_op = 'lifecycle_status'`, idempotent `service_history` insert (which triggers M2/M3 `fn_resolve_preventive_alerts_on_service_history()`), and JSONB return `{ repair_id, job_number, service_history_id, equipment_restored }`.
   - New M4 check: insert **only** after load-test & parts checks: if `EXISTS (SELECT 1 FROM public.repair_checklist_items WHERE repair_request_id = p_repair_request_id AND is_required IS TRUE AND state = 'PENDING')`, raise `'CHECKLIST_INCOMPLETE: ...'` with `ERRCODE = 'P0001'`. Repairs without checklist items pass identically!
3. **`reset_demo_data()` & `delete_user_account()` in `#52` (`20261111180000_phase15_m3_preventive_packages.sql:1412-2120`):**
   - `#52` explicitly uses `v_demo_repair_ids`, `v_demo_eq_ids`, and `terrabyte.allow_governed_teardown = 'on'`.
   - Forward updates in `#53` must preserve every M1/M2/M3 deletion/nullification step (including `repair_requests.preventive_alert_id = NULL` and `preventive_alert_states` / `external_maintenance_logs` ordering) while explicitly deleting `public.repair_checklist_items WHERE repair_request_id = ANY(v_demo_repair_ids)` inside `reset_demo_data()` (child-before-parent prior to `DELETE FROM public.repair_requests`) and handling `repair_checklist_items` (`updated_by = NULL` in anonymization branch; child delete prior to `repair_requests` / `equipment` in hard-delete branch) inside `delete_user_account()`.
4. **PWA / SW / Offline Surface in `src/` & `public/`:**
   - `public/` contains static branding images/robots/favicon/architecture HTML and **no** `sw.js` or `manifest.webmanifest`.
   - `vite.config.ts` delegates plugins to `@lovable.dev/vite-tanstack-config` + `mcpPlugin()` + `nitro: { preset: "vercel" }`. Zero Vite config changes are needed for `public/sw.js` + `public/manifest.webmanifest`.
   - `src/routes/__root.tsx` manages `<HeadContent />`, `links`, and client `<Outlet />`: ideal place to link `<link rel="manifest" href="/manifest.webmanifest">` in `head()` and register `/sw.js` in a client `useEffect` (plus monitor `navigator.serviceWorker` cleanly).
   - `src/lib/auth.ts` (`signOut()` line `246`), `src/components/tb.tsx` (`handleExecuteReset()` line `215`, `Shell` offline banner line `430-433`), `src/lib/services/profile.ts` (`deleteUserAccount()` line `250`), and `src/routes/profile.tsx` need clean M4 read-cache purge invocations.
   - `src/routes/technician/job/$id.tsx` lines `184–255`, `336–337`, `360–373`, `1333`, `2276` currently mix `tb.repairs` mock fallbacks with live Supabase data and check `profile?.role === "service_centre"`; line `790–802` shows the clean pattern for gated post-acceptance technician panels (`["ACCEPTED", "QUOTE_PENDING", "QUOTE_REVISED", "IN_PROGRESS", "WAITING_FOR_PARTS"]`).

---

## 4. Database Blueprint — Forward Migration `#53` (`20261112000000_phase15_m4_checklists_and_read_cache.sql`)

*(Assuming approved decisions `M4-D1=1A`, `M4-D2=2A`, `M4-D3=3A`; adjusts cleanly if `1B` is selected instead.)*

### 4.1 Statement-0 Read-Only PG17 Ownership & Privilege Preflight
Matches `#50` / `#51` / `#52` fail-closed `42501` pattern:
- Verifies schemas `public` and `auth`, target role `postgres`, execution role `CURRENT_USER IN ('postgres', 'supabase_admin')` (superuser check when `supabase_admin`).
- Verifies parent tables exist (`equipment`, `repair_requests`, `repair_facilities`, `profiles`, `service_history`, `preventive_service_packages`, `preventive_maintenance_rules`) and aligned table owners are `postgres`.
- Verifies upstream M1–M3 routines (`complete_repair`, `reset_demo_data`, `delete_user_account`, `fn_sync_equipment_immobility`, `fn_resolve_preventive_alerts_on_service_history`) exist and are owned by `postgres`.

### 4.2 New Tables (`2` Tables under `M4-D1=1A`: `30 -> 32` Total `public` Tables)

#### Table 1: `public.checklist_templates` *(Governance parity with `M2-D1`)*
```sql
CREATE TABLE IF NOT EXISTS public.checklist_templates (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  template_code TEXT UNIQUE NOT NULL,
  maintenance_profile TEXT NOT NULL CHECK (
    maintenance_profile IN ('Tractor', 'Harvester', 'Power Tiller', 'Pump', 'Sprayer', 'Thresher')
  ),
  request_type TEXT NOT NULL DEFAULT 'BREAKDOWN' CHECK (
    request_type IN ('BREAKDOWN', 'PREVENTIVE')
  ),
  i18n_key TEXT NOT NULL,
  title_en TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_reference TEXT NOT NULL,
  source_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_checklist_tpl_items_array CHECK (pg_catalog.jsonb_typeof(items) = 'array'),
  CONSTRAINT chk_checklist_tpl_verified_before_activation CHECK (NOT is_active OR source_verified)
);
```
- `ALTER TABLE public.checklist_templates OWNER TO postgres;`
- `#03` override: `REVOKE ALL ON TABLE public.checklist_templates FROM PUBLIC, anon, authenticated, service_role;`
- `GRANT SELECT ON TABLE public.checklist_templates TO authenticated;`
- RLS Policy (`SELECT`): `is_active = TRUE OR public.current_user_role()::text IN ('admin', 'service_centre')`.
- `0` pre-seeded rows (`M2-D1` compliance).

#### Table 2: `public.repair_checklist_items` *(Per-Ticket Relational Checklist Items)*
```sql
CREATE TABLE IF NOT EXISTS public.repair_checklist_items (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  repair_request_id UUID NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
  template_id UUID REFERENCES public.checklist_templates(id) ON DELETE SET NULL,
  item_key TEXT NOT NULL,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    state IN ('PENDING', 'PASS', 'ATTENTION_NEEDED', 'REPLACED', 'NOT_APPLICABLE')
  ),
  notes TEXT CHECK (notes IS NULL OR pg_catalog.char_length(notes) <= 500),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  last_client_mutation_id UUID,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_repair_checklist_item_key UNIQUE (repair_request_id, item_key)
);
```
- Indexes:
  - `idx_repair_checklist_items_repair_sort ON public.repair_checklist_items(repair_request_id, sort_order, item_key)`
  - `idx_repair_checklist_items_incomplete_req ON public.repair_checklist_items(repair_request_id) WHERE is_required = TRUE AND state = 'PENDING'`
- `ALTER TABLE public.repair_checklist_items OWNER TO postgres;`
- `#03` override: `REVOKE ALL ON TABLE public.repair_checklist_items FROM PUBLIC, anon, authenticated, service_role;`
- `GRANT SELECT ON TABLE public.repair_checklist_items TO authenticated;`
- RLS (`SELECT` ONLY — `Option 2A` RPC-only mutations):
  - Strictly allows `public.current_user_role()::text IN ('admin', 'service_centre')` OR `EXISTS (SELECT 1 FROM public.repair_requests r WHERE r.id = repair_checklist_items.repair_request_id AND (r.farmer_id = public.current_profile_id() OR r.technician_id = public.current_profile_id()))`.
  - Former unassigned technicians (`r.technician_id <> caller`) and unrelated farmers see `0` rows.

### 4.3 M4 RPC Contracts (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`, Hardened Grants)

1. **`public.seed_repair_checklist(p_repair_request_id UUID, p_items JSONB DEFAULT NULL) RETURNS SETOF public.repair_checklist_items`**
   - **Authorization:** Authenticated `admin` / `service_centre`, OR assigned verified `technician` (`r.technician_id = current_profile_id()` AND `r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`). Rejects `'REQUESTED'` pre-acceptance technicians (`UNAUTHORIZED_PRE_ACCEPTANCE`, `42501`), unassigned/former techs (`42501`), and farmers (`42501`).
   - **Locking:** Canonical B3 lock (`equipment FOR UPDATE` -> optional `repair_facilities FOR UPDATE` -> `repair_requests FOR UPDATE`).
   - **Idempotency & Source Resolution:**
     1. If items already exist for `p_repair_request_id`, returns existing rows ordered by `sort_order ASC, item_key ASC` cleanly (zero duplicate overwrite).
     2. Otherwise resolves items in strict precedence:
        - If `r.request_type = 'PREVENTIVE'` and `r.preventive_package_id IS NOT NULL`, parses `checklist_template` JSONB array from `public.preventive_service_packages` (converting string items or `{ item_key, category, label, is_required, sort_order }` objects deterministically).
        - Else checks active verified `public.checklist_templates` matching resolved `maintenance_profile` and `r.request_type` (`is_active = TRUE AND source_verified = TRUE`).
        - Else if `p_items` is non-empty JSONB array (structured technician-added checklist items supplied explicitly in UI, validated bounded `<= 40` items, trimmed non-empty labels), inserts those normalized items cleanly.
   - Grants: `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;` (`service_role` only if test needs; keep minimal `authenticated` by default).

2. **`public.update_repair_checklist_item(p_repair_request_id UUID, p_item_key TEXT, p_state TEXT, p_notes TEXT DEFAULT NULL, p_expected_version INTEGER DEFAULT NULL) RETURNS public.repair_checklist_items`**
   - **Authorization:** Assigned `technician` (`r.technician_id = current_profile_id()`) OR `admin` / `service_centre`, strictly requiring `r.status NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`. Rejects farmers (`42501`), unassigned/former techs (`42501`), and pre-acceptance `'REQUESTED'` / hold / terminal repairs (`P0001` or `42501`).
   - **Validation & OCC:**
     - Validates `p_state IN ('PENDING', 'PASS', 'ATTENTION_NEEDED', 'REPLACED', 'NOT_APPLICABLE')`, `p_notes` trimmed & `<= 500` chars.
     - Canonical B3 lock (`equipment` -> optional `repair_facilities` -> `repair_requests FOR UPDATE`), then locks row in `repair_checklist_items FOR UPDATE`.
     - If `p_expected_version IS NOT NULL AND row.version IS DISTINCT FROM p_expected_version`, raises `'CONFLICT_VERSION: Checklist item was modified concurrently.'` (`40001`).
     - Increments `version = version + 1`, sets `state = p_state`, `notes = NULLIF(btrim(p_notes), '')`, `updated_by = current_profile_id()`, `updated_at = pg_catalog.now()`, `last_client_mutation_id = NULL` (online path; M5 adds offline UUID receipt path cleanly).
   - Grants: `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;`.

3. **`public.add_custom_checklist_item(p_repair_request_id UUID, p_category TEXT, p_label TEXT, p_is_required BOOLEAN DEFAULT TRUE) RETURNS public.repair_checklist_items`** *(Optional compact helper allowing technician to add an extra job-specific check online within `<= 40` item cap per repair, matching same `REQUESTED`/assignment lock as #2.)*

4. **`public.get_repair_checklist(p_repair_request_id UUID) RETURNS SETOF public.repair_checklist_items`**
   - Participant read RPC (ticket farmer, currently assigned `technician_id`, or `admin` / `service_centre`), ordered by `sort_order ASC, item_key ASC` (denies former techs & unrelated farmers with `42501` or empty set cleanly; fails `42501` when unauthorized).

5. **Forward-Updated Lifecycle & Teardown RPCs (100% Backward Compatibility Preserved):**
   - **`public.complete_repair(p_repair_request_id UUID, p_notes TEXT, p_photo TEXT DEFAULT NULL, p_tested BOOLEAN DEFAULT FALSE)`**:
     - Preserves exact `#49` preconditions, `B3` lock hierarchy (`equipment` -> optional `repair_facilities` -> `repair_requests`), `load_test_passed`, `PENDING` parts check, quote resolution, `terrabyte.repair_op = 'complete_repair'`, `terrabyte.equipment_op = 'lifecycle_status'`, `service_history` insertion (`fn_resolve_preventive_alerts_on_service_history()` trigger), notifications, and return JSONB.
     - Adds M4 gate right after `PENDING` parts check:
       ```sql
       IF EXISTS (
         SELECT 1
         FROM public.repair_checklist_items rci
         WHERE rci.repair_request_id = p_repair_request_id
           AND rci.is_required IS TRUE
           AND rci.state = 'PENDING'
       ) THEN
         RAISE EXCEPTION 'CHECKLIST_INCOMPLETE: Complete all mandatory inspection checklist items before signing off this repair.'
           USING ERRCODE = 'P0001';
       END IF;
       ```
   - **`public.reset_demo_data()`**: Carries forward `#52` verbatim plus deletes `public.repair_checklist_items WHERE repair_request_id = ANY(v_demo_repair_ids)` strictly before `DELETE FROM public.repair_requests`.
   - **`public.delete_user_account()`**: Carries forward `#52` verbatim plus:
     - Restrictive branch: nullifies `public.repair_checklist_items.updated_by = NULL WHERE updated_by = v_profile.id;` so `'Former Member'` anonymization leaves zero dangling personal profile attribution.
     - Hard-delete branch: deletes `repair_checklist_items` for farmer's repair requests/equipment prior to `repair_requests` and `equipment` deletions (`23503`-free).

---

## 5. Frontend, Offline Read Cache & Trilingual EN/HI/MR Specification (`D7`, `D8`, `D9`)

### 5.1 File-by-File Client Implementation Manifest

| File Path | M4 Responsibility |
|---|---|
| `src/integrations/supabase/types.ts` | Add `checklist_templates` & `repair_checklist_items` tables/relationships + `seed_repair_checklist`, `update_repair_checklist_item`, `add_custom_checklist_item`, `get_repair_checklist` RPC signatures. |
| `src/lib/services/checklists.ts` *(New)* | Client service exposing `RepairChecklistItemRow`, `ChecklistItemState`, `fetchRepairChecklist(repairId)`, `seedRepairChecklist(repairId, items?)`, `updateRepairChecklistItem(input)`, `addCustomChecklistItem(input)`, `summarizeChecklist(items)`, and crisp mapped errors (`CHECKLIST_INCOMPLETE`, `CONFLICT_VERSION`, `UNAUTHORIZED_PRE_ACCEPTANCE`). |
| `src/lib/offline/read-cache.ts` *(New)* | Profile-partitioned IndexedDB `terrabyte-field-offline-v1` module with stores:<br>- `job_snapshots` (`keyPath: "cacheKey"`, format `${profileId}::${repairId}`, indexes `by_profile`, `by_updated_at`) storing sanitized active assigned job (`technician_id === profileId`), equipment details, `service_history` summary, `repair_notes`, `repair_checklist_items`, approved quote summary, and `cachedAt` (`ISO` string). **Explicitly excludes** `profile_auth_secrets`, JWTs, unassigned queue jobs/GPS, and depot cost matrices.<br>- `job_list_snapshots` (`keyPath: "profileId"`) caching the technician's assigned job list for `/technician` offline load.<br>- `purgeProfileOfflineCache(profileId?)` and `clearAllOfflineUserData()` (wipes IndexedDB stores + SW asset caches cleanly if requested) plus `recordActiveProfileId()` mismatch detector. |
| `public/sw.js` *(New)* | Zero-dependency Service Worker:<br>- Caches **strictly** static bundle assets (`/assets/*`), `/favicon.svg`, `/manifest.webmanifest`, static branding icons, and `Noto Sans Devanagari` font CSS/font files (`StaleWhileRevalidate` / `CacheFirst`).<br>- Navigation requests: `NetworkFirst` returning cached static shell only if pre-cached, **never** caching SSR HTML responses containing user session state (`vary: cookie`, `set-cookie`, or HTML responses with dynamic data).<br>- **Explicit Bypass (NetworkOnly, never cached):** `/api/*`, `*.supabase.co/*`, requests with `Authorization` header, PostgREST RPC/table traffic. |
| `public/manifest.webmanifest` *(New)* | Lightweight PWA manifest (`TerraByte Field`, standalone display, icons from `public/branding/`, `theme_color`, `start_url: "/"`). |
| `src/routes/__root.tsx` | Add `<link rel="manifest" href="/manifest.webmanifest">` and register `/sw.js` cleanly inside a client-only `useEffect` (`"serviceWorker" in navigator`). Attach active-profile guard calling `clearAllOfflineUserData()` if `auth.profile.id` changes from last cached profile without clean signout. |
| `src/lib/auth.ts`, `src/components/tb.tsx`, `src/lib/services/profile.ts` | Invoke `await clearAllOfflineUserData()` in `signOut()`, `handleExecuteReset()`, and immediately upon `deleteUserAccount()` success. Fix `Shell` offline banner (`tb.tsx:432`): Farmers/Admins see `"Offline — reconnect to submit changes"`; Technicians see `"Offline read cache active — showing saved assigned jobs (sync queued mutations in M5)"`. |
| `src/lib/i18n/phase15.ts` | Add `checklists` namespace across `en`, `hi`, and `mr` (`100%` 1:1 key parity, every `hi`/`mr` leaf string Devanagari-validated) covering Farmer read-only checklist progress card (`sectionTitle`, `progressSummary`, `mandatoryTag`, `stateLabels.{PENDING,PASS,ATTENTION_NEEDED,REPLACED,NOT_APPLICABLE}`, `emptyNotice`) plus `common` / `offlineReadCache` labels if shown cleanly. *(Technician panel remains English per `D9`.)* |
| `src/components/checklists/technician-checklist-panel.tsx` *(New)* | Interactive English checklist workbench panel rendered on `/technician/job/$id` for assigned technicians (`REQUESTED` shows locked pre-acceptance notice matching `TechnicianHoursCard`; accepted active states allow seeding default/package checklist, adding job-specific checks, updating state `PASS` / `ATTENTION_NEEDED` / `REPLACED` / `NOT_APPLICABLE` and notes inline with OCC version handling; offline shows clear read-only lock banner deferring queued writes to M5). |
| `src/components/checklists/farmer-checklist-summary.tsx` *(New)* | Read-only EN/HI/MR checklist progress & item outcome summary rendered on `/farmer/repair/$id` whenever a repair has attached checklist items. |
| `src/routes/technician/index.tsx` | When `getTechnicianRepairRequests()` succeeds as technician, write sanitized assigned-job list (`r.technician_id === profile.id`) to IndexedDB `job_list_snapshots`; when offline/network error occurs, load saved `job_list_snapshots` with visible `"Offline cached snapshot · Saved Xm ago"` badge & stale `> 15m` warning. |
| `src/routes/technician/job/$id.tsx` | 1. Fix role check (`profile?.role === "service_centre" || profile?.role === "admin"`).<br>2. Eliminate unsafe silent fallback to `tb.repairs` mock quotes/tickets for real non-demo tickets; use `readTechnicianJobSnapshot(profile.id, id)` when offline and write sanitized snapshot on every live load when `r.technician_id === profile.id`.<br>3. Display `"Cached snapshot · Saved <X>m ago"` + `> 15m` stale warning banner when viewing cached snapshot.<br>4. Render `<TechnicianChecklistPanel />` & surface `CHECKLIST_INCOMPLETE` guidance cleanly near `LoadTestWorkbench` / `"Complete & sign off"` button (`lines 2161–2224`). |
| `src/routes/farmer/repair/$id.tsx` | Fetch checklist via `fetchRepairChecklist(repairData.id).catch(() => [])` and render `<FarmerChecklistSummaryCard />` cleanly when `checklistItems.length > 0`. |

---

## 6. Verification & PG17 Testing Plan (`TEST-15-01F` + `TEST-15-04`)

### 6.1 Extended `TEST-15-01F` (`tests/phase-15-hours-and-rls.test.mjs`)
- Assert exact RLS-protected `public` table count **`32`** (`M4-D1=1A`; or `31` if `1B`).
- Assert `m4NewTables` (`checklist_templates`, `repair_checklist_items`) have `table_owner = 'postgres'`, `rowsecurity = true`, `#03` ACL overridden (`non_owner_acls` = `authenticated SELECT` ONLY; zero `anon`/`service_role`/`PUBLIC`).
- Assert all `#53` M4 routines (`seed_repair_checklist`, `update_repair_checklist_item`, `add_custom_checklist_item`, `get_repair_checklist`, `complete_repair`, `reset_demo_data`, `delete_user_account`) have `proowner = 'postgres'`, `prosecdef = true`, pinned `search_path = ''`, zero `PUBLIC`/`anon` `EXECUTE`.

### 6.2 Permanent Suite `TEST-15-04` (`tests/phase-15-checklists-and-sw.test.mjs`)
Structured under `pg_advisory_lock(140001)` + full `t.after()` cleanup alongside offline static/unit tests:
- **`TEST-15-04A` — Governance & ACL Contracts:** `checklist_templates` boots with `0` pre-seeded rows, enforces `chk_checklist_tpl_verified_before_activation` (`23514`), rejects direct `INSERT`/`UPDATE`/`DELETE` on `checklist_templates` & `repair_checklist_items` (`42501`) for `authenticated`, `anon`, and `service_role`.
- **`TEST-15-04B` — Checklist Authorization & Uniform `'REQUESTED'` Lock (`#36`):**
  - Assigned tech in `'REQUESTED'` fails `seed_repair_checklist()` & `update_repair_checklist_item()` (`42501` / pre-acceptance block).
  - Unassigned tech, former tech post-reassignment, and farmer fail `seed_repair_checklist()` / `update_repair_checklist_item()` (`42501`); former tech sees `0` rows via `repair_checklist_items` RLS.
  - Owning farmer reads checklist via `SELECT` / `get_repair_checklist()` cleanly.
- **`TEST-15-04C` — Seeding, OCC Version Guard & `complete_repair()` Gate Compatibility:**
  - `seed_repair_checklist()` idempotently instantiates items from a `'PREVENTIVE'` package `checklist_template` (and verified `checklist_templates` / custom items); calling it twice produces zero duplicates.
  - `update_repair_checklist_item()` rejects stale `p_expected_version` (`40001` `CONFLICT_VERSION`), updates valid state (`PASS`, `ATTENTION_NEEDED`, `REPLACED`, `NOT_APPLICABLE`) + notes (`<= 500` chars).
  - `complete_repair()` fails with `CHECKLIST_INCOMPLETE` (`P0001`) while any `is_required = TRUE` item remains `'PENDING'`, succeeds cleanly once mandatory items leave `'PENDING'`, and succeeds on standard `'BREAKDOWN'` repairs that have `0` attached checklist items.
- **`TEST-15-04D` — Teardown Parity (`reset_demo_data()` & `delete_user_account()`):**
  - Demo repair with checklist items cleans up cleanly via `reset_demo_data()` without `23503` errors or disturbing non-demo rows.
  - Self-deleting user with checklist history cleanly completes anonymization (`updated_by = NULL`, zero auth row) and hard-delete teardown cleanly removes child rows (`0` errors).
- **`TEST-15-04E` — Static SW, IndexedDB Partitioning, `Shell` Banner, Mock Cleanup & EN/HI/MR Contract Checks:**
  - Verify `public/sw.js` explicitly excludes `/api/`, `auth/v1/`, `Authorization`, SSR personalized HTML, and PostgREST responses, while `public/manifest.webmanifest` parses as valid JSON.
  - Verify `src/lib/offline/read-cache.ts` partitions keys by `profileId`, tracks `cachedAt`, excludes `profile_auth_secrets`/unassigned GPS, and is invoked in `signOut()`, `handleExecuteReset()`, and `deleteUserAccount()`.
  - Verify `src/components/tb.tsx` shows distinct Farmer/Admin offline banner vs Technician read-cache notice.
  - Verify `src/routes/technician/job/$id.tsx` gates out unsafe `tb.repairs` mock fallback on live/offline non-demo tickets.
  - Verify `PHASE15_DICTIONARIES.{en,hi,mr}.phase15.checklists` has `100%` 1:1 key parity and Devanagari characters (`/[\u0900-\u097F]/`) on all Hindi/Marathi leaves.

### 6.3 Multi-Topology Verification Gates (Tasks 2–5)
- **Task 2 (Pre-UI DB Gate):** Static validator + 4 isolated disposable PG17 topologies (`A` clean `supabase_admin`, `B` clean non-superuser `postgres` on `clean_pg`, `C1` stateful upgrade preserving operational rows, `C2` clean upgrade `#01..#52 -> #53`) + Statement-0 `42501` negative preflight + `seed.sql` x2 idempotency + live M4 smoke probes + full `npm test`.
- **Task 3–4 Verification Gate:** `npx prettier --write`, `npx eslint` (`0` M4 errors), `npx tsc --noEmit` (`0` M4 errors), `npm run build:staging`, `npm run build:production`, and full `npm test` (`0` fail, `0` skip across `30` suites) across isolated PG17 Topologies A, B, and C2, with complete temporary container teardown.

---

## 7. Phased Task Breakdown (Tasks 1–5)

1. **Task 1 — Author Forward Migration `#53` & Static Validator** *(Gated on Project Owner approval of `M4-D1`, `M4-D2`, `M4-D3`)*:
   - Author `supabase/migrations/20261112000000_phase15_m4_checklists_and_read_cache.sql` and `scratch/phase-15/m4-verify/validate_migration_53.mjs`; verify syntax, lock orders, ACLs, and Statement-0 preflight statically.
2. **Task 2 — Disposable 4-Topology PG17 & Smoke Verification of `#53`**:
   - Execute Topologies `A`, `B`, `C1`, `C2`, Statement-0 negative probes (`42501`), `32`-table catalog/ownership/RLS parity, `seed.sql` x2 replay, live M4 smoke probes, and baseline regression before Task 3.
3. **Task 3 — Permanent Automated Tests (`TEST-15-01F` + `TEST-15-04`)**:
   - Extend `TEST-15-01F` in `tests/phase-15-hours-and-rls.test.mjs` and author `tests/phase-15-checklists-and-sw.test.mjs`.
4. **Task 4 — Client Types, Checklist Service, SW + Manifest, Offline Read Cache, EN/HI/MR & UI**:
   - Implement `types.ts`, `src/lib/services/checklists.ts`, `src/lib/offline/read-cache.ts`, `public/sw.js`, `public/manifest.webmanifest`, `__root.tsx`, purge hooks (`auth.ts`, `tb.tsx`, `profile.ts`), `src/lib/i18n/phase15.ts`, `<TechnicianChecklistPanel />`, `<FarmerChecklistSummaryCard />`, `/technician`, `/technician/job/$id`, and `/farmer/repair/$id`.
   - Run full Verification Gate (`eslint`, `tsc --noEmit`, `build:staging`, `build:production`, and `npm test` `0 fail / 0 skip` across Topologies A, B, and C2).
5. **Task 5 — Gated Documentation & Planning Sync** *(Executes strictly after 100% Task 4 Verification Gate pass)*:
   - Author `docs/audits/phase-15/PHASE15_M4_IMPLEMENTATION_REPORT.md` (with `#47`–`#53` SHA-256 checksums, teardown proof, M4 Tech/Farmer manual QA checklist) and update `.planning/{STATE,ROADMAP,TESTING,TRD,DECISIONS,PROJECT}.md`.
