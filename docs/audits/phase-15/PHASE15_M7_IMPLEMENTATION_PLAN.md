# TerraByte Phase 15 — Milestone M7 Implementation Plan (Revision R1)

**Plan ID:** `PHASE15_M7_IMPLEMENTATION_PLAN` (Revision R1)  
**Target Milestone:** Phase 15 — Milestone M7 (**Equipment Removal, Admin Farmers & Catalog Manager, User-Owned Data Completeness & Rollout**)  
**Branch:** `phase-15` (atop verified `origin/phase-15` @ `30da305` — `54` migrations `#01..#54`, `33` RLS public tables, Staging `ubqgvhcfmrvnmrbllcom` synced, `518 / 518` tests passing across `32` `.test.mjs` suites)  
**Status:** **DRAFT FOR PROJECT OWNER APPROVAL (`M7-D1`, `M7-D2`, `M7-D3` Open Decisions Pending Sign-Off)**

> [!IMPORTANT]
> **Strict Security & Immutability Guardrails for Milestone M7:**
> 1. **Immutable History (`#01`–`#54`):** Zero modifications to migrations `#01`–`#54` (`#47`–`#54` SHA-256 hashes remain byte-for-byte unchanged). All schema/RPC additions ship strictly via forward migration **`#55` (`20261113000000_phase15_m7_catalog_admin_and_self_service.sql`)**.
> 2. **Exact `33` Public Tables Invariant:** Migration `#55` adds **0 new tables** (`33 / 33` public RLS-protected tables preserved, `#03 pg_default_acl` preserved).
> 3. **Zero Admin Access to `profile_auth_secrets`:** Admin Farmers Directory RPCs strictly read `public.profiles`, `public.profile_contacts`, `public.equipment`, `public.repair_requests`, and `public.service_history` — never touching `public.profile_auth_secrets` (Phase 10 invariant).
> 4. **Catalog Governance (`ADR-010` Preserved):** Migration `#55` seeds **0** pre-seeded rule/advisory/package/template rows (`total_cnt = 0` after clean install). Admins create, validate (`source_reference` / `agronomic_reference` non-empty required before `is_active = TRUE`), edit, and toggle catalog entries explicitly through authenticated Admin RPCs in `/admin/catalog`.
> 5. **Production Isolation (`M7-D1` Gated):** Unless explicitly authorized via `M7-D1`, Production (`hwdrypkvszwrcraujctw`) remains untouched and air-gapped until Phase 17.

---

## 1. Executive Summary & M7 Scope Boundary

Milestone **M7** closes the five functional and user-ownership gaps surfaced during Gate S1 manual Staging verification before Phase 16 begins its frontend UI/UX redesign:

