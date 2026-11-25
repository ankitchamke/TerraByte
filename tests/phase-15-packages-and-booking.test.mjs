import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { PHASE15_DICTIONARIES } from "../src/lib/i18n/phase15.ts";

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
// TEST-15-03G (Always runs offline/online): M3 Types, Services, i18n & UI Checks
// -----------------------------------------------------------------------------
test("TEST-15-03G: Phase 15 M3 EN/HI/MR i18n parity, Devanagari scripts & M3 client/UI/PrototypeStatusCard contracts", () => {
  const devanagariPattern = /[\u0900-\u097F]/;

  const enObj = PHASE15_DICTIONARIES.en.phase15.preventivePackages;
  const hiObj = PHASE15_DICTIONARIES.hi.phase15.preventivePackages;
  const mrObj = PHASE15_DICTIONARIES.mr.phase15.preventivePackages;

  assert.ok(enObj, "en.phase15 must define preventivePackages");
  assert.ok(hiObj, "hi.phase15 must define preventivePackages");
  assert.ok(mrObj, "mr.phase15 must define preventivePackages");

  const enLeaves = getLeafEntries(enObj, "preventivePackages");
  const hiLeaves = getLeafEntries(hiObj, "preventivePackages");
  const mrLeaves = getLeafEntries(mrObj, "preventivePackages");

  assert.deepEqual(
    hiLeaves.map(([k]) => k).sort(),
    enLeaves.map(([k]) => k).sort(),
    "Hindi M3 preventivePackages keys must match English 1:1",
  );
  assert.deepEqual(
    mrLeaves.map(([k]) => k).sort(),
    enLeaves.map(([k]) => k).sort(),
    "Marathi M3 preventivePackages keys must match English 1:1",
  );

  for (const [k, v] of hiLeaves) {
    assert.equal(typeof v, "string", `hi.${k} must be string`);
    assert.match(v, devanagariPattern, `hi.${k} must contain Devanagari characters`);
  }
  for (const [k, v] of mrLeaves) {
    assert.equal(typeof v, "string", `mr.${k} must be string`);
    assert.match(v, devanagariPattern, `mr.${k} must contain Devanagari characters`);
  }

  // D6 inspect-before-quote disclosure in English
  assert.match(
    enObj.inspectFirstDisclosure,
    /Quote provided after technician inspection/i,
    "M3 EN dictionary must enforce D6 inspect-before-quote disclosure",
  );

  const typesSrc = fs.readFileSync(path.join(ROOT, "src/integrations/supabase/types.ts"), "utf8");
  const pmServiceSrc = fs.readFileSync(
    path.join(ROOT, "src/lib/services/preventive-maintenance.ts"),
    "utf8",
  );
  const repairServiceSrc = fs.readFileSync(
    path.join(ROOT, "src/lib/services/repair-requests.ts"),
    "utf8",
  );
  const pkgCardSrc = fs.readFileSync(
    path.join(ROOT, "src/components/preventive-packages-card.tsx"),
    "utf8",
  );
  const eqDetailSrc = fs.readFileSync(
    path.join(ROOT, "src/routes/farmer/equipment/$id.tsx"),
    "utf8",
  );
  const repairDetailSrc = fs.readFileSync(
    path.join(ROOT, "src/routes/farmer/repair/$id.tsx"),
    "utf8",
  );
  const protoCardSrc = fs.readFileSync(
    path.join(ROOT, "src/components/prototype-status-card.tsx"),
    "utf8",
  );

  assert.match(typesSrc, /preventive_service_packages:\s*\{/);
  assert.match(typesSrc, /book_preventive_service_package:\s*\{/);
  assert.match(typesSrc, /request_type:\s*"BREAKDOWN"\s*\|\s*"PREVENTIVE"/);
  assert.match(typesSrc, /preventive_package_id:\s*string\s*\|\s*null/);
  assert.match(typesSrc, /preventive_alert_id:\s*string\s*\|\s*null/);

  assert.match(pmServiceSrc, /export async function fetchActivePreventivePackages\(/);
  assert.match(pmServiceSrc, /export async function bookPreventiveServicePackage\(/);
  assert.match(pmServiceSrc, /\.from\(\s*["']preventive_service_packages["']\s*\)/);
  assert.match(pmServiceSrc, /\.rpc\(\s*["']book_preventive_service_package["']/);
  assert.match(pmServiceSrc, /IMMOBILE_EQUIPMENT_DOORSTEP_ONLY/);
  assert.match(pmServiceSrc, /EQUIPMENT_IN_REPAIR/);
  assert.match(pmServiceSrc, /PROFILE_MISMATCH/);

  assert.match(repairServiceSrc, /preventive_package:preventive_package_id\(\*\)/);

  assert.match(eqDetailSrc, /<PreventivePackagesCard/);
  assert.match(pkgCardSrc, /fetchActivePreventivePackages/);
  assert.match(pkgCardSrc, /bookPreventiveServicePackage/);
  assert.match(pkgCardSrc, /phase15\.preventivePackages\.dormantNotice/);
  assert.match(pkgCardSrc, /phase15\.preventivePackages\.inspectFirstDisclosure/);
  assert.match(pkgCardSrc, /isImmobile/);

  assert.match(repairDetailSrc, /phase15\.preventivePackages\.repairDetailBadge/);
  assert.match(repairDetailSrc, /phase15\.preventivePackages\.repairDetailScopeTitle/);
  assert.match(repairDetailSrc, /phase15\.preventivePackages\.inspectFirstDisclosure/);

  // M3-D3 -> M5 PrototypeStatusCard completion update
  assert.match(
    protoCardSrc,
    /Verified preventive rule & package catalog \+ technician offline sync \(staging\)/,
    "M5: PrototypeStatusCard must reflect verified preventive rule & package catalog + technician offline sync (staging)",
  );
});

// -----------------------------------------------------------------------------
// Live PostgreSQL Suite (TEST-15-03A..03F)
// -----------------------------------------------------------------------------
test(
  "Phase 15 M3 Live PostgreSQL Suite: Curated Preventive Service Packages, 1-Click Booking, Guard Triggers & Lifecycle Sync",
  {
    skip: !dbAvailable && "Live PG17 tests require local PostgreSQL container on TEST_DATABASE_URL",
  },
  async (t) => {
    const master = new Client({ connectionString: DB_URL });
    await master.connect();
    await master.query("SET search_path = public, auth, extensions;");
    await master.query("SELECT pg_advisory_lock(140001);");

    const openClients = [];
    const trackClient = async (sub, role = "authenticated") => {
      const c = await getContextClient(sub, role);
      openClients.push(c);
      return c;
    };

    const cleanupTablesSql = `
      TRUNCATE TABLE
        public.preventive_alert_states,
        public.external_maintenance_logs,
        public.preventive_service_packages,
        public.vidarbha_crop_advisories,
        public.preventive_maintenance_rules,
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
    `;

    t.after(async () => {
      for (const c of openClients) {
        try {
          await c.end();
        } catch {}
      }
      try {
        await master.query(cleanupTablesSql);
        await master.query("ALTER SEQUENCE public.drop_off_receipt_seq RESTART WITH 1;");
      } catch {}
      try {
        await master.query("SELECT pg_advisory_unlock(140001);");
      } catch {}
      try {
        await master.end();
      } catch {}
    });

    await master.query(cleanupTablesSql);
    await master.query("ALTER SEQUENCE public.drop_off_receipt_seq RESTART WITH 1;");

    async function seedPersona({
      authId = null,
      profileId = null,
      email,
      role,
      name,
      phone,
      demoCode = null,
    }) {
      const uRes = await master.query(
        `INSERT INTO auth.users (id, email)
         VALUES (COALESCE($1::uuid, gen_random_uuid()), $2)
         RETURNING id;`,
        [authId, email],
      );
      const uid = uRes.rows[0].id;
      const pRes = await master.query(
        `INSERT INTO public.profiles (id, auth_user_id, role, full_name, phone, village, email, demo_code)
         VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3::public.user_role, $4, $5, 'Hingna', $6, $7)
         RETURNING id;`,
        [profileId, uid, role, name, phone, email, demoCode],
      );
      const pid = pRes.rows[0].id;
      await master.query(
        `INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email, demo_code)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (profile_id) DO NOTHING;`,
        [pid, uid, email, demoCode],
      );
      return { authId: uid, profileId: pid };
    }

    const farmer1 = await seedPersona({
      email: "m3.farmer1@test.demo",
      role: "farmer",
      name: "M3 Farmer One",
      phone: "+919820003001",
    });
    const farmer2 = await seedPersona({
      email: "m3.farmer2@test.demo",
      role: "farmer",
      name: "M3 Farmer Two",
      phone: "+919820003002",
    });
    const tech1 = await seedPersona({
      email: "m3.tech1@test.demo",
      role: "technician",
      name: "M3 Tech One",
      phone: "+919820003011",
    });
    const adminUser = await seedPersona({
      email: "m3.admin@test.demo",
      role: "admin",
      name: "M3 Admin",
      phone: "+919820003021",
    });
    const scUser = await seedPersona({
      email: "m3.sc@test.demo",
      role: "admin",
      name: "M3 Workshop Admin",
      phone: "+919820003022",
    });

    await master.query(
      `INSERT INTO public.technician_profiles (
         profile_id, workshop_name, phone, is_available, is_verified, kyc_verified, brands, skills
       ) VALUES (
         $1, 'Wardha Preventive Hub', '+919820003011', TRUE, TRUE, TRUE,
         ARRAY['Mahindra', 'John Deere'], ARRAY['Engine', 'Hydraulics']
       );`,
      [tech1.profileId],
    );

    const fac1Id = (
      await master.query(
        `INSERT INTO public.repair_facilities (
           name, owner_profile_id, phone, address, village, tahsil,
           latitude, longitude, max_equipment_capacity, drop_off_approved, is_active, operating_hours
         ) VALUES (
           'Hingna Agri Workshop', $1, '+919820003022', 'MIDC Hingna Road', 'Hingna', 'Hingna',
           21.083, 78.967, 1, TRUE, TRUE, '{"open":"08:00","close":"19:00","days":[1,2,3,4,5,6]}'::jsonb
         ) RETURNING id;`,
        [scUser.profileId],
      )
    ).rows[0].id;

    // Seed verified Tractor rule, Thresher rule, and UNVERIFIED rule
    const tractorRuleId = (
      await master.query(
        `INSERT INTO public.preventive_maintenance_rules (
           rule_code, maintenance_profile, title_en, action_summary_en, i18n_key,
           interval_hours, due_soon_hours, overdue_grace_hours, source_reference, source_verified, is_active, sort_order
         ) VALUES (
           'M3-TR-250', 'Tractor', '250-Hour Engine Oil & Filter Service',
           'Change engine oil and spin-on filter every 250 hours.', 'rules.tractor250',
           250, 30, 20, 'ICAR-CIAE Tractor Maintenance Schedule Sec 3.1', TRUE, TRUE, 10
         ) RETURNING id;`,
      )
    ).rows[0].id;

    const thresherRuleId = (
      await master.query(
        `INSERT INTO public.preventive_maintenance_rules (
           rule_code, maintenance_profile, title_en, action_summary_en, i18n_key,
           interval_hours, due_soon_hours, overdue_grace_hours, source_reference, source_verified, is_active, sort_order
         ) VALUES (
           'M3-TH-50', 'Thresher', '50-Hour Thresher Cylinder & Belt Check',
           'Inspect cylinder rasp bars, belts and bearings every 50 hours.', 'rules.thresher50',
           50, 10, 5, 'ICAR-CIAE Thresher Safety & Upkeep Sec 2', TRUE, TRUE, 20
         ) RETURNING id;`,
      )
    ).rows[0].id;

    const unverifiedRuleId = (
      await master.query(
        `INSERT INTO public.preventive_maintenance_rules (
           rule_code, maintenance_profile, title_en, action_summary_en, i18n_key,
           interval_hours, due_soon_hours, overdue_grace_hours, source_reference, source_verified, is_active, sort_order
         ) VALUES (
           'M3-TR-UNVER', 'Tractor', 'Draft Unverified Rule',
           'Unverified rule placeholder.', 'rules.draft',
           100, 15, 10, 'Draft pending verification', FALSE, FALSE, 30
         ) RETURNING id;`,
      )
    ).rows[0].id;

    const farmer1Client = await trackClient(farmer1.authId);
    const farmer2Client = await trackClient(farmer2.authId);
    const tech1Client = await trackClient(tech1.authId);
    const adminClient = await trackClient(adminUser.authId);
    const scClient = await trackClient(scUser.authId);
    const anonClient = await trackClient(null, "anon");
    const srClient = await trackClient(null, "service_role");

    let activeTractorPkgId;
    let inactiveTractorPkgId;

    // -------------------------------------------------------------------------
    // TEST-15-03A: Package Table Governance, D6 Constraint & RLS
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-03A: preventive_service_packages enforces M2-D1 empty boot, D6 requires_quote=TRUE, covered rule verification & RLS",
      async () => {
        const bootCount = (
          await master.query("SELECT count(*)::int AS cnt FROM public.preventive_service_packages;")
        ).rows[0].cnt;
        assert.equal(bootCount, 0, "M2-D1: preventive_service_packages must start empty");

        // Reject empty covered_rule_ids
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.preventive_service_packages (
                 package_code, maintenance_profile, covered_rule_ids, i18n_key, title_en, estimated_turnaround_label, is_active
               ) VALUES ('PKG-EMPTY', 'Tractor', '{}'::uuid[], 'pkg.empty', 'Empty Package', '2 hours', TRUE);`,
            ),
          "23514",
          "Empty covered_rule_ids must be rejected by fn_validate_preventive_package",
        );

        // Reject unverified rule in covered_rule_ids
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.preventive_service_packages (
                 package_code, maintenance_profile, covered_rule_ids, i18n_key, title_en, estimated_turnaround_label, is_active
               ) VALUES ('PKG-UNVER', 'Tractor', ARRAY[$1::uuid], 'pkg.unver', 'Unverified Package', '2 hours', TRUE);`,
              [unverifiedRuleId],
            ),
          "23514",
          "Unverified rule in covered_rule_ids must be rejected",
        );

        // Reject cross-profile rule mismatch
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.preventive_service_packages (
                 package_code, maintenance_profile, covered_rule_ids, i18n_key, title_en, estimated_turnaround_label, is_active
               ) VALUES ('PKG-MISMATCH', 'Tractor', ARRAY[$1::uuid], 'pkg.mismatch', 'Cross Profile Package', '2 hours', TRUE);`,
              [thresherRuleId],
            ),
          "23514",
          "Cross-profile covered_rule_ids must be rejected",
        );

        // Reject requires_quote = FALSE (D6)
        await expectSqlFailure(
          () =>
            master.query(
              `INSERT INTO public.preventive_service_packages (
                 package_code, maintenance_profile, covered_rule_ids, i18n_key, title_en, estimated_turnaround_label, requires_quote, is_active
               ) VALUES ('PKG-FIXED', 'Tractor', ARRAY[$1::uuid], 'pkg.fixed', 'Fixed Price Violation', '2 hours', FALSE, TRUE);`,
              [tractorRuleId],
            ),
          "23514",
          "D6: requires_quote = FALSE must be rejected by CHECK constraint",
        );

        // Insert active and inactive verified tractor packages
        activeTractorPkgId = (
          await master.query(
            `INSERT INTO public.preventive_service_packages (
               package_code, maintenance_profile, rule_id, covered_rule_ids, season_tag, i18n_key,
               title_en, description_en, scope_items, checklist_template, estimated_turnaround_label, is_active, sort_order
             ) VALUES (
               'TR-250H-STD', 'Tractor', $1, ARRAY[$1::uuid], 'PRE_KHARIF', 'packages.tr250',
               'Tractor 250-Hour Preventive Service',
               'Engine oil change, primary/secondary fuel filter & air cleaner service.',
               '["Drain and refill diesel engine oil","Replace oil & fuel filters","Clean primary air filter element"]'::jsonb,
               '["Inspect fan belt tension","Check radiator coolant & hoses"]'::jsonb,
               '2–4 hours', TRUE, 10
             ) RETURNING id;`,
            [tractorRuleId],
          )
        ).rows[0].id;

        inactiveTractorPkgId = (
          await master.query(
            `INSERT INTO public.preventive_service_packages (
               package_code, maintenance_profile, rule_id, covered_rule_ids, season_tag, i18n_key,
               title_en, description_en, estimated_turnaround_label, is_active, sort_order
             ) VALUES (
               'TR-250H-DRAFT', 'Tractor', $1, ARRAY[$1::uuid], 'ALL_SEASON', 'packages.trDraft',
               'Draft Tractor Package', 'Not yet released.', '3 hours', FALSE, 20
             ) RETURNING id;`,
            [tractorRuleId],
          )
        ).rows[0].id;

        // RLS visibility checks: farmer/tech see only active (1), admin/sc see both (2)
        const fVisible = (
          await farmer1Client.query("SELECT package_code FROM public.preventive_service_packages;")
        ).rows.map((r) => r.package_code);
        assert.deepEqual(fVisible, ["TR-250H-STD"]);

        const adminVisible = (
          await adminClient.query(
            "SELECT package_code FROM public.preventive_service_packages ORDER BY sort_order;",
          )
        ).rows.map((r) => r.package_code);
        assert.deepEqual(adminVisible, ["TR-250H-STD", "TR-250H-DRAFT"]);

        const scVisible = (
          await scClient.query(
            "SELECT package_code FROM public.preventive_service_packages ORDER BY sort_order;",
          )
        ).rows.map((r) => r.package_code);
        assert.deepEqual(scVisible, ["TR-250H-STD", "TR-250H-DRAFT"]);

        // Direct writes must fail 42501 for anon, authenticated, and service_role
        await expectSqlFailure(
          () => anonClient.query("SELECT 1 FROM public.preventive_service_packages;"),
          "42501",
          "anon must lack SELECT on preventive_service_packages",
        );
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              "UPDATE public.preventive_service_packages SET title_en = 'Hacked' WHERE id = $1;",
              [activeTractorPkgId],
            ),
          "42501",
          "authenticated must lack UPDATE on preventive_service_packages",
        );
        await expectSqlFailure(
          () => srClient.query("DELETE FROM public.preventive_service_packages;"),
          "42501",
          "service_role must lack DELETE on preventive_service_packages",
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-03B: 1-Click Booking Happy Paths (DOORSTEP + 24h WORKSHOP_DROPOFF)
    // -------------------------------------------------------------------------
    let eq1Id;
    let alert1Id;
    let doorstepRepairId;
    let eq2Id;
    let dropoffRepairId;

    await t.test(
      "TEST-15-03B: book_preventive_service_package() books DOORSTEP and WORKSHOP_DROPOFF (24h hold + capacity guard) and links open alerts without premature resolution",
      async () => {
        eq1Id = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Mahindra', '575 DI', 2022, 'SN-M3-001', 100, 100)
             RETURNING id;`,
            [farmer1.profileId],
          )
        ).rows[0].id;

        // Advance hours +230h -> opens DUE_SOON alert
        await farmer1Client.query(
          "SELECT public.record_equipment_hours($1, 330, NULL, 'Field ploughing');",
          [eq1Id],
        );
        await farmer1Client.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eq1Id,
        ]);

        const alertRow = (
          await farmer1Client.query(
            "SELECT id, status FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eq1Id, tractorRuleId],
          )
        ).rows[0];
        assert.ok(alertRow, "Expected open preventive alert");
        assert.equal(alertRow.status, "DUE_SOON");
        alert1Id = alertRow.id;

        // Book DOORSTEP package linking open alert
        const bookDoorstepRes = (
          await farmer1Client.query(
            "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, 'Near borewell road', $3) AS res;",
            [eq1Id, activeTractorPkgId, alert1Id],
          )
        ).rows[0].res;

        assert.equal(bookDoorstepRes.success, true);
        assert.equal(bookDoorstepRes.request_type, "PREVENTIVE");
        assert.equal(bookDoorstepRes.delivery_mode, "DOORSTEP");
        assert.equal(bookDoorstepRes.linked_alerts, 1);
        doorstepRepairId = bookDoorstepRes.repair_id;

        const rrDoor = (
          await master.query(
            "SELECT status, request_type, preventive_package_id, preventive_alert_id, is_immobile, delivery_mode FROM public.repair_requests WHERE id = $1;",
            [doorstepRepairId],
          )
        ).rows[0];
        assert.equal(rrDoor.status, "REQUESTED");
        assert.equal(rrDoor.request_type, "PREVENTIVE");
        assert.equal(rrDoor.preventive_package_id, activeTractorPkgId);
        assert.equal(rrDoor.preventive_alert_id, alert1Id);
        assert.equal(rrDoor.is_immobile, false);

        const eq1Post = (
          await master.query("SELECT status, is_immobile FROM public.equipment WHERE id = $1;", [
            eq1Id,
          ])
        ).rows[0];
        assert.equal(eq1Post.status, "In Repair");
        assert.equal(eq1Post.is_immobile, false);

        // Alert remains open (DUE_SOON) and now points to doorstepRepairId
        const alertPostBook = (
          await master.query(
            "SELECT status, linked_repair_request_id FROM public.preventive_alert_states WHERE id = $1;",
            [alert1Id],
          )
        ).rows[0];
        assert.equal(alertPostBook.status, "DUE_SOON");
        assert.equal(alertPostBook.linked_repair_request_id, doorstepRepairId);

        // Concurrent double-booking must fail with EQUIPMENT_IN_REPAIR
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, NULL, NULL);",
              [eq1Id, activeTractorPkgId],
            ),
          /22000.*EQUIPMENT_IN_REPAIR/,
          "Second active booking on In Repair machine must raise EQUIPMENT_IN_REPAIR",
        );

        // Farmer2 books WORKSHOP_DROPOFF into fac1 (max capacity 1) -> 24h bay reservation created
        eq2Id = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'John Deere', '5050 D', 2023, 'SN-M3-002', 50, 50)
             RETURNING id;`,
            [farmer2.profileId],
          )
        ).rows[0].id;

        const bookWorkshopRes = (
          await farmer2Client.query(
            "SELECT public.book_preventive_service_package($1, $2, 'WORKSHOP_DROPOFF', $3, 'Dropping off before noon', NULL) AS res;",
            [eq2Id, activeTractorPkgId, fac1Id],
          )
        ).rows[0].res;
        assert.equal(bookWorkshopRes.success, true);
        assert.equal(bookWorkshopRes.delivery_mode, "WORKSHOP_DROPOFF");
        dropoffRepairId = bookWorkshopRes.repair_id;

        const bayRes = (
          await master.query(
            `SELECT status, (expires_at > NOW() + INTERVAL '23 hours') AS is_24h_hold
             FROM public.facility_bay_reservations
             WHERE repair_request_id = $1;`,
            [dropoffRepairId],
          )
        ).rows[0];
        assert.equal(bayRes.status, "RESERVED");
        assert.equal(bayRes.is_24h_hold, true, "Preventive drop-off hold must be 24h");

        // Second machine attempting WORKSHOP_DROPOFF into full fac1 fails & rolls back cleanly
        const eq3Id = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Eicher', '380', 2021, 'SN-M3-003', 80, 80)
             RETURNING id;`,
            [farmer2.profileId],
          )
        ).rows[0].id;

        await expectSqlFailure(
          () =>
            farmer2Client.query(
              "SELECT public.book_preventive_service_package($1, $2, 'WORKSHOP_DROPOFF', $3, NULL, NULL);",
              [eq3Id, activeTractorPkgId, fac1Id],
            ),
          /22000.*(BAY_RESERVATION_FAILED|CAPACITY_EXHAUSTED|No bays available|capacity)/i,
          "Full workshop must reject excess preventive drop-off booking",
        );

        const eq3AfterFail = (
          await master.query(
            `SELECT e.status,
                    (SELECT count(*)::int FROM public.repair_requests r WHERE r.equipment_id = e.id) AS repair_cnt
             FROM public.equipment e WHERE e.id = $1;`,
            [eq3Id],
          )
        ).rows[0];
        assert.equal(eq3AfterFail.status, "Operational");
        assert.equal(
          eq3AfterFail.repair_cnt,
          0,
          "Failed bay reservation must roll back repair row",
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-03C: M3-D2 Spoofing Guard, Immobile Lock, Cross-Tenant & Profile Guards
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-03C: Enforces M3-D2 direct spoofing guard, BREAKDOWN compatibility, IMMOBILE_EQUIPMENT_DOORSTEP_ONLY, cross-tenant UNAUTHORIZED & profile checks",
      async () => {
        // Cross-tenant farmer2 blocked on farmer1's machine
        const eqF1Guard = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Swaraj', '744 FE', 2022, 'SN-M3-GRD1', 100, 100)
             RETURNING id;`,
            [farmer1.profileId],
          )
        ).rows[0].id;

        await expectSqlFailure(
          () =>
            farmer2Client.query(
              "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, NULL, NULL);",
              [eqF1Guard, activeTractorPkgId],
            ),
          "42501",
          "Cross-tenant booking must fail 42501 UNAUTHORIZED",
        );

        // Inactive package blocked
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, NULL, NULL);",
              [eqF1Guard, inactiveTractorPkgId],
            ),
          /22000.*PACKAGE_INACTIVE/,
          "Inactive package must raise PACKAGE_INACTIVE",
        );

        // Immobile machine blocked from WORKSHOP_DROPOFF with IMMOBILE_EQUIPMENT_DOORSTEP_ONLY
        const eqImmobileId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Kubota', 'MU4501', 2023, 'SN-M3-IMM', 40, 40)
             RETURNING id;`,
            [farmer1.profileId],
          )
        ).rows[0].id;

        await master.query("BEGIN;");
        try {
          await master.query("SET LOCAL ROLE postgres;");
          await master.query(
            "SELECT pg_catalog.set_config('terrabyte.equipment_op', 'immobility_sync', true);",
          );
          await master.query("UPDATE public.equipment SET is_immobile = TRUE WHERE id = $1;", [
            eqImmobileId,
          ]);
          await master.query("COMMIT;");
        } catch (err) {
          await master.query("ROLLBACK;");
          throw err;
        }

        await expectSqlFailure(
          () =>
            farmer1Client.query(
              "SELECT public.book_preventive_service_package($1, $2, 'WORKSHOP_DROPOFF', $3, NULL, NULL);",
              [eqImmobileId, activeTractorPkgId, fac1Id],
            ),
          /22000.*IMMOBILE_EQUIPMENT_DOORSTEP_ONLY/,
          "Immobile machine must be blocked from WORKSHOP_DROPOFF",
        );

        const immDoorstepBook = (
          await farmer1Client.query(
            "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, 'Immobile field service', NULL) AS res;",
            [eqImmobileId, activeTractorPkgId],
          )
        ).rows[0].res;
        assert.equal(immDoorstepBook.success, true);
        assert.equal(immDoorstepBook.delivery_mode, "DOORSTEP");

        // Profile mismatch (THRESHER machine with TRACTOR package)
        const eqThresherId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours, maintenance_profile)
             VALUES ($1, 'Harvester', 'Kartar', '3500', 2022, 'SN-M3-THR', 20, 20, 'THRESHER')
             RETURNING id;`,
            [farmer1.profileId],
          )
        ).rows[0].id;

        await expectSqlFailure(
          () =>
            farmer1Client.query(
              "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, NULL, NULL);",
              [eqThresherId, activeTractorPkgId],
            ),
          /22000.*PROFILE_MISMATCH/,
          "Cross-profile package booking must raise PROFILE_MISMATCH",
        );

        // M3-D2: Direct authenticated INSERT with request_type = 'PREVENTIVE' blocked 42501
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              `INSERT INTO public.repair_requests (
                 equipment_id, farmer_id, delivery_mode, symptoms, location, request_type, preventive_package_id
               ) VALUES ($1, $2, 'DOORSTEP', ARRAY['Spoofed'], 'Hingna', 'PREVENTIVE', $3);`,
              [eqF1Guard, farmer1.profileId, activeTractorPkgId],
            ),
          "42501",
          "M3-D2: Direct INSERT with request_type=PREVENTIVE must fail 42501",
        );

        // M3-D2: Direct authenticated UPDATE on preventive columns blocked 42501
        const legitBrkId = (
          await farmer1Client.query(
            `INSERT INTO public.repair_requests (
               job_number, equipment_id, farmer_id, delivery_mode, symptoms, location
             ) VALUES ('TB-M3-BRK1', $1, $2, 'DOORSTEP', ARRAY['Engine stalls'], 'Hingna')
             RETURNING id;`,
            [eqF1Guard, farmer1.profileId],
          )
        ).rows[0].id;
        assert.ok(legitBrkId, "M3-D2: Standard BREAKDOWN direct INSERT must remain compatible");

        await expectSqlFailure(
          () =>
            farmer1Client.query(
              "UPDATE public.repair_requests SET request_type = 'PREVENTIVE' WHERE id = $1;",
              [legitBrkId],
            ),
          "42501",
          "Column DAC must block authenticated UPDATE on repair_requests.request_type",
        );

        // Clean up legitBrkId for isolation
        await farmer1Client.query("SELECT public.cancel_repair_request($1, 'Test cleanup');", [
          legitBrkId,
        ]);
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-03D: Full Preventive Repair Completion -> RESOLVED_TERRABYTE Alert
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-03D: Completing a PREVENTIVE booking via complete_repair() emits service_history and resolves linked alert to RESOLVED_TERRABYTE",
      async () => {
        // Assign farmer1's active doorstepRepairId to tech1, accept, quote, approve, load-test & complete
        await farmer1Client.query("SELECT * FROM public.farmer_request_technician($1, $2);", [
          doorstepRepairId,
          tech1.profileId,
        ]);
        await tech1Client.query(
          "UPDATE public.repair_requests SET status = 'ACCEPTED' WHERE id = $1;",
          [doorstepRepairId],
        );

        const qRes = (
          await tech1Client.query(
            `SELECT public.create_quote_atomic(
               $1, '250-Hour preventive oil and filter service', 1200, 18, '1 day', '3 months warranty',
               jsonb_build_array(jsonb_build_object('part_name', 'Diesel Filter Kit', 'quantity', 1, 'unit_price', 450, 'part_source', 'In van stock'))
             ) AS res;`,
            [doorstepRepairId],
          )
        ).rows[0].res;
        const quoteId = qRes.id;

        await farmer1Client.query("UPDATE public.quotes SET status = 'APPROVED' WHERE id = $1;", [
          quoteId,
        ]);
        await farmer1Client.query(
          "UPDATE public.repair_requests SET status = 'IN_PROGRESS' WHERE id = $1;",
          [doorstepRepairId],
        );

        await tech1Client.query(
          "SELECT public.record_load_test_signoff($1, TRUE, 'Idle pressure and oil seal dry after 15 mins');",
          [doorstepRepairId],
        );

        const compRes = (
          await tech1Client.query(
            "SELECT public.complete_repair($1, 'Completed Tractor 250-Hour Preventive Service', NULL, TRUE) AS res;",
            [doorstepRepairId],
          )
        ).rows[0].res;
        assert.ok(
          compRes.service_history_id,
          "complete_repair must write verified service_history",
        );
        assert.equal(compRes.equipment_restored, true);

        const resolvedAlert = (
          await master.query(
            "SELECT status, anchor_source, linked_repair_request_id, anchor_service_history_id, resolved_at FROM public.preventive_alert_states WHERE id = $1;",
            [alert1Id],
          )
        ).rows[0];
        assert.equal(resolvedAlert.status, "RESOLVED_TERRABYTE");
        assert.equal(resolvedAlert.anchor_source, "TERRABYTE_VERIFIED");
        assert.equal(resolvedAlert.anchor_service_history_id, compRes.service_history_id);
        assert.ok(resolvedAlert.resolved_at, "resolved_at must be populated");
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-03E: Cancellation, Admin Cancellation Approval & B3 Release Alert Unlink
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-03E: Unassigned cancel and workshop cancellation/release unlink open preventive alerts so farmers can re-book",
      async () => {
        // Case 1: Unassigned DOORSTEP cancel unlinks open alert on farmer2's eq2 after workshop drop-off finishes or new machine eqCancelId
        const eqCancelId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Sonalika', 'DI 50', 2022, 'SN-M3-CAN1', 100, 100)
             RETURNING id;`,
            [farmer1.profileId],
          )
        ).rows[0].id;
        await farmer1Client.query(
          "SELECT public.record_equipment_hours($1, 330, NULL, 'Heavy tillage');",
          [eqCancelId],
        );
        await farmer1Client.query("SELECT public.evaluate_equipment_maintenance_alerts($1);", [
          eqCancelId,
        ]);
        const canAlertId = (
          await farmer1Client.query(
            "SELECT id FROM public.preventive_alert_states WHERE equipment_id = $1 AND rule_id = $2;",
            [eqCancelId, tractorRuleId],
          )
        ).rows[0].id;

        const book1 = (
          await farmer1Client.query(
            "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, NULL, $3) AS res;",
            [eqCancelId, activeTractorPkgId, canAlertId],
          )
        ).rows[0].res;

        await farmer1Client.query(
          "SELECT public.cancel_repair_request($1, 'Delay / timing constraints', 'Rescheduling');",
          [book1.repair_id],
        );

        const alertAfterCancel1 = (
          await master.query(
            "SELECT status, linked_repair_request_id FROM public.preventive_alert_states WHERE id = $1;",
            [canAlertId],
          )
        ).rows[0];
        assert.equal(alertAfterCancel1.status, "DUE_SOON");
        assert.equal(
          alertAfterCancel1.linked_repair_request_id,
          null,
          "Cancelled preventive booking must clear linked_repair_request_id",
        );

        // Case 2: Cancel existing workshop dropoff (eq2Id, dropoffRepairId) via check-in -> admin cancel -> B3 workshop release
        await scClient.query(
          "SELECT public.execute_workshop_dropoff_checkin($1, 'Good intake condition');",
          [dropoffRepairId],
        );
        await farmer2Client.query("SELECT * FROM public.farmer_request_technician($1, $2);", [
          dropoffRepairId,
          tech1.profileId,
        ]);
        await tech1Client.query(
          "UPDATE public.repair_requests SET status = 'ACCEPTED' WHERE id = $1;",
          [dropoffRepairId],
        );
        await farmer2Client.query(
          "UPDATE public.repair_requests SET status = 'CANCELLATION_REQUESTED', cancellation_reason = 'Machine no longer needed' WHERE id = $1;",
          [dropoffRepairId],
        );
        await adminClient.query(
          "SELECT public.approve_repair_cancellation($1, 'Approved workshop drop-off cancel');",
          [dropoffRepairId],
        );
        const relRes = (
          await scClient.query(
            "SELECT public.release_cancelled_workshop_equipment($1, 'Bay released for next tractor') AS res;",
            [dropoffRepairId],
          )
        ).rows[0].res;
        assert.equal(relRes.success, true);

        const eq2AfterRelease = (
          await master.query("SELECT status FROM public.equipment WHERE id = $1;", [eq2Id])
        ).rows[0];
        assert.equal(eq2AfterRelease.status, "Operational");

        // Re-book WORKSHOP_DROPOFF into fac1 now that bay is released AND alert on eqCancelId is re-bookable
        const rebook = (
          await farmer1Client.query(
            "SELECT public.book_preventive_service_package($1, $2, 'WORKSHOP_DROPOFF', $3, 'Re-booked after cancel', $4) AS res;",
            [eqCancelId, activeTractorPkgId, fac1Id, canAlertId],
          )
        ).rows[0].res;
        assert.equal(rebook.success, true);
        assert.equal(rebook.linked_alerts, 1);

        const alertRebound = (
          await master.query(
            "SELECT linked_repair_request_id FROM public.preventive_alert_states WHERE id = $1;",
            [canAlertId],
          )
        ).rows[0];
        assert.equal(alertRebound.linked_repair_request_id, rebook.repair_id);
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-03F: Governed Teardown (reset_demo_data & delete_user_account)
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-03F: reset_demo_data() and delete_user_account() clean up M3 preventive bookings cleanly under guard trigger",
      async () => {
        const stagingDemoFarmer = await seedPersona({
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

        const stagingDemoClient = await trackClient(stagingDemoFarmer.authId);
        await stagingDemoClient.query("SELECT public.reset_demo_data() AS res;");

        const demoEqId = "00000000-0000-0000-0010-000000000001";
        const demoBook = (
          await stagingDemoClient.query(
            "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, 'Demo booking', NULL) AS res;",
            [demoEqId, activeTractorPkgId],
          )
        ).rows[0].res;
        assert.ok(demoBook.repair_id);

        const resetRes = (await stagingDemoClient.query("SELECT public.reset_demo_data() AS res;"))
          .rows[0].res;
        assert.equal(resetRes.success, true);

        const demoRepairsLeft = (
          await master.query(
            "SELECT count(*)::int AS cnt FROM public.repair_requests WHERE id = $1;",
            [demoBook.repair_id],
          )
        ).rows[0].cnt;
        assert.equal(
          demoRepairsLeft,
          0,
          "reset_demo_data must clear M3 preventive repairs cleanly",
        );

        // Self-delete account with cancelled preventive booking
        const farmerDel = await seedPersona({
          email: "m3.delete.farmer@test.demo",
          role: "farmer",
          name: "M3 Delete Farmer",
          phone: "+919820003099",
        });
        const farmerDelClient = await trackClient(farmerDel.authId);
        const delEqId = (
          await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, year, serial_number, operating_hours, baseline_hours)
             VALUES ($1, 'Tractor', 'Swaraj', '855 FE', 2022, 'SN-M3-DEL1', 50, 50)
             RETURNING id;`,
            [farmerDel.profileId],
          )
        ).rows[0].id;

        const delBook = (
          await farmerDelClient.query(
            "SELECT public.book_preventive_service_package($1, $2, 'DOORSTEP', NULL, NULL, NULL) AS res;",
            [delEqId, activeTractorPkgId],
          )
        ).rows[0].res;
        await farmerDelClient.query(
          "SELECT public.cancel_repair_request($1, 'Cleaning up before account close');",
          [delBook.repair_id],
        );

        const delRes = (await farmerDelClient.query("SELECT public.delete_user_account() AS res;"))
          .rows[0].res;
        assert.equal(delRes.success, true);
        assert.equal(delRes.anonymized, true);

        const delAuthLeft = (
          await master.query("SELECT count(*)::int AS cnt FROM auth.users WHERE id = $1;", [
            farmerDel.authId,
          ])
        ).rows[0].cnt;
        assert.equal(
          delAuthLeft,
          0,
          "delete_user_account must anonymize historical preventive bookings and remove auth user cleanly",
        );
      },
    );
  },
);
