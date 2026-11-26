# TerraByte Phase 15 — Milestone M6 Implementation Plan (Revision R1)

**Plan ID:** `PHASE15_M6_IMPLEMENTATION_PLAN` (Revision R1)  
**Target Milestone:** Phase 15 — Milestone M6 (**Environment Reconciliation, Gate S1 Staging Verification & Phase 15 Closure**)  
**Branch:** `phase-15` (atop verified local M5 baseline: `54` migrations `#01..#54`, `33` RLS public tables, `512 / 512` tests across `31` suites)  
**Authoritative Spec Sources:** [`PHASE15_IMPLEMENTATION_PLAN.md`](./PHASE15_IMPLEMENTATION_PLAN.md) (`§5 M6`, `§10`, `§11 TEST-15-06`, `§12 M6`, `§15`, `§16`, `§17`), [`.planning/STATE.md`](../../../.planning/STATE.md), [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), [`.planning/DECISIONS.md`](../../../.planning/DECISIONS.md) (`ADR-009`, `ADR-010`), [`.planning/TESTING.md`](../../../.planning/TESTING.md)  
**Status:** **DRAFT FOR PROJECT OWNER APPROVAL (`M6-D1`, `M6-D2`, `M6-D3` + `ADR-009` Staging Authorization Pending)**

> [!IMPORTANT]
> **Strict Boundaries of Milestone M6:**
> - **Migrations `#47`–`#54` Remain Immutable:** Zero edits to existing SQL migration files `#01`–`#54`. Any Staging-only remediation discovered during Task 1/Task 2 (such as `BLK-B04` ownership alignment if required) can only be delivered via a newly authorized forward migration `#55` or pre-approved operator step — never by rewriting history.
> - **Production (`hwdrypkvszwrcraujctw`) Remains 100% Air-Gapped:** Zero connections, pushes, DDL, or DML against Production during M6 or Gate S1. Production cutover belongs exclusively to **Phase 17**. Note that [`supabase/config.toml`](../../../supabase/config.toml) currently sets `project_id = "hwdrypkvszwrcraujctw"`, so all M6 remote commands **must** target `ubqgvhcfmrvnmrbllcom` explicitly and fail closed otherwise.
> - **Phase 16 Out of Scope:** Zero UI/UX redesign or public `/` homepage localization belongs in M6.

---

## 1. Executive Summary & Governance Gates (`ADR-009`, `ADR-010`, `BLK-B04`, Gate S1)

Milestone **M6** reconciles environment schema drift between Local PostgreSQL 17 (`#01..#54`), remote Staging (`ubqgvhcfmrvnmrbllcom`), and client code, verifies all `33` RLS-protected public tables and Phase 13/14/15 security invariants on Staging via **one single cumulative rollout** (bound cleanly to **Gate S1** under `ADR-009`), verifies hosted `auth.users` trigger ownership & `BLK-B04` readiness, prepares (without executing) Phase 17's Production cutover manifest, and formally closes Phase 15.

### 1.1 Critical Repository & Ledger Reconciliation Finding (Must Verify First in Task 1)
- Local disk holds **`54`** sequential migrations (`#01`..`#54`):
  - `#01`–`#39`: Phases 1–12 (`20260930000001` through `20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql`).
  - `#40`: Phase 13 (`20261106160000_phase13_database_foundations.sql`).
  - `#41`–`#46`: Phase 14 M1–M5 (`20261108100000` through `20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql`).
  - `#47`–`#54`: Phase 15 M1–M5 (`20261110000000` through `20261112120000_phase15_m5_offline_mutation_sync.sql`).
- `.planning/STATE.md`, `.planning/ROADMAP.md`, and `PHASE15_IMPLEMENTATION_PLAN.md §10.1` note that remote Staging (`ubqgvhcfmrvnmrbllcom`) is **last known/inferred at Phase 12 (`#39` `20261106153000`)**, pending live read-only ledger inspection — meaning Staging may lag by **`15` migrations** (`#40`–`#46` **Batch A** + `#47`–`#54` **Batch B**), rather than only the **`8` Phase 15 migrations (`#47`–`#54`)**.
- Consequently, **Task 1 executes strictly read-only inspection** of `ubqgvhcfmrvnmrbllcom` (`supabase_migrations.schema_migrations`, `auth.users`, `pg_tables`, `pg_proc`, `pg_trigger`) *first* to confirm the exact applied tail (`#39` vs. `#46` vs. partial) before running the local Phase 12 drift-clone test (`#01..#39 -> #40..#54`) and single authorized cumulative push.

