import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { PHASE15_DICTIONARIES } from "../src/lib/i18n/phase15.ts";
import { en as COMMON_EN } from "../src/lib/i18n/dictionaries/en.ts";
import { hi as COMMON_HI } from "../src/lib/i18n/dictionaries/hi.ts";
import { mr as COMMON_MR } from "../src/lib/i18n/dictionaries/mr.ts";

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
    await client.query(`SELECT set_config('request.jwt.claim.sub', '', false);`);
    await client.query(`SELECT set_config('request.jwt.claim.role', '', false);`);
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
  assert.ok(caught, message || "Expected SQL call to fail but it succeeded");
  if (typeof codeOrPattern === "string") {
    assert.equal(
      caught.code,
      codeOrPattern,
      `${message || "Error code mismatch"} — got ${caught.code}: ${caught.message}`,
    );
  } else if (codeOrPattern instanceof RegExp) {
    assert.match(
      `${caught.code || ""} ${caught.message || ""}`,
      codeOrPattern,
      message || "Error message mismatch",
    );
  }
  return caught;
}

function getLeafEntries(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out.push(...getLeafEntries(v, p));
    } else {
      out.push([p, v]);
    }
  }
  return out;
}

// -----------------------------------------------------------------------------
// TEST-15-04E (Static + Offline Contracts): SW, Manifest, Read Cache, Shell & i18n
// -----------------------------------------------------------------------------
test("TEST-15-04E: Static SW, manifest, IndexedDB read-cache partitioning, Shell banner, mock cleanup & EN/HI/MR checklist parity", () => {
  const devanagariPattern = /[\u0900-\u097F]/;

  // 1. Service Worker (public/sw.js) & Web Manifest (public/manifest.webmanifest)
  const swPath = path.join(ROOT, "public/sw.js");
  const manifestPath = path.join(ROOT, "public/manifest.webmanifest");
  assert.ok(fs.existsSync(swPath), "public/sw.js must exist");
  assert.ok(fs.existsSync(manifestPath), "public/manifest.webmanifest must exist");

  const swSource = fs.readFileSync(swPath, "utf8");
  assert.match(swSource, /url\.pathname\.startsWith\("\/api\/"\)/, "sw.js must bypass /api/");
  assert.match(swSource, /\/auth\/v1\//, "sw.js must bypass /auth/v1/");
  assert.match(swSource, /supabase\.co/, "sw.js must bypass Supabase origins");
  assert.match(swSource, /headers\.has\("authorization"\)/i, "sw.js must bypass Authorization");
  assert.match(
    swSource,
    /request\.mode === "navigate"/,
    "sw.js must never cache SSR HTML navigations",
  );
  assert.match(swSource, /headers\.has\("set-cookie"\)/, "sw.js must guard against Set-Cookie");

  const manifestJson = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifestJson.short_name, "TerraByte");
  assert.equal(manifestJson.display, "standalone");
  assert.ok(Array.isArray(manifestJson.icons) && manifestJson.icons.length >= 2);
  for (const icon of manifestJson.icons) {
    assert.ok(
      fs.existsSync(path.join(ROOT, "public", icon.src)),
      `Manifest icon missing: ${icon.src}`,
    );
  }

  // Ensure vite.config.ts was NOT modified to introduce vite-plugin-pwa
  const viteConfig = fs.readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
  assert.doesNotMatch(viteConfig, /vite-plugin-pwa/, "vite.config.ts must not use vite-plugin-pwa");

  const rootSrc = fs.readFileSync(path.join(ROOT, "src/routes/__root.tsx"), "utf8");
  assert.match(rootSrc, /manifest\.webmanifest/, "__root.tsx must link manifest.webmanifest");
  assert.match(rootSrc, /serviceWorker\.register\("\/sw\.js"/, "__root.tsx must register /sw.js");
  assert.match(
    rootSrc,
    /recordActiveProfileId/,
    "__root.tsx must enforce cross-profile cache purge",
  );

  // 2. IndexedDB Read Cache Partitioning & Purge Hooks
  const readCacheSrc = fs.readFileSync(path.join(ROOT, "src/lib/offline/read-cache.ts"), "utf8");
  assert.match(readCacheSrc, /terrabyte-field-offline-v1/, "Expected IndexedDB v1 database name");
  assert.match(
    readCacheSrc,
    /`\$\{profileId\}::\$\{repairId\}`/,
    "Snapshots must be keyed by profileId::repairId",
  );
  assert.match(
    readCacheSrc,
    /repair\.technician_id !== profileId/,
    "Must restrict cached jobs strictly to assigned technician",
  );
  assert.match(readCacheSrc, /cachedAt/, "Must track cachedAt timestamp for stale indicator");
  assert.doesNotMatch(readCacheSrc, /profile_auth_secrets/, "Must exclude auth secret fields");
  assert.doesNotMatch(
    readCacheSrc,
    /offline_mutation_receipts/,
    "M5 tables/outbox deferred from M4",
  );

  const authSrc = fs.readFileSync(path.join(ROOT, "src/lib/auth.ts"), "utf8");
  const tbSrc = fs.readFileSync(path.join(ROOT, "src/components/tb.tsx"), "utf8");
  const profileSvcSrc = fs.readFileSync(path.join(ROOT, "src/lib/services/profile.ts"), "utf8");
  assert.match(authSrc, /clearAllOfflineUserData/, "signOut() must clear offline cache");
  assert.match(tbSrc, /clearAllOfflineUserData/, "handleExecuteReset() must clear offline cache");
  assert.match(
    profileSvcSrc,
    /clearAllOfflineUserData/,
    "deleteUserAccount() must clear offline cache",
  );

  // 3. M4-D3 Option 3A: Shell offline banner & non-demo tb.repairs fallback cleanup
  assert.match(tbSrc, /Offline read cache active/, "Shell must show Technician read-cache notice");
  assert.equal(COMMON_EN.common.offlineBanner, "Offline — reconnect to submit changes");
  assert.match(COMMON_HI.common.offlineBanner, devanagariPattern);
  assert.match(COMMON_MR.common.offlineBanner, devanagariPattern);

  const techJobSrc = fs.readFileSync(path.join(ROOT, "src/routes/technician/job/$id.tsx"), "utf8");
  assert.match(
    techJobSrc,
    /!isUuid\(id\)[\s\S]{0,120}tb\.repairs\.find/,
    "Mock tb.repairs lookup must only run for non-UUID demo tickets",
  );
  assert.match(
    techJobSrc,
    /readTechnicianJobSnapshot/,
    "Must fall back to IndexedDB read cache for assigned technician jobs offline",
  );
  assert.match(
    techJobSrc,
    /writeTechnicianJobSnapshot/,
    "Must persist sanitized snapshot on live assigned load",
  );
  assert.match(techJobSrc, /TechnicianChecklistPanel/, "Must render TechnicianChecklistPanel");

  const farmerRepairSrc = fs.readFileSync(
    path.join(ROOT, "src/routes/farmer/repair/$id.tsx"),
    "utf8",
  );
  assert.match(
    farmerRepairSrc,
    /FarmerChecklistSummaryCard/,
    "Must render FarmerChecklistSummaryCard",
  );

  // 4. EN / HI / MR 1:1 checklist dictionary parity & Devanagari validation
  const enObj = PHASE15_DICTIONARIES.en.phase15.checklists;
  const hiObj = PHASE15_DICTIONARIES.hi.phase15.checklists;
  const mrObj = PHASE15_DICTIONARIES.mr.phase15.checklists;
  assert.ok(enObj && hiObj && mrObj, "checklists namespace must exist across en/hi/mr");

  const enLeaves = getLeafEntries(enObj, "checklists");
  const hiLeaves = getLeafEntries(hiObj, "checklists");
  const mrLeaves = getLeafEntries(mrObj, "checklists");
  assert.deepEqual(hiLeaves.map(([k]) => k).sort(), enLeaves.map(([k]) => k).sort());
  assert.deepEqual(mrLeaves.map(([k]) => k).sort(), enLeaves.map(([k]) => k).sort());
  for (const [k, v] of hiLeaves) {
    assert.equal(typeof v, "string");
    assert.match(v, devanagariPattern, `hi.${k} must contain Devanagari characters`);
  }
  for (const [k, v] of mrLeaves) {
    assert.equal(typeof v, "string");
    assert.match(v, devanagariPattern, `mr.${k} must contain Devanagari characters`);
  }
});

// -----------------------------------------------------------------------------
// Live PG17 Integration Suite (TEST-15-04A .. TEST-15-04D)
// -----------------------------------------------------------------------------
if (dbAvailable) {
  test("TEST-15-04 (PG17): M4 Checklists Governance, #36 Pre-Acceptance, OCC 40001, complete_repair Gate & Teardown Parity", async (t) => {
    const master = await getContextClient(null, "supabase_admin");
    await master.query("SELECT pg_advisory_lock(140001);");

    const f1Auth = "a4100000-0000-4000-8000-000000000001";
    const f1Prof = "b4100000-0000-4000-8000-000000000001";
    const f2Auth = "a4100000-0000-4000-8000-000000000002";
    const f2Prof = "b4100000-0000-4000-8000-000000000002";
    const fHardAuth = "a4100000-0000-4000-8000-000000000003";
    const fHardProf = "b4100000-0000-4000-8000-000000000003";
    const t1Auth = "a4100000-0000-4000-8000-000000000004";
    const t1Prof = "b4100000-0000-4000-8000-000000000004";
    const t2Auth = "a4100000-0000-4000-8000-000000000005";
    const t2Prof = "b4100000-0000-4000-8000-000000000005";
    const adminAuth = "a4100000-0000-4000-8000-000000000006";
    const adminProf = "b4100000-0000-4000-8000-000000000006";

    const eq1 = "d4100000-0000-4000-8000-000000000001";
    const eq2 = "d4100000-0000-4000-8000-000000000002";
    const eqHard = "d4100000-0000-4000-8000-000000000003";
    const rule1 = "e4100000-0000-4000-8000-000000000001";
    const pkg1 = "f4100000-0000-4000-8000-000000000001";
    const tpl1 = "f4200000-0000-4000-8000-000000000001";

    const seededAuthIds = [f1Auth, f2Auth, fHardAuth, t1Auth, t2Auth, adminAuth];
    const seededProfIds = [f1Prof, f2Prof, fHardProf, t1Prof, t2Prof, adminProf];
    const seededEqIds = [eq1, eq2, eqHard];

    t.after(async () => {
      try {
        await master.query("BEGIN;");
        await master.query("SET LOCAL ROLE postgres;");
        await master.query("SET LOCAL terrabyte.allow_governed_teardown = 'on';");
        await master.query("SET LOCAL terrabyte.equipment_op = 'governed_teardown';");
        await master.query("SET LOCAL terrabyte.facility_op = 'governed_closure';");
        await master.query("SET LOCAL terrabyte.repair_op = 'complete_repair';");

        const repRes = await master.query(
          "SELECT id FROM public.repair_requests WHERE farmer_id = ANY($1::uuid[]) OR equipment_id = ANY($2::uuid[]);",
          [seededProfIds, seededEqIds],
        );
        const repIds = repRes.rows.map((r) => r.id);

        await master.query(
          "DELETE FROM public.notifications WHERE recipient_user_id = ANY($1::uuid[]) OR ($2::int > 0 AND EXISTS (SELECT 1 FROM pg_catalog.unnest($3::uuid[]) rid WHERE link_target LIKE '%' || rid::text || '%'));",
          [seededProfIds, repIds.length, repIds],
        );
        await master.query(
          "UPDATE public.repair_requests SET preventive_alert_id = NULL WHERE farmer_id = ANY($1::uuid[]) OR equipment_id = ANY($2::uuid[]);",
          [seededProfIds, seededEqIds],
        );
        await master.query(
          "DELETE FROM public.preventive_alert_states WHERE farmer_id = ANY($1::uuid[]) OR equipment_id = ANY($2::uuid[]);",
          [seededProfIds, seededEqIds],
        );
        await master.query(
          "DELETE FROM public.repair_checklist_items WHERE repair_request_id = ANY($1::uuid[]);",
          [repIds],
        );
        await master.query(
          "DELETE FROM public.service_history WHERE equipment_id = ANY($1::uuid[]) OR repair_request_id = ANY($2::uuid[]);",
          [seededEqIds, repIds],
        );
        await master.query(
          "DELETE FROM public.quote_items WHERE quote_id IN (SELECT id FROM public.quotes WHERE repair_request_id = ANY($1::uuid[]));",
          [repIds],
        );
        await master.query("DELETE FROM public.quotes WHERE repair_request_id = ANY($1::uuid[]);", [
          repIds,
        ]);
        await master.query(
          "DELETE FROM public.repair_timeline WHERE repair_request_id = ANY($1::uuid[]);",
          [repIds],
        );
        await master.query(
          "DELETE FROM public.repair_assignment_history WHERE repair_request_id = ANY($1::uuid[]);",
          [repIds],
        );
        await master.query("DELETE FROM public.repair_requests WHERE id = ANY($1::uuid[]);", [
          repIds,
        ]);
        await master.query("DELETE FROM public.checklist_templates WHERE id = $1;", [tpl1]);
        await master.query("DELETE FROM public.preventive_service_packages WHERE id = $1;", [pkg1]);
        await master.query("DELETE FROM public.preventive_maintenance_rules WHERE id = $1;", [
          rule1,
        ]);
        await master.query(
          "DELETE FROM public.equipment_hour_logs WHERE equipment_id = ANY($1::uuid[]);",
          [seededEqIds],
        );
        await master.query(
          "DELETE FROM public.equipment WHERE id = ANY($1::uuid[]) OR farmer_id = ANY($2::uuid[]);",
          [seededEqIds, seededProfIds],
        );
        await master.query(
          "DELETE FROM public.technician_profiles WHERE profile_id = ANY($1::uuid[]);",
          [seededProfIds],
        );
        await master.query(
          "DELETE FROM public.profile_auth_secrets WHERE profile_id = ANY($1::uuid[]);",
          [seededProfIds],
        );
        await master.query(
          "DELETE FROM public.profile_contacts WHERE profile_id = ANY($1::uuid[]);",
          [seededProfIds],
        );
        await master.query("DELETE FROM public.profiles WHERE id = ANY($1::uuid[]);", [
          seededProfIds,
        ]);
        await master.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[]);", [seededAuthIds]);
        await master.query("COMMIT;");
      } catch (cleanupErr) {
        try {
          await master.query("ROLLBACK;");
        } catch {}
        console.error("TEST-15-04 cleanup error:", cleanupErr);
      } finally {
        try {
          await master.query("SELECT pg_advisory_unlock(140001);");
        } catch {}
        await master.end();
      }
    });

    await master.query(`
      INSERT INTO auth.users (id, email) VALUES
        ('${f1Auth}', 't04.f1@t.test'),
        ('${f2Auth}', 't04.f2@t.test'),
        ('${fHardAuth}', 't04.fh@t.test'),
        ('${t1Auth}', 't04.t1@t.test'),
        ('${t2Auth}', 't04.t2@t.test'),
        ('${adminAuth}', 't04.adm@t.test')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.profiles (id, auth_user_id, role, full_name, village, phone, email) VALUES
        ('${f1Prof}', '${f1Auth}', 'farmer', 'T04 Farmer 1', 'Hingna', '+919800400001', 't04.f1@t.test'),
        ('${f2Prof}', '${f2Auth}', 'farmer', 'T04 Farmer 2', 'Saoner', '+919800400002', 't04.f2@t.test'),
        ('${fHardProf}', '${fHardAuth}', 'farmer', 'T04 Farmer HardDel', 'Umred', '+919800400003', 't04.fh@t.test'),
        ('${t1Prof}', '${t1Auth}', 'technician', 'T04 Tech 1', 'Kalmeshwar', '+919800400004', 't04.t1@t.test'),
        ('${t2Prof}', '${t2Auth}', 'technician', 'T04 Tech 2', 'Kalmeshwar', '+919800400005', 't04.t2@t.test'),
        ('${adminProf}', '${adminAuth}', 'admin', 'T04 Admin', 'Nagpur', '+919800400006', 't04.adm@t.test')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email) VALUES
        ('${f1Prof}', '${f1Auth}', 't04.f1@t.test'),
        ('${f2Prof}', '${f2Auth}', 't04.f2@t.test'),
        ('${fHardProf}', '${fHardAuth}', 't04.fh@t.test'),
        ('${t1Prof}', '${t1Auth}', 't04.t1@t.test'),
        ('${t2Prof}', '${t2Auth}', 't04.t2@t.test'),
        ('${adminProf}', '${adminAuth}', 't04.adm@t.test')
      ON CONFLICT (profile_id) DO NOTHING;

      INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone) VALUES
        ('${t1Prof}', 'T04 Hub 1', TRUE, TRUE, '+919800400004'),
        ('${t2Prof}', 'T04 Hub 2', TRUE, TRUE, '+919800400005')
      ON CONFLICT (profile_id) DO NOTHING;

      INSERT INTO public.equipment (id, farmer_id, type, make, model, serial_number, operating_hours, maintenance_profile) VALUES
        ('${eq1}', '${f1Prof}', 'Tractor', 'Mahindra', '575 DI', 'T04-EQ-01', 900, 'AUTO'),
        ('${eq2}', '${f1Prof}', 'Pump', 'Kirloskar', '5HP', 'T04-EQ-02', 300, 'AUTO'),
        ('${eqHard}', '${fHardProf}', 'Tractor', 'Swaraj', '735', 'T04-EQ-03', 150, 'AUTO')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.preventive_maintenance_rules (id, rule_code, maintenance_profile, i18n_key, title_en, action_summary_en, interval_hours, due_soon_hours, overdue_grace_hours, source_reference, source_verified, is_active) VALUES
        ('${rule1}', 'T04-TR-250', 'Tractor', 'tr250', 'Oil 250h', 'Drain oil & change filter', 250, 25, 25, 'OEM', TRUE, TRUE)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.preventive_service_packages (id, package_code, maintenance_profile, rule_id, covered_rule_ids, season_tag, i18n_key, title_en, description_en, scope_items, checklist_template, estimated_turnaround_label, is_active) VALUES
        ('${pkg1}', 'T04-PKG-250', 'Tractor', '${rule1}', ARRAY['${rule1}'::uuid], 'ALL_SEASON', 'pkgT04', '250h Tractor Service', 'Full 250h service', '[{"label":"Oil + filter"}]'::jsonb,
         '[{"item_key":"oil_drain","category":"Engine","label":"Replace engine oil and spin-on filter","is_required":true,"sort_order":10},{"item_key":"coolant_level","category":"Cooling","label":"Check radiator coolant and hose clamps","is_required":true,"sort_order":20}]'::jsonb,
         '4 hrs', TRUE)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Ensure demo accounts exist locally with auth rows for TEST-15-04D if seeded
    const demoF = (
      await master.query(
        "SELECT id FROM public.profiles WHERE id = '00000000-0000-0000-0001-000000000001';",
      )
    ).rows[0];
    if (demoF) {
      await master.query(`
        INSERT INTO auth.users (id, email) VALUES
          ('00000000-0000-0000-0001-000000000001', 'farmer.staging@terrabyte.app'),
          ('00000000-0000-0000-0002-000000000001', 'tech.staging@terrabyte.app'),
          ('00000000-0000-0000-0003-000000000001', 'admin.staging@terrabyte.app')
        ON CONFLICT (id) DO NOTHING;
      `);
    }

    await t.test(
      "TEST-15-04A: checklist_templates governance & M4-D2 direct table write denials",
      async () => {
        const tplCount = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.checklist_templates WHERE id <> $1;",
            [tpl1],
          )
        ).rows[0].cnt;
        assert.equal(tplCount, 0, "checklist_templates must have 0 pre-seeded rows");

        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.checklist_templates (template_code, maintenance_profile, request_type, i18n_key, title_en, items, source_reference, source_verified, is_active) VALUES ('T04-BAD', 'Tractor', 'BREAKDOWN', 'k', 'Bad', '["A"]'::jsonb, 'Draft', FALSE, TRUE);`,
            ),
          "23514",
          "chk_checklist_tpl_verified_before_activation must reject active unverified template",
        );

        for (const role of ["authenticated", "anon", "service_role"]) {
          const cli = await getContextClient(role === "authenticated" ? f1Auth : null, role);
          try {
            await expectSqlFailure(
              () =>
                cli.query(
                  `INSERT INTO public.checklist_templates (template_code, maintenance_profile, request_type, i18n_key, title_en, items, source_reference, source_verified, is_active) VALUES ('T04-X', 'Tractor', 'BREAKDOWN', 'k', 'X', '[]'::jsonb, 'OEM', TRUE, FALSE);`,
                ),
              "42501",
              `${role} direct INSERT on checklist_templates must fail 42501`,
            );
            await expectSqlFailure(
              () =>
                cli.query(
                  `INSERT INTO public.repair_checklist_items (repair_request_id, item_key, category, label) VALUES ('00000000-0000-0000-0000-000000000001', 'k1', 'General', 'Item');`,
                ),
              "42501",
              `${role} direct INSERT on repair_checklist_items must fail 42501`,
            );
          } finally {
            await cli.end();
          }
        }
      },
    );

    await t.test(
      "TEST-15-04B..04D: #36 lock, former tech isolation, OCC 40001, complete_repair gate & teardown parity",
      async () => {
        const cF1 = await getContextClient(f1Auth);
        const cF2 = await getContextClient(f2Auth);
        const cT1 = await getContextClient(t1Auth);
        const cT2 = await getContextClient(t2Auth);
        const cAdm = await getContextClient(adminAuth);

        try {
          // Book preventive ticket -> assign Tech 1 (stays REQUESTED)
          const booked = (
            await cF1.query(
              "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, 'Seasonal check') AS res;",
              [eq1, pkg1],
            )
          ).rows[0].res;
          await cAdm.query("SELECT public.admin_dispatch_technician($1, $2, 'Dispatch T1');", [
            booked.repair_id,
            t1Prof,
          ]);

          // #36 lock: assigned Tech 1 in REQUESTED fails seed_repair_checklist
          await expectSqlFailure(
            () => cT1.query("SELECT * FROM public.seed_repair_checklist($1);", [booked.repair_id]),
            /42501 .*UNAUTHORIZED_PRE_ACCEPTANCE/,
            "REQUESTED technician must fail seed_repair_checklist",
          );
          await expectSqlFailure(
            () => cT2.query("SELECT * FROM public.seed_repair_checklist($1);", [booked.repair_id]),
            "42501",
            "Unassigned technician must fail seed_repair_checklist",
          );
          await expectSqlFailure(
            () => cF1.query("SELECT * FROM public.seed_repair_checklist($1);", [booked.repair_id]),
            "42501",
            "Farmer must fail seed_repair_checklist",
          );

          // Accept -> idempotent seed -> reassign to Tech 2 -> Tech 1 loses read & write access
          await cT1.query(
            "UPDATE public.repair_requests SET status = 'ACCEPTED', status_since = NOW() WHERE id = $1;",
            [booked.repair_id],
          );
          const seeded1 = (
            await cT1.query("SELECT * FROM public.seed_repair_checklist($1);", [booked.repair_id])
          ).rows;
          assert.equal(seeded1.length, 2);
          const seeded2 = (
            await cT1.query("SELECT * FROM public.seed_repair_checklist($1);", [booked.repair_id])
          ).rows;
          assert.equal(seeded2.length, 2, "Idempotent second seed produces zero duplicates");

          await cAdm.query("SELECT public.admin_dispatch_technician($1, $2, 'Reassign T2');", [
            booked.repair_id,
            t2Prof,
          ]);
          const t1Select = (
            await cT1.query(
              "SELECT id FROM public.repair_checklist_items WHERE repair_request_id = $1;",
              [booked.repair_id],
            )
          ).rows;
          assert.equal(t1Select.length, 0, "Former tech sees 0 checklist rows via RLS");
          await expectSqlFailure(
            () => cT1.query("SELECT * FROM public.get_repair_checklist($1);", [booked.repair_id]),
            "42501",
            "Former tech denied get_repair_checklist",
          );
          await expectSqlFailure(
            () =>
              cT1.query(
                "SELECT * FROM public.update_repair_checklist_item($1, 'oil_drain', 'PASS');",
                [booked.repair_id],
              ),
            "42501",
            "Former tech denied update_repair_checklist_item",
          );

          // Owning farmer reads via SELECT & get_repair_checklist; unrelated farmer blocked
          const f1Select = (
            await cF1.query(
              "SELECT id FROM public.repair_checklist_items WHERE repair_request_id = $1;",
              [booked.repair_id],
            )
          ).rows;
          assert.equal(f1Select.length, 2);
          const f1Rpc = (
            await cF1.query("SELECT * FROM public.get_repair_checklist($1);", [booked.repair_id])
          ).rows;
          assert.equal(f1Rpc.length, 2);
          const f2Select = (
            await cF2.query(
              "SELECT id FROM public.repair_checklist_items WHERE repair_request_id = $1;",
              [booked.repair_id],
            )
          ).rows;
          assert.equal(f2Select.length, 0);

          // OCC 40001 & complete_repair CHECKLIST_INCOMPLETE gate
          await expectSqlFailure(
            () =>
              cT2.query(
                "SELECT * FROM public.update_repair_checklist_item($1, 'oil_drain', 'PASS', 'Note', 99);",
                [booked.repair_id],
              ),
            /40001 .*CONFLICT_VERSION/,
            "Stale version must trigger 40001 CONFLICT_VERSION",
          );

          const opt = (
            await cT2.query(
              "SELECT * FROM public.add_custom_checklist_item($1, 'Frame', 'Optional grease nip check', false);",
              [booked.repair_id],
            )
          ).rows[0];
          assert.equal(opt.is_required, false);

          const upd1 = (
            await cT2.query(
              "SELECT * FROM public.update_repair_checklist_item($1, 'oil_drain', 'REPLACED', 'Used 15W40 OEM', 1);",
              [booked.repair_id],
            )
          ).rows[0];
          assert.equal(upd1.state, "REPLACED");
          assert.equal(upd1.version, 2);

          const qM4 = (
            await cT2.query(
              "SELECT public.create_quote_atomic($1, '250h Tractor Service', 900, 18, '4 hrs', '90d', '[{\"part_name\":\"Filter\",\"quantity\":1,\"unit_price\":600}]'::jsonb) AS q;",
              [booked.repair_id],
            )
          ).rows[0].q;
          await cF1.query(
            "UPDATE public.quotes SET status = 'APPROVED', updated_at = NOW() WHERE id = $1;",
            [qM4.id],
          );
          await cT2.query(
            "UPDATE public.repair_requests SET status = 'IN_PROGRESS', status_since = NOW() WHERE id = $1;",
            [booked.repair_id],
          );
          await cT2.query(
            "SELECT public.record_load_test_signoff($1, TRUE, 'Ran smoothly at rated RPM');",
            [booked.repair_id],
          );

          await expectSqlFailure(
            () =>
              cT2.query(
                "SELECT public.complete_repair($1, 'Sign off while coolant pending', NULL, true);",
                [booked.repair_id],
              ),
            /P0001 .*CHECKLIST_INCOMPLETE/,
            "complete_repair must block while mandatory item is PENDING",
          );

          await cT2.query(
            "SELECT * FROM public.update_repair_checklist_item($1, 'coolant_level', 'PASS', 'Topped up', 1);",
            [booked.repair_id],
          );
          const compPrev = (
            await cT2.query(
              "SELECT public.complete_repair($1, 'All mandatory checks reviewed', NULL, true) AS res;",
              [booked.repair_id],
            )
          ).rows[0].res;
          assert.ok(
            compPrev.service_history_id,
            "Preventive repair completes cleanly once mandatory items leave PENDING",
          );

          // Checklist-less breakdown compatibility
          const bd = (
            await cF1.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, delivery_mode, location, description) VALUES ('TB-T04-BD', '${eq2}', '${f1Prof}', 'DOORSTEP', 'Hingna', 'No checklist needed') RETURNING id;`,
            )
          ).rows[0];
          await cAdm.query("SELECT public.admin_dispatch_technician($1, $2, 'Assign bd');", [
            bd.id,
            t2Prof,
          ]);
          await cT2.query(
            "UPDATE public.repair_requests SET status = 'ACCEPTED', status_since = NOW() WHERE id = $1;",
            [bd.id],
          );
          await cT2.query(
            "UPDATE public.repair_requests SET status = 'IN_PROGRESS', status_since = NOW() WHERE id = $1;",
            [bd.id],
          );
          await cT2.query(
            "SELECT public.record_load_test_signoff($1, TRUE, 'Pump prime steady');",
            [bd.id],
          );
          const compBd = (
            await cT2.query(
              "SELECT public.complete_repair($1, 'Checklist-less breakdown restored', NULL, true) AS res;",
              [bd.id],
            )
          ).rows[0].res;
          assert.ok(
            compBd.service_history_id,
            "Standard breakdown with 0 checklist items must complete cleanly",
          );

          // Teardown parity: Farmer 1 anonymization + updated_by scrub + Farmer HardDel + reset_demo_data
          const anonRes = (await cF1.query("SELECT public.delete_user_account() AS res;")).rows[0]
            .res;
          assert.equal(anonRes.anonymized, true);
          const fHardRes = (
            await (
              await (async () => {
                const cfh = await getContextClient(fHardAuth);
                try {
                  return await cfh.query("SELECT public.delete_user_account() AS res;");
                } finally {
                  await cfh.end();
                }
              })()
            ).rows[0]
          ).res;
          assert.equal(fHardRes.anonymized, false);

          if (demoF) {
            const demoRep = (
              await master.query(
                `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, delivery_mode, status, location, description)
               VALUES ('TB-DEMO-04D', '00000000-0000-0000-0010-000000000001', '00000000-0000-0000-0001-000000000001', '00000000-0000-0000-0002-000000000001', 'DOORSTEP', 'ACCEPTED', 'Hingna', 'Demo reset checklist teardown test')
               RETURNING id;`,
              )
            ).rows[0];
            await master.query(
              `INSERT INTO public.repair_checklist_items (repair_request_id, item_key, category, label, updated_by)
             VALUES ($1, 'demo_k1', 'Engine', 'Demo checklist teardown item', '00000000-0000-0000-0002-000000000001');`,
              [demoRep.id],
            );
            const cDemoF = await getContextClient("00000000-0000-0000-0001-000000000001");
            try {
              const rst = (await cDemoF.query("SELECT public.reset_demo_data() AS res;")).rows[0]
                .res;
              assert.equal(rst.success, true, "reset_demo_data succeeds with 0 23503 errors");
              const remaining = (
                await master.query(
                  "SELECT count(*)::int AS cnt FROM public.repair_checklist_items WHERE repair_request_id = $1;",
                  [demoRep.id],
                )
              ).rows[0].cnt;
              assert.equal(remaining, 0, "reset_demo_data must delete demo repair checklist items");
            } finally {
              await cDemoF.end();
            }
          }
        } finally {
          await Promise.all([cF1.end(), cF2.end(), cT1.end(), cT2.end(), cAdm.end()]);
        }
      },
    );
  });
}
