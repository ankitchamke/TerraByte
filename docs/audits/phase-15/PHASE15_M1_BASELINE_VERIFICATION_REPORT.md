# TerraByte — Phase 15 Milestone M1 Baseline Verification Report (Post-Controlled R2)

> [!CAUTION]
> **BASELINE VERDICT: M1 REMAINS `BLOCKED` FOR SIGN-OFF (TRUSTWORTHY PRE-REMEDIATION BASELINE ESTABLISHED)**  
> Verification ran strictly against the untouched **step `4765` Original M1 checkpoint** restored by Controlled R2 (`phase-15` atop [`034c377`](file:///d:/Projects/TerraByte/.git/HEAD)). Zero application, SQL, config, or test edits were made. All **8** findings from [`PHASE15_M1_INDEPENDENT_REVIEW.md`](./PHASE15_M1_INDEPENDENT_REVIEW.md) reproduced deterministically against disposable PostgreSQL 17.11 databases (`localhost:54436`) and static workspace checks, establishing a verified baseline before M1 remediation begins.

---

## 1. Executive Summary & Check Status Table

| Check ID | Verification Gate | Status | Key Measured Result |
| :---: | :--- | :---: | :--- |
| **Start** | Starting-State & Controlled R2 Integrity | **`PASS`** | Branch `phase-15`, `HEAD = 034c3778fefba25164ee73c19572b6906851c969`, empty index, `23` `.M` / `0` `.D` / `6` `?` paths, `#47` `3,043` lines (`SHA256 = 9583A859...`), `60` quarantine files intact |
| **`M1-BV-01`** | TypeScript Baseline (`npx tsc --noEmit`) | **`FAIL`** | Exit **`2`** (`14,678 ms`): **`242`** pre-existing errors across **`19`** untouched/legacy files (`TS4111: 193`, `TS2345: 16`, `TS2339: 11`, etc.); **`0`** errors in M1-created files or M1 diff hunks |
| **`M1-BV-02`** | Targeted ESLint Baseline (`15` M1 app + test files, no `--fix`) | **`FAIL`** | Exit **`1`** (`8,695 ms`): **`563` errors, `2` warnings** total; `11/15` files clean (`0/0`), **`2` `prettier/prettier` errors directly inside M1 diff hunks** ([`admin/index.tsx#L737`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx#L737), [`technician/job/$id.tsx#L79`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L79)), plus `561` pre-existing errors & `2` pre-existing warnings |
| **`M1-BV-03`** | Staging Build Baseline (`npm run build:staging`) | **`PASS`** | Exit **`0`** (`14,188 ms`): `2,153` client modules (`3.73 s`), `204` SSR modules (`2.41 s`), Nitro Vercel output (`1.53 s`); working tree untouched |
| **`M1-BV-04`** | Disposable PG17 Clean Replay (`#01–#47`, dual ownership modes) | **`PASS`** | Replay DDL succeeded **`47 / 47 PASS`** in both `postgres` (`supabase_admin`-replayed, `10,540 ms`) and `clean_pg` (`postgres`-replayed, `10,592 ms`); **`25 / 25`** `public.*` tables RLS-enabled (`76` policies); **`0`** M2–M6 schema leaks; captured `supabase_admin` vs `postgres` ownership split (`23` vs `2` tables) |
| **`M1-BV-05A`** | Automated Tests — `postgres` DB (`supabase_admin`-replayed `#01–#47`) | **`FAIL`** | Non-hanging `26`-suite aggregate: Exit **`1`**, **`407 / 422 PASS` (`15` fail, `0` skip, `0` cancelled)**; [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) **TIMEOUT / INFINITE HANG** (`30,008 ms` `SIGTERM`) from unhandled `42501: permission denied for table equipment` |
| **`M1-BV-05B`** | Automated Tests — `clean_pg` DB (`postgres`-replayed `#01–#47`, `localhost`) | **`PASS`** | Full `27`-suite run (`localhost:54436`): Exit **`0`**, **`443 / 443 PASS` (`0` fail, `0` skip, `0` cancelled)** in `4,366 ms` *(initial `127.0.0.1:54436` probe hit `1` host-string assertion at [`phase-14-m4-dropoff-lifecycle.test.mjs#L1333`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333); both runs preserved in scratch logs)* |

---

## 2. Starting-State Verification

Executed at **`2026-11-10T12:27:15.163Z`** prior to any build, check, or database command:

1. **Git State:**
   - Current branch: `phase-15`
   - `HEAD`: `034c3778fefba25164ee73c19572b6906851c969`
   - Staging index (`git diff --cached --stat`): **`<EMPTY>`**
   - Unstaged diff (`git diff --stat`): **`23` files changed, `1,747` insertions(`+`), `755` deletions(`-`)**:
     - `5` Stage 1 historical clean-install compatibility migrations (`20260930000001`, `20261001153500`, `20261029100000`, `20261031170000`, `20261101140000`)
     - `7` `.planning/*` documentation files (`DECISIONS.md`, `PROJECT.md`, `ROADMAP.md`, `STATE.md`, `TESTING.md`, `TRD.md`, `codebase/CONCERNS.md`)
     - `11` Original M1 application/i18n/type files (`types.ts`, `i18n/index.tsx`, `equipment.ts`, `notifications.ts`, `repair-notes.ts`, `repair-requests.ts`, `tb-store.ts`, `admin/index.tsx`, `farmer/equipment/index.tsx`, ``farmer/equipment/$id.tsx``, ``technician/job/$id.tsx``)
     - `0` deleted files
     - `6` untracked paths: [`docs/audits/phase-15/`](file:///d:/Projects/TerraByte/docs/audits/phase-15), [`src/components/admin/`](file:///d:/Projects/TerraByte/src/components/admin), [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts), [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql), [`tests/phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs), [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs)
2. **Migration `#47` Hash & Size Proof:**
   - File: [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql)
   - Size: **`3,043`** lines (`123,791` bytes)
   - `SHA-256`: **`9583A8595E8A4442375F4EA50EB86BCF670A69414C720E8B64ECEB18613A60DA`**
3. **Quarantine & Scratch Integrity:**
   - [`scratch/phase-15/quarantine-interrupted-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/quarantine-interrupted-20261110) verified intact (`60` recursive files across `13` top-level entries).
   - Pre-existing `11` items under `scratch/phase-15/` preserved untouched; baseline run outputs written exclusively to [`scratch/phase-15/baseline-verify-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110).
4. **Pre-Build Workspace Artifact Snapshot:**
   - `dist/`: `5` files; `.output/`: `156` files; `.tanstack/`: `2` files; `.vercel/`: `224` files; `.nitro/`: not present (`false`).

---

## 3. `M1-BV-01` — TypeScript Baseline (`npx tsc --noEmit`)

- **Command:** `npx tsc --noEmit` (Exit **`2`**, **`14,678 ms`**)
- **Raw Log:** [`scratch/phase-15/baseline-verify-20261110/tsc.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/tsc.log)
- **Aggregate Count:** **`242` errors across `19` files** (`TS4111`: `193`, `TS2345`: `16`, `TS2339`: `11`, `TS2322`: `8`, `TS2375`: `5`, `TS2379`: `4`, `TS7006`: `2`, `TS2532`: `1`, `TS18047`: `1`, `TS2367`: `1`).
- **M1 Attribution (`HEAD` Comparison):** **`0` errors in M1-created files or M1 diff hunks.** All `22` errors inside M1-modified [`src/lib/services/repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts) (`TS2322` at [`L422`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L422), `16` `TS4111` + `5` `TS2339` at `L1373–L1526`) and the single `TS2345` in [`src/routes/farmer/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/index.tsx) exist verbatim in `HEAD`.

| File | Total Errors | Error Code Breakdown | In M1 Diff Hunks? |
| :--- | :---: | :--- | :---: |
| [`src/components/facilities/workshop-admin-dialogs.tsx`](file:///d:/Projects/TerraByte/src/components/facilities/workshop-admin-dialogs.tsx) | `1` | `TS2532: 1` | No (untouched) |
| [`src/components/facilities/workshop-checkin-dialog.tsx`](file:///d:/Projects/TerraByte/src/components/facilities/workshop-checkin-dialog.tsx) | `1` | `TS2322: 1` | No (untouched) |
| [`src/components/facilities/workshop-operations-desk.tsx`](file:///d:/Projects/TerraByte/src/components/facilities/workshop-operations-desk.tsx) | `9` | `TS2345: 6, TS2375: 3` | No (untouched) |
| [`src/components/handover/admin-handover-card.tsx`](file:///d:/Projects/TerraByte/src/components/handover/admin-handover-card.tsx) | `1` | `TS2345: 1` | No (untouched) |
| [`src/components/handover/load-test-workbench.tsx`](file:///d:/Projects/TerraByte/src/components/handover/load-test-workbench.tsx) | `1` | `TS2379: 1` | No (untouched) |
| [`src/components/handover/technician-handover-card.tsx`](file:///d:/Projects/TerraByte/src/components/handover/technician-handover-card.tsx) | `1` | `TS2345: 1` | No (untouched) |
| [`src/components/repair-parts.tsx`](file:///d:/Projects/TerraByte/src/components/repair-parts.tsx) | `1` | `TS2345: 1` (`L50`) | No (untouched) |
| [`src/components/tb.tsx`](file:///d:/Projects/TerraByte/src/components/tb.tsx) | `1` | `TS2345: 1` (`L749`) | No (untouched) |
| [`src/lib/mcp/tools/match-technicians.ts`](file:///d:/Projects/TerraByte/src/lib/mcp/tools/match-technicians.ts) | `1` | `TS18047: 1` | No (untouched) |
| [`src/lib/services/facilities.ts`](file:///d:/Projects/TerraByte/src/lib/services/facilities.ts) | `60` | `TS4111: 59, TS2345: 1` | No (untouched) |
| [`src/lib/services/facility-capacity.ts`](file:///d:/Projects/TerraByte/src/lib/services/facility-capacity.ts) | `17` | `TS4111: 14, TS2322: 2, TS2345: 1` | No (untouched) |
| [`src/lib/services/handover.ts`](file:///d:/Projects/TerraByte/src/lib/services/handover.ts) | `29` | `TS4111: 28, TS2379: 1` | No (untouched) |
| [`src/lib/services/repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts) | `22` | `TS4111: 16, TS2339: 5, TS2322: 1` | **No** (`inChangedHunk = false`) |
| [`src/lib/services/technicians.ts`](file:///d:/Projects/TerraByte/src/lib/services/technicians.ts) | `75` | `TS4111: 70, TS7006: 2, TS2339: 1, TS2322: 1, TS2379: 1` | No (untouched) |
| [`src/routes/admin/facilities.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/facilities.tsx) | `9` | `TS4111: 4, TS2322: 3, TS2339: 1, TS2367: 1` | No (untouched) |
| [`src/routes/admin/repair/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/repair/$id.tsx) | `3` | `TS2339: 2, TS2375: 1` | No (untouched) |
| [`src/routes/farmer/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/index.tsx) | `1` | `TS2345: 1` | No (untouched) |
| [`src/routes/farmer/repair/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/repair/$id.tsx) | `3` | `TS2339: 2, TS2375: 1` | No (untouched) |
| [`src/routes/farmer/report-breakdown.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/report-breakdown.tsx) | `6` | `TS2345: 3, TS4111: 2, TS2379: 1` | No (untouched) |
| **Total (`19` files)** | **`242`** | **`TS4111:193, TS2345:16, TS2339:11, TS2322:8, ...`** | **`0` M1-hunk errors** |

---

## 4. `M1-BV-02` — Targeted ESLint Baseline (No `--fix`)

- **Command:** `npx eslint --format json --output-file scratch/phase-15/baseline-verify-20261110/eslint-targeted.json <15 M1 app + test files>` (Exit **`1`**, **`8,695 ms`**)
- **Raw Log:** [`scratch/phase-15/baseline-verify-20261110/eslint-targeted.json`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/eslint-targeted.json)
- **Summary:** **`563` errors, `2` warnings** across the `15` M1-touched/created files (`11` completely clean `0/0`; **`2` errors located directly inside M1 diff hunks**; `561` errors + `2` warnings pre-existing outside M1 hunks).

| Target File | Errors | Warnings | Rule Breakdown | Hunk Attribution vs `HEAD` |
| :--- | :---: | :---: | :--- | :--- |
| [`src/components/admin/hour-governance-panel.tsx`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx) | `0` | `0` | Clean | New M1 file (`0/0`) |
| [`src/integrations/supabase/types.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts) | `0` | `0` | Clean | New M1 file (`0/0`) |
| [`src/lib/services/equipment.ts`](file:///d:/Projects/TerraByte/src/lib/services/equipment.ts) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`src/lib/services/notifications.ts`](file:///d:/Projects/TerraByte/src/lib/services/notifications.ts) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`src/lib/services/repair-notes.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`src/lib/services/repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`src/routes/farmer/equipment/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/index.tsx) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`src/routes/farmer/equipment/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx) | `0` | `0` | Clean | M1 modified (`0/0`) |
| [`tests/phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs) | `0` | `0` | Clean | New M1 test (`0/0`) |
| [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) | `0` | `0` | Clean | New M1 test (`0/0`) |
| [`src/lib/i18n/index.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/index.tsx) | `0` | **`1`** | `react-refresh/only-export-components` at [`L117:17`](file:///d:/Projects/TerraByte/src/lib/i18n/index.tsx#L117) | Pre-existing (`inM1Hunk = 0`) |
| [`src/lib/tb-store.ts`](file:///d:/Projects/TerraByte/src/lib/tb-store.ts) | **`44`** | `0` | `prettier/prettier: 38`, `@typescript-eslint/no-explicit-any: 6` | All `44` pre-existing (`inM1Hunk = 0`) |
| [`src/routes/admin/index.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx) | **`466`** | `0` | `prettier/prettier: 465`, `@typescript-eslint/no-explicit-any: 1` | **`1` M1-hunk error**: [`L737:7`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx#L737) `prettier/prettier` (`<HourGovernancePanel />`); `465` pre-existing |
| [`src/routes/technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx) | **`53`** | **`1`** | `prettier/prettier: 4`, `@typescript-eslint/no-explicit-any: 49`, `react-hooks/exhaustive-deps: 1` (`L1245:6`) | **`1` M1-hunk error**: [`L79:9`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L79) `prettier/prettier` (multi-line import); `52` errors + `1` warning pre-existing |
| **Total (`15` files)** | **`563`** | **`2`** | — | **`2` M1-hunk errors**, `561` pre-existing errors, `2` pre-existing warnings |

> [!NOTE]
> These measurements directly contradict [`PHASE15_M1_IMPLEMENTATION_REPORT.md#L134`](./PHASE15_M1_IMPLEMENTATION_REPORT.md#L134), which claimed `0` ESLint errors in M1 diff hunks and omitted the [`i18n/index.tsx#L117`](file:///d:/Projects/TerraByte/src/lib/i18n/index.tsx#L117) warning.

---

## 5. `M1-BV-03` — Staging Build Baseline (`npm run build:staging`)

- **Pre-Execution Inspection:** Verified [`package.json`](file:///d:/Projects/TerraByte/package.json) (`"build:staging": "vite build --mode staging"`), [`vite.config.ts`](file:///d:/Projects/TerraByte/vite.config.ts) (`@lovable.dev/vite-tanstack-config@2.25.1`, `@lovable.dev/mcp-js/stacks/tanstack/vite`, Nitro `preset: "vercel"`), [`scripts/vercel-build.mjs`](file:///d:/Projects/TerraByte/scripts/vercel-build.mjs), and `.env.staging` key names (client/build variables only; zero deploy or migration side effects).
- **Execution:** `npm run build:staging` without deleting pre-existing build directories — **Exit `0`** (`14,188 ms`).
- **Raw Log:** [`scratch/phase-15/baseline-verify-20261110/build-staging.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/build-staging.log)
- **Measured Build Metrics:**
  - Client build: **`2,153` modules transformed**, built in **`3.73 s`** into `.vercel/output/static/assets/`.
  - SSR build: **`204` modules transformed**, built in **`2.41 s`**.
  - Nitro Vercel server bundle (`.vercel/output/functions/__server.func/` + `.vercel/output/nitro.json`): built in **`1.53 s`** (`nodejs24.x` runtime, `web` entry format).
  - Non-fatal diagnostic note only: Vite deprecation tip for `vite-tsconfig-paths`.
  - Repository mutation check: **`git status` unchanged (`true`)**.

---

## 6. Docker, Port & Topology Pre-Check

Prior to creating the disposable container, Docker inventory and host ports were verified:

- **Pre-Existing Untouched Containers:**
  - `3523bc03669f` `terrabyte_phase14_m1_test` (`public.ecr.aws/supabase/postgres:17.6.1.171`, `0.0.0.0:54332`, `Exited (255)`) — **untouched**
  - `6dfa5e2eb2d2` `terrabyte_phase15_remediation_test` (`public.ecr.aws/supabase/postgres:17.11.0.011`, `0.0.0.0:54434`, `Exited (255)`) — **untouched**
  - `supabase_*_ubqgvhcfmrvnmrbllcom` (`6` healthy/running containers on `54421` / `54422`: `c1d8e03e16ac` `supabase_db_ubqgvhcfmrvnmrbllcom`, `74905a5881bf` Kong, `f2a78cacae75` GoTrue, `22b2df915e79` Realtime, `ef5c54c0c267` PostgREST, `9f9f9747fc93` Storage) — **untouched**
- **Pre-Existing Untouched Volumes:** `supabase_db_ubqgvhcfmrvnmrbllcom`, `supabase_storage_ubqgvhcfmrvnmrbllcom`.
- **New Isolated Disposable Baseline Environment:**
  - Port check: `54436` verified free before startup (`54421`/`54422` in use).
  - Volume: **`terrabyte_phase15_m1_baseline_bv_data`** (new dedicated local volume).
  - Container: **`terrabyte_phase15_m1_baseline_bv`** (ID `de66e7feaa49`, image `public.ecr.aws/supabase/postgres:17.11.0.011`, PostgreSQL `17.11`, bound strictly to `127.0.0.1:54436->5432/tcp` on `bridge` network).
  - Base Schema Bootstrap Rationale: Bare `public.ecr.aws/supabase/postgres:17.11.0.011` initializes only a minimal `auth` schema and empty `storage` schema (lacking `storage.buckets` and `storage.objects`), causing `#02`/`#04` to fail unless full Supabase `auth`/`storage` base structures exist. Instead of contacting `54422`, local schema snapshot [`scratch/phase-15/supabase_base_schemas.sql`](file:///d:/Projects/TerraByte/scratch/phase-15/supabase_base_schemas.sql) was loaded into both `postgres` and `clean_pg` (dropping the 6 pre-existing storage policies in that snapshot beforehand so `#02`/`#04` create them natively during migration replay).

---

## 7. `M1-BV-04` — Disposable PG17 Clean Migration Replay (`#01–#47`)

Chronological replay of all `47` migrations (`20260930000001_initial_schema.sql` through `20261110000000_phase15_m1_hours_lifecycle_auth.sql`) with `ON_ERROR_STOP=1` and zero modifications to any migration or seed file:

| Database | Replay Role | Result | Duration | Public Tables / RLS / Policies | Public Table Owners | App + `app_security` Routine Owners | Extension Routines in `public` | Raw Log |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- | :---: | :--- |
| **`postgres`** | `supabase_admin` (Supabase CLI / hosted parity) | **`47 / 47 PASS`** | `10,540 ms` | `25 / 25` (`rowsecurity = true`), `76` policies | **`23 supabase_admin`**, **`2 postgres`** (`equipment_hour_logs`, `equipment_hour_corrections`) | `84` total (`65 supabase_admin`, **`19 postgres`** from `#47`) | `0` (`pgcrypto`/`uuid-ossp` live in `extensions`) | [`m1-bv-04-replay-supabase-admin.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-04-replay-supabase-admin.log) |
| **`clean_pg`** | `postgres` (M1 self-verification role) | **`47 / 47 PASS`** | `10,592 ms` | `25 / 25` (`rowsecurity = true`), `76` policies | **`25 postgres`**, `0 supabase_admin` | `84` total (**`84 postgres`**, `0 supabase_admin`) | `46` (`supabase_admin`-owned `pgcrypto`/`uuid-ossp` installed into `public` by `#01` since `extensions` lacked them) | [`m1-bv-04-replay-clean-pg.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-04-replay-clean-pg.log) |

**Catalog Verification Highlights (Both Databases):**
- **`supabase_migrations.schema_migrations`:** `47` applied versions (`20260930000001` .. `20261110000000`).
- **M2–M6 Leakage Check:** **`NONE`** — zero M2–M6 tables (`maintenance_profile`, `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `external_maintenance_logs`, `preventive_alert_states`, `preventive_service_packages`, `repair_checklist_items`, `offline_mutation_receipts`) and zero `equipment.maintenance_profile` column present in either database.
- **`on_auth_user_created` Trigger:** Enabled (`tgenabled = 'O'`) on `auth.users`, bound to `public.handle_new_user()` (`OWNER TO postgres`, `SECURITY DEFINER`, `search_path = ""`).
- **`public.equipment` `relacl` Comparison (Root Cause Evidence for `M1-CRIT-01`):**
  - `postgres` DB: `{supabase_admin=arwdDxtm/supabase_admin,authenticated=ar/supabase_admin,service_role=ar/supabase_admin}` (`tableowner = supabase_admin`, mismatching `#47`'s `19` `OWNER TO postgres` functions).
  - `clean_pg` DB: `{postgres=arwdDxtm/postgres,authenticated=ar/postgres,service_role=ar/postgres}` (`tableowner = postgres`, matching `#47`'s functions).

---

## 8. `M1-BV-05` — Automated Test Baseline (`27` Suites in `tests/*.test.mjs`)

### 8.1 Side-by-Side Execution Summary (`localhost:54436`, Node `v24.12.0`)

- **Run A — `postgres` DB (`supabase_admin`-replayed `#01–#47`):**
  - Command: Sequential per-file `node --test <file>` (`30,000 ms` timeout per suite) + `26`-suite aggregate (excluding hanging suite) against `TEST_DATABASE_URL=postgresql://supabase_admin:postgres@localhost:54436/postgres`.
  - Raw Logs: [`m1-bv-05-supabase-admin-localhost.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-localhost.log), [`m1-bv-05-supabase-admin-summary.json`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-summary.json)
  - **`26`-Suite Non-Hanging Aggregate:** Exit **`1`**, **`tests 422, pass 407, fail 15, cancelled 0, skipped 0`** (`3` failing suites: `phase-15-hours-and-rls.test.mjs` `4` fail, `phase-14-live-postgres.test.mjs` `2` fail, `phase-14-m4-dropoff-lifecycle.test.mjs` `9` fail — note Node `--test` counts both failing subtests and their failing parent `test()` wrappers).
  - **Hanging Suite:** [`tests/phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) terminated with **`SIGTERM` (`TIMEOUT 30,008 ms`)** after `✖ Valid [INSERT]: Immobile Doorstep submission succeeds and persists row` threw unhandled `SQLSTATE 42501: permission denied for table equipment` inside [`fn_sync_equipment_immobility()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L846-L898) before `await client.end()` ran, leaving an open socket hanging the event loop.

- **Run B — `clean_pg` DB (`postgres`-replayed `#01–#47`):**
  - Command: `node --test tests/*.test.mjs` (`npm test` equivalent) against `TEST_DATABASE_URL=postgresql://supabase_admin:postgres@localhost:54436/clean_pg`.
  - Raw Log: [`m1-bv-05-clean-pg-localhost.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-clean-pg-localhost.log)
  - **Result:** Exit **`0`**, **`tests 443, pass 443, fail 0, cancelled 0, skipped 0`** in **`4,365.98 ms`** (`4,422 ms` total wall time). Separate single-file execution of [`tests/phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) on `clean_pg` confirmed **`tests 21, pass 21, fail 0`** (`649.17 ms`), completing the exact `422 + 21 = 443` item total.
  - **Initial `127.0.0.1` Host-Check Disclosure:** An initial run using `127.0.0.1:54436` (logs preserved in [`m1-bv-05-supabase-admin-tests.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-tests.log) and [`m1-bv-05-clean-pg-tests.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-clean-pg-tests.log)) failed [`tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333) (`Zero remote database operation invariant`), which hardcodes `DB_URL.includes("127.0.0.1:54332") || DB_URL.includes("localhost")`. Re-running with `localhost:54436` against the same container produced the clean baseline comparison below.

### 8.2 Complete `27`-Suite Baseline Matrix (`localhost:54436`)

| # | Test Suite (`tests/`) | `postgres` (`supabase_admin`) Status | `postgres` (`pass`/`fail`/`tests`) | `postgres` Time | `clean_pg` (`postgres`) Status |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) | **`FAIL`** | `2 / 4 / 6` | `578 ms` | **`PASS`** *(part of `443/443`)* |
| 2 | [`phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs) | **`PASS`** | `7 / 0 / 7` | `351 ms` | **`PASS`** |
| 3 | [`phase-14-live-postgres.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs) | **`FAIL`** | `20 / 2 / 22` | `1,031 ms` | **`PASS`** |
| 4 | [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs) | **`TIMEOUT`** | `—` (`SIGTERM`, `19` subtests passed + `1` failed before hang) | `30,008 ms` | **`PASS`** (`21 / 0 / 21`, `649 ms`) |
| 5 | [`phase-14-m4-dropoff-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs) | **`FAIL`** | `9 / 9 / 18` | `765 ms` | **`PASS`** |
| 6 | [`phase-14-m5-dispatch.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m5-dispatch.test.mjs) | **`PASS`** | `15 / 0 / 15` | `704 ms` | **`PASS`** |
| 7 | [`auth-production-compatibility.test.mjs`](file:///d:/Projects/TerraByte/tests/auth-production-compatibility.test.mjs) | **`PASS`** | `10 / 0 / 10` | `150 ms` | **`PASS`** |
| 8 | [`cleanup-verification.test.mjs`](file:///d:/Projects/TerraByte/tests/cleanup-verification.test.mjs) | **`PASS`** | `6 / 0 / 6` | `132 ms` | **`PASS`** |
| 9 | [`diagnostics-contract.test.mjs`](file:///d:/Projects/TerraByte/tests/diagnostics-contract.test.mjs) | **`PASS`** | `5 / 0 / 5` | `134 ms` | **`PASS`** |
| 10 | [`i18n-dictionary-parity.test.mjs`](file:///d:/Projects/TerraByte/tests/i18n-dictionary-parity.test.mjs) | **`PASS`** | `11 / 0 / 11` | `176 ms` | **`PASS`** |
| 11 | [`parts-desk.test.mjs`](file:///d:/Projects/TerraByte/tests/parts-desk.test.mjs) | **`PASS`** | `78 / 0 / 78` | `288 ms` | **`PASS`** |
| 12 | [`parts-matching.test.mjs`](file:///d:/Projects/TerraByte/tests/parts-matching.test.mjs) | **`PASS`** | `4 / 0 / 4` | `195 ms` | **`PASS`** |
| 13 | [`phase-13-auth-review-security.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-auth-review-security.test.mjs) | **`PASS`** | `9 / 0 / 9` | `307 ms` | **`PASS`** |
| 14 | [`phase-13-db-invariants.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs) | **`PASS`** | `36 / 0 / 36` | `211 ms` | **`PASS`** |
| 15 | [`phase-13-demo-remediation.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-demo-remediation.test.mjs) | **`PASS`** | `10 / 0 / 10` | `139 ms` | **`PASS`** |
| 16 | [`phase-13-handover-and-collection.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-handover-and-collection.test.mjs) | **`PASS`** | `11 / 0 / 11` | `203 ms` | **`PASS`** |
| 17 | [`phase-13-kyc-and-skills.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-kyc-and-skills.test.mjs) | **`PASS`** | `20 / 0 / 20` | `187 ms` | **`PASS`** |
| 18 | [`phase-13-milestone6-integration-e2e.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-milestone6-integration-e2e.test.mjs) | **`PASS`** | `5 / 0 / 5` | `182 ms` | **`PASS`** |
| 19 | [`phase-13-quote-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-quote-lifecycle.test.mjs) | **`PASS`** | `12 / 0 / 12` | `289 ms` | **`PASS`** |
| 20 | [`phase-13-reviews-and-ratings.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-reviews-and-ratings.test.mjs) | **`PASS`** | `13 / 0 / 13` | `200 ms` | **`PASS`** |
| 21 | [`phase-13-workshop-management.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-workshop-management.test.mjs) | **`PASS`** | `12 / 0 / 12` | `137 ms` | **`PASS`** |
| 22 | [`phase-14-db-invariants.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-db-invariants.test.mjs) | **`PASS`** | `33 / 0 / 33` | `150 ms` | **`PASS`** |
| 23 | [`phase-14-intake-and-immobile.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-intake-and-immobile.test.mjs) | **`PASS`** | `7 / 0 / 7` | `163 ms` | **`PASS`** |
| 24 | [`phase-14-routing-and-matching.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-routing-and-matching.test.mjs) | **`PASS`** | `15 / 0 / 15` | `209 ms` | **`PASS`** |
| 25 | [`profile-security-architecture.test.mjs`](file:///d:/Projects/TerraByte/tests/profile-security-architecture.test.mjs) | **`PASS`** | `30 / 0 / 30` | `191 ms` | **`PASS`** |
| 26 | [`route-estimate.test.mjs`](file:///d:/Projects/TerraByte/tests/route-estimate.test.mjs) | **`PASS`** | `21 / 0 / 21` | `893 ms` | **`PASS`** |
| 27 | [`visual-defect-frontend.test.mjs`](file:///d:/Projects/TerraByte/tests/visual-defect-frontend.test.mjs) | **`PASS`** | `6 / 0 / 6` | `199 ms` | **`PASS`** |

---

## 9. Known Independent Review Findings Re-Evaluation (`M1-CRIT-01` .. `M1-LOW-01`)

All live SQL probes below ran inside rollback-only transactions (`BEGIN; ... ROLLBACK;` with savepoints) against `clean_pg`, leaving database state completely clean and logged to [`scratch/phase-15/baseline-verify-20261110/m1-bv-findings-probes.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-findings-probes.log).

| ID | Re-Evaluation Verdict | Verified Empirical & Source Evidence |
| :---: | :---: | :--- |
| **`M1-CRIT-01`** | **`Reproduced`** | On `supabase_admin`-replayed `postgres`, `#01–#46` left `23` tables owned by `supabase_admin` (including `equipment`, `relacl = {supabase_admin=arwdDxtm/supabase_admin,authenticated=ar/supabase_admin,service_role=ar/supabase_admin}`) while `#47` created `2` tables + `19` functions owned by non-`BYPASSRLS` role `postgres` without transferring `equipment` or pre-M1 table ownership (`REVOKE` removed `#03`'s `service_role` grant on `equipment`). Result: **`407 / 422 PASS` (`15` failures)** with `SQLSTATE 42501: permission denied for table equipment` across `record_equipment_hours`, `create_breakdown_repair_request`, `submit_workshop_dropoff_repair`, `fn_sync_equipment_immobility`, and `TEST-15-01B(f)`, plus **`30,008 ms` `SIGTERM` hang** in [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs). |
| **`M1-HIGH-01`** | **`Reproduced`** | Calling [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2667-L2702) as an authenticated `repair_facilities` owner inside `clean_pg` routed to anonymization (`L2685`) and executed `DELETE FROM public.facility_memberships WHERE technician_profile_id = v_profile.id` (`L2701`), deterministically tripping Phase 13 trigger [`guard_owner_membership_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L238-L246) with `SQLSTATE 23503: CANNOT_DELETE_FACILITY_OWNER: Facility owner membership cannot be deleted while facility exists. Transfer ownership first.` |
| **`M1-HIGH-02`** | **`Reproduced`** *(with trigger nuance)* | Assigned `technician` on a `'REQUESTED'` repair: `record_equipment_hours()`, `request_equipment_hour_correction()`, and direct `INSERT INTO repair_notes` properly rejected (`42501`), whereas **all 5 sibling write paths succeeded on `'REQUESTED'`**: (1) [`create_quote_atomic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104120000_complete_phase9_realtime_and_eta.sql#L632) succeeded and transitioned repair to `'QUOTE_PENDING'`; (2) direct `INSERT INTO quotes` succeeded (`'PENDING'`); (3) [`request_service_centre_part()`](file:///d:/Projects/TerraByte/supabase/migrations/20261104110000_complete_phase9_parts_desk_rpcs.sql#L395) succeeded (`'PENDING'`); (4) [`record_load_test_signoff()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L1607) succeeded; (5) [`claim_repair_visual_diagnostic()`](file:///d:/Projects/TerraByte/supabase/migrations/20261103120000_phase11_visual_defect_diagnostics.sql#L78-L87) succeeded (`PROCESSING`, `attempt: 1`), backed by [`VisualDefectDiagnosticViewer`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L807-L817) rendered in `'REQUESTED'`. Additionally, direct authenticated `UPDATE public.repair_requests`: farmer `SET status = 'IN_PROGRESS'` succeeded directly; assigned tech `SET status = 'COMPLETED'` alone is blocked by `20261106160000`'s `guard_repair_completion_load_test()` (`22000 CANNOT_COMPLETE_WITHOUT_LOAD_TEST`), **but after calling `record_load_test_signoff()` on `'REQUESTED'`, direct tech `UPDATE repair_requests SET status = 'COMPLETED'` succeeded, leaving `0` `service_history` rows and `equipment.status` stuck at `'In Repair'`**. |
| **`M1-MED-01`** | **`Reproduced`** *(Part 1 confirmed; Part 2 DDL vs runtime nuance)* | **Part 1 (Confirmed):** Calling [`decline_repair_request()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2544-L2547) as `admin` (`737a1fd4...`) on a repair assigned to tech (`565eb86d...`) recorded `declined_by = ["737a1fd4-5f6f-40b1-b160-315b1e4d3d92"]` (admin UUID instead of assigned technician UUID). **Part 2 (Nuance):** `#47` SQL DDL at [`L1932`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1932), [`L2201`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2201), [`L2356`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2356), [`L2487`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2487), and [`L2593`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2593) explicitly grants `TO authenticated` without `service_role` (inconsistent with `L1766`/`L2757`/`L3043`), though `#03`'s default privileges left `proacl = {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}` intact at runtime on both `postgres` and `clean_pg`. |
| **`M1-MED-02`** | **`Reproduced`** | Submitting a demo farmer downward hour correction generated `1` broadcast `/admin` notification (`recipient_role='admin', recipient_user_id=NULL, link_target='/admin'`); calling [`reset_demo_data()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2901-L2913) immediately afterward returned `notifications_deleted: 0` and left the broadcast `/admin` notification (`cnt: 1, links: ['/admin']`) orphaned. Verified [`seed.sql#L139-L161`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L161) (`Kubota DC-68G`/`Kirloskar KDS 5HP` vs `#47`'s `VST Shakti 130 DI`/`John Deere W70`) and [`seed.sql#L532`](file:///d:/Projects/TerraByte/supabase/seed.sql#L532) (`ON CONFLICT (part_number)`) mismatch directly. |
| **`M1-MED-03`** | **`Reproduced`** | Inserting an `equipment_hour_logs` row on Farmer 1's tractor attributed `submitted_by = cleanReviewer` (an account with zero `repair_requests`/`quotes`/`notes` dependencies) and calling [`delete_user_account()`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2717-L2724) as `cleanReviewer` hard-deleted Farmer 1's hour log (`surviving count = 0`) instead of nullifying `submitted_by` / restricting `DELETE` to owned equipment. |
| **`M1-MED-04`** | **`Reproduced`** | Directly verified all **6** inaccuracies (plus `1` ESLint hunk delta from `M1-BV-02`): [`Report#L12`](./PHASE15_M1_IMPLEMENTATION_REPORT.md#L12) omits `supabase_admin` failure caveat; [`Report#L65`](./PHASE15_M1_IMPLEMENTATION_REPORT.md#L65) omits `service_role` execute grant present at [`#47:191`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L191); [`Report#L134`](./PHASE15_M1_IMPLEMENTATION_REPORT.md#L134) claims `0 warnings` (`i18n/index.tsx:117` has `1` warning) and `0` ESLint hunk errors (`2` `prettier/prettier` hunk errors confirmed in `M1-BV-02`); [`Report#L108`](./PHASE15_M1_IMPLEMENTATION_REPORT.md#L108) & [`Checklist#L30-L33`](./PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L30) refer to `"LogHoursDialog"` / `"modal"` when [`$id.tsx#L391-L463`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L391-L463) renders an inline `<Card>`; [`Checklist#L45`](./PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L45) asks testers to test M4 checklists in M1; [`Checklist#L57`](./PHASE15_M1_MANUAL_TESTING_CHECKLIST.md#L57) omits client [`rejectCancellation()`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L686-L735). |
| **`M1-LOW-01`** | **`Reproduced`** | Static search across `src/` and `tests/` confirmed [`createServiceHistoryFromRepair()`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts#L69) has **`0` callers**; [``farmer/equipment/$id.tsx#L99-L101``](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L99-L101) and [`hour-governance-panel.tsx#L42-L43`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L42-L43) contain `.catch(() => [])`; hardcoded English validation toasts/UI strings remain in [`$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L172-L203), [`equipment/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/index.tsx#L82-L125), [`hour-governance-panel.tsx`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L85-L114), [`technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L2455-L2488), and [`farmer/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/index.tsx#L71-L138). |

---

## 10. Environment, Container & Remote Isolation Proof

- **`terrabyte_phase14_m1_test` (`54332`):** Remained `Exited (255) 20 hours ago`; never started or queried.
- **`terrabyte_phase15_remediation_test` (`54434`):** Remained `Exited (255) 2 hours ago`; never started or queried.
- **`supabase_*_ubqgvhcfmrvnmrbllcom` (`54421` / `54422`):** All `6` containers untouched; base schema snapshot loaded exclusively from local [`scratch/phase-15/supabase_base_schemas.sql`](file:///d:/Projects/TerraByte/scratch/phase-15/supabase_base_schemas.sql).
- **Pre-Existing Volumes (`supabase_db_ubqgvhcfmrvnmrbllcom`, `supabase_storage_ubqgvhcfmrvnmrbllcom`):** Untouched.
- **Hosted Remotes:** Staging (`ubqgvhcfmrvnmrbllcom`) and Production (`hwdrypkvszwrcraujctw`) were never contacted; zero `supabase db push`, `supabase migration up`, `--linked`, or remote management API commands ran.

---

## 11. Exact Commands, Outputs & Scratch Evidence Inventory

All raw outputs reside inside gitignored [`scratch/phase-15/baseline-verify-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110):

| Artifact Path (`scratch/phase-15/baseline-verify-20261110/`) | Size (Bytes) | Exact Source Command / Purpose |
| :--- | :---: | :--- |
| [`tsc.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/tsc.log) | `52,931` | `npx tsc --noEmit` (Exit `2`, `242` errors / `19` files, `14,678 ms`) |
| [`eslint-targeted.json`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/eslint-targeted.json) | `383,991` | `npx eslint --format json` across `15` M1 app + test files (`563` errors, `2` warnings, `8,695 ms`) |
| [`build-staging.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/build-staging.log) | `31,387` | `npm run build:staging` (`vite build --mode staging`, Exit `0`, `14,188 ms`) |
| [`m1-bv-04-replay-supabase-admin.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-04-replay-supabase-admin.log) | `3,595` | `M1-BV-04` chronological `#01–#47` replay on `postgres` DB as `supabase_admin` (`47/47 PASS`, `10,540 ms`) |
| [`m1-bv-04-replay-clean-pg.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-04-replay-clean-pg.log) | `3,040` | `M1-BV-04` chronological `#01–#47` replay on `clean_pg` DB as `postgres` (`47/47 PASS`, `10,592 ms`) |
| [`m1-bv-05-supabase-admin-localhost.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-localhost.log) | `132,908` | `M1-BV-05A` per-file (`30 s` timeout) + `26`-suite aggregate on `localhost:54436/postgres` (`407/422 PASS` + `TIMEOUT` on `m3`) |
| [`m1-bv-05-supabase-admin-summary.json`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-summary.json) | `8,036` | Machine-parsed `27`-suite metrics & `26`-suite aggregate for `localhost:54436/postgres` |
| [`m1-bv-05-clean-pg-localhost.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-clean-pg-localhost.log) | `47,427` | `M1-BV-05B` full `node --test tests/*.test.mjs` on `localhost:54436/clean_pg` (`443/443 PASS`, `4,422 ms`) |
| [`m1-bv-05-supabase-admin-tests.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-tests.log) | `73,668` | Initial `127.0.0.1:54436/postgres` run (preserved for transparency; includes `127.0.0.1` vs `localhost` check) |
| [`m1-bv-05-clean-pg-tests.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-clean-pg-tests.log) | `48,517` | Initial `127.0.0.1:54436/clean_pg` run (`441/443` due solely to [`phase-14-m4-dropoff-lifecycle.test.mjs#L1333`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333) `localhost` string check) |
| [`m1-bv-findings-probes.log`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-findings-probes.log) | `5,580` | Rollback-only live SQL probes against `clean_pg` (`M1-HIGH-01`, `M1-HIGH-02`, `M1-MED-01`, `M1-MED-02`, `M1-MED-03`) |

---

## 12. Final Git Status & Uncommitted Change Inventory

Re-verified after completing every check, test suite, build, and live probe:

- **Branch / `HEAD`:** `phase-15` at `034c3778fefba25164ee73c19572b6906851c969`
- **Staged Index:** `<EMPTY>`
- **Unstaged Modified (`23`) & Deleted (`0`) Files:** Exact match with Starting-State Verification (`git diff --stat`: `23 files changed, 1747 insertions(+), 755 deletions(-)` — zero application, migration, seed, config, or test files edited during baseline verification).
- **Untracked Paths (`6` prefixes):** Identical set plus this single newly created report [`docs/audits/phase-15/PHASE15_M1_BASELINE_VERIFICATION_REPORT.md`](./PHASE15_M1_BASELINE_VERIFICATION_REPORT.md).

---

## 13. Preserved Disposable DB & Artifacts

Per task preservation rules, the isolated verification container, volume, and scratch evidence were **left intact** for subsequent remediation debugging:

- **Docker Container:** `terrabyte_phase15_m1_baseline_bv` (`de66e7feaa49`, `Up (healthy)`, `127.0.0.1:54436->5432/tcp`)
  - `postgresql://supabase_admin:postgres@localhost:54436/postgres` (`supabase_admin`-replayed `#01–#47`)
  - `postgresql://supabase_admin:postgres@localhost:54436/clean_pg` (`postgres`-replayed `#01–#47`)
- **Docker Volume:** `terrabyte_phase15_m1_baseline_bv_data`
- **Evidence Directories:**
  - [`scratch/phase-15/baseline-verify-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110) (`11` log/JSON files)
  - [`scratch/phase-15/quarantine-interrupted-20261110/`](file:///d:/Projects/TerraByte/scratch/phase-15/quarantine-interrupted-20261110) (`60` recursive files preserved intact)

---

## 14. Recommended Readiness Decision

1. **Verdict:** **DO NOT SIGN OFF PHASE 15 M1.** Do **not** begin M2 or expose Staging (`ubqgvhcfmrvnmrbllcom`) / Production (`hwdrypkvszwrcraujctw`).
2. **Trustworthy Baseline Established:** The Controlled R2 step `4765` checkpoint cleanly reproduces the dual-topology split (`443 / 443 PASS` when owned by `postgres` vs `407 / 422 PASS` + `15` failures + `phase-14-m3-live-db.test.mjs` infinite hang when owned by `supabase_admin`) as well as all `8` findings in [`PHASE15_M1_INDEPENDENT_REVIEW.md`](./PHASE15_M1_INDEPENDENT_REVIEW.md).
3. **Recommended Next Authorized Step (M1 Remediation Only, Exact Priority Order):**
   1. **`M1-CRIT-01`:** Align table/sequence ownership across `supabase_admin`-owned and `postgres`-owned `#01–#46 -> #47` topologies inside `#47` without weakening RLS or `equipment` DAC revocations; eliminate the `42501` hang cleanly.
   2. **`M1-HIGH-01` & `M1-MED-03`:** Fix facility-owner handling in `delete_user_account()` while honoring Phase 13 Invariant B, restrict hard-delete `DELETE` strictly to owned `equipment_id`s with `SET NULL` anonymization on cross-owner rows, and add an automated facility-owner test to [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs).
   3. **`M1-HIGH-02`:** Lock `'REQUESTED'` pre-acceptance across sibling RPCs/policies/UI (`create_quote_atomic()`, `Quotes` INSERT policy, `request_service_centre_part()`, `record_load_test_signoff()`, `claim_repair_visual_diagnostic()` / `<VisualDefectDiagnosticViewer>`) and govern direct `repair_requests` lifecycle mutations (`status`, `COMPLETED` bypass) cleanly alongside [`rejectCancellation()`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L686-L735).
   4. **`M1-MED-01`, `M1-MED-02`, `M1-MED-04`, `M1-LOW-01`, & `M1-BV-02` M1 Hunks:** Fix admin `decline_repair_request()` attribution + SQL `service_role` grant consistency, clean demo `/admin` broadcast notifications inside `reset_demo_data()` (plus `seed.sql` alignment if authorized), format the `2` M1-hunk Prettier lines ([`admin/index.tsx#L737`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx#L737), [`technician/job/$id.tsx#L79`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L79)), clean up `createServiceHistoryFromRepair()` / `.catch(() => [])` / UI i18n keys, and synchronize [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](./PHASE15_M1_IMPLEMENTATION_REPORT.md) + [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](./PHASE15_M1_MANUAL_TESTING_CHECKLIST.md).
   5. **Exit Gate Re-Verification:** Re-verify across **three** disposable PG17 modes (`supabase_admin` clean `#01–#47`, `postgres` clean `#01–#47`, and `#01–#46 -> #47` upgrade) with `0` failures, `0` skips, `0` hangs, clean `build:staging` + `build:production`, `0` M1-hunk TS/ESLint errors, and `0` M2 schema leaks.