### 1.2 Immutable Phase 15 Migration Inventory (`#47`–`#54`, 8 Files)

| # | Migration File | Verified SHA-256 | New Tables (`#03` ACL Overridden) |
|---|---|---|---|
| `#47` | `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | `42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F` | `equipment_hour_logs`, `equipment_hour_corrections` |
| `#48` | `20261110120000_phase15_m1_high01_facility_owner_deletion.sql` | `60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146` | — |
| `#49` | `20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql` | `304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23` | — |
| `#50` | `20261111000000_phase15_m1_med_cleanup.sql` | `BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62` | — |
| `#51` | `20261111120000_phase15_m2_preventive_intelligence.sql` | `3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57` | `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states` |
| `#52` | `20261111180000_phase15_m3_preventive_packages.sql` | `7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0` | `preventive_service_packages` |
| `#53` | `20261112000000_phase15_m4_checklists_and_read_cache.sql` | `F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142` | `checklist_templates`, `repair_checklist_items` |
| `#54` | `20261112120000_phase15_m5_offline_mutation_sync.sql` | `197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606` | `offline_mutation_receipts` |

### 1.3 Governance Gates Enforced in M6
1. **`ADR-009` (Single Cumulative Staging Rollout + DB-Before-Deploy + Gate S1):**
   - Staging receives **one** cumulative SQL apply (`Batch A` `#40`–`#46` if missing + `Batch B` `#47`–`#54`) strictly *before* deploying `npm run build:staging`.
   - Prerequisite safety steps: **(a)** verified restorable `pg_dump` backup + baseline row counts, **(b)** read-only live ledger & Statement-0/role compatibility inspection, **(c)** signed-off recovery runbook, **(d)** `NOTIFY pgrst, 'reload schema'` + dynamic `33`-table RLS & invariant verification.
2. **`ADR-010` / `M2-D1` / `M4-D1` (Inactive-by-Default Catalogs):**
   - On Staging post-push, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates` **must** remain at **`0` active unverified rows** (`is_active = false`), pending archived primary OEM/ICAR & agronomy validation.
3. **`BLK-B04` (`auth.users` Trigger & Phase 13 RPC Ownership Audit):**
   - **Check 1 (`#47` `on_auth_user_created` on `auth.users`):** `#47:335-385` Statement-0 inspects `pg_trigger` on `auth.users`. If `on_auth_user_created` already points to `public.handle_new_user()`, `#47:567-578` leaves the trigger untouched and replaces `public.handle_new_user()` in place (`OWNER TO postgres`). If it is missing OR points to a different function OID, `#47` must `CREATE`/`DROP+CREATE TRIGGER` on `auth.users` — which on hosted Supabase requires `TRIGGER` or `USAGE` privilege on `supabase_auth_admin`. Task 1 probes this *read-only* first.
   - **Check 2 (`BLK-B04` Phase 13 Ownership Debt):** [`guard_technician_profile_mutation()`](../../../supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) (`CURRENT_USER = 'postgres'`) vs. `verify_technician_kyc`, `approve_technician_skill`, `dismiss_technician_skill`, `recalculate_technician_rating`, and `admin_set_technician_verification`. On local Docker PG17 (`supabase_admin`), those 5 Phase 13 RPCs were owned by `supabase_admin`; on hosted Staging (where migrations run as `postgres`), their `proowner` may already be `postgres`. Task 1 & Task 3 audit their live `proowner` on `ubqgvhcfmrvnmrbllcom` (`postgres` required cleanly without rewriting `#40`).
4. **`20261106153000` (`*.staging@terrabyte.app`) Consistency:**
   - Verify live Staging `auth.users` rows for `farmer.staging@terrabyte.app`, `tech.staging@terrabyte.app`, `admin.staging@terrabyte.app` match UUIDs `00000000-0000-0000-000{1,2,3}-000000000001` preserved in `#47`/`#54` `reset_demo_data()`. Verify `20261106153000` is **strictly excluded / rewritten** in the prepared Phase 17 Production cutover manifest.