1. **Farmer Equipment Removal (`delete_farmer_equipment`):** Safe server-authoritative removal/archival of farmer-owned machinery in `/farmer/equipment/$id`, enforcing ownership, active-repair blocking, and immutable `service_history` preservation (`M7-D2`).
2. **Farmer External Maintenance Self-Service (`amend_farmer_external_maintenance` & `delete_farmer_external_maintenance`):** Allow owning farmers to amend or delete their own `'FARMER_REPORTED_UNVERIFIED'` external maintenance logs (re-evaluating alert anchors automatically) while keeping direct table DML blocked (`42501`).
3. **Service Centre Admin Farmers Directory (`/admin/farmers`):** Scoped Admin view listing registered Vidarbha farmers with contact info, registered equipment, and repair history via dedicated `SECURITY DEFINER` RPCs (`admin_list_farmers`, `admin_get_farmer_detail`), bypassing `profile_contacts_select_policy`'s repair-only gap for zero-repair farmers without weakening `profile_contacts` RLS or exposing `profile_auth_secrets`.
4. **Service Centre Admin Preventive & Advisory Catalog Manager (`/admin/catalog`):** 4-tab Admin CRUD workbench for `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates` backed by `#55` `OWNER TO postgres` RPCs enforcing `ADR-010` validation checks (`source_reference` / `agronomic_reference`, rule pairing, package rule compatibility).
5. **User-Owned Data Completeness, Technician Self-Profile & Hour Governance UX Fix:**
   - Add `update_technician_self_profile()` (`workshop_name`, `phone`, `bio`, self-proposed `brands`/`skills`) while keeping KYC, ratings, and admin-verified skills locked by `guard_technician_profile_mutation()`.
   - Remove visible `DEMO DATA` badges (`DemoTag` in `tb.tsx` + route headers), replace `"Assistive · Demo engine"` (`repair-parts.tsx`), eliminate residual `tb.repairs` / `tb.serviceCentreParts` mock fallbacks (`parts-pickup-card.tsx`, `admin/parts-desk.tsx`), and normalize demo-reset scoping across `/profile` and `Shell` (`M7-D3`).
   - Fix **Audited Direct Meter Moderation** in [`HourGovernancePanel`](../../../src/components/admin/hour-governance-panel.tsx#L81-L118) so `correctedHours === currentHours` is blocked inline before triggering `22000 INVALID_MODERATED_HOURS`.

---

## 2. Forward Migration `#55` Specification (`supabase/migrations/20261113000000_phase15_m7_catalog_admin_and_self_service.sql`)

### 2.1 Statement-0 PG17 Ownership & Role Preflight (`42501` Fail-Closed)
- Verify execution role is `postgres` or superuser `supabase_admin`.
- Verify all `33` expected `public.*` tables exist (` pg_catalog.to_regclass(...)`), plus ownership alignment across `equipment`, `external_maintenance_logs`, `technician_profiles`, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, `checklist_templates`, and `profiles`.

### 2.2 Additive Schema Adjustments (`0` New Tables)
1. **`public.technician_profiles.bio TEXT`:**
   - `ALTER TABLE public.technician_profiles ADD COLUMN IF NOT EXISTS bio TEXT;`
   - `ADD CONSTRAINT technician_profiles_bio_length_check CHECK (bio IS NULL OR pg_catalog.char_length(bio) <= 500);`
   - Keep `#40` `REVOKE UPDATE` protection on all governance columns (`is_verified`, `kyc_*`, `verified_skills`, `ai_suggested_skills`, `rating`, `review_count`, `jobs_completed`) intact; self-edits run exclusively via `update_technician_self_profile()`.
2. **`public.equipment.archived_at TIMESTAMPTZ` *(Included ONLY if `M7-D2` approves `Option 2A` archive fallback for machines with historical `service_history`)*:**
   - `ALTER TABLE public.equipment ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ DEFAULT NULL;`
   - Filtered partial index `idx_equipment_farmer_active ON public.equipment(farmer_id) WHERE archived_at IS NULL;`

### 2.3 Equipment & External Log Self-Service RPCs
1. **`public.delete_farmer_equipment(p_equipment_id UUID) RETURNS JSONB`** (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`):
   - Authorize caller via `current_profile_id()` (`role = 'farmer'`); lock `public.equipment` row `FOR UPDATE`; verify `farmer_id = v_caller_id`.
   - Reject (`P0001 ACTIVE_REPAIR_EXISTS`) if any `repair_requests` row on `p_equipment_id` has `status NOT IN ('COMPLETED', 'CANCELLED')`.
   - Count linked `service_history` (`#40:108` `ON DELETE RESTRICT`) and terminal `repair_requests` (`#01:141` `ON DELETE RESTRICT`):
     - If `0` repairs and `0` `service_history` rows exist: set `terrabyte.equipment_op = 'governed_teardown'` and `terrabyte.allow_governed_teardown = 'on'`, then execute hard `DELETE FROM public.equipment WHERE id = p_equipment_id;` (cascading `equipment_hour_logs`, `equipment_hour_corrections`, `external_maintenance_logs`, `preventive_alert_states`) -> return `{ action: 'DELETED', equipment_id }`.
     - If historical repairs / `service_history` exist: follow approved **`M7-D2`** (`Option 2A`: set `archived_at = pg_catalog.now()` inside `governed_teardown` scope -> return `{ action: 'ARCHIVED', equipment_id }`; or `Option 2B`: raise `P0001 EQUIPMENT_HAS_SERVICE_HISTORY`).
2. **Forward-Update `public.guard_external_maintenance_logs_mutation()` + Two Farmer External-Log RPCs:**
   - Forward-update `guard_external_maintenance_logs_mutation()` (`OWNER TO postgres`, `SECURITY INVOKER`) so `TG_OP = 'UPDATE'` permits **only** `CURRENT_USER = 'postgres' AND current_setting('terrabyte.external_log_op', true) = 'farmer_amend' AND OLD.verification_status = 'FARMER_REPORTED_UNVERIFIED' AND NEW.verification_status = 'FARMER_REPORTED_UNVERIFIED'` — rejecting all direct client or un-scoped updates (`42501 FORBIDDEN_EXTERNAL_LOG_UPDATE`).
   - **`public.amend_farmer_external_maintenance(p_log_id UUID, p_service_date DATE, p_meter_hours_at_service INTEGER, p_rule_id UUID, p_work_summary TEXT, p_provider_note TEXT) RETURNS public.external_maintenance_logs`**:
     - Lock `equipment` -> `external_maintenance_logs` (canonical `equipment -> child` order), assert caller owns the machine and log is `'FARMER_REPORTED_UNVERIFIED'`, validate `service_date <= CURRENT_DATE`, `0..100000` meter hours, `work_summary` 5..500 chars, set `terrabyte.external_log_op = 'farmer_amend'`, update log + recompute `meter_sync_status` safely (without lowering current equipment meter on back-dated edits), and run `evaluate_equipment_maintenance_alerts(v_equipment_id)`.
   - **`public.delete_farmer_external_maintenance(p_log_id UUID) RETURNS JSONB`**:
     - Lock `equipment` -> `external_maintenance_logs` -> `preventive_alert_states`; assert caller ownership + `'FARMER_REPORTED_UNVERIFIED'`; clear/reset any `preventive_alert_states.last_external_log_id = p_log_id` anchor reference safely; set `terrabyte.allow_governed_teardown = 'on'`; delete the log; and call `evaluate_equipment_maintenance_alerts(v_equipment_id)` so alert anchors recalculate cleanly.

### 2.4 Admin Farmers Directory RPCs (Phase 10 Secret Quarantine Preserved)
1. **`public.admin_list_farmers(p_search TEXT DEFAULT NULL) RETURNS JSONB`** (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`):
   - Require `current_user_role()::text IN ('admin', 'service_centre')` (fail closed `42501 UNAUTHORIZED`).
   - Return farmer summaries (`id`, `full_name`, `village` from `profiles`, `phone`/`village` from `profile_contacts`, active `equipment_count`, `active_repair_count`, `total_repair_count`, `service_history_count`, `created_at`) filtered cleanly by optional `p_search` (`full_name`, `village`, `phone`). **Zero** queries against `profile_auth_secrets` and zero hidden mock rows.
2. **`public.admin_get_farmer_detail(p_farmer_id UUID) RETURNS JSONB`** (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`):
   - Require `current_user_role()::text IN ('admin', 'service_centre')`.
   - Verify target `profiles.role = 'farmer'`; return profile + `profile_contacts` + registered `equipment` list + chronological `repair_requests` + `service_history` summary (`INV-TB-*`). Strictly excludes `profile_auth_secrets`.

### 2.5 Admin Preventive & Advisory Catalog Management RPCs (`ADR-010`)
All five RPCs execute `OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`, require `current_user_role()::text IN ('admin', 'service_centre')`, revoke `PUBLIC`/`anon`, and grant `EXECUTE` strictly to `authenticated, service_role`:
1. **`public.admin_save_preventive_rule(...) RETURNS public.preventive_maintenance_rules`**: Upserts (`p_id NULL` -> insert, else update), enforces non-empty trimmed `source_reference` (`>= 5` chars) whenever `p_is_active = TRUE` (`p_source_verified` must be `TRUE` to activate per `chk_rule_verified_before_activation`), and supports safe toggle activation/deactivation.
2. **`public.admin_save_vidarbha_advisory(...) RETURNS public.vidarbha_crop_advisories`**: Upserts (`PRE_KHARIF` 5–6, `MID_SEASON` 7–9 `core_peak_month = 8`, `HARVEST_PRE_RABI` 10–11), enforces non-empty trimmed `agronomic_reference` (`>= 5` chars) when `p_is_active = TRUE` (`agronomic_validated = TRUE`).
3. **`public.admin_save_preventive_package(...) RETURNS public.preventive_service_packages`**: Upserts curated packages (`requires_quote = TRUE` D6 locked), validates via `fn_validate_preventive_package()` (requires non-empty active verified `covered_rule_ids` matching `maintenance_profile`).
4. **`public.admin_save_checklist_template(...) RETURNS public.checklist_templates`**: Upserts JSONB array `items` (`item_key`, `category`, `label`, `is_required`, `sort_order`), enforces non-empty `source_reference` (`>= 5` chars) when `is_active = TRUE` (`chk_checklist_tpl_verified_before_activation`).
5. **`public.admin_delete_catalog_item(p_catalog_type TEXT, p_item_id UUID) RETURNS JSONB`**: Deletes unreferenced draft catalog items cleanly; fails closed with descriptive domain error (`CATALOG_ITEM_REFERENCED`) recommending `is_active = FALSE` deactivation whenever historical `preventive_alert_states`, `repair_requests`, `external_maintenance_logs`, or active packages reference that row.

### 2.6 Technician Self-Profile RPC (`guard_technician_profile_mutation()` Compatible)
- **`public.update_technician_self_profile(p_workshop_name TEXT, p_phone TEXT, p_bio TEXT, p_brands TEXT[], p_skills TEXT[]) RETURNS public.technician_profiles`** (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`):
  - Authorize `current_profile_id()` (`role = 'technician'`), validate `workshop_name` non-empty, `p_phone` Indian mobile / valid contact (`isCallablePhone` / trimmed length), `p_bio` <= 500 chars, bounded `p_brands`/`p_skills` arrays (trimmed, deduplicated, <= 12 entries each).
  - Updates ONLY `workshop_name`, `phone`, `bio`, `brands`, `skills`, `updated_at` — preserving `is_verified`, `kyc_*`, `verified_skills`, `ai_suggested_skills`, `rating`, `review_count`, and `jobs_completed` locked against client tampering.

---

## 3. Frontend, Service Layer & EN/HI/MR File Manifest

| Area | Files Modified / Created | Key Behavioral Changes |
|---|---|---|
| **DB Types & Services** | `src/integrations/supabase/types.ts`, `src/lib/services/equipment.ts`, `src/lib/services/preventive-maintenance.ts`, `src/lib/services/farmers.ts` *(New)*, `src/lib/services/admin-catalog.ts` *(New)*, `src/lib/services/profile.ts`, `src/lib/services/technicians.ts`, `src/lib/services/demo.ts` | Add `#55` TypeScript RPC signatures & `technician_profiles.bio` (plus `archived_at` if `M7-D2=2A`); export `deleteFarmerEquipment`, `amendFarmerExternalMaintenance`, `deleteFarmerExternalMaintenance`, `listFarmersAdmin`, `getFarmerDetailAdmin`, catalog save/toggle/delete methods, and `updateTechnicianSelfProfile`. |
| **Farmer Equipment UI** | `src/routes/farmer/equipment/$id.tsx`, `src/lib/i18n/phase15.ts` | Add **Remove Machine** confirmation dialog (`AlertDialog` blocking/warning clearly when active repairs exist; archives or deletes per `M7-D2` and redirects to `/farmer/equipment`), plus **Edit / Delete** actions on `'FARMER_REPORTED_UNVERIFIED'` external maintenance log rows with live alert recalculation; add complete EN/HI/MR (`Devanagari`) keys. |
| **Admin Farmers & Catalog Routes** | `src/routes/admin/farmers.tsx` *(New)*, `src/routes/admin/catalog.tsx` *(New)*, `src/routes/admin/index.tsx` | **Farmers Directory (`/admin/farmers`):** searchable farmer table + slide-over/detail view showing contact phone/village, registered machines, active & completed repairs (`INV-*`), zero hardcoded data. **Catalog Manager (`/admin/catalog`):** 4-tab Admin CRUD workbench (Rules, Vidarbha Advisories, Service Packages linking rule IDs, Checklist Templates item builder) with strict citation/reference validation & instant active toggle. Add quick navigation links in `/admin`. |
| **Hour Moderation Fix** | `src/components/admin/hour-governance-panel.tsx` | Disable **Apply Moderation** and render inline prompt (`"New reading must differ from current meter (${operating_hours} hrs)"`) whenever `parsedHours === selectedMachine.operating_hours`, preventing `INVALID_MODERATED_HOURS`; keep inline `reason >= 15` & `METER_REPLACEMENT` evidence hints visible before submit. |
| **User-Owned Completeness & Mock/Demo Cleanup** | `src/components/tb.tsx`, `src/components/repair-parts.tsx`, `src/components/parts-pickup-card.tsx`, `src/routes/admin/parts-desk.tsx`, `src/routes/profile.tsx`, `src/routes/farmer/index.tsx`, `src/routes/technician/index.tsx`, `src/routes/admin/index.tsx`, `src/routes/admin/facilities.tsx` | Remove `<DemoTag />` (`"DEMO DATA"`) badges from user views (`M7-D3`), update `"Assistive · Demo engine"` (`repair-parts.tsx:44`) to `"Assistive AI Assessment"`, remove non-UUID `tb.repairs` / `tb.serviceCentrePartRequests` / `tb.serviceCentreParts` mock fallbacks from `parts-pickup-card.tsx` & `admin/parts-desk.tsx`, wire technician `bio`/`brands`/`skills` self-edit into `/profile` & `/technician`, and align `/profile` demo reset visibility to `isDesignatedDemoAccount(email)`. |
| **Tests** | `tests/phase-15-m7-self-service-and-catalog.test.mjs` *(New — `TEST-15-07A..07F`)*, `tests/phase-15-hours-and-rls.test.mjs` (`TEST-15-01F`) | Extend `TEST-15-01F` for `#55` routines/table count parity (`33` tables intact) and author `TEST-15-07A..07F` covering PG17 equipment deletion/archival + active-repair lock, external log amend/delete + re-anchor + attack guards, admin farmer list (zero secret leak), admin catalog `ADR-010` validation + CRUD, technician self-profile boundary vs `guard_technician_profile_mutation()`, `HourGovernancePanel` inline guard, `DemoTag` / `tb.repairs` removal, and EN/HI/MR Devanagari parity. |

---

## 4. Verification & Staging / Production Rollout Sequence

1. **Task 1 (Migration `#55` Authoring):** Write `20261113000000_phase15_m7_catalog_admin_and_self_service.sql` cleanly; statically verify immutability of `#47`–`#54` SHA-256 hashes.
2. **Task 2 (4-Topology PG17 Matrix):** Boot isolated PG17 containers (`A` clean `#01..#55`, `B` non-superuser `postgres` `#01..#55`, `C1` stateful `#01..#54 -> #55`, `C2` clean `#01..#54 -> #55`), run Statement-0 `42501` negative preflight probes, verify `33 / 33` RLS public tables, verify `#55` routine `OWNER TO postgres` + `search_path=""` + `REVOKE ALL FROM PUBLIC, anon`, verify `seed.sql` x2 & live smoke checks, destroy temporary containers.
3. **Task 3 (Client Services, UI, `TEST-15-07` & Verification Gate):**
   - Implement `#55` services, UI routes, `HourGovernancePanel` fix, mock/demo cleanup, EN/HI/MR keys, and `TEST-15-07A..07F`.
   - Pass `prettier`, `eslint`, `tsc --noEmit` (`0` new errors), `build:staging`, `build:production`, and full isolated PG17 `npm test` (`518+ / 518+`, `0` fail, `0` skip across `33` suites).
4. **Task 4 (Staging `#55` Push & Gate S1 Re-Verification):**
   - Capture fresh restorable `pg_dump` of Staging (`ubqgvhcfmrvnmrbllcom`), apply `#55` (`86` ledger rows / `55` migrations), `NOTIFY pgrst, 'reload schema'`, verify `33 / 33` RLS + `#55` smoke + `reset_demo_data()`, and execute Staging manual QA (`ubqgvhcfmrvnmrbllcom`).
   - Production (`hwdrypkvszwrcraujctw`) follows approved **`M7-D1`**.

---

## 5. Open Decisions Requiring Project Owner Sign-Off (`M7-D1` to `M7-D3`)

| Decision ID | Question | Options | Recommended |
|---|---|---|---|
| **`M7-D1`** | **Production (`hwdrypkvszwrcraujctw`) Cutover Timing** | **Option 1A (Recommended):** Push `#55` to Staging (`ubqgvhcfmrvnmrbllcom`) at M7 completion and **keep Production (`hwdrypkvszwrcraujctw`) untouched until Phase 17**, strictly after Phase 16 UI/UX redesign and Phase 17's 13-point Independent Final Security Audit (`ADR-009`/`ADR-010`).<br>**Option 1B:** Execute full cumulative Production cutover (`#01`–`#55`, excluding `#39` `20261106153000`) immediately at the end of M7 *before* Phase 16 UI/UX polish. | **Option 1A** *(protects Production until final Phase 16 polish and Phase 17 security audit; `ADR-010` compliant)* |
| **`M7-D2`** | **Equipment Removal When Completed `service_history` / Repairs Exist** | **Option 2A (Recommended):** Hard-delete `equipment` when `0` `repair_requests` and `0` `service_history` rows exist (mistaken entry removal), and safely **soft-archive (`archived_at = now()`)** if past repairs/`service_history` exist (hiding from Farmer active fleet while preserving `INV-TB-*` ledger immutability and `#40` `ON DELETE RESTRICT`; active repairs remain hard-blocked).<br>**Option 2B:** Support hard-delete **only** when `0` repairs/`service_history` exist, blocking deletion with `"Cannot delete machine with completed repair records"` whenever history exists (no archive state). | **Option 2A** *(farmers can still declutter sold/retired machines without ever violating immutable `service_history` `INV-TB-*` records)* |
| **`M7-D3`** | **`DEMO DATA` Badge & Demo Reset Visibility** | **Option 3A (Recommended):** Remove all visible `<DemoTag />` (`"Demo data"`) badges across Farmer/Technician/Admin UIs and update `"Assistive · Demo engine"` (`repair-parts.tsx:44`) to `"Assistive AI Assessment"`, while keeping `reset_demo_data()` header/`/profile` reset controls strictly hidden unless signed in as an authorized demo persona (`isDesignatedDemoAccount(email)` — `@terrabyte.demo` / `*.staging@terrabyte.app`).<br>**Option 3B:** Remove `<DemoTag />` AND remove the `Reset Demo` button from the top navbar `Shell` completely, relocating it solely inside `/profile` (or `/login`) for designated demo accounts. | **Option 3A** *(keeps evaluator 1-click reset convenient during demo accounts while real users see zero demo badges or reset affordances)* |
