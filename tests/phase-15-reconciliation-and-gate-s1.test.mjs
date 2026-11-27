import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";

const { Client } = pg;
const DB_URL =
  process.env.TEST_DATABASE_URL || "postgresql://supabase_admin:postgres@localhost:54332/postgres";
const ROOT = process.cwd();

let dbAvailable = false;
let probeClient;
try {
  probeClient = new Client({ connectionString: DB_URL, connectionTimeoutMillis: 2500 });
  await probeClient.connect();
  await probeClient.query("SELECT 1;");
  dbAvailable = true;
  await probeClient.end();
} catch {
  dbAvailable = false;
  if (probeClient) {
    try {
      await probeClient.end();
    } catch {}
  }
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").toUpperCase();
}

async function getContextClient(sub = null, role = "authenticated") {
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  await client.query("SET search_path = public, auth, extensions;");
  if (sub) {
    const cleanSub = String(sub).replace(/'/g, "''");
    const cleanRole = String(role).replace(/'/g, "''");
    await client.query(`SELECT set_config('request.jwt.claim.sub', '${cleanSub}', false);`);
    await client.query(`SELECT set_config('request.jwt.claim.role', '${cleanRole}', false);`);
    await client.query(`SET ROLE ${role === "anon" ? "anon" : "authenticated"};`);
  } else {
    await client.query("SELECT set_config('request.jwt.claim.sub', '', false);");
    await client.query("SELECT set_config('request.jwt.claim.role', '', false);");
    await client.query(`SET ROLE ${role};`);
  }
  return client;
}

async function expectSqlFailure(fn, codeOrPattern, message) {
  let caught = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, message || "Expected SQL failure but call succeeded");
  if (typeof codeOrPattern === "string") {
    assert.equal(
      caught.code,
      codeOrPattern,
      `${message || "SQLSTATE mismatch"} — got ${caught.code}: ${caught.message}`,
    );
  } else if (codeOrPattern instanceof RegExp) {
    assert.match(
      `${caught.code || ""} ${caught.message || ""}`,
      codeOrPattern,
      message || "Error pattern mismatch",
    );
  }
  return caught;
}

// -----------------------------------------------------------------------------
// TEST-15-06A: Migration Ledger, #47-#56 Immutability, Config Guard & Copy Lock
// -----------------------------------------------------------------------------
test("TEST-15-06A: 56-migration ledger, immutable #47-#56 SHA-256 hashes, config.toml Prod lock & PrototypeStatusCard M6-D3", () => {
  const migDir = path.join(ROOT, "supabase/migrations");
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.equal(files.length, 56, `Expected exact 56 migrations (#01..#56), found ${files.length}`);

  const expectedM1ToM8Hashes = {
    "20261110000000_phase15_m1_hours_lifecycle_auth.sql":
      "42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F",
    "20261110120000_phase15_m1_high01_facility_owner_deletion.sql":
      "60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146",
    "20261110180000_phase15_m1_high02_pre_acceptance_and_dac.sql":
      "304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23",
    "20261111000000_phase15_m1_med_cleanup.sql":
      "BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62",
    "20261111120000_phase15_m2_preventive_intelligence.sql":
      "3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57",
    "20261111180000_phase15_m3_preventive_packages.sql":
      "7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0",
    "20261112000000_phase15_m4_checklists_and_read_cache.sql":
      "F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142",
    "20261112120000_phase15_m5_offline_mutation_sync.sql":
      "197A2CB8699A1DAB8D1A97925916C112C5A1FA2D91BA27A0E69C566FA3ACD606",
    "20261113000000_phase15_m7_catalog_admin_and_self_service.sql":
      "E75BC6E57324411B37A783F9DEA5A07AB2FB17D25E17DC03155B784431AD1BED",
    "20261113120000_prod_cutover_security_parity.sql":
      "FB17C58D2D377E13BD356FE3FF316F49829AA52586B01862E5AC96E402AD7274",
  };

  for (const [fname, expectedSha] of Object.entries(expectedM1ToM8Hashes)) {
    const full = path.join(migDir, fname);
    assert.ok(fs.existsSync(full), `Missing immutable Phase 15 migration ${fname}`);
    assert.equal(sha256File(full), expectedSha, `SHA-256 mismatch on ${fname}`);
  }

  const configToml = fs.readFileSync(path.join(ROOT, "supabase/config.toml"), "utf8");
  assert.match(
    configToml,
    /project_id\s*=\s*"hwdrypkvszwrcraujctw"/,
    "config.toml must retain Production project_id awareness so remote commands explicitly target Staging",
  );

  const protoCard = fs.readFileSync(
    path.join(ROOT, "src/components/prototype-status-card.tsx"),
    "utf8",
  );
  assert.match(
    protoCard,
    /Verified preventive rule & package catalog \+ technician offline sync \(staging\)/,
    "M6-D3 Option 3A: PrototypeStatusCard staging copy must remain unchanged",
  );
  assert.match(protoCard, /~60% Prototype Complete/, "M6-D3 Option 3A: ~60% progress preserved");
});

// -----------------------------------------------------------------------------
// TEST-15-06D: M6-D2 Option 2A Drift-Mask Removal Contract (facility-capacity.ts)
// -----------------------------------------------------------------------------
test("TEST-15-06D: M6-D2 facility-capacity.ts removes synthetic 4-bay migration-pending fallback", () => {
  const fcPath = path.join(ROOT, "src/lib/services/facility-capacity.ts");
  assert.ok(fs.existsSync(fcPath), "facility-capacity.ts must exist");
  const fcSrc = fs.readFileSync(fcPath, "utf8");

  assert.doesNotMatch(
    fcSrc,
    /isMigrationPending/,
    "M6-D2 Option 2A: isMigrationPending helper and branches must be removed",
  );
  assert.doesNotMatch(
    fcSrc,
    /max_equipment_capacity:\s*4/,
    "M6-D2 Option 2A: silent synthetic 4-bay fallback must not exist",
  );
  assert.doesNotMatch(
    fcSrc,
    /available_capacity:\s*4/,
    "M6-D2 Option 2A: silent synthetic available_capacity: 4 fallback must not exist",
  );
  assert.match(fcSrc, /export async function getFacilityCapacityBreakdown/);
  assert.match(fcSrc, /export async function getFacilityReservations/);
  assert.match(fcSrc, /export async function getFacilityPhysicalOccupancy/);
  assert.match(fcSrc, /handleFacilityError\(/);
});

// -----------------------------------------------------------------------------
// TEST-15-06F: Environment-Aware Quick-Demo Persona Resolution (src/lib/demo.ts)
// -----------------------------------------------------------------------------
test("TEST-15-06F: src/lib/demo.ts selects Staging vs Production demo personas cleanly", async () => {
  const demoMod = await import("../src/lib/demo.ts");

  // Default & Production URL resolve to @terrabyte.demo
  assert.equal(demoMod.resolveDemoEnvironment({ supabaseUrl: "", appEnv: "" }), "production");
  assert.equal(
    demoMod.resolveDemoEnvironment({
      supabaseUrl: "https://hwdrypkvszwrcraujctw.supabase.co",
      appEnv: "production",
    }),
    "production",
  );
  // Production project URL must override an accidental staging mode flag
  assert.equal(
    demoMod.resolveDemoEnvironment({
      supabaseUrl: "https://hwdrypkvszwrcraujctw.supabase.co",
      appEnv: "staging",
    }),
    "production",
  );
  assert.deepEqual(
    demoMod.getQuickDemoAccounts({
      supabaseUrl: "https://hwdrypkvszwrcraujctw.supabase.co",
    }),
    {
      farmer: { email: "farmer.nagpur@terrabyte.demo", pass: "TerraByte@2026" },
      tech: { email: "tech.nagpur@terrabyte.demo", pass: "TerraByte@2026" },
      admin: { email: "admin.nagpur@terrabyte.demo", pass: "TerraByte@2026" },
    },
  );

  // Staging project URL or staging VITE_APP_ENV resolves to *.staging@terrabyte.app
  assert.equal(
    demoMod.resolveDemoEnvironment({
      supabaseUrl: "https://ubqgvhcfmrvnmrbllcom.supabase.co",
      appEnv: "production",
    }),
    "staging",
  );
  assert.equal(
    demoMod.resolveDemoEnvironment({
      supabaseUrl: "",
      appEnv: "staging",
    }),
    "staging",
  );
  assert.deepEqual(
    demoMod.getQuickDemoAccounts({
      supabaseUrl: "https://ubqgvhcfmrvnmrbllcom.supabase.co",
    }),
    {
      farmer: { email: "farmer.staging@terrabyte.app", pass: "TerraByte2026!Staging" },
      tech: { email: "tech.staging@terrabyte.app", pass: "TerraByte2026!Staging" },
      admin: { email: "admin.staging@terrabyte.app", pass: "TerraByte2026!Staging" },
    },
  );

  // Both routes delegate to @/lib/demo cleanly without hardcoded staging passwords
  for (const rel of ["src/routes/index.tsx", "src/routes/login.tsx"]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.match(src, /from ["']@\/lib\/demo["']/, `${rel} must import @/lib/demo`);
    assert.match(src, /getQuickDemoAccounts\(/, `${rel} must call getQuickDemoAccounts()`);
    assert.doesNotMatch(
      src,
      /farmer\.staging@terrabyte\.app/,
      `${rel} must not inline staging emails`,
    );
  }
});

// -----------------------------------------------------------------------------
// Live PG17 Reconciliation & Gate S1 Suite (TEST-15-06B, TEST-15-06C, TEST-15-06E)
// -----------------------------------------------------------------------------
test(
  "Phase 15 M6 Live PG17 Gate S1 Reconciliation Suite: 33-Table RLS, BLK-B04, ADR-010 & Cross-Milestone Smoke",
  {
    skip: !dbAvailable && "Live PG17 tests require local PostgreSQL container on TEST_DATABASE_URL",
  },
  async (t) => {
    const master = new Client({ connectionString: DB_URL });
    await master.connect();
    await master.query("SET search_path = public, auth, extensions;");
    await master.query("SELECT pg_advisory_lock(140001);");

    const openClients = [];
    const trackClient = async (sub = null, role = "authenticated") => {
      const c = await getContextClient(sub, role);
      openClients.push(c);
      return c;
    };

    try {
      // -----------------------------------------------------------------------
      // TEST-15-06B: BLK-B04 Trigger Ownership & 33-Table RLS / #03 ACL Parity
      // -----------------------------------------------------------------------
      await t.test(
        "TEST-15-06B: BLK-B04 auth.users trigger, 33 RLS public tables, #03 ACLs & Phase 13-15 routine parity",
        async () => {
          const trigRes = await master.query(`
            SELECT t.tgname, t.tgenabled, p.proname, r.rolname AS fn_owner, p.prosecdef, p.proconfig
            FROM pg_catalog.pg_trigger t
            JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
            JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
            WHERE n.nspname = 'auth' AND c.relname = 'users' AND t.tgname = 'on_auth_user_created' AND NOT t.tgisinternal;
          `);
          assert.equal(trigRes.rowCount, 1, "on_auth_user_created must be installed on auth.users");
          assert.equal(trigRes.rows[0].tgenabled, "O");
          assert.equal(trigRes.rows[0].proname, "handle_new_user");
          assert.equal(trigRes.rows[0].fn_owner, "postgres");
          assert.equal(trigRes.rows[0].prosecdef, true);
          assert.deepEqual(trigRes.rows[0].proconfig, ['search_path=""']);

          const tableRes = await master.query(`
            SELECT c.relname AS table_name,
                   r_own.rolname AS table_owner,
                   c.relrowsecurity,
                   (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS pol_cnt
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
            ORDER BY c.relname;
          `);
          assert.equal(tableRes.rowCount, 33, "Expected exact 33 public tables");
          for (const row of tableRes.rows) {
            assert.equal(row.relrowsecurity, true, `public.${row.table_name} missing RLS`);
            assert.ok(row.pol_cnt >= 1, `public.${row.table_name} missing RLS policy`);
          }

          const phase15Tables = [
            "equipment_hour_logs",
            "equipment_hour_corrections",
            "preventive_maintenance_rules",
            "vidarbha_crop_advisories",
            "external_maintenance_logs",
            "preventive_alert_states",
            "preventive_service_packages",
            "checklist_templates",
            "repair_checklist_items",
            "offline_mutation_receipts",
          ];
          const aclRes = await master.query(
            `
            SELECT c.relname AS table_name,
                   pg_catalog.has_table_privilege('anon', c.oid, 'SELECT') AS anon_sel,
                   pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_sel,
                   pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT') AS auth_ins,
                   pg_catalog.has_table_privilege('service_role', c.oid, 'INSERT') AS sr_ins,
                   pg_catalog.has_table_privilege('service_role', c.oid, 'UPDATE') AS sr_upd,
                   pg_catalog.has_table_privilege('service_role', c.oid, 'DELETE') AS sr_del
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]);
          `,
            [phase15Tables],
          );
          assert.equal(aclRes.rowCount, 10, "All 10 Phase 15 tables must exist");
          for (const a of aclRes.rows) {
            assert.equal(a.anon_sel, false, `anon must lack SELECT on ${a.table_name}`);
            assert.equal(a.auth_sel, true, `authenticated must hold SELECT on ${a.table_name}`);
            assert.equal(a.auth_ins, false, `authenticated must lack INSERT on ${a.table_name}`);
            assert.equal(a.sr_ins, false, `service_role must lack INSERT on ${a.table_name}`);
            assert.equal(a.sr_upd, false, `service_role must lack UPDATE on ${a.table_name}`);
            assert.equal(a.sr_del, false, `service_role must lack DELETE on ${a.table_name}`);
          }

          const routineRes = await master.query(`
            SELECT p.proname, p.prorettype::regtype::text AS ret_type, r.rolname AS owner, p.prosecdef, p.proconfig,
                   pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
                   pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
                   pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
            FROM pg_catalog.pg_proc p
            JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
            JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
            WHERE n.nspname = 'public'
              AND p.proname IN (
                'verify_technician_kyc', 'approve_technician_skill', 'dismiss_technician_skill',
                'recalculate_technician_rating', 'admin_set_technician_verification',
                'handle_new_user', 'record_equipment_hours', 'evaluate_equipment_maintenance_alerts',
                'book_preventive_service_package', 'seed_repair_checklist',
                'replay_offline_checklist_item', 'replay_offline_repair_note',
                'prune_old_offline_mutation_receipts', 'complete_repair', 'reset_demo_data', 'delete_user_account'
              );
          `);
          assert.equal(routineRes.rowCount, 16, "All 16 audited Phase 13-15 routines must exist");
          const callablePhase15 = new Set([
            "handle_new_user",
            "record_equipment_hours",
            "evaluate_equipment_maintenance_alerts",
            "book_preventive_service_package",
            "seed_repair_checklist",
            "replay_offline_checklist_item",
            "replay_offline_repair_note",
            "prune_old_offline_mutation_receipts",
            "complete_repair",
            "reset_demo_data",
            "delete_user_account",
          ]);
          for (const r of routineRes.rows) {
            assert.equal(r.prosecdef, true, `${r.proname} must be SECURITY DEFINER`);
            assert.deepEqual(
              r.proconfig,
              ['search_path=""'],
              `${r.proname} must set search_path=""`,
            );
            if (r.proname === "recalculate_technician_rating") {
              assert.equal(
                r.anon_exec,
                false,
                "SEC-17-02: anon must NOT execute recalculate_technician_rating",
              );
              assert.equal(
                r.auth_exec,
                false,
                "SEC-17-02: authenticated must NOT execute recalculate_technician_rating",
              );
              assert.equal(
                r.public_exec,
                false,
                "SEC-17-02: public must NOT execute recalculate_technician_rating",
              );
            }
            if (callablePhase15.has(r.proname)) {
              assert.equal(r.owner, "postgres", `${r.proname} must be owned by postgres`);
              assert.equal(r.anon_exec, false, `anon must NOT execute ${r.proname}`);
              assert.equal(r.public_exec, false, `public must NOT execute ${r.proname}`);
            }
          }
        },
      );

      // -----------------------------------------------------------------------
      // TEST-15-06C: ADR-010 Inactive-by-Default Catalog & Guard Verification
      // -----------------------------------------------------------------------
      await t.test(
        "TEST-15-06C: ADR-010 inactive-by-default catalogs (0 pre-seeded rows, unverified activation blocked)",
        async () => {
          const counts = await master.query(`
            SELECT 'preventive_maintenance_rules' AS tbl, count(*) FILTER (WHERE is_active)::int AS active_cnt, count(*)::int AS total_cnt FROM public.preventive_maintenance_rules
            UNION ALL SELECT 'vidarbha_crop_advisories', count(*) FILTER (WHERE is_active)::int, count(*)::int FROM public.vidarbha_crop_advisories
            UNION ALL SELECT 'preventive_service_packages', count(*) FILTER (WHERE is_active)::int, count(*)::int FROM public.preventive_service_packages
            UNION ALL SELECT 'checklist_templates', count(*) FILTER (WHERE is_active)::int, count(*)::int FROM public.checklist_templates;
          `);
          for (const row of counts.rows) {
            assert.equal(
              row.active_cnt,
              0,
              `${row.tbl} must hold 0 active rows without verified archive`,
            );
          }

          await master.query("BEGIN;");
          try {
            await expectSqlFailure(
              async () => {
                await master.query(`
                  INSERT INTO public.preventive_maintenance_rules (
                    rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
                    interval_hours, source_reference, source_verified, is_active
                  ) VALUES (
                    'TEST_UNVERIFIED_RULE', 'Tractor', 'test.rule', 'Unverified Rule', 'Summary',
                    250, 'unverified-placeholder', FALSE, TRUE
                  );
                `);
              },
              "23514",
              "preventive_maintenance_rules must reject active unverified rule",
            );
          } finally {
            await master.query("ROLLBACK;");
          }

          await master.query("BEGIN;");
          try {
            await expectSqlFailure(
              async () => {
                await master.query(`
                  INSERT INTO public.vidarbha_crop_advisories (
                    advisory_code, season_window, start_month, end_month, core_peak_month,
                    maintenance_profile, i18n_key, title_en, summary_en, agronomic_reference,
                    agronomic_validated, is_active
                  ) VALUES (
                    'TEST_UNVALIDATED_ADV', 'MID_SEASON', 7, 9, 8,
                    'Tractor', 'test.adv', 'Unvalidated Adv', 'Summary text', 'unverified-placeholder',
                    FALSE, TRUE
                  );
                `);
              },
              "23514",
              "vidarbha_crop_advisories must reject active unvalidated advisory",
            );
          } finally {
            await master.query("ROLLBACK;");
          }

          await master.query("BEGIN;");
          try {
            await expectSqlFailure(
              async () => {
                await master.query(`
                  INSERT INTO public.preventive_service_packages (
                    package_code, maintenance_profile, covered_rule_ids, i18n_key, title_en,
                    estimated_turnaround_label, requires_quote, is_active
                  ) VALUES (
                    'TEST_EMPTY_PKG', 'Tractor', '{}'::uuid[], 'test.pkg', 'Empty Package',
                    '1 day', TRUE, TRUE
                  );
                `);
              },
              "23514",
              "preventive_service_packages must reject active package without verified active rules",
            );
          } finally {
            await master.query("ROLLBACK;");
          }

          await master.query("BEGIN;");
          try {
            await expectSqlFailure(
              async () => {
                await master.query(`
                  INSERT INTO public.checklist_templates (
                    template_code, maintenance_profile, i18n_key, title_en, items,
                    source_reference, source_verified, is_active
                  ) VALUES (
                    'TEST_UNVERIFIED_TPL', 'Tractor', 'test.tpl', 'Unverified Tpl', '[]'::jsonb,
                    'unverified-placeholder', FALSE, TRUE
                  );
                `);
              },
              "23514",
              "checklist_templates must reject active unverified template",
            );
          } finally {
            await master.query("ROLLBACK;");
          }
        },
      );

      // -----------------------------------------------------------------------
      // TEST-15-06E: Cross-Milestone M1-M5 Smoke & reset_demo_data() Baseline Parity
      // -----------------------------------------------------------------------
      await t.test(
        "TEST-15-06E: Cross-milestone M1-M5 RPC smoke and canonical reset_demo_data() baseline parity",
        async () => {
          const demoFarmerId = "00000000-0000-0000-0001-000000000001";
          const demoTechId = "00000000-0000-0000-0002-000000000001";
          const demoAdminId = "00000000-0000-0000-0003-000000000001";

          const seedPersona = async (id, email, role, fullName, demoCode, phone) => {
            await master.query(
              "INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING;",
              [id, email],
            );
            await master.query(
              `INSERT INTO public.profiles (id, auth_user_id, email, full_name, role, village, phone, demo_code)
               VALUES ($1, $1, $2, $3, $4::public.user_role, 'Hingna', $5, $6)
               ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, role = EXCLUDED.role, demo_code = EXCLUDED.demo_code;`,
              [id, email, fullName, role, phone, demoCode],
            );
            await master.query(
              `INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email, demo_code)
               VALUES ($1, $1, $2, $3)
               ON CONFLICT (profile_id) DO NOTHING;`,
              [id, email, demoCode],
            );
          };

          await seedPersona(
            demoFarmerId,
            "farmer.staging@terrabyte.app",
            "farmer",
            "Demo Farmer",
            "demo_farmer_s1",
            "+919800600001",
          );
          await seedPersona(
            demoTechId,
            "tech.staging@terrabyte.app",
            "technician",
            "Demo Tech",
            "demo_tech_s1",
            "+919800600002",
          );
          await seedPersona(
            demoAdminId,
            "admin.staging@terrabyte.app",
            "admin",
            "Demo Admin",
            "demo_admin_s1",
            "+919800600003",
          );
          await master.query(
            `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone)
             VALUES ($1, 'S1 Demo Workshop', TRUE, TRUE, '+919800600002') ON CONFLICT (profile_id) DO NOTHING;`,
            [demoTechId],
          );

          const demoFarmerClient = await trackClient(demoFarmerId, "authenticated");
          const demoTechClient = await trackClient(demoTechId, "authenticated");

          // Initial reset guarantees the 3 canonical demo tractors exist cleanly
          const r1 = await demoFarmerClient.query("SELECT public.reset_demo_data() AS res;");
          assert.equal(r1.rows[0].res.success, true);

          const eqRes = await demoFarmerClient.query(
            "SELECT id, operating_hours FROM public.equipment WHERE farmer_id = $1 ORDER BY created_at ASC LIMIT 1;",
            [demoFarmerId],
          );
          assert.equal(eqRes.rowCount, 1);
          const eq = eqRes.rows[0];

          // M1 + M2
          await demoFarmerClient.query(
            "SELECT public.record_equipment_hours($1::uuid, $2::integer, NULL, 'M6 gate hour smoke');",
            [eq.id, Number(eq.operating_hours) + 2],
          );
          const evalRes = await demoFarmerClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1::uuid) AS eval;",
            [eq.id],
          );
          assert.ok(
            evalRes.rows[0].eval,
            "evaluate_equipment_maintenance_alerts must return structured result",
          );
          await demoFarmerClient.query(
            "SELECT public.get_equipment_vidarbha_advisories($1::uuid, NULL);",
            [eq.id],
          );

          // M3 inactive package booking guard
          await expectSqlFailure(
            async () => {
              await demoFarmerClient.query(
                `SELECT public.book_preventive_service_package(
                   $1::uuid, '00000000-0000-0000-0000-000000000999'::uuid, 'DOORSTEP', NULL::uuid, 'S1 smoke notes', NULL::uuid
                 );`,
                [eq.id],
              );
            },
            /02000|P0001|42501|INVALID|NOT_FOUND/,
            "book_preventive_service_package must reject missing/inactive package cleanly",
          );

          // M1 breakdown + M4 checklist + M5 pre-acceptance NEEDS_REVIEW fail-closed
          const bdRes = await demoFarmerClient.query(
            `SELECT public.create_breakdown_repair_request(
               $1::uuid, ARRAY['Oil leak'], 'S1 gate breakdown smoke', 'Katol Rd', FALSE,
               ARRAY[]::text[], '{}'::jsonb, NULL, NULL, NULL, NULL
             ) AS res;`,
            [eq.id],
          );
          const repId = bdRes.rows[0].res.repair_id;

          await master.query("BEGIN;");
          await master.query("SET LOCAL ROLE postgres;");
          await master.query(
            "UPDATE public.repair_requests SET technician_id = $1 WHERE id = $2;",
            [demoTechId, repId],
          );
          await master.query("COMMIT;");

          await demoTechClient.query("SELECT public.get_repair_checklist($1::uuid);", [repId]);
          const replayBlocked = await demoTechClient.query(
            `SELECT public.replay_offline_checklist_item(
               '11111111-1111-4111-8111-111111111111'::uuid,
               $1::uuid,
               's1_smoke_item',
               'PASS',
               'Pre-acceptance must fail closed',
               1,
               now()
             ) AS res;`,
            [repId],
          );
          assert.equal(replayBlocked.rows[0].res.outcome, "NEEDS_REVIEW");
          assert.equal(replayBlocked.rows[0].res.conflict_code, "CONFLICT_PRE_ACCEPTANCE");

          // Final reset leaves baseline clean
          const r2 = await demoFarmerClient.query("SELECT public.reset_demo_data() AS res;");
          assert.equal(r2.rows[0].res.success, true);

          const postCounts = await master.query(
            `
            SELECT
              (SELECT count(*)::int FROM public.repair_requests WHERE farmer_id = $1) AS demo_repairs,
              (SELECT count(*)::int FROM public.equipment WHERE farmer_id = $1) AS demo_eq,
              (SELECT count(*)::int FROM public.offline_mutation_receipts WHERE actor_profile_id = $2) AS demo_receipts;
          `,
            [demoFarmerId, demoTechId],
          );
          assert.equal(postCounts.rows[0].demo_repairs, 0);
          assert.equal(postCounts.rows[0].demo_eq, 3);
          assert.equal(postCounts.rows[0].demo_receipts, 0);

          // Clean up seeded staging-persona fixtures inside clean PG17 test DB
          await master.query("BEGIN;");
          await master.query("SET LOCAL ROLE postgres;");
          await master.query("SET LOCAL terrabyte.allow_governed_teardown = 'on';");
          await master.query("SET LOCAL terrabyte.equipment_op = 'governed_teardown';");
          await master.query("SET LOCAL terrabyte.facility_op = 'governed_closure';");
          await master.query(
            "DELETE FROM public.repair_facilities WHERE owner_profile_id IN ($1, $2, $3);",
            [demoFarmerId, demoTechId, demoAdminId],
          );
          await master.query(
            "DELETE FROM public.facility_memberships WHERE technician_profile_id IN ($1, $2, $3);",
            [demoFarmerId, demoTechId, demoAdminId],
          );
          await master.query("DELETE FROM public.technician_profiles WHERE profile_id = $1;", [
            demoTechId,
          ]);
          await master.query(
            "DELETE FROM public.equipment_hour_logs WHERE equipment_id IN (SELECT id FROM public.equipment WHERE farmer_id = $1);",
            [demoFarmerId],
          );
          await master.query("DELETE FROM public.equipment WHERE farmer_id = $1;", [demoFarmerId]);
          await master.query(
            "DELETE FROM public.notifications WHERE recipient_user_id IN ($1, $2, $3);",
            [demoFarmerId, demoTechId, demoAdminId],
          );
          await master.query("DELETE FROM public.service_centre_parts;");
          await master.query(
            "DELETE FROM public.profile_auth_secrets WHERE profile_id IN ($1, $2, $3);",
            [demoFarmerId, demoTechId, demoAdminId],
          );
          await master.query(
            "DELETE FROM public.profile_contacts WHERE profile_id IN ($1, $2, $3);",
            [demoFarmerId, demoTechId, demoAdminId],
          );
          await master.query("DELETE FROM public.profiles WHERE id IN ($1, $2, $3);", [
            demoFarmerId,
            demoTechId,
            demoAdminId,
          ]);
          await master.query("DELETE FROM auth.users WHERE id IN ($1, $2, $3);", [
            demoFarmerId,
            demoTechId,
            demoAdminId,
          ]);
          await master.query("COMMIT;");
        },
      );
    } finally {
      for (const c of openClients) {
        try {
          await c.end();
        } catch {}
      }
      try {
        await master.query("SELECT pg_advisory_unlock(140001);");
      } catch {}
      await master.end();
    }
  },
);