---

## 2. Pre-Push Dry-Run & Staging Reconciliation Procedure

### 2.1 Explicit Target Guard & Read-Only Staging Inspection (Task 1)
Every shell/SQL command targeting Staging must validate the target project ref (`ubqgvhcfmrvnmrbllcom`) explicitly and abort immediately if `hwdrypkvszwrcraujctw` appears anywhere in the connection string or CLI flags:

```powershell
# CLI ledger check (passing explicit staging --db-url, never relying on supabase/config.toml)
npx supabase migration list --db-url "$env:STAGING_DB_URL"
npx supabase db push --dry-run --db-url "$env:STAGING_DB_URL"
```

Read-only SQL pre-flight queries executed against Staging (`ubqgvhcfmrvnmrbllcom`) via `psql "$env:STAGING_DB_URL"` (read-only transaction `BEGIN READ ONLY;`):

1. **Applied Migration Tail & Baseline Row Counts:**
   ```sql
   SELECT version, name
   FROM supabase_migrations.schema_migrations
   ORDER BY version;

   SELECT 'profiles' AS tbl, count(*) FROM public.profiles
   UNION ALL SELECT 'equipment', count(*) FROM public.equipment
   UNION ALL SELECT 'repair_requests', count(*) FROM public.repair_requests
   UNION ALL SELECT 'service_history', count(*) FROM public.service_history
   UNION ALL SELECT 'service_centre_parts', count(*) FROM public.service_centre_parts;
   ```
2. **Hosted `auth.users` Trigger & Role Ownership Audit (`#47` Preflight + `BLK-B04`):**
   ```sql
   SELECT CURRENT_USER AS exec_role, SESSION_USER AS sess_role;

   SELECT rolname, rolsuper
   FROM pg_catalog.pg_roles
   WHERE rolname IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'authenticated', 'service_role')
   ORDER BY rolname;

   SELECT t.tgname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid) AS def,
          p.proname AS fn_name, r.rolname AS fn_owner,
          cu.rolname AS auth_users_owner,
          pg_catalog.has_table_privilege(CURRENT_USER, 'auth.users', 'TRIGGER') AS has_trigger_priv,
          pg_catalog.pg_has_role(CURRENT_USER, 'supabase_auth_admin', 'USAGE') AS has_auth_admin_usage
   FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   JOIN pg_catalog.pg_roles cu ON cu.oid = c.relowner
   LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid = c.oid AND NOT t.tgisinternal
   LEFT JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
   LEFT JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
   WHERE n.nspname = 'auth' AND c.relname = 'users';
   ```
3. **Pre-Push Statement-0 Ownership Compatibility Across Existing Tables & Routines:**
   ```sql
   SELECT schemaname, tablename, tableowner, rowsecurity
   FROM pg_catalog.pg_tables
   WHERE schemaname = 'public'
   ORDER BY tablename;

   SELECT p.proname, pg_catalog.oidvectortypes(p.proargtypes) AS arg_types,
          r.rolname AS owner, p.prosecdef, p.proconfig
   FROM pg_catalog.pg_proc p
   JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
   WHERE n.nspname = 'public'
     AND p.proname IN (
       'current_profile_id', 'current_user_role', 'handle_new_user',
       'reset_demo_data', 'delete_user_account', 'submit_workshop_dropoff_repair',
       'release_cancelled_workshop_equipment', 'complete_repair',
       'verify_technician_kyc', 'approve_technician_skill',
       'dismiss_technician_skill', 'recalculate_technician_rating',
       'admin_set_technician_verification'
     )
   ORDER BY p.proname;
   ```
