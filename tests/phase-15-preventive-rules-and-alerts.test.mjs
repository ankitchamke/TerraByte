import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { PHASE15_DICTIONARIES } from "../src/lib/i18n/phase15.ts";

const { Client } = pg;
const DB_URL =
  process.env.TEST_DATABASE_URL || "postgresql://supabase_admin:postgres@127.0.0.1:54332/postgres";
const ROOT = process.cwd();

let dbAvailable = false;
let probeClient;
try {
  probeClient = new Client({ connectionString: DB_URL, connectionTimeoutMillis: 2000 });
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
    await client.query(
      `SET ROLE ${role === "anon" ? "anon" : role === "service_role" ? "service_role" : "authenticated"};`,
    );
  } else {
    await client.query(`SELECT set_config('request.jwt.claim.sub', '', false);`);
    await client.query(`SELECT set_config('request.jwt.claim.role', '', false);`);
    await client.query(`SET ROLE ${role === "service_role" ? "service_role" : "anon"};`);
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
      `${message || "Error code mismatch"} - got ${caught.code}: ${caught.message}`,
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

// =============================================================================
// TEST-15-02H: Offline Static i18n, Service & Farmer UI Contract Verification
// =============================================================================
test("TEST-15-02H: M2 trilingual EN/HI/MR key parity, Devanagari validation & Farmer UI clean empty states", () => {
  const requiredNamespaces = [
    "maintenanceProfile",
    "preventiveAlerts",
    "vidarbhaAdvisories",
    "externalMaintenance",
  ];

  const devanagariPattern = /[\u0900-\u097F]/;

  for (const ns of requiredNamespaces) {
    const enObj = PHASE15_DICTIONARIES.en.phase15[ns];
    const hiObj = PHASE15_DICTIONARIES.hi.phase15[ns];
    const mrObj = PHASE15_DICTIONARIES.mr.phase15[ns];

    assert.ok(enObj, `en.phase15 must define ${ns}`);
    assert.ok(hiObj, `hi.phase15 must define ${ns}`);
    assert.ok(mrObj, `mr.phase15 must define ${ns}`);

    const enLeaves = getLeafEntries(enObj, ns);
    const hiLeaves = getLeafEntries(hiObj, ns);
    const mrLeaves = getLeafEntries(mrObj, ns);

    assert.deepEqual(
      hiLeaves.map(([k]) => k).sort(),
      enLeaves.map(([k]) => k).sort(),
      `Hindi M2 namespace ${ns} must match English keys 1:1`,
    );
    assert.deepEqual(
      mrLeaves.map(([k]) => k).sort(),
      enLeaves.map(([k]) => k).sort(),
      `Marathi M2 namespace ${ns} must match English keys 1:1`,
    );

    for (const [k, v] of hiLeaves) {
      assert.equal(typeof v, "string", `hi.${k} must be string`);
      assert.match(v, devanagariPattern, `hi.${k} must contain Devanagari characters`);
    }
    for (const [k, v] of mrLeaves) {
      assert.equal(typeof v, "string", `mr.${k} must be string`);
      assert.match(v, devanagariPattern, `mr.${k} must contain Devanagari characters`);
    }
  }

  // Static service & UI contract checks (M2-D1 Option 1A, M2-D2 'TRACKING' exclusion, M3 boundary)
  const pmServiceSrc = fs.readFileSync(
    path.join(ROOT, "src/lib/services/preventive-maintenance.ts"),
    "utf8",
  );
  const equipServiceSrc = fs.readFileSync(path.join(ROOT, "src/lib/services/equipment.ts"), "utf8");
  const eqDetailSrc = fs.readFileSync(
    path.join(ROOT, "src/routes/farmer/equipment/$id.tsx"),
    "utf8",
  );
  const eqListSrc = fs.readFileSync(
    path.join(ROOT, "src/routes/farmer/equipment/index.tsx"),
    "utf8",
  );
  const farmerHomeSrc = fs.readFileSync(path.join(ROOT, "src/routes/farmer/index.tsx"), "utf8");

  assert.match(pmServiceSrc, /export function resolveMaintenanceProfileClient\(/);
  assert.match(
    pmServiceSrc,
    /["']DUE_SOON["'],\s*["']DUE["'],\s*["']OVERDUE["'],\s*["']SNOOZED["']/,
  );
  assert.doesNotMatch(
    pmServiceSrc,
    /in\(\s*["']status["'],\s*\[[^\]]*["']TRACKING["']/,
    "Client alert queries must strictly exclude internal TRACKING state",
  );
  assert.match(pmServiceSrc, /\.rpc\(\s*["']snooze_preventive_alert["']/);
  assert.match(pmServiceSrc, /\.rpc\(\s*["']record_external_maintenance["']/);
  assert.match(pmServiceSrc, /\.rpc\(\s*["']get_equipment_vidarbha_advisories["']/);
  assert.match(
    equipServiceSrc,
    /export const MAINTENANCE_PROFILES\s*=\s*\[\s*["']AUTO["'],\s*["']THRESHER["']\s*\]/,
  );

  // UI must handle dormant/unseeded M2 rules cleanly without M3 booking leakage
  assert.match(eqDetailSrc, /phase15\.preventiveAlerts\.dormantNotice/);
  assert.match(eqDetailSrc, /phase15\.vidarbhaAdvisories\.dormantNotice/);
  assert.match(eqDetailSrc, /phase15\.externalMaintenance\.unverifiedBadge/);
  assert.match(eqDetailSrc, /HISTORICAL_CONFLICT_RETAINED/);
  assert.match(eqListSrc, /getFleetDueAlertCounts/);
  assert.match(farmerHomeSrc, /getFleetDueAlertCounts/);

  for (const uiSrc of [eqDetailSrc, eqListSrc, farmerHomeSrc]) {
    assert.doesNotMatch(
      uiSrc,
      /preventive_service_packages|request_type|PREVENTIVE_SERVICE_BOOKING/,
      "M2 UI must not leak M3 Preventive Service Packages or 1-click booking",
    );
  }
});

// =============================================================================
// TEST-15-02A..02G: Live PG17 Preventive Maintenance & Vidarbha Calendar Suite
// =============================================================================
test(
  "Phase 15 M2 Live PostgreSQL Suite (TEST-15-02): Preventive Intelligence, Thresher Isolation, Carryover, Chronology & Vidarbha Advisories",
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

    t.after(async () => {
      for (const c of openClients) {
        try {
          await c.end();
        } catch {}
      }
      try {
        await master.query(
          `SET LOCAL ROLE postgres;
           SET terrabyte.equipment_op = 'governed_teardown';
           SET terrabyte.allow_governed_teardown = 'on';
           DELETE FROM public.preventive_alert_states;
           DELETE FROM public.external_maintenance_logs;
           DELETE FROM public.preventive_maintenance_rules WHERE rule_code LIKE 'T1502-%';
           DELETE FROM public.vidarbha_crop_advisories WHERE advisory_code LIKE 'T1502-%';
          `,
        );
      } catch {}
      try {
        await master.query("SELECT pg_advisory_unlock(140001);");
      } catch {}
      try {
        await master.end();
      } catch {}
    });

    // Clean transactional tables before test run (rules & advisories NOT touched until after 15-02A check)
    await master.query(`
      TRUNCATE TABLE
        public.preventive_alert_states,
        public.external_maintenance_logs,
        public.equipment_hour_logs,
        public.equipment_hour_corrections,
        public.notifications,
        public.technician_reviews,
        public.service_history,
        public.repair_timeline,
        public.repair_notes,
        public.repair_assignment_history,
        public.repair_dispatch_locations,
        public.repair_messages,
        public.quote_items,
        public.quotes,
        public.facility_bay_reservations,
        public.repair_requests,
        public.facility_memberships,
        public.repair_facilities,
        public.equipment,
        public.technician_profiles,
        public.profile_contacts,
        public.profile_auth_secrets,
        public.profiles,
        auth.users
      CASCADE;
    `);
    await master.query("ALTER SEQUENCE public.drop_off_receipt_seq RESTART WITH 1;");

    async function seedPersona({
      authId,
      profileId,
      email,
      role,
      name,
      phone,
      village = "Wardha",
      demoCode = null,
    }) {
      const uRes = await master.query(
        `INSERT INTO auth.users (id, email)
         VALUES (COALESCE($1::uuid, gen_random_uuid()), $2)
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email
         RETURNING id;`,
        [authId || null, email],
      );
      const uid = uRes.rows[0].id;
      const pRes = await master.query(
        `INSERT INTO public.profiles (id, auth_user_id, role, full_name, phone, village, email, demo_code)
         VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3::public.user_role, $4, $5, $6, $7, $8)
         RETURNING id;`,
        [profileId || null, uid, role, name, phone, village, email, demoCode],
      );
      const pid = pRes.rows[0].id;
      await master.query(
        `INSERT INTO public.profile_contacts (profile_id, phone, village)
         VALUES ($1, $2, $3)
         ON CONFLICT (profile_id) DO NOTHING;`,
        [pid, phone, village],
      );
      await master.query(
        `INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email, demo_code)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (profile_id) DO NOTHING;`,
        [pid, uid, email, demoCode],
      );
      return { authId: uid, profileId: pid, email, role, name };
    }

    // Seed core test actors
    const farmerA = await seedPersona({
      email: "m2.farmer.a@test.demo",
      role: "farmer",
      name: "M2 Farmer A",
      phone: "+919820001001",
    });
    const farmerB = await seedPersona({
      email: "m2.farmer.b@test.demo",
      role: "farmer",
      name: "M2 Farmer B",
      phone: "+919820001002",
    });
    const tech1 = await seedPersona({
      email: "m2.tech.1@test.demo",
      role: "technician",
      name: "M2 Tech 1",
      phone: "+919820001003",
    });
    const admin1 = await seedPersona({
      email: "m2.admin.1@test.demo",
      role: "admin",
      name: "M2 Admin 1",
      phone: "+919820001004",
    });
    await master.query(
      `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone)
       VALUES ($1, 'Wardha Agri Service', TRUE, TRUE, '+919820001003');`,
      [tech1.profileId],
    );

    const farmerAClient = await trackClient(farmerA.authId);
    const farmerBClient = await trackClient(farmerB.authId);
    const techClient = await trackClient(tech1.authId);
    const adminClient = await trackClient(admin1.authId);
    const srClient = await trackClient(null, "service_role");
    const anonClient = await trackClient(null, "anon");

    // -------------------------------------------------------------------------
    // TEST-15-02A: M2-D1 Option 1A (0 pre-seeded rules/advisories + CHECK guards)
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02A: M2-D1 Option 1A enforces 0 pre-seeded rules/advisories & CHECKs reject unverified activation",
      async () => {
        const ruleCnt = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.preventive_maintenance_rules;",
          )
        ).rows[0].cnt;
        const advCnt = (
          await master.query("SELECT count(*)::int AS cnt FROM public.vidarbha_crop_advisories;")
        ).rows[0].cnt;
        assert.equal(ruleCnt, 0, "preventive_maintenance_rules must ship with 0 pre-seeded rows");
        assert.equal(advCnt, 0, "vidarbha_crop_advisories must ship with 0 pre-seeded rows");

        // Unverified rule with is_active = TRUE rejected 23514
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.preventive_maintenance_rules (
                 rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
                 interval_hours, due_soon_hours, overdue_grace_hours, source_reference, source_verified, is_active
               ) VALUES (
                 'T1502-BAD-RULE', 'Tractor', 'pm.bad', 'Unverified Rule', 'Action',
                 250, 25, 25, 'Unverified Source', FALSE, TRUE
               );`,
            ),
          "23514",
          "Unverified active preventive rule must be rejected by chk_rule_verified_before_activation",
        );

        // Unvalidated advisory with is_active = TRUE rejected 23514
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.vidarbha_crop_advisories (
                 advisory_code, season_window, start_month, end_month, maintenance_profile,
                 i18n_key, title_en, summary_en, agronomic_reference, agronomic_validated, is_active
               ) VALUES (
                 'T1502-BAD-ADV', 'PRE_KHARIF', 5, 6, 'Tractor',
                 'adv.bad', 'Unvalidated Advisory', 'Summary', 'Unvalidated', FALSE, TRUE
               );`,
            ),
          "23514",
          "Unvalidated active Vidarbha advisory must be rejected by chk_advisory_validated_before_activation",
        );

        // Unpaired threshold rejected 23514
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.preventive_maintenance_rules (
                 rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
                 interval_hours, due_soon_hours, overdue_grace_hours, source_reference, source_verified, is_active
               ) VALUES (
                 'T1502-UNPAIRED', 'Tractor', 'pm.unpaired', 'Unpaired Rule', 'Action',
                 250, NULL, 25, 'Source', FALSE, FALSE
               );`,
            ),
          "23514",
          "Unpaired hour thresholds must fail chk_hour_thresholds_paired",
        );
      },
    );

    // Seed verified test fixtures (strictly prefixed T1502- and cleaned in t.after)
    const tractorRuleRes = await master.query(
      `INSERT INTO public.preventive_maintenance_rules (
         rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
         interval_hours, due_soon_hours, overdue_grace_hours,
         max_days_fallback, due_soon_days, overdue_grace_days,
         source_reference, source_verified, is_active, sort_order
       ) VALUES (
         'T1502-TRAC-250', 'Tractor', 'pm.t1502.trac250', '250h Engine Oil & Filter', 'Drain oil and fit OEM spin-on filter',
         250, 25, 25, 365, 30, 30,
         'Test Fixture Tractor 250h', TRUE, TRUE, 1
       ) RETURNING id;`,
    );
    const tractorRuleId = tractorRuleRes.rows[0].id;

    const harvRuleRes = await master.query(
      `INSERT INTO public.preventive_maintenance_rules (
         rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
         interval_hours, due_soon_hours, overdue_grace_hours,
         source_reference, source_verified, is_active, sort_order
       ) VALUES (
         'T1502-HARV-200', 'Harvester', 'pm.t1502.harv200', 'Combine Knife & Feeder Service', 'Inspect cutter knives and feeder chains',
         200, 20, 20,
         'Test Fixture Harvester 200h', TRUE, TRUE, 2
       ) RETURNING id;`,
    );
    const harvRuleId = harvRuleRes.rows[0].id;

    const thresherRuleRes = await master.query(
      `INSERT INTO public.preventive_maintenance_rules (
         rule_code, maintenance_profile, i18n_key, title_en, action_summary_en,
         interval_hours, due_soon_hours, overdue_grace_hours,
         source_reference, source_verified, is_active, sort_order
       ) VALUES (
         'T1502-THRS-100', 'Thresher', 'pm.t1502.thrs100', 'Thresher Drum & Bearing Service', 'Grease cylinder bearings and check concave clearance',
         100, 10, 10,
         'Test Fixture Thresher 100h', TRUE, TRUE, 3
       ) RETURNING id;`,
    );
    const thresherRuleId = thresherRuleRes.rows[0].id;

    // Seed validated test Vidarbha advisories
    await master.query(
      `INSERT INTO public.vidarbha_crop_advisories (
         advisory_code, season_window, start_month, end_month, core_peak_month,
         maintenance_profile, applicable_crops, i18n_key, title_en, summary_en,
         agronomic_reference, agronomic_validated, is_active, priority
       ) VALUES
         ('T1502-ADV-PK', 'PRE_KHARIF', 5, 6, NULL, 'Tractor', ARRAY['COTTON'],
          'adv.t1502.pk', 'Pre-Kharif Cotton Hitch Inspection', 'Verify three-point linkage and hydraulic lift before sowing',
          'PDKV Test', TRUE, TRUE, 1),
         ('T1502-ADV-MS', 'MID_SEASON', 7, 9, 8, 'Tractor', ARRAY['Cotton', 'Soybean'],
          'adv.t1502.ms', 'Peak Monsoon Air Cleaner Check', 'Inspect wet air cleaner bath in August monsoon rains',
          'PDKV Test', TRUE, TRUE, 1),
         ('T1502-ADV-HR', 'HARVEST_PRE_RABI', 10, 11, NULL, 'Tractor', ARRAY['ALL'],
          'adv.t1502.hr', 'Pre-Rabi Radiator Descaling', 'Flush radiator cooling core before rabi tillage',
          'PDKV Test', TRUE, TRUE, 2),
         ('T1502-ADV-WG', 'PRE_KHARIF', 5, 6, NULL, 'Tractor', ARRAY['WHEAT_GRAM'],
          'adv.t1502.wg', 'Wheat Implement Grease Check', 'Seed-drill furrow opener lubrication',
          'PDKV Test', TRUE, TRUE, 3);`,
    );

    // -------------------------------------------------------------------------
    // TEST-15-02B: M2-D4 Thresher Isolation (equipment_type enum unchanged)
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02B: M2-D4 isolates THRESHER rules from Harvester without altering equipment_type PG enum",
      async () => {
        const enumVals = (
          await master.query(
            `SELECT e.enumlabel
             FROM pg_catalog.pg_enum e
             JOIN pg_catalog.pg_type ty ON ty.oid = e.enumtypid
             JOIN pg_catalog.pg_namespace n ON n.oid = ty.typnamespace
             WHERE n.nspname = 'public' AND ty.typname = 'equipment_type'
             ORDER BY e.enumsortorder;`,
          )
        ).rows.map((r) => r.enumlabel);
        assert.deepEqual(
          enumVals,
          ["Tractor", "Harvester", "Power Tiller", "Pump", "Sprayer"],
          "equipment_type enum must preserve exact 5 M1 labels",
        );

        const resolvedAuto = (
          await master.query(
            "SELECT public.resolve_maintenance_profile('Harvester'::public.equipment_type, 'AUTO') AS p;",
          )
        ).rows[0].p;
        const resolvedThr = (
          await master.query(
            "SELECT public.resolve_maintenance_profile('Harvester'::public.equipment_type, 'THRESHER') AS p;",
          )
        ).rows[0].p;
        assert.equal(resolvedAuto, "Harvester");
        assert.equal(resolvedThr, "Thresher");

        const eqThrRes = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, maintenance_profile)
           VALUES ($1, 'Harvester', 'Vishwakarma', 'Turbo Thresher', 2023, 'T1502-THR-01', 500, 'AUTO')
           RETURNING id;`,
          [farmerA.profileId],
        );
        const eqThrId = eqThrRes.rows[0].id;

        // Farmer updates maintenance_profile to THRESHER using column-scoped authenticated UPDATE
        await farmerAClient.query(
          "UPDATE public.equipment SET maintenance_profile = 'THRESHER', updated_at = NOW() WHERE id = $1;",
          [eqThrId],
        );

        // Advance +210h (500 -> 710): surpasses both 100h Thresher AND 200h Harvester intervals
        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 710, NULL, 'Seasonal threshing');",
          [eqThrId],
        );
        await farmerAClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eqThrId,
        ]);

        const alertsThr = (
          await farmerAClient.query(
            `SELECT rule_id, status FROM public.preventive_alert_states WHERE equipment_id = $1;`,
            [eqThrId],
          )
        ).rows;
        assert.equal(alertsThr.length, 1, "Thresher machine must receive strictly 1 alert");
        assert.equal(alertsThr[0].rule_id, thresherRuleId, "Must match Thresher rule");
        assert.ok(
          alertsThr.every((a) => a.rule_id !== harvRuleId),
          "Thresher profile must NEVER inherit Harvester rules",
        );

        // Combine Harvester (AUTO) receives Harvester rule and zero Thresher rules
        const eqHarvRes = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, maintenance_profile)
           VALUES ($1, 'Harvester', 'John Deere', 'W70', 2022, 'T1502-HV-01', 300, 'AUTO')
           RETURNING id;`,
          [farmerA.profileId],
        );
        const eqHarvId = eqHarvRes.rows[0].id;
        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 520, NULL, 'Combine harvesting');",
          [eqHarvId],
        );
        await farmerAClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eqHarvId,
        ]);
        const alertsHarv = (
          await farmerAClient.query(
            "SELECT rule_id, status FROM public.preventive_alert_states WHERE equipment_id = $1;",
            [eqHarvId],
          )
        ).rows;
        assert.equal(alertsHarv.length, 1);
        assert.equal(alertsHarv[0].rule_id, harvRuleId);
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-02C: M2-D5 Conservative Baseline, Progression, Dedup & Snooze
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02C: M2-D5 prevents Day-1 OVERDUE floods, deduplicates severity notifications & enforces non-destructive snooze",
      async () => {
        const eqD5Res = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
           VALUES ($1, 'Tractor', 'Mahindra', '575 DI', 2021, 'T1502-D5-01', 1240, 1240)
           RETURNING id;`,
          [farmerA.profileId],
        );
        const eqD5Id = eqD5Res.rows[0].id;

        const eval0 = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(
          eval0.active_alerts,
          0,
          "Day-1 high-hour machine must produce 0 OVERDUE floods",
        );
        assert.equal(eval0.notifications_sent, 0);

        // Log +225h -> DUE_SOON
        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 1465, NULL, 'Sowing');",
          [eqD5Id],
        );
        const evalSoon = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalSoon.active_alerts, 1);
        assert.equal(evalSoon.notifications_sent, 1);

        // Re-evaluate without change -> 0 duplicate notifications
        const evalDedup = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalDedup.notifications_sent, 0, "Repeated eval must not duplicate alerts");

        // Escalate to DUE (1490) and OVERDUE (1515)
        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 1490, NULL, 'Spraying');",
          [eqD5Id],
        );
        const evalDue = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalDue.notifications_sent, 1);

        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 1515, NULL, 'Ploughing');",
          [eqD5Id],
        );
        const evalOverdue = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalOverdue.notifications_sent, 1);

        const alertRow = (
          await farmerAClient.query(
            "SELECT id, status FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eqD5Id, tractorRuleId],
          )
        ).rows[0];
        assert.equal(alertRow.status, "OVERDUE");

        const eqStatus = (
          await master.query("SELECT status FROM public.equipment WHERE id = $1;", [eqD5Id])
        ).rows[0].status;
        assert.equal(
          eqStatus,
          "Operational",
          "Preventive OVERDUE must NOT mutate equipment.status",
        );

        // Snooze bounds enforcement (0 and 31 rejected with 22000; 7 succeeds)
        await expectSqlFailure(
          () =>
            farmerAClient.query("SELECT public.snooze_preventive_alert($1, 0, NULL);", [
              alertRow.id,
            ]),
          "22000",
          "Snooze 0 days must fail 22000",
        );
        await expectSqlFailure(
          () =>
            farmerAClient.query("SELECT public.snooze_preventive_alert($1, 31, NULL);", [
              alertRow.id,
            ]),
          "22000",
          "Snooze > 30 days must fail 22000",
        );

        const snoozeRes = (
          await farmerAClient.query(
            "SELECT public.snooze_preventive_alert($1, 7, 'Waiting for harvest end') AS res;",
            [alertRow.id],
          )
        ).rows[0].res;
        assert.equal(snoozeRes.status, "SNOOZED");

        const evalSnoozed = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalSnoozed.notifications_sent, 0, "Active snooze holds silently");

        // Force expiry and re-evaluate -> clears snooze metadata and notifies <= 1
        await master.query(
          "UPDATE public.preventive_alert_states SET snoozed_until = NOW() - INTERVAL '5 minutes' WHERE id = $1;",
          [alertRow.id],
        );
        const evalExpired = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalExpired.snoozed_resumed, 1);
        assert.equal(evalExpired.notifications_sent, 1);

        const evalPostExpired = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqD5Id],
          )
        ).rows[0].res;
        assert.equal(evalPostExpired.notifications_sent, 0);

        const resumedState = (
          await farmerAClient.query(
            "SELECT status, snoozed_until, snooze_note FROM public.preventive_alert_states WHERE id = $1;",
            [alertRow.id],
          )
        ).rows[0];
        assert.equal(resumedState.status, "OVERDUE");
        assert.equal(resumedState.snoozed_until, null);
        assert.equal(resumedState.snooze_note, null);
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-02D: M2-D2 Option 2A Sub-Threshold 'METER_REPLACEMENT' Carryover
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02D: M2-D2 Option 2A snapshots sub-threshold earned hours as TRACKING across METER_REPLACEMENT",
      async () => {
        const eqMrRes = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
           VALUES ($1, 'Tractor', 'Swaraj', '744 FE', 2022, 'T1502-MR-01', 1250, 1250)
           RETURNING id;`,
          [farmerA.profileId],
        );
        const eqMrId = eqMrRes.rows[0].id;

        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 1450, NULL, '200h sub-threshold operation');",
          [eqMrId],
        );
        await farmerAClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eqMrId,
        ]);

        const preSwapAlerts = (
          await farmerAClient.query(
            "SELECT id FROM public.preventive_alert_states WHERE equipment_id = $1;",
            [eqMrId],
          )
        ).rows;
        assert.equal(preSwapAlerts.length, 0, "Sub-threshold machine starts with 0 alert rows");

        // Admin executes METER_REPLACEMENT resetting baseline_hours to 0
        await adminClient.query(
          `SELECT public.admin_moderate_equipment_hours($1, 0, 'METER_REPLACEMENT', 'Replaced damaged tachometer unit safely', 'JOB-T1502-MR');`,
          [eqMrId],
        );

        const postSwapAlert = (
          await master.query(
            "SELECT status, carried_elapsed_hours, cycle_anchor_hours FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eqMrId, tractorRuleId],
          )
        ).rows[0];
        assert.ok(
          postSwapAlert,
          "TRACKING row must be snapshotted before baseline_hours overwrite",
        );
        assert.equal(postSwapAlert.status, "TRACKING");
        assert.equal(postSwapAlert.carried_elapsed_hours, 200);
        assert.equal(postSwapAlert.cycle_anchor_hours, 0);

        // Log +10h -> 210h total (< 225h DUE_SOON) -> remains TRACKING cleanly
        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 10, NULL, 'New meter +10h');",
          [eqMrId],
        );
        const eval10 = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqMrId],
          )
        ).rows[0].res;
        assert.equal(eval10.active_alerts, 0);
        assert.equal(eval10.notifications_sent, 0);

        // Log +15h -> 25h on new meter -> 200 + 25 = 225h -> promotes to DUE_SOON!
        await farmerAClient.query(
          "SELECT public.record_equipment_hours($1, 25, NULL, 'New meter +25h');",
          [eqMrId],
        );
        const eval25 = (
          await farmerAClient.query(
            "SELECT public.evaluate_equipment_maintenance_alerts($1) AS res;",
            [eqMrId],
          )
        ).rows[0].res;
        assert.equal(eval25.active_alerts, 1);
        assert.equal(eval25.notifications_sent, 1);

        const promoted = (
          await farmerAClient.query(
            "SELECT status, carried_elapsed_hours FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eqMrId, tractorRuleId],
          )
        ).rows[0];
        assert.equal(promoted.status, "DUE_SOON");
        assert.equal(promoted.carried_elapsed_hours, 200);
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-02E: record_external_maintenance() Chronology & Append-Only DAC
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02E: record_external_maintenance() handles same-day sync, back-dated conflict retention & immutable append-only DAC guards",
      async () => {
        const eqExtRes = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
           VALUES ($1, 'Tractor', 'John Deere', '5050D', 2022, 'T1502-EXT-01', 500, 500)
           RETURNING id;`,
          [farmerA.profileId],
        );
        const eqExtId = eqExtRes.rows[0].id;

        // Same-day lower meter rejected P0001
        await expectSqlFailure(
          () =>
            farmerAClient.query(
              "SELECT public.record_external_maintenance($1, CURRENT_DATE, 480, 'Same-day typo below meter', NULL, NULL);",
              [eqExtId],
            ),
          "P0001",
          "Same-day meter < operating_hours must require admin correction flow",
        );

        // Pre-manufacture date (< make_date(2022,1,1)) rejected 22000
        await expectSqlFailure(
          () =>
            farmerAClient.query(
              "SELECT public.record_external_maintenance($1, DATE '2020-05-01', 100, 'Too early date entry', NULL, NULL);",
              [eqExtId],
            ),
          "22000",
          "Pre-manufacture service_date must be rejected with 22000",
        );

        // Same-day higher meter advances meter, sets RESOLVED_EXTERNAL & avoids service_history
        const shCountBefore = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.service_history WHERE equipment_id = $1;",
            [eqExtId],
          )
        ).rows[0].cnt;

        const sameDayRes = (
          await farmerAClient.query(
            `SELECT public.record_external_maintenance(
               $1, CURRENT_DATE, 520, 'External dealer 500h oil and filter service', $2, 'Patidar Diesel Works'
             ) AS res;`,
            [eqExtId, tractorRuleId],
          )
        ).rows[0].res;
        assert.equal(sameDayRes.meter_sync_status, "ADVANCED_CURRENT_METER");
        assert.equal(sameDayRes.rule_reset, true);
        assert.equal(sameDayRes.verification_status, "FARMER_REPORTED_UNVERIFIED");

        const shCountAfter = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.service_history WHERE equipment_id = $1;",
            [eqExtId],
          )
        ).rows[0].cnt;
        assert.equal(
          shCountAfter,
          shCountBefore,
          "External logs must NEVER write to verified service_history",
        );

        // Back-dated entry (< CURRENT_DATE, >= make_date(2022,1,1)) with meter > 520 retained cleanly without mutating operating_hours
        const backdatedRes = (
          await farmerAClient.query(
            `SELECT public.record_external_maintenance(
               $1, DATE '2024-06-15', 600, 'Historical pre-registration dealer bill', $2, 'Old Garage'
             ) AS res;`,
            [eqExtId, tractorRuleId],
          )
        ).rows[0].res;
        assert.equal(backdatedRes.meter_sync_status, "HISTORICAL_CONFLICT_RETAINED");
        assert.equal(backdatedRes.meter_sync_skipped_historical, true);
        assert.equal(backdatedRes.rule_reset, false);

        const eqHoursPost = (
          await master.query("SELECT operating_hours FROM public.equipment WHERE id = $1;", [
            eqExtId,
          ])
        ).rows[0].operating_hours;
        assert.equal(eqHoursPost, 520, "Back-dated conflict log must NOT alter current meter");

        // Append-only triggers & DAC block client/service_role writes on all 4 M2 tables
        for (const tbl of [
          "preventive_maintenance_rules",
          "vidarbha_crop_advisories",
          "external_maintenance_logs",
          "preventive_alert_states",
        ]) {
          await expectSqlFailure(
            () => farmerAClient.query(`DELETE FROM public.${tbl};`),
            "42501",
            `authenticated DELETE on public.${tbl} must fail 42501`,
          );
          await expectSqlFailure(
            () => srClient.query(`DELETE FROM public.${tbl};`),
            "42501",
            `service_role DELETE on public.${tbl} must fail 42501`,
          );
          await expectSqlFailure(
            () => anonClient.query(`SELECT 1 FROM public.${tbl};`),
            "42501",
            `anon SELECT on public.${tbl} must fail 42501`,
          );
        }

        // Direct UPDATE on external_maintenance_logs fails 42501 even as owner postgres without teardown GUC
        await expectSqlFailure(
          async () => {
            await master.query("BEGIN;");
            try {
              await master.query("SET LOCAL ROLE postgres;");
              await master.query(
                "UPDATE public.external_maintenance_logs SET work_summary = 'Tampered' WHERE id = $1;",
                [sameDayRes.log_id],
              );
              await master.query("COMMIT;");
            } catch (err) {
              await master.query("ROLLBACK;");
              throw err;
            }
          },
          "42501",
          "Immutability trigger must reject direct UPDATE on external_maintenance_logs",
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-02F: get_equipment_vidarbha_advisories() Seasons & Case-Insensitive Crop Filter
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02F: get_equipment_vidarbha_advisories() filters May-Nov Vidarbha windows, August peak & primary_crop",
      async () => {
        const eqCotId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, primary_crop)
             VALUES ($1, 'Tractor', 'Kubota', 'MU4501', 2023, 'T1502-ADV-COT', 100, 'COTTON')
             RETURNING id;`,
            [farmerA.profileId],
          )
        ).rows[0].id;

        const eqSoyId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, primary_crop)
             VALUES ($1, 'Tractor', 'Kubota', 'MU4501', 2023, 'T1502-ADV-SOY', 100, 'SOYBEAN')
             RETURNING id;`,
            [farmerA.profileId],
          )
        ).rows[0].id;

        const eqNullCropId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, primary_crop)
             VALUES ($1, 'Tractor', 'Kubota', 'MU4501', 2023, 'T1502-ADV-NULL', 100, NULL)
             RETURNING id;`,
            [farmerA.profileId],
          )
        ).rows[0].id;

        // May PRE_KHARIF for COTTON: sees T1502-ADV-PK, excludes WHEAT_GRAM
        const mayCot = (
          await farmerAClient.query(
            "SELECT advisory_code FROM public.get_equipment_vidarbha_advisories($1, DATE '2026-05-15');",
            [eqCotId],
          )
        ).rows.map((r) => r.advisory_code);
        assert.deepEqual(mayCot, ["T1502-ADV-PK"]);

        // May PRE_KHARIF for NULL primary_crop: sees both T1502-ADV-PK and T1502-ADV-WG
        const mayNull = (
          await farmerAClient.query(
            "SELECT advisory_code FROM public.get_equipment_vidarbha_advisories($1, DATE '2026-05-15');",
            [eqNullCropId],
          )
        ).rows.map((r) => r.advisory_code);
        assert.deepEqual(mayNull, ["T1502-ADV-PK", "T1502-ADV-WG"]);

        // August MID_SEASON for SOYBEAN: case-insensitively matches {'Cotton','Soybean'} + peak month 8
        const augSoy = (
          await farmerAClient.query(
            "SELECT advisory_code, core_peak_month FROM public.get_equipment_vidarbha_advisories($1, DATE '2026-08-15');",
            [eqSoyId],
          )
        ).rows;
        assert.equal(augSoy.length, 1);
        assert.equal(augSoy[0].advisory_code, "T1502-ADV-MS");
        assert.equal(augSoy[0].core_peak_month, 8);

        // October HARVEST_PRE_RABI: matches ALL
        const octCot = (
          await farmerAClient.query(
            "SELECT advisory_code FROM public.get_equipment_vidarbha_advisories($1, DATE '2026-10-15');",
            [eqCotId],
          )
        ).rows.map((r) => r.advisory_code);
        assert.deepEqual(octCot, ["T1502-ADV-HR"]);

        // Off-season Jan-Apr returns 0 rows
        const febCot = (
          await farmerAClient.query(
            "SELECT advisory_code FROM public.get_equipment_vidarbha_advisories($1, DATE '2026-02-15');",
            [eqCotId],
          )
        ).rows;
        assert.equal(febCot.length, 0);
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-02G: M2-D3 Breakdown Non-Reset, Cross-Farmer Isolation & Teardown
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-02G: M2-D3 leaves BREAKDOWN alerts open, blocks cross-farmer access & tears down clean under delete_user_account/reset_demo_data",
      async () => {
        // Fresh Farmer C with one OVERDUE tractor
        const farmerC = await seedPersona({
          email: "m2.farmer.c@test.demo",
          role: "farmer",
          name: "M2 Farmer C",
          phone: "+919820001009",
        });
        const farmerCClient = await trackClient(farmerC.authId);
        const eqCId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Sonalika', 'DI 50', 2022, 'T1502-C-01', 100, 100)
             RETURNING id;`,
            [farmerC.profileId],
          )
        ).rows[0].id;

        await farmerCClient.query(
          "SELECT public.record_equipment_hours($1, 380, NULL, 'Run +280h');",
          [eqCId],
        );
        await farmerCClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eqCId,
        ]);

        const cAlert = (
          await farmerCClient.query(
            "SELECT id, status FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eqCId, tractorRuleId],
          )
        ).rows[0];
        assert.equal(cAlert.status, "OVERDUE");

        // Cross-farmer isolation: Farmer B cannot read, snooze, log external, evaluate, or query advisories on Farmer C's machine
        const bSelectAlerts = (
          await farmerBClient.query(
            "SELECT id FROM public.preventive_alert_states WHERE equipment_id = $1;",
            [eqCId],
          )
        ).rows;
        assert.equal(bSelectAlerts.length, 0, "Farmer B must NOT see Farmer C alerts via RLS");

        await expectSqlFailure(
          () =>
            farmerBClient.query("SELECT public.snooze_preventive_alert($1, 7, NULL);", [cAlert.id]),
          "42501",
          "Farmer B must NOT snooze Farmer C alert",
        );
        await expectSqlFailure(
          () =>
            farmerBClient.query(
              "SELECT public.record_external_maintenance($1, CURRENT_DATE, 390, 'Unauthorized log attempt', NULL, NULL);",
              [eqCId],
            ),
          "42501",
          "Farmer B must NOT record external service for Farmer C",
        );
        await expectSqlFailure(
          () =>
            farmerBClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
              eqCId,
            ]),
          "42501",
          "Farmer B must NOT evaluate Farmer C alerts",
        );
        await expectSqlFailure(
          () =>
            farmerBClient.query(
              "SELECT * FROM public.get_equipment_vidarbha_advisories($1, DATE '2026-08-15');",
              [eqCId],
            ),
          "42501",
          "Farmer B must NOT read Farmer C advisories",
        );

        // Hard-delete path (clean farmer with M2 alerts + external logs)
        const delHardRes = (
          await farmerCClient.query("SELECT public.delete_user_account() AS res;")
        ).rows[0].res;
        assert.equal(delHardRes.success, true);
        assert.equal(delHardRes.anonymized, false);

        // Anonymization path: seed breakdown repair + service_history on Farmer D and verify BREAKDOWN non-reset + anonymize M2 cleanup
        const farmerD = await seedPersona({
          email: "m2.farmer.d@test.demo",
          role: "farmer",
          name: "M2 Farmer D",
          phone: "+919820001010",
        });
        const farmerDClient = await trackClient(farmerD.authId);
        const eqDId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Eicher', '380', 2021, 'T1502-D-01', 100, 100)
             RETURNING id;`,
            [farmerD.profileId],
          )
        ).rows[0].id;
        await farmerDClient.query(
          "SELECT public.record_equipment_hours($1, 380, NULL, 'Exceed interval');",
          [eqDId],
        );
        await farmerDClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eqDId,
        ]);
        await farmerDClient.query(
          "SELECT public.record_external_maintenance($1, DATE '2023-05-10', 50, 'Historic external note', NULL, NULL);",
          [eqDId],
        );

        const rrBrk = (
          await master.query(
            `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
             VALUES ('TB-1502-BRK', $1, $2, $3, 'COMPLETED', 'DOORSTEP', ARRAY['Clutch slip'], 'Wardha')
             RETURNING id;`,
            [eqDId, farmerD.profileId, tech1.profileId],
          )
        ).rows[0].id;
        await master.query(
          `INSERT INTO public.service_history (
             equipment_id, repair_request_id, technician_profile_id, service_date, operating_hours,
             service_type, issue_description, technician_name, workshop_name, invoice_reference
           ) VALUES (
             $1, $2, $3, NOW(), 380, 'Clutch Breakdown', 'Breakdown repair', 'M2 Tech 1', 'Wardha Agri Service', 'INV-1502-BRK'
           );`,
          [eqDId, rrBrk, tech1.profileId],
        );

        const dAlertAfterBreakdown = (
          await master.query(
            "SELECT status FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eqDId, tractorRuleId],
          )
        ).rows[0].status;
        assert.equal(
          dAlertAfterBreakdown,
          "OVERDUE",
          "M2-D3: BREAKDOWN service_history must leave open preventive alerts untouched",
        );

        const delAnonRes = (
          await farmerDClient.query("SELECT public.delete_user_account() AS res;")
        ).rows[0].res;
        assert.equal(delAnonRes.success, true);
        assert.equal(delAnonRes.anonymized, true);
        const dAlertsAfterDel = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.preventive_alert_states WHERE farmer_id = $1;",
            [farmerD.profileId],
          )
        ).rows[0].cnt;
        assert.equal(
          dAlertsAfterDel,
          0,
          "Anonymize deletion must purge farmer preventive alert states",
        );

        // Demo reset with M2 alert & external maintenance log on canonical demo tractor e1
        const demoFarmer = await seedPersona({
          authId: "00000000-0000-0000-0001-000000000001",
          profileId: "00000000-0000-0000-0001-000000000001",
          email: "farmer.staging@terrabyte.app",
          role: "farmer",
          name: "Demo Farmer",
          phone: "+919800000001",
          demoCode: "demo_farmer_staging",
        });
        await seedPersona({
          authId: "00000000-0000-0000-0002-000000000001",
          profileId: "00000000-0000-0000-0002-000000000001",
          email: "tech.staging@terrabyte.app",
          role: "technician",
          name: "Demo Tech",
          phone: "+919800000002",
          demoCode: "demo_tech_staging",
        });
        await seedPersona({
          authId: "00000000-0000-0000-0003-000000000001",
          profileId: "00000000-0000-0000-0003-000000000001",
          email: "admin.staging@terrabyte.app",
          role: "admin",
          name: "Demo Admin",
          phone: "+919800000003",
          demoCode: "demo_admin_staging",
        });
        await master.query(
          `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available)
           VALUES ('00000000-0000-0000-0002-000000000001', 'Demo Workshop', TRUE, TRUE)
           ON CONFLICT (profile_id) DO NOTHING;`,
        );

        const demoClient = await trackClient(demoFarmer.authId);
        await demoClient.query("SELECT public.reset_demo_data() AS res;");

        const demoEq1 = "00000000-0000-0000-0010-000000000001";
        await demoClient.query(
          "SELECT public.record_equipment_hours($1, 1515, NULL, 'Trigger demo M2');",
          [demoEq1],
        );
        await demoClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          demoEq1,
        ]);
        await demoClient.query(
          "SELECT public.record_external_maintenance($1, CURRENT_DATE, 1520, 'Demo external maintenance log', NULL, NULL);",
          [demoEq1],
        );

        const demoResetRes = (await demoClient.query("SELECT public.reset_demo_data() AS res;"))
          .rows[0].res;
        assert.equal(demoResetRes.success, true);

        const demoM2Alerts = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.preventive_alert_states WHERE equipment_id = $1;",
            [demoEq1],
          )
        ).rows[0].cnt;
        const demoM2Ext = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.external_maintenance_logs WHERE equipment_id = $1;",
            [demoEq1],
          )
        ).rows[0].cnt;
        assert.equal(demoM2Alerts, 0, "reset_demo_data must clear demo preventive alert states");
        assert.equal(demoM2Ext, 0, "reset_demo_data must clear demo external maintenance logs");

        // Silence unused techClient warning while confirming tech role without accepted repair is denied M2 eval
        await expectSqlFailure(
          () =>
            techClient.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [demoEq1]),
          "42501",
          "Technician without active accepted repair must fail M2 alert evaluation 42501",
        );
      },
    );
  },
);
