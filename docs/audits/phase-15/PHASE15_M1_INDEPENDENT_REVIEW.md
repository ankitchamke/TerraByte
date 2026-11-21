# TerraByte — Phase 15 Milestone M1 Independent Review Report

> [!CAUTION]
> **INDEPENDENT AUDIT VERDICT: BLOCKED (DO NOT SIGN OFF M1 OR PROCEED TO M2 UNTIL RESOLVED)**  
> Phase 15 Milestone M1 passes **`443 / 443`** automated tests strictly when migrations `#01–#47` execute as role `postgres` (the synthetic replay mode used during M1 self-verification). However, replaying the identical `#01–#47` sequence as `supabase_admin` (matching standard Supabase CLI `supabase db reset` and hosted Supabase migration ownership) produces **`15` test failures across `26` suites (`407 / 422`), `SQLSTATE 42501: permission denied for table equipment` across all M1/Phase 14 equipment-mutating RPCs, and an infinite hang in [`tests/phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L555-L577)**. Combined with a deterministic `23503` crash in [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2599-L2757) for any facility owner and unclosed pre-acceptance / direct `repair_requests.status` bypass paths, M1 is **not ready for sign-off**.

| Audit Metadata | Verified Evidence |
| :--- | :--- |
| **Audit Scope** | Uncommitted Phase 15 M1 diff atop commit `034c377` (`23` modified + `6` untracked paths) on branch `phase-15` |
| **Authoritative Spec** | [`PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) (`D1–D10`, Option A, `#36`/`#37`, `B1–B4`, `Gaps 5–9`), [`PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md) |
| **Reviewed Deliverables** | [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md), [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md), [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`3,043` lines), M1 TypeScript/React/i18n/test changes |
| **PG17 Review Harness** | Disposable isolated container `terrabyte_phase15_m1_review` (`127.0.0.1:54433`, PG17.6): `postgres` (`supabase_admin`-replayed `#01..#47`), `clean_pg` (`postgres`-replayed `#01..#47`), and `upgrade_m1` (`#01..#46` + `seed.sql` + operational fixtures -> `#47`) — **destroyed after review (`docker rm -fv`)** |
| **Environment Safety** | `terrabyte_phase14_m1_test` (`54332`, `Exited`), `supabase_*_ubqgvhcfmrvnmrbllcom` (`54421`/`54422`), remote Staging (`ubqgvhcfmrvnmrbllcom`), remote Production (`hwdrypkvszwrcraujctw`), and [`scratch/phase-15/`](file:///d:/Projects/TerraByte/scratch/phase-15) untouched; **zero** codebase edits or Git mutations performed |

---

## 1. Executive Summary & Prioritized Findings Matrix

During independent verification of Phase 15 M1, static checks, builds, trilingual parity, three isolated PostgreSQL 17 topologies, `46->47` catalog parity diffs, and eight targeted SQL/RPC/RLS exploit probes (`Groups A–H`) were executed directly. Notice that **zero M2–M6 schema objects leaked** into M1, the **three-layer `terrabyte.equipment_op` architecture (`B2`/`BLK-B02`)** holds firmly against spoofed GUCs and confused-deputy calls *when table ownership matches*, and **Option A / Strategy B** auth controls function cleanly under unit assertions. Nevertheless, three release blockers (`1 Critical`, `2 High`) and four real `Medium` defects block sign-off:

| ID | Severity | Classification | Target Object / Surface | Root Cause Summary |
| :---: | :---: | :---: | :--- | :--- |
| **[`M1-CRIT-01`](#m1-crit-01)** | **CRITICAL** | **Real Defect** | [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L625-L635) (`OWNER TO postgres` RPCs vs `supabase_admin` table owner) | M1 revokes `UPDATE`/`DELETE` on `equipment` from `service_role` and rebinds `16` RPCs/triggers to `OWNER TO postgres` without ensuring `tableowner = 'postgres'` on pre-existing `public.*` tables/sequences; breaks every M1 & Phase 14 write (`42501`) on `supabase_admin`-owned baselines (Supabase CLI / hosted). |
| **[`M1-HIGH-01`](#m1-high-01)** | **HIGH** | **Real Defect** | [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2667-L2702) vs [`guard_owner_membership_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L238-L246) | Anonymization branch unconditionally executes `DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id` even when a facility row still exists, reliably crashing with `SQLSTATE 23503: CANNOT_DELETE_FACILITY_OWNER` (`E2` verified) and violating Exit Criterion `B4`. |
| **[`M1-HIGH-02`](#m1-high-02)** | **HIGH** | **Architecture / Security Gap** | Pre-acceptance `'REQUESTED'` lock & direct `repair_requests` column DAC across sibling RPCs/tables | M1 locks hours, `repair_notes`, `repair_timeline`, and checklists in `'REQUESTED'`, yet an assigned tech on a `'REQUESTED'` repair can still invoke [`create_quote_atomic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632), direct `INSERT INTO public.quotes`, [`request_service_centre_part()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395), [`record_load_test_signoff()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1579-L1640), [`claim_repair_visual_diagnostic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L16-L88) (plus live UI card), AND direct `UPDATE repair_requests SET status = 'COMPLETED'` via `authenticated` column grants bypassing `service_history` and leaving `equipment.status` stuck at `'In Repair'`. |
| **[`M1-MED-01`](#m1-med-01)** | **MEDIUM** | **Real Defect** | [`decline_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2544-L2547) & M1 RPC `service_role` grant parity | When `admin` / `service_centre` calls `decline_repair_request()`, it appends `v_caller_id` (admin UUID) to `declined_by[]` instead of `v_rep.technician_id` (and skips `v_rep.technician_id IS NOT NULL`), failing to exclude the declining technician (`C2`). Also omits `service_role` execute grant on `4` lifecycle RPCs. |
| **[`M1-MED-02`](#m1-med-02)** | **MEDIUM** | **Real Defect** | [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2901-L2985) & [`seed.sql`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L161) drift | `reset_demo_data()` omits cleanup of broadcast `/admin` hour-correction notifications (`recipient_user_id IS NULL`) and `v_demo_tech_id`/`v_demo_admin_id` non-repair notifications (`14` notifications survived double resets in `Group F`), and resets canonical IDs `'0010-...0001..03'` by `v_demo_eq_ids` rather than ID list before inserting `'DEMO_SEED'` logs. Pre-existing `seed.sql` drift (`e2`/`e3` & line `532`) remains unaddressed. |
| **[`M1-MED-03`](#m1-med-03)** | **MEDIUM** | **Real Defect** | [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2717-L2724) hard-delete branch | Deletes audit rows by `submitted_by = v_profile.id` / `requested_by = v_profile.id` / `reviewed_by = v_profile.id` rather than scoping `DELETE` strictly to `equipment_id IN (owned_eq)` and nullifying actor columns elsewhere, contradicting append-only ledger & `ON DELETE SET NULL` semantics. |
| **[`M1-MED-04`](#m1-med-04)** | **MEDIUM** | **Doc Accuracy** | [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md#L12) & [`Checklist`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L30-L57) | Report omits `supabase_admin` replay failures, misstates `handle_new_user()` grants (`service_role` omitted in text at `#L65`), calls `$id.tsx` inline Card `"LogHoursDialog"`/`"modal"`, checklist asks M1 testers to verify M4 checklists (`#L45`), and omits client-side [`rejectCancellation()`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L686-L735). |
| **[`M1-LOW-01`](#m1-low-01)** | **LOW** | **Code Hygiene / i18n** | Dead function, error swallowing, hardcoded UI English | Unused split-write [`createServiceHistoryFromRepair()`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts#L69), `.catch(() => [])` hiding load failures, and hardcoded English toasts/labels across M1 components (`phase15.ts` itself has 100% EN/HI/MR parity). |

---

## 2. Independent Verification & Execution Matrix

### 2.1 Static TypeScript, ESLint & Full-Stack Build Checks

| Command | Exit | Duration | Exact Measured Output | Assessment |
| :--- | :---: | :---: | :--- | :--- |
| `npx tsc --noEmit` | **2** | `16,652 ms` | Pre-existing repo TS errors in untouched hunks (including [`repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L422) & `technicians.ts:232`); **0 new TS errors** in M1 hunks | Acceptable (debt inherited; M1 clean) |
| `npm run lint` | **1** | — | **`2,113` repo-wide problems** (`2,094` errors, `19` warnings) outside M1 baseline | Pre-existing baseline noise |
| `npx eslint` (`12` core M1 files) | **0** | — | **`0` errors, `1` warning** (`react-hooks` / fast-refresh warning in [`src/lib/i18n/index.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/index.tsx#L117)) | **PASS** *(report `§5.4` omitted the `1` warning)* |
| `npm run build:production` | **0** | `13,273 ms` | Client + SSR + Nitro `vercel` preset bundled cleanly | **PASS** |
| `npm run build:staging` | **0** | `11,502 ms` | Client + SSR + Nitro `vercel` preset bundled cleanly | **PASS** |

### 2.2 Disposable Local PG17 Test Matrix (`127.0.0.1:54433`)

Three separate databases were instantiated inside isolated container `terrabyte_phase15_m1_review` (removed cleanly at audit end):

1. **`postgres` DB — Standard Supabase CLI Replay Order (`#01–#47` applied as `supabase_admin` superuser)**:
   - Command (`node --test` across individual non-hanging `26` suites): **`EXIT 1` — `407 / 422 PASS, 15 FAIL`** (`2` failures in `phase-14-live-postgres.test.mjs`, `9` in `phase-14-m4-dropoff-lifecycle.test.mjs`, `4` in [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs)).
   - Full `npm test` execution **hangs indefinitely** at [`tests/phase-14-m3-live-db.test.mjs#L555-L577`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L555-L577) because [`fn_sync_equipment_immobility()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L846-L898) (`OWNER TO postgres`) throws unhandled `SQLSTATE 42501: permission denied for table equipment`, aborting before `await client.end()` executes and leaking an open TCP socket.
2. **`clean_pg` DB — Synthetic `postgres`-Owned Replay (`#01–#47` applied as non-superuser `postgres`)**:
   - Command: `$env:TEST_DATABASE_URL='postgresql://supabase_admin:postgres@localhost:54433/clean_pg'; npm test`
   - Result: **`EXIT 0` — `443 / 443 PASS` (`5,152.55 ms`, all `27` suites)**.
   - Dynamic PG17 Catalog Audit on `clean_pg`:
     - **`25 / 25`** `public.*` tables have `rowsecurity = t` (`76` active RLS policies total).
     - **`129`** routines in schema `public`/`app_security`: `32` `SECURITY DEFINER` (`15` pinned with `proconfig = ['search_path=""']`; `17` pre-existing Phase 9/11 functions still use legacy `search_path=public, pg_temp` or `NULL`, outside M1 diff).
     - `#03` `pg_default_acl` (`9` entries including `{anon=arwd, authenticated=arwd, service_role=arwd}`) explicitly overridden on M1 tables: `equipment_hour_logs` & `equipment_hour_corrections` `relacl = {postgres=arwdDxtm/postgres,authenticated=r/postgres}`; `equipment` `relacl = {postgres=arwdDxtm/postgres,authenticated=ar/postgres,service_role=ar/postgres}`.
3. **`upgrade_m1` DB — Stateful Upgrade Path (`#01–#46` as `postgres` + `seed.sql` + pre-M1 operational rows -> `#47`)**:
   - Seed note: Pre-existing `seed.sql` fails cleanly on its known pre-existing line `532` conflict target (`ON CONFLICT (part_number)` vs `(service_centre_id, part_number)`), leaving seeded farmer/equipment/repair fixtures (`e1–e5`, `TB-8841`, `TB-8902`) populated prior to applying `#47` and running `npm test`.
   - **`clean_pg` vs `upgrade_m1` Schema Parity Diff**: **`0` differences across all `10` catalog dimensions** (`25` tables, `336` columns, `179` constraints, `96` indexes, `26` triggers, `129` routines, `25` RLS flags, `76` policies, `25` table ACLs, `3,447` column ACL entries).
   - Command: `$env:TEST_DATABASE_URL='postgresql://supabase_admin:postgres@localhost:54433/upgrade_m1'; npm test` -> **`EXIT 0` — `443 / 443 PASS` (`4,180.41 ms`)**.

### 2.3 Empirical Exploit & Invariant Probe Matrix (`Groups A–H`, `clean_pg`)

Independent SQL/plpgsql verification suites (`Groups A–H`) ran live against `clean_pg` in isolated transactions using genuine role impersonation (`SET LOCAL ROLE authenticated` / `service_role` / `anon` with `request.jwt.claims`):

| Group | Probe Area & Specific Scenarios Tested | Observed Result |
| :---: | :--- | :--- |
| **A** | **Equipment Guard `(a)–(g)` & DAC**: Direct farmer `UPDATE` on `status`/`operating_hours`; client `SET LOCAL terrabyte.equipment_op = 'hour_log'`; raw `service_role` `UPDATE`/`DELETE`; spoofed initial `INSERT (status='In Repair', is_immobile=true)`; same-TX post-RPC write; farmer allowed `UPDATE (photo_url, primary_crop)` | **PASS (`42501`)** on all attack vectors; allowed farmer profile update & RPC-scoped transitions **PASS** |
| **B** | **Pre-Acceptance `'REQUESTED'` Lock Across All Sibling Surfaces**: On `'REQUESTED'` assigned repair (`T1` verified): `B1` `record_equipment_hours`, `B2` `request_equipment_hour_correction`, `B3` direct `INSERT repair_notes`, `B4` direct `INSERT repair_timeline`, vs **`B5` `create_quote_atomic()`, `B5b` direct `INSERT quotes`, `B6` `request_service_centre_part()`, `B7` `record_load_test_signoff()`, `B8` `claim_repair_visual_diagnostic()`** | **`B1–B4` BLOCKED (`42501`)**; **`B5`, `B5b`, `B6`, `B7`, `B8` SUCCEED (`OK`)** — see [`M1-HIGH-02`](#m1-high-02) |
| **C** | **Repair Lifecycle & Direct `repair_requests` Writes**: `C1` Tech decline; **`C2` Admin decline attributing `declined_by` to admin UUID**; **`C3`/`C4` Tech direct `UPDATE repair_requests SET status = 'IN_PROGRESS' / 'COMPLETED'`**; **`C5` Farmer direct `UPDATE repair_requests SET status = 'IN_PROGRESS'`**; `C6` `complete_repair()` atomic `service_history` & equipment restore | **`C1`/`C6` PASS**; **`C2` attributes admin UUID (`M1-MED-01`)**; **`C3–C5` bypass RPCs cleanly (`M1-HIGH-02`)** |
| **D** | **Option A Custody vs. Meter & Admin Governance**: Facility `OWNER`/`MANAGER` `record_equipment_hours` blocked (`42501`); Admin routine log blocked (`42501`); `< 15`-char admin moderation rejected (`22000`); `METER_REPLACEMENT` without 5-char `evidence_reference` rejected (`chk_meter_replacement_evidence`); valid `METER_REPLACEMENT` resets `baseline_hours` (`0`) & preserves `baseline_established_at = CURRENT_DATE`; `STALE_CORRECTION_REQUEST` auto-reject | **ALL PASS** |
| **E** | **FK Teardown (`delete_user_account()`)**: `E1` clean farmer hard-delete; **`E2` facility owner anonymize (`tOwner` owning active `repair_facilities` row)**; `E3` historical tech anonymize (non-owner); `E4` farmer w/ historical repairs anonymize; `E5` farmer w/ moderated corrections (`requested_by=NULL, reviewed_by=NULL`) passing CHECK; `E6` active repair delete block (`P0001`); `E7` admin self-delete block (`42501`) | **`E1, E3–E7` PASS**; **`E2` CRASHES WITH `23503: CANNOT_DELETE_FACILITY_OWNER` (`M1-HIGH-01`)** |
| **F** | **Demo Reset & Data Preservation (`reset_demo_data()`)**: Double consecutive reset; non-demo farmer equipment/logs/notifications preservation vs residual rows | Non-demo hours preserved; **`14` notifications (incl. `/admin` hour-correction notices) leaked + `3` `'DEMO_SEED'` rows duplicated (`M1-MED-02`)** |
| **G** | **Strategy B Pre-Provisioned Admin Stub Linking**: Controlled non-truncated DB test inserting unlinked admin stub (`00000000-...0002` + `profile_auth_secrets`) then firing `on_auth_user_created` via `supabase_auth_admin` | **PASS** — links stub cleanly and preserves `role = 'admin'` *(earlier `upgrade_m1` `f6954bff-...` anomaly confirmed as `npm test` truncation ordering artifact)* |
| **H** | **Schema ACLs & `profiles.email` Column DAC**: Query `information_schema.column_privileges` on `public.profiles` for `authenticated`/`anon` under legacy `USING (true)` SELECT policy | **PASS (`SAFE`)** — `authenticated` SELECT restricted to `(id, role, full_name, phone, village, created_at, updated_at)`; `email`, `auth_user_id`, `clerk_user_id`, `demo_code` are `service_role`-only |

---

## 3. Detailed Findings Register

### Critical Findings

#### <a id="m1-crit-01"></a>M1-CRIT-01 — Table-Owner (`supabase_admin`) vs. Function-Owner (`postgres`) Mismatch Breaks `#47` Across Standard Supabase CLI / Hosted Baselines
- **Classification:** Real Defect (Release Blocker)
- **Locations:** [`20261110000000_phase15_m1_hours_lifecycle_auth.sql#L625-L635`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L625-L635), [`L189`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L189), [`L271`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L271), [`L807-L898`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L807-L898), [`L1105-L2591`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1105-L2591), [`L2755`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2755), [`L3041`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3041)
- **Root Cause:**  
  1. In standard Supabase CLI (`supabase db reset` / `supabase start`) and hosted environments, migrations `#01–#46` execute as `supabase_admin` (`rolsuper = true`), leaving every pre-M1 `public.*` table and sequence owned by `supabase_admin`. Meanwhile `postgres` in Supabase PG17 is a **non-superuser** (`rolsuper = false`, `CREATEROLE, CREATEDB, BYPASSRLS`, member of `service_role`/`authenticated`/`anon`).  
  2. Before `#47`, `postgres`-owned functions could update `public.equipment` only because `#03` ([`20260930000003_grant_permissions.sql#L12`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000003_grant_permissions.sql#L12)) granted `ALL` on tables to `service_role`/`authenticated`, which `postgres` inherits.  
  3. `#47` revokes `UPDATE`/`DELETE` on `public.equipment` from `service_role` and `authenticated` (leaving only `UPDATE (photo_url, primary_crop, updated_at) TO authenticated`) AND executes `ALTER FUNCTION ... OWNER TO postgres` on all `16` M1 `SECURITY DEFINER` RPCs/triggers — **without transferring ownership of `public.equipment` (or baseline `public.*` objects) to `postgres`**.
- **Reproduction Evidence:**  
  On the `supabase_admin`-replayed `postgres` database (`127.0.0.1:54433`), invoking `record_equipment_hours()`, `create_breakdown_repair_request()`, `submit_workshop_dropoff_repair()`, `complete_repair()`, `cancel_repair_request()`, `approve_repair_cancellation()`, `delete_user_account()`, or inserting an immobile repair firing `fn_sync_equipment_immobility()` raises **`SQLSTATE 42501: permission denied for table equipment`**. Running the test suite produces **`15` failures** across `26` suites and an **infinite hang** in [`tests/phase-14-m3-live-db.test.mjs#L555-L577`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L555-L577) (`Valid [INSERT]: Immobile Doorstep submission`).
- **Required Remediation:**  
  Ensure `#47` executes idempotent ownership alignment inside an exception-safe / privilege-checked block (transferring `public.equipment` — and consistently normalizing baseline M1-touched `public.*` tables/sequences created in `#01–#46` such as `repair_requests`, `service_history`, `repair_timeline`, `notifications`, `facility_bay_reservations`, etc. — `OWNER TO postgres` when executed by a superuser/`supabase_admin`), AND retain the strict `REVOKE` of `service_role`/`authenticated`/`anon`/`PUBLIC` privileges on `public.equipment`.  
- **Retest Criteria:** Replay `#01–#47` strictly as **`supabase_admin`** (both clean empty DB AND existing `#01–#46 -> #47` `supabase_admin` DB); confirm **`443 / 443 PASS`** with zero `42501` errors and zero hangs under `npm test` alongside the existing `postgres`-replayed DBs.

---

### High Findings

#### <a id="m1-high-01"></a>M1-HIGH-01 — `delete_user_account()` Crashes (`23503: CANNOT_DELETE_FACILITY_OWNER`) for Any Facility Owner
- **Classification:** Real Defect (`M1 Exit Criteria B4` Failure)
- **Locations:** [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2667-L2702), [`guard_owner_membership_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L238-L246), [`PHASE15_IMPLEMENTATION_PLAN.md#L762`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md#L762)
- **Root Cause:**  
  Inside [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2667-L2668), owning a facility (`repair_facilities.owner_profile_id = v_profile.id`) correctly routes execution into the `IF v_has_restrictive_dependencies THEN` anonymization branch (`L2685`). However, line `L2701` unconditionally runs:
  ```sql
  DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id;
  ```
  Phase 13's `BEFORE DELETE` trigger `guard_owner_membership_mutation()` ([`20261106160000#L239-L244`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L239-L244)) aborts whenever `OLD.role = 'OWNER'` and the parent `repair_facilities` row still exists, raising `SQLSTATE 23503: CANNOT_DELETE_FACILITY_OWNER`. Notice the hard-delete branch (`L2732`) does the same (unreachable for facility owners only because `L2667` routes them into anonymization).
- **Reproduction Evidence:**  
  Live PG17 Probe **`E2_delete_facility_owner_tOwner`** failed deterministically: `SQLSTATE=23503 MSG=CANNOT_DELETE_FACILITY_OWNER: Facility owner membership cannot be deleted while facility exists. Transfer ownership first.`
- **Required Remediation:**  
  Decide explicitly whether facility-owner self-deletion must:  
  1. **Block with a clear business error** (e.g., `P0001: Transfer or deactivate owned repair facility before deleting account`, or when active facility exists / non-owner members exist), OR  
  2. **Preserve the `OWNER` membership row** (or deactivate non-`OWNER` memberships + mark facility `is_active = false, drop_off_approved = false` while anonymizing the `profiles` / `technician_profiles` record and leaving `facility_memberships` with `role = 'OWNER'` or transferring/archiving per Phase 13 invariant). Deleting an `'OWNER'` membership while an active facility exists contradicts Phase 13 Invariant B.
- **Retest Criteria:** Add automated test coverage inside [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) deleting/anonymizing an active Facility `OWNER` (with verified `repair_facilities` row and `OWNER` membership) and assert deterministic outcome with `0` uncaught `23503` errors.

#### <a id="m1-high-02"></a>M1-HIGH-02 — Unclosed Sibling Pre-Acceptance `'REQUESTED'` Write Paths & Direct `repair_requests.status` / `quotes` PostgREST Bypasses
- **Classification:** Architecture / Security Gap (Incomplete Enforcement Outside Hour Logs & Notes)
- **Locations:** [`create_quote_atomic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632), [`Technicians can create quotes` policy](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L567-L582), [`request_service_centre_part()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395), [`record_load_test_signoff()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1606-L1630), [`claim_repair_visual_diagnostic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L78-L87), [`VisualDefectDiagnosticViewer`](file:///d:/Projects/TerraByte/src/components/diagnostics/visual-defect-diagnostic-viewer.tsx#L125-L366), [`technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L807-L817), [`20261006110000_phase7_3_technician_decline_rls.sql#L8-L46`](file:///d:/Projects/TerraByte/supabase/migrations/20261006110000_phase7_3_technician_decline_rls.sql#L8-L46)
- **Root Cause & Nuance:**  
  Plan `§18.1` (`#36`) explicitly locked operating-hour readings, repair notes, and checklists in `'REQUESTED'` status, which M1 accurately closed (`B1–B4`). However, because Plan `§18` + `B1` moved lifecycle completion, decline, and drop-off/cancellation into server RPCs while leaving legacy `UPDATE` grants on `repair_requests` (and legacy RPC state checks) intact, two related gaps remain wide open against an authenticated attacker (`clean_pg` `Group B & C` empirically verified):
  1. **Assigned `'REQUESTED'` Tech Sibling RPCs/Policies Not Gated:**  
     - `B5` [`create_quote_atomic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632) explicitly permits `v_repair.status IN ('ACCEPTED', 'REQUESTED', ...)` -> **SUCCEEDS** on `'REQUESTED'` ticket and transitions it directly to `'QUOTE_PENDING'` without acceptance!  
     - `B5b` direct `INSERT INTO public.quotes` ([`20261109000000#L578`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql#L578)) only excludes `('COMPLETED','CANCELLED','CANCELLATION_REQUESTED')`, allowing direct quote creation while `'REQUESTED'`.  
     - `B6` [`request_service_centre_part()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395) only rejects `('COMPLETED','CANCELLED')` — succeeds on `'REQUESTED'` and `'CANCELLATION_REQUESTED'`.  
     - `B7` [`record_load_test_signoff()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1607) only rejects `'COMPLETED'` — succeeds on `'REQUESTED'`.  
     - `B8` [`claim_repair_visual_diagnostic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L78-L87) only checks `technician_id = v_caller_profile_id` — succeeds on `'REQUESTED'`, AND [`technician/job/$id.tsx#L807-L817`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L807-L817) renders the interactive `<VisualDefectDiagnosticViewer isAssignedTechnician={r.technician_id === profile?.id} />` (exposing Run/Force Rescan action buttons) even while `r.status === 'REQUESTED'`.
  2. **Direct PostgREST `UPDATE public.repair_requests` Bypasses Complete Server Lifecycle (`C3–C5`):**  
     Because `repair_requests` still grants `authenticated` column `UPDATE` on `(status, status_since, declined_by, completion_details, is_testing, parts_hold, cancellation_*, ...)` and legacy RLS ([`20261006110000#L8-L46`](file:///d:/Projects/TerraByte/supabase/migrations/20261006110000_phase7_3_technician_decline_rls.sql#L8-L46)) allows any update with `technician_id = current_profile_id()` (or farmer update policy on `farmer_id = current_profile_id()`):
     - An assigned tech (`C3`/`C4`) can directly `UPDATE public.repair_requests SET status = 'IN_PROGRESS'` or `SET status = 'COMPLETED'` (skipping quote approval, load testing, `complete_repair()`, AND `service_history` creation -> `0` rows in `service_history`, leaving `equipment.status = 'In Repair'` permanently desynchronized).  
     - An owning farmer (`C5`) can directly `UPDATE public.repair_requests SET status = 'IN_PROGRESS'`.
- **Required Remediation (Gate Decision Before M2):**  
  1. Tighten `create_quote_atomic()`, `Quotes` `INSERT` policy, `request_service_centre_part()`, `record_load_test_signoff()`, and `claim_repair_visual_diagnostic()` + `<VisualDefectDiagnosticViewer>` UI to enforce accepted active status (`NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`, with `load_test_signoff` gated appropriately post-quote). *(Coordinate carefully with existing [`tests/phase-9*`](file:///d:/Projects/TerraByte/tests) / `parts-desk` / `phase-13` tests if any intentionally quote from `REQUESTED` — verify test suite compatibility rather than editing tests.)*  
  2. Audit remaining direct `repair_requests.UPDATE` paths (`acceptRepairRequest`, `startRepair`, `waitForParts`, `requestCancellation`, `rejectCancellation`, `quote` response transitions) so `repair_requests.status`, `declined_by`, `is_testing`, `parts_hold`, and `completion_details` can be DAC-revoked from `authenticated` / migrated to server RPCs cleanly without orphaned `equipment.status = 'In Repair'`.

---

### Medium Findings

#### <a id="m1-med-01"></a>M1-MED-01 — `decline_repair_request()` Records Caller UUID (Admin) Instead of `v_rep.technician_id` in `declined_by`, and Misses `service_role` Parity Grants
- **Classification:** Real Defect
- **Locations:** [`decline_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2539-L2547), [`L2201`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2201), [`L2356`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2356), [`L2487`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2487), [`L2593`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2593), [`repair-requests.ts#L1118-L1132`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L1118-L1132)
- **Root Cause:**  
  1. [`decline_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2544-L2547) appends `v_caller_id` instead of `v_rep.technician_id` to `declined_by`:
     ```sql
     v_new_declined_by := CASE
       WHEN v_caller_id = ANY(COALESCE(v_rep.declined_by, '{}'::UUID[])) ...
       ELSE pg_catalog.array_append(COALESCE(v_rep.declined_by, '{}'::UUID[]), v_caller_id)
     END;
     ```
     When an `admin` / `service_centre` invokes `decline_repair_request()` on behalf of an assigned technician, `declined_by` records the **admin's UUID** (confirmed in `Group C2`), failing to record the declined technician in `declined_by` and also permitting an unassigned (`v_rep.technician_id IS NULL`) `'REQUESTED'` ticket to be "declined" by admin without an assigned technician.  
  2. Unlike `submit_workshop_dropoff_repair`, `delete_user_account`, and `reset_demo_data`, the four new RPCs (`complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`) and `create_breakdown_repair_request` omit `GRANT EXECUTE ... TO service_role` (note: harmless while no server worker calls them, inconsistent with M1 peers if E2E/server harnesses invoke RPCs under `service_role`).
- **Required Remediation:**  
  In `decline_repair_request()`, require `v_rep.technician_id IS NOT NULL` (matching client check context and meaningful decline semantics), append `v_rep.technician_id` to `declined_by` (matching `tb-store.ts:751` behavior), and explicitly decide `service_role` execute grant consistency across M1 RPCs.

#### <a id="m1-med-02"></a>M1-MED-02 — `reset_demo_data()` Leaks Broadcast `/admin` & Demo Staff Notifications (`seed.sql` Drift Carried Forward)
- **Classification:** Real Defect
- **Locations:** [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2834-L2913), [`L2979-L2985`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2979-L2985), [`supabase/seed.sql#L139-L161, L532`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L161)
- **Root Cause:**  
  1. [`request_equipment_hour_correction()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1209) inserts admin broadcast notifications with `recipient_role = 'admin', recipient_user_id = NULL, link_target = '/admin'`. [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2901-L2913) only deletes `WHERE recipient_user_id = v_demo_farmer_id OR link_target LIKE '%<demo_repair_id>%'`, leaving broadcast `/admin` hour-correction notices and `v_demo_tech_id` / `v_demo_admin_id` non-repair-linked notifications orphaned across resets (live `Group F` observed **`14` surviving notifications** on `upgrade_m1` after two consecutive resets).  
  2. Minor ledger-scope asymmetry: lines [`L2835-L2841`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2835-L2841) clear `equipment_hour_logs` / `equipment_hour_corrections` by `v_demo_eq_ids` (`WHERE farmer_id = v_demo_farmer_id`), whereas [`L2951-L2984`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2951-L2984) re-claim canonical IDs `'0010-...0001..03'` via `ON CONFLICT (id) DO UPDATE` and append `'DEMO_SEED'` rows (`1240`, `3120`, `890`). Prior rows on `'0010-...0001..03'` are cleaned cleanly only when already owned by `v_demo_farmer_id`.  
  3. **Pre-existing `seed.sql` drift carried forward**: [`supabase/seed.sql`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L161) seeds `e2 = Harvester Kubota DC-68G (680h)` and `e3 = Pump Kirloskar KDS 5HP (2210h)`, whereas [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2957-L2958) overwrites `e2 = Power Tiller VST Shakti 130 DI (3120h)` and `e3 = Harvester John Deere W70 (890h)`, and [`seed.sql#L532`](file:///d:/Projects/TerraByte/supabase/seed.sql#L532) still uses invalid `ON CONFLICT (part_number)`.
- **Required Remediation:**  
  Scope `notifications` deletion inside `reset_demo_data()` to clean demo technician/admin `recipient_user_id` notifications AND demo-related `/admin` correction notices (`notification_text` matching reset equipment models/requests) without wiping non-demo admin/farmer notices. Align `seed.sql` (`e2`/`e3` & `ON CONFLICT (service_centre_id, part_number)`) in a clean forward/seed pass if local `supabase db reset` relies on it.

#### <a id="m1-med-03"></a>M1-MED-03 — `delete_user_account()` Hard-Delete Branch Deletes Audit Rows by Actor IDs Instead of Scoped Equipment Only
- **Classification:** Real Defect
- **Locations:** [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2717-L2724)
- **Root Cause:**  
  In the hard-delete `ELSE` branch (`L2717-L2724`), `delete_user_account()` runs:
  ```sql
  DELETE FROM public.equipment_hour_logs
  WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
     OR submitted_by = v_profile.id;

  DELETE FROM public.equipment_hour_corrections
  WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)
     OR requested_by = v_profile.id
     OR reviewed_by = v_profile.id;
  ```
  Although foreign keys on `submitted_by`, `requested_by`, and `reviewed_by` declare `ON DELETE SET NULL` ([`L315, L325, L393`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L315)) to preserve another owner's immutable equipment meter ledger when an external actor is deleted, `L2719` & `L2723-L2724` delete rows on *any* equipment referenced by those actor columns instead of setting them to `NULL` prior to `DELETE FROM public.profiles`. (For example, if an uninvolved technician somehow had a log/correction row without triggering `v_has_restrictive_dependencies`, deleting that technician would erase a farmer's hour history.)
- **Required Remediation:**  
  Restrict hard-delete `DELETE` strictly to `WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)`, and run `UPDATE ... SET submitted_by = NULL` / `SET requested_by = ..., reviewed_by = ...` for any cross-equipment references before deleting `public.profiles`.

#### <a id="m1-med-04"></a>M1-MED-04 — Implementation Report & Manual Testing Checklist Factual Discrepancies
- **Classification:** Documentation Inaccuracy
- **Locations:** [`PHASE15_M1_IMPLEMENTATION_REPORT.md#L12, L65, L108, L134`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md#L12) & [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L30-L57`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L30-L57)
- **Specific Discrepancies Verified Directly:**  
  1. `Report §1 (#L12)` claims `443 / 443 PASS` on both `Clean #01..#46 -> M1` and `Upgrade-Path -> M1` without noting the `postgres`-only execution caveat — standard `supabase_admin` ownership fails `15` tests across `26` suites + hangs `phase-14-m3-live-db.test.mjs`.  
  2. `Report §3.2 (#L65)` states `handle_new_user()` grants execute only to `supabase_auth_admin + postgres`, omitting `service_role` which is explicitly granted on [`#47:191`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L191).  
  3. `Report §5.4 (#L134)` claims `npx eslint` produced `0 warnings` across reviewed M1 files, whereas `src/lib/i18n/index.tsx` emits `1` warning (`react-refresh/only-export-components` at line [`#L117`](file:///d:/Projects/TerraByte/src/lib/i18n/index.tsx#L117)).  
  4. `Report §4 (#L108)` & `Checklist FARM-M1-03/04 (#L30, L33)` describe a `"LogHoursDialog"` / `"Log Operating Hours modal"` on `/farmer/equipment/$id`, whereas [`src/routes/farmer/equipment/$id.tsx#L391-L463`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L391-L463) renders an always-visible inline `<Card>` (no dialog/modal exists).  
  5. `Checklist TECH-M1-01 (#L45)` instructs manual testers to verify `'REQUESTED'` checklist failure in M1 UI, even though inspection checklists (`repair_checklist_items`) do not ship until **M4**.  
  6. `Checklist TECH-M1-05 (#L57)` covers cancellation approval but omits noting that **cancellation rejection** ([`rejectCancellation()`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L686-L735)) still performs a direct client `repair_requests.update({ status: targetStatus })`.

---

### Low Findings

#### <a id="m1-low-01"></a>M1-LOW-01 — Dead Client Function, Error Swallowing & Hardcoded English Strings in UI Routes
- **Classification:** Code Hygiene & Trilingual Completeness
- **Locations:**  
  1. **Dead split-write helper:** [`createServiceHistoryFromRepair()`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts#L69) has `0` remaining runtime callers after M1 consolidated completion into `complete_repair()` (verify test imports; deprecate/remove if unreferenced).  
  2. **Silent `.catch(() => [])` error swallowing:** [`src/routes/farmer/equipment/$id.tsx#L99-L101`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L99-L101) and [`src/components/admin/hour-governance-panel.tsx#L42-L43`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L42-L43) mask RPC/RLS query errors as empty lists (`[]`) instead of surfacing inline error feedback.  
  3. **Hardcoded English validation toasts & UI strings** bypassing `t("phase15...")` when switching HI/MR: [`$id.tsx#L156, L172, L180, L203, L213, L223, L237, L300-L301, L364, L522, L564-L595`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L172-L203), [`equipment/index.tsx#L82, L110, L125, L229, L253`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/index.tsx#L82-L125), [`hour-governance-panel.tsx#L75, L85, L90, L94, L114, L141, L178, L192, L325`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L85-L114), [`TechnicianHoursCard`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L2455-L2488), and [`farmer/index.tsx#L71-L73, L138`](file:///d:/Projects/TerraByte/src/routes/farmer/index.tsx#L71-L73). *(Note: [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts) itself passed 100% EN/HI/MR key parity and Devanagari verification.)*

---

## 4. Verified Controls, False-Positive Log & Pre-Existing Carried-Forward Debt

### 4.1 Independently Verified Working Controls (Pass Criteria Met)
- **Three-Layer `terrabyte.equipment_op` Guard & `BLK-B01` / `BLK-B02` (`postgres`-owned baseline):** [`guard_equipment_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L638-L805) runs `SECURITY INVOKER SET search_path = ''`, blocks `(a)–(g)` vectors, enforces initial `status = 'Operational'` / `is_immobile = false`, preserves `v_prev_op` across nested [`fn_sync_equipment_immobility()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L846-L898) and [`submit_workshop_dropoff_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1570-L1756) calls, revokes `UPDATE`/`DELETE` from `service_role` on `equipment`, and overrides `#03 pg_default_acl` on `equipment_hour_logs` & `equipment_hour_corrections`.
- **Canonical Lock Order (`B3`) & Multi-Repair Immobility Sync:** Verified `equipment -> repair_facilities -> repair_requests -> child tables` across M1 RPCs and short-circuited `fn_sync_equipment_immobility()` (`EXISTS` across open immobile repairs).
- **Option A Custody vs. Meter Separation & Governance:** Owning farmer vs accepted active assigned tech strictly verified; `admin` and custody-only Facility `OWNER`/`MANAGER` rejected (`42501`); stale corrections auto-rejected (`STALE_CORRECTION_REQUEST`); `METER_REPLACEMENT` enforces `>= 5`-char `evidence_reference`, re-anchors `baseline_hours` / `baseline_established_at`, and carries M2-guarded `carried_elapsed_hours`.
- **`decline_repair_request()` Audit & Assignment History Integrity:** Preserves `repair_assignment_history` (`20261109000000#L22-L26` CHECK compliance confirmed), logs `'REQUESTED'` `repair_timeline` row, sends `admin` + `farmer` notifications, and immediately triggers former-tech RLS denial (`technician_id = NULL`). *(Subject to `M1-MED-01` fix for admin caller UUID.)*
- **Gap 9 Legacy RLS Hardening (`repair_notes`, `repair_timeline`):** [`20261110000000#L909-L953`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L909-L953) closes open `WITH CHECK (true)` `INSERT` policies cleanly.
- **Zero M2–M6 Leakage:** Zero M2–M6 tables, columns (`maintenance_profile`), or offline queues/service workers exist in M1.

### 4.2 False-Positive Candidates Explicitly Audited & Cleared
1. **Strategy B Pre-Provisioned Admin Stub Linking (`Group G`):** Initial anomaly where a stub (`f6954bff-...`) appeared as `farmer` was verified as a **test-ordering artifact** after `npm test` ran `TRUNCATE ... profiles CASCADE` ([`tests/phase-15-hours-and-rls.test.mjs#L117-L140`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L117-L140)). On an untruncated DB, inserting an unlinked `'admin'` stub into `profiles` + `profile_auth_secrets` and inserting the matching user via `supabase_auth_admin` cleanly links the existing stub and preserves `role = 'admin'` (`handle_new_user()` [`#L84-L125`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L84-L125)). **Status: False Positive (Verified Working).**
2. **`public.profiles.email` Exposure Under Legacy `USING (true)` Select Policy (`Group H`):** Live inspection of `information_schema.column_privileges` confirms `authenticated` holds column `SELECT` strictly on `(id, role, full_name, phone, village, created_at, updated_at)`; `email`, `auth_user_id`, `clerk_user_id`, and `demo_code` are revoked (`service_role` only). **Status: False Positive (No PII leak via `authenticated`; legacy duplicate policy remains tracked Phase 11 debt).**

### 4.3 Pre-Existing Carried-Forward Debt (Tracked Outside M1 Fix Scope)
- [`check_table_rls()`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000005_verify_rls_helper.sql#L7-L30): Hardcoded to 10 Phase 1 tables (`proconfig = NULL`, `PUBLIC/anon` execute grant); superseded by dynamic `pg_tables`/`pg_policies` inspection across all `25` (M1) -> `32` (M5) public tables.
- **`17` Phase 9/11 `SECURITY DEFINER` Routines:** Retain legacy `search_path = public, pg_temp` or `NULL` (scheduled for forward hardening audit under `ADR-010` in Phase 17).
- **`BLK-B04` Phase 13 Ownership Mismatch:** [`guard_technician_profile_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) vs `5` `supabase_admin`-owned Phase 13 RPCs remains formally excluded from M1 per [`PHASE15_IMPLEMENTATION_PLAN.md#L505`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md#L505).
- **`release_cancelled_workshop_equipment()` Lock Order (`B3`):** Scheduled for M3 forward update alongside preventive workshop package booking ([`PHASE15_IMPLEMENTATION_PLAN.md#L420, L479`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md#L420)).

---

## 5. M1 Exit Criteria Audit ([`PHASE15_IMPLEMENTATION_PLAN.md#L650`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md#L650))

| Exit Criterion | Audit Status | Blocking Item(s) |
| :--- | :---: | :--- |
| Append-only `equipment_hour_logs`, `MIGRATION_BASELINE`, `INITIAL_REGISTRATION`, `primary_crop` | **PASS** | — |
| `B2` / `BLK-B02` 3-layer guard `(a)–(g)` + `equipment` DAC + `#03` override across all replay roles | **FAIL** | **[`M1-CRIT-01`](#m1-crit-01)** fails `supabase_admin`-owned DBs (`42501`) |
| Option A custody separation + admin moderation + `METER_REPLACEMENT` evidence | **PASS** | — |
| Approved `'REQUESTED'` lock & `decline_repair_request()` + `BLK-B01` / `B1` lifecycle RPCs | **PARTIAL / FAIL** | **[`M1-CRIT-01`](#m1-crit-01)**, **[`M1-HIGH-02`](#m1-high-02)** (sibling RPCs/direct `repair_requests.status`), **[`M1-MED-01`](#m1-med-01)** |
| `B4` full FK teardown (`delete_user_account()`) & `Gap 6` demo-scoped `reset_demo_data()` | **FAIL** | **[`M1-HIGH-01`](#m1-high-01)** (`23503`), **[`M1-MED-02`](#m1-med-02)**, **[`M1-MED-03`](#m1-med-03)** |
| Strategy B `on_auth_user_created` restoration & farmer/tech/admin regression tests | **PASS** | *(Local PG17 verified; M6 hosted SQL Editor trigger-privilege check remains tracked gate)* |
| Report, checklist, `en/hi/mr` UI completeness & dual clean/upgrade verification | **FAIL** | **[`M1-MED-04`](#m1-med-04)**, **[`M1-LOW-01`](#m1-low-01)**, `npm test` fails on `supabase_admin` replay |

---

## 6. Mandatory Go / No-Go Gates Before M1 Closure & M2 Authorization

M1 remains **BLOCKED** until all gates below pass independent re-verification:

1. **[MUST FIX — Block M1 Sign-Off] Ownership Alignment Under `supabase_admin` Baselines (`M1-CRIT-01`):** Update M1 SQL so pre-existing M1-governed `public.*` tables (`equipment`, `repair_requests`, `service_history`, `repair_timeline`, `notifications`, `facility_bay_reservations`, etc.) and sequences align `OWNER TO postgres` when migrated under `supabase_admin` / superuser, preserving full `service_role`/`authenticated`/`anon` DAC revocations on `equipment`.
2. **[MUST FIX — Block M1 Sign-Off] Facility Owner `delete_user_account()` `23503` Fix (`M1-HIGH-01`) & Audit Nullification (`M1-MED-03`):** Fix the `facility_memberships` deletion crash for facility owners (block cleanly with business rule or deactivate/preserve owner membership without triggering `CANNOT_DELETE_FACILITY_OWNER`), preserve non-owned equipment audit rows via `SET NULL`, and add an automated test in [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs).
3. **[MUST RESOLVE — Security Sign-Off Gate] Close Sibling `'REQUESTED'` & Direct `repair_requests` Bypasses (`M1-HIGH-02`):** Close `'REQUESTED'` access in [`create_quote_atomic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632), `Quotes` INSERT policy, [`request_service_centre_part()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395), [`record_load_test_signoff()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1607), and [`claim_repair_visual_diagnostic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L78) / `<VisualDefectDiagnosticViewer>` (or formally document Project Owner risk acceptance + M2/M3 remediation plan for direct `repair_requests.status` column DAC).
4. **[MUST FIX — Functionality & Hygiene] Fix `decline_repair_request()` Admin Attribution (`M1-MED-01`), `reset_demo_data()` Notification Cleanup (`M1-MED-02`), Report/Checklist Corrections (`M1-MED-04`), & Low Hygiene/i18n Items (`M1-LOW-01`).**
5. **[RE-VERIFICATION GATE] Full Clean `supabase_admin` + `postgres` + Upgrade Replay Verification:** Prove **`443+ / 443+ PASS`** across ALL three disposable PG17 modes (`supabase_admin` clean `#01..#47`, `postgres` clean `#01..#47`, and `#01..#46 -> #47` upgrade) with `0` hangs, `0` skips, clean `build:staging` + `build:production`, and `0` targeted ESLint errors/warnings.
