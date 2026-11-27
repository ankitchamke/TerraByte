import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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

test("TEST-15-07A..E: Phase 15 M7 PG17 database verification", async (t) => {
  if (!dbAvailable) {
    t.skip("PostgreSQL container not reachable for live M7 verification");
    return;
  }

  const master = new Client({ connectionString: DB_URL });
  await master.connect();
  await master.query("SELECT pg_advisory_lock(140001);");

  const f1Auth = "a7700000-0000-4000-8000-000000000001";
  const f1Prof = f1Auth;
  const f2Auth = "a7700000-0000-4000-8000-000000000002";
  const f2Prof = f2Auth;
  const t1Auth = "a7700000-0000-4000-8000-000000000003";
  const t1Prof = t1Auth;
  const adminAuth = "a7700000-0000-4000-8000-000000000099";
  const adminProf = adminAuth;

  const eqClean = "d7700000-0000-4000-8000-000000000001";
  const eqActive = "d7700000-0000-4000-8000-000000000002";
  const eqHistory = "d7700000-0000-4000-8000-000000000003";
  const rrActive = "e7700000-0000-4000-8000-000000000001";
  const rrDone = "e7700000-0000-4000-8000-000000000002";

  let f1Client;
  let f2Client;
  let t1Client;
  let adminClient;

  let createdRuleId = null;
  let createdAdvId = null;
  let createdPkgId = null;
  let createdTplId = null;

  try {
    await master.query(`
      INSERT INTO auth.users (id, email) VALUES
        ('${f1Auth}', 'test1507.f1@t.test'),
        ('${f2Auth}', 'test1507.f2@t.test'),
        ('${t1Auth}', 'test1507.t1@t.test'),
        ('${adminAuth}', 'test1507.admin@t.test')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.profiles (id, auth_user_id, role, full_name, village, phone, email) VALUES
        ('${f1Prof}', '${f1Auth}', 'farmer', 'M7 Test Farmer One', 'Kalmeshwar', '+919800770001', 'test1507.f1@t.test'),
        ('${f2Prof}', '${f2Auth}', 'farmer', 'M7 Test_Farmer Two', 'Umred', '+919800770002', 'test1507.f2@t.test'),
        ('${t1Prof}', '${t1Auth}', 'technician', 'M7 Test Tech', 'Hingna', '+919800770003', 'test1507.t1@t.test'),
        ('${adminProf}', '${adminAuth}', 'admin', 'M7 Test Admin', 'Nagpur', '+919800770099', 'test1507.admin@t.test')
      ON CONFLICT (id) DO UPDATE SET
        role = EXCLUDED.role,
        full_name = EXCLUDED.full_name,
        village = EXCLUDED.village,
        phone = EXCLUDED.phone,
        email = EXCLUDED.email;

      INSERT INTO public.profile_contacts (profile_id, phone, village) VALUES
        ('${f1Prof}', '+919800770001', 'Kalmeshwar'),
        ('${f2Prof}', '+919800770002', 'Umred'),
        ('${t1Prof}', '+919800770003', 'Hingna'),
        ('${adminProf}', '+919800770099', 'Nagpur')
      ON CONFLICT (profile_id) DO UPDATE SET
        phone = EXCLUDED.phone,
        village = EXCLUDED.village;

      INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email) VALUES
        ('${f1Prof}', '${f1Auth}', 'test1507.f1@t.test'),
        ('${f2Prof}', '${f2Auth}', 'test1507.f2@t.test'),
        ('${t1Prof}', '${t1Auth}', 'test1507.t1@t.test'),
        ('${adminProf}', '${adminAuth}', 'test1507.admin@t.test')
      ON CONFLICT (profile_id) DO NOTHING;

      INSERT INTO public.technician_profiles (
        profile_id, workshop_name, brands, skills, is_verified, kyc_verified,
        verified_skills, ai_suggested_skills, rating, phone
      ) VALUES (
        '${t1Prof}', 'M7 Hingna Garage', ARRAY['Mahindra'], ARRAY['Engine'], TRUE, TRUE,
        '["Diesel Injection"]'::jsonb, '["Hydraulic Valve"]'::jsonb, 4.80, '+919800770003'
      ) ON CONFLICT (profile_id) DO NOTHING;

      INSERT INTO public.equipment (
        id, farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours, baseline_established_at
      ) VALUES
        ('${eqClean}', '${f1Prof}', 'Tractor', 'Mahindra', '575 DI', 2022, 'M7T-CLEAN', 110, 110, CURRENT_DATE),
        ('${eqActive}', '${f1Prof}', 'Tractor', 'Swaraj', '744 FE', 2021, 'M7T-ACTIVE', 340, 340, CURRENT_DATE - 15),
        ('${eqHistory}', '${f1Prof}', 'Tractor', 'John Deere', '5050D', 2020, 'M7T-HIST', 500, 200, CURRENT_DATE - 30)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.repair_requests (id, job_number, farmer_id, technician_id, equipment_id, delivery_mode, status, location) VALUES
        ('${rrActive}', 'TB-M7T-ACT', '${f1Prof}', '${t1Prof}', '${eqActive}', 'DOORSTEP', 'IN_PROGRESS', 'Kalmeshwar'),
        ('${rrDone}', 'TB-M7T-DONE', '${f1Prof}', '${t1Prof}', '${eqHistory}', 'DOORSTEP', 'COMPLETED', 'Kalmeshwar')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.service_history (
        equipment_id, repair_request_id, operating_hours, service_type,
        issue_description, technician_name, workshop_name, invoice_reference
      ) VALUES (
        '${eqHistory}', '${rrDone}', 490, 'Scheduled Service',
        'Replaced hydraulic filter', 'M7 Test Tech', 'M7 Hingna Garage', 'INV-TB-M7T01'
      ) ON CONFLICT DO NOTHING;
    `);

    f1Client = await getContextClient(f1Auth);
    f2Client = await getContextClient(f2Auth);
    t1Client = await getContextClient(t1Auth);
    adminClient = await getContextClient(adminAuth);

    await t.test(
      "TEST-15-07A: delete_farmer_equipment hard-deletes clean machines, archives with history, blocks active repairs & excludes alerts",
      async () => {
        await expectSqlFailure(
          () => f2Client.query("SELECT public.delete_farmer_equipment($1);", [eqClean]),
          "42501",
          "Foreign farmer cannot delete another farmer's equipment",
        );

        await expectSqlFailure(
          () => f1Client.query("SELECT public.delete_farmer_equipment($1);", [eqActive]),
          /^P0001 .*ACTIVE_REPAIR_EXISTS/,
          "Active repair must block equipment removal",
        );

        await expectSqlFailure(
          () => f1Client.query("DELETE FROM public.equipment WHERE id = $1;", [eqClean]),
          "42501",
          "Direct DELETE FROM public.equipment must remain blocked by DAC/trigger",
        );

        const cleanRes = await f1Client.query("SELECT public.delete_farmer_equipment($1) AS res;", [
          eqClean,
        ]);
        assert.equal(cleanRes.rows[0].res.action, "DELETED");

        const remainingClean = await master.query(
          "SELECT count(*)::int AS cnt FROM public.equipment WHERE id = $1;",
          [eqClean],
        );
        assert.equal(remainingClean.rows[0].cnt, 0, "Clean equipment must be hard-deleted");

        const archRes = await f1Client.query("SELECT public.delete_farmer_equipment($1) AS res;", [
          eqHistory,
        ]);
        assert.equal(archRes.rows[0].res.action, "ARCHIVED");

        const eqAfter = await master.query(
          "SELECT archived_at FROM public.equipment WHERE id = $1;",
          [eqHistory],
        );
        assert.ok(
          eqAfter.rows[0].archived_at !== null,
          "Completed-history machine must set archived_at",
        );

        const shAfter = await master.query(
          "SELECT count(*)::int AS cnt FROM public.service_history WHERE equipment_id = $1;",
          [eqHistory],
        );
        assert.equal(
          shAfter.rows[0].cnt,
          1,
          "Immutable service_history row preserved after archival",
        );

        const evalArch = await f1Client.query(
          "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
          [eqHistory],
        );
        assert.equal(
          evalArch.rows[0].res.evaluated_machines,
          0,
          "Archived equipment must be excluded from maintenance evaluation",
        );
      },
    );

    await t.test(
      "TEST-15-07B: amend & delete external maintenance logs preserve meter on historical conflicts and keep direct DML blocked",
      async () => {
        const logRes = await f1Client.query(
          "SELECT public.record_external_maintenance($1, CURRENT_DATE - 2, 310, 'Changed primary fuel filter', NULL, 'Village mechanic') AS res;",
          [eqActive],
        );
        const extLogId = logRes.rows[0].res.log_id;

        await expectSqlFailure(
          () =>
            f2Client.query(
              "SELECT public.amend_farmer_external_maintenance($1, CURRENT_DATE - 1, 320, 'Foreign amend attempt', NULL, NULL);",
              [extLogId],
            ),
          "42501",
          "Cross-farmer external log amendment must fail 42501",
        );

        await expectSqlFailure(
          () =>
            f1Client.query(
              "UPDATE public.external_maintenance_logs SET work_summary = 'Direct tamper' WHERE id = $1;",
              [extLogId],
            ),
          "42501",
          "Direct UPDATE on external_maintenance_logs must stay blocked",
        );

        const amended = await f1Client.query(
          "SELECT (public.amend_farmer_external_maintenance($1, CURRENT_DATE - 1, 410, 'Amended: fuel filter plus hydraulic oil top-up', NULL, 'Hingna Garage')).*;",
          [extLogId],
        );
        assert.equal(amended.rows[0].meter_sync_status, "HISTORICAL_CONFLICT_RETAINED");
        assert.equal(amended.rows[0].verification_status, "FARMER_REPORTED_UNVERIFIED");

        const eqMeter = await master.query(
          "SELECT operating_hours FROM public.equipment WHERE id = $1;",
          [eqActive],
        );
        assert.equal(
          eqMeter.rows[0].operating_hours,
          340,
          "Historical conflict amendment must never inflate current operating_hours",
        );

        const delRes = await f1Client.query(
          "SELECT public.delete_farmer_external_maintenance($1) AS res;",
          [extLogId],
        );
        assert.equal(delRes.rows[0].res.deleted, true);

        const gone = await master.query(
          "SELECT count(*)::int AS cnt FROM public.external_maintenance_logs WHERE id = $1;",
          [extLogId],
        );
        assert.equal(gone.rows[0].cnt, 0);
      },
    );

    await t.test(
      "TEST-15-07C: update_technician_self_profile updates self-authored fields while keeping governance columns immutable",
      async () => {
        await expectSqlFailure(
          () =>
            f1Client.query(
              "SELECT public.update_technician_self_profile('Fake Workshop', '+919800770001', 'Bio', ARRAY['Mahindra'], ARRAY['Engine']);",
            ),
          "42501",
          "Non-technician caller must be denied update_technician_self_profile",
        );

        const upd = await t1Client.query(
          "SELECT (public.update_technician_self_profile('Hingna Precision Agro Works', '+91 98007 70003', 'Specializing in Mahindra & Swaraj transmissions.', ARRAY['Mahindra', 'Swaraj', 'Mahindra'], ARRAY['Transmission', 'Hydraulics'])).*;",
        );
        const row = upd.rows[0];
        assert.equal(row.workshop_name, "Hingna Precision Agro Works");
        assert.equal(row.bio, "Specializing in Mahindra & Swaraj transmissions.");
        assert.deepEqual(row.brands, ["Mahindra", "Swaraj"]);
        assert.deepEqual(row.skills, ["Transmission", "Hydraulics"]);
        assert.equal(row.kyc_verified, true, "kyc_verified must remain untouched");
        assert.equal(row.is_verified, true, "is_verified must remain untouched");
        assert.equal(Number(row.rating), 4.8, "rating must remain untouched");
        assert.deepEqual(row.verified_skills, ["Diesel Injection"]);
        assert.deepEqual(row.ai_suggested_skills, ["Hydraulic Valve"]);

        await expectSqlFailure(
          () =>
            t1Client.query(
              "UPDATE public.technician_profiles SET rating = 5.00 WHERE profile_id = $1;",
              [t1Prof],
            ),
          "42501",
          "Direct client UPDATE on protected rating column must still fail 42501",
        );
      },
    );

    await t.test(
      "TEST-15-07D: admin_list_farmers & admin_get_farmer_detail include zero-repair farmers with zero profile_auth_secrets disclosure",
      async () => {
        await expectSqlFailure(
          () => f1Client.query("SELECT public.admin_list_farmers(NULL);"),
          "42501",
          "Farmer cannot call admin_list_farmers",
        );
        await expectSqlFailure(
          () => t1Client.query("SELECT public.admin_get_farmer_detail($1);", [f1Prof]),
          "42501",
          "Technician cannot call admin_get_farmer_detail",
        );

        const listAll = (await adminClient.query("SELECT public.admin_list_farmers(NULL) AS rows;"))
          .rows[0].rows;
        const zeroRepairFarmer = listAll.find((f) => f.id === f2Prof);
        assert.ok(zeroRepairFarmer, "Zero-repair farmer must appear in Admin Farmers Directory");
        assert.equal(zeroRepairFarmer.phone, "+919800770002");
        assert.equal(zeroRepairFarmer.equipment_count, 0);
        assert.equal(zeroRepairFarmer.total_repair_count, 0);

        const listEscaped = (
          await adminClient.query("SELECT public.admin_list_farmers('Test_Farmer') AS rows;")
        ).rows[0].rows;
        assert.equal(
          listEscaped.length,
          1,
          "Escaped underscore search must match only literal underscore farmer",
        );
        assert.equal(listEscaped[0].id, f2Prof);

        const detail = (
          await adminClient.query("SELECT public.admin_get_farmer_detail($1) AS d;", [f1Prof])
        ).rows[0].d;
        assert.equal(detail.farmer.phone, "+919800770001");
        assert.ok(detail.equipment.some((e) => e.id === eqHistory && e.archived_at !== null));
        assert.equal(detail.service_history[0].invoice_reference, "INV-TB-M7T01");
        assert.doesNotMatch(
          JSON.stringify(detail),
          /"auth_user_id"|"demo_code"|"clerk_user_id"|"email"/,
          "Admin detail RPC must never disclose profile_auth_secrets fields",
        );
      },
    );

    await t.test(
      "TEST-15-07E: Admin Catalog Manager RPCs enforce ADR-010 verified citations, package coupling & deletion guards",
      async () => {
        await expectSqlFailure(
          () =>
            adminClient.query(
              "SELECT public.admin_save_preventive_rule(NULL, 'BAD_REF', 'Tractor', NULL, 'Bad Rule', 'Action text here', 250, NULL, 25, NULL, 25, NULL, 'ALL_SEASON', 'ab', TRUE, TRUE, 10);",
            ),
          /^22000 .*INVALID_SOURCE_REFERENCE/,
          "Active/verified rule requires >= 5-char source reference",
        );

        const draftRule = (
          await adminClient.query(`
        SELECT (public.admin_save_preventive_rule(
          NULL, 'M7T_DRAFT_RULE', 'Tractor', NULL, 'Draft Inspection', 'Check radiator hoses',
          500, NULL, 50, NULL, 50, NULL, 'ALL_SEASON', '', FALSE, FALSE, 50
        )).id AS id;
      `)
        ).rows[0].id;

        createdRuleId = (
          await adminClient.query(`
        SELECT (public.admin_save_preventive_rule(
          NULL, 'M7T_ACTIVE_RULE', 'Tractor', NULL, 'Tractor Filter Service', 'Replace primary and secondary fuel filters',
          250, 180, 25, 14, 25, 14, 'ALL_SEASON', 'Mahindra 575 DI Operator Manual Rev 2025', TRUE, TRUE, 10
        )).id AS id;
      `)
        ).rows[0].id;

        createdAdvId = (
          await adminClient.query(`
        SELECT (public.admin_save_vidarbha_advisory(
          NULL, 'M7T_KHARIF_ADV', 'MID_SEASON', 'Tractor', ARRAY['Cotton', 'Soybean'],
          NULL, 'Kharif Wet Field Care', 'Inspect breather & air pre-cleaner daily during monsoon sowing.',
          10, 'PDKV Akola Monsoon Mechanization Advisory', TRUE, TRUE
        )).id AS id;
      `)
        ).rows[0].id;

        createdPkgId = (
          await adminClient.query(
            `
        SELECT (public.admin_save_preventive_package(
          NULL, 'M7T_PKG_FUEL', 'Tractor', $1, ARRAY[$1]::uuid[], 'ALL_SEASON',
          NULL, 'Fuel Filter Care Bundle', '250h fuel filter & strainer service',
          '[{"label":"Fuel filter swap"}]'::jsonb, '[{"item_key":"ff_check","category":"Fuel","label":"Replace fuel filter","is_required":true,"sort_order":1}]'::jsonb,
          '3 hours', TRUE, 10
        )).id AS id;
      `,
            [createdRuleId],
          )
        ).rows[0].id;

        createdTplId = (
          await adminClient.query(`
        SELECT (public.admin_save_checklist_template(
          NULL, 'M7T_CHK_TPL', 'Tractor', 'PREVENTIVE', NULL, 'Tractor Preventive Template',
          '[{"item_key":"ff_check","category":"Fuel","label":"Inspect fuel water separator","is_required":true,"sort_order":1}]'::jsonb,
          'OEM Preventive Schedule Guide', TRUE, TRUE, 10
        )).id AS id;
      `)
        ).rows[0].id;

        await expectSqlFailure(
          () =>
            adminClient.query("SELECT public.admin_delete_catalog_item('RULE', $1);", [
              createdRuleId,
            ]),
          /^P0001 .*CATALOG_ITEM_REFERENCED/,
          "In-use preventive rule cannot be deleted while referenced by package",
        );

        const delDraftRes = (
          await adminClient.query("SELECT public.admin_delete_catalog_item('RULE', $1) AS res;", [
            draftRule,
          ])
        ).rows[0].res;
        assert.equal(delDraftRes.deleted, true, "Unreferenced draft rule deletes cleanly");
      },
    );
  } finally {
    await f1Client?.end().catch(() => {});
    await f2Client?.end().catch(() => {});
    await t1Client?.end().catch(() => {});
    await adminClient?.end().catch(() => {});

    // Clean up test fixtures deterministically while leaving DB clean across Topologies A, B & C2
    await master.query("BEGIN;");
    await master.query("SET LOCAL ROLE postgres;");
    await master.query("SET LOCAL terrabyte.equipment_op = 'governed_teardown';");
    await master.query("SET LOCAL terrabyte.allow_governed_teardown = 'on';");
    if (createdPkgId)
      await master
        .query("DELETE FROM public.preventive_service_packages WHERE id = $1;", [createdPkgId])
        .catch(() => {});
    if (createdTplId)
      await master
        .query("DELETE FROM public.checklist_templates WHERE id = $1;", [createdTplId])
        .catch(() => {});
    if (createdAdvId)
      await master
        .query("DELETE FROM public.vidarbha_crop_advisories WHERE id = $1;", [createdAdvId])
        .catch(() => {});
    if (createdRuleId)
      await master
        .query("DELETE FROM public.preventive_maintenance_rules WHERE id = $1;", [createdRuleId])
        .catch(() => {});
    await master
      .query("DELETE FROM public.service_history WHERE repair_request_id IN ($1, $2);", [
        rrActive,
        rrDone,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.external_maintenance_logs WHERE equipment_id IN ($1, $2, $3);", [
        eqClean,
        eqActive,
        eqHistory,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.preventive_alert_states WHERE equipment_id IN ($1, $2, $3);", [
        eqClean,
        eqActive,
        eqHistory,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.equipment_hour_logs WHERE equipment_id IN ($1, $2, $3);", [
        eqClean,
        eqActive,
        eqHistory,
      ])
      .catch(() => {});
    await master.query("COMMIT;").catch(() => {});

    await master
      .query("DELETE FROM public.notifications WHERE recipient_user_id IN ($1, $2, $3, $4);", [
        f1Prof,
        f2Prof,
        t1Prof,
        adminProf,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.repair_requests WHERE id IN ($1, $2);", [rrActive, rrDone])
      .catch(() => {});

    await master.query("BEGIN;");
    await master.query("SET LOCAL ROLE postgres;");
    await master.query("SET LOCAL terrabyte.equipment_op = 'governed_teardown';");
    await master.query("SET LOCAL terrabyte.allow_governed_teardown = 'on';");
    await master
      .query("DELETE FROM public.equipment WHERE id IN ($1, $2, $3);", [
        eqClean,
        eqActive,
        eqHistory,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.technician_profiles WHERE profile_id = $1;", [t1Prof])
      .catch(() => {});
    await master.query("COMMIT;").catch(() => {});

    await master
      .query("DELETE FROM public.profile_contacts WHERE profile_id IN ($1, $2, $3, $4);", [
        f1Prof,
        f2Prof,
        t1Prof,
        adminProf,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.profile_auth_secrets WHERE profile_id IN ($1, $2, $3, $4);", [
        f1Prof,
        f2Prof,
        t1Prof,
        adminProf,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM public.profiles WHERE id IN ($1, $2, $3, $4);", [
        f1Prof,
        f2Prof,
        t1Prof,
        adminProf,
      ])
      .catch(() => {});
    await master
      .query("DELETE FROM auth.users WHERE id IN ($1, $2, $3, $4);", [
        f1Auth,
        f2Auth,
        t1Auth,
        adminAuth,
      ])
      .catch(() => {});
    await master.query("SELECT pg_advisory_unlock(140001);").catch(() => {});
    await master.end();
  }
});

// -----------------------------------------------------------------------------
// TEST-15-07F: Static Contracts, Trilingual EN/HI/MR Parity & Cleanup
// -----------------------------------------------------------------------------
test("TEST-15-07F: M7 EN/HI/MR Devanagari parity, HourGovernancePanel guard, DemoTag removal & mock cleanup", async () => {
  const { PHASE15_DICTIONARIES } = await import(
    pathToUrl(path.join(ROOT, "src/lib/i18n/phase15.ts"))
  );

  for (const branch of ["equipmentRemoval", "externalMaintenance"]) {
    const enObj = PHASE15_DICTIONARIES.en.phase15[branch];
    const hiObj = PHASE15_DICTIONARIES.hi.phase15[branch];
    const mrObj = PHASE15_DICTIONARIES.mr.phase15[branch];
    assert.ok(enObj && hiObj && mrObj, `Missing phase15.${branch} across EN/HI/MR`);

    const flattenKeys = (obj, prefix = "") =>
      Object.entries(obj).flatMap(([k, v]) =>
        typeof v === "object" && v !== null
          ? flattenKeys(v, `${prefix}${k}.`)
          : [[`${prefix}${k}`, String(v)]],
      );

    const enEntries = flattenKeys(enObj);
    const hiMap = new Map(flattenKeys(hiObj));
    const mrMap = new Map(flattenKeys(mrObj));
    assert.deepEqual(
      enEntries.map(([k]) => k).sort(),
      Array.from(hiMap.keys()).sort(),
      `HI key parity mismatch on ${branch}`,
    );
    assert.deepEqual(
      enEntries.map(([k]) => k).sort(),
      Array.from(mrMap.keys()).sort(),
      `MR key parity mismatch on ${branch}`,
    );

    for (const [k] of enEntries) {
      assert.match(
        hiMap.get(k) || "",
        /[\u0900-\u097F]/,
        `Missing Devanagari script in hi.phase15.${branch}.${k}`,
      );
      assert.match(
        mrMap.get(k) || "",
        /[\u0900-\u097F]/,
        `Missing Devanagari script in mr.phase15.${branch}.${k}`,
      );
    }
  }

  const govSrc = fs.readFileSync(
    path.join(ROOT, "src/components/admin/hour-governance-panel.tsx"),
    "utf8",
  );
  assert.match(
    govSrc,
    /parsedHours\s*===\s*selectedMachine\??\.operating_hours/,
    "HourGovernancePanel must disable identical reading moderation inline",
  );

  const repairPartsSrc = fs.readFileSync(
    path.join(ROOT, "src/components/repair-parts.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    repairPartsSrc,
    /Assistive · Demo engine/,
    "Demo engine badge label must be removed",
  );

  const pickupSrc = fs.readFileSync(
    path.join(ROOT, "src/components/parts-pickup-card.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    pickupSrc,
    /\btb\.repairs\b/,
    "parts-pickup-card must not read tb.repairs mock fallback",
  );

  const partsDeskSrc = fs.readFileSync(path.join(ROOT, "src/routes/admin/parts-desk.tsx"), "utf8");
  assert.doesNotMatch(
    partsDeskSrc,
    /\btb\.repairs\b|\btb\.serviceCentreParts\b/,
    "admin/parts-desk must not read tb.* mock fallbacks",
  );

  const srcFilesToCheck = [
    "src/components/tb.tsx",
    "src/routes/farmer/index.tsx",
    "src/routes/technician/index.tsx",
    "src/routes/admin/index.tsx",
    "src/routes/admin/facilities.tsx",
  ];
  for (const rel of srcFilesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.doesNotMatch(content, /<DemoTag\b/, `${rel} must not render <DemoTag />`);
  }
});

function pathToUrl(filePath) {
  return new URL(`file:///${filePath.replace(/\\/g, "/")}`).href;
}
