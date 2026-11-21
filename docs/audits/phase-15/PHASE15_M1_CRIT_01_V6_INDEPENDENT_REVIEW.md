# TerraByte Phase 15 `M1-CRIT-01` — Independent Architecture, Security & Verification Review of Remediation Plan `v6`

> [!WARNING]
> **REVIEW VERDICT: `CONDITIONAL PASS — SPECIFIC DOCUMENTATION FIXES REQUIRED`**  
> Revision `v6` of [`PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md`](./PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md) diagnoses the PostgreSQL 17 root cause accurately, selects the minimal and reversible **4-table ownership-alignment architecture**, preserves all `BLK-B02` DAC protections and [`BLK-B04`](#4-finding-by-finding-review) boundaries cleanly, and passes static programmatic verification against PG17 catalog snapshots ([`catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json)) and migrations `#01–#47` with **`0` mismatches** on `Q6–Q9` (`20` non-owner `relacl`, `38` target column ACLs / `53` total `attacl`, `19` M1 + `65` pre-M1 routines, `19` pre-M1 tables + `drop_off_receipt_seq`, and `76/76` RLS policies with `qual`/`with_check`).  
> **However, two automation/executability bugs in [`§3.5`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1423-L1486) (`psql` omitting `-q`/`\set QUIET on`, emitting `BEGIN`/`SET`/`COMMIT` into `.json` files, and `Q7`/`Q8` hardcoding `'supabase_admin'` inside `params` in tension with `§3.5`'s two-slot verbatim claim) plus a partial-alignment preflight bypass edge case in [`§4.4.1`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1556-L1667) and the absence of `pg_trigger` assertions (`26` triggers) require targeted corrections before/at implementation approval.**  
> This audit was **strictly read-only**: zero existing repository files, migrations, tests, seeds, containers, or hosted environments were touched or mutated, and Ralph Loop was **not** started.

---

## 1. Executive Summary & Final Verdict

- **Overall Technical Quality:** High. Through six iterations (`v1 -> v6`), the remediation specification matured into a disciplined, surgical design tailored to Supabase PostgreSQL 17 semantics (`ATExecChangeOwner`, PG16+ split `INHERIT`/`USAGE` vs. `SET` role options, `aclnewowner()` preservation of column ACLs, and read-only Statement-1 preflight).
- **What Is Proven Ready:**
  - Exact PG17 DAC root cause (`supabase_admin` ownership of `#01–#46` objects vs. non-superuser `postgres` owning `#47` routines with `rolbypassrls = true`, causing `42501` in `aclchk.c` rather than RLS) and the `30,008 ms` socket-leak hang in [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L555-L577).
  - Exact `4`-table alignment scope (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`) verified via full effective-privilege audit of all `25` `public.*` tables and `#47` routines (`reset_demo_data()` included).
  - `100%` static parity of [`Q6–Q9`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L486-L1421) against both `postgres` (`supabase_admin`-replayed) and `clean_pg` (`postgres`-replayed) snapshots in `catalog_parsed.json`, plus `76/76` traceability to `#01–#47` migrations.
  - Verbatim alignment of `§3.5` Column `3` / Column `4` ACL ordering expressions against `Q1–Q5` (`§3.4`), including separate handling of owner vs. non-owner ACL branches in `Q2`, `Q4`, and `Q5`.
  - Clean architectural isolation of `C1` (zero `TRUNCATE`), `C2` (`443`-test upgrade regression), `7.2A` (Statement-1 preflight negative probe), `7.2B` (separate empirical CLI runner atomicity probe), `BLK-B04`, and excluded M1 findings (`M1-HIGH-01..02`, `M1-MED-01..04`, `M1-LOW-01`).
- **Why Verdict Is `CONDITIONAL PASS — SPECIFIC DOCUMENTATION FIXES REQUIRED` (Not Unconditional `PASS`):**
  1. **Medium (`F-01`) — `§3.5` `psql` Wrapper Produces Malformed JSON Without Quiet Mode & Conflicts With Verbatim `Q7`/`Q8` Claims:** [`L1428`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1428) + [`L1432–L1447`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1432-L1447) invoke `psql -X --no-psqlrc -v ON_ERROR_STOP=1` with `BEGIN READ ONLY; SET LOCAL search_path = 'public'; \pset format unaligned \pset tuples_only on ... COMMIT;` **without `-q` (`--quiet`) or `\set QUIET on`**, causing `psql` to write `BEGIN`, `SET`, and `COMMIT` lines into `q1_tables.json`–`q9_rls_and_policies_assert.json` and break `JSON.parse()`. Additionally, `Q7` (`L737`) and `Q8` (`L997`) hardcode `'supabase_admin'::name AS expected_pre_m1_owner` inside CTE SQL, contradicting `L1430`'s claim that only two wrapper slots exist and `Q_i` is substituted verbatim.
  2. **Medium (`F-02`) — `§4.4.1` Preflight Skips Pre-Existing `#47`-Mutated Objects When `v_owner = 'postgres'` (Partial-Alignment / Custom-Executor Edge Cases):** Although [`§4.2`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1505) notes that `#47:39` (`profiles`), `#47:46` (`handle_new_user()`), etc. require ownership earlier than `L635`, `$m1_crit_01_owner_preflight$` ([`§4.4.1`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1604-L1656)) inspects only the `4` target tables and short-circuits on `IF v_owner = 'postgres' THEN CONTINUE;`. In a partially aligned database or non-`postgres` non-superuser run, preflight could pass Statement `1` and crash mid-file on `profiles`, `repair_requests`, `repair_notes`, `repair_timeline`, or the `5` pre-existing functions altered `OWNER TO postgres` in `#47`.
  3. **Low-Medium (`F-03`) — Zero `pg_trigger` Assertions in `Q1–Q9`:** All `26` catalog triggers (including `auth.users.on_auth_user_created`, the `5` M1 triggers, and untouched `BLK-B04` trigger `trg_recalculate_technician_rating`) are unverified in `Q1–Q9` (especially impactful for Topology `C1`, which omits test-suite execution).
  4. **Low (`F-04`–`F-06`) — Minor Hygiene & Completeness Items:** Disposable CLI `--workdir` copies of [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml#L1) retain `project_id = "hwdrypkvszwrcraujctw"` unless sanitized in temp dir; [`§1.1`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L27-L34) lists `6` of `7` roles (omitting `authenticator`); `Q4` [`L344`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L344) relies on `§3.5`'s `SET LOCAL search_path = 'public'` for `admin_provision_staff(p_role user_role)` whereas `Q7` strips `\mpublic\.user_role\M`; and `Q4` `proconfig` inside `§3.5` [`L1458`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1458) has trivial parenthesis-spacing differences relative to `Q4` [`L347–L356`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L347-L356).

> [!IMPORTANT]
> No architectural redesign is needed. Because items `F-01` and `F-02` directly govern how an automated executor implements preflight and runs `§3.5` exports, they should either be corrected cleanly in a short `v6 -> v7` doc patch **or** mandated explicitly in the implementation authorization prompt before implementation begins.

---

## 2. Baseline & Plan Fingerprint Reviewed

Every fingerprint below was independently measured read-only against the workspace during this review:

| Artifact / Environment Indicator | Measured Value |
| :--- | :--- |
| **Git Branch & `HEAD`** | `phase-15` at `034c3778fefba25164ee73c19572b6906851c969` |
| **Git Staging Index (Pre-Review)** | Empty (`git diff --cached --stat` = `0` files) |
| **Git Working Tree (Pre-Review)** | `23` modified (`M`), `0` deleted (`D`), `6` untracked paths (`??`: [`docs/audits/phase-15/`](file:///d:/Projects/TerraByte/docs/audits/phase-15), [`src/components/admin/`](file:///d:/Projects/TerraByte/src/components/admin), [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts), [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql), [`phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs), [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs)) |
| **Reviewed Plan Document** | [`docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md) (**Revision `v6`**) |
| **Plan `v6` Line / Byte / SHA-256** | **`2,029` lines**, **`195,623` bytes**, SHA-256: `41B0C22EB3F9A6DA4B560CF7BCECA7D3BFA9109C865C77EEB4AEFD6BD965D650` |
| **Migration `#47` Checksum** | [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) — **`3,043` lines**, **`123,791` bytes**, SHA-256: `9583A8595E8A4442375F4EA50EB86BCF670A69414C720E8B64ECEB18613A60DA` |
| **Cached Catalog Snapshot** | [`scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json) — SHA-256: `8E612DBDFE82C12BCE648FFEED682003F8AD85B47B96CD826B5AC013EE052F74` |
| **Baseline Summary & Logs** | [`m1-bv-05-supabase-admin-summary.json`](file:///d:/Projects/TerraByte/scratch/phase-15/baseline-verify-20261110/m1-bv-05-supabase-admin-summary.json), [`PHASE15_M1_BASELINE_VERIFICATION_REPORT.md`](./PHASE15_M1_BASELINE_VERIFICATION_REPORT.md), [`PHASE15_M1_INDEPENDENT_REVIEW.md`](./PHASE15_M1_INDEPENDENT_REVIEW.md), [`PHASE15_M1_CONTROLLED_R2_RECOVERY_REPORT.md`](./PHASE15_M1_CONTROLLED_R2_RECOVERY_REPORT.md) (present) |
| **Local Supabase CLI & Temp Config** | `npx --no-install supabase --version` = **`3.1.0`**; [`supabase/.temp/cli-latest`](file:///d:/Projects/TerraByte/supabase/.temp/cli-latest) = `v3.1.0`; [`supabase/.temp/`](file:///d:/Projects/TerraByte/supabase/.temp) holds `linked-project.json`, `pooler-url`, `project-ref`, `remote_migrations.json`; [`supabase/config.toml`](file:///d:/Projects/TerraByte/supabase/config.toml) sets `project_id = "hwdrypkvszwrcraujctw"` |
| **Docker Preserved Baseline State** | `terrabyte_phase15_m1_baseline_bv` remained `Exited (255) 4 hours ago` (`127.0.0.1:54436->5432/tcp`); untouched throughout review |

---

## 3. Verified Technical Findings (Strict Epistemic Separation)

### 3.1 Directly Verified Facts (Observed From Source, Catalog Snapshots, Logs & Git)

1. **PG17 Roles & Inheritance (`catalog_parsed.json`):** Both `postgres` and `clean_pg` DB snapshots contain **`7`** non-system/Supabase roles (`anon`, `authenticated`, `authenticator`, `postgres`, `service_role`, `supabase_admin`, `supabase_auth_admin`). `supabase_admin` has `rolsuper = true`. `postgres` has `rolsuper = false`, `rolinherit = true`, `rolcreaterole = true`, `rolcreatedb = true`, **`rolbypassrls = true`**, and holds direct/transitive membership in `[anon, authenticated, authenticator, pg_create_subscription, pg_monitor, pg_read_all_data, pg_signal_backend, service_role, supabase_privileged_role]` — **not** `supabase_admin`. `service_role` has `member_of = []`.
2. **Baseline Test Counts (`m1-bv-05-supabase-admin-summary.json`):** The non-hanging `26`-suite aggregate recorded `exit: 1, tests: 422, pass: 407, fail: 15, cancelled: 0, skipped: 0`, with failures in [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) (`4`), [`phase-14-live-postgres.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs) (`2`), and [`phase-14-m4-dropoff-lifecycle.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs) (`9`), plus `TIMEOUT (30,008 ms, SIGTERM)` on [`phase-14-m3-live-db.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs).
3. **Socket Leak & Line Citations in Tests:**
   - [`phase-14-m3-live-db.test.mjs#L555-L576`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L555-L576) opens `client` (`L558`) and only calls `await client.end()` after assertions (`L575`, no `try ... finally`), matching `v6` `§1.3`.
   - [`phase-14-m4-dropoff-lifecycle.test.mjs#L1333`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333) enforces `DB_URL.includes("127.0.0.1:54332") || DB_URL.includes("localhost")`.
   - All `6` cited suites execute `TRUNCATE TABLE ... CASCADE` at [`phase-14-live-postgres.test.mjs#L88-L95`](file:///d:/Projects/TerraByte/tests/phase-14-live-postgres.test.mjs#L88-L95), [`phase-14-m3-live-db.test.mjs#L84-L91`](file:///d:/Projects/TerraByte/tests/phase-14-m3-live-db.test.mjs#L84-L91), [`phase-14-m4-dropoff-lifecycle.test.mjs#L82-L89`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L82-L89), [`phase-14-m5-dispatch.test.mjs#L82-L90`](file:///d:/Projects/TerraByte/tests/phase-14-m5-dispatch.test.mjs#L82-L90), [`phase-15-auth-registration-regression.test.mjs#L46-L65`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs#L46-L65), and [`phase-15-hours-and-rls.test.mjs#L117-L140`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L117-L140).
   - [`phase-15-hours-and-rls.test.mjs#L304, L702, L762, L1141-L1154`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L304-L1154) and [`phase-14-m4-dropoff-lifecycle.test.mjs#L274, L359, L1215, L1302`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L274-L1302) match `v6`'s exact citations.
4. **Catalog State (`catalog_parsed.json`):**
   - Exact `25` public tables (`relrowsecurity = true`, `relforcerowsecurity = false` across `25/25`).
   - Exact `4` tables lack full `service_role` DML and are mutated by `#47` `OWNER TO postgres` routines (`#47:1078..3008` verified line-by-line): `equipment` (`ar`, `attacl` only on `3` cols), `service_history` (`ar`), `technician_reviews` (`ar`), `technician_profiles` (`ard`, `attacl` on `18` cols). Remaining `19` pre-M1 tables all hold `service_role=arwd`/`arwdDxtm`; `2` M1 hour tables already hold `OWNER TO postgres` and `authenticated=r`.
   - Exact `84` non-extension routines (`64 + 1 app_security` pre-M1 + `19` M1), `53` `attacl` columns (`32` pre-M1 + `21` across `equipment`/`technician_profiles`), `1` sequence (`drop_off_receipt_seq`), and `26` triggers (`1` on `auth.users`, `25` on `public.*`).
   - Pre-M1 migrations `#01–#46` confirm `5` routines redefined in `#47` pre-existed (`handle_new_user`, `notify_admin_on_technician_registration`, `submit_workshop_dropoff_repair`, `delete_user_account`, `reset_demo_data`), while the remaining `14` `#47` routines are brand new in `#47`.
5. **Pre-Existing Tables Touched by `#47` DDL Beyond the `4` Targets:** `#47` also executes DDL on `public.profiles` ([`#47:39, 44`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L39-L44)), `auth.users` ([`#47:205-216`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L205-L216), conditional `DROP TRIGGER` only if `tgfoid` mismatches), `public.repair_requests` ([`#47:900`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L900)), `public.repair_notes` ([`#47:909`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L909)), and `public.repair_timeline` ([`#47:929`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L929)).
6. **Base Schema & CLI Files:** [`supabase_base_schemas.sql#L5263-L5269`](file:///d:/Projects/TerraByte/scratch/phase-15/supabase_base_schemas.sql#L5263-L5269) confirms `auth.users` is owned by `supabase_auth_admin` with `postgres` holding `INSERT, REFERENCES, DELETE, TRIGGER, TRUNCATE, MAINTAIN, UPDATE` and `SELECT WITH GRANT OPTION` (sufficient for `CREATE TRIGGER` if absent, NOT `DROP TRIGGER` if `tgfoid` differed unless superuser or `supabase_auth_admin`).

### 3.2 `v6` Plan Claims Verified vs. Specific Nuances

| `v6` Plan Claim | Verification Outcome | Nuance / Evidence |
| :--- | :---: | :--- |
| Root cause (`supabase_admin` vs `postgres` `rolsuper=false, rolbypassrls=true`) & `4`-table minimal set (`§1–§2`) | **Verified** | Exact `4` tables have restricted `service_role` ACLs and `#47` `postgres`-owned DML; `19` others keep `service_role` `arwd`. |
| PG17 `ATExecChangeOwner` preconditions (`USAGE`, target `SET`, schema `CREATE`, `rolsuper`) (`§4.3`) | **Verified** *(for the `4` target tables)* | Accurately models PG17 `object_ownercheck` (`USAGE`), `member_can_set_role` (`SET`), and namespace `ACL_CREATE` without `EXCEPTION ... WHEN ... NULL`. |
| `Q6–Q9` catalog invariants & `76` RLS `qual`/`with_check` (`§3.4`) | **Verified (`0` diffs)** | Programmatically verified `100%` against both `postgres` and `clean_pg` in `catalog_parsed.json` + traced `76/76` policies to `#01–#47`. |
| `§3.5` replaces all unresolved ACL ordering placeholders with verbatim `§3.4` expressions (`§3.5`) | **Verified** *(with 1 minor spacing diff)* | All owner & non-owner ACL `ORDER BY` clauses in `Q1`, `Q2`, `Q4`, `Q5` and `roles` in `Q3`/`Q9` match verbatim. `Q4` `proconfig` in `L1458` differs only in whitespace around parens. |
| `§3.5` `psql` wrapper template produces canonical JSON ready for automated `JSON.parse()` comparator | **Discrepancy (`F-01`)** | Missing `-q` / `\set QUIET on` leaves `BEGIN`, `SET`, `COMMIT` command tags on stdout; `Q7`/`Q8` require editing hardcoded `'supabase_admin'` in `params` for Topology `B` (beyond the documented 2 slots). |
| Top-of-file `$m1_crit_01_owner_preflight$` prevents mid-file ownership crashes (`§4.2`, `§4.4.1`) | **Partially Verified (`F-02`)** | True for `A/B/C1/C2/7.2A`; partial-alignment or non-`postgres` non-superuser cases can pass `IF v_owner = 'postgres' THEN CONTINUE` and fail at `#47:39` (`profiles`). |
| Strict `BLK-B04` & deferred M1 exclusions (`§2.4`, `§8.1`) | **Verified** | [`PHASE15_IMPLEMENTATION_PLAN.md#L505`](./PHASE15_IMPLEMENTATION_PLAN.md#L505) & `#40:430-545` match; `M1-HIGH-01..02`, `M1-MED-01..04`, `M1-LOW-01` accurately segregated. |

### 3.3 Prior Report Claims Assessed

- [`PHASE15_M1_BASELINE_VERIFICATION_REPORT.md#L217`](./PHASE15_M1_BASELINE_VERIFICATION_REPORT.md#L217) loosely wrote *"non-`BYPASSRLS` role `postgres`"*; `v6` (`L37–L38`) rightly catches and corrects this against `pg_roles` (`rolbypassrls = true`) and aligns with [`PHASE15_M1_INDEPENDENT_REVIEW.md#L90`](./PHASE15_M1_INDEPENDENT_REVIEW.md#L90).
- [`PHASE15_M1_INDEPENDENT_REVIEW.md#L96`](./PHASE15_M1_INDEPENDENT_REVIEW.md#L96) suggested transferring `equipment` plus *"consistently normalizing baseline M1-touched `public.*` tables/sequences... (`repair_requests`, `service_history`, `repair_timeline`, `notifications`, `facility_bay_reservations`, etc.)"*. `v6` (`§2.1`, `§2.4`) empirically narrows this from guesswork to the **exact `4` restricted tables** (`equipment`, `service_history`, `technician_profiles`, `technician_reviews`), proving the other `19` pre-M1 tables preserve `service_role=arwd` — an improvement in least-privilege restraint.

### 3.4 Independent Reviewer Conclusions

1. The `4`-table alignment architecture in `§4.4.2` plus read-only Statement-1 preflight (`§4.4.1`) is fundamentally sound and strictly minimal for `M1-CRIT-01`.
2. `v6`'s catalog invariants (`Q6–Q9`), `A/B/C1/C2` test separation, `7.2A` vs. `7.2B` distinction, and `BLK-B04` guardrail represent strong engineering rigor.
3. The remaining issues (`F-01` through `F-06`) are concrete documentation, `psql`-automation, preflight-edge-case, and `pg_trigger`-coverage refinements that are low-effort to fix cleanly.

### 3.5 Unexecuted Items Requiring Future Controlled Execution *(ZERO Live Execution Performed)*

Per strict read-only review rules, **none** of the following have been executed against live PostgreSQL 17 yet:
- Application of [`§4.4.1`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1556-L1667) or [`§4.4.2`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1669-L1771) SQL into [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql).
- Live execution of `Q1–Q9` or [`§3.5`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1423-L1486) export/comparison scripts.
- Live replay & verification of Topologies `A`, `B`, `C1`, and `C2`, or the isolated `reset_demo_data()` probe.
- Live execution of Supabase CLI `v3.1.0` probes [`§7.2A`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1836-L1890) (fail-before-mutation) and [`§7.2B`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1892-L1914) (empirical runner atomicity).

---

## 4. Finding-by-Finding Review

### Critical / High Findings

- **None (`0` Critical, `0` High).** No security bypass, RLS weakening, `BLK-B04` conflation, or unsafe migration destruction was found in `v6`'s proposed architecture.

### Medium Findings

#### `F-01` (**MEDIUM**) — [`§3.5`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1428-L1466) `psql` Export Template Lacks Quiet Suppression (`-q`) and Contradicts Two-Slot Verbatim Substitution for `Q7`/`Q8`
- **Location in `v6`:** [`§3.4` (`Q7` `L737`, `Q8` `L997`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L736-L998), [`§3.5` (`L1428–L1448`, `L1461–L1462`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1428-L1462).
- **Evidence:**
  1. `L1428` specifies `psql -X --no-psqlrc -v ON_ERROR_STOP=1` and `L1433–L1447` wraps `SELECT COALESCE(pg_catalog.jsonb_agg(...), '[]'::jsonb)::text ...;` between `BEGIN READ ONLY; SET LOCAL search_path = 'public';` and `COMMIT;`. In `psql`, `\pset tuples_only on` only suppresses query column headers and `(N rows)` footers — **it does NOT suppress SQL command completion tags (`BEGIN`, `SET`, `COMMIT`)**. Standard output capture (`> q1_tables.json`) produces:
     ```text
     BEGIN
     SET
     [{...}]
     COMMIT
     ```
     which fails `JSON.parse()` in the automated comparator (`L1474`).
  2. `L1430` states `"substitute <query_Qi_sql_from_section_3_4_without_semicolon> verbatim"`, yet `Q7` (`L737`) and `Q8` (`L997`) hardcode `SELECT 'supabase_admin'::name AS expected_pre_m1_owner`, while `L1461–L1462` instruct setting it to `'postgres'` for Topology `B` (requiring an undocumented manual SQL CTE edit rather than pure verbatim template substitution).
- **Technical Impact:** Running the `§3.5` command verbatim yields invalid `.json` artifacts and fails automated cross-topology comparison; running `Q7`/`Q8` verbatim fails Topology `B`.
- **Exact Correction:**
  - Add **`-q`** (or `\set QUIET on` prior to `BEGIN READ ONLY;` and/or `\o <output_file.json>` specifically around the `SELECT` statement) to the `§3.5` `psql` specification.
  - Parameterize `Q7`/`Q8` `params` explicitly as a third template slot (`<expected_pre_m1_owner>` or `psql` variable `:'expected_pre_m1_owner'::name` passed via `-v expected_pre_m1_owner=supabase_admin|postgres`) and update `L1430`/`L1465` from "two-slot" to document that third parameter cleanly.

#### `F-02` (**MEDIUM**) — [`§4.4.1`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1556-L1667) Statement-1 Preflight Skips Other `#47`-Mutated Objects and Non-`postgres` Non-Superuser Checks Under Partial Alignment
- **Location in `v6`:** [`§4.2` (`L1505`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1505), [`§4.3` Table (`L1546–L1553`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1546-L1553), [`§4.4.1` (`L1604–L1656`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1604-L1656).
- **Evidence:**
  - `§4.2` (`L1505`) accurately notes that `#47` mutates pre-existing objects outside the `4`-table alignment list (`L39`/`L44` `public.profiles`, `L46`/`L189` `handle_new_user()`, plus `L221`/`L271` `notify_admin_on_technician_registration()`, `L900` `repair_requests`, `L909` `repair_notes`, `L929` `repair_timeline`, `L1570`/`L1758` `submit_workshop_dropoff_repair()`, `L2599`/`L2755` `delete_user_account()`, `L2759`/`L3041` `reset_demo_data()`, and `L211` `DROP TRIGGER ... ON auth.users` only if `tgfoid` differs).
  - Yet `$m1_crit_01_owner_preflight$` (`§4.4.1`) iterates over **only** the `4` aligned tables and executes `IF v_owner = 'postgres' THEN CONTINUE;` (`L1626`).
  - Consequently: **(a)** if a DB had those `4` tables pre-aligned to `postgres` while `profiles`/`repair_requests`/`repair_notes`/`repair_timeline`/those `5` functions stayed `supabase_admin`-owned, non-superuser `postgres` passes preflight `100%` and crashes at `#47:39`; **(b)** if the `4` tables are already `postgres`-owned (`L1626`), an unrelated non-superuser `CURRENT_USER` (`<> 'postgres'`) lacking `USAGE` on `postgres` or `CREATE` on `public` also bypasses `L1634` and crashes at `#47:285` or `#47:312`.
- **Technical Impact:** Zero impact on the canonical topologies (`A`, `B`, `C1`, `C2`, `7.2A`), where all pre-M1 objects share one owner. Causes uninformative mid-file failure only in partial-alignment or custom non-superuser scenarios.
- **Exact Correction:** Keep `§4.4.2` (`L635+` alignment) strictly scoped to the `4` tables, **while widening read-only `$m1_crit_01_owner_preflight$` (`§4.4.1`)** for `!v_exec_is_super` to also assert:
  1. `CURRENT_USER` holds `CREATE` on schema `public` (needed to create `equipment_hour_*` and `14` new functions);
  2. When `v_owner = 'postgres'`, `CURRENT_USER = v_owner OR pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE')` is still true on the `4` tables (`ALTER TABLE public.equipment` at `#47:285`);
  3. Current-owner `USAGE` (plus `SET`/`CREATE` where `OWNER TO postgres` is applied) on `public.profiles`, `public.repair_requests`, `public.repair_notes`, `public.repair_timeline`, and any existing pre-M1 instances of `{handle_new_user, notify_admin_on_technician_registration, submit_workshop_dropoff_repair, delete_user_account, reset_demo_data}`. *(Do NOT touch `auth.users` unless `on_auth_user_created` exists with `tgfoid <> 'public.handle_new_user()'::regprocedure`, in which case report `auth.users` owner mismatch cleanly too.)*

#### `F-03` (**LOW–MEDIUM**) — `Q1–Q9` Catalog Assertions Omit `pg_trigger` Verification (`26` Active Triggers)
- **Location in `v6`:** [`§3.2`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L130-L145), [`§3.4`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L158-L1421), [`§7.1`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1818-L1824).
- **Evidence:** Direct inspection of `catalog_parsed.json` shows **`26`** triggers (`1` on `auth.users` -> `handle_new_user`, `25` on `public.*` including `trg_guard_equipment_mutation`, `trg_log_initial_equipment_hours`, `trg_sync_equipment_immobility`, `trg_guard_equipment_hour_logs_mutation`, `trg_guard_equipment_hour_corrections_mutation`, `trg_notify_admin_on_technician_registration`, and `BLK-B04` trigger `trg_recalculate_technician_rating`), all `tgenabled = 'O'`. Neither `Q1–Q5` nor zero-row assertions `Q6–Q9` inspect `pg_trigger` (`7.2A` only checks `to_regprocedure('public.guard_equipment_mutation()')`).
- **Technical Impact:** On Topology `C1` (where automated test suites are strictly prohibited from running to avoid `TRUNCATE`), a dropped or disabled (`tgenabled = 'D'`) trigger — or accidental tampering with `BLK-B04` trigger `trg_recalculate_technician_rating` — would not be detected by `Q1–Q9`.
- **Exact Correction:** Add a concise `Q10` (or `Q7b`) zero-row catalog check verifying all **`26`** expected triggers by `(table_schema, table_name, tgname, tgenabled = 'O', fn_schema, fn_name, tgdef)` across `A`, `B`, `C1`, `C2`.

### Low / Informational Findings

#### `F-04` (**LOW**) — Disposable `--workdir` `config.toml` Retains Production `project_id` Reference
- **Location in `v6`:** [`§7.2` (`L1834`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1834).
- **Evidence:** `v6` rightly instructs excluding [`supabase/.temp/`](file:///d:/Projects/TerraByte/supabase/.temp) from `<tmp_probe_workdir>`, but [`supabase/config.toml#L1`](file:///d:/Projects/TerraByte/supabase/config.toml#L1) itself starts with `project_id = "hwdrypkvszwrcraujctw"` (Production ref).
- **Correction:** When materializing the disposable temp `--workdir` copy outside the repo, rewrite `project_id = "terrabyte_m1_probe"` in `<tmp_probe_workdir>/supabase/config.toml` alongside omitting `.temp/`.

#### `F-05` (**LOW**) — Minor Catalog & Documentation Precision Deltas in `§1.1`, `Q4`, and `§3.5`
- **Locations in `v6`:** [`§1.1` (`L27–L34`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L27-L34), [`§3.4` (`Q4` `L344`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L344), [`§3.5` (`L1458`)](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1458).
- **Evidence:**
  1. `§1.1` documents `6` of the `7` non-system roles (`authenticator` is omitted: `rolsuper=false, rolinherit=false, rolcanlogin=true, rolbypassrls=false, member_of=[anon, authenticated, service_role]`). Non-blocking (`authenticator` owns zero objects).
  2. `Q4` `L344` emits raw `pg_get_function_identity_arguments(p.oid)` (unlike `Q7` `L846`, which strips `\mpublic\.user_role\M`). Inside `§3.5`'s `SET LOCAL search_path = 'public'`, `admin_provision_staff`'s `p_role user_role` renders identically; standalone execution outside `search_path = 'public'` would render `public.user_role`.
  3. `Q4` `proconfig` expression in `§3.5` [`L1458`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1458) is token-identical to `§3.4` [`L347–L356`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L347-L356), differing only by whitespace inside parentheses.
  4. `Q9` [`L1286`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1286) uses PostgreSQL's 63-byte truncated `policyname` (`'Farmers can insert reviews for completed repairs with service h'`), matching `pg_policies` accurately.

---

## 5. `Q1–Q9` Catalog Verification & `§3.5` Results

All programmatic checks ran read-only via stdin Node scripts against [`catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json) and all `47` SQL files in `supabase/migrations/`:

| Query / Protocol | Scope Verified | Result vs. `postgres` & `clean_pg` | Detailed Findings |
| :--- | :--- | :---: | :--- |
| **`Q1`** (`L165–233`) | `25` public tables (`ALIGNED_4`, `M1_NEW_2`, `PRE_M1_19`), RLS flags, owner vs. grantee `relacl`, resolved grantors | **Valid SQL & logic** | Matches `25` tables; owner vs. non-owner ACLs & raw/normalized grantors cleanly separated; matches `§3.5` Col `3`/`4` verbatim. |
| **`Q2`** (`L235–306`) | `53` `attacl` columns (`equipment` `3`, `technician_profiles` `18`, pre-M1 `32`), resolved grantors | **Valid SQL & logic** | Accurately accounts for `21` aligned/target + `32` untouched columns (all `32` pre-M1 columns confirmed single expected grantor in both DBs). |
| **`Q3`** (`L308–326`) | `76` RLS policies (`pg_policies`), sorted `roles`, `cmd`, `permissive`, `qual`, `with_check` | **Valid SQL & logic** | `array_agg(r_el ORDER BY r_el::text)` deterministic; matches `76/76` rows. |
| **`Q4`** (`L328–421`) | `84` non-extension routines (`M1_19` + `PRE_M1_65`), sorted `proconfig`, separated `proacl` | **Valid under `§3.5`** | Matches `§3.5` ACL expressions verbatim (`proconfig` whitespace diff trivial); requires `§3.5` `SET LOCAL search_path = 'public'` so `admin_provision_staff` `user_role` matches standalone `Q7`. |
| **`Q5`** (`L423–484`) | `drop_off_receipt_seq` owner, grantor, owner vs. non-owner ACLs | **Valid SQL & logic** | Matches `drop_off_receipt_seq` (`rwU` owner; `{authenticated=rU, service_role=rU}`). |
| **`Q6`** (`L487–726`) | `6` target tables, `20` non-owner `relacl`, `38` col ACLs (`21` cols), `53` total `attacl` | **`0` missing, `0` extra** *(on target `clean_pg` state)* | Verified `20/20` `expected_non_owner_relacl` (`grantor='postgres', grantable=false`) and `38/38` `expected_col_acls` + `53` total count. |
| **`Q7`** (`L729–987`) | `19` M1 routines (`prosecdef`, `proconfig`, exact `proacl`), `65` pre-M1 routines, `0` unexpected | **`0` violations** *(both `postgres` & `clean_pg`)* | Verified all `19` M1 + `65` pre-M1 routines (`84/84`), including observed runtime `service_role=X` on `notify_admin_on_technician_registration` from `#03` default ACL (`TECH_REG_TRIGGER`). Needs parameterized `params` (`F-01`) for Topology `B` automation. |
| **`Q8`** (`L990–1179`) | `19` pre-M1 tables, `service_role` `arwd`, `32` pre-M1 `attacl`, `drop_off_receipt_seq` | **`0` violations** *(both `postgres` & `clean_pg`)* | Verified `19/19` tables (`0` missing/extra), all `service_role` `arwd`, `0` grantor drift, exact `1` sequence. Needs parameterized `params` (`F-01`) for Topology `B`. |
| **`Q9`** (`L1182–1420`) | `25` RLS tables + `76` policies (`cmd`, `permissive`, `roles`, `qual`, `with_check`, `NULL` preservation) | **`0` missing, `0` extra, `76/76` traced** | Exact match across `76` policies (`16` `qual IS NULL`, `42` `with_check IS NULL`, `18` both non-`NULL`) in both snapshots AND traced `76/76` names to `#01–#47` migrations (no non-`public` leak; `6` storage policies cleanly excluded). |
| **`§3.5`** (`L1423–1486`) | Deterministic export template, sort keys, nested ordering verbatim check, SHA-256 & comparator | **Verbatim sort/ACL OK; `psql` missing `-q` (`F-01`)** | No unresolved placeholders remain in `§3.5`; trailing semicolons in `Q7`/`Q8`/`Q9` are inside `--` comments only; **MUST add `-q` / `\set QUIET on` before running `psql > *.json`**. |

---

## 6. Test-Matrix Assessment (`A / B / C1 / C2`, `7.2A`, `7.2B`, `§3.5`)

| Component | Reviewer Assessment | Key Strengths & Specific Risks / Conditions |
| :--- | :---: | :--- |
| **Topology `A`** (`supabase_admin` fresh replay + targeted smoke + `reset_demo_data()`) | **Strong** | Eliminates redundant `443`-test rerun while validating all `4` broken/hanging suites (`m3 < 2 s`, `hours-and-rls`, `live-postgres`, `m4-dropoff-lifecycle`) AND isolated `reset_demo_data()` on populated demo `service_history` + `technician_profiles` (`0` demo reviews per `BLK-B04` boundary). |
| **Topology `B`** (`postgres` non-superuser fresh replay + full `443`-test regression) | **Strong** | Proves idempotent `v_owner = 'postgres'` no-op path in both Statement-1 preflight and `L635+` alignment; requires `localhost` in `TEST_DATABASE_URL` ([`m4#L1333`](file:///d:/Projects/TerraByte/tests/phase-14-m4-dropoff-lifecycle.test.mjs#L1333)) and `F-01` `params` switch to `'postgres'` in `Q7`/`Q8`. |
| **Topology `C1`** (Stateful upgrade preservation, **zero `TRUNCATE`**) | **Excellent** | Prevents the `6` `TRUNCATE`-running suites from wiping pre-existing rows; validates `'MIGRATION_BASELINE'` backfill, `is_immobile` recomputation, non-destructive M1 RPC checks (savepoint / disposable fixture), and `Q1–Q9` parity. Adding `pg_trigger` check (`F-03`) strengthens `C1` trigger confidence. |
| **Topology `C2`** (Independent clean upgrade `#01–#46 -> #47` + full `443`-test regression) | **Excellent** | Keeps full `27`-suite regression (including `6` `TRUNCATE` suites) isolated from `C1` while proving `A == C2` catalog parity (`Q1–Q9`, `§3.5`). |
| **`§7.2A`** (Preflight fail-before-mutation negative probe, Statement `1`) | **Well-Designed** | Post-failure assertions (`hour_logs_absent`, `corrections_absent`, `guard_absent`, `handle_new_user_owner = 'supabase_admin'`, `leftover_m1_equipment_cols = 0`, `failed_47_rows = 0`, `total_applied_migrations = 46`, plus external snapshot diff) prove zero partial `#47` mutations. Respect `F-04` temp `config.toml` sanitization and handle CLI `v3.1.0` `--remote=<url>` auth behavior honestly per `L1834`. |
| **`§7.2B`** (Separate empirical CLI migration runner atomicity probe) | **Essential Safeguard** | Correctly prohibits conflating `7.2A` (Statement-1 preflight abort) with whole-file transaction rollback, and keeps synthetic probe file `20261110000001_runner_atomicity_probe.sql` strictly outside the repository tree. |
| **`§3.5`** (Canonical JSON export + Node comparator) | **Conditional (`F-01`)** | SHA-256 verification before JSON parsing + deep normalization per Category `1–9` is rigorous; fix `psql -q` (and `Q7`/`Q8` param substitution) so `.json` files parse cleanly. |

---

## 7. Missing Evidence & Unresolved Risks

1. **Zero Empirical Runtime Execution (By Design in Planning/Review):** Neither `$m1_crit_01_owner_preflight$`, `$m1_crit_01_owner_align$`, `Q1–Q9`, `§3.5`, `A/B/C1/C2`, nor `7.2A`/`7.2B` has been executed on live PG17 yet.
2. **Supabase CLI `v3.1.0` `--remote=<url>` Behavior:** As disclosed in `v6` [`L1834`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1834) & [`§8.2`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md#L1935), `--remote` with a direct `postgresql://localhost:...` connection string on CLI `v3.1.0` has not yet been tested empirically in `7.2A`/`7.2B`; CLI fallback rules (recording local CLI vs. `psql --single-transaction` behavior without falsifying claims) must be honored strictly during execution.
3. **Custom Non-PG Local Environment Variances:** `public` schema `nspacl` (checked via `has_schema_privilege(v_target_owner_oid, v_public_oid, 'CREATE')` for PG17 `ATExecChangeOwner`) and `extension` schema placement (`postgres` vs `clean_pg`) differ across minimal Docker images; `§3.1` (`deptype = 'e'` exclusion) and `$m1_crit_01_owner_preflight$` mitigate this cleanly, subject to live execution confirmation.
4. **Pre-Existing `BLK-B04` & Sibling M1 Findings Remain Unfixed After `M1-CRIT-01`:** Closing `M1-CRIT-01` achieves `443/443 PASS` on `B`/`C2` (matching existing automated coverage) while `BLK-B04` (`#40` populated review deletion), `M1-HIGH-01` (`delete_user_account()` facility owner), `M1-HIGH-02` (sibling `'REQUESTED'` / direct `repair_requests.status` paths), `M1-MED-01..04`, and `M1-LOW-01` remain active and out of scope until their dedicated fixes are authorized.

---

## 8. Required Corrections Before / At Implementation Authorization

To convert this `CONDITIONAL PASS` cleanly into execution readiness without altering the core `4`-table alignment architecture:

1. **Mandatory (`F-01`) — Fix `§3.5` `psql` Quiet Mode & Parameterized `Q7`/`Q8` Slot:**
   - Run `psql -q -X --no-psqlrc -v ON_ERROR_STOP=1` (or place `\set QUIET on` at the top of the `§3.5` wrapper script) so `BEGIN`, `SET`, and `COMMIT` command tags never corrupt `q1_tables.json`–`q9_rls_and_policies_assert.json`.
   - Bind `expected_pre_m1_owner` explicitly via `psql -v expected_pre_m1_owner=...` (`:'expected_pre_m1_owner'::name`) or documented per-topology CTE substitution slot in `Q7` (`L737`) and `Q8` (`L997`).
2. **Mandatory (`F-02`) — Tighten Statement-1 Preflight (`§4.4.1`) Before `#47:39`:**
   - Keep `§4.4.2` (`L635+` alignment) strictly to the `4` tables, while expanding `$m1_crit_01_owner_preflight$` (`§4.4.1`) for `!v_exec_is_super` to check:
     - `has_schema_privilege(CURRENT_USER, v_public_oid, 'CREATE')`;
     - `v_owner = CURRENT_USER OR pg_has_role(CURRENT_USER, v_owner_oid, 'USAGE')` even when `v_owner = 'postgres'` (catch custom non-superuser `CURRENT_USER <> 'postgres'`);
     - Current-owner `USAGE` on `public.profiles`, `public.repair_requests`, `public.repair_notes`, `public.repair_timeline`, and any existing pre-M1 instances of `{handle_new_user, notify_admin_on_technician_registration, submit_workshop_dropoff_repair, delete_user_account, reset_demo_data}` (plus `SET`/`CREATE` preconditions where `OWNER TO postgres` transfers occur).
3. **Recommended (`F-03`, `F-04`) — Add `26`-Trigger Catalog Check & Sanitize Temp `config.toml`:**
   - Add a `pg_trigger` check (`26` triggers, `tgenabled = 'O'`, bound function schemas/names) alongside `Q6–Q9` (especially valuable for `C1`).
   - Replace `project_id = "hwdrypkvszwrcraujctw"` with `project_id = "terrabyte_m1_probe"` inside any temporary `--workdir` copy created outside the repo for `7.2A` / `7.2B`.

*(Optional non-blocking hygiene: add `authenticator` to `§1.1` role inventory and strip `\mpublic\.user_role\M` in `Q4` matching `Q7` for standalone safety.)*

---

## 9. Bounded GSD Implementation Task Breakdown for Later Approval (`M1-CRIT-01` ONLY)

> [!CAUTION]
> **EXECUTION STATUS: NOT AUTHORIZED / NOT STARTED IN THIS REVIEW.**  
> No implementation code, SQL migrations, tests, Docker state, or Ralph Loop execution was started here. The `11`-task GSD breakdown below defines strictly bounded scope, files, gates, and tight Ralph Loop limits (`<= 3–5` iterations/task, fail closed — abort rather than broadening scope or hacking tests) for when Project Owner explicitly authorizes `M1-CRIT-01` remediation.

| Task ID | Bounded Task Objective | Explicit Allowed Scope | Verification Gate & Fail-Closed Exit Criteria | Suggested Ralph Bound |
| :---: | :--- | :--- | :--- | :---: |
| **`T-01`** | Apply `M1-CRIT-01` two-point SQL remediation to [`#47`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) | **Only** `#47`: insert corrected `§4.4.1` read-only preflight before `L39` and retained `§4.4.2` `4`-table `OWNER TO postgres` block after `L635` (zero edits to `#01–#46` or `src/`) | Static SQL review (`ON_ERROR_STOP=1` clean, zero `EXCEPTION WHEN ... THEN NULL`, exact `4` tables aligned) | `<= 3` iters |
| **`T-02`** | Validate widened PG17 preflight preconditions & role-matrix behavior | Isolated temporary PG17 test DB + preflight SQL in `#47` | Verify superuser pass (`supabase_admin`), idempotent `postgres` no-op, custom `INHERIT FALSE`/`SET FALSE`/`CREATE` failures, and partial-alignment detection (`F-02`) before `L39` | `<= 3` iters |
| **`T-03`** | Execute **Topology `A`** (disposable PG17 `supabase_admin` fresh replay) | New isolated disposable container/DB only (never `54436`, `54332`, `54422`, or remotes) | `47/47` replay passes; targeted smoke run of the `4` previously failing/hanging suites (`m3 < 2 s`); isolated `reset_demo_data()` probe (`0` demo reviews) passes; no full `443`-test rerun | `<= 4` iters |
| **`T-04`** | Execute **Topology `B`** (disposable PG17 non-superuser `postgres` fresh replay) | Same/new isolated disposable DB (`localhost` in `TEST_DATABASE_URL`) | `47/47` passes with idempotent `v_owner = 'postgres'` no-op; complete `npm test` (`27` suites) = **`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`** | `<= 4` iters |
| **`T-05`** | Execute **Topology `C1`** (stateful upgrade preservation — **zero `TRUNCATE`**) | Isolated `#01–#46` `supabase_admin` DB populated with realistic operational fixtures -> `#47` `supabase_admin` | `0` upgrade errors; `100%` pre-`#47` row/FK preservation; `'MIGRATION_BASELINE'` & `is_immobile` backfill verified; non-destructive M1 RPC/teardown/demo-reset probes pass; **`0` `TRUNCATE` suites run** | `<= 4` iters |
| **`T-06`** | Execute **Topology `C2`** (isolated clean upgrade regression `#01–#46 -> #47`) | Separate clean isolated DB (`supabase_admin`, zero `C1` fixtures mixed in) | `#01–#46` commit -> `#47` clean; complete `npm test` (`27` suites incl. all `6` `TRUNCATE` suites) = **`443 / 443 PASS, 0 FAIL, 0 SKIP, 0 TIMEOUT`** | `<= 4` iters |
| **`T-07`** | Execute **`§7.2A`** preflight fail-before-mutation negative probe via CLI `v3.1.0` | Isolated disposable PG17 probe DB `#01–#46` + temp `--workdir` outside repo (no `.temp/`, sanitized `config.toml` `project_id`) | Aborts at Statement `1` (`< L39`) with `42501: M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED`; post-failure `pg_class`/`pg_attribute`/`pg_proc`/`pg_policies`/`schema_migrations` (`46` rows, `0` `'20261110000000'`) show `0` diffs | `<= 3` iters |
| **`T-08`** | Execute **`§7.2B`** separate empirical migration-runner atomicity probe | Second isolated disposable probe DB `#01–#46` + outside-repo synthetic `20261110000001_runner_atomicity_probe.sql` | Record CLI `v3.1.0` `stmt1_rolled_back` (`true` vs `false`) & `--remote=<url>` behavior verbatim without conflating with `7.2A`; escalate if non-atomic mode limits rollback | `<= 3` iters |
| **`T-09`** | Run deterministic `Q1–Q9` (+ `pg_trigger` check) & `§3.5` JSON comparator across `A, B, C1, C2` | Read-only export scripts (`psql -q -X` + parameterized `Q7`/`Q8`), scratch artifacts `scratch/phase-15/m1-crit-01-verify/{A,B,C1,C2}/` | `Q6–Q9` + `pg_trigger` return **`0` rows** in all `4` topologies; `sha256sums.txt` valid; `comparison_summary.json` outputs `overall_verdict: "PASS"` across Categories `1–9` | `<= 4` iters |
| **`T-10`** | Enforce **`BLK-B04` & deferred-M1 boundaries** + optional targeted ownership regression check | Optionally add `M1-CRIT-01` ownership/ACL assertion to [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) ONLY; zero changes to `#40` or `src/` | Verify `65` pre-M1 routines & `trg_recalculate_technician_rating` untouched (`Q7`/`pg_trigger`); any populated-review `FORBIDDEN_MUTATION` reported separately as `BLK-B04`; zero fixes to `M1-HIGH-01..02` / `M1-MED-01..04` / `M1-LOW-01` leaked in | `<= 3` iters |
| **`T-11`** | Author `M1-CRIT-01` closeout report & verify clean Git/container state | [`docs/audits/phase-15/`](file:///d:/Projects/TerraByte/docs/audits/phase-15) report + `scratch/phase-15/m1-crit-01-verify/` bundle only | All `A/B/C1/C2`, `Q6–Q9`, `§3.5`, `7.2A`/`7.2B` artifacts linked with raw exit metrics; `git diff --cached` empty; untouched preserved baseline `54436` / `54332` / remotes verified | `<= 2` iters |

---

## 10. Final Verdict & Exact Post-Review Git Status

- **Final Verdict:** **`CONDITIONAL PASS — SPECIFIC DOCUMENTATION FIXES REQUIRED`** (`M1-CRIT-01`'s `4`-table ownership-alignment architecture and PG17 precondition design are verified sound with `0` Critical/High findings; resolve mandatory fixes `F-01` and `F-02` plus recommended checks `F-03` and `F-04` before/at implementation execution, and keep Ralph Loop and all DB/file mutations blocked until separate Project Owner implementation authorization is issued).
- **Exact Post-Review Repository, Checksum & Environment Status (Verified Read-Only):**
  - **Branch & `HEAD`:** `phase-15` at `034c3778fefba25164ee73c19572b6906851c969` (unchanged).
  - **Git Staging Index (`git diff --cached --stat`):** `<EMPTY>` (`0` staged files).
  - **Git Tracked Modifications (`git diff --stat` / `git status --short`):** Exact same `23` modified files (`1747 insertions(+), 755 deletions(-)`), `0` deleted files — untouched by this review.
  - **Git Untracked Top-Level Entries (`git status --short`):** Exact same `6` `??` entries ([`docs/audits/phase-15/`](file:///d:/Projects/TerraByte/docs/audits/phase-15), [`src/components/admin/`](file:///d:/Projects/TerraByte/src/components/admin), [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts), [`20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql), [`phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs), [`phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs)).
  - **Untracked Files Under [`docs/audits/phase-15/`](file:///d:/Projects/TerraByte/docs/audits/phase-15) (`git status --untracked-files=all --short docs/audits/phase-15/`):** `12` files total (`11` pre-existing + **ONLY** this single new file [`PHASE15_M1_CRIT_01_V6_INDEPENDENT_REVIEW.md`](./PHASE15_M1_CRIT_01_V6_INDEPENDENT_REVIEW.md)); zero scratch or extra files created anywhere else.
  - **Reviewed Artifacts Byte-Identical (SHA-256 Verified):**
    - [`PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md`](./PHASE15_M1_CRIT_01_REMEDIATION_PLAN.md) (`v6`): `41B0C22EB3F9A6DA4B560CF7BCECA7D3BFA9109C865C77EEB4AEFD6BD965D650`
    - [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`#47`): `9583A8595E8A4442375F4EA50EB86BCF670A69414C720E8B64ECEB18613A60DA`
    - [`scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json`](file:///d:/Projects/TerraByte/scratch/phase-15/m1-crit-01-analysis/catalog_parsed.json): `8E612DBDFE82C12BCE648FFEED682003F8AD85B47B96CD826B5AC013EE052F74`
  - **Preserved Docker Baseline (`docker ps -a`):** `terrabyte_phase15_m1_baseline_bv` remained `Exited (255)` (`127.0.0.1:54436->5432/tcp`), zero database commands/migrations/tests executed, and zero remote Staging/Production calls performed.
