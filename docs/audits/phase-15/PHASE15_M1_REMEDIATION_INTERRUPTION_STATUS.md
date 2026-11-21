# TerraByte — Phase 15 Milestone M1 Remediation Interruption Current-State Audit

> [!CAUTION]
> **STRICTLY READ-ONLY AUDIT — ALL IMPLEMENTATION & REMEDIATION WORK HALTED**  
> Prepared per Project Owner stop order following quota exhaustion in the interrupted Phase 15 M1 remediation run and unverified continuation edits. This report documents the exact state of the Git working tree, per-finding remediation progress (`M1-CRIT-01` through `M1-LOW-01`), newly introduced SQL/TypeScript regressions, verification failures, unverified test/build surfaces, and container/remote safety. **Zero source, SQL, test, planning, Git, or database changes were performed during this audit.**

| Audit Metadata | Verified Evidence |
| :--- | :--- |
| **Branch & HEAD** | Branch `phase-15` at commit `034c3778fefba25164ee73c19572b6906851c969` (`034c377`) |
| **Uncommitted Working Tree** | `28` modified (`M`), `1` deleted (`D`), `14` untracked non-ignored files (`??`), `17` ignored entries (`!!`); diff stat: `29 files changed, 2181 insertions(+), 2297 deletions(-)` |
| **Authoritative Findings Register** | [`docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md) (`BLOCKED`) |
| **Migration #47 Growth** | Expanded from `3,043` lines (pre-remediation M1) to **`5,714` lines** (`221,733` bytes) — **unverified against real CLI / `postgres` replay / full suite** |
| **Live Build / Test Gate Status** | **`npx tsc --noEmit`: FAIL (`232` errors / `19` files, incl. `17` new remediation errors)**; **`npx eslint .`: FAIL (`2,097` problems)**; **`tests/phase-15-hours-and-rls.test.mjs`: FAIL (`3 pass / 3 fail` + `ReferenceError`)**; **`npm run build:*`, auth regression, and `25` legacy suites: UNVERIFIED POST-EDIT** |
| **Remote Staging & Production** | **ZERO CONTACT** (`1,118` `run_command` calls & `0` `call_mcp_tool` calls inspected across full conversation log) |

---

## 1. Git and Working-Tree Inventory

No Git staging, reverting, resetting, or committing was performed. Complete snapshot of branch `phase-15` (`HEAD = 034c3778fefba25164ee73c19572b6906851c969`):

### 1.1 Tracked Modified & Deleted Files (`git status --short` + `git diff --stat`)

#### A. Historical Clean-Install Compatibility (`Stage 1`) & Seed Data (`6 M`)
| Status | File | Diff Impact | Change Category & Summary |
| :---: | :--- | :---: | :--- |
| `M` | [`supabase/migrations/20260930000001_initial_schema.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql) | `+3` | Stage 1 Option B clean-install compatibility columns on `public.profiles` (`email`, `clerk_user_id` needed at `#10`). |
| `M` | [`supabase/migrations/20261001153500_set_demo_users_password.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261001153500_set_demo_users_password.sql) | `34 +-` | Stage 1 guarded clean-install handling when demo auth rows are absent. |
| `M` | [`supabase/migrations/20261029100000_phase9_1_parts_pickup.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261029100000_phase9_1_parts_pickup.sql) | `49 +-` | Stage 1 clean-install enum/type repair (`CANCELLATION_REQUESTED` transaction visibility). |
| `M` | [`supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql) | `28 +-` | Stage 1 clean-install compatibility repair across Phase 9 quote catalog migration. |
| `M` | [`supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql) | `4 +-` | Stage 1 replaced invalid `'service_centre'` comparison against `public.user_role` with `'admin'`. |
| `M` | [`supabase/seed.sql`](file:///d:/Projects/TerraByte/supabase/seed.sql#L136-L161) | `24 +-` | Remediation (`M1-MED-02`): aligned demo machines `e2` (`VST Shakti 130 DI`, `3120`) and `e3` (`John Deere W70`, `890`), and fixed [`L532`](file:///d:/Projects/TerraByte/supabase/seed.sql#L532) `ON CONFLICT (service_centre_id, part_number)`. |

#### B. Application Types, Services, Routes & i18n (`15 M`, `1 D`)
| Status | File | Diff Impact | Change Category & Summary |
| :---: | :--- | :---: | :--- |
| `M` | [`src/integrations/supabase/types.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts) | `+395` | Added Phase 15 M1 tables/columns (`equipment_hour_logs`, `equipment_hour_corrections`, `equipment` M1 columns) and M1/Section `8g` RPC signatures. |
| `D` | `src/lib/i18n/index.tsx` | `-129` | Deleted in remediation (`M1-LOW-01`) and split into [`context.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/context.ts), [`provider.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/provider.tsx), and [`index.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/index.ts) to resolve `react-refresh/only-export-components` ESLint warning. |
| `M` | [`src/lib/services/equipment.ts`](file:///d:/Projects/TerraByte/src/lib/services/equipment.ts) | `387 +-` | Added `PRIMARY_CROPS`, `updateEquipmentProfile()`, hour-logging/correction/moderation wrappers, and ledger queries. |
| `M` | [`src/lib/services/notifications.ts`](file:///d:/Projects/TerraByte/src/lib/services/notifications.ts) | `6 +-` | Extended Admin notification classification/routing for hour-correction requests. |
| `M` | [`src/lib/services/parts-desk.ts`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts#L408-L455) | `386 +-` | Remediation (`M1-HIGH-02`): wired `request_and_sync_service_centre_part` & `cancel_service_centre_part_request` RPCs; **contains incomplete refactor (`request` undeclared at `L435-452`, `15` TS errors)** and retains raw `repair_requests` updates at `L665`, `L885`, `L1283`. |
| `M` | [`src/lib/services/quote-action-handler.ts`](file:///d:/Projects/TerraByte/src/lib/services/quote-action-handler.ts#L393-L445) | `173 +-` | Remediation (`M1-HIGH-02`): migrated API quote decision handler to `respond_to_quote` RPC (`L393`, `L442`). |
| `M` | [`src/lib/services/quotes.ts`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L682-L1538) | `192 +-` | Remediation (`M1-HIGH-02`): migrated `approveQuote()`/`rejectQuote()` to `respond_to_quote`; **introduces `TS2304: photoUrl` at `L1537`**, checks `rpcData.id` instead of `rpcData.quote_id` (`L682`, `L932`), and leaves broken direct `quotes`/`repair_requests` fallback mutations (`L642–810`, `L973–1085`). |
| `M` | [`src/lib/services/repair-notes.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L280-L343) | `47 +-` | Pre-acceptance `'REQUESTED'` guard + remediation (`M1-HIGH-02`) migration of diagnosis save to `update_repair_diagnosis` RPC (`L308`); **introduces `TS2322` (`p_parts_category` type mismatch at `L314`)**, while `L329` keeps direct `repair_timeline.insert`. |
| `M` | [`src/lib/services/repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L150-L1620) | `1149 +-` | Delegated intake, cancel, approve/reject cancellation, decline, accept, start, pause/resume/ETA, testing, and complete workflows cleanly to server RPCs (`L231–1600`); inherits `TS2322` at `L422`. |
| `M` | [`src/lib/services/service-history.ts`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts) | `186 +-` | Remediation (`M1-LOW-01`): removed dead split-write helper `createServiceHistoryFromRepair()`. |
| `M` | [`src/lib/tb-store.ts`](file:///d:/Projects/TerraByte/src/lib/tb-store.ts) | `120 +-` | Added pre-acceptance `'REQUESTED'` and terminal status lock in demo/mock store actions. |
| `M` | [`src/routes/admin/index.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx) | `+3` | Mounted `<HourGovernancePanel />` on `/admin`. |
| `M` | [`src/routes/api/assess-visual-defect.ts`](file:///d:/Projects/TerraByte/src/routes/api/assess-visual-defect.ts#L212-L214) | `3 +-` | Remediation (`M1-HIGH-02`): mapped `PRE_ACCEPTANCE_LOCKED` RPC claim rejection to HTTP `403`. |
| `M` | [`src/routes/farmer/equipment/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L96-L128) | `419 +-` | Added `primary_crop` UI, meter logging/correction panel, audit timeline; remediation (`M1-LOW-01`) converted `.catch(() => [])` to `Promise.allSettled`. |
| `M` | [`src/routes/farmer/equipment/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/index.tsx) | `77 +-` | Added `primary_crop` support and integer `operating_hours` display on fleet overview. |
| `M` | [`src/routes/technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L787-L816) | `266 +-` | Added `'REQUESTED'` lock banner + `TechnicianHoursCard`; remediation (`M1-HIGH-02`) hid `<VisualDefectDiagnosticViewer>` in `'REQUESTED'` & `'CANCELLATION_REQUESTED'` (`L804–816`). |

#### C. Core Planning & Architecture Sync Files (`7 M`, Pre-BLOCKED M1 State)
| Status | File | Diff Impact | Change Category & Summary |
| :---: | :--- | :---: | :--- |
| `M` | [`.planning/DECISIONS.md`](file:///d:/Projects/TerraByte/.planning/DECISIONS.md) | `78 +-` | Recorded Phase 15 M1 architecture decisions (`D1–D10`, `#36`, `#37`). *(Pre-dates `BLOCKED` review & interruption.)* |
| `M` | [`.planning/PROJECT.md`](file:///d:/Projects/TerraByte/.planning/PROJECT.md) | `30 +-` | Updated project milestones & Phase 15 scope boundaries. |
| `M` | [`.planning/ROADMAP.md`](file:///d:/Projects/TerraByte/.planning/ROADMAP.md) | `74 +-` | Updated Phase 15 M1 progress markers (pre-BLOCKED state). |
| `M` | [`.planning/STATE.md`](file:///d:/Projects/TerraByte/.planning/STATE.md) | `83 +-` | Recorded pre-review M1 completion state (not updated with remediation halt). |
| `M` | [`.planning/TESTING.md`](file:///d:/Projects/TerraByte/.planning/TESTING.md) | `63 +-` | Documented `phase-15-hours-and-rls.test.mjs` and auth registration suites. |
| `M` | [`.planning/TRD.md`](file:///d:/Projects/TerraByte/.planning/TRD.md) | `28 +-` | Synchronized schema/RPC technical specs for M1. |
| `M` | [`.planning/codebase/CONCERNS.md`](file:///d:/Projects/TerraByte/.planning/codebase/CONCERNS.md) | `42 +-` | Updated tracked technical debt notes (`BLK-B01`/`B02`, legacy auth/search_path items). |

### 1.2 Untracked Non-Ignored Files (`??` — `14` Files)

| File | Exact Lines | Exact Size | Purpose & Current State |
| :--- | :---: | :---: | :--- |
| [`docs/audits/phase-15/PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md) | `564` | `95,082` B | Approved Stage 1–3 Option B baseline & guard remediation plan |
| [`docs/audits/phase-15/PHASE15_CLEAN_INSTALL_VERIFICATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_CLEAN_INSTALL_VERIFICATION_REPORT.md) | `137` | `29,352` B | Pre-remediation clean baseline verification report |
| [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) | `772` | `205,873` B | Authoritative Phase 15 implementation blueprint |
| [`docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md) | `145` | `22,372` B | Stale M1 implementation report (untouched during remediation; see `M1-MED-04`) |
| [`docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md) | `257` | `51,017` B | Independent audit findings register (`BLOCKED`) |
| [`docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md) | `90` | `10,557` B | Stale manual checklist (untouched during remediation; see `M1-MED-04`) |
| [`src/components/admin/hour-governance-panel.tsx`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx) | `343` | `13,775` B | Admin hour moderation panel (updated `.catch` handling; still contains hardcoded English toasts/UI) |
| [`src/lib/i18n/context.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/context.ts) | `72` | `2,206` B | Split from `index.tsx` (`0` ESLint errors/warnings) |
| [`src/lib/i18n/index.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/index.ts) | `9` | `242` B | Barrel export (`0` ESLint errors/warnings) |
| [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts) | `349` | `20,768` B | EN / HI / MR Phase 15 M1 translation namespace |
| [`src/lib/i18n/provider.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/provider.tsx) | `82` | `2,401` B | Split `I18nProvider` component (`0` ESLint errors/warnings) |
| [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) | `5,714` | `221,733` B | M1 + remediation SQL migration (`#47`); contains **multiple critical runtime SQL defects** from continuation edits |
| [`tests/phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs) | `337` | `13,198` B | Strategy B registration tests (**unverified post-remediation**) |
| [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) | `1,437` | `61,224` B | M1 integration suite + broken appended remediation tests (**FAILED `3 pass / 3 fail` + `ReferenceError` at `L1289`**) |

### 1.3 Ignored Paths (`git status --ignored --short`)
`!! .archify/`, `!! .env`, `!! .env.development`, `!! .env.production`, `!! .env.staging`, `!! .output/`, `!! .tanstack/`, `!! .vercel/`, `!! .wrangler/`, `!! dist/`, `!! node_modules/`, `!! scratch/phase-11/`, `!! scratch/phase-12/`, `!! scratch/phase-14/`, `!! scratch/phase-15/`, `!! scratch/phase-a1/`, `!! scratch/step5b10_drill_execution.log`, `!! supabase/.temp/`.

---

## 2. Per-Finding Remediation Progress (`M1-CRIT-01` through `M1-LOW-01`)

| Finding ID | Overall Status | Code / SQL Changed? | Automated Test Status | Summary Assessment |
| :--- | :---: | :---: | :---: | :--- |
| **`M1-CRIT-01`** | **PARTIAL / UNVERIFIED** | Yes (`#47` Sections `3b` & `10`) | Broken (`L1289`) + **26 legacy suites NOT re-run** | Ownership normalization loop added (`'r','p','S','v','m'` + routines), but `test-replay.mjs` used superuser on pre-patched `54434`; **zero verification of `postgres` replay, real `supabase db reset`, `#46 -> #47` upgrade, or the `15` failing / hanging legacy tests**. |
| **`M1-HIGH-01`** | **PARTIAL / BROKEN TEST** | Yes (`#47:5141-5281`) | Broken (`L1289` + wrong schema/args at `L1313-1340`) | SQL `delete_user_account()` + `guard_facility_drop_off_approval()` anonymization logic is implemented in `#47`, but test queries nonexistent `service_centres` / `facility_staff` tables and passes 2 args to a 0-arg RPC; **unverified at runtime**. |
| **`M1-HIGH-02`** | **PARTIAL WITH SEVERE REGRESSIONS** | Yes (`#47` Section `8g` + 6 TS/route files) | **FAILING** (`L444` crash) + Broken (`L1289`, `L1342-1366`) | **Multiple breaking regressions introduced:** `start_repair_work` (`parts_hold = FALSE` on `jsonb`), `request/reject_repair_cancellation` (`cancellation_notes` doesn't exist), `update_repair_diagnosis` (7 nonexistent columns on `repair_requests`), `quotes.ts` (`rpcData.id` mismatch + `TS2304 photoUrl`), `parts-desk.ts` (**`15` TS errors** + direct `repair_requests` updates), `repair-notes.ts` (`TS2322`), `service_role` lockdown side effects. |
| **`M1-MED-01`** | **COMPLETE IN SQL / UNVERIFIED** | Yes (`#47:2589-2602` + RPC grants) | **FAILING** (`L848` cascade) + Admin case omitted (`L1368-1394`) | SQL fixes `v_rep.technician_id IS NULL` + attributes `v_rep.technician_id` to `declined_by` and adds `service_role` execute grants on lifecycle/Section `8g` RPCs (note: 4 core hour RPCs remain `authenticated`-only); **unverified at runtime** and test omits admin-decline test case. |
| **`M1-MED-02`** | **PARTIAL / DEFECTIVE IN SQL** | Yes (`#47:5489-5525` + `seed.sql`) | Unexecuted (`L1289`) | `seed.sql` drift cleanly repaired (`L139-161, L532`), **but `#47:5510` deletes ALL `recipient_user_id IS NULL AND recipient_role = 'admin' AND link_target = '/admin'`** rows unconditionally — **wiping real non-demo farmers' `/admin` hour-correction notifications**. |
| **`M1-MED-03`** | **PARTIAL IN SQL / BROKEN TEST** | Yes (`#47:5297-5312`) | Unexecuted (`L1289`) + broken fixture (`L1409-1433`) | SQL properly scopes hard-delete strictly to owned `equipment_id` and nullifies cross-equipment actor columns, **but test fails to supply `NOT NULL` `type`/`serial_number`, calls nonexistent helpers, and calls 2-arg `delete_user_account()`**. |
| **`M1-MED-04`** | **NOT STARTED** | No | N/A | [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md) and [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md) remain completely untouched with all `6` original inaccuracies. |
| **`M1-LOW-01`** | **PARTIAL** | Partial | Untested (`phase-15-hours-and-rls.test.mjs`) | Dead helper `createServiceHistoryFromRepair()` removed; `i18n/index.tsx` split resolves ESLint warning; `.catch(() => [])` fixed in 2 components (`farmer/equipment/$id.tsx`, `hour-governance-panel.tsx`), **but `.catch(() => [])` persists in `7` other files/routes (`18` calls)** and **hardcoded English UI/toasts remain across all M1 routes**. |

---

### Detailed Audit per Finding

#### 1. `M1-CRIT-01` — `supabase_admin` Table-Owner vs. `postgres` Function-Owner Mismatch
- **What Was Changed:**
  - Added Section `3b` pre-backfill block ([`20261110000000#L565-L609`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L565-L609)) and Section `10` post-migration block ([`#47:5668-L5712`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5668-L5712)) executing `DO $tb_owner_norm$` to `ALTER ... OWNER TO postgres` across `public` relations (`relkind IN ('r','p','S','v','m')`) and `public` / `app_security` non-extension routines (`deptype = 'e'` excluded).
  - Added explicit `ALTER FUNCTION ... OWNER TO postgres` on all added Section `8g` triggers/RPCs ([`#47:2678-L5132`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2678-L5132)) and updated `guard_facility_drop_off_approval()` ([`#47:5162`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5162)).
  - Added catalog ownership query test in [`tests/phase-15-hours-and-rls.test.mjs#L1290-L1311`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1290-L1311).
- **Incomplete / Defective Aspects:**
  1. `$tb_owner_norm$` checks `relkind IN ('r','p','S','v','m')` in schema `'public'` only (omitting `'f'` foreign tables or `app_security` relations checked by test [`L1296-L1297`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1296-L1297)) and silently swallows `insufficient_privilege`, `object_not_in_prerequisite_state`, and `undefined_function` via `NULL` rather than logging/raising when executed by non-superuser.
  2. **Verification is wholly incomplete:** [`scratch/phase-15/test-replay.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/test-replay.mjs#L9-L67) connected strictly as `supabase_admin` on manually patched container `54434` (`storage` schemas + `auth.users` altered manually). Neither real Supabase CLI (`supabase db reset`), nor clean `postgres`-role replay, nor existing `#01..#46 -> #47` upgrade replay ran.
  3. **None** of the `25` pre-existing test suites — specifically the `15` previously failing tests (`phase-14-live-postgres`, `phase-14-m4-dropoff-lifecycle`) and the **`tests/phase-14-m3-live-db.test.mjs` infinite hang** — were re-run. The remediation test at [`L1289`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1289) crashed before executing.
- **Verdict:** **PARTIAL / UNVERIFIED**.

#### 2. `M1-HIGH-01` — `delete_user_account()` Facility Owner `23503` Crash
- **What Was Changed:**
  - Updated [`guard_facility_drop_off_approval()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5141-L5162) (`SECURITY DEFINER`, `OWNER TO postgres`) to allow `CURRENT_USER = 'postgres' AND terrabyte.allow_governed_teardown = 'on' AND NEW.drop_off_approved = FALSE`.
  - Updated `delete_user_account()` anonymization branch ([`#47:5260-L5281`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5260-L5281)) to mark owned `repair_facilities` rows `is_active = FALSE, drop_off_approved = FALSE, phone = 'DELETED', email = NULL`, suspend `OWNER` memberships (`UPDATE public.facility_memberships SET status = 'SUSPENDED' WHERE technician_profile_id = v_profile.id AND role = 'OWNER'`), and delete only `role <> 'OWNER'` memberships (preserving Phase 13 `guard_owner_membership_mutation()`). *(Note: [`#47:5320`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5320) in the hard-delete branch remains safe strictly as long as [`L5232`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5232) routes any owner into anonymization; worth adding `AND role <> 'OWNER'` defensively).*
- **Broken Test & Lack of Verification:**
  - [`tests/phase-15-hours-and-rls.test.mjs#L1313-L1340`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1313-L1340) was never executed (`L1289` crash) and **cannot run** because it calls nonexistent helpers `createTestUser()` and `makeClientForUser()`, queries nonexistent tables `public.service_centres` / `public.facility_staff` (nonexistent columns `owner_id`, `code`, `service_centre_id`, `user_id` instead of `repair_facilities.owner_profile_id` and `facility_memberships.facility_id, technician_profile_id`), and calls `public.delete_user_account('test_teardown', FALSE)` whereas the real RPC at [`#47:5164`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5164) takes **0 parameters**.
- **Verdict:** **PARTIAL (SQL present, broken test, UNVERIFIED)**.

#### 3. `M1-HIGH-02` — Pre-Acceptance `'REQUESTED'` Locks & Direct `repair_requests` / `quotes` Bypasses
- **What Was Changed:**
  - **Migration `#47` Section `8g` ([`#47:2651-L5134`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2651-L5134)):**
    - Revoked direct `UPDATE, DELETE, TRUNCATE` on `public.repair_requests` and `public.quotes` from `PUBLIC, anon, authenticated, service_role` (`#47:2655-2659`), leaving only `SELECT, INSERT`.
    - Added [`guard_repair_requests_lifecycle()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2662-L2683) and [`guard_quotes_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2685-L2706) aborting `UPDATE`/`DELETE` unless `CURRENT_USER IN ('postgres', 'supabase_admin')`.
    - Tightened RLS policies on `quotes` (`INSERT`), `quote_items` (`ALL`), `service_centre_part_requests` (`INSERT` & `UPDATE`) to exclude `'REQUESTED'` and `'CANCELLATION_REQUESTED'` ([`#47:2709-L2783`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2709-L2783)), plus updated [`trg_enforce_technician_part_request_fields()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2786-L2865).
    - Overrode `7` legacy RPCs (`5a–5g`: `create_quote_atomic`, `revise_quote_atomic`, `request_service_centre_part`, `update_service_centre_part_request_eta`, `confirm_service_centre_part_handoff`, `record_load_test_signoff` [`RETURNS JSONB`], `claim_repair_visual_diagnostic`) and added `12` lifecycle/mutation RPCs (`6a–6l`: `accept_repair_request`, `start_repair_work`, `respond_to_quote`, `pause_repair_for_parts`, `update_repair_parts_eta`, `resume_repair_work`, `set_repair_testing_state`, `request_repair_cancellation`, `reject_repair_cancellation`, `update_repair_diagnosis`, `request_and_sync_service_centre_part`, `cancel_service_centre_part_request`).
  - **Services & UI:**
    - Migrated [`repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L504-L1620), [`quote-action-handler.ts`](file:///d:/Projects/TerraByte/src/lib/services/quote-action-handler.ts#L393-L445), [`quotes.ts`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts), [`parts-desk.ts`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts), and [`repair-notes.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L308) toward server RPCs.
    - Mapped `PRE_ACCEPTANCE_LOCKED` to HTTP `403` in [`src/routes/api/assess-visual-defect.ts#L212`](file:///d:/Projects/TerraByte/src/routes/api/assess-visual-defect.ts#L212), and hid `<VisualDefectDiagnosticViewer>` in `'REQUESTED'` & `'CANCELLATION_REQUESTED'` in [`src/routes/technician/job/$id.tsx#L804-L816`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L804-L816).
- **Newly Introduced Critical Regressions & Gaps:**
  1. **`start_repair_work` SQL Type Error ([`#47:4150`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4148-L4154)):** Executes `SET parts_hold = FALSE` on `jsonb` column `repair_requests.parts_hold`, crashing deterministically with `SQLSTATE 42804: column "parts_hold" is of type jsonb but expression is of type boolean` (must be `NULL`). Directly broke `TEST-15-01A` (`L444`).
  2. **`request_repair_cancellation` & `reject_repair_cancellation` Nonexistent Column `cancellation_notes` ([`#47:4708, L4790`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4705-L4794)):** Schema ([`types.ts#L664`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts#L664)) defines singular **`cancellation_note`** (`cancellation_notes` does not exist -> `42703` runtime failure). Furthermore, `reject_repair_cancellation` guesses target status instead of restoring `cancellation_previous_status` and fails to clear `cancellation_requested_at`, `cancellation_requested_by`, `cancellation_previous_status`, or persist `cancellation_admin_response`.
  3. **`update_repair_diagnosis` Nonexistent Columns & Wrong JSONB Key ([`#47:4880-L4896`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4880-L4896)):** Issues `UPDATE public.repair_requests SET system_category = ..., possible_issue = ..., severity = ..., advice = ..., parts_category = ..., required_skill = ..., technician_notes = ...` — **none of those 7 columns exist on `public.repair_requests`** ([`types.ts#L660-L710`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts#L660-L710); those fields live inside `assessment` JSONB) -> deterministic `42703` runtime crash. It also writes `diagnosisFindings` instead of `findings` ([`repair-notes.ts#L305`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L305)), while [`repair-notes.ts#L314`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L314) fails TypeScript (`string[] | null` vs `string | null | undefined`) and [`L329`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L329) still performs client-side `repair_timeline.insert`.
  4. **`quotes.ts` Broken RPC Response Key, Compile Error & Dead Direct Fallbacks:**
     - `createQuote()` ([`quotes.ts#L682`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L682)) and `reviseQuote()` ([`L932`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L932)) check `if (!rpcErr && rpcData && rpcData.id)`, whereas [`#47:3107`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3107) and `#47:3317` return **`quote_id`** (not `id`). Because `rpcData.id` is always `undefined`, the client **silently skips the RPC success path and falls back to direct `.from("quotes")` / `.from("repair_requests")` `UPDATE`/`DELETE` calls** ([`L642, 647, 724–810, 973–1085`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L724-L810)), all of which now fail with `42501` under Section `8g`!
     - [`quotes.ts#L1537`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L1537) references undeclared identifier `photoUrl` (`TS2304`; local variable at [`L1448`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L1448) is `photo`), breaking TypeScript compilation.
  5. **`parts-desk.ts` Incomplete Edit & Direct `repair_requests` Writes:** [`parts-desk.ts#L435-L452`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts#L435-L452) assigns undeclared `request = insertedReq` and reads `request.*` (**`15` TypeScript compilation errors**), and `L665`, `L885`, and `L1283` still issue direct `.from("repair_requests").update(...)` writes that fail `42501` under Section `8g`.
  6. **`service_role` Lockout Impact Unassessed:** Section `8g` revokes `UPDATE`/`DELETE` from `service_role` and blocks `service_role` in `guard_repair_requests_lifecycle()` / `guard_quotes_mutation()`. Impact on existing test fixtures / server helpers using `service_role` on `repair_requests` or `quotes` is untested.
  7. **Broken Test (`tests/phase-15-hours-and-rls.test.mjs#L1342-L1366`):** Fails at `L1289`, references `repairId` out of scope (`const repairId` was declared inside `TEST-15-01A` at `L361`), inserts direct `quotes`, and **fails to test `create_quote_atomic`, `request_service_centre_part`, `record_load_test_signoff`, or `claim_repair_visual_diagnostic` in `'REQUESTED'` status**.
- **Verdict:** **PARTIAL WITH SEVERE REGRESSIONS (SQL + TS + Client broken)**.

#### 4. `M1-MED-01` — `decline_repair_request()` Admin Attribution & `service_role` Grants
- **What Was Changed:**
  - Updated [`decline_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2589-L2602) to require `v_rep.technician_id IS NOT NULL` (`NO_ASSIGNED_TECHNICIAN`) and append `v_rep.technician_id` (instead of `v_caller_id`) to `declined_by`.
  - Added `GRANT EXECUTE ... TO authenticated, service_role` on `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request`, `submit_workshop_dropoff_repair`, `create_breakdown_repair_request`, `delete_user_account`, `reset_demo_data`, and all Section `8g` RPCs (`5a–5g`, `6a–6l`). *(Note: the four core hour RPCs at `#47:1157, 1275, 1455, 1613` — `record_equipment_hours`, `request_equipment_hour_correction`, `review_equipment_hour_correction`, `admin_moderate_equipment_hours` — remain `TO authenticated`-only.)*
- **Remaining Gaps:**
  - Unverified at runtime because `TEST-15-01C` crashed at `L848` and [`L1368-L1394`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1368-L1394) did not execute due to `L1289`.
  - Even if `L1289` is fixed, [`L1389`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1389) only tests `tech1Client` declining — **never `adminClient` declining `testRepId` and asserting `v_rep.technician_id` (not `admin.profileId`) is recorded in `declined_by`**.
- **Verdict:** **COMPLETE IN SQL CODE (UNVERIFIED AT RUNTIME; MISSING ADMIN-DECLINE ASSERTION)**.

#### 5. `M1-MED-02` — `reset_demo_data()` Broadcast Leak & `seed.sql` Drift
- **What Was Changed:**
  - [`supabase/seed.sql`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L161) now aligns `e2` (`Power Tiller / VST Shakti / 130 DI / 3120`) and `e3` (`Harvester / John Deere / W70 / 890`) with `reset_demo_data()`, and [`seed.sql#L532`](file:///d:/Projects/TerraByte/supabase/seed.sql#L532) fixes `ON CONFLICT (service_centre_id, part_number)`.
  - [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5489-L5525) expanded `notifications` cleanup to `v_demo_farmer_id`, `v_demo_tech_id`, `v_demo_admin_id`, and added an OR-clause for `recipient_user_id IS NULL AND recipient_role = 'admin'`.
  - [`#47:5591-L5596`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5591-L5596) clears canonical `equipment_hour_logs` `'DEMO_SEED'` rows by explicit UUID list before re-inserting.
- **Introduced Defect:**
  - [`#47:5508-L5511`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5508-L5511) includes unconditional predicate `OR (recipient_user_id IS NULL AND recipient_role = 'admin' AND (link_target = '/admin' OR ...))`. Because [`request_equipment_hour_correction()`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md#L163) creates broadcast admin alerts with `link_target = '/admin'`, this **deletes ALL pending `/admin` notifications for real non-demo farmers' equipment**, directly violating [`PHASE15_M1_INDEPENDENT_REVIEW.md#L167`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md#L167).
  - [`tests/phase-15-hours-and-rls.test.mjs#L1396-L1407`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1396-L1407) reinforces this bug by testing deletion of a generic `'Broadcast test notification'` rather than preserving a non-demo farmer's `/admin` correction notice; never executed (`L1289`).
- **Verdict:** **PARTIAL / DEFECTIVE IN SQL (`seed.sql` fixed; notification predicate over-deletes non-demo notices)**.

#### 6. `M1-MED-03` — `delete_user_account()` Hard-Delete Audit Scope
- **What Was Changed:**
  - [`#47:5297-L5312`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5297-L5312) changed the hard-delete `ELSE` branch to scope `DELETE` on `equipment_hour_logs` and `equipment_hour_corrections` strictly to `WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = v_profile.id)`, and `UPDATE` cross-equipment rows (`SET submitted_by = NULL`, `SET requested_by = NULL / reviewed_by = NULL`) before deleting `public.profiles`.
- **Broken Test & Lack of Verification:**
  - [`tests/phase-15-hours-and-rls.test.mjs#L1409-L1433`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L1409-L1433) was never executed (`L1289`) and is broken three ways: (1) calls nonexistent `createTestUser()`/`makeClientForUser()`, (2) `INSERT INTO public.equipment` omits `NOT NULL` columns `type` and `serial_number` (`23502`), and (3) calls `delete_user_account('hard delete test', TRUE)` with 2 arguments instead of 0. Also never actually attaches the deleted actor to another farmer's `equipment_hour_logs` row to prove `SET NULL` preservation.
- **Verdict:** **PARTIAL IN SQL / BROKEN TEST / UNVERIFIED**.

#### 7. `M1-MED-04` — Implementation Report & Manual Testing Checklist Discrepancies
- **What Was Changed:** Nothing.
- **Unresolved Items:** All `6` factual inaccuracies remain live in [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md#L12-L134) and [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L30-L57) (`443/443` `supabase_admin` omission, `handle_new_user()` missing `service_role` grant mention at `L65`, ESLint `0 warnings` claim at `L134`, nonexistent `"LogHoursDialog"`/`"modal"` at `L108`/`L30-33`, M4 `"checklists"` in `TECH-M1-01` at `L45`, omitted `rejectCancellation()` update at `L57` — plus post-remediation divergence from Section `8g` and broken verification state).
- **Verdict:** **NOT STARTED**.

#### 8. `M1-LOW-01` — Dead Client Code, Error Swallowing & Hardcoded UI English
- **Completed Portions:**
  - Deleted unused `createServiceHistoryFromRepair()` from [`src/lib/services/service-history.ts`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts).
  - Split `src/lib/i18n/index.tsx` into [`context.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/context.ts), [`provider.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/provider.tsx), and [`index.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/index.ts), clearing the `react-refresh/only-export-components` ESLint warning.
  - Replaced silent `.catch(() => [])` in [`src/routes/farmer/equipment/$id.tsx#L96-L128`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L96-L128) and [`src/components/admin/hour-governance-panel.tsx#L41-L56`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L41-L56) with `Promise.allSettled` + explicit warnings/error toasts.
- **Remaining Unresolved Portions:**
  1. **Silent `.catch(() => [])` persists in `7` files (`18` occurrences):** [`src/components/parts-pickup-card.tsx#L103-L104`](file:///d:/Projects/TerraByte/src/components/parts-pickup-card.tsx#L103-L104), [`src/routes/admin/index.tsx#L103`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx#L103), [`src/routes/admin/parts-desk.tsx#L134-L137`](file:///d:/Projects/TerraByte/src/routes/admin/parts-desk.tsx#L134-L137), [`src/routes/admin/repair/$id.tsx#L330-L337, L383`](file:///d:/Projects/TerraByte/src/routes/admin/repair/$id.tsx#L330-L383), [`src/routes/farmer/repair/$id.tsx#L314-L322`](file:///d:/Projects/TerraByte/src/routes/farmer/repair/$id.tsx#L314-L322), [`src/routes/technician/index.tsx#L87, L100`](file:///d:/Projects/TerraByte/src/routes/technician/index.tsx#L87-L100), and [`src/routes/technician/job/$id.tsx#L260-L264`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L260-L264).
  2. **Hardcoded English UI strings/toasts bypassing `t(...)` remain across M1 UI:** [`farmer/equipment/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L172-L203), [`farmer/equipment/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/index.tsx#L82-L125), [`hour-governance-panel.tsx#L49, L55, L85-L202`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L49-L104), [`technician/job/$id.tsx#L761-L780, L2458-L2491`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L2455-L2495), and [`farmer/index.tsx#L71-L138`](file:///d:/Projects/TerraByte/src/routes/farmer/index.tsx#L71-L73).
- **Verdict:** **PARTIAL**.

---

## 3. Verification Failures & Unverified Checks

### 3.1 `npx tsc --noEmit` — **FAILED**
- **Latest Run (Read-Only Confirmation + Prior Log):** Exit **`1` / `2`**, **`232` errors across `19` files** (vs pre-remediation baseline where M1 hunks introduced `0` new errors).
- **Remediation-Introduced Compilation Errors (`17` errors in touched services):**
  1. [`src/lib/services/parts-desk.ts#L435-L452`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts#L435-L452) (**`15` errors**): `10` `TS2552` + `4` `TS2304` (`Cannot find name 'request'`) because `request` was never declared around the `rpcRes` branch, plus `1` `TS2739` missing properties `eta_updated_by, eta_updated_at`.
  2. [`src/lib/services/quotes.ts#L1537`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L1537) (**`1` error**): `TS2304: Cannot find name 'photoUrl'` (parameter at `L1448` is named `photo`).
  3. [`src/lib/services/repair-notes.ts#L314`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L314) (**`1` error**): `TS2322: Type 'string[] | null' is not assignable to type 'string | null | undefined'` on `p_parts_category`.
- **Other Errors:** `1` in [`src/lib/services/repair-requests.ts#L422`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L422) (`TS2322` missing `repair_timeline`, `equipment`) and `214` pre-existing strict-`tsconfig` errors across `15` other files (`technicians.ts`: `75`, `facilities.ts`: `60`, `handover.ts`: `29`, `facility-capacity.ts`: `17`, `admin/facilities.tsx`: `9`, `workshop-operations-desk.tsx`: `9`, `admin/repair/$id.tsx`: `3`, `farmer/repair/$id.tsx`: `3`, `farmer/report-breakdown.tsx`: `3`, and `1` each across `6` component/MCP files).

### 3.2 `npx eslint .` (`step 7291`) — **FAILED**
- **Exact Output:** Exit **`1`**, **`2,097` problems (`2,079` errors, `18` warnings)** (`1,875` auto-fixable `prettier/prettier`).
- **Breakdown Across M1 / Remediation Files:**
  - Clean (`0` errors, `0` warnings): `src/lib/i18n/{context.ts,index.ts,phase15.ts,provider.tsx}`, `hour-governance-panel.tsx`, `equipment.ts`, `repair-notes.ts`, `repair-requests.ts`, `quote-action-handler.ts`, `assess-visual-defect.ts`, `farmer/equipment/{index.tsx,$id.tsx}`, `types.ts`, `tests/phase-15-auth-registration-regression.test.mjs`.
  - Failing:
    - [`src/lib/services/parts-desk.ts`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts): `18` `@typescript-eslint/no-explicit-any` errors
    - [`src/lib/services/quotes.ts`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts): `10` `@typescript-eslint/no-explicit-any` errors
    - [`src/lib/tb-store.ts`](file:///d:/Projects/TerraByte/src/lib/tb-store.ts): `6` `@typescript-eslint/no-explicit-any` errors
    - [`src/routes/admin/index.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx): `466` errors (`465` `prettier`, `1` `no-explicit-any`)
    - [`src/routes/admin/parts-desk.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/parts-desk.tsx): `64` errors (`56` `prettier`, `8` other errors)
    - [`src/routes/technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx): `49` errors + `1` warning
    - [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs): `36` `prettier/prettier` errors

### 3.3 Clean Migration Replay (`scratch/phase-15/test-replay.mjs` on `54434`) — **PARTIAL / NON-STANDARD HARNESS ONLY**
The continuation session did **not** run a clean Supabase CLI reset or `postgres` replay. Instead, it spun up `terrabyte_phase15_remediation_test` (`127.0.0.1:54434`) and hit six sequential blockers before [`test-replay.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/test-replay.mjs) exited `0`:
1. **`step 7004–7010`:** No global `supabase` CLI binary installed (`steps 7024–7035`), and `postgres`/`supabase_admin` password mismatch resolved via `ALTER ROLE`.
2. **`step 7015–7049` (`42P01` / `42710` / Storage Trigger):** Migration `#02` failed with `relation "storage.buckets" does not exist` because raw PG image lacked Supabase `storage` schema -> worked around via manual [`supabase_base_schemas.sql`](file:///d:/Projects/TerraByte/scratch/phase-15/supabase_base_schemas.sql), then manually dropping `storage` policies (`step 7023`) and deleting via API/trigger workarounds (`step 7049`: `Direct deletion from storage tables is not allowed`).
3. **`step 7053` (`42703`):** Migration `#02` / `#10` failed because `auth.users.email_confirmed_at` was missing on container -> manually added via `ALTER TABLE auth.users` (`step 7056`).
4. **`step 7059–7075` (`42601`):** `apply_section_8g.mjs` used JavaScript `String.prototype.replace()`, where `$$` replacement patterns collapsed `AS $$` to `AS $` inside Section `8g` SQL -> `syntax error at or near "$"`.
5. **`step 7114–7143` (`42601`):** Initial [`fix-quotes.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/fix-quotes.mjs) repair left corrupted quoting -> fixed at `step 7137`.
6. **`step 7144` (`42P13`):** `record_load_test_signoff` in Section `8g` had changed return type from `JSONB` (Phase 13 `#39`) to `public.repair_requests` -> failed `cannot change return type of existing function`; reverted [`#47:3816`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L3816) to `RETURNS JSONB` (`step 7191–7194`).
- **Step `7196` Result:** Replayed `[1/47..47/47] OK` **strictly** as `supabase_admin` on manually patched container `54434`.
- **Untested Migration Scenarios:** Real `supabase db reset` (or Supabase CLI image), non-superuser `postgres` clean replay, stateful `#01..#46 -> #47` upgrade path, and schema catalog parity diff.

### 3.4 `tests/phase-15-hours-and-rls.test.mjs` (`step 7209–7210`) — **FAILED (`3 pass / 3 fail`)**
Executed on `127.0.0.1:54434` (`tests: 6`, `pass: 3`, `fail: 3`):
- `✔ TEST-15-01B`: DAC/RLS/`terrabyte.equipment_op` matrix passed.
- `✔ TEST-15-01D`: Trilingual dictionary parity passed.
- `✔ TEST-15-01E`: Service contract / zero-M2-leak string assertions passed.
- **`✖ TEST-15-01A` (`L444`):** Crashed calling `start_repair_work(repairId)` with `SQLSTATE 42804: column "parts_hold" is of type jsonb but expression is of type boolean` (`#47:4150`).
- **`✖ TEST-15-01C` (`L848`):** Crashed calling `create_breakdown_repair_request(eq1Id, ...)` with `SQLSTATE 22000: EQUIPMENT_IN_REPAIR: Equipment is already marked as In Repair.` (caused by aborted `TEST-15-01A` leaving `eq1Id` locked `'In Repair'`).
- **`✖ Top-Level Suite Crash (`L1289`):** `ReferenceError: describe is not defined` because `describe` is not imported at line `1` (`import { test, it, ... } from "node:test"` omitted `describe`), aborting the entire appended `Remediation Verification Matrix` (`L1289–1435`).

### 3.5 Explicitly Unverified Post-Remediation Checks
The following checks were **never run** after remediation edits began and **must be treated as UNVERIFIED / UNKNOWN**:
1. **`npm run build:production`** and **`npm run build:staging`** (expected to fail currently due to `tsc`/`quotes.ts`/`parts-desk.ts` errors, unverified).
2. **`tests/phase-15-auth-registration-regression.test.mjs`**.
3. **All `25` legacy test suites** (`npm test`), including the `15` `supabase_admin` failures (`phase-14-live-postgres.test.mjs`, `phase-14-m4-dropoff-lifecycle.test.mjs`) and the **`tests/phase-14-m3-live-db.test.mjs` infinite hang**.
4. **Live runtime exercise of all new Section `8g` SQL RPCs and client callers** (`request_repair_cancellation`, `reject_repair_cancellation`, `update_repair_diagnosis`, `create_quote_atomic`, `revise_quote_atomic`, `request_service_centre_part`, `respond_to_quote`, etc.).

---

## 4. Database, Container, Remote & Workspace Safety

### 4.1 Local Docker Containers (`docker ps -a` Verified)
| Container Name | Status | Port Mapping | Preservation State |
| :--- | :---: | :---: | :--- |
| `terrabyte_phase14_m1_test` | `Exited (255)` | `54332 -> 5432` | **Preserved untouched** (not started or altered). |
| `supabase_*_ubqgvhcfmrvnmrbllcom` (`db`, `auth`, `rest`, `realtime`, `storage`, `kong`) | `Up (healthy)` | `54421 -> 8000`, `54422 -> 5432` | **Preserved untouched** (clean 46-migration Stage 2 baseline). |
| `terrabyte_phase15_remediation_test` | `Exited (255)` | `54434 -> 5432` | **Preserved as left by stopped remediation run** (non-standard manually altered `auth`/`storage` schemas). |

### 4.2 Proof of Zero Remote Contact
- Audited all `7,605` conversation log entries (`1,118` `run_command` tool calls and `0` `call_mcp_tool` calls).
- **Zero** commands targeted remote Staging (`ubqgvhcfmrvnmrbllcom`) or Production (`hwdrypkvszwrcraujctw`); zero `supabase db push`, `--linked`, or remote PostgreSQL connections occurred. (`ubqgvhcfmrvnmrbllcom` strings in earlier steps exclusively referenced local Docker container `supabase_db_ubqgvhcfmrvnmrbllcom` and read-only audit assertions.)
- [`supabase/.temp/project-ref`](file:///d:/Projects/TerraByte/supabase/.temp/project-ref) (`hwdrypkvszwrcraujctw`), `linked-project.json`, and `remote_migrations.json` retain pre-Phase-15 timestamps (`2026-10-02` / `2026-11-04`).

### 4.3 `scratch/phase-15/` Inventory (`gitignored`, Preserved Intact)
- **Preserved Stage 2 Artifacts (`2026-11-09`):** `clean-baseline-verify/`, `mandatory-security-poc.sql` (`84,459` B), `run-mandatory-security-poc.mjs` (`46,450` B), `stage2-parity-audit.json` (`29,398` B), `stage2-parity-audit.mjs` (`19,636` B).
- **Added During Interrupted Remediation (`2026-11-09`–`2026-11-10`):**
  - [`scratch/phase-15/supabase_base_schemas.sql`](file:///d:/Projects/TerraByte/scratch/phase-15/supabase_base_schemas.sql) (`422,082` B)
  - [`scratch/phase-15/apply_section_8g.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/apply_section_8g.mjs) (`90,662` B)
  - [`scratch/phase-15/fix-quotes.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/fix-quotes.mjs) (`2,278` B)
  - [`scratch/phase-15/list-tables.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/list-tables.mjs) (`341` B)
  - [`scratch/phase-15/test-replay.mjs`](file:///d:/Projects/TerraByte/scratch/phase-15/test-replay.mjs) (`2,793` B)

---

## 5. Stop Notice & Clean Resumption Prerequisites (Awaiting Authorization)

All implementation and remediation work remains **HALTED** pending explicit Project Owner instruction. Before resuming remediation on `phase-15`, the next authorized pass should execute strictly in this sequence:

1. **Fix `#47` SQL Regressions & Notification Scope (`20261110000000_phase15_m1_hours_lifecycle_auth.sql`):**
   - Fix [`start_repair_work`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4150) (`parts_hold = NULL`).
   - Fix [`request_repair_cancellation`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4708) & [`reject_repair_cancellation`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4790) (`cancellation_note`, restore `cancellation_previous_status`, clear cancellation metadata, store `cancellation_admin_response`).
   - Fix [`update_repair_diagnosis`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L4880-L4896) (write JSONB fields inside `assessment` instead of 7 nonexistent `repair_requests` columns; align `findings` key).
   - Fix [`reset_demo_data`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5508-L5523) to remove the broad `link_target = '/admin'` deletion so non-demo `/admin` hour-correction notifications are preserved.
   - Review `service_role` lockdown in Section `8g` and harden `$tb_owner_norm$` (include `'f'` / `app_security` relations cleanly).
2. **Fix TypeScript / Service Regressions & Direct-Write Remnants:**
   - [`parts-desk.ts#L435-L452`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts#L435-L452) (declare/bind `request` or return mapped RPC shape; route `L665`, `L885`, `L1283` off direct `repair_requests` updates).
   - [`quotes.ts#L682, L932, L1537`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L682-L1538) (check `rpcData.quote_id`, fix `photoUrl` -> `photo`, cleanly handle non-RPC paths without dead `42501` writes).
   - [`repair-notes.ts#L314, L329`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L314-L329) (fix `p_parts_category` type and audit `repair_timeline` insertion).
3. **Repair Broken Tests (`tests/phase-15-hours-and-rls.test.mjs#L1289-L1435`) + Missing `M1-MED-04` / `M1-LOW-01` Items:**
   - Fix missing `describe` import, replace nonexistent helpers/tables/arguments in `M1-HIGH-01` & `M1-MED-03`, fix out-of-scope `repairId` in `M1-HIGH-02`, test real pre-acceptance RPC blocks + admin decline attribution (`M1-MED-01`) + non-demo `/admin` notification preservation (`M1-MED-02`).
   - Update [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md) and [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md) (`M1-MED-04`), and finish `M1-LOW-01` `.catch(() => [])` + i18n toast replacements.
4. **Full Re-Verification Across Genuine Supabase Stack:**
   - Re-verify `tsc`, targeted ESLint, `build:staging`, `build:production`, and **all `27` test suites** across (a) genuine Supabase PG17 (`supabase_admin`-owned `#01..#47`), (b) `postgres`-owned `#01..#47`, and (c) `#01..#46 -> #47` upgrade path with **zero hangs**.
