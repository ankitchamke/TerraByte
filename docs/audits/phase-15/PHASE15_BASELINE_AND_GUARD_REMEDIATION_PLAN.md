# TerraByte Phase 15 — Baseline Migration Remediation, Scoped Guard Threat Model & M1 Amendment Plan

> [!IMPORTANT]
> **STRICTLY PLANNING & FINAL PRE-AUTHORIZATION DELIVERABLE — ZERO MUTATIONS PERFORMED**:  
> This document incorporates Project Owner direction (**Option B**: preserve the chronological `46`-migration history and repair clean-install compatibility; pull [`submit_workshop_dropoff_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261108223000_phase14_m4_concurrency_and_admin_integrity.sql#L15-L195) hardening forward into **M1**) and resolves every technical finding requested for final pre-implementation review.
> - **Repository & Database State Untouched**: Zero `.sql` migrations, TypeScript/application files, `.test.mjs` suites, [`.planning/*`](file:///d:/Projects/TerraByte/.planning/STATE.md) files, [`PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md), or Git commits/refs were modified.
> - **Preserved Verification Artifacts**: `terrabyte_phase14_m1_test` (`127.0.0.1:54332`, PostgreSQL `17.6`), [`scratch/phase-15/clean-baseline-verify/`](file:///d:/Projects/TerraByte/scratch/phase-15/clean-baseline-verify/), remote Staging (`ubqgvhcfmrvnmrbllcom`), and remote Production (`hwdrypkvszwrcraujctw`) remain completely untouched.
> - **Gate Status**: **PAUSED / AWAITING OWNER REVIEW & AUTHORIZATION** for (1) Option-B historical compatibility commit, (2) [`PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) M1 amendments (§5 below), and (3) Phase 15 M1 implementation start.

| Audit Metadata | Verified Evidence |
| :--- | :--- |
| **Branch & Repository State** | `phase-15` (all `46` migrations [`20260930000001_initial_schema.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql) .. [`20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261109000000_phase14_m5_manual_dispatch_and_reassignment.sql)) |
| **Supabase CLI Inspected** | Supabase CLI `3.0.0` (`supabase migration list`, `supabase migration up`, `supabase migration repair`, `supabase db push` `--help` verified directly) |
| **Local PG17 Inspected** | `terrabyte_phase14_m1_test` (`PostgreSQL 17.6`, `127.0.0.1:54332`, read via `BEGIN READ ONLY ... COMMIT`) — `23` `public` tables, `71` functions (`70` `public` + `1` `app_security`), `21` triggers |
| **Primary Plan Targeted** | [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) (`D1–D10`, Option A, Uniform `'REQUESTED'` lock, `decline_repair_request()`, `B1–B4`, `Gaps 5–9`) |
| **Placement Policy** | Strictly placed under `docs/audits/phase-15/` per [`AGENTS.md`](file:///d:/Projects/TerraByte/AGENTS.md) |

---

## Executive Summary & Prioritized Blocker Register

Direct catalog inspection of `terrabyte_phase14_m1_test`, clean-baseline PG17 replay diagnostics, full repo dependency scans across [`src/`](file:///d:/Projects/TerraByte/src), [`tests/`](file:///d:/Projects/TerraByte/tests), and [`scripts/`](file:///d:/Projects/TerraByte/scripts), and Supabase CLI `3.0.0` verification confirm five decisive findings:

1. **Historical Compatibility (`Option B`) & Supabase CLI `v3.0.0`**: Six chronological clean-replay defects (`BLK-A01`–`BLK-A06`) are repaired cleanly by editing **5** historical files (`#01` [fixing both `BLK-A01` failing at `#10` and `BLK-A02` at `#21` via Option 2A without modifying `#21`], `#11`, `#27`, `#30`, and `#33`). Because Supabase CLI `3.0.0` matches migration history strictly by `YYYYMMDDHHMMSS` `version` timestamps in `supabase_migrations.schema_migrations` (`version > max(applied_version)` by default), **modified historical files do NOT re-execute on already-applied environments**. Historical edits cleanly repair fresh installs and unapplied remote migrations (such as `#30`/`#33` on Production), while M1's forward migration guarantees idempotent parity on already-applied environments. Never use `--include-all` blindly against partially migrated or divergent remotes (`§1`).
2. **Operation-Scoped `terrabyte.equipment_op` Capability Architecture**: Bare `CURRENT_USER = 'postgres'` inside [`guard_equipment_mutation()`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md#L489-L494) grants ambient bypass to `14` unrelated `postgres`-owned functions. Replacing bare `CURRENT_USER` with a **three-layer defense-in-depth contract** — Layer 1 `SECURITY INVOKER` `CURRENT_USER = 'postgres'`, Layer 2 `OWNER TO postgres` `SECURITY DEFINER` RPCs using nested-safe PL/pgSQL subblock `set_config('terrabyte.equipment_op', ..., true)` save/restore, and Layer 3 strict per-operation column-change and invariant allowlists — defeats all seven attack, nesting, rollback, and marker-reuse vectors `(a)–(g)` (`§2`).
3. **Live `public.equipment` DAC Gap & Zero `service_role` App Dependency**: PG17 [`pg_class.relacl`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000003_grant_permissions.sql#L6-L22) currently grants blanket `ALL` (`arwdDxtm`: `28` table privileges, `208` column privileges) on `public.equipment` to `anon`, `authenticated`, and `service_role`, AND `pg_default_acl` for both `postgres` and `supabase_admin` auto-grants `ALL` on every newly created `public` table. Repo-wide inspection proves **zero `supabaseAdmin`/`service_role` queries write or read `public.equipment`**, enabling Phase 13 `technician_profiles`-style `REVOKE` hardening across `anon`, `authenticated`, and `service_role` in M1 (`§3`).
4. **Exact `70` vs `71` Function Ownership Reconciliation & M1 `BLK-B01` Move**: Earlier reporting of `70` functions counted only `public`; full catalog inspection accounts for **`71` functions (`70 public + 1 app_security`)**: **`14 postgres`** + **`57 supabase_admin`**. Only **`submit_workshop_dropoff_repair()`** executes `UPDATE public.equipment` as `supabase_admin`, confirming it **must move from M3 to M1** (`BLK-B01`). Active-state `repair_requests.status` writers (`create_quote_atomic`, `revise_quote_atomic`, `acceptRepair`, etc.) are preserved cleanly without deadlock or `42501` via M1 `fn_sync_equipment_immobility()` short-circuiting. Pre-existing Phase 13 KYC/skill/rating `supabase_admin` vs [`guard_technician_profile_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) mismatch (`BLK-B04`) is documented cleanly as tracked Phase 13 debt (`§4`).
5. **Exact M1 Amendment Specification**: Section-by-section specification for amending [`PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) plus automated (`Clean-Baseline Replay Gate`, `TEST-15-01A..E`, `0` edits to existing test files) and manual regression plans (`§§5–7`).

### Prioritized Blocker Register

| Blocker ID | Domain | Severity | Target Object / Migration | Root Cause Summary | Impact if Unremediated |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **`BLK-B01`** | **Part B (M1)** | **CRITICAL** | [`submit_workshop_dropoff_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261108223000_phase14_m4_concurrency_and_admin_integrity.sql#L176-L178) & [`PHASE15_IMPLEMENTATION_PLAN.md §7.2`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md#L476) | Owned by `supabase_admin` (`proowner`), directly executes `UPDATE public.equipment SET status = 'In Repair'`, while plan leaves forward hardening in **M3**. | **Immediately breaks all Phase 14 Workshop Drop-Off intake (`SQLSTATE 42501`) when M1 activates `guard_equipment_mutation()`.** |
| **`BLK-A01`** | **Part A** | **CRITICAL** | [`20260930000001#L66-76`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql#L66-L76) & `#10` [`20261001151200#L16-38`](file:///d:/Projects/TerraByte/supabase/migrations/20261001151200_restore_supabase_auth_rls_helpers.sql#L16-L38) | `profiles.email` & `profiles.clerk_user_id` exist in live DBs & `#09`–`#37` SQL, but were omitted from `#01`. Eager `LANGUAGE sql` binding halts clean replay at `#10`. | **Clean PG17 replay aborts at migration `10/46` (`SQLSTATE 42703: column "clerk_user_id" does not exist`).** |
| **`BLK-A02`** | **Part A** | **CRITICAL** | [`20261004100000#L17-45,99,125,141`](file:///d:/Projects/TerraByte/supabase/migrations/20261004100000_phase5_4_cancellation_approval_foundation.sql#L17-L45) | Adds `'CANCELLATION_REQUESTED'` to `public.repair_status` inside a transaction and uses it immediately in a partial index & RLS policies within the same TX. | **Clean PG17 replay aborts at migration `21/46` (`SQLSTATE 55P04`).** |
| **`BLK-A03`** | **Part A** | **CRITICAL** | [`20261101140000#L34,49`](file:///d:/Projects/TerraByte/supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql#L34) | Two RLS `CREATE POLICY` clauses evaluate `p.role IN ('admin', 'service_centre')`, forcing PG to parse `'service_centre'` as `public.user_role` (`farmer \| technician \| admin`). | **Clean PG17 replay aborts at migration `33/46` (`SQLSTATE 22P02`).** |
| **`BLK-B02`** | **Part B (M1)** | **CRITICAL** | `guard_equipment_mutation()` & `public.equipment` DAC (`#03` `pg_default_acl`) | Pure `CURRENT_USER = 'postgres'` creates ambient bypass across `14` unrelated `postgres` functions; `equipment` and `public` `pg_default_acl` grant `ALL` to `anon`/`authenticated`/`service_role`. | **Confused-deputy bypass surface + over-permissive table/column grants on `equipment` and all new M1–M5 tables.** |
| **`BLK-A04`** | **Part A** | **HIGH** | [`20261029100000#L478-497`](file:///d:/Projects/TerraByte/supabase/migrations/20261029100000_phase9_1_parts_pickup.sql#L478-L497) | Seed `INSERT` omits `service_centre_id`, specifies invalid `ON CONFLICT (part_number)` (`UNIQUE` is `(service_centre_id, part_number)`), and assumes Nagpur profile `...0003-...0001` exists. | **Clean PG17 replay aborts at migration `27/46` (`SQLSTATE 42P10` / `23503`).** |
| **`BLK-A05`** | **Part A** | **HIGH** | [`20261031170000#L250-259`](file:///d:/Projects/TerraByte/supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql#L250-L259) | Unconditional `INSERT INTO service_centre_parts` referencing missing demo admin profile `...0003-...0001`. | **Clean PG17 replay aborts at migration `30/46` (`SQLSTATE 23503`).** |
| **`BLK-B03`** | **Part B (M1)** | **HIGH** | `repair-requests.ts#L318,612,867,2391` + [`declineRepairRequest`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L1308-L1413) + `fn_sync_equipment_immobility()` | M1 revokes technician `UPDATE` RLS & `status` DAC on `equipment`; any client split-write or inverted `repair_requests -> equipment` lock order breaks (`42501`) or deadlocks (`40P01`). | **Broken breakdown intake/completion/cancellation/decline or concurrent lock inversion.** |
| **`BLK-B04`** | **Part B (Latent Ph 13)** | **MEDIUM** | [`guard_technician_profile_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) + 5 Phase 13 RPCs (`supabase_admin`) | Trigger requires `CURRENT_USER = 'postgres'`, while `verify_technician_kyc`, `approve_technician_skill`, `dismiss_technician_skill`, `recalculate_technician_rating`, and `admin_set_technician_verification` are owned by `supabase_admin`. | **Pre-existing Phase 13 latent failure (`42501`) on KYC/skill/rating updates whenever non-superuser executes them without `OWNER TO postgres`.** |
| **`BLK-A06`** | **Part A** | **MEDIUM** | [`20261001153500#L9`](file:///d:/Projects/TerraByte/supabase/migrations/20261001153500_set_demo_users_password.sql#L9) | Calls unqualified `crypt(...)` / `gen_salt(...)`; Supabase installs `pgcrypto` in schema `extensions`. | **Clean replay fails (`42883`) if run under strict `search_path` excluding `extensions`.** |
| **`BLK-ENV01`** | **Env Drift** | **MEDIUM** | [`supabase/.temp/remote_migrations.json`](file:///d:/Projects/TerraByte/supabase/.temp/remote_migrations.json) vs [`PRODUCTION_REPLACEMENT_DISCOVERY.md`](file:///d:/Projects/TerraByte/docs/audits/production-cutover/PRODUCTION_REPLACEMENT_DISCOVERY.md#L76-L118) | Cached local JSON disagrees on `#21`/`#30`/`#35`–`#37` and lists legacy orphans (`20261001100255/308/632`, `20261102100000`), while `terrabyte_phase14_m1_test` lacks `supabase_migrations` schema. | **Wrong repair or skipped migration if operator trusts stale `.temp` file instead of live DB inspection.** |

---

## 1. Historical Migration Compatibility, CLI `v3.0.0` Mechanics & Verification Runbook

### 1.1 Option-B Clean-Install Historical Defects & Proposed Repairs

Under Owner-approved **Option B**, all `46` repository filenames and timestamps remain unchanged in chronological order, and clean-install compatibility defects are resolved cleanly in **one forward Git commit** (never rebasing, amending, or force-pushing pushed history per [`AGENTS.md`](file:///d:/Projects/TerraByte/AGENTS.md)):

| Blocker | Exact Affected File(s) & Lines | Root Cause & Downstream References | Option-B Surgical Repair *(Planning Spec — Not Yet Applied)* |
| :---: | :--- | :--- | :--- |
| **`BLK-A01`** | [`20260930000001_initial_schema.sql#L66-76`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql#L66-L76) | `profiles.email` & `profiles.clerk_user_id` exist in live PG17 (`terrabyte_phase14_m1_test`) and are eagerly resolved by `#10` (`LANGUAGE sql` `current_profile_id()`, `current_user_role()`, policy), `#12` (`LANGUAGE sql`), `#13` (`idx_profiles_email`), `#35` (`INSERT INTO profile_auth_secrets SELECT ... email, demo_code, clerk_user_id FROM profiles`), plus runtime PL/pgSQL in `#09`, `#17`, `#18`, `#19`, `#22`, `#26`, `#28`, `#36`, `#37`. [`tests/profile-security-architecture.test.mjs#L139-151`](file:///d:/Projects/TerraByte/tests/profile-security-architecture.test.mjs#L139-L151) asserts `#35` backfill columns. | Restore `email TEXT` and `clerk_user_id TEXT UNIQUE` inside `#01`'s `CREATE TABLE public.profiles`. Zero edits to `#09`–`#37` or `#35` tests; add idempotent M1 verification guard (`ADD COLUMN IF NOT EXISTS` no-op check) for defense-in-depth. |
| **`BLK-A02`** | [`20261004100000_phase5_4_cancellation_approval_foundation.sql#L17-45,99,125,141`](file:///d:/Projects/TerraByte/supabase/migrations/20261004100000_phase5_4_cancellation_approval_foundation.sql#L17-L45) | Adds `'CANCELLATION_REQUESTED'` via `ALTER TYPE ... ADD VALUE` and references it in partial index & `CREATE POLICY` inside the same CLI transaction (`55P04`). | **Option 2A**: Include `'CANCELLATION_REQUESTED'` (`BEFORE 'CANCELLED'`) inside `#01`'s `CREATE TYPE public.repair_status AS ENUM (...)`, leaving `#21`'s idempotent `IF NOT EXISTS (...) ALTER TYPE ...` guard untouched (resolves `FALSE`, `0` `ALTER TYPE` executed in `#21`, preserves `46`-file history). |
| **`BLK-A03`** | [`20261101140000_phase9_3_unavailable_parts_eta.sql#L34,49`](file:///d:/Projects/TerraByte/supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql#L34) | `CREATE POLICY` `USING`/`WITH CHECK` compares enum `p.role IN ('admin', 'service_centre')`, triggering `22P02` at DDL compile time (`#37` later replaces it with `'admin'::public.user_role`, too late for clean replay). | Change `#33` `L34` & `L49` to `AND p.role::text IN ('admin', 'service_centre')`. Sibling `#18` (`delete_user_account`) and `#40`–`#46` already safe. |
| **`BLK-A04`** | [`20261029100000_phase9_1_parts_pickup.sql#L27,L478-497`](file:///d:/Projects/TerraByte/supabase/migrations/20261029100000_phase9_1_parts_pickup.sql#L478-L497) | Seed `INSERT` omits `service_centre_id` and uses `ON CONFLICT (part_number)` (`UNIQUE` constraint is `(service_centre_id, part_number)` → `42P10`), and fails FK `23503` when Nagpur profile `...0003-...0001` is absent on empty DB. | Wrap inside `DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.profiles WHERE id = '00000000-0000-0000-0003-000000000001'::uuid) THEN ... ON CONFLICT (service_centre_id, part_number) DO UPDATE ... END IF; END $$;`. |
| **`BLK-A05`** | [`20261031170000_phase9_2_quote_catalog_and_inventory.sql#L250-259`](file:///d:/Projects/TerraByte/supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql#L250-L259) | Unconditional seed `INSERT` against `'00000000-0000-0000-0003-000000000001'::uuid` fails FK `23503` on unseeded DB. | Guard inside `IF EXISTS (SELECT 1 FROM public.profiles WHERE id = '00000000-0000-0000-0003-000000000001'::uuid)`. (`reset_demo_data()` deterministically seeds parts + demo profiles.) |
| **`BLK-A06`** | [`20261001153500_set_demo_users_password.sql#L9`](file:///d:/Projects/TerraByte/supabase/migrations/20261001153500_set_demo_users_password.sql#L9) | Unqualified `crypt()` / `gen_salt()` fails (`42883`) if `extensions` is outside `search_path`. | Resolve `pgcrypto` namespace dynamically via `pg_extension` / `pg_namespace` (`format('%1$I.crypt(...)')`) inside `DO $$`; no-ops cleanly if `auth.users` has 0 demo users. |

*(Additional parity note: Live `terrabyte_phase14_m1_test` carries a duplicate trigger `trg_protect_profile_role` alongside `#35`'s `tr_protect_profile_role`, both calling `protect_profile_role()`. M1 forward migration may run `DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.profiles;` idempotently so clean and existing PG17 match 1:1.)*

```sql
-- Exact Option-B Clean-Install Patch Reference (NOT YET APPLIED)

-- 1) #01: supabase/migrations/20260930000001_initial_schema.sql
--    a) Lines 32-41: Include 'CANCELLATION_REQUESTED' before 'CANCELLED'
DO $$ BEGIN
  CREATE TYPE public.repair_status AS ENUM (
    'REQUESTED', 'ACCEPTED', 'QUOTE_PENDING', 'QUOTE_REVISED',
    'IN_PROGRESS', 'WAITING_FOR_PARTS', 'COMPLETED',
    'CANCELLATION_REQUESTED', 'CANCELLED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

--    b) Lines 66-76: Restore email & clerk_user_id on public.profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.user_role NOT NULL DEFAULT 'farmer',
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  village TEXT,
  demo_code TEXT UNIQUE,
  clerk_user_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2) #11: supabase/migrations/20261001153500_set_demo_users_password.sql
DO $$
DECLARE v_ext_schema TEXT;
BEGIN
  SELECT n.nspname INTO v_ext_schema
  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_ext_schema IS NOT NULL THEN
    EXECUTE format($sql$
      UPDATE auth.users
      SET encrypted_password = %1$I.crypt('TerraByte@2026', %1$I.gen_salt('bf', 10)),
          email_confirmed_at = COALESCE(email_confirmed_at, now())
      WHERE email IN (
        'farmer.nagpur@terrabyte.demo', 'tech.nagpur@terrabyte.demo',
        'admin.nagpur@terrabyte.demo', 'farmer2.nagpur@terrabyte.demo',
        'farmer3.nagpur@terrabyte.demo'
      )
    $sql$, v_ext_schema);
  END IF;
END $$;

-- 3) #33: supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql (L34, L49)
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE (p.auth_user_id = auth.uid() OR p.id = auth.uid())
      AND p.role::text IN ('admin', 'service_centre')
  )

-- 4) #27: supabase/migrations/20261029100000_phase9_1_parts_pickup.sql (L478-497)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = '00000000-0000-0000-0003-000000000001'::uuid) THEN
    INSERT INTO public.service_centre_parts (
      service_centre_id, part_number, name, spec, category, compatible_models, stock_quantity, unit_price
    ) VALUES
      ('00000000-0000-0000-0003-000000000001'::uuid, '0433171', 'Fuel Injector Nozzle Set', 'Bosch 0433171 (x4)', 'Fuel system', ARRAY['Mahindra 575 DI'], 3, 2200),
      ('00000000-0000-0000-0003-000000000001'::uuid, '005556958R1', 'Inline Fuel Filter', 'Mahindra 005556958R1', 'Fuel system', ARRAY['Mahindra 575 DI'], 8, 350),
      ('00000000-0000-0000-0003-000000000001'::uuid, 'AL120788', 'Lift Cylinder Seal Kit', 'JD AL120788', 'Hydraulics', ARRAY['John Deere 5050D'], 2, 1650),
      ('00000000-0000-0000-0003-000000000001'::uuid, 'HY-GARD-15W30', 'Hydraulic Oil 15W-30', 'JD Hy-Gard, litres', 'Hydraulics', ARRAY['John Deere 5050D'], 5, 320),
      ('00000000-0000-0000-0003-000000000001'::uuid, '26243171', 'Starter Motor Assembly', 'Lucas-TVS 12V 2.2kW', 'Electrical', ARRAY['Mahindra 575 DI', 'Swaraj 744 FE'], 1, 5800)
    ON CONFLICT (service_centre_id, part_number) DO UPDATE SET
      name = EXCLUDED.name, spec = EXCLUDED.spec, category = EXCLUDED.category,
      compatible_models = EXCLUDED.compatible_models, unit_price = EXCLUDED.unit_price;
  END IF;
END $$;

-- 5) #30: supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql (L250-259)
--    Wrap ON CONFLICT (service_centre_id, part_number) DO NOTHING inside same IF EXISTS (Nagpur profile) guard.
```

---

### 1.2 Supabase CLI `v3.0.0` Ledger Mechanics & `--include-all` Behavior

Verified directly against installed Supabase CLI `3.0.0` (`supabase migration list --help`, `supabase migration up --help`, `supabase migration repair --help`, `supabase db push --help`):

1. **Modified Historical Migration Files Are NEVER Re-Executed on Already-Applied DBs**:
   - `supabase_migrations.schema_migrations` tracks applied migrations strictly by numeric prefix `version` (`YYYYMMDDHHMMSS`). CLI `3.0.0` matches local `supabase/migrations/<version>_*.sql` filenames against recorded `version` rows — it **does NOT** compare file checksums or reject pushes when an already-recorded historical file has been modified locally, and it **NEVER** re-runs already-recorded versions.
   - **Rule**: Any schema fix needed on **already-applied** environments (e.g., `terrabyte_phase14_m1_test`, Staging `#01`–`#39`, or Production `#01`–`#27`) **MUST** also exist in a new forward timestamp `> 20261109000000` (M1 migration). Editing `#01`, `#11`, `#21`, `#27`, `#30`, `#33` fixes **fresh installs** AND **not-yet-applied** migrations (notably `#30` and `#33` when Production catches up in Phase 17).
2. **Exact Behavior of Default `db push` / `migration up` vs. `--include-all`**:
   - **Default (without `--include-all`)**: CLI inspects `max(version)` currently present in `supabase_migrations.schema_migrations`. It executes **only** local migration files whose `version > max(applied_version)` in ascending order. If any local file has `version < max(applied_version)` and is absent from `schema_migrations`, CLI halts and prompts the operator to resolve via `supabase migration repair` or `--include-all` — it will **not** silently run out-of-order files.
   - **With `--include-all`**: Flag description verifies *"Include all migrations not found in the migration history table."* CLI runs **every** local file absent from `schema_migrations` regardless of whether `version < max(applied_version)`, in ascending filename order, **after** later migrations are already in place. On any DB that already has later migrations recorded (`#27`/`#39`), `--include-all` is hazardous: if `#21` (`20261004100000`) was genuinely missing while `#27` ran, or if legacy orphan timestamps caused false mismatches, `--include-all` can replay older non-idempotent DDL/functions over newer schema definitions unless audited line-by-line first!
3. **Role of `supabase migration repair --status [applied|reverted]`**:
   - Modifies ONLY rows inside `supabase_migrations.schema_migrations` without executing `.sql` bodies. It is permitted **only after** live read-only schema proof shows the target DB already holds those exact schema objects, and **only** after explicit Project Owner approval (e.g., reconciling historical Prod ledger if `#21` objects already exist in DB despite an empty ledger cell).

---

### 1.3 Exact Execution & Compatibility Matrix Across All 4 Environment Classes

| Environment Class | Baseline Ledger State | How Repaired `#01–#46` Historical Files Behave | How Unapplied Catch-Up & M1 Forward Migrations Execute | Mandatory Ledger / Safety Action |
| :--- | :--- | :--- | :--- | :--- |
| **1. Fresh Local / CI Installation** *(Disposable PG17, `db_test_clean`)* | Empty DB (`0` rows in `schema_migrations`) | All `46` files (`#01`–`#46`) execute chronologically from scratch inside CLI transactions (`0` errors: no `42703`, `55P04`, `22P02`, `42P10`, `23503`, `42883`). | M1+ (`> 20261109000000`) execute immediately after `#46`. Clean catalog matches `terrabyte_phase14_m1_test` (`DROP TRIGGER IF EXISTS trg_protect_profile_role` removes historical extra trigger). | Run dynamic `pg_tables`/`pg_policies`/`pg_proc` catalog parity diff against `terrabyte_phase14_m1_test`. |
| **2. Existing DB With All `46` Versions Recorded** *(Standard CLI-tracked PG17)* | `schema_migrations` contains all `46` timestamps through `20261109000000` | Historical `#01`–`#46` edits are **completely skipped** (`version <= max(applied)` and recorded). Existing columns (`profiles.email`, `clerk_user_id`), enum (`CANCELLATION_REQUESTED`), and `#37` policies already exist cleanly. | Standard forward `supabase migration up` / `db push` (NO `--include-all`) applies M1+ (`> 20261109000000`) cleanly. M1 applies `CREATE OR REPLACE` + `ADD COLUMN IF NOT EXISTS` parity checks. | Confirm `npx supabase migration list` shows 100% 46/46 `Local = Remote` match before pushing M1. |
| **3A. Existing Partially Recorded Env — Remote Staging (`ubqgvhcfmrvnmrbllcom`)** | Inferred Phase 12 `#39` (`20261106153000`); `#40`–`#46` unapplied *(Pending live read-only check before M6)* | `#01`–`#39` (assuming contiguous history) are **already recorded and skipped**; `#01/#11/#21/#27/#30/#33` edits never re-run. | In M6 (`ADR-009` approved), single cumulative rollout runs **Batch A (`#40`–`#46`)** + **Batch B (M1–M5)** via normal forward `db push` (NO `--include-all` if `01–39` contiguous). Preserves `*.staging@terrabyte.app` demo UUIDs. | Execute live Read-Only Pre-M6 Verification (`§1.4`) + restorable `pg_dump` BEFORE any push. If any `< #39` gap exists, inspect schema before choosing forward vs repair. |
| **3B. Existing Partially Recorded Env — Remote Production (`hwdrypkvszwrcraujctw`)** | `#01`–`#27` applied per [`PRODUCTION_REPLACEMENT_DISCOVERY.md#L105`](file:///d:/Projects/TerraByte/docs/audits/production-cutover/PRODUCTION_REPLACEMENT_DISCOVERY.md#L105) *(Conflicts with stale `.temp/remote_migrations.json`!)* | Already-recorded `#01`–`#27` are skipped. Unapplied `#28`–`#38`, `#40`–`#46` automatically gain `#30`'s Nagpur profile guard and `#33`'s `'service_centre'::text` cast fix! | **Reserved exclusively for Phase 17.** Excludes/scrubs staging-only `#39` (`20261106153000` `*.staging@terrabyte.app`). Reconciles `.temp/remote_migrations.json` discrepancy (`#21`/`#30`/`#35`–`#37`) before running forward migrations. | Mandatory Read-Only Pre-Phase-17 Verification (`§1.4`). Never run `--include-all` blindly without resolving stale `.temp/remote_migrations.json` orphans! |
| **4A. Divergent Version Inventory — Local `terrabyte_phase14_m1_test`** (`127.0.0.1:54332`) | Schema at `#46`, GoTrue `auth.schema_migrations` exists, **`supabase_migrations` schema is ABSENT** (non-CLI PG17 DB) | `#01`–`#46` cannot be tracked automatically by CLI (`supabase db push` would see empty/missing ledger and fail attempting `#01`). | **Option A (safe SQL test)**: Apply M1+ SQL files directly via `psql` in chronological order against `127.0.0.1:54332` while running full CLI lifecycle verification on disposable PG17 (`Class 1`). **Option B**: If CLI-managed, backfill `supabase_migrations.schema_migrations` with `#01`–`#46` ONLY after Owner sign-off and parity audit. | Never point `supabase db push` or `supabase db reset` blindly at `terrabyte_phase14_m1_test` without explicit schema-ledger decision. Preserve untouched during verification! |
| **4B. Divergent Version Inventory — `.temp/remote_migrations.json` Orphan Timestamps** | Cached file records `local`-only `20261001100255`, `20261001100308`, `20261001100632`, `20261102100000` and missing `#01`–`#08` `local` + missing `#21`/`#30`..`#37` `remote` | `.temp/remote_migrations.json` is stale/pre-consolidation metadata from early Production inspection; none of those orphan timestamps exist in `supabase/migrations/`. | Live CLI `migration list --remote=<ref>` replaces `.temp` cache with ground-truth DB ledger. Any orphan timestamps found in live `supabase_migrations.schema_migrations` must NOT be touched without Owner sign-off (`migration repair --status reverted` only if proven unused). | Never make `.temp/remote_migrations.json` decisions; always query live `supabase_migrations.schema_migrations` read-only. |

---

### 1.4 Mandatory Read-Only Verification Procedures (Staging Before M6; Production Before Phase 17)

Execute **strictly read-only** (`zero writes`, `zero supabase db push`, `zero migration repair`) prior to Staging M6 rollout (`ubqgvhcfmrvnmrbllcom`) and again prior to Production Phase 17 cutover (`hwdrypkvszwrcraujctw`):

1. **Step 1 — Live CLI Ledger Diff (Read-Only)**:
   ```powershell
   # For Staging (before M6):
   npx supabase migration list --remote=ubqgvhcfmrvnmrbllcom -p "<READ_ONLY_OR_ADMIN_PW>" --output json
   # For Production (before Phase 17):
   npx supabase migration list --remote=hwdrypkvszwrcraujctw -p "<READ_ONLY_OR_ADMIN_PW>" --output json
   ```
   - Verify whether any remote row lacks a matching file in `supabase/migrations/` (legacy orphans) OR any historical file `< max(applied_version)` lacks a remote row (ledger gap requiring explicit investigation, **NOT** `--include-all`).

2. **Step 2 — Read-Only PostgreSQL Transaction Catalog Audit**:
   Run via `psql` inside an explicit `BEGIN READ ONLY; ... COMMIT;` session:
   ```sql
   BEGIN READ ONLY;

   -- A. Exact migration ledger ordered chronologically
   SELECT version, name
   FROM supabase_migrations.schema_migrations
   ORDER BY version;

   -- B. Verify prerequisite objects that Option-B historical repairs touch
   SELECT column_name, data_type, is_nullable
   FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name IN ('profiles', 'equipment', 'repair_requests')
   ORDER BY table_name, ordinal_position;

   -- C. Enum parity ('CANCELLATION_REQUESTED' in repair_status; user_role values)
   SELECT t.typname, e.enumsortorder, e.enumlabel
   FROM pg_type t
   JOIN pg_enum e ON e.enumtypid = t.oid
   WHERE t.typnamespace = 'public'::regnamespace
     AND t.typname IN ('repair_status', 'user_role', 'equipment_status')
   ORDER BY t.typname, e.enumsortorder;

   -- D. Function ownership, security mode & search_path across public + app_security
   SELECT n.nspname, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS sig,
          pg_get_userbyid(p.proowner) AS owner,
          CASE WHEN p.prosecdef THEN 'DEFINER' ELSE 'INVOKER' END AS mode,
          p.proconfig
   FROM pg_proc p
   JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'app_security')
   ORDER BY n.nspname, p.proname;

   -- E. Dynamic RLS, triggers, and grants on all public tables + public.equipment relacl
   SELECT t.tablename, t.rowsecurity, COUNT(pol.policyname) AS policies
   FROM pg_tables t
   LEFT JOIN pg_policies pol ON pol.schemaname = t.schemaname AND pol.tablename = t.tablename
   WHERE t.schemaname = 'public'
   GROUP BY t.tablename, t.rowsecurity
   ORDER BY t.tablename;

   SELECT c.relname, c.relacl::text FROM pg_class c WHERE c.oid = 'public.equipment'::regclass;

   -- F. Demo/Staging account UUID pair inspection (check Staging *.staging@terrabyte.app vs Prod *.nagpur@terrabyte.demo)
   SELECT id, email FROM auth.users WHERE email LIKE '%terrabyte%' ORDER BY email;

   COMMIT;
   ```

3. **Mandatory Abort Conditions Before Rollout**:
   - **ABORT** if Staging (`ubqgvhcfmrvnmrbllcom`) shows unapplied files `< #39` whose objects are missing on DB, or unknown manual hotfix objects colliding with `#40`–`#46` (Phase 13/14).
   - **ABORT** if Production (`hwdrypkvszwrcraujctw`) confirms true absence of `#21` (`CANCELLATION_REQUESTED` partial index/policies) vs already-applied objects with missing ledger entry (do **NOT** run `--include-all` until resolved).
   - **ABORT** if any Staging `auth.users` ID differs from [`20261106153000`](file:///d:/Projects/TerraByte/supabase/migrations/20261106153000_phase12_staging_reset_demo_rpc_pair_auth.sql) pairs, or if `#39` (`20261106153000`) appears in a Production cutover script without explicit scrub/exclusion.

---

## 2. Operation-Scoped Equipment Security (`terrabyte.equipment_op`) Threat Model

### 2.1 Why Bare `CURRENT_USER = 'postgres'` Is Insufficient

Using `IF CURRENT_USER = 'postgres' THEN RETURN NEW; END IF;` inside `guard_equipment_mutation()` relies on **unscoped ambient role authority**:
1. **Confused-Deputy Across `14` Unrelated `postgres` Functions**: Live PG17 already contains `14` `postgres`-owned functions (including [`create_quote_atomic`](file:///d:/Projects/TerraByte/supabase/migrations/20261029120000_phase9_2_stock_movement_sales.sql), [`revise_quote_atomic`](file:///d:/Projects/TerraByte/supabase/migrations/20261029120000_phase9_2_stock_movement_sales.sql), [`handle_new_user`](file:///d:/Projects/TerraByte/supabase/migrations/20261104100000_profile_security_separation.sql), `protect_profile_role`, `guard_repair_messages_update`, etc.) plus all new M1–M5 RPCs. Without an explicit operation scope, any unintended statement or future bug inside any `postgres`-owned routine bypasses all monotonic meter, status, baseline, and immobility protections.
2. **All-or-Nothing Column Overwrites**: Even legitimate `postgres`-owned functions must remain least-privilege: `record_equipment_hours()` should **never** modify `equipment.status` or `is_immobile`; `complete_repair()` / `submit_workshop_dropoff_repair()` should **never** decrease `operating_hours` or overwrite `baseline_hours`; and `fn_sync_equipment_immobility()` must **only** modify `is_immobile` (plus `updated_at`).

### 2.2 Three-Layer Defense-in-Depth Architecture

`public.equipment` protection combines **three non-bypassable database layers** (GUC capability alone is NEVER trusted as an authorization mechanism):

1. **Layer 1 — Caller Identity Gate (`SECURITY INVOKER` + Column DAC)**:
   - Table/column DAC revokes `UPDATE` on every protected column from `anon`, `authenticated`, and `service_role` (`§3.3`).
   - Trigger `guard_equipment_mutation()` (`BEFORE INSERT OR UPDATE OR DELETE ON public.equipment`) is declared **`SECURITY INVOKER SET search_path = ''`** and uses **bare `CURRENT_USER`** (preserving [`tests/phase-13-db-invariants.test.mjs#L176-182`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L176-L182) ban on `pg_catalog.current_user`). Because it runs `SECURITY INVOKER`, `CURRENT_USER` is `'authenticated'`, `'service_role'`, or `'supabase_admin'` for every direct write or non-`postgres` RPC — immediately blocking protected mutations with `SQLSTATE 42501` **regardless of any session/transaction GUC**.
2. **Layer 2 — Authorized `OWNER TO postgres` `SECURITY DEFINER` RPCs + Nested-Safe Subblock Capability GUC**:
   - Every legitimate protected-column mutation validates caller auth (Option A, ownership, active accepted ticket `NOT IN ('REQUESTED', 'CANCELLATION_REQUESTED', 'COMPLETED', 'CANCELLED')`), validates inputs, acquires locks in canonical total order (`equipment -> repair_facilities -> repair_requests -> child`), and **only for the single DML statement on `public.equipment`** enters a nested-safe PL/pgSQL subblock restoring `v_prev_op` on both normal exit and `EXCEPTION`:
   ```sql
   -- Canonical Nested-Safe Operation-Scoped Subblock Inside OWNER TO postgres SECURITY DEFINER RPC/Trigger
   DECLARE
     v_prev_op TEXT := pg_catalog.nullif(pg_catalog.current_setting('terrabyte.equipment_op', true), '');
   BEGIN
     PERFORM pg_catalog.set_config('terrabyte.equipment_op', 'hour_log', true);

     UPDATE public.equipment
     SET operating_hours   = p_recorded_hours,
         hours_updated_at  = v_now,
         hours_updated_by  = v_caller_profile_id,
         last_meter_source = v_entry_type,
         updated_at        = v_now
     WHERE id = p_equipment_id;

     PERFORM pg_catalog.set_config('terrabyte.equipment_op', pg_catalog.coalesce(v_prev_op, ''), true);
   EXCEPTION
     WHEN OTHERS THEN
       PERFORM pg_catalog.set_config('terrabyte.equipment_op', pg_catalog.coalesce(v_prev_op, ''), true);
       RAISE;
   END;
   ```
   *(Note on `INSERT INTO public.equipment`: In addition to `fn_log_initial_equipment_hours()` `AFTER INSERT` logging `'INITIAL_REGISTRATION'` into `equipment_hour_logs`, `guard_equipment_mutation()` on **`BEFORE INSERT`** enforces `NEW.status = 'Operational'`, `NEW.is_immobile = FALSE`, `NEW.operating_hours BETWEEN 0 AND 100000`, and if `CURRENT_USER <> 'postgres'` forces/validates `NEW.baseline_hours = NEW.operating_hours`, `NEW.baseline_established_at = CURRENT_DATE`, `NEW.last_meter_source = 'INITIAL_REGISTRATION'` directly in `NEW`, preventing any client from injecting spoofed initial `status = 'In Repair'`, `is_immobile = true`, or `baseline_hours = 99999` on registration!)*
3. **Layer 3 — Strict Per-Operation Column-Change & State-Invariant Allowlist (`BEFORE UPDATE OR DELETE`)**:
   - Inside `guard_equipment_mutation()` (`AFTER` verifying `CURRENT_USER = 'postgres'` for protected mutations; allowing `handle_equipment_updated_at()` `BEFORE UPDATE` `NEW.updated_at` changes cleanly across both `'authenticated'` and `'postgres'`):

| `terrabyte.equipment_op` Value | Authorized Callers (`OWNER TO postgres` ONLY) | Columns Permitted to Change (`IS DISTINCT FROM OLD`) | Protected Columns Forced Unchanged (`NOT DISTINCT FROM OLD`) & Invariants |
| :--- | :--- | :--- | :--- |
| **`<NULL>` / `''`** *(Default / Direct / Unrelated RPC)* | Owning farmer `UPDATE` via PostgREST/SQL; unrelated `postgres` RPCs | `photo_url`, `primary_crop` *(M1/M2)*, `maintenance_profile` *(added in M2)*, `updated_at` | **ALL protected columns immutable** (`id, farmer_id, type, make, model, year, serial_number, demo_code, created_at, operating_hours, hours_updated_at, hours_updated_by, last_meter_source, baseline_hours, baseline_established_at, status, is_immobile`). **`DELETE` REJECTED (`42501`).** |
| **`'hour_log'`** | `record_equipment_hours()` (M1), `record_external_maintenance()` (M2, same-day advance only) | `operating_hours`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `updated_at` | `NEW.operating_hours BETWEEN 0 AND 100000` AND **`NEW.operating_hours >= OLD.operating_hours`**. `status`, `is_immobile`, `baseline_*`, identity columns MUST NOT change. |
| **`'hour_correction'`** | `review_equipment_hour_correction()` (M1 `APPROVED`) | `operating_hours`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `updated_at` | `NEW.operating_hours BETWEEN 0 AND 100000` AND **`NEW.operating_hours < OLD.operating_hours`**. All other columns unchanged. |
| **`'admin_moderation'`** | `admin_moderate_equipment_hours()` (`TYPO_REVERSAL`, `DISPUTED_READING_FIX`) | `operating_hours`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `updated_at` | `NEW.operating_hours BETWEEN 0 AND 100000` AND `NEW.operating_hours <> OLD.operating_hours`. **`baseline_*`, `status`, `is_immobile` MUST NOT change.** |
| **`'meter_replacement_moderation'`** | `admin_moderate_equipment_hours()` (`METER_REPLACEMENT`) | `operating_hours`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `baseline_hours`, `baseline_established_at`, `updated_at` | `NEW.operating_hours BETWEEN 0 AND 100000`, `NEW.baseline_hours = NEW.operating_hours`. `status`, `is_immobile`, identity columns unchanged. |
| **`'baseline_init'`** | `fn_log_initial_equipment_hours()` (`AFTER INSERT`) / M1 backfill | `baseline_hours`, `baseline_established_at`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `updated_at` | `NEW.operating_hours IS NOT DISTINCT FROM OLD.operating_hours`, `NEW.baseline_hours = OLD.operating_hours`. *(Eliminable altogether if `BEFORE INSERT` initializes `baseline_*` directly!)* |
| **`'lifecycle_status'`** | `create_breakdown_repair_request()`, `complete_repair()`, `cancel_repair_request()`, `approve_repair_cancellation()`, `submit_workshop_dropoff_repair()`, `book_preventive_package()` | `status`, `updated_at` | **`operating_hours`, `baseline_*`, `hours_*`, `is_immobile` MUST NOT change!** `NEW.status IN ('Operational', 'In Repair', 'Needs Attention')`. |
| **`'immobility_sync'`** | `fn_sync_equipment_immobility()` | `is_immobile`, `updated_at` | **`status`, `operating_hours`, `baseline_*`, `hours_*` MUST NOT change!** `NEW.is_immobile IS NOT NULL`. |
| **`'governed_teardown'`** *(paired with `terrabyte.allow_governed_teardown = 'on'`)* | `delete_user_account()`, `reset_demo_data()` | `DELETE` permitted; `reset_demo_data()` demo-row restore (`operating_hours`, `baseline_*`, `hours_*`, `last_meter_source`, `status`, `is_immobile`, `updated_at`, etc.) | **BOTH** `terrabyte.equipment_op = 'governed_teardown'` **AND** `terrabyte.allow_governed_teardown = 'on'` required (`CURRENT_USER = 'postgres'`). Rejects any unrecognized partial GUC or non-postgres caller. |

*(Trigger Order & Compilation Safety Note: Existing [`handle_equipment_updated_at`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql) calls `set_current_timestamp_updated_at()` on `BEFORE UPDATE`, updating `NEW.updated_at`. Including `updated_at` in every allowlist ensures zero conflict whether the guard trigger sorts before `handle_equipment_updated_at` [`guard_*`] or after [`trg_guard_*`]. Likewise, M1's `guard_equipment_mutation()` must reference only columns existing in M1 DDL — add `primary_crop` in M1 and expand for `maintenance_profile` in M2 to avoid `42703` compilation failure in M1!)*

---

### 2.3 Security Evaluation Across All Seven Threat Scenarios (`a`–`g`)

| Scenario | Actor / Vector | Outcome | Exact Mechanism Blocking or Safely Executing the Operation |
| :--- | :--- | :---: | :--- |
| **(a)** Authenticated farmer tries direct `UPDATE equipment SET status = 'Operational'` (or `operating_hours = 0`) | Owning farmer via Supabase PostgREST / SQL session (`authenticated`) | **BLOCKED (`42501`)** | 1. **DAC rejects first**: `UPDATE (status, operating_hours, ...)` is revoked from `authenticated` (only `photo_url`, `primary_crop`, `maintenance_profile` [M2], `updated_at` granted).<br>2. **Layer 1 fails closed**: `guard_equipment_mutation()` (`SECURITY INVOKER`) sees `CURRENT_USER = 'authenticated' <> 'postgres'` and raises `42501`. Legitimate farmer edits to `photo_url`/`primary_crop` pass cleanly. |
| **(b)** Authenticated technician manually executes `SET LOCAL terrabyte.equipment_op = 'hour_log'` (or `'governed_teardown'`) before an SQL update | Malicious technician via session GUC injection (`authenticated`) | **BLOCKED (`42501`)** | In Postgres, sessions may `SET LOCAL` custom namespace GUCs (`terrabyte.*`). However, the GUC is **never** an independent authorization check: `authenticated` still lacks column DAC, technician `UPDATE` RLS is dropped (`§5 M1`), and `guard_equipment_mutation()` (`SECURITY INVOKER`) rejects `CURRENT_USER = 'authenticated' <> 'postgres'` (`42501`) before even consulting `terrabyte.equipment_op`. Same applies to spoofed `service_role` or `supabase_admin` callers. |
| **(c)** Caller invokes an unrelated or compromised `SECURITY DEFINER` RPC owned by `postgres` (e.g., `create_quote_atomic`, `handle_new_user`, or future `postgres` bug) | Authenticated user exploiting confused deputy (`CURRENT_USER = 'postgres'`) | **BLOCKED (`42501`)** | Although `CURRENT_USER` inside that RPC IS `'postgres'`, the unrelated RPC never runs `set_config('terrabyte.equipment_op', ..., true)`. Layer 3 sees `v_op IS NULL` and rejects ANY change to `status`, `operating_hours`, `hours_*`, `baseline_*`, `is_immobile`, identity columns, or `DELETE` with `42501` (`UNSCOPED_EQUIPMENT_MUTATION`). *(Only exception: if that unrelated RPC injects dynamic SQL executing `set_config` — prevented across all TerraByte code by `SET search_path = ''`, parameterized static SQL, and strict code/security review.)* |
| **(d)** Caller invokes an authorized `OWNER TO postgres` `SECURITY DEFINER` RPC (e.g., `record_equipment_hours()`, `complete_repair()`, `submit_workshop_dropoff_repair()`) | Valid owning farmer or accepted assigned technician / admin | **ALLOWED** | RPC validates caller & workflow rules first, acquires locks in canonical order (`equipment -> repair_facilities -> repair_requests -> child`), sets exact `terrabyte.equipment_op` strictly around the single `UPDATE public.equipment` statement, `guard_equipment_mutation()` verifies `CURRENT_USER = 'postgres'` + matching op + exact column allowlist & state invariant, and subblock clears `terrabyte.equipment_op` immediately afterward. |
| **(e)** Nested `SECURITY DEFINER` calls (e.g., `complete_repair()` / `submit_workshop_dropoff_repair()` / `fn_sync_equipment_immobility()`, or future trigger inside lifecycle RPC) | Outer `postgres` RPC triggering inner `postgres` trigger or RPC | **SAFE & ISOLATED** | Every setter reads `v_prev_op := NULLIF(current_setting('terrabyte.equipment_op', true), '')`, sets its own token (`'lifecycle_status'` or `'immobility_sync'`), executes ONLY its single `UPDATE public.equipment`, and restores `COALESCE(v_prev_op, '')`.<br>If outer RPC clears `'lifecycle_status'` **before** `UPDATE repair_requests` (so `fn_sync_equipment_immobility` runs with `v_prev_op = NULL`), or even if an inner trigger fires while `v_prev_op = 'lifecycle_status'`, save/restore preserves both boundaries cleanly without clobbering outer state or leaving inner token leaked after inner trigger finishes! |
| **(f)** Exception raised mid-operation + Transaction Rollback OR PL/pgSQL `EXCEPTION` subblock | Aborted TX or caught SQL exception in caller `BEGIN ... EXCEPTION` | **ZERO GUC LEAK** | 1. **Full TX Rollback / Uncaught Error**: `set_config(..., is_local => true)` (`SET LOCAL`) automatically reverts with transaction abort; next pooled request starts clean.<br>2. **Caught Subblock (`SAVEPOINT`) Exception**: PostgreSQL unwinds `SET LOCAL` inside rolled-back savepoints **AND** our mandatory `EXCEPTION WHEN OTHERS THEN PERFORM pg_catalog.set_config('terrabyte.equipment_op', COALESCE(v_prev_op, ''), true); RAISE;` block explicitly restores prior state before propagating the exception to any caller `EXCEPTION` trap. |
| **(g)** Caller attempts to reuse an active operation marker across a different equipment mutation (wrong column, wrong direction, or subsequent statement) | Same TX post-RPC statement OR malicious multi-column mutation under active GUC | **BLOCKED (`42501`)** | 1. **Post-RPC reuse in same TX**: Blocked because the RPC restores `v_prev_op` (`''`) immediately after its single DML statement (`'record_equipment_hours'` never returns leaving `terrabyte.equipment_op` set).<br>2. **Cross-column / wrong-direction reuse while active**: Layer 3 enforces exact column allowlists + invariants per token — `'hour_log'` rejects changes to `status`, `is_immobile`, `baseline_hours`, or `operating_hours < OLD.operating_hours`; `'lifecycle_status'` rejects changes to `operating_hours` or `is_immobile`; `'immobility_sync'` rejects changes to `status` or `operating_hours`. Cross-domain mutation inside any active scope triggers `42501`. |

---

## 3. `public.equipment` Privilege & Dependency Audit

### 3.1 Verified Live PG17 Privilege & Default-ACL State

Read-only inspection of `terrabyte_phase14_m1_test` (`steps/2387` & `steps/2429`) proves why RLS alone is insufficient on `public.equipment` and on every newly created M1–M5 table:

1. **Historical Origin ([`20260930000003_grant_permissions.sql#L6-22`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000003_grant_permissions.sql#L6-L22))**:
   - Explicitly runs `GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;` and sets `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;`.
2. **Current Live `public.equipment` Grants**:
   - `pg_class.relacl`: `{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}`.
   - `information_schema.table_privileges`: **`28` rows** (`SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` x `4` roles `anon, authenticated, postgres, service_role`).
   - `information_schema.column_privileges`: **`208` rows** (`13` existing columns x `INSERT, REFERENCES, SELECT, UPDATE` x `4` roles).
   - **Critical Default-ACL Discovery (`pg_default_acl`)**: Both **`postgres` AND `supabase_admin`** have default privilege rules in `public` granting `arwdDxtm` on new tables (`r`), `rwU` on sequences (`S`), and `X` on functions (`f`) to `anon, authenticated, service_role`! Therefore, **all `9` new M1–M5 tables must explicitly issue `REVOKE ALL ON TABLE <tbl> FROM PUBLIC, anon, authenticated;` before selective `GRANT SELECT`**.

---

### 3.2 Exhaustive Repository, Application, Test & RPC Dependency Audit

Every reference to `public.equipment`, `supabaseAdmin`, and `service_role` across [`src/`](file:///d:/Projects/TerraByte/src), [`tests/`](file:///d:/Projects/TerraByte/tests), [`scripts/`](file:///d:/Projects/TerraByte/scripts), and live PG17 `pg_proc` was scanned and classified:

| Surface / File | Caller Context / Role | Exact `equipment` Access Pattern | Post-M1 Impact & Required Action |
| :--- | :---: | :--- | :--- |
| [`src/lib/services/equipment.ts#L92,138,167`](file:///d:/Projects/TerraByte/src/lib/services/equipment.ts#L92) | `authenticated` (Farmer/Tech/Admin UI) | `SELECT`, `INSERT` (`createEquipment` `L138`) | **Preserved cleanly** (`SELECT, INSERT` kept for `authenticated`; `BEFORE INSERT` validates safe initial values; `fn_log_initial_equipment_hours` logs `'INITIAL_REGISTRATION'`). |
| Farmer Equipment Edit UI (Phase 15 M1/M2) | `authenticated` (Owning Farmer) | `UPDATE (photo_url, primary_crop [M1/M2], maintenance_profile [M2], updated_at)` | **Preserved cleanly** via explicit column-level `GRANT UPDATE (...) ON TABLE public.equipment TO authenticated` + farmer-only `UPDATE` RLS. |
| [`src/lib/services/repair-requests.ts#L200`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L200) & [`service-history.ts#L130`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts#L130) & [`assess-visual-defect.ts#L250`](file:///d:/Projects/TerraByte/src/routes/api/assess-visual-defect.ts#L250) | `authenticated` (`userClient`) | Read-only `SELECT` on `equipment` | **Preserved cleanly** (`SELECT` stays intact; note `assess-visual-defect.ts#L250` reads `equipment` via `userClient`, NOT `supabaseAdmin`). |
| [`src/lib/services/repair-requests.ts#L318,612,867,2391`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L318) | `authenticated` (Farmer/Tech/Admin client) | **4 direct client `.from("equipment").update({ status })` calls** (`createRepairRequest`, `cancelRepairRequest`, `approveCancellation`, `completeRepair`) | **ELIMINATED BY M1 (`B1`)**: Migrated to `create_breakdown_repair_request`, `cancel_repair_request`, `approve_repair_cancellation`, `complete_repair`. TS pre-flight checks preserved for [`tests/parts-desk.test.mjs#L2717-2846`](file:///d:/Projects/TerraByte/tests/parts-desk.test.mjs#L2717-L2846). |
| Server `supabaseAdmin` modules ([`gemini-diagnostic.ts`](file:///d:/Projects/TerraByte/src/lib/services/gemini-diagnostic.ts), [`quote-action-handler.ts#L384`](file:///d:/Projects/TerraByte/src/lib/services/quote-action-handler.ts#L384), [`client.server.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/client.server.ts)) | `service_role` (Vercel server API handlers) | **`0` queries touch `public.equipment`** (`supabaseAdmin` touches only `repair_requests`, `quotes`, `repair_timeline`, `notifications`, and `*_visual_diagnostic*` RPCs; `save_repair_visual_diagnostic` reads `equipment` inside `SECURITY DEFINER`). | **Zero breakage** when revoking `service_role` `UPDATE`/`TRUNCATE`/`DELETE` & protected column `UPDATE` on `equipment`. |
| [`tests/*.test.mjs`](file:///d:/Projects/TerraByte/tests) (`phase-14-live-postgres.test.mjs`, `phase-14-m3-live-db.test.mjs`, `phase-14-m4-dropoff-lifecycle.test.mjs`) | PG `master` pool (**`postgres`** superuser) | `TRUNCATE TABLE public.equipment CASCADE` + test fixture `INSERT` (`postgres` role) | **Zero breakage** (`postgres` owner retains full privileges). Note [`tests/phase-13-db-invariants.test.mjs#L306-337`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L306-L337) sets TerraByte's architectural standard: **revoke `UPDATE, TRUNCATE` & protected column `UPDATE` from `service_role` too!** |
| [`scripts/`](file:///d:/Projects/TerraByte/scripts) | Node scripts | **`0` matches** referencing `equipment` or `service_role` | Zero impact. |
| PG17 Functions (`delete_user_account`, `reset_demo_data`, `submit_workshop_dropoff_repair`) | `SECURITY DEFINER` (`postgres` / `supabase_admin`) | Direct DML on `public.equipment` | `delete_user_account` & `reset_demo_data` updated in M1 for teardown GUCs; **`submit_workshop_dropoff_repair` hardened & re-owned `postgres` in M1 (`BLK-B01`)**. |

---

### 3.3 Exact `public.equipment` & New M1–M5 Table Privilege Specification

Aligning 1:1 with TerraByte's Phase 13 [`technician_profiles` hardening pattern](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L2224-L2283) verified by [`tests/phase-13-db-invariants.test.mjs#L306-337`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs#L306-L337):

| Role | Revoked Privileges on `public.equipment` | Preserved / Granted Privileges on `public.equipment` | Effective Security Result |
| :--- | :--- | :--- | :--- |
| **`PUBLIC` & `anon`** | **ALL** (`REVOKE ALL ON TABLE public.equipment FROM PUBLIC, anon`) | **None** | Zero anonymous/public visibility or write access. |
| **`authenticated`** | **Table `UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER`** + defensive **Column `UPDATE`** on all protected columns (`id, farmer_id, type, make, model, year, serial_number, operating_hours, hours_updated_at, hours_updated_by, last_meter_source, baseline_hours, baseline_established_at, status, is_immobile, demo_code, created_at`); Technician `UPDATE` RLS **dropped completely** (`20261002130000` replaced by farmer-only `UPDATE` RLS) | **`SELECT, INSERT`** on table + explicit Column **`UPDATE (photo_url, primary_crop, updated_at)`** in M1 *(and adding `maintenance_profile` in M2 when column is created)* | Farmers can register own machines (`BEFORE INSERT` enforces `'Operational'`, `is_immobile = false`, matching `baseline_hours`) and update `photo_url` / `primary_crop` / `maintenance_profile` only; **PostgREST rejects `status`/`operating_hours`/`is_immobile` writes at privilege layer before trigger.** |
| **`service_role`** | **Table `UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER`** + defensive **Column `UPDATE`** on all protected columns | **`SELECT, INSERT`** (plus optional Column `UPDATE (photo_url, primary_crop, updated_at)` if ever needed by admin maintenance, **NEVER** blanket `UPDATE`/`ALL` and **NEVER** protected columns). *(Alternatively `SELECT, INSERT, DELETE` if `DELETE` needed for administrative cleanup, noting `guard_equipment_mutation()` `SECURITY INVOKER` still blocks raw `service_role` `DELETE` without `CURRENT_USER = 'postgres'` + teardown GUC!)* **Recommended**: `REVOKE ALL ON TABLE public.equipment FROM PUBLIC, anon, authenticated, service_role;` then `GRANT SELECT, INSERT ON TABLE public.equipment TO service_role;` + explicit farmer grants above (`0` server routes need `service_role` `UPDATE`/`DELETE` on `equipment`, and `TEST-15-01` explicitly verifies `service_role` raw `UPDATE`/`DELETE` fails `42501`). | Prevents leaked/misused `service_role` client keys or Supabase Studio REST sessions from bypassing Option A, ledger monotonicity, `is_immobile`, or `status` state machines via raw PostgREST! `postgres`-owned `SECURITY DEFINER` RPCs remain the sole governed writer. |
| **`postgres`** | None (Table & Function Owner) | Full ownership (`arwdDxtm`) | Only `OWNER TO postgres` `SECURITY DEFINER` RPCs/triggers with valid `terrabyte.equipment_op` capability execute protected mutations. |

```sql
-- Exact M1 DAC Block for public.equipment (Reference Specification; M2 expands UPDATE list for maintenance_profile)
REVOKE ALL ON TABLE public.equipment FROM PUBLIC, anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.equipment FROM authenticated, service_role;

-- Defensive column-level revocation matching Phase 13 technician_profiles pattern
REVOKE UPDATE (
  id, farmer_id, type, make, model, year, serial_number,
  operating_hours, hours_updated_at, hours_updated_by, last_meter_source,
  baseline_hours, baseline_established_at, status, is_immobile,
  demo_code, created_at
) ON TABLE public.equipment FROM authenticated, service_role, anon, PUBLIC;

-- Least-privilege table & column grants
GRANT SELECT, INSERT ON TABLE public.equipment TO authenticated, service_role;
GRANT UPDATE (photo_url, primary_crop, updated_at) ON TABLE public.equipment TO authenticated;
-- In M2 (after ADD COLUMN maintenance_profile): GRANT UPDATE (maintenance_profile) ON TABLE public.equipment TO authenticated;

-- Override #03 pg_default_acl on EVERY newly created M1-M5 table:
-- REVOKE ALL ON TABLE public.<new_table> FROM PUBLIC, anon, authenticated, service_role;
-- followed ONLY by explicit SELECT / INSERT grants required by that table's RLS/RPC design.
```

---

## 4. Complete Reconciled Function Ownership Inventory (`70` vs `71` Functions & `21` Triggers)

### 4.1 Reconciling `70` (`public`) vs `71` (`public` + `app_security`)

Earlier clean-baseline inspection (`steps/2433`) queried `WHERE n.nspname = 'public'`, returning **`public_procs = 70`**. Full multi-schema inspection of `terrabyte_phase14_m1_test` (`steps/2443` & `steps/2469`) across `('public', 'app_security')` accounts for all **`71` functions**:

| Schema | Owner Role | Security Mode | Count | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `public` | **`postgres`** | `SECURITY INVOKER` | **1** | `set_current_timestamp_updated_at()` (Trigger on `equipment`, `profiles`, `quotes`, `repair_requests`, `technician_profiles`) |
| `public` | **`postgres`** | `SECURITY DEFINER` | **13** | Legacy `#01`–`#35` helpers, quote atomics, `protect_*`, `guard_repair_messages_update`, `delete_user_account`, `reset_demo_data` |
| `public` | **`supabase_admin`** | `SECURITY INVOKER` | **2** | `guard_service_history_immutability()`, `guard_technician_profile_mutation()` *(Note `BLK-B04`)* |
| `public` | **`supabase_admin`** | `SECURITY DEFINER` | **54** | **All** Phase 9B, Phase 11, Phase 12, Phase 13, and Phase 14 RPCs & triggers (`#34`–`#46`) |
| `app_security` | **`supabase_admin`** | `SECURITY DEFINER` | **1** | `app_security.can_view_profile(uuid)` (`#35`) |
| **TOTAL** | **`14 postgres` / `57 supabase_admin`** | **`3 INVOKER` / `68 DEFINER`** | **71** | **`70` in `public` + `1` in `app_security` = `71` exact total (`21` active triggers across `9` tables)** |

**Why Existing `repair_requests.status` Writers Keep Working Without Deadlocks or `42501` in M1**:
- Among the **`15`** functions referencing `\yequipment\y` (`ref_eq = t`), only **`3`** execute direct DML on `public.equipment`: `delete_user_account()` (`postgres`), `reset_demo_data()` (`postgres`), and **`submit_workshop_dropoff_repair()` (`supabase_admin` — M1 Blocker `BLK-B01`)**.
- Direct non-terminal active `repair_requests.status` transitions (`create_quote_atomic`, `revise_quote_atomic`, and client `acceptRepair`, `startRepair`, `partsHold`, `requestCancellation`, `rejectCancellation`, `quote-action-handler`) NEVER flip `is_immobile` and NEVER enter/exit `'COMPLETED'` or `'CANCELLED'`.
- Therefore, M1 attaches `fn_sync_equipment_immobility()` (`OWNER TO postgres` `SECURITY DEFINER SET search_path = ''`, `AFTER INSERT OR UPDATE OF status, is_immobile ON public.repair_requests`) with an **early short-circuit** before querying/updating `equipment`:
  1. If `TG_OP = 'INSERT'` and `COALESCE(NEW.is_immobile, false) = false`, return `NULL` immediately (`0` lock, `0` write to `equipment`).
  2. If `TG_OP = 'UPDATE'` and `NEW.is_immobile IS NOT DISTINCT FROM OLD.is_immobile` and `(OLD.status IN ('COMPLETED', 'CANCELLED')) = (NEW.status IN ('COMPLETED', 'CANCELLED'))`, return `NULL` immediately (`0` lock, `0` write — zero lock inversion risk on active `repair_requests` updates!).
  3. Otherwise, recompute `v_new_immobile` and perform conditional `UPDATE public.equipment` (under `SET LOCAL terrabyte.equipment_op = 'immobility_sync'` subblock) **only** when `is_immobile IS DISTINCT FROM v_new_immobile` (while all M1/M3 terminal and immobile intake/cancel/completion/dropoff RPCs lock `equipment FOR UPDATE` FIRST per `B3`).

---

### 4.2 Complete 71-Function Ownership, `search_path` & M1 Compatibility Inventory

| # | Schema | Exact Function Signature (`pg_get_function_identity_arguments`) | Owner (`PG17`) | Mode | `search_path` Config | `equipment` Ref / Write | Callers (DB / App) | M1 Guard Impact & Action Required |
| :---: | :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- |
| 1 | `app_security` | `app_security.can_view_profile(uuid)` | `supabase_admin` | `DEF` | `""` | None | `profiles` RLS (`#35`) | Read-only helper; zero `equipment` impact. |
| 2 | `public` | `accept_facility_invitation(uuid)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L605` | Facility memberships only; zero impact. |
| 3 | `public` | `adjust_service_centre_part_stock(uuid,integer,text)` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | Parts desk UI | Depot inventory only; zero impact. |
| 4 | `public` | `admin_dispatch_technician(uuid,uuid,text,uuid)` | `supabase_admin` | `DEF` | `""` | Ref (`error`/var only), No write | `technicians.ts#L470` | Updates `repair_requests.technician_id`/`status_since` only (`fn_sync_equipment_immobility` trigger columns `status`/`is_immobile` untouched). **Safe in M1.** |
| 5 | `public` | `admin_provision_staff(text,text,user_role,text,text,text)` | `supabase_admin` | `DEF` | `""` | None | Staff onboarding | `profiles` / `auth` only; zero impact. |
| 6 | `public` | `admin_repair_corrupted_diagnostic(uuid,text)` | `supabase_admin` | `DEF` | `public, pg_temp` | None | Visual diagnostic admin | `repair_requests.assessment` only; zero impact. |
| 7 | `public` | `admin_set_technician_verification(uuid,boolean)` | `supabase_admin` | `DEF` | `""` | None | `technicians.ts#L822` | Flagged **`BLK-B04`** (updates `technician_profiles.is_verified` as `supabase_admin` against `CURRENT_USER = 'postgres'` trigger); unaffected by M1 `equipment` guard. |
| 8 | `public` | `approve_technician_skill(uuid,text)` | `supabase_admin` | `DEF` | `""` | None | `technicians.ts#L1105` | Flagged **`BLK-B04`** (`verified_skills`); track outside M1 `equipment` guard. |
| 9 | `public` | `authorize_equipment_handover(uuid,text)` | `supabase_admin` | `DEF` | `""` | Ref (read/text), No write | `handover.ts#L319` | Updates `handover_*` columns only (post-`COMPLETED`); zero `equipment` write. |
| 10 | `public` | `check_table_rls()` | `postgres` | `DEF` | `<none>` | Lists `'equipment'` string | Diagnostic check | Read-only SQL over `10` Ph 1 tables (`search_path`/`32`-table coverage noted for M6/Ph 17). Zero write. |
| 11 | `public` | `claim_repair_visual_diagnostic(uuid,boolean)` | `supabase_admin` | `DEF` | `public, pg_temp` | None | `assess-visual-defect.ts#L169` | Locks `repair_requests`, edits `assessment`; zero impact. |
| 12 | `public` | `confirm_farmer_equipment_collection(uuid)` | `supabase_admin` | `DEF` | `""` | Ref (text), No write | `handover.ts#L373` | Updates `farmer_collection_*` only; zero impact. |
| 13 | `public` | `confirm_service_centre_part_handoff(uuid)` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | Parts handoff | Updates `service_centre_part_requests` / `repair_requests.parts_hold`; zero impact. |
| 14 | `public` | `create_quote_atomic(uuid,text,numeric,numeric,text,text,jsonb)` | `postgres` | `DEF` | `public, pg_temp` | None (`ref_rr = t`) | `quotes.ts` | Updates `repair_requests.status` -> `'QUOTE_PENDING'` / `'WAITING_FOR_PARTS'`; M1 `fn_sync_equipment_immobility()` short-circuits cleanly; no `terrabyte.equipment_op` GUC so cannot mutate `equipment` (**Scenario c protected!**). |
| 15 | `public` | `current_clerk_id()` | `postgres` | `DEF` | `<none>` | None | Legacy JWT helper | Read-only JWT `sub`; zero impact. |
| 16 | `public` | `current_profile_id()` | `postgres` | `DEF` | `""` | None | RLS & all RPCs | Core identity helper (`auth_user_id`/`clerk_user_id`); **repaired cleanly by Option B `#01`** on fresh install! |
| 17 | `public` | `current_user_role()` | `postgres` | `DEF` | `""` | None | RLS & all RPCs | Core role helper; **repaired cleanly by Option B `#01`** on fresh install! |
| 18 | `public` | **`delete_user_account()`** | `postgres` | `DEF` | `""` | **YES (`DELETE equipment`)** | `profile.ts#L224` | **M1 ACTION REQUIRED (`B4`)**: Forward-update to delete Phase 1–15 children before parents, set `terrabyte.allow_governed_teardown = 'on'` & `terrabyte.equipment_op = 'governed_teardown'`, and anonymize cleanly. |
| 19 | `public` | `dismiss_technician_skill(uuid,text)` | `supabase_admin` | `DEF` | `""` | None | `technicians.ts#L1153` | Flagged **`BLK-B04`** (`ai_suggested_skills`); outside M1 `equipment` guard. |
| 20 | `public` | `execute_equipment_handover_release(uuid,text)` | `supabase_admin` | `DEF` | `""` | Ref (text), No write | `handover.ts#L342` | Updates `handover_*` only; zero impact. |
| 21 | `public` | **`execute_workshop_dropoff_checkin(uuid,text)`** | `supabase_admin` | `DEF` | `""` | Ref (text), No write | `facility-capacity.ts#L510` | **Option A Custody Boundary**: Locks `repair_facilities -> repair_requests -> facility_bay_reservations`, sets `dropped_off_*`, issues `RCP-TB-*`. Zero `equipment` write; explicitly separated from Option A operating-hour submission (`§7.2`). |
| 22 | `public` | `farmer_request_technician(uuid,uuid)` | `supabase_admin` | `DEF` | `""` | Ref (msg), No write | `technicians.ts#L592` | Sets `repair_requests.technician_id` (`REQUESTED` state); zero impact. |
| 23 | `public` | `finalize_repair_visual_diagnostic_failure(uuid,uuid,text,text,boolean)` | `supabase_admin` | `DEF` | `public, pg_temp` | None | `gemini-diagnostic.ts#L160` (`service_role`) | Updates `repair_requests.assessment` only; zero impact. |
| 24 | `public` | `fn_validate_repair_request_facility_drop_off()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_validate_repair_request_facility_drop_off` on `repair_requests` | Validates `is_immobile` vs `WORKSHOP_DROPOFF` on `repair_requests`; preserves invariant with M1/M3 RPCs. |
| 25 | `public` | `get_facility_capacity_breakdown(uuid)` | `supabase_admin` | `DEF` | `""` | Ref (text), No write | `facility-capacity.ts#L96` | `STABLE` read RPC; zero impact. |
| 26 | `public` | `get_facility_handover_location(uuid)` | `supabase_admin` | `DEF` | `""` | Ref (text), No write | `handover.ts#L398` | Read RPC; zero impact. |
| 27 | `public` | `get_facility_management_profile(uuid)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L290` | Read RPC; zero impact. |
| 28 | `public` | `get_repair_assignment_history(uuid)` | `supabase_admin` | `DEF` | `""` | None | `technicians.ts#L534` | Read RPC; zero impact. |
| 29 | `public` | `get_session_profile()` | `supabase_admin` | `DEF` | `""` | None | Auth/service layers | Read RPC; zero impact. |
| 30 | `public` | `get_storage_buckets()` | `postgres` | `DEF` | `<none>` | None | Storage verify helper | Read-only `storage.buckets` select; zero impact. |
| 31 | `public` | `get_technician_private_profile(uuid)` | `supabase_admin` | `DEF` | `""` | None | `technicians.ts#L1198` | Read RPC; zero impact. |
| 32 | `public` | `get_technician_workshop_profile(uuid)` | `supabase_admin` | `DEF` | `""` | None | Workshop UI | Read RPC; zero impact. |
| 33 | `public` | `grant_repair_visual_consent(uuid)` | `supabase_admin` | `DEF` | `public, pg_temp` | None | `visual-diagnostics-client.ts#L157` | Updates `assessment.visualDiagnostics.consent`; zero impact. |
| 34 | `public` | `guard_completed_repair_relationships()` | `supabase_admin` | `DEF` | `""` | Reads `NEW.equipment_id` only | Trigger `trg_guard_completed_repair_relationships` on `repair_requests` | Preserves `equipment_id` freeze on `COMPLETED`; compatible with M1 `complete_repair()`. |
| 35 | `public` | `guard_facility_drop_off_approval()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_guard_facility_drop_off_approval` on `repair_facilities` | Guards `drop_off_approved`; zero impact. |
| 36 | `public` | `guard_owner_membership_mutation()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_guard_owner_membership_mutation` on `facility_memberships` | Guards facility `OWNER` membership; zero impact. |
| 37 | `public` | `guard_repair_completion_load_test()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_guard_repair_completion_load_test` on `repair_requests` | Enforces `load_test_passed = TRUE` on `'COMPLETED'`; M1 `complete_repair()` preserves prerequisite cleanly. |
| 38 | `public` | `guard_repair_messages_update()` | `postgres` | `DEF` | `public, pg_temp` | None | Trigger `trg_guard_repair_messages_update` on `repair_messages` | Guards message edits; zero `terrabyte.equipment_op` so cannot mutate `equipment` (**Scenario c**). |
| 39 | `public` | `guard_service_history_immutability()` | `supabase_admin` | `INV` | `""` | None | Trigger `trg_guard_service_history_immutability` on `service_history` | Blocks all `UPDATE` on `service_history`; compatible with M1 `complete_repair()` `INSERT`. |
| 40 | `public` | `guard_technician_profile_mutation()` | `supabase_admin` | `INV` | `""` | None | Trigger `trg_guard_technician_profile_mutation` on `technician_profiles` | Flagged **`BLK-B04`**: `SECURITY INVOKER` check `CURRENT_USER = 'postgres'` conflicts with `supabase_admin` Phase 13 RPCs (`#7,#8,#19,#49,#71`). Zero M1 `equipment` impact. |
| 41 | `public` | `handle_facility_owner_membership()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_facility_owner_membership` on `repair_facilities` | Inserts initial `OWNER` membership; zero impact. |
| 42 | `public` | `handle_facility_ownership_transfer()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_facility_ownership_transfer` on `repair_facilities` | Updates `facility_memberships`; zero impact. |
| 43 | `public` | `handle_new_user()` | `postgres` | `DEF` | `""` | None | Trigger on `auth.users` (`#35`) | Creates `profiles` & `profile_auth_secrets`; zero `terrabyte.equipment_op` (**Scenario c**). |
| 44 | `public` | `invite_technician_to_facility(uuid,text,text)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L588` | Invitations only; zero impact. |
| 45 | `public` | `is_active_facility_member(uuid)` | `supabase_admin` | `DEF` | `""` | None | RLS helper | Read-only helper; zero impact. |
| 46 | `public` | `notify_admin_on_technician_registration()` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | Trigger `trg_notify_admin_on_technician_registration` on `technician_profiles` | Inserts `notifications`; zero impact. |
| 47 | `public` | `protect_profile_role()` | `postgres` | `DEF` | `""` | None | Triggers `tr_protect_profile_role` & `trg_protect_profile_role` on `profiles` | Protects `profiles.role`; drop redundant `trg_protect_profile_role` idempotently if desired for parity. Zero `terrabyte.equipment_op` (**Scenario c**). |
| 48 | `public` | `protect_technician_verification()` | `postgres` | `DEF` | `public, pg_temp` | None | Trigger `trg_protect_technician_verification` on `technician_profiles` | Legacy verification guard; zero `terrabyte.equipment_op` (**Scenario c**). |
| 49 | `public` | `recalculate_technician_rating()` | `supabase_admin` | `DEF` | `""` | None | Trigger `trg_recalculate_technician_rating` on `technician_reviews` | Flagged **`BLK-B04`** (updates `technician_profiles.rating`/`review_count` as `supabase_admin`); zero M1 `equipment` impact. |
| 50 | `public` | `receive_service_centre_stock(uuid,integer,text)` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | Parts desk UI | Depot inventory only; zero impact. |
| 51 | `public` | `record_load_test_signoff(uuid,boolean,text)` | `supabase_admin` | `DEF` | `""` | None | `handover.ts#L257` | Updates `load_test_*` only (`repair_requests`); zero impact. |
| 52 | `public` | `record_offline_payment_clearance(uuid,text,text)` | `supabase_admin` | `DEF` | `""` | None | `handover.ts#L291` | Updates `payment_*` only; zero impact. |
| 53 | `public` | `reject_facility_invitation(uuid)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L618` | Invitations only; zero impact. |
| 54 | `public` | **`release_cancelled_workshop_equipment(uuid,text)`** | `supabase_admin` | `DEF` | `""` | Ref (text), No write (`ref_rr = t`) | `facility-capacity.ts#L551` | Updates `handover_status = 'RELEASED'` only (`status`/`is_immobile` untouched -> `fn_sync_equipment_immobility` NEVER fires in M1). Forward-harden in M3 (`OWNER TO postgres` + canonical `equipment -> repair_facilities -> repair_requests` lock order **`B3`**). |
| 55 | `public` | `release_workshop_bay_reservation(uuid,text)` | `supabase_admin` | `DEF` | `""` | None | `facility-capacity.ts#L470` | `facility_bay_reservations` only; zero impact. |
| 56 | `public` | `remove_facility_member(uuid,uuid)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L648` | `facility_memberships` only; zero impact. |
| 57 | `public` | `renew_workshop_bay_reservation(uuid,interval,text)` | `supabase_admin` | `DEF` | `""` | None | `facility-capacity.ts#L434` | `facility_bay_reservations` only; zero impact. |
| 58 | `public` | `request_service_centre_part(uuid,uuid,integer,text)` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | Parts desk UI | `service_centre_part_requests` only; zero impact. |
| 59 | `public` | `reserve_workshop_bay(uuid,uuid,interval)` | `supabase_admin` | `DEF` | `""` | None (`ref_rr = t`) | `facility-capacity.ts#L329`, `submit_workshop_dropoff_repair` | Locks `repair_facilities -> repair_requests -> facility_bay_reservations` (`is_immobile` read-only); **safe in M1**. |
| 60 | `public` | **`reset_demo_data()`** | `postgres` | `DEF` | `""` | **YES (`DELETE`/`UPSERT equipment`)** | `demo.ts#L54` | **M1 ACTION REQUIRED (`Gap 6`)**: Forward-update with `ALTER FUNCTION ... OWNER TO postgres`, set `terrabyte.allow_governed_teardown = 'on'` & `terrabyte.equipment_op = 'governed_teardown'`, demo-ID-scoped child-before-parent teardown + canonical tractor `baseline_hours`/`'DEMO_SEED'` logs. Preserve `*.staging` + `*.nagpur` UUID pairs cleanly. |
| 61 | `public` | `return_service_centre_part(uuid,uuid,integer,text)` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | Parts desk UI | Depot inventory + parts requests; zero impact. |
| 62 | `public` | `revise_quote_atomic(uuid,uuid,text,numeric,numeric,text,text,text,jsonb)` | `postgres` | `DEF` | `public, pg_temp` | None (`ref_rr = t`) | `quotes.ts` | Updates `repair_requests.status` within active states; M1 immobility sync short-circuits; lacks `terrabyte.equipment_op` (**Scenario c**). |
| 63 | `public` | `revoke_facility_invitation(uuid)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L631` | Invitations only; zero impact. |
| 64 | `public` | `revoke_repair_visual_consent(uuid)` | `supabase_admin` | `DEF` | `public, pg_temp` | None | `visual-diagnostics-client.ts#L188` | Updates `assessment.visualDiagnostics.consent`; zero impact. |
| 65 | `public` | `save_repair_visual_diagnostic(uuid,uuid,uuid,jsonb)` | `supabase_admin` | `DEF` | `public, pg_temp` | Reads `make, model` only | `gemini-diagnostic.ts#L366` (`service_role`) | Selects `equipment.make, model`; updates `repair_requests.assessment` only. Zero M1 write conflict. |
| 66 | `public` | `set_current_timestamp_updated_at()` | `postgres` | `INV` | `<none>` | Fires on `equipment` (`BEFORE UPDATE`) | Trigger `handle_equipment_updated_at` (+ 4 tables) | Sets `NEW.updated_at := now()` (`INVOKER`); all Layer 3 operations in `guard_equipment_mutation()` explicitly allow `updated_at` changes cleanly! |
| 67 | `public` | **`submit_workshop_dropoff_repair(uuid,uuid,text[],text,text,text[],jsonb,double precision,double precision,double precision,uuid,boolean)`** | **`supabase_admin`** | `DEF` | `""` | **YES (`UPDATE equipment SET status = 'In Repair'`)** | `facility-capacity.ts#L384` | **CRITICAL M1 BLOCKER (`BLK-B01`)**: **MUST MOVE HARDENING FROM M3 TO M1.** Forward `CREATE OR REPLACE FUNCTION` + **`ALTER FUNCTION ... OWNER TO postgres`**, check `v_equipment.is_immobile = FALSE`, wrap `UPDATE equipment SET status = 'In Repair'` in nested-safe `terrabyte.equipment_op = 'lifecycle_status'` subblock BEFORE `reserve_workshop_bay()`. |
| 68 | `public` | `transfer_facility_ownership(uuid,uuid)` | `supabase_admin` | `DEF` | `""` | None | `facilities.ts#L678` | `repair_facilities` / `facility_memberships` only; zero impact. |
| 69 | `public` | `trg_enforce_technician_part_request_fields()` | `supabase_admin` | `DEF` | `public, pg_temp` | None | Trigger `trg_protect_technician_part_request_fields` | `service_centre_part_requests` only; zero impact. |
| 70 | `public` | `update_service_centre_part_request_eta(uuid,timestamp with time zone,text)` | `supabase_admin` | `DEF` | `public, auth, pg_temp` | None | ETA modal UI | `service_centre_part_requests` only; zero impact. |
| 71 | `public` | `verify_technician_kyc(uuid,text,text,text)` | `supabase_admin` | `DEF` | `""` | None | `technicians.ts#L1059` | Flagged **`BLK-B04`** (updates `technician_profiles.kyc_*`/`is_verified` as `supabase_admin` against `CURRENT_USER = 'postgres'` trigger); track cleanly alongside other 4 Ph 13 RPCs. |

### 4.3 Summary of Flagged Phase 13/14 Functions

1. **Moved to M1 (`BLK-B01` Critical Mandatory Compatibility)**: `submit_workshop_dropoff_repair(...)`, `delete_user_account()`, and `reset_demo_data()` MUST execute as `OWNER TO postgres` with explicit `terrabyte.equipment_op` (+ `terrabyte.allow_governed_teardown` for teardown) in **M1**, preserving 100% of Phase 14 intake/bay-hold workflows under active M1 guards.
2. **Kept in M3 (`B3` Lock Order Hardening)**: `release_cancelled_workshop_equipment(uuid, text)` (updates `handover_status` only -> safe in M1, forward-aligned in M3 to `OWNER TO postgres` + canonical `equipment -> repair_facilities -> repair_requests -> facility_bay_reservations` lock order).
3. **Option A Verified (`No Change Required`)**: `execute_workshop_dropoff_checkin(uuid, text)` touches zero `equipment` columns and strictly remains physical custody check-in (`OWNER`/`MANAGER`/`admin`).
4. **Tracked Pre-Existing Phase 13 Ownership Debt (`BLK-B04` — Outside Phase 15 M1 Equipment Guards)**: `guard_technician_profile_mutation()` (`CURRENT_USER = 'postgres'`) vs `verify_technician_kyc()`, `approve_technician_skill()`, `dismiss_technician_skill()`, `recalculate_technician_rating()`, and `admin_set_technician_verification()` (`supabase_admin`). Note cleanly for M6 Batch A post-apply reconciliation / `ADR-010` Phase 17 audit (always apply `ALTER FUNCTION ... OWNER TO postgres;` explicitly when Phase 15 or catch-up hardening updates them; keep `20261106160000` unedited so [`tests/phase-13-db-invariants.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-13-db-invariants.test.mjs) stays 100% green).

---

## 5. Exact M1 Plan Amendment Proposal for `PHASE15_IMPLEMENTATION_PLAN.md`

> [!NOTE]
> The changes below are a **PROPOSED AMENDMENT SPECIFICATION ONLY** targeting [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md). Zero lines inside `PHASE15_IMPLEMENTATION_PLAN.md` have been edited yet.

### 5.1 Section-by-Section Amendment Specification

| Target Section (Lines in `PHASE15_IMPLEMENTATION_PLAN.md`) | Required Amendment |
| :--- | :--- |
| **`§3` Discovery Reconciliation Table (`L69`)** | Expand `equipment Table Security & Lifecycle Split-Write Gap (B1)` row to state explicitly that forward hardening of [`submit_workshop_dropoff_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261108223000_phase14_m4_concurrency_and_admin_integrity.sql#L15-L195) (`OWNER TO postgres`, `terrabyte.equipment_op = 'lifecycle_status'`, `v_equipment.is_immobile = FALSE`) moves into **M1**, and `guard_equipment_mutation()` upgrades to **3-layer defense (`CURRENT_USER = 'postgres'` + nested-safe `terrabyte.equipment_op` + per-op column allowlist)** plus explicit `service_role` & `authenticated` column DAC revocation. |
| **`§5 M1` (`L112–127`) & `§5 M3` (`L190–191`)** | 1. **In `M1`**: Add [`submit_workshop_dropoff_repair()`](file:///d:/Projects/TerraByte/supabase/migrations/20261108223000_phase14_m4_concurrency_and_admin_integrity.sql#L15-L195) (`OWNER TO postgres`, `v_equipment.is_immobile = FALSE`, `terrabyte.equipment_op = 'lifecycle_status'`); document all `terrabyte.equipment_op` operation scopes (`hour_log`, `hour_correction`, `admin_moderation`, `meter_replacement_moderation`, `baseline_init`, `lifecycle_status`, `immobility_sync`, `governed_teardown`) and `BEFORE INSERT` initial registration invariant (`status = 'Operational'`, `is_immobile = false`, `baseline_hours = operating_hours`); specify explicit `REVOKE` from `PUBLIC, anon, authenticated, service_role` on `public.equipment` AND on all new M1 tables (overriding `#03` `pg_default_acl`); add `primary_crop` in M1 (keeping `maintenance_profile` for M2) so `GRANT UPDATE (photo_url, primary_crop, updated_at)` and `guard_equipment_mutation()` compile with zero M2-column dependency.<br>2. **In `M3`**: Replace *"forward-updated `submit_workshop_dropoff_repair`"* with *"preserved M1-hardened `submit_workshop_dropoff_repair`"* while retaining `release_cancelled_workshop_equipment` (`B3` lock order) and `book_preventive_package` (`terrabyte.equipment_op = 'lifecycle_status'`) in M3. |
| **`§7.1 M1` (`L282–329`)** | Clarify `primary_crop` is added in M1 (`maintenance_profile` in M2); embed explicit `guard_equipment_mutation()` `BEFORE INSERT OR UPDATE OR DELETE` per-operation column allowlists & state invariants (`§2.2` above); add explicit `REVOKE ALL` / `GRANT SELECT, INSERT` / `GRANT UPDATE (...)` DAC statements covering `service_role` as well as `authenticated`/`anon`/`PUBLIC`; document `DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.profiles` parity cleanup and `idx` / `profiles` idempotency guard. |
| **`§7.2` (`L466–477`)** | Move `submit_workshop_dropoff_repair(...)` forward hardening into M1 RPC table row `§7.2`; specify `terrabyte.equipment_op` capability token + nested-safe PL/pgSQL save/restore subblock contract across every M1/M3 `OWNER TO postgres` RPC (`record_equipment_hours`, `review_equipment_hour_correction`, `admin_moderate_equipment_hours`, `create_breakdown_repair_request`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`, `submit_workshop_dropoff_repair`, `book_preventive_package`, `fn_sync_equipment_immobility`); specify `delete_user_account()` & `reset_demo_data()` set both `terrabyte.allow_governed_teardown = 'on'` and `terrabyte.equipment_op = 'governed_teardown'`. |
| **`§8.1–8.2` (`L486–512`)** | Replace ambient `CURRENT_USER = 'postgres'` description with the full 3-layer `terrabyte.equipment_op` architecture (addressing all 7 scenarios `(a)–(g)`); explicitly document `REVOKE UPDATE, DELETE, TRUNCATE` on `public.equipment` from **`service_role`** (following Phase 13 `technician_profiles` precedent) and overriding `#03` `pg_default_acl` (`postgres` + `supabase_admin`) on all `9` new Phase 15 tables; cross-reference `PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md` for Option-B clean-install parity & pre-existing `BLK-B04` tracking. |
| **`§11 TEST-15-01` (`L622`), `§12 M1 Exit Criteria` (`L635`), `§13 Risks` (`L648–650`), `§19 B1–B3` (`L744–746`)** | Add **Clean-Baseline Replay Gate** and `TEST-15-01A..E` assertions (`proowner = 'postgres'`, `terrabyte.equipment_op` scenarios `(a)–(g)`, `service_role` denial on `equipment`, Phase 14 Workshop Drop-Off `submit_workshop_dropoff_repair` pass under active M1 guard, both upgrade paths `#01..#46 -> M1` clean PG17 AND `terrabyte_phase14_m1_test -> M1` verified); update M1 Exit Criteria, Risks, and Matrix rows `B1`–`B3` to match M1 scope move cleanly. |

### 5.2 Exact Execution & Rollout Sequence (Upon Project Owner Authorization Only)

1. **Stage 1 — Authorized Option-B Commit & Plan Amendment (`phase-15`)**:
   - Upon explicit Project Owner approval, apply the 5 surgical Option-B file edits (`#01` [resolving `BLK-A01` & `BLK-A02` Option 2A], `#11`, `#27`, `#30`, `#33`) + §5.1 amendments to [`PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) in a **single normal forward Git commit** (preserving pushed Lovable history).
2. **Stage 2 — Empty Disposable PG17 `46`-Migration Replay Verification**:
   - Replay all `46` repaired migrations chronologically via isolated local PG17 instance; confirm `0` errors across `#01`–`#46`, `46/46` recorded ledger versions, exact schema parity against preserved `terrabyte_phase14_m1_test`, and clean `100%` pass on all `25` existing test suites (`npm test`, zero test modifications).
3. **Stage 3 — Phase 15 M1 Implementation & Dual-Path PG17 Testing** *(Requires Explicit M1 Start Authorization)*:
   - Author M1 forward migration (`>` `#46`) + M1 TS services (`repair-requests.ts`, `equipment.ts`, Farmer/Technician/Admin UI) + `TEST-15-01A..E`.
   - Verify **both** upgrade paths locally: (a) clean `#01..#46 -> M1` on disposable PG17 and (b) `terrabyte_phase14_m1_test -> M1`, plus `npm test` and `npm run build:production`.
4. **Stage 4 — M2–M5 & M6 / Checkpoint S1 Staging Reconciliation (`ubqgvhcfmrvnmrbllcom`)**:
   - Run mandatory read-only pre-M6 ledger audit (`§1.4`), capture restorable `pg_dump` backup, confirm `ADR-009`, and apply single cumulative DB-before-code rollout (`Batch A #40..#46 + Batch B M1..M5`). Also audit `BLK-B04` (`verify_technician_kyc` etc. `OWNER TO postgres`) readiness cleanly.
5. **Stage 5 — Exclusive Phase 17 Production Cutover (`hwdrypkvszwrcraujctw`)**:
   - Run mandatory read-only pre-Phase-17 ledger & enum audit (`§1.4`), reconcile `.temp/remote_migrations.json`, exclude/scrub `#39` (`20261106153000`), and execute under `ADR-010` / Phase 17 cutover approval.

---

## 6. Automated & Manual Regression Verification Plan

### 6.1 Automated Regression Suites (Zero Modifications to Existing `25` `.test.mjs` Files)

| Suite / Gate | Scope | Exact Verified Assertions |
| :--- | :--- | :--- |
| **`Clean-Baseline Replay Gate`** *(Disposable PG17 M1 gate)* | Clean PG17 `0 -> #46 -> M1` | Confirms `0` SQLSTATE errors (`42703`, `55P04`, `22P02`, `42P10`, `23503`, `42883` = `0`); dynamic query across all `public` tables confirms `ROW LEVEL SECURITY` enabled, `profiles.email`/`clerk_user_id` present, `relacl` hardened on `equipment` and M1 tables, and `71+` expected functions present. |
| **Existing `25` `.test.mjs` Suites (`npm test`, Zero Edits)** | Regressions across Phases 1–14 | Particularly confirms: [`tests/profile-security-architecture.test.mjs`](file:///d:/Projects/TerraByte/tests/profile-security-architecture.test.mjs) passes against `#01`–`#35`; [`tests/parts-desk.test.mjs#L2717-2846`](file:///d:/Projects/TerraByte/tests/parts-desk.test.mjs#L2717-L2846) & [`tests/auth-production-compatibility.test.mjs`](file:///d:/Projects/TerraByte/tests/auth-production-compatibility.test.mjs) pass on `completeRepair()` / `createEquipment()`; [`tests/phase-14-live-postgres.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs), [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs), and [`phase-14-m4-dropoff-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs) pass (`pg` `postgres` fixtures untouched). |
| **`TEST-15-01A` — 7-Scenario `terrabyte.equipment_op` Security Suite** | Live PG17 `M1` | Tests every threat vector `(a)–(g)`: **(a)** farmer `UPDATE status`/`operating_hours` fails `42501` while `photo_url`/`primary_crop` succeeds; **(b)** tech `SET LOCAL terrabyte.equipment_op = 'hour_log'` still fails `42501`; **(c)** unrelated `postgres`-owned function without GUC fails `42501` attempting to alter `operating_hours` or `status`; **(d)** valid M1 RPC succeeds; **(e)** nested `complete_repair()` / `fn_sync_equipment_immobility()` restores outer GUC cleanly (`current_setting('terrabyte.equipment_op', true)` empty post-call); **(f)** exception inside caught subblock + aborted TX leaves `terrabyte.equipment_op` empty; **(g)** active `'hour_log'` GUC attempting `status = 'Operational'` or `operating_hours < OLD` and `'lifecycle_status'` attempting `operating_hours = 0` fail closed `42501`! |
| **`TEST-15-01B` — `public.equipment` DAC & `service_role` Isolation** | Live PG17 `M1` | Asserts `anon` has zero grants on `equipment`, `equipment_hour_logs`, `equipment_hour_corrections`; **`service_role` direct `UPDATE equipment SET operating_hours = 999` / `status = 'Operational'` / `DELETE` fails `42501`**; `INSERT` as `authenticated` spoofing `status = 'In Repair'` or `is_immobile = true` fails `42501`. |
| **`TEST-15-01C` — Phase 14 Workshop Drop-Off Compatibility (`BLK-B01`)** | Live PG17 `M1` | Confirms `submit_workshop_dropoff_repair` has `proowner = 'postgres'` and executes end-to-end as Farmer & Admin under active `guard_equipment_mutation()` (reserves 24h bay, sets `status = 'In Repair'`, rejects `is_immobile = true` with `IMMOBILE_LOCK`). |
| **`TEST-15-01D` — Option A, `'REQUESTED'` Lock & Correction Governance** | Live PG17 `M1` | Owning farmer & assigned accepted (`ACCEPTED`/`IN_PROGRESS`) tech succeed (`INTEGER` hours, server-derived `entry_type`); **`admin` and non-assigned active Facility `OWNER`/`MANAGER` rejected (`42501`) from `record_equipment_hours`**; assigned tech rejected while `'REQUESTED'`/`'CANCELLATION_REQUESTED'`; bidirectional `admin_moderate_equipment_hours` enforces `>= 15`-char reason + mandatory `METER_REPLACEMENT` `evidence_reference` (`>= 5` chars) + anonymization `chk_correction_direction_and_scope` parity. |
| **`TEST-15-01E` — B1/B3/B4 Lifecycle & Teardown Parity** | Live PG17 `M1` | Exercises `create_breakdown_repair_request`, `complete_repair` (atomic `INV-*` `service_history`), `cancel_repair_request`, `approve_repair_cancellation`, `decline_repair_request` (`declined_by`, `'REQUESTED'`, `repair_assignment_history`, post-decline former-tech RLS denial, notifications), multi-repair `fn_sync_equipment_immobility()` (completing repair #1 preserves `is_immobile = true` while repair #2 open), `delete_user_account()` (both branches), and demo-ID-scoped `reset_demo_data()`. |

---

### 6.2 Manual Regression Verification Checklist *(Local Vite + PG17 Post-M1)*

1. **Workshop Drop-Off & `BLK-B01` Parity**: Farmer submits Workshop Drop-Off request for `Operational` equipment → `24h` bay held, `equipment.status = 'In Repair'`; immobile machine rejected cleanly with advisory Doorstep prompt.
2. **Option A Check-In vs. Operating Hours Separation**: Non-assigned Facility `OWNER`/`MANAGER` opens check-in dialog → physical custody & `RCP-TB-*` receipt issued cleanly with **zero** operating-hour input exposed; API call to `record_equipment_hours` by manager returns `42501`.
3. **Dispatch, `'REQUESTED'` Pre-Acceptance Lock, Decline & Completion**: Newly dispatched technician cannot log hours, notes, or checklists while `'REQUESTED'`; **Decline** (`decline_repair_request()`) cleanly unassigns back to `'REQUESTED'` queue, records `repair_assignment_history` & notifications, and removes former tech access; re-dispatched tech **Accepts**, completes quote/parts/load-test/payment-clearance/handover gates, and runs `complete_repair()` with zero post-completion `42501`.
4. **Farmer Equipment Profile & Downward Correction vs. Admin Moderation**: Farmer updates `photo_url` / `primary_crop`, logs higher integer hours, submits `< current_hours` correction request (`>= 10` chars), Admin approves/rejects (including stale auto-reject check) and executes `METER_REPLACEMENT` moderation (`>= 15` chars + evidence ref) with farmer transparency notification.
5. **Cancellation, Multi-Repair Immobility & Teardown**: Cancel checked-in workshop repair → run `release_cancelled_workshop_equipment()` → verify `equipment.status` & `is_immobile` accurately reflect remaining active repairs; run Demo Reset and disposable Account Deletion confirming zero `23503` errors and intact non-demo records.

---

## 7. Required Project Owner Decisions Before Proceeding

Phase 15 remains **PAUSED** at planning/review stage pending explicit Project Owner sign-off on:

1. **Decision A — Authorize Stage 1 & Stage 2 (Option-B Historical Compatibility Commit + Clean PG17 Parity Run)**:
   - Approve committing the surgical clean-install fixes across the 5 files (`#01` [fixing `BLK-A01` & Option 2A for `BLK-A02` without editing `#21`], `#11`, `#27`, `#30`, `#33`) as one normal forward commit on `phase-15`, replaying all `46` migrations from scratch on a disposable PG17 instance, and verifying schema parity + `npm test`.
2. **Decision B — Approve `PHASE15_IMPLEMENTATION_PLAN.md` M1 Amendments (§5.1) + M1 Implementation Start (Stage 3)**:
   - Approve moving `submit_workshop_dropoff_repair()` hardening into M1, adopting the 3-layer `terrabyte.equipment_op` scoped capability guard across all 7 scenarios `(a)–(g)` and `public.equipment` `service_role` / `authenticated` DAC hardening, and explicitly authorize beginning Phase 15 **M1** implementation once Stage 2 passes.
3. **Note for M6 / Phase 17 Tracked Debt**:
   - Confirm whether [`guard_technician_profile_mutation()`](file:///d:/Projects/TerraByte/supabase/migrations/20261106160000_phase13_database_foundations.sql#L506-L545) vs `supabase_admin` Phase 13 KYC/skill/rating functions (`BLK-B04`) should be aligned (`ALTER FUNCTION ... OWNER TO postgres`) alongside M6 catch-up or explicitly scoped into Phase 17 `ADR-010` hardening.