4. **Staging Demo Persona Pair Check (`20261106153000` Parity):**
   ```sql
   SELECT id, email
   FROM auth.users
   WHERE email IN ('farmer.staging@terrabyte.app', 'tech.staging@terrabyte.app', 'admin.staging@terrabyte.app')
   ORDER BY email;
   ```
   - Confirm exact UUIDs `00000000-0000-0000-000{1,2,3}-000000000001` match [`20261112120000_phase15_m5_offline_mutation_sync.sql`](../../../supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql#L795-L830) cleanly.

### 2.2 Local Phase 12 Drift-Clone & Clean PG17 Replay Gate (Pre-Push Requirement)
Before executing any DDL on remote Staging:
1. Run an isolated disposable PG17 **Topology D (Staging Drift-Clone)**:
   - Replay `#01`..`#39` (Phase 12 baseline) -> seed representative rows (`*.staging@terrabyte.app` users, equipment, repairs) -> apply `#40`–`#46` (`Batch A`) -> apply `#47`–`#54` (`Batch B`) cleanly as `postgres` (non-superuser matching hosted execution context where applicable) AND via clean `#01`..`#54`!
   - Also explicitly test `#47`–`#54` Statement-0 compatibility against the exact ownership profile observed in Staging Task 1 (`postgres`-owned tables/routines + existing `on_auth_user_created`).
2. Take verified logical Staging backup (`pg_dump --clean --if-exists --no-owner` or Supabase dump) to an excluded scratch path (`scratch/phase-15/m6-verify/backup_staging_pre_m6.sql`), verify byte size `> 0`, test restore on a disposable PG17 container, and author the written recovery checklist (`docs/audits/phase-15/` / recovery section).

---

## 3. Post-Push Staging Parity & Gate S1 Verification Matrix

Immediately after `supabase db push` applies the reconciled migrations (`Batch A + Batch B`) to `ubqgvhcfmrvnmrbllcom`, execute:
```sql
NOTIFY pgrst, 'reload schema';
```

### 3.1 Catalog, RLS, `#03` ACL & `ADR-010` Inactive Catalog Assertions (Staging SQL)
1. **33 / 33 Public Table RLS & Policy Parity (Dynamic — never 10-table `check_table_rls()` alone):**
   - Assert exact `33` `public` tables (`23` baseline + `9` M1–M4 + `1` M5 `offline_mutation_receipts`) all have `rowsecurity = true` and `>= 1` policy in `pg_policies`.
   - Assert `0` non-`SELECT` privileges granted to `PUBLIC`, `anon`, `authenticated`, or `service_role` on all `10` new Phase 15 tables (`equipment_hour_logs`, `equipment_hour_corrections`, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`, `preventive_service_packages`, `checklist_templates`, `repair_checklist_items`, `offline_mutation_receipts`) overriding `#03 pg_default_acl`.
   - Assert `excluded19Tables` ownership was not unexpectedly altered and all M1–M5 `SECURITY DEFINER` routines + `BLK-B04` Phase 13 routines resolve cleanly (`OWNER TO postgres`, `SET search_path = ''`, explicit `REVOKE ALL FROM PUBLIC, anon`).
2. **`ADR-010` / `M2-D1` / `M4-D1` Inactive Catalog Assertion:**
   ```sql
   SELECT 'preventive_maintenance_rules' AS tbl, count(*) FILTER (WHERE is_active) AS active_cnt, count(*) AS total_cnt FROM public.preventive_maintenance_rules
   UNION ALL SELECT 'vidarbha_crop_advisories', count(*) FILTER (WHERE is_active), count(*) FROM public.vidarbha_crop_advisories
   UNION ALL SELECT 'preventive_service_packages', count(*) FILTER (WHERE is_active), count(*) FROM public.preventive_service_packages
   UNION ALL SELECT 'checklist_templates', count(*) FILTER (WHERE is_active), count(*) FROM public.checklist_templates;
   ```
   - Assert every `active_cnt = 0` (`total_cnt = 0`).

### 3.2 Non-Destructive Staging Functional Smoke Checks + `reset_demo_data()` Cleanup
Execute strictly against Staging demo personas (`*.staging@terrabyte.app`) and restore Staging cleanly afterward via `reset_demo_data()`:
1. **M1 Hours & Decline (`Option A` & `#37`):** Log integer reading on Balasaheb/Staging demo tractor -> submit downward correction -> reject unauthorized admin routine `record_equipment_hours` -> verify `'REQUESTED'` pre-acceptance lock (`decline_repair_request()` preserves `declined_by` & `'REQUESTED'`).
2. **M2 Preventive Evaluation & External Logs:** Run `evaluate_equipment_maintenance_alerts()` (`0` Day-1 unverified alert floods) + `get_equipment_vidarbha_advisories()` + chronological `record_external_maintenance()` (`HISTORICAL_CONFLICT_RETAINED` on back-dated log).
3. **M3 Package Booking & Spoofing Guard:** Direct `INSERT` spoofing `request_type = 'PREVENTIVE'` rejected (`42501` / trigger guard); standard `'BREAKDOWN'` insert succeeds; `book_preventive_service_package()` rejects missing/inactive package cleanly.
4. **M4 Checklist RPCs & Completion Gate:** Assign & accept demo ticket -> `add_custom_checklist_item()` (`CONFLICT_VERSION` check on stale version) -> `complete_repair()` rejects incomplete mandatory item (`CHECKLIST_INCOMPLETE`) -> passes once resolved -> generates `service_history` (`INV-*`).
5. **M5 Offline Sync & 90-Day Pruning:** Call `replay_offline_checklist_item()` / `replay_offline_repair_note()` (`APPLIED` -> retry `DUPLICATE_NOOP` -> internal note hidden from farmer RLS) -> `prune_old_offline_mutation_receipts(90)` callable strictly by admin.
6. **Phase 13/14 Catch-Up Invariants (if Batch A applied) + Teardown Hygiene:**
   - Verify `repair_facilities`, `facility_memberships`, `facility_bay_reservations`, `repair_assignment_history`, `verify_technician_kyc` (`BLK-B04` audit), and `reset_demo_data()` restores clean Staging demo baseline with zero residual test rows.

### 3.3 Application Build, Drift Masks & Gate S1 Readiness
- **`tests/*.test.mjs` Full Suite (`512 / 512` across `31` suites):** Add permanent `TEST-15-06` assertions (static schema parity, `PHASE15` migration checksum lock, Stage/Prod separation, `facility-capacity.ts` mask tightening if approved under `M6-D2`, and Gate S1 `PrototypeStatusCard` verification).
- **Local Verification:** `eslint` (`0` errors on touched files), `tsc --noEmit` (`0` new errors), `npm run build:staging` & `npm run build:production`, plus full disposable PG17 `npm test` (`0` fail, `0` skip across Topologies A, B, C2, and Staging Drift-Clone D).
- **Drift-Mask Review ([`facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts#L78-L128), [`facilities.ts`](../../../src/lib/services/facilities.ts#L47-L94), [`technicians.ts`](../../../src/lib/services/technicians.ts#L76-L111), [`reviews.ts`](../../../src/lib/services/reviews.ts#L84-L99)):** Audited cleanly against Staging RPC availability post-push (see Open Decision `M6-D2`).

---

## 4. Phased Task Breakdown (Tasks 1–4) & Open Decisions (`M6-D1` to `M6-D3`)

### 4.1 Task Breakdown (Executed Only After Project Owner Approval)
- **Task 1 — Read-Only Staging Ledger, `BLK-B04` Audit, Local Drift-Clone D Test & Backup Plan (Safe Read-Only Prep):**
  - Run read-only SQL/CLI inspection against `ubqgvhcfmrvnmrbllcom` (`schema_migrations`, `auth.users` triggers & `BLK-B04`, `pg_tables`/`pg_proc` ownership, staging demo emails, baseline row counts).
  - Verify Statement-0 compatibility across `#40`–`#54` against Staging's exact roles on disposable local PG17 Topology D (`#01..#39 -> #40..#54`) & Topologies A/B/C2.
  - Capture verified restorable local `pg_dump` backup of Staging (`backup_staging_pre_m6.sql`) and author the Stage-to-Phase-17 Production Cutover Package Manifest (explicitly excluding `20261106153000` verbatim).
- **Task 2 — Authorized Single Cumulative Staging DB Push (`ADR-009`) & Post-Push Catalog Parity Verification:**
  - Push pending migrations cleanly (`ubqgvhcfmrvnmrbllcom` strictly; never `hwdrypkvszwrcraujctw`) -> `NOTIFY pgrst, 'reload schema'`.
  - Verify `33 / 33` RLS public tables, `#03` ACL overrides, `OWNER TO postgres` + `search_path = ''` routines, `BLK-B04` Phase 13 routine ownership, and `ADR-010` (`0` active rule/advisory/package/template rows).
- **Task 3 — Permanent `TEST-15-06`, Optional Drift-Mask / Copy Updates (`M6-D2`/`M6-D3`), Non-Destructive Staging Smoke Checks & Full Verification Gate:**
  - Author permanent `tests/phase-15-m6-reconciliation.test.mjs` (`TEST-15-06`).
  - Execute non-destructive Staging smoke checks (including `reset_demo_data()` cleanup) across Phase 13/14/15 RPCs & `build:staging` preview readiness.
  - Run `eslint`, `tsc --noEmit`, `build:staging`, `build:production`, and full PG17 `npm test` (`0` fail, `0` skip) across Topologies A, B, and C2 (plus disposable container teardown proof).
- **Task 4 — Phase 15 Closure Artifacts & `.planning/` Sync (Gated on 100% Task 3 Pass):**
  - Author `docs/audits/phase-15/PHASE15_M6_IMPLEMENTATION_REPORT.md` and `docs/audits/phase-15/PHASE15_FINAL_CLOSURE_AUDIT.md` (including Phase 17 Production cutover readiness package & Gate S1 handoff checklist).
  - Sync `.planning/{STATE,ROADMAP,TESTING,TRD,DECISIONS,PROJECT}.md` marking Phase 15 complete (`M1–M6`) and ready for Gate S1 UI inspection -> Phase 16 redesign.

---

### 4.2 Open Decisions Requiring Project Owner Sign-Off Before Execution

| Decision ID | Question | Options | Recommended |
|---|---|---|---|
| **`M6-D1`** | **`ADR-009` Staging Push Scope & Authorization (`ubqgvhcfmrvnmrbllcom`)** | **Option 1A (Recommended):** Authorize full M6 execution — Task 1 read-only live ledger + `pg_dump` backup + local Drift-Clone D verification, followed by Task 2 single cumulative push of whatever unpushed migrations Staging lacks (`#40`–`#54` if at Phase 12, or `#47`–`#54` if at Phase 14) + Gate S1 smoke verification.<br>**Option 1B:** Execute Task 1 read-only inspection + local PG17 Drift-Clone D verification *only*, pausing before mutating remote Staging (`ubqgvhcfmrvnmrbllcom`). | **Option 1A** *(enforces `ADR-009` DB-before-deploy cleanly once `pg_dump` + Statement-0 check pass)* |
| **`M6-D2`** | **`ADR-010` Inactive Catalogs & `facility-capacity.ts` Drift Mask** | **Option 2A (Recommended):** Keep `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates` at `0` active rows on Staging (`is_active = false`), AND replace the silent synthetic `4`-bay fallback inside [`facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts#L78-L128) with explicit error surfacing once Staging receives `facility_bay_reservations`.<br>**Option 2B:** Keep inactive catalogs (`0` rows) AND defer changing [`facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts#L78-L128) / [`facilities.ts`](../../../src/lib/services/facilities.ts#L47-L94) drift fallbacks to Gate S1 / Phase 16. | **Option 2A** *(eliminates fake 4-bay capacity masking after DB reconciliation)* |
| **`M6-D3`** | **`PrototypeStatusCard` Copy at Gate S1 / M6 Closure** | **Option 3A (Recommended):** Keep [`PrototypeStatusCard`](../../../src/components/prototype-status-card.tsx#L87) copy `"Verified preventive rule & package catalog + technician offline sync (staging)"` (`60%`) unchanged through M6 & Gate S1 (reserving UI progress copy redesign cleanly for Phase 16).<br>**Option 3B:** Update [`PrototypeStatusCard`](../../../src/components/prototype-status-card.tsx#L87) copy to note Gate S1 staging reconciliation and update `TEST-15-03G` / `TEST-15-05E` accordingly. | **Option 3A** *(preserves clean Phase 15 -> Gate S1 -> Phase 16 scope boundary)* |
