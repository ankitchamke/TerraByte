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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    await client.query(`SET ROLE ${role === "anon" ? "anon" : "authenticated"};`);
  } else {
    await client.query(`SELECT set_config('request.jwt.claim.sub', '', false);`);
    await client.query(`SELECT set_config('request.jwt.claim.role', '', false);`);
    await client.query(`SET ROLE anon;`);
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

test(
  "Phase 15 M1 Live PostgreSQL Suite: Operating Hours, Option A, Pre-Acceptance Lock, DAC/RLS & Server Lifecycle",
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

    t.after(async () => {
      for (const c of openClients) {
        try {
          await c.end();
        } catch {}
      }
      try {
        await master.query("SELECT pg_advisory_unlock(140001);");
      } catch {}
      try {
        await master.end();
      } catch {}
    });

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
      email: "f1.m1@test.demo",
      role: "farmer",
      name: "Vasantrao Deshmukh",
      phone: "+919800001001",
    });
    const farmer2 = await seedPersona({
      email: "f2.m1@test.demo",
      role: "farmer",
      name: "Maroti Ingole",
      phone: "+919800001002",
    });
    const tech1 = await seedPersona({
      email: "tech1.m1@test.demo",
      role: "technician",
      name: "Prakash Kale",
      phone: "+919800001003",
    });
    const tech2FacMgr = await seedPersona({
      email: "techmgr.m1@test.demo",
      role: "technician",
      name: "Nitin Wankhede",
      phone: "+919800001004",
    });
    const techUnverified = await seedPersona({
      email: "techunv.m1@test.demo",
      role: "technician",
      name: "Raju Newtech",
      phone: "+919800001005",
    });
    const admin = await seedPersona({
      email: "admin.m1@test.demo",
      role: "admin",
      name: "Nagpur Service Centre",
      phone: "+919800001099",
    });

    await master.query(
      `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone)
       VALUES
         ($1, 'Kalmeshwar Diesel Works', TRUE, TRUE, '+919800001003'),
         ($2, 'Hingna Agro Facility', TRUE, TRUE, '+919800001004'),
         ($3, 'Unverified Garage', FALSE, TRUE, '+919800001005');`,
      [tech1.profileId, tech2FacMgr.profileId, techUnverified.profileId],
    );

    const facRes = await master.query(
      `INSERT INTO public.repair_facilities (
         id, name, owner_profile_id, phone, address, village, tahsil,
         latitude, longitude, max_equipment_capacity, drop_off_approved, is_active
       ) VALUES (
         gen_random_uuid(), 'Hingna Service Facility', $1, '+919800001004',
         'Plot 9 MIDC', 'Hingna', 'Hingna', 21.0965, 78.9876, 3, TRUE, TRUE
       ) RETURNING id;`,
      [tech2FacMgr.profileId],
    );
    const facilityId = facRes.rows[0].id;

    await master.query(
      `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
       VALUES ($1, $2, 'TECHNICIAN', 'ACTIVE')
       ON CONFLICT (facility_id, technician_profile_id) DO NOTHING;`,
      [facilityId, tech1.profileId],
    );

    const eq1Res = await master.query(
      `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours, primary_crop)
       VALUES ($1, 'Tractor', 'Mahindra', '575 DI', 'SN-P15-001', 120, 'COTTON')
       RETURNING id, operating_hours, baseline_hours, last_meter_source, status, is_immobile;`,
      [farmer1.profileId],
    );
    const eq1Id = eq1Res.rows[0].id;
    assert.equal(eq1Res.rows[0].baseline_hours, 120);
    assert.equal(eq1Res.rows[0].last_meter_source, "INITIAL_REGISTRATION");
    assert.equal(eq1Res.rows[0].status, "Operational");
    assert.equal(eq1Res.rows[0].is_immobile, false);

    const eq2Res = await master.query(
      `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
       VALUES ($1, 'Tractor', 'Swaraj', '744 FE', 'SN-P15-002', 400)
       RETURNING id;`,
      [farmer2.profileId],
    );
    const eq2Id = eq2Res.rows[0].id;

    const eq3Res = await master.query(
      `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
       VALUES ($1, 'Power Tiller', 'VST Shakti', '130 DI', 'SN-P15-003', 80)
       RETURNING id;`,
      [farmer1.profileId],
    );
    const eq3Id = eq3Res.rows[0].id;

    const farmer1Client = await trackClient(farmer1.authId);
    const farmer2Client = await trackClient(farmer2.authId);
    const tech1Client = await trackClient(tech1.authId);
    const techMgrClient = await trackClient(tech2FacMgr.authId);
    const techUnvClient = await trackClient(techUnverified.authId);
    const adminClient = await trackClient(admin.authId);
    const anonClient = await trackClient(null, "anon");

    // -------------------------------------------------------------------------
    // TEST-15-01A: Operating-Hour Governance, Option A & Pre-Acceptance Lock
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01A: Operating-hour Option A, pre-acceptance REQUESTED lock & audited moderation",
      async () => {
        // Check pg_proc signature for record_equipment_hours: strictly 4 args (no p_entry_type/p_allow_correction)
        const sigRes = await master.query(
          `SELECT pg_get_function_identity_arguments(p.oid) AS args
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname = 'record_equipment_hours';`,
        );
        assert.equal(sigRes.rows.length, 1);
        assert.doesNotMatch(sigRes.rows[0].args, /p_entry_type|p_allow_correction/i);

        // Initial registration audit log created automatically
        const initLogs = await master.query(
          `SELECT entry_type, previous_hours, recorded_hours, submitted_by_role
           FROM public.equipment_hour_logs WHERE equipment_id = $1;`,
          [eq1Id],
        );
        assert.equal(initLogs.rows.length, 1);
        assert.equal(initLogs.rows[0].entry_type, "INITIAL_REGISTRATION");
        assert.equal(initLogs.rows[0].recorded_hours, 120);

        // Owning farmer logs monotonic hours & idempotent equal reading
        const log1 = await farmer1Client.query(
          `SELECT public.record_equipment_hours($1, 145, NULL, 'Post-sowing meter check') AS res;`,
          [eq1Id],
        );
        assert.equal(log1.rows[0].res.entry_type, "FARMER_LOG");
        assert.equal(log1.rows[0].res.previous_hours, 120);
        assert.equal(log1.rows[0].res.recorded_hours, 145);

        const idemp = await farmer1Client.query(
          `SELECT public.record_equipment_hours($1, 145, NULL, 'Repeat identical check') AS res;`,
          [eq1Id],
        );
        assert.equal(idemp.rows[0].res.previous_hours, 145);
        assert.equal(idemp.rows[0].res.recorded_hours, 145);

        // Foreign farmer & Admin blocked from record_equipment_hours
        await expectSqlFailure(
          () =>
            farmer2Client.query("SELECT public.record_equipment_hours($1, 160, NULL, NULL);", [
              eq1Id,
            ]),
          "42501",
          "Foreign farmer must be denied routine hour log",
        );
        await expectSqlFailure(
          () =>
            adminClient.query("SELECT public.record_equipment_hours($1, 160, NULL, NULL);", [
              eq1Id,
            ]),
          "42501",
          "Admin must be denied routine record_equipment_hours (Option A)",
        );
        await expectSqlFailure(
          () =>
            anonClient.query("SELECT public.record_equipment_hours($1, 160, NULL, NULL);", [eq1Id]),
          "42501",
          "Anon must be denied EXECUTE on record_equipment_hours",
        );

        // Downward record_equipment_hours raises P0001
        await expectSqlFailure(
          () =>
            farmer1Client.query("SELECT public.record_equipment_hours($1, 130, NULL, NULL);", [
              eq1Id,
            ]),
          "P0001",
          "Downward record_equipment_hours must raise P0001",
        );

        // Farmer submits workshop dropoff repair at facilityId -> REQUESTED
        const dropRes = await farmer1Client.query(
          `SELECT public.submit_workshop_dropoff_repair(
             $1, $2, ARRAY['Clutch slip'], 'Heavy clutch pedal play', 'Hingna Farm',
             ARRAY[]::text[], '{}'::jsonb, NULL, NULL, NULL, $3, FALSE
           ) AS res;`,
          [eq1Id, facilityId, farmer1.profileId],
        );
        const repairId = dropRes.rows[0].res.repair_id;

        // Dispatch tech1 while repair is still REQUESTED
        await adminClient.query("SELECT public.admin_dispatch_technician($1, $2);", [
          repairId,
          tech1.profileId,
        ]);

        // Unaccepted REQUESTED pre-acceptance lock: assigned tech blocked from hours, corrections, repair_notes, repair_timeline
        await expectSqlFailure(
          () =>
            tech1Client.query("SELECT public.record_equipment_hours($1, 150, $2, 'Pre-accept');", [
              eq1Id,
              repairId,
            ]),
          /42501.*UNAUTHORIZED_PRE_ACCEPTANCE|UNAUTHORIZED_PRE_ACCEPTANCE/,
          "Assigned tech in REQUESTED status must be blocked from record_equipment_hours",
        );
        await expectSqlFailure(
          () =>
            tech1Client.query(
              "SELECT public.request_equipment_hour_correction($1, 135, 'Typo while in requested state', $2);",
              [eq1Id, repairId],
            ),
          /42501.*UNAUTHORIZED_PRE_ACCEPTANCE|UNAUTHORIZED_PRE_ACCEPTANCE/,
          "Assigned tech in REQUESTED status must be blocked from hour correction",
        );
        await expectSqlFailure(
          () =>
            tech1Client.query(
              "INSERT INTO public.repair_notes (repair_request_id, author_id, note_text) VALUES ($1, $2, 'Pre-acceptance note');",
              [repairId, tech1.profileId],
            ),
          "42501",
          "Gap 9: Assigned tech in REQUESTED status cannot insert repair_notes",
        );
        await expectSqlFailure(
          () =>
            tech1Client.query(
              "INSERT INTO public.repair_timeline (repair_request_id, status, note, created_by_role, created_by_id) VALUES ($1, 'ACCEPTED', 'Spoofed note', 'technician', $2);",
              [repairId, tech1.profileId],
            ),
          "42501",
          "Gap 9: Assigned tech in REQUESTED status cannot insert repair_timeline",
        );

        // Non-assigned active facility OWNER/MANAGER (techMgrClient) blocked under Option A even after acceptance
        await tech1Client.query(
          "UPDATE public.repair_requests SET status = 'ACCEPTED' WHERE id = $1;",
          [repairId],
        );

        await expectSqlFailure(
          () =>
            techMgrClient.query("SELECT public.record_equipment_hours($1, 150, $2, NULL);", [
              eq1Id,
              repairId,
            ]),
          "42501",
          "Option A: Non-assigned facility OWNER/MANAGER cannot log hours via someone else's ticket",
        );
        await expectSqlFailure(
          () =>
            tech1Client.query("SELECT public.record_equipment_hours($1, 150, NULL, NULL);", [
              eq1Id,
            ]),
          "42501",
          "Technician without active repair_request_id cannot log hours",
        );

        // After acceptance, assigned tech succeeds -> TECHNICIAN_WORKFLOW, and notes/timeline succeed
        const techLog = await tech1Client.query(
          "SELECT public.record_equipment_hours($1, 155, $2, 'Intake inspection meter read') AS res;",
          [eq1Id, repairId],
        );
        assert.equal(techLog.rows[0].res.entry_type, "TECHNICIAN_WORKFLOW");

        await tech1Client.query(
          "INSERT INTO public.repair_notes (repair_request_id, author_id, note_text) VALUES ($1, $2, 'Post-acceptance intake verified');",
          [repairId, tech1.profileId],
        );

        // Transition to IN_PROGRESS + is_testing = TRUE -> COMPLETION_SIGN_OFF
        await tech1Client.query(
          "UPDATE public.repair_requests SET status = 'IN_PROGRESS', is_testing = TRUE WHERE id = $1;",
          [repairId],
        );
        const testLog = await tech1Client.query(
          "SELECT public.record_equipment_hours($1, 158, $2, 'Load-test meter signoff') AS res;",
          [eq1Id, repairId],
        );
        assert.equal(testLog.rows[0].res.entry_type, "COMPLETION_SIGN_OFF");

        // Farmer cannot attach foreign/terminal/invalid p_repair_request_id (Gap 8)
        const fakeRepairRes = await master.query(
          `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, status, symptoms, location)
           VALUES ('TB-FRN-91', $1, $2, 'IN_PROGRESS', ARRAY['Leak'], 'Farm 2') RETURNING id;`,
          [eq2Id, farmer2.profileId],
        );
        await expectSqlFailure(
          () =>
            farmer1Client.query("SELECT public.record_equipment_hours($1, 160, $2, NULL);", [
              eq1Id,
              fakeRepairRes.rows[0].id,
            ]),
          "42501",
          "Gap 8: Farmer cannot reference foreign repair_request_id",
        );

        // Downward correction workflow + Staleness check
        const corr1Res = await farmer1Client.query(
          "SELECT public.request_equipment_hour_correction($1, 140, 'Entered extra digit on load test', NULL) AS res;",
          [eq1Id],
        );
        const corr1Id = corr1Res.rows[0].res.correction_id;
        assert.equal(corr1Res.rows[0].res.status, "PENDING");
        assert.equal(corr1Res.rows[0].res.current_hours_at_request, 158);

        // Bump meter after request -> triggers STALE_CORRECTION_REQUEST auto-reject on approve
        await farmer1Client.query(
          "SELECT public.record_equipment_hours($1, 162, NULL, 'Meter moved before review');",
          [eq1Id],
        );
        const staleReview = await adminClient.query(
          "SELECT public.review_equipment_hour_correction($1, 'APPROVED', 'Try stale approve') AS res;",
          [corr1Id],
        );
        assert.equal(staleReview.rows[0].res.approved, false);
        assert.equal(staleReview.rows[0].res.stale, true);
        assert.equal(staleReview.rows[0].res.code, "STALE_CORRECTION_REQUEST");

        // Fresh correction approved cleanly -> ADMIN_CORRECTION log + farmer/tech notifications
        const corr2Res = await tech1Client.query(
          "SELECT public.request_equipment_hour_correction($1, 148, 'Verified actual dash gauge reading', $2) AS res;",
          [eq1Id, repairId],
        );
        const corr2Id = corr2Res.rows[0].res.correction_id;

        const approveRes = await adminClient.query(
          "SELECT public.review_equipment_hour_correction($1, 'APPROVED', 'Verified gauge photo') AS res;",
          [corr2Id],
        );
        assert.equal(approveRes.rows[0].res.approved, true);
        assert.equal(approveRes.rows[0].res.operating_hours, 148);

        // Reject path
        const corr3Res = await farmer1Client.query(
          "SELECT public.request_equipment_hour_correction($1, 140, 'Second downward correction test request', NULL) AS res;",
          [eq1Id],
        );
        const rejectRes = await adminClient.query(
          "SELECT public.review_equipment_hour_correction($1, 'REJECTED', 'No meter evidence supplied') AS res;",
          [corr3Res.rows[0].res.correction_id],
        );
        assert.equal(rejectRes.rows[0].res.approved, false);
        assert.equal(rejectRes.rows[0].res.status, "REJECTED");

        // Admin direct moderation: METER_REPLACEMENT resets baseline_hours; TYPO_REVERSAL preserves baseline_hours
        await expectSqlFailure(
          () =>
            adminClient.query(
              "SELECT public.admin_moderate_equipment_hours($1, 12, 'METER_REPLACEMENT', 'Cluster replaced at service depot', 'abc');",
              [eq1Id],
            ),
          "22000",
          "METER_REPLACEMENT must require >=5-char evidence reference",
        );

        await adminClient.query(
          "SELECT public.admin_moderate_equipment_hours($1, 12, 'METER_REPLACEMENT', 'Verified physical cluster change with job card', 'JOB-WC-9012');",
          [eq1Id],
        );
        const afterReplace = await master.query(
          "SELECT operating_hours, baseline_hours, last_meter_source FROM public.equipment WHERE id = $1;",
          [eq1Id],
        );
        assert.equal(afterReplace.rows[0].operating_hours, 12);
        assert.equal(afterReplace.rows[0].baseline_hours, 12);
        assert.equal(afterReplace.rows[0].last_meter_source, "ADMIN_CORRECTION");

        await adminClient.query(
          "SELECT public.admin_moderate_equipment_hours($1, 18, 'TYPO_REVERSAL', 'Corrected typo while keeping existing replacement anchor', NULL);",
          [eq1Id],
        );
        const afterTypo = await master.query(
          "SELECT operating_hours, baseline_hours FROM public.equipment WHERE id = $1;",
          [eq1Id],
        );
        assert.equal(afterTypo.rows[0].operating_hours, 18);
        assert.equal(afterTypo.rows[0].baseline_hours, 12);

        // Transition repair to CANCELLATION_REQUESTED -> assigned tech blocked again
        await farmer1Client.query(
          "UPDATE public.repair_requests SET status = 'CANCELLATION_REQUESTED', cancellation_reason = 'Hold check' WHERE id = $1;",
          [repairId],
        );
        await expectSqlFailure(
          () =>
            tech1Client.query("SELECT public.record_equipment_hours($1, 25, $2, NULL);", [
              eq1Id,
              repairId,
            ]),
          /42501.*UNAUTHORIZED_PRE_ACCEPTANCE|UNAUTHORIZED_PRE_ACCEPTANCE/,
          "Assigned tech in CANCELLATION_REQUESTED must be blocked from logging hours",
        );
        await adminClient.query(
          "SELECT public.approve_repair_cancellation($1, 'Reset for next tests');",
          [repairId],
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01B: PG17 DAC, RLS & 3-Layer Guard Matrix (a)-(g)
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01B: Complete DAC, RLS & 3-layer terrabyte.equipment_op attack matrix (a)-(g)",
      async () => {
        // (a) authenticated farmer direct UPDATE on protected equipment columns denied (42501 DAC)
        for (const colSql of [
          "operating_hours = 999",
          "status = 'In Repair'",
          "is_immobile = true",
          "baseline_hours = 0",
        ]) {
          await expectSqlFailure(
            () =>
              farmer1Client.query(`UPDATE public.equipment SET ${colSql} WHERE id = $1;`, [eq1Id]),
            "42501",
            `(a) Direct authenticated UPDATE on ${colSql} must be denied by DAC`,
          );
        }

        // (b) Owning farmer CAN update allowed profile columns (photo_url, primary_crop) and CANNOT update other farmer's
        const okUpd = await farmer1Client.query(
          `UPDATE public.equipment SET photo_url = 'https://cdn.local/tractor.jpg', primary_crop = 'SOYBEAN' WHERE id = $1 RETURNING primary_crop;`,
          [eq1Id],
        );
        assert.equal(okUpd.rows[0].primary_crop, "SOYBEAN");

        const crossUpd = await farmer2Client.query(
          `UPDATE public.equipment SET primary_crop = 'PADDY' WHERE id = $1 RETURNING id;`,
          [eq1Id],
        );
        assert.equal(
          crossUpd.rows.length,
          0,
          "(b) Farmer 2 updating Farmer 1 equipment must affect 0 rows",
        );

        // (c) Assigned/active technician UPDATE on equipment denied
        await expectSqlFailure(
          () =>
            tech1Client.query("UPDATE public.equipment SET operating_hours = 888 WHERE id = $1;", [
              eq1Id,
            ]),
          "42501",
          "(c) Protected column update by technician must fail 42501",
        );
        const techProfileUpd = await tech1Client.query(
          "UPDATE public.equipment SET photo_url = 'https://evil/x.jpg' WHERE id = $1 RETURNING id;",
          [eq1Id],
        );
        assert.equal(
          techProfileUpd.rows.length,
          0,
          "(c) Technician cannot update farmer equipment profile via RLS",
        );

        // (d) service_role (rolbypassrls = t) direct UPDATE on equipment & write to M1 tables denied by DAC (42501)
        const execAsServiceRole = async (sql, params = []) => {
          await master.query("BEGIN;");
          try {
            await master.query("SET LOCAL ROLE service_role;");
            await master.query(sql, params);
            await master.query("COMMIT;");
          } catch (err) {
            await master.query("ROLLBACK;");
            throw err;
          }
        };

        await expectSqlFailure(
          () =>
            execAsServiceRole("UPDATE public.equipment SET operating_hours = 777 WHERE id = $1;", [
              eq1Id,
            ]),
          "42501",
          "(d) service_role direct UPDATE equipment.operating_hours must fail 42501 via DAC",
        );
        await expectSqlFailure(
          () =>
            execAsServiceRole("UPDATE public.equipment SET status = 'In Repair' WHERE id = $1;", [
              eq1Id,
            ]),
          "42501",
          "(d) service_role direct UPDATE equipment.status must fail 42501 via DAC",
        );
        await expectSqlFailure(
          () =>
            execAsServiceRole(
              `INSERT INTO public.equipment_hour_logs (equipment_id, previous_hours, recorded_hours, entry_type, submitted_by_role)
               VALUES ($1, 18, 50, 'FARMER_LOG', 'farmer');`,
              [eq1Id],
            ),
          "42501",
          "(d) service_role INSERT on equipment_hour_logs must fail 42501 via DAC",
        );
        await expectSqlFailure(
          () =>
            execAsServiceRole(
              `INSERT INTO public.equipment_hour_corrections (equipment_id, requested_by_role, current_hours_at_request, proposed_hours, reason)
               VALUES ($1, 'farmer', 18, 10, 'Service role attack reason here');`,
              [eq1Id],
            ),
          "42501",
          "(d) service_role INSERT on equipment_hour_corrections must fail 42501 via DAC",
        );

        // (e) Authenticated spoofing terrabyte.equipment_op = 'hour_log' blocked by Layer 3 guard_equipment_mutation (CURRENT_USER <> 'postgres')
        // Trigger layer check fires on BEFORE UPDATE trigger when authenticated updates an allowed column WITH spoofed GUC
        await farmer1Client.query("BEGIN;");
        try {
          await farmer1Client.query("SET LOCAL terrabyte.equipment_op = 'hour_log';");
          await expectSqlFailure(
            () =>
              farmer1Client.query(
                "UPDATE public.equipment SET photo_url = 'https://spoof.test/x.jpg' WHERE id = $1;",
                [eq1Id],
              ),
            /42501.*FORBIDDEN_SPOOFED_EQUIPMENT_OP|FORBIDDEN_SPOOFED_EQUIPMENT_OP/,
            "(e) Authenticated GUC spoofing must trigger FORBIDDEN_SPOOFED_EQUIPMENT_OP",
          );
        } finally {
          await farmer1Client.query("ROLLBACK;");
        }

        // (f) Unscoped postgres UPDATE on operating_hours / status without terrabyte.equipment_op fails UNSCOPED_EQUIPMENT_MUTATION
        await master.query("BEGIN;");
        try {
          await master.query("SET LOCAL ROLE postgres;");
          await expectSqlFailure(
            () =>
              master.query("UPDATE public.equipment SET operating_hours = 555 WHERE id = $1;", [
                eq1Id,
              ]),
            /42501.*UNSCOPED_EQUIPMENT_MUTATION|UNSCOPED_EQUIPMENT_MUTATION/,
            "(f) Unscoped postgres operating_hours update must raise UNSCOPED_EQUIPMENT_MUTATION",
          );
        } finally {
          await master.query("ROLLBACK;");
        }

        // (g) Authenticated direct INSERT/UPDATE/DELETE on equipment_hour_logs & equipment_hour_corrections denied
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              `INSERT INTO public.equipment_hour_logs (equipment_id, previous_hours, recorded_hours, entry_type, submitted_by_role)
               VALUES ($1, 18, 25, 'FARMER_LOG', 'farmer');`,
              [eq1Id],
            ),
          "42501",
          "(g) Authenticated INSERT on equipment_hour_logs must fail 42501",
        );
        await expectSqlFailure(
          () =>
            farmer1Client.query("DELETE FROM public.equipment_hour_logs WHERE equipment_id = $1;", [
              eq1Id,
            ]),
          "42501",
          "(g) Authenticated DELETE on equipment_hour_logs must fail 42501",
        );
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              `INSERT INTO public.equipment_hour_corrections (equipment_id, requested_by_role, current_hours_at_request, proposed_hours, reason)
               VALUES ($1, 'farmer', 18, 5, 'Direct client insert attempt');`,
              [eq1Id],
            ),
          "42501",
          "(g) Authenticated INSERT on equipment_hour_corrections must fail 42501",
        );
        await expectSqlFailure(
          () =>
            adminClient.query(
              "UPDATE public.equipment_hour_corrections SET status = 'APPROVED' WHERE equipment_id = $1;",
              [eq1Id],
            ),
          "42501",
          "(g) Authenticated admin direct UPDATE on equipment_hour_corrections must fail 42501",
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01C: Server Lifecycle RPCs, BLK-B01, Multi-Repair Immobility, Teardown & Reset
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01C: B1/B3/B4 Server Lifecycle RPCs, decline_repair_request, multi-repair immobility, teardown & reset_demo_data",
      async () => {
        // 1. create_breakdown_repair_request (immobile) + persisted immobility blocks workshop dropoff
        const bdRes = await farmer1Client.query(
          `SELECT public.create_breakdown_repair_request(
             $1, ARRAY['Engine seized'], 'Won''t crank in field', 'Khasra 42 Hingna', TRUE,
             ARRAY[]::text[], '{"system":"Engine","possibleIssue":"Piston lock","maintenanceAdvice":"Check oil cooler"}'::jsonb,
             21.101, 78.991, 10.0, $2
           ) AS res;`,
          [eq3Id, farmer1.profileId],
        );
        const immRepId = bdRes.rows[0].res.repair_id;

        const eq3AfterBd = await master.query(
          "SELECT status, is_immobile FROM public.equipment WHERE id = $1;",
          [eq3Id],
        );
        assert.equal(eq3AfterBd.rows[0].status, "In Repair");
        assert.equal(eq3AfterBd.rows[0].is_immobile, true);

        // BLK-B01: Duplicate / persisted immobile blocks submit_workshop_dropoff_repair even with p_is_immobile = FALSE
        await expectSqlFailure(
          () =>
            farmer1Client.query(
              `SELECT public.submit_workshop_dropoff_repair(
                 $1, $2, ARRAY['Oil'], 'Try workshop', 'Farm', ARRAY[]::text[], '{}'::jsonb, NULL, NULL, NULL, $3, FALSE
               );`,
              [eq3Id, facilityId, farmer1.profileId],
            ),
          /IMMOBILE_LOCK/,
          "BLK-B01: Persisted equipment.is_immobile = true must block workshop dropoff",
        );

        // Cancel that unassigned REQUESTED immobile repair via cancel_repair_request -> restores Operational & clears is_immobile
        const cancelRes = await farmer1Client.query(
          "SELECT public.cancel_repair_request($1, 'Towed locally instead', NULL) AS res;",
          [immRepId],
        );
        assert.equal(cancelRes.rows[0].res.cancelled, true);
        assert.equal(cancelRes.rows[0].res.equipment_restored, true);

        const eq3Restored = await master.query(
          "SELECT status, is_immobile FROM public.equipment WHERE id = $1;",
          [eq3Id],
        );
        assert.equal(eq3Restored.rows[0].status, "Operational");
        assert.equal(eq3Restored.rows[0].is_immobile, false);

        // 2. Workshop dropoff cancellation preserving CLAIMED bay custody
        const drop2Res = await farmer1Client.query(
          `SELECT public.submit_workshop_dropoff_repair(
             $1, $2, ARRAY['Steering play'], 'Loose drag link', 'Farm A', ARRAY[]::text[], '{}'::jsonb, NULL, NULL, NULL, $3, FALSE
           ) AS res;`,
          [eq3Id, facilityId, farmer1.profileId],
        );
        const claimedRepId = drop2Res.rows[0].res.repair_id;
        await techMgrClient.query(
          "SELECT public.execute_workshop_dropoff_checkin($1, 'Dropped on trailer');",
          [claimedRepId],
        );
        await master.query(
          "UPDATE public.repair_requests SET status = 'CANCELLATION_REQUESTED' WHERE id = $1;",
          [claimedRepId],
        );

        await adminClient.query(
          "SELECT public.approve_repair_cancellation($1, 'Approved physical pickup cancellation');",
          [claimedRepId],
        );
        const bayResAfterApprove = await master.query(
          "SELECT status FROM public.facility_bay_reservations WHERE repair_request_id = $1;",
          [claimedRepId],
        );
        assert.equal(
          bayResAfterApprove.rows[0].status,
          "CLAIMED",
          "CLAIMED physical custody must remain intact until workshop release",
        );
        // Release physical custody cleanly
        await techMgrClient.query(
          "SELECT public.release_cancelled_workshop_equipment($1, 'Farmer picked up machine');",
          [claimedRepId],
        );

        // 3. decline_repair_request RPC lifecycle
        const bdDeclineRes = await farmer1Client.query(
          `SELECT public.create_breakdown_repair_request(
             $1, ARRAY['Alternator fault'], 'Battery not charging', 'Hingna West', FALSE,
             ARRAY[]::text[], '{"system":"Electrical"}'::jsonb, NULL, NULL, NULL, $2
           ) AS res;`,
          [eq1Id, farmer1.profileId],
        );
        const repCycleId = bdDeclineRes.rows[0].res.repair_id;
        await expectSqlFailure(
          () =>
            adminClient.query("SELECT public.admin_dispatch_technician($1, $2);", [
              repCycleId,
              techUnverified.profileId,
            ]),
          /TECHNICIAN_NOT_VERIFIED/,
          "Admin cannot dispatch unverified technician",
        );
        await adminClient.query("SELECT public.admin_dispatch_technician($1, $2);", [
          repCycleId,
          tech1.profileId,
        ]);

        // Empty reason & unverified/non-assigned checks
        await expectSqlFailure(
          () => tech1Client.query("SELECT public.decline_repair_request($1, '   ');", [repCycleId]),
          /REASON_REQUIRED/,
          "decline_repair_request must require non-blank reason",
        );
        await expectSqlFailure(
          () =>
            techMgrClient.query("SELECT public.decline_repair_request($1, 'Not mine');", [
              repCycleId,
            ]),
          "42501",
          "Non-assigned technician cannot decline job",
        );
        await expectSqlFailure(
          () =>
            techUnvClient.query("SELECT public.decline_repair_request($1, 'Unverified decline');", [
              repCycleId,
            ]),
          "42501",
          "Unverified technician cannot decline job",
        );

        const declined = await tech1Client.query(
          "SELECT id, status, technician_id, declined_by FROM public.decline_repair_request($1, 'Missing hydraulic bench');",
          [repCycleId],
        );
        assert.equal(declined.rows[0].status, "REQUESTED");
        assert.equal(declined.rows[0].technician_id, null);
        assert.ok(declined.rows[0].declined_by.includes(tech1.profileId));

        const declineNotifs = await master.query(
          "SELECT recipient_role FROM public.notifications WHERE link_target LIKE '%' || $1::text ORDER BY recipient_role;",
          [repCycleId],
        );
        assert.deepEqual(
          declineNotifs.rows
            .map((r) => r.recipient_role)
            .filter((r, i, a) => i === 0 || r !== a[i - 1]),
          ["farmer", "admin"],
          "Decline RPC must notify both farmer and admin",
        );

        // Former tech loses quote/note write access on declined ticket
        await expectSqlFailure(
          () =>
            tech1Client.query(
              "INSERT INTO public.repair_notes (repair_request_id, author_id, note_text) VALUES ($1, $2, 'After decline');",
              [repCycleId, tech1.profileId],
            ),
          "42501",
          "Former declined technician must lose repair_notes insert access",
        );
        await expectSqlFailure(
          () =>
            tech1Client.query(
              `INSERT INTO public.quotes (repair_request_id, technician_id, labour_description, labour_amount, tax_percent, estimated_completion, version, status)
               VALUES ($1, $2, 'Unauthorized post-decline quote', 500, 0, '2h', 1, 'PENDING');`,
              [repCycleId, tech1.profileId],
            ),
          "42501",
          "Former declined technician must lose quotes insert access",
        );

        // 4. Reassign verified tech2FacMgr -> Accept -> Approved quote -> Load Test -> Atomic complete_repair
        await adminClient.query("SELECT public.admin_dispatch_technician($1, $2);", [
          repCycleId,
          tech2FacMgr.profileId,
        ]);
        await techMgrClient.query(
          "UPDATE public.repair_requests SET status = 'ACCEPTED' WHERE id = $1;",
          [repCycleId],
        );

        // Create PENDING quote with 1 item, then farmer approves it
        const qRes = await techMgrClient.query(
          `INSERT INTO public.quotes (repair_request_id, technician_id, labour_description, labour_amount, tax_percent, estimated_completion, version, status)
           VALUES ($1, $2, 'Alternator overhaul', 850.00, 18.00, '4 hours', 1, 'PENDING') RETURNING id;`,
          [repCycleId, tech2FacMgr.profileId],
        );
        const quoteId = qRes.rows[0].id;
        await techMgrClient.query(
          `INSERT INTO public.quote_items (quote_id, part_name, quantity, unit_price, part_source)
           VALUES ($1, 'Copper Brush Set', 2, 250.00, 'Workshop Stock');`,
          [quoteId],
        );
        await farmer1Client.query("UPDATE public.quotes SET status = 'APPROVED' WHERE id = $1;", [
          quoteId,
        ]);
        await techMgrClient.query(
          "UPDATE public.repair_requests SET status = 'IN_PROGRESS', is_testing = TRUE WHERE id = $1;",
          [repCycleId],
        );

        // complete_repair rejected before load_test_passed
        await expectSqlFailure(
          () =>
            techMgrClient.query(
              "SELECT public.complete_repair($1, 'Completed windings check', NULL, TRUE);",
              [repCycleId],
            ),
          /CANNOT_COMPLETE_WITHOUT_LOAD_TEST/,
          "complete_repair must reject before passed load test",
        );

        await techMgrClient.query(
          "SELECT public.record_load_test_signoff($1, TRUE, 'Voltage steady 14.2V at 1800 RPM');",
          [repCycleId],
        );
        const compRes = await techMgrClient.query(
          "SELECT public.complete_repair($1, 'Replaced brushes and bench tested charging', NULL, TRUE) AS res;",
          [repCycleId],
        );
        assert.equal(compRes.rows[0].res.equipment_restored, true);

        const eq1Restored = await master.query(
          "SELECT status, is_immobile FROM public.equipment WHERE id = $1;",
          [eq1Id],
        );
        assert.equal(eq1Restored.rows[0].status, "Operational");

        const shRow = await master.query(
          "SELECT parts_replaced, labour_cost::float8, total_cost::float8 FROM public.service_history WHERE id = $1;",
          [compRes.rows[0].res.service_history_id],
        );
        assert.deepEqual(shRow.rows[0].parts_replaced, ["Copper Brush Set ×2"]);
        assert.equal(shRow.rows[0].labour_cost, 850);
        // (850 + 500) * 1.18 = 1593.00
        assert.equal(shRow.rows[0].total_cost, 1593);

        // Terminal COMPLETED repair rejects both farmer and former assigned tech hour logs
        await expectSqlFailure(
          () =>
            farmer1Client.query("SELECT public.record_equipment_hours($1, 22, $2, NULL);", [
              eq1Id,
              repCycleId,
            ]),
          "42501",
          "Terminal COMPLETED repair_request_id cannot be attached by farmer",
        );
        await expectSqlFailure(
          () =>
            techMgrClient.query("SELECT public.record_equipment_hours($1, 22, $2, NULL);", [
              eq1Id,
              repCycleId,
            ]),
          /42501.*UNAUTHORIZED_PRE_ACCEPTANCE|UNAUTHORIZED_PRE_ACCEPTANCE/,
          "Terminal COMPLETED repair blocks assigned technician from logging hours",
        );

        // 5. Multi-repair fn_sync_equipment_immobility() defense
        const multiA = await master.query(
          `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, is_immobile, load_test_passed, symptoms, location)
           VALUES ('TB-MULTI-1', $1, $2, $3, 'IN_PROGRESS', 'DOORSTEP', TRUE, TRUE, ARRAY['Axle'], 'Field') RETURNING id;`,
          [eq3Id, farmer1.profileId, tech1.profileId],
        );
        const multiB = await master.query(
          `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, status, delivery_mode, is_immobile, symptoms, location)
           VALUES ('TB-MULTI-2', $1, $2, 'REQUESTED', 'DOORSTEP', TRUE, ARRAY['PTO'], 'Field') RETURNING id;`,
          [eq3Id, farmer1.profileId],
        );
        let eq3Multi = await master.query(
          "SELECT is_immobile FROM public.equipment WHERE id = $1;",
          [eq3Id],
        );
        assert.equal(eq3Multi.rows[0].is_immobile, true);

        // Complete multiA through legitimate complete_repair() lifecycle as assigned technician tech1
        const multiAComp = await tech1Client.query(
          "SELECT public.complete_repair($1, 'Axle rebuilt and field-tested under load', NULL, TRUE) AS res;",
          [multiA.rows[0].id],
        );
        assert.ok(
          multiAComp.rows[0].res.repair_id,
          "Legitimate complete_repair() must return repair_id",
        );
        eq3Multi = await master.query("SELECT is_immobile FROM public.equipment WHERE id = $1;", [
          eq3Id,
        ]);
        assert.equal(
          eq3Multi.rows[0].is_immobile,
          true,
          "Multi-repair: immobility must stay TRUE while second immobile active repair remains",
        );

        await master.query(
          "UPDATE public.repair_requests SET status = 'CANCELLED' WHERE id = $1;",
          [multiB.rows[0].id],
        );
        eq3Multi = await master.query("SELECT is_immobile FROM public.equipment WHERE id = $1;", [
          eq3Id,
        ]);
        assert.equal(
          eq3Multi.rows[0].is_immobile,
          false,
          "Multi-repair: immobility must clear once ALL active immobile repairs close",
        );

        // 6. delete_user_account(): (a) hard delete clean farmer with hour logs & corrections, (b) anonymize farmer with service history
        const cleanFarmer = await seedPersona({
          email: "clean.del@test.demo",
          role: "farmer",
          name: "Clean Delete Farmer",
          phone: "+919800008881",
        });
        const cleanEq = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
           VALUES ($1, 'Tractor', 'Sonalika', 'DI 35', 'SN-DEL-CLEAN', 50) RETURNING id;`,
          [cleanFarmer.profileId],
        );
        const cleanClient = await trackClient(cleanFarmer.authId);
        await cleanClient.query(
          "SELECT public.record_equipment_hours($1, 70, NULL, 'Before delete');",
          [cleanEq.rows[0].id],
        );
        await cleanClient.query(
          "SELECT public.request_equipment_hour_correction($1, 60, 'Typo before deleting account', NULL);",
          [cleanEq.rows[0].id],
        );

        const hardDelRes = await cleanClient.query("SELECT public.delete_user_account() AS res;");
        assert.equal(hardDelRes.rows[0].res.success, true);
        assert.equal(hardDelRes.rows[0].res.anonymized, false);

        const cleanCheck = await master.query(
          "SELECT count(*)::int AS cnt FROM public.profiles WHERE id = $1;",
          [cleanFarmer.profileId],
        );
        assert.equal(cleanCheck.rows[0].cnt, 0);

        // Anonymize farmer1 (who has completed service_history & hour logs & corrections)
        const anonRes = await farmer1Client.query("SELECT public.delete_user_account() AS res;");
        assert.equal(anonRes.rows[0].res.success, true);
        assert.equal(anonRes.rows[0].res.anonymized, true);

        const profAnon = await master.query(
          "SELECT full_name, auth_user_id FROM public.profiles WHERE id = $1;",
          [farmer1.profileId],
        );
        assert.equal(profAnon.rows[0].full_name, "Former Member");
        assert.equal(profAnon.rows[0].auth_user_id, null);

        const logsAnon = await master.query(
          "SELECT count(*)::int AS null_cnt FROM public.equipment_hour_logs WHERE equipment_id = $1 AND submitted_by IS NOT NULL AND submitted_by = $2;",
          [eq1Id, farmer1.profileId],
        );
        assert.equal(
          logsAnon.rows[0].null_cnt,
          0,
          "Historical hour logs must have submitted_by anonymized to NULL",
        );

        // 7. reset_demo_data(): preserves real user eq2 while resetting canonical demo accounts
        const demoFarmer = await seedPersona({
          authId: "00000000-0000-0000-0001-000000000001",
          profileId: "00000000-0000-0000-0001-000000000001",
          email: "farmer.staging@terrabyte.app",
          role: "farmer",
          name: "Demo Farmer",
          phone: "+919800000001",
          demoCode: "demo_farmer_staging",
        });
        const demoTech = await seedPersona({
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
        // Log extra reading on real non-demo eq2 first
        await farmer2Client.query(
          "SELECT public.record_equipment_hours($1, 450, NULL, 'Real farmer data');",
          [eq2Id],
        );

        const resetRes = await demoClient.query("SELECT public.reset_demo_data() AS res;");
        assert.equal(resetRes.rows[0].res.success, true);
        assert.equal(resetRes.rows[0].res.equipment_reset, 3);

        // M1-CRIT-01: Exercise reset_demo_data() DML paths across aligned demo service_history & technician_profiles
        // while keeping 0 demo technician_reviews rows to honor the separated pre-existing BLK-B04 trigger boundary.
        const demoRepairRes = await master.query(
          `INSERT INTO public.repair_requests (
             job_number, equipment_id, farmer_id, technician_id, status,
             delivery_mode, is_immobile, load_test_passed, symptoms, location
           ) VALUES (
             'TB-DEMO-SH1', '00000000-0000-0000-0010-000000000001'::uuid, $1, $2, 'COMPLETED',
             'DOORSTEP', FALSE, TRUE, ARRAY['Clutch slip'], 'Demo Hingna Farm'
           ) RETURNING id;`,
          [demoFarmer.profileId, demoTech.profileId],
        );
        await master.query(
          `INSERT INTO public.service_history (
             equipment_id, repair_request_id, technician_profile_id, service_type,
             issue_description, technician_name, workshop_name, invoice_reference
           ) VALUES (
             '00000000-0000-0000-0010-000000000001'::uuid, $1, $2, 'Clutch Repair',
             'Demo clutch overhaul record for reset_demo_data verification',
             'Demo Tech', 'Demo Workshop', 'INV-DEMO-001'
           );`,
          [demoRepairRes.rows[0].id, demoTech.profileId],
        );

        await master.query("BEGIN;");
        try {
          await master.query("SET LOCAL ROLE postgres;");
          await master.query(
            `UPDATE public.technician_profiles
             SET rating = 2.50,
                 review_count = 4,
                 kyc_verified = FALSE,
                 verified_skills = '[]'::jsonb,
                 ai_suggested_skills = '[]'::jsonb
             WHERE profile_id = $1;`,
            [demoTech.profileId],
          );
          await master.query("COMMIT;");
        } catch (err) {
          await master.query("ROLLBACK;");
          throw err;
        }

        const reviewCountCheck = await master.query(
          "SELECT count(*)::int AS cnt FROM public.technician_reviews WHERE technician_profile_id = $1;",
          [demoTech.profileId],
        );
        assert.equal(reviewCountCheck.rows[0].cnt, 0);

        const resetAlignedRes = await demoClient.query("SELECT public.reset_demo_data() AS res;");
        assert.equal(resetAlignedRes.rows[0].res.success, true);
        assert.equal(resetAlignedRes.rows[0].res.repairs_deleted, 1);
        assert.equal(resetAlignedRes.rows[0].res.service_history_deleted, 1);
        assert.equal(resetAlignedRes.rows[0].res.reviews_deleted, 0);
        assert.equal(resetAlignedRes.rows[0].res.equipment_reset, 3);

        const demoShRemaining = await master.query(
          `SELECT count(*)::int AS cnt
           FROM public.service_history
           WHERE equipment_id = '00000000-0000-0000-0010-000000000001'::uuid;`,
        );
        assert.equal(
          demoShRemaining.rows[0].cnt,
          0,
          "reset_demo_data must purge demo service_history rows without 42501",
        );

        const techAfterReset = await master.query(
          `SELECT primary_facility_id, rating, review_count, kyc_verified, is_verified, verified_skills, ai_suggested_skills
           FROM public.technician_profiles
           WHERE profile_id = $1;`,
          [demoTech.profileId],
        );
        assert.equal(
          techAfterReset.rows[0].primary_facility_id,
          "00000000-0000-0000-0020-000000000001",
        );
        assert.equal(techAfterReset.rows[0].rating, null);
        assert.equal(techAfterReset.rows[0].review_count, 0);
        assert.equal(techAfterReset.rows[0].kyc_verified, true);
        assert.equal(techAfterReset.rows[0].is_verified, true);
        assert.deepEqual(techAfterReset.rows[0].verified_skills, [
          "Mahindra 575 DI specialist",
          "Hydraulics expert",
        ]);
        assert.deepEqual(techAfterReset.rows[0].ai_suggested_skills, [
          "Rotavator Gearbox Specialist",
        ]);

        // Repeat execution must remain idempotent with zero drift
        const resetIdempRes = await demoClient.query("SELECT public.reset_demo_data() AS res;");
        assert.equal(resetIdempRes.rows[0].res.success, true);
        assert.equal(resetIdempRes.rows[0].res.repairs_deleted, 0);
        assert.equal(resetIdempRes.rows[0].res.equipment_deleted, 0);
        assert.equal(resetIdempRes.rows[0].res.service_history_deleted, 0);
        assert.equal(resetIdempRes.rows[0].res.reviews_deleted, 0);
        assert.equal(resetIdempRes.rows[0].res.equipment_reset, 3);

        const nonDemoShRemaining = await master.query(
          "SELECT count(*)::int AS cnt FROM public.service_history WHERE equipment_id = $1;",
          [eq1Id],
        );
        assert.ok(
          nonDemoShRemaining.rows[0].cnt >= 1,
          "Non-demo service_history must remain intact after reset_demo_data",
        );

        const eq2Surviving = await master.query(
          "SELECT operating_hours FROM public.equipment WHERE id = $1;",
          [eq2Id],
        );
        assert.equal(
          eq2Surviving.rows[0].operating_hours,
          450,
          "Non-demo farmer equipment must be untouched by reset_demo_data",
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01D: Trilingual Dictionary Parity (en/hi/mr)
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01D: Trilingual M1 dictionary key parity & Devanagari completeness",
      () => {
        const enLeaves = getLeafEntries(PHASE15_DICTIONARIES.en);
        const hiLeaves = getLeafEntries(PHASE15_DICTIONARIES.hi);
        const mrLeaves = getLeafEntries(PHASE15_DICTIONARIES.mr);

        const enKeys = enLeaves.map(([k]) => k).sort();
        const hiKeys = hiLeaves.map(([k]) => k).sort();
        const mrKeys = mrLeaves.map(([k]) => k).sort();

        assert.deepEqual(hiKeys, enKeys, "Hindi Phase 15 keys must match English keys 1:1");
        assert.deepEqual(mrKeys, enKeys, "Marathi Phase 15 keys must match English keys 1:1");

        const devanagari = /[\u0900-\u097F]/;
        for (const [k, v] of hiLeaves) {
          assert.equal(typeof v, "string", `hi.${k} must be string`);
          assert.match(v, devanagari, `hi.${k} must contain Devanagari script`);
        }
        for (const [k, v] of mrLeaves) {
          assert.equal(typeof v, "string", `mr.${k} must be string`);
          assert.match(v, devanagari, `mr.${k} must contain Devanagari script`);
        }

        const baselineEn = fs.readFileSync(
          path.join(ROOT, "src/lib/i18n/dictionaries/en.ts"),
          "utf8",
        );
        assert.doesNotMatch(
          baselineEn,
          /\bphase15\b/,
          "Baseline i18n dictionary en.ts should stay clean from M1 keys",
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01E: TS/UI Contracts & Zero M2 Scope Leakage
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01E: TS/UI service contracts, pre-acceptance UI parity & zero M2 leak",
      () => {
        const repairSvc = fs.readFileSync(
          path.join(ROOT, "src/lib/services/repair-requests.ts"),
          "utf8",
        );
        const equipSvc = fs.readFileSync(path.join(ROOT, "src/lib/services/equipment.ts"), "utf8");
        const notesSvc = fs.readFileSync(
          path.join(ROOT, "src/lib/services/repair-notes.ts"),
          "utf8",
        );
        const tbStore = fs.readFileSync(path.join(ROOT, "src/lib/tb-store.ts"), "utf8");
        const techJobUi = fs.readFileSync(
          path.join(ROOT, "src/routes/technician/job/$id.tsx"),
          "utf8",
        );
        const migrationSql = fs.readFileSync(
          path.join(ROOT, "supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql"),
          "utf8",
        );

        // repair-requests.ts must not update equipment directly and must call server RPCs
        assert.doesNotMatch(repairSvc, /\.from\(\s*["']equipment["']\s*\)\.update\(/);
        for (const rpcName of [
          "submit_workshop_dropoff_repair",
          "create_breakdown_repair_request",
          "cancel_repair_request",
          "approve_repair_cancellation",
          "decline_repair_request",
          "complete_repair",
        ]) {
          assert.match(
            repairSvc,
            new RegExp(`\\.rpc\\(\\s*["']${rpcName}["']`),
            `Missing ${rpcName} RPC call`,
          );
        }

        // equipment.ts profile update may touch only photo_url, primary_crop, updated_at
        assert.match(equipSvc, /\.from\(\s*["']equipment["']\s*\)\s*\.update\(/);
        assert.doesNotMatch(equipSvc, /\.update\([^)]*operating_hours/);
        assert.doesNotMatch(equipSvc, /\.update\([^)]*is_immobile/);

        // REQUESTED pre-acceptance enforcement in notesSvc, tbStore, techJobUi
        assert.match(notesSvc, /status\s*===\s*["']REQUESTED["']/);
        assert.match(tbStore, /["']REQUESTED["']/);
        assert.match(techJobUi, /phase15\.preAcceptanceLock\.description/);

        // Zero M2 schema / DDL leaked into M1 migration (strip SQL comments before checking)
        const migrationDdlOnly = migrationSql
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/--[^\n]*/g, "");
        const forbiddenM2Tables = [
          "preventive_maintenance_rules",
          "preventive_service_packages",
          "external_maintenance_logs",
          "vidarbha_crop_advisories",
          "repair_checklist_items",
          "offline_mutation_receipts",
          "maintenance_profile",
        ];
        for (const pattern of forbiddenM2Tables) {
          assert.doesNotMatch(
            migrationDdlOnly,
            new RegExp(pattern, "i"),
            `Unexpected M2 leak matching ${pattern}`,
          );
        }

        // ---------------------------------------------------------------------
        // M1-HIGH-01 Client & UI Guard Contracts (R3 §11.2 Item 9 & §14 Task 4)
        // ---------------------------------------------------------------------
        const facilitiesSrc = fs.readFileSync(
          path.join(ROOT, "src/lib/services/facilities.ts"),
          "utf8",
        );
        const profileSrc = fs.readFileSync(path.join(ROOT, "src/lib/services/profile.ts"), "utf8");
        const tbSrc = fs.readFileSync(path.join(ROOT, "src/components/tb.tsx"), "utf8");
        const handoverSrc = fs.readFileSync(
          path.join(ROOT, "src/lib/services/handover.ts"),
          "utf8",
        );
        const farmerHandoverSrc = fs.readFileSync(
          path.join(ROOT, "src/components/handover/farmer-handover-card.tsx"),
          "utf8",
        );
        const farmerRepairSrc = fs.readFileSync(
          path.join(ROOT, "src/routes/farmer/repair/$id.tsx"),
          "utf8",
        );
        const adminRepairSrc = fs.readFileSync(
          path.join(ROOT, "src/routes/admin/repair/$id.tsx"),
          "utf8",
        );
        const profileUiSrc = fs.readFileSync(path.join(ROOT, "src/routes/profile.tsx"), "utf8");
        const manageWorkshopSrc = fs.readFileSync(
          path.join(ROOT, "src/components/workshop/ManageWorkshopDialog.tsx"),
          "utf8",
        );
        const adminFacSrc = fs.readFileSync(
          path.join(ROOT, "src/routes/admin/facilities.tsx"),
          "utf8",
        );

        // 1. isCallablePhone & formatFacilityPhoneDisplay unit contracts
        assert.match(facilitiesSrc, /export function isCallablePhone\(/);
        assert.match(facilitiesSrc, /export function formatFacilityPhoneDisplay\(/);

        const isCallablePhone = (phone) => {
          if (!phone || typeof phone !== "string") return false;
          const trimmed = phone.trim();
          if (trimmed === "" || trimmed.toUpperCase() === "REDACTED") return false;
          const digits = trimmed.replace(/\D/g, "");
          return digits.length >= 10;
        };

        const formatFacilityPhoneDisplay = (phone) => {
          if (!phone || typeof phone !== "string") return null;
          const trimmed = phone.trim();
          if (trimmed === "") return null;
          if (trimmed.toUpperCase() === "REDACTED") return "Contact Redacted";
          return trimmed;
        };

        assert.equal(isCallablePhone("REDACTED"), false);
        assert.equal(isCallablePhone("redacted"), false);
        assert.equal(isCallablePhone("  REDACTED  "), false);
        assert.equal(isCallablePhone(""), false);
        assert.equal(isCallablePhone("   "), false);
        assert.equal(isCallablePhone(null), false);
        assert.equal(isCallablePhone(undefined), false);
        assert.equal(isCallablePhone("12345"), false);
        assert.equal(isCallablePhone("982301122"), false); // 9 digits
        assert.equal(isCallablePhone("+919823011223"), true);
        assert.equal(isCallablePhone("+91-98230-11223"), true);
        assert.equal(isCallablePhone("9823011223"), true); // 10 digits

        assert.equal(formatFacilityPhoneDisplay("REDACTED"), "Contact Redacted");
        assert.equal(formatFacilityPhoneDisplay("redacted"), "Contact Redacted");
        assert.equal(formatFacilityPhoneDisplay("+919823011223"), "+919823011223");
        assert.equal(formatFacilityPhoneDisplay(null), null);
        assert.equal(formatFacilityPhoneDisplay(""), null);

        // 2. CallButton & UI component tel: guards
        assert.match(
          tbSrc,
          /isCallablePhone\(phone\)/,
          "CallButton must guard phone with isCallablePhone",
        );
        assert.doesNotMatch(
          tbSrc,
          /<a[^>]*href=\{`tel:\$\{phone\}\`\}/,
          "CallButton must not render unguarded tel: link",
        );
        assert.match(
          handoverSrc,
          /rawPhone.*REDACTED/,
          "handover.ts must filter REDACTED phone to null",
        );
        assert.match(
          farmerHandoverSrc,
          /REDACTED/,
          "farmer-handover-card.tsx must guard REDACTED phone",
        );
        assert.match(farmerRepairSrc, /isCallablePhone\(facilityDetail\?\.phone\)/);
        assert.doesNotMatch(
          farmerRepairSrc,
          /\.select\([^)]*owner_name[^)]*\)/,
          "farmer repair query must not select non-existent owner_name",
        );
        assert.doesNotMatch(
          adminRepairSrc,
          /\.select\([^)]*owner_name[^)]*\)/,
          "admin repair query must not select non-existent owner_name",
        );

        // 3. profile.ts error mapping
        assert.match(profileSrc, /export class AccountDeletionBlockedError/);
        assert.match(profileSrc, /FACILITY_SOLO_CLOSURE_REQUIRED/);
        assert.match(profileSrc, /FACILITY_OWNERSHIP_TRANSFER_REQUIRED/);
        assert.match(profileSrc, /FACILITY_ACTIVE_REPAIRS_EXIST/);
        assert.match(profileSrc, /FACILITY_UNRELEASED_CUSTODY_EXISTS/);
        assert.match(profileSrc, /FACILITY_ACTIVE_RESERVATIONS_EXIST/);
        assert.match(profileSrc, /CANNOT_DELETE_FACILITY_OWNER/);
        assert.match(profileSrc, /active repair requests or jobs in progress/);
        assert.match(profileSrc, /ACTIVE_REPAIRS_IN_PROGRESS/);

        // 4. facilities.ts exports & member count
        assert.match(facilitiesSrc, /export async function closeOwnedFacility/);
        assert.match(
          facilitiesSrc,
          /active_members_count:\s*memberCountMap\[fid\]\s*\?\?\s*0/,
          "facilities.ts must use ?? 0 for active_members_count",
        );
        assert.match(facilitiesSrc, /FACILITY_CLOSED/);

        // 5. UI components D1 governance and closed workshop rendering
        assert.match(profileUiSrc, /D1 Governance/);
        assert.match(profileUiSrc, /to="\/technician"/);
        assert.match(manageWorkshopSrc, /Close Workshop Permanently/);
        assert.match(manageWorkshopSrc, /closeOwnedFacility/);
        assert.match(manageWorkshopSrc, /typedCloseName/);
        assert.match(manageWorkshopSrc, /Contact Redacted/);
        assert.match(adminFacSrc, /Closed \/ Inactive/);
        assert.match(adminFacSrc, /Workshop Closed \(No Active Owner\)/);
        assert.match(adminFacSrc, /disabled=\{isUpdating \|\| !fac\.is_active\}/);
        assert.match(adminFacSrc, /Archived Bay Capacity/);

        // 6. phase15.ts facilityGovernance i18n parity
        const enGov = PHASE15_DICTIONARIES.en.phase15.facilityGovernance;
        const hiGov = PHASE15_DICTIONARIES.hi.phase15.facilityGovernance;
        const mrGov = PHASE15_DICTIONARIES.mr.phase15.facilityGovernance;

        assert.ok(enGov, "en must have facilityGovernance dictionary");
        assert.ok(hiGov, "hi must have facilityGovernance dictionary");
        assert.ok(mrGov, "mr must have facilityGovernance dictionary");

        const enGovKeys = Object.keys(enGov).sort();
        const hiGovKeys = Object.keys(hiGov).sort();
        const mrGovKeys = Object.keys(mrGov).sort();

        assert.deepEqual(
          hiGovKeys,
          enGovKeys,
          "Hindi facilityGovernance keys must match English 1:1",
        );
        assert.deepEqual(
          mrGovKeys,
          enGovKeys,
          "Marathi facilityGovernance keys must match English 1:1",
        );

        const devanagariPattern = /[\u0900-\u097F]/;
        for (const [k, v] of Object.entries(hiGov)) {
          assert.equal(typeof v, "string", `hi.facilityGovernance.${k} must be string`);
          assert.match(
            v,
            devanagariPattern,
            `hi.facilityGovernance.${k} must contain Devanagari script`,
          );
        }
        for (const [k, v] of Object.entries(mrGov)) {
          assert.equal(typeof v, "string", `mr.facilityGovernance.${k} must be string`);
          assert.match(
            v,
            devanagariPattern,
            `mr.facilityGovernance.${k} must contain Devanagari script`,
          );
        }
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01F: M1-CRIT-01 Ownership Alignment, Preflight, Boundaries & Idempotency
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01F: M1-CRIT-01 ownership alignment, grantor parity, preflight contracts, privilege boundaries & fail-closed checks",
      async (subT) => {
        const aligned4Tables = [
          "equipment",
          "service_history",
          "technician_profiles",
          "technician_reviews",
        ];
        const m1New2Tables = ["equipment_hour_logs", "equipment_hour_corrections"];
        const m2New4Tables = [
          "preventive_maintenance_rules",
          "vidarbha_crop_advisories",
          "external_maintenance_logs",
          "preventive_alert_states",
        ];
        const m3New1Table = ["preventive_service_packages"];
        const m4New2Tables = ["checklist_templates", "repair_checklist_items"];
        const m5New1Table = ["offline_mutation_receipts"];
        const excluded19Tables = [
          "facility_bay_reservations",
          "facility_memberships",
          "notifications",
          "profile_auth_secrets",
          "profile_contacts",
          "profiles",
          "quote_items",
          "quotes",
          "repair_assignment_history",
          "repair_dispatch_locations",
          "repair_facilities",
          "repair_messages",
          "repair_notes",
          "repair_requests",
          "repair_timeline",
          "service_centre_part_requests",
          "service_centre_part_sales",
          "service_centre_parts",
          "service_centre_stock_audit",
        ];
        const m1Routines19 = [
          "admin_moderate_equipment_hours",
          "approve_repair_cancellation",
          "cancel_repair_request",
          "complete_repair",
          "create_breakdown_repair_request",
          "decline_repair_request",
          "delete_user_account",
          "fn_log_initial_equipment_hours",
          "fn_sync_equipment_immobility",
          "guard_equipment_hour_corrections_mutation",
          "guard_equipment_hour_logs_mutation",
          "guard_equipment_mutation",
          "handle_new_user",
          "notify_admin_on_technician_registration",
          "record_equipment_hours",
          "request_equipment_hour_correction",
          "reset_demo_data",
          "review_equipment_hour_correction",
          "submit_workshop_dropoff_repair",
        ];

        // 1. Catalog ownership, RLS flags, resolved grantors & untouched excluded table parity
        const tableRes = await master.query(
          `SELECT
             c.relname AS table_name,
             r_own.rolname AS table_owner,
             c.relrowsecurity,
             c.relforcerowsecurity,
             COALESCE(
               (
                 SELECT count(*)::int
                 FROM pg_catalog.pg_policies pol
                 WHERE pol.schemaname = 'public'
                   AND pol.tablename = c.relname
               ),
               0
             ) AS policy_count,
             COALESCE(
               (
                 SELECT pg_catalog.jsonb_agg(
                   pg_catalog.jsonb_build_object(
                     'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
                     'grantor', COALESCE(r_grantor.rolname, a.grantor::text),
                     'privilege', a.privilege_type,
                     'is_grantable', a.is_grantable
                   )
                   ORDER BY
                     CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE COALESCE(r_g.rolname, a.grantee::text) END,
                     a.privilege_type
                 )
                 FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
                 LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
                 LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
                 WHERE a.grantee <> c.relowner
               ),
               '[]'::jsonb
             ) AS non_owner_acls,
             pg_catalog.has_table_privilege('service_role', c.oid, 'SELECT') AS sr_sel,
             pg_catalog.has_table_privilege('service_role', c.oid, 'INSERT') AS sr_ins,
             pg_catalog.has_table_privilege('service_role', c.oid, 'UPDATE') AS sr_upd,
             pg_catalog.has_table_privilege('service_role', c.oid, 'DELETE') AS sr_del
           FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_catalog.pg_roles r_own ON r_own.oid = c.relowner
           WHERE n.nspname = 'public'
             AND c.relkind IN ('r', 'p')
           ORDER BY c.relname;`,
        );
        const tableByName = new Map(tableRes.rows.map((row) => [row.table_name, row]));
        assert.equal(tableByName.size, 33, "Expected exact 33 RLS-protected public tables");
        for (const row of tableRes.rows) {
          assert.equal(row.relrowsecurity, true, `public.${row.table_name} must enable RLS`);
          assert.ok(
            row.policy_count >= 1,
            `public.${row.table_name} must define at least 1 RLS policy`,
          );
        }

        for (const name of [
          ...aligned4Tables,
          ...m1New2Tables,
          ...m2New4Tables,
          ...m3New1Table,
          ...m4New2Tables,
          ...m5New1Table,
        ]) {
          const row = tableByName.get(name);
          assert.ok(row, `Missing expected aligned/M1/M2/M3/M4/M5 table public.${name}`);
          assert.equal(row.table_owner, "postgres", `public.${name} must be owned by postgres`);
          assert.equal(row.relrowsecurity, true, `public.${name} must enable RLS`);
          assert.equal(row.relforcerowsecurity, false, `public.${name} must keep FORCE RLS false`);
          for (const acl of row.non_owner_acls) {
            assert.equal(
              acl.grantor,
              "postgres",
              `Non-owner ACL grantor on public.${name} (${acl.grantee}:${acl.privilege}) must resolve to postgres`,
            );
          }
        }

        // Exact M1 hour + M2 + M3 + M4 + M5 table ACL masks (authenticated SELECT only; zero service_role/anon/PUBLIC)
        for (const name of [
          ...m1New2Tables,
          ...m2New4Tables,
          ...m3New1Table,
          ...m4New2Tables,
          ...m5New1Table,
        ]) {
          const row = tableByName.get(name);
          const acls = row.non_owner_acls;
          assert.deepEqual(
            acls,
            [
              {
                grantee: "authenticated",
                grantor: "postgres",
                privilege: "SELECT",
                is_grantable: false,
              },
            ],
            `public.${name} must strictly restrict non-owner ACLs to authenticated SELECT`,
          );
          assert.equal(row.sr_ins, false, `service_role must lack table INSERT on public.${name}`);
          assert.equal(row.sr_upd, false, `service_role must lack table UPDATE on public.${name}`);
          assert.equal(row.sr_del, false, `service_role must lack table DELETE on public.${name}`);
        }

        // Aligned tables preserve revoked UPDATE/DELETE boundaries for service_role & authenticated
        for (const name of ["equipment", "service_history", "technician_reviews"]) {
          const row = tableByName.get(name);
          assert.equal(row.sr_upd, false, `service_role must lack table UPDATE on public.${name}`);
          assert.equal(row.sr_del, false, `service_role must lack table DELETE on public.${name}`);
        }
        assert.equal(
          tableByName.get("technician_profiles").sr_upd,
          false,
          "service_role must lack table-wide UPDATE on public.technician_profiles",
        );

        // Column attacl grantor parity on equipment (3 cols) & technician_profiles (18 cols)
        const colAclRes = await master.query(
          `SELECT
             c.relname AS table_name,
             att.attname AS column_name,
             a.privilege_type,
             COALESCE(r_g.rolname, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::text END) AS grantee,
             COALESCE(r_grantor.rolname, a.grantor::text) AS grantor
           FROM pg_catalog.pg_attribute att
           JOIN pg_catalog.pg_class c ON c.oid = att.attrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
           LEFT JOIN pg_catalog.pg_roles r_g ON r_g.oid = a.grantee
           LEFT JOIN pg_catalog.pg_roles r_grantor ON r_grantor.oid = a.grantor
           WHERE n.nspname = 'public'
             AND c.relname IN ('equipment', 'technician_profiles')
             AND att.attnum > 0
             AND NOT att.attisdropped
             AND att.attacl IS NOT NULL
           ORDER BY c.relname, att.attname, grantee, a.privilege_type;`,
        );
        const eqColAcls = colAclRes.rows.filter((r) => r.table_name === "equipment");
        assert.deepEqual(
          eqColAcls,
          ["maintenance_profile", "photo_url", "primary_crop", "updated_at"].map((column_name) => ({
            table_name: "equipment",
            column_name,
            privilege_type: "UPDATE",
            grantee: "authenticated",
            grantor: "postgres",
          })),
          "public.equipment column ACLs must grant UPDATE strictly to authenticated with grantor = postgres",
        );
        const eqMaintPriv = (
          await master.query(
            `SELECT
               pg_catalog.has_column_privilege('authenticated', 'public.equipment', 'maintenance_profile', 'SELECT') AS auth_sel,
               pg_catalog.has_column_privilege('authenticated', 'public.equipment', 'maintenance_profile', 'UPDATE') AS auth_upd;`,
          )
        ).rows[0];
        assert.equal(
          eqMaintPriv.auth_sel,
          true,
          "authenticated must have SELECT on maintenance_profile",
        );
        assert.equal(
          eqMaintPriv.auth_upd,
          true,
          "authenticated must have UPDATE on maintenance_profile",
        );

        const tpColAcls = colAclRes.rows.filter((r) => r.table_name === "technician_profiles");
        assert.ok(tpColAcls.length > 0, "Expected column ACL entries on technician_profiles");
        for (const acl of tpColAcls) {
          assert.equal(
            acl.grantor,
            "postgres",
            `Column ${acl.column_name} grantor on technician_profiles must resolve to postgres`,
          );
        }

        const tpPrivRes = await master.query(
          `SELECT
             col,
             pg_catalog.has_column_privilege('service_role', 'public.technician_profiles', col, 'UPDATE') AS sr_upd,
             pg_catalog.has_column_privilege('authenticated', 'public.technician_profiles', col, 'UPDATE') AS auth_upd
           FROM pg_catalog.unnest(ARRAY[
             'is_verified', 'kyc_verified', 'kyc_verified_at', 'kyc_verified_by',
             'kyc_document_type', 'kyc_masked_id', 'kyc_remarks', 'verified_skills',
             'ai_suggested_skills', 'rating', 'review_count', 'jobs_completed',
             'workshop_name', 'phone', 'brands', 'skills', 'is_available',
             'distance_km', 'eta_minutes', 'primary_facility_id', 'updated_at'
           ]) AS col;`,
        );
        const protectedTpCols = new Set([
          "is_verified",
          "kyc_verified",
          "kyc_verified_at",
          "kyc_verified_by",
          "kyc_document_type",
          "kyc_masked_id",
          "kyc_remarks",
          "verified_skills",
          "ai_suggested_skills",
          "rating",
          "review_count",
          "jobs_completed",
        ]);
        for (const r of tpPrivRes.rows) {
          if (protectedTpCols.has(r.col)) {
            assert.equal(r.sr_upd, false, `service_role must NOT update protected ${r.col}`);
            assert.equal(r.auth_upd, false, `authenticated must NOT update protected ${r.col}`);
          } else {
            assert.equal(r.sr_upd, true, `service_role must retain UPDATE on ${r.col}`);
            assert.equal(r.auth_upd, true, `authenticated must retain UPDATE on ${r.col}`);
          }
        }

        // Untouched 19 pre-M1 tables & drop_off_receipt_seq retain service_role DML / USAGE parity
        for (const name of excluded19Tables) {
          const row = tableByName.get(name);
          assert.ok(row, `Missing untouched pre-M1 table public.${name}`);
          assert.equal(row.relrowsecurity, true);
          assert.equal(row.relforcerowsecurity, false);
          assert.equal(
            row.sr_sel && row.sr_ins && row.sr_upd && row.sr_del,
            true,
            `Excluded pre-M1 table public.${name} must retain full service_role DML parity`,
          );
        }

        const seqRes = await master.query(
          `SELECT
             pg_catalog.has_sequence_privilege('service_role', c.oid, 'USAGE') AS sr_use,
             pg_catalog.has_sequence_privilege('service_role', c.oid, 'SELECT') AS sr_sel,
             pg_catalog.has_sequence_privilege('postgres', c.oid, 'USAGE') AS pg_use,
             pg_catalog.has_sequence_privilege('authenticated', c.oid, 'USAGE') AS auth_use,
             pg_catalog.has_sequence_privilege('anon', c.oid, 'USAGE') AS anon_use
           FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public'
             AND c.relname = 'drop_off_receipt_seq'
             AND c.relkind = 'S';`,
        );
        assert.equal(seqRes.rows.length, 1, "drop_off_receipt_seq sequence must exist");
        assert.equal(seqRes.rows[0].sr_use, true, "service_role must retain sequence USAGE");
        assert.equal(seqRes.rows[0].sr_sel, true, "service_role must retain sequence SELECT");
        assert.equal(seqRes.rows[0].pg_use, true, "postgres must retain sequence USAGE");
        assert.equal(seqRes.rows[0].auth_use, true, "authenticated must retain sequence USAGE");
        assert.equal(seqRes.rows[0].anon_use, false, "anon must lack sequence USAGE");

        // 19 M1 routines owned by postgres with search_path='' and active boundary triggers intact
        const procRes = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.proconfig,
             (p.prorettype = 'pg_catalog.trigger'::regtype) AS is_trigger,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('supabase_auth_admin', p.oid, 'EXECUTE') AS auth_admin_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             COALESCE(
               (
                 SELECT pg_catalog.jsonb_agg(DISTINCT COALESCE(rg.rolname::text, a.grantor::text))
                 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                 LEFT JOIN pg_catalog.pg_roles rg ON rg.oid = a.grantor
                 WHERE a.grantee <> p.proowner
               ),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m1Routines19],
        );
        assert.equal(procRes.rows.length, 19, "Expected all 19 M1 routines in public schema");
        for (const fn of procRes.rows) {
          assert.equal(fn.fn_owner, "postgres", `${fn.proname} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${fn.proname} must pin SET search_path = ''`,
          );
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${fn.proname} non-owner ACL grantor must be postgres`);
          }
          if (
            !fn.is_trigger ||
            fn.proname === "handle_new_user" ||
            fn.proname === "notify_admin_on_technician_registration"
          ) {
            assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${fn.proname}`);
            assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${fn.proname}`);
          }
          if (fn.proname === "handle_new_user") {
            assert.equal(fn.auth_exec, false, "authenticated must lack EXECUTE on handle_new_user");
            assert.equal(
              fn.auth_admin_exec,
              true,
              "supabase_auth_admin must retain EXECUTE on handle_new_user",
            );
          }
          if (fn.proname === "notify_admin_on_technician_registration") {
            assert.equal(
              fn.auth_exec,
              false,
              "authenticated must lack EXECUTE on notify_admin_on_technician_registration",
            );
          }
        }

        // 7 M1-HIGH-01 routines owned by postgres with search_path='' and expected SECDEF/INVOKER
        const m1High01Routines7 = [
          "guard_facility_drop_off_approval",
          "close_owned_facility",
          "delete_user_account",
          "transfer_facility_ownership",
          "invite_technician_to_facility",
          "accept_facility_invitation",
          "reset_demo_data",
        ];
        const procResH01 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.proconfig,
             p.prosecdef,
             (p.prorettype = 'pg_catalog.trigger'::regtype) AS is_trigger,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             COALESCE(
               (
                 SELECT pg_catalog.jsonb_agg(DISTINCT COALESCE(rg.rolname::text, a.grantor::text))
                 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                 LEFT JOIN pg_catalog.pg_roles rg ON rg.oid = a.grantor
                 WHERE a.grantee <> p.proowner
               ),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m1High01Routines7],
        );
        assert.equal(
          procResH01.rows.length,
          7,
          "All 7 M1-HIGH-01 routines must exist in public schema",
        );
        for (const fn of procResH01.rows) {
          assert.equal(fn.fn_owner, "postgres", `${fn.proname} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${fn.proname} must pin SET search_path = ''`,
          );
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${fn.proname} non-owner ACL grantor must be postgres`);
          }
          if (fn.proname === "guard_facility_drop_off_approval") {
            assert.equal(
              fn.prosecdef,
              false,
              "guard_facility_drop_off_approval must be SECURITY INVOKER",
            );
          } else {
            assert.equal(fn.prosecdef, true, `${fn.proname} must be SECURITY DEFINER`);
          }
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${fn.proname}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${fn.proname}`);
        }

        // 6 M1-HIGH-02 routines owned by postgres with search_path='' and expected SECDEF/INVOKER
        const m1High02Routines6 = [
          "guard_repair_request_status_transition",
          "complete_repair",
          "create_quote_atomic",
          "request_service_centre_part",
          "record_load_test_signoff",
          "claim_repair_visual_diagnostic",
        ];
        const procResH02 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.proconfig,
             p.prosecdef,
             (p.prorettype = 'pg_catalog.trigger'::regtype) AS is_trigger,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             COALESCE(
               (
                 SELECT pg_catalog.jsonb_agg(DISTINCT COALESCE(rg.rolname::text, a.grantor::text))
                 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                 LEFT JOIN pg_catalog.pg_roles rg ON rg.oid = a.grantor
                 WHERE a.grantee <> p.proowner
               ),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m1High02Routines6],
        );
        assert.equal(
          procResH02.rows.length,
          6,
          "All 6 M1-HIGH-02 routines must exist in public schema",
        );
        for (const fn of procResH02.rows) {
          assert.equal(fn.fn_owner, "postgres", `${fn.proname} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${fn.proname} must pin SET search_path = ''`,
          );
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${fn.proname} non-owner ACL grantor must be postgres`);
          }
          if (fn.proname === "guard_repair_request_status_transition") {
            assert.equal(
              fn.prosecdef,
              false,
              "guard_repair_request_status_transition must be SECURITY INVOKER",
            );
          } else {
            assert.equal(fn.prosecdef, true, `${fn.proname} must be SECURITY DEFINER`);
          }
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${fn.proname}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${fn.proname}`);
        }

        // 3 M1-MED-01/02/03 routines (#50) owned by postgres with search_path='', SECURITY DEFINER,
        // and EXECUTE granted to BOTH authenticated AND service_role (anon/PUBLIC revoked).
        const m1MedRoutines3 = ["decline_repair_request", "reset_demo_data", "delete_user_account"];
        const procResMed = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.proconfig,
             p.prosecdef,
             (p.prorettype = 'pg_catalog.trigger'::regtype) AS is_trigger,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             COALESCE(
               (
                 SELECT pg_catalog.jsonb_agg(DISTINCT COALESCE(rg.rolname::text, a.grantor::text))
                 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                 LEFT JOIN pg_catalog.pg_roles rg ON rg.oid = a.grantor
                 WHERE a.grantee <> p.proowner
               ),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m1MedRoutines3],
        );
        assert.equal(
          procResMed.rows.length,
          3,
          "All 3 M1-MED routines (#50) must exist in public schema",
        );
        for (const fn of procResMed.rows) {
          assert.equal(fn.fn_owner, "postgres", `${fn.proname} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${fn.proname} must pin SET search_path = ''`,
          );
          assert.equal(fn.prosecdef, true, `${fn.proname} must be SECURITY DEFINER`);
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${fn.proname}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${fn.proname}`);
          assert.equal(fn.auth_exec, true, `authenticated must have EXECUTE on ${fn.proname}`);
          assert.equal(fn.sr_exec, true, `service_role must have EXECUTE on ${fn.proname}`);
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${fn.proname} non-owner ACL grantor must be postgres`);
          }
        }

        // 11 M2 routines (#51) owned by postgres with search_path='', PUBLIC/anon revoked & exact grants
        const m2Routines11Spec = [
          { name: "guard_equipment_mutation", secdef: false, auth: false, sr: false },
          {
            name: "guard_external_maintenance_logs_mutation",
            secdef: false,
            auth: false,
            sr: false,
          },
          {
            name: "fn_resolve_preventive_alerts_on_service_history",
            secdef: true,
            auth: false,
            sr: false,
          },
          { name: "resolve_maintenance_profile", secdef: false, auth: true, sr: true },
          { name: "evaluate_equipment_maintenance_alerts", secdef: true, auth: true, sr: true },
          { name: "snooze_preventive_alert", secdef: true, auth: true, sr: false },
          { name: "record_external_maintenance", secdef: true, auth: true, sr: false },
          { name: "get_equipment_vidarbha_advisories", secdef: true, auth: true, sr: true },
          { name: "admin_moderate_equipment_hours", secdef: true, auth: true, sr: false },
          { name: "reset_demo_data", secdef: true, auth: true, sr: true },
          { name: "delete_user_account", secdef: true, auth: true, sr: true },
        ];
        const procResM2 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.proconfig,
             p.prosecdef,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             COALESCE(
               (
                 SELECT pg_catalog.jsonb_agg(DISTINCT COALESCE(rg.rolname::text, a.grantor::text))
                 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                 LEFT JOIN pg_catalog.pg_roles rg ON rg.oid = a.grantor
                 WHERE a.grantee <> p.proowner
               ),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m2Routines11Spec.map((s) => s.name)],
        );
        assert.equal(
          procResM2.rows.length,
          11,
          "All 11 M2 (#51) routines must exist in public schema",
        );
        for (const spec of m2Routines11Spec) {
          const fn = procResM2.rows.find((row) => row.proname === spec.name);
          assert.ok(fn, `Missing M2 routine ${spec.name}`);
          assert.equal(fn.fn_owner, "postgres", `${spec.name} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${spec.name} must pin SET search_path = ''`,
          );
          assert.equal(fn.prosecdef, spec.secdef, `${spec.name} prosecdef mismatch`);
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${spec.name}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${spec.name}`);
          if (spec.auth) {
            assert.equal(fn.auth_exec, true, `authenticated must have EXECUTE on ${spec.name}`);
          }
          if (spec.sr) {
            assert.equal(fn.sr_exec, true, `service_role must have EXECUTE on ${spec.name}`);
          }
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${spec.name} non-owner ACL grantor must be postgres`);
          }
        }

        const trgResM2 = await master.query(
          `SELECT t.tgname, t.tgenabled, r.rolname AS fn_owner
           FROM pg_catalog.pg_trigger t
           JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE NOT t.tgisinternal
             AND n.nspname = 'public'
             AND (
               (c.relname = 'external_maintenance_logs' AND t.tgname = 'trg_guard_external_maintenance_logs_mutation')
               OR (c.relname = 'service_history' AND t.tgname = 'trg_resolve_preventive_alerts_on_service_history')
             );`,
        );
        assert.equal(trgResM2.rows.length, 2, "Both M2 triggers must exist on public tables");
        for (const trg of trgResM2.rows) {
          assert.equal(trg.tgenabled, "O", `M2 trigger ${trg.tgname} must stay enabled ('O')`);
          assert.equal(trg.fn_owner, "postgres", `M2 trigger ${trg.tgname} owner must be postgres`);
        }

        const m3Routines10Spec = [
          { name: "fn_validate_preventive_package", secdef: true, auth: false, sr: false },
          {
            name: "guard_repair_request_preventive_columns",
            secdef: false,
            auth: false,
            sr: false,
          },
          { name: "fn_unlink_cancelled_preventive_alert", secdef: true, auth: false, sr: false },
          { name: "book_preventive_service_package", secdef: true, auth: true, sr: true },
          { name: "release_cancelled_workshop_equipment", secdef: true, auth: true, sr: true },
          { name: "submit_workshop_dropoff_repair", secdef: true, auth: true, sr: true },
          { name: "cancel_repair_request", secdef: true, auth: true, sr: false },
          { name: "approve_repair_cancellation", secdef: true, auth: true, sr: false },
          { name: "reset_demo_data", secdef: true, auth: true, sr: true },
          { name: "delete_user_account", secdef: true, auth: true, sr: true },
        ];
        const procResM3 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.prosecdef,
             p.proconfig,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
             COALESCE(
               (SELECT pg_catalog.jsonb_agg(DISTINCT g.rolname)
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
                JOIN pg_catalog.pg_roles g ON g.oid = a.grantor
                WHERE a.grantee <> p.proowner),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m3Routines10Spec.map((s) => s.name)],
        );
        assert.equal(
          procResM3.rows.length,
          10,
          "All 10 M3 (#52) routines must exist in public schema",
        );
        for (const spec of m3Routines10Spec) {
          const fn = procResM3.rows.find((row) => row.proname === spec.name);
          assert.ok(fn, `Missing M3 routine ${spec.name}`);
          assert.equal(fn.fn_owner, "postgres", `${spec.name} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${spec.name} must pin SET search_path = ''`,
          );
          assert.equal(fn.prosecdef, spec.secdef, `${spec.name} prosecdef mismatch`);
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${spec.name}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${spec.name}`);
          if (spec.auth) {
            assert.equal(fn.auth_exec, true, `authenticated must have EXECUTE on ${spec.name}`);
          }
          if (spec.sr) {
            assert.equal(fn.sr_exec, true, `service_role must have EXECUTE on ${spec.name}`);
          }
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${spec.name} non-owner ACL grantor must be postgres`);
          }
        }

        const trgResM3 = await master.query(
          `SELECT t.tgname, t.tgenabled, r.rolname AS fn_owner
           FROM pg_catalog.pg_trigger t
           JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE NOT t.tgisinternal
             AND n.nspname = 'public'
             AND (
               (c.relname = 'preventive_service_packages' AND t.tgname = 'trg_validate_preventive_package')
               OR (c.relname = 'repair_requests' AND t.tgname = 'trg_guard_repair_request_preventive_columns')
               OR (c.relname = 'repair_requests' AND t.tgname = 'trg_unlink_cancelled_preventive_alert')
             );`,
        );
        assert.equal(trgResM3.rows.length, 3, "All 3 M3 triggers must exist on public tables");
        for (const trg of trgResM3.rows) {
          assert.equal(trg.tgenabled, "O", `M3 trigger ${trg.tgname} must stay enabled ('O')`);
          assert.equal(trg.fn_owner, "postgres", `M3 trigger ${trg.tgname} owner must be postgres`);
        }

        // 7 M4 routines (#53) owned by postgres with search_path='', PUBLIC/anon revoked & exact grants
        const m4Routines7Spec = [
          { name: "seed_repair_checklist", secdef: true, auth: true, sr: false },
          { name: "update_repair_checklist_item", secdef: true, auth: true, sr: false },
          { name: "add_custom_checklist_item", secdef: true, auth: true, sr: false },
          { name: "get_repair_checklist", secdef: true, auth: true, sr: false },
          { name: "complete_repair", secdef: true, auth: true, sr: false },
          { name: "reset_demo_data", secdef: true, auth: true, sr: true },
          { name: "delete_user_account", secdef: true, auth: true, sr: true },
        ];
        const procResM4 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.prosecdef,
             p.proconfig,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
             COALESCE(
               (SELECT pg_catalog.jsonb_agg(DISTINCT g.rolname)
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
                JOIN pg_catalog.pg_roles g ON g.oid = a.grantor
                WHERE a.grantee <> p.proowner),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m4Routines7Spec.map((s) => s.name)],
        );
        assert.equal(
          procResM4.rows.length,
          7,
          "All 7 M4 (#53) routines must exist in public schema",
        );
        for (const spec of m4Routines7Spec) {
          const fn = procResM4.rows.find((row) => row.proname === spec.name);
          assert.ok(fn, `Missing M4 routine ${spec.name}`);
          assert.equal(fn.fn_owner, "postgres", `${spec.name} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${spec.name} must pin SET search_path = ''`,
          );
          assert.equal(fn.prosecdef, spec.secdef, `${spec.name} prosecdef mismatch`);
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${spec.name}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${spec.name}`);
          if (spec.auth) {
            assert.equal(fn.auth_exec, true, `authenticated must have EXECUTE on ${spec.name}`);
          }
          if (spec.sr) {
            assert.equal(fn.sr_exec, true, `service_role must have EXECUTE on ${spec.name}`);
          }
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${spec.name} non-owner ACL grantor must be postgres`);
          }
        }

        // 5 M5 routines (#54) owned by postgres with search_path='', PUBLIC/anon revoked & exact grants
        const m5Routines5Spec = [
          { name: "replay_offline_checklist_item", secdef: true, auth: true, sr: false },
          { name: "replay_offline_repair_note", secdef: true, auth: true, sr: false },
          { name: "prune_old_offline_mutation_receipts", secdef: true, auth: true, sr: false },
          { name: "reset_demo_data", secdef: true, auth: true, sr: true },
          { name: "delete_user_account", secdef: true, auth: true, sr: true },
        ];
        const procResM5 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.prosecdef,
             p.proconfig,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
             COALESCE(
               (SELECT pg_catalog.jsonb_agg(DISTINCT g.rolname)
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
                JOIN pg_catalog.pg_roles g ON g.oid = a.grantor
                WHERE a.grantee <> p.proowner),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m5Routines5Spec.map((s) => s.name)],
        );
        assert.equal(
          procResM5.rows.length,
          5,
          "All 5 M5 (#54) routines must exist in public schema",
        );
        for (const spec of m5Routines5Spec) {
          const fn = procResM5.rows.find((row) => row.proname === spec.name);
          assert.ok(fn, `Missing M5 routine ${spec.name}`);
          assert.equal(fn.fn_owner, "postgres", `${spec.name} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${spec.name} must pin SET search_path = ''`,
          );
          assert.equal(fn.prosecdef, spec.secdef, `${spec.name} prosecdef mismatch`);
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${spec.name}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${spec.name}`);
          if (spec.auth) {
            assert.equal(fn.auth_exec, true, `authenticated must have EXECUTE on ${spec.name}`);
          }
          if (spec.sr) {
            assert.equal(fn.sr_exec, true, `service_role must have EXECUTE on ${spec.name}`);
          }
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${spec.name} non-owner ACL grantor must be postgres`);
          }
        }

        // 15 M7 routines (#55) owned by postgres with search_path='', PUBLIC/anon revoked & exact grants
        const m7Routines15Spec = [
          { name: "guard_equipment_mutation", secdef: false, auth: false, sr: false },
          {
            name: "guard_external_maintenance_logs_mutation",
            secdef: false,
            auth: false,
            sr: false,
          },
          { name: "evaluate_equipment_maintenance_alerts", secdef: true, auth: true, sr: true },
          { name: "delete_farmer_equipment", secdef: true, auth: true, sr: false },
          { name: "amend_farmer_external_maintenance", secdef: true, auth: true, sr: false },
          { name: "delete_farmer_external_maintenance", secdef: true, auth: true, sr: false },
          { name: "update_technician_self_profile", secdef: true, auth: true, sr: false },
          { name: "admin_list_farmers", secdef: true, auth: true, sr: false },
          { name: "admin_get_farmer_detail", secdef: true, auth: true, sr: false },
          { name: "admin_save_preventive_rule", secdef: true, auth: true, sr: true },
          { name: "admin_save_vidarbha_advisory", secdef: true, auth: true, sr: true },
          { name: "admin_save_preventive_package", secdef: true, auth: true, sr: true },
          { name: "admin_save_checklist_template", secdef: true, auth: true, sr: true },
          { name: "admin_delete_catalog_item", secdef: true, auth: true, sr: true },
          { name: "reset_demo_data", secdef: true, auth: true, sr: true },
        ];
        const procResM7 = await master.query(
          `SELECT
             p.proname,
             r.rolname AS fn_owner,
             p.prosecdef,
             p.proconfig,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             EXISTS (
               SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
             COALESCE(
               (SELECT pg_catalog.jsonb_agg(DISTINCT g.rolname)
                FROM pg_catalog.aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) a
                JOIN pg_catalog.pg_roles g ON g.oid = a.grantor
                WHERE a.grantee <> p.proowner),
               '[]'::jsonb
             ) AS acl_grantors
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE n.nspname = 'public'
             AND p.proname = ANY($1::text[])
           ORDER BY p.proname;`,
          [m7Routines15Spec.map((s) => s.name)],
        );
        assert.equal(
          procResM7.rows.length,
          15,
          "All 15 M7 (#55) routines must exist in public schema",
        );
        for (const spec of m7Routines15Spec) {
          const fn = procResM7.rows.find((row) => row.proname === spec.name);
          assert.ok(fn, `Missing M7 routine ${spec.name}`);
          assert.equal(fn.fn_owner, "postgres", `${spec.name} must be owned by postgres`);
          assert.ok(
            Array.isArray(fn.proconfig) &&
              fn.proconfig.some((e) => e === 'search_path=""' || e === "search_path="),
            `${spec.name} must pin SET search_path = ''`,
          );
          assert.equal(fn.prosecdef, spec.secdef, `${spec.name} prosecdef mismatch`);
          assert.equal(fn.anon_exec, false, `anon must lack EXECUTE on ${spec.name}`);
          assert.equal(fn.public_exec, false, `PUBLIC must lack EXECUTE on ${spec.name}`);
          if (spec.auth) {
            assert.equal(fn.auth_exec, true, `authenticated must have EXECUTE on ${spec.name}`);
          }
          if (spec.sr) {
            assert.equal(fn.sr_exec, true, `service_role must have EXECUTE on ${spec.name}`);
          }
          for (const g of fn.acl_grantors) {
            assert.equal(g, "postgres", `${spec.name} non-owner ACL grantor must be postgres`);
          }
        }

        const trgRes = await master.query(
          `SELECT n.nspname, c.relname, t.tgname, t.tgenabled, p.proname, r.rolname AS fn_owner
           FROM pg_catalog.pg_trigger t
           JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
           JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
           WHERE NOT t.tgisinternal
             AND (
               (n.nspname = 'auth' AND c.relname = 'users' AND t.tgname = 'on_auth_user_created')
               OR (n.nspname = 'public' AND c.relname = 'technician_profiles' AND t.tgname = 'trg_notify_admin_on_technician_registration')
               OR (n.nspname = 'public' AND c.relname = 'technician_reviews' AND t.tgname = 'trg_recalculate_technician_rating')
               OR (n.nspname = 'public' AND c.relname = 'equipment' AND t.tgname = 'trg_guard_equipment_mutation')
               OR (n.nspname = 'public' AND c.relname = 'repair_requests' AND t.tgname = 'trg_sync_equipment_immobility')
               OR (n.nspname = 'public' AND c.relname = 'repair_facilities' AND t.tgname = 'trg_guard_facility_drop_off_approval')
               OR (n.nspname = 'public' AND c.relname = 'repair_requests' AND t.tgname = 'trg_guard_repair_request_status_transition')
             );`,
        );
        assert.equal(
          trgRes.rows.length,
          7,
          "All 7 critical M1/BLK-B04/M1-HIGH-01/M1-HIGH-02 triggers must exist",
        );
        for (const trg of trgRes.rows) {
          assert.equal(trg.tgenabled, "O", `Trigger ${trg.tgname} must stay enabled ('O')`);
          if (trg.tgname !== "trg_recalculate_technician_rating") {
            assert.equal(
              trg.fn_owner,
              "postgres",
              `${trg.tgname} function must belong to postgres`,
            );
          }
        }

        const ratingExecRes = await master.query(
          `SELECT
             p.prosecdef,
             p.proconfig,
             pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
             pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
             EXISTS (
               SELECT 1
               FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
               WHERE a.grantee = 0
             ) AS public_exec
           FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public'
             AND p.proname = 'recalculate_technician_rating'
             AND p.pronargs = 0;`,
        );
        assert.equal(ratingExecRes.rows.length, 1, "recalculate_technician_rating() must exist");
        assert.equal(ratingExecRes.rows[0].prosecdef, true);
        assert.deepEqual(ratingExecRes.rows[0].proconfig, ['search_path=""']);
        assert.equal(
          ratingExecRes.rows[0].anon_exec,
          false,
          "SEC-17-02 (#56): anon must NOT hold EXECUTE on recalculate_technician_rating()",
        );
        assert.equal(
          ratingExecRes.rows[0].auth_exec,
          false,
          "SEC-17-02 (#56): authenticated must NOT hold EXECUTE on recalculate_technician_rating()",
        );
        assert.equal(
          ratingExecRes.rows[0].public_exec,
          false,
          "SEC-17-02 (#56): PUBLIC must NOT hold EXECUTE on recalculate_technician_rating()",
        );

        const rfPolRes = await master.query(
          `SELECT policyname, with_check
           FROM pg_catalog.pg_policies
           WHERE schemaname = 'public'
             AND tablename = 'repair_facilities'
             AND policyname = 'repair_facilities_update_policy';`,
        );
        assert.equal(rfPolRes.rows.length, 1, "repair_facilities_update_policy must exist");
        assert.match(
          rfPolRes.rows[0].with_check,
          /is_active\s*=\s*true/i,
          "repair_facilities_update_policy must enforce WITH CHECK (is_active = TRUE)",
        );

        // M1-HIGH-02 repair_requests column DAC parity: completion_details revoked from authenticated/anon
        const repReqDacRes = await master.query(
          `SELECT
             pg_catalog.has_column_privilege('authenticated', 'public.repair_requests', 'completion_details', 'UPDATE') AS auth_upd,
             pg_catalog.has_column_privilege('anon', 'public.repair_requests', 'completion_details', 'UPDATE') AS anon_upd,
             pg_catalog.has_column_privilege('service_role', 'public.repair_requests', 'completion_details', 'UPDATE') AS sr_upd,
             pg_catalog.has_column_privilege('postgres', 'public.repair_requests', 'completion_details', 'UPDATE') AS pg_upd;`,
        );
        assert.equal(
          repReqDacRes.rows[0].auth_upd,
          false,
          "authenticated must lack column UPDATE on completion_details",
        );
        assert.equal(
          repReqDacRes.rows[0].anon_upd,
          false,
          "anon must lack column UPDATE on completion_details",
        );
        assert.equal(
          repReqDacRes.rows[0].sr_upd,
          true,
          "service_role must retain column UPDATE on completion_details",
        );
        assert.equal(
          repReqDacRes.rows[0].pg_upd,
          true,
          "postgres must retain column UPDATE on completion_details",
        );

        // M3 repair_requests column DAC parity: preventive columns revoked from authenticated/anon
        for (const col of ["request_type", "preventive_package_id", "preventive_alert_id"]) {
          const m3ColDacRes = await master.query(
            `SELECT
               pg_catalog.has_column_privilege('authenticated', 'public.repair_requests', $1, 'UPDATE') AS auth_upd,
               pg_catalog.has_column_privilege('anon', 'public.repair_requests', $1, 'UPDATE') AS anon_upd,
               pg_catalog.has_column_privilege('service_role', 'public.repair_requests', $1, 'UPDATE') AS sr_upd,
               pg_catalog.has_column_privilege('postgres', 'public.repair_requests', $1, 'UPDATE') AS pg_upd;`,
            [col],
          );
          assert.equal(
            m3ColDacRes.rows[0].auth_upd,
            false,
            `authenticated must lack column UPDATE on repair_requests.${col}`,
          );
          assert.equal(
            m3ColDacRes.rows[0].anon_upd,
            false,
            `anon must lack column UPDATE on repair_requests.${col}`,
          );
          assert.equal(
            m3ColDacRes.rows[0].sr_upd,
            true,
            `service_role must retain column UPDATE on repair_requests.${col}`,
          );
          assert.equal(
            m3ColDacRes.rows[0].pg_upd,
            true,
            `postgres must retain column UPDATE on repair_requests.${col}`,
          );
        }

        // M1-HIGH-02 quotes single INSERT policy excluding 'REQUESTED'
        const quotePolRes = await master.query(
          `SELECT policyname, cmd, with_check
           FROM pg_catalog.pg_policies
           WHERE schemaname = 'public'
             AND tablename = 'quotes'
             AND cmd = 'INSERT';`,
        );
        assert.equal(
          quotePolRes.rows.length,
          1,
          "public.quotes must have exactly one INSERT policy",
        );
        assert.equal(quotePolRes.rows[0].policyname, "Technicians can create quotes");
        assert.ok(
          quotePolRes.rows[0].with_check.includes("<> ALL") &&
            quotePolRes.rows[0].with_check.includes("'REQUESTED'::repair_status"),
          "quotes INSERT policy with_check must exclude 'REQUESTED' status",
        );

        // 2. Live DML privilege boundaries across aligned & excluded tables (all rolled back)
        const shExistingRes = await master.query(
          "SELECT id FROM public.service_history ORDER BY created_at ASC LIMIT 1;",
        );
        assert.ok(shExistingRes.rows.length >= 1, "Expected existing non-demo service_history row");
        const existingShId = shExistingRes.rows[0].id;

        const runAsRoleInRollback = async (roleName, sql, params = []) => {
          await master.query("BEGIN;");
          try {
            await master.query(`SET LOCAL ROLE ${roleName};`);
            const res = await master.query(sql, params);
            return res;
          } finally {
            await master.query("ROLLBACK;");
          }
        };

        await expectSqlFailure(
          () =>
            runAsRoleInRollback("service_role", "DELETE FROM public.equipment WHERE id = $1;", [
              eq2Id,
            ]),
          "42501",
          "service_role direct DELETE on public.equipment must fail 42501",
        );
        await expectSqlFailure(
          () =>
            runAsRoleInRollback(
              "service_role",
              "UPDATE public.service_history SET technician_notes = 'tamper' WHERE id = $1;",
              [existingShId],
            ),
          "42501",
          "service_role direct UPDATE on public.service_history must fail 42501",
        );
        await expectSqlFailure(
          () =>
            runAsRoleInRollback(
              "service_role",
              "DELETE FROM public.service_history WHERE id = $1;",
              [existingShId],
            ),
          "42501",
          "service_role direct DELETE on public.service_history must fail 42501",
        );
        await expectSqlFailure(
          () =>
            runAsRoleInRollback(
              "service_role",
              "UPDATE public.technician_reviews SET is_published = FALSE WHERE FALSE;",
            ),
          "42501",
          "service_role direct UPDATE on public.technician_reviews must fail 42501",
        );
        await expectSqlFailure(
          () =>
            runAsRoleInRollback(
              "service_role",
              "DELETE FROM public.technician_reviews WHERE FALSE;",
            ),
          "42501",
          "service_role direct DELETE on public.technician_reviews must fail 42501",
        );
        for (const colExpr of [
          "rating = 5.0",
          "kyc_verified = TRUE",
          "is_verified = FALSE",
          "review_count = 9",
        ]) {
          await expectSqlFailure(
            () =>
              runAsRoleInRollback(
                "service_role",
                `UPDATE public.technician_profiles SET ${colExpr} WHERE profile_id = $1;`,
                [tech1.profileId],
              ),
            "42501",
            `service_role direct UPDATE on public.technician_profiles (${colExpr}) must fail 42501`,
          );
        }

        // Untouched excluded tables remain writable by service_role cleanly
        const excludedUpd = await runAsRoleInRollback(
          "service_role",
          "UPDATE public.profiles SET full_name = full_name WHERE id = $1 RETURNING id;",
          [farmer2.profileId],
        );
        assert.equal(
          excludedUpd.rows.length,
          1,
          "Excluded table public.profiles must remain writable by service_role",
        );

        // authenticated direct INSERT into technician_profiles is blocked by RLS, while service_role INSERT
        // succeeds and fires trg_notify_admin_on_technician_registration cleanly under aligned postgres ownership
        await expectSqlFailure(
          () =>
            farmer2Client.query(
              `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_available, phone)
               VALUES ($1, 'Forged Workshop', TRUE, '+919800008888');`,
              [farmer2.profileId],
            ),
          "42501",
          "authenticated direct INSERT into public.technician_profiles must fail 42501 RLS",
        );

        await master.query("BEGIN;");
        try {
          const rollbackTechRes = await master.query(
            `WITH u AS (
               INSERT INTO auth.users (id, email)
               VALUES (gen_random_uuid(), 'rollback.tech@test.demo')
               RETURNING id
             )
             INSERT INTO public.profiles (id, auth_user_id, role, full_name, phone, village, email)
             SELECT u.id, u.id, 'technician'::public.user_role, 'Rollback Tech', '+919800009999', 'Hingna', 'rollback.tech@test.demo'
             FROM u
             RETURNING id;`,
          );
          const rbTechProfId = rollbackTechRes.rows[0].id;
          await master.query("SET LOCAL ROLE service_role;");
          await master.query(
            `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_available, phone)
             VALUES ($1, 'Rollback Workshop', TRUE, '+919800009999');`,
            [rbTechProfId],
          );
          await master.query("RESET ROLE;");
          const notifCheck = await master.query(
            `SELECT count(*)::int AS cnt
             FROM public.notifications
             WHERE recipient_role = 'admin'
               AND link_target = '/admin/technicians'
               AND notification_text LIKE $1;`,
            [`%[Ref: ${rbTechProfId}]%`],
          );
          assert.equal(
            notifCheck.rows[0].cnt,
            1,
            "service_role INSERT + trg_notify_admin_on_technician_registration must emit 1 admin notification",
          );
        } finally {
          await master.query("ROLLBACK;");
        }

        // Allowed operational column UPDATE on technician_profiles still works cleanly for authenticated owner
        await master.query("BEGIN;");
        try {
          await master.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [
            tech1.authId,
          ]);
          await master.query("SELECT set_config('request.jwt.claim.role', 'authenticated', true);");
          await master.query("SET LOCAL ROLE authenticated;");
          const tpAllowedUpd = await master.query(
            "UPDATE public.technician_profiles SET workshop_name = workshop_name WHERE profile_id = $1 RETURNING profile_id;",
            [tech1.profileId],
          );
          assert.equal(
            tpAllowedUpd.rows.length,
            1,
            "Authenticated technician must retain operational workshop_name UPDATE",
          );
        } finally {
          await master.query("ROLLBACK;");
        }

        await expectSqlFailure(
          () => farmer2Client.query("DELETE FROM public.equipment WHERE id = $1;", [eq2Id]),
          "42501",
          "authenticated direct DELETE on public.equipment must fail 42501",
        );
        await expectSqlFailure(
          () =>
            adminClient.query(
              "UPDATE public.service_history SET technician_notes = 'tamper' WHERE id = $1;",
              [existingShId],
            ),
          "42501",
          "authenticated admin direct UPDATE on public.service_history must fail 42501",
        );
        await expectSqlFailure(
          () =>
            adminClient.query("DELETE FROM public.service_history WHERE id = $1;", [existingShId]),
          "42501",
          "authenticated admin direct DELETE on public.service_history must fail 42501",
        );
        await expectSqlFailure(
          () =>
            adminClient.query(
              "UPDATE public.technician_reviews SET comment = 'tamper' WHERE FALSE;",
            ),
          "42501",
          "authenticated admin direct UPDATE on public.technician_reviews must fail 42501",
        );
        await expectSqlFailure(
          () => adminClient.query("DELETE FROM public.technician_reviews WHERE FALSE;"),
          "42501",
          "authenticated admin direct DELETE on public.technician_reviews must fail 42501",
        );
        await expectSqlFailure(
          () =>
            tech1Client.query(
              "UPDATE public.technician_profiles SET rating = 5.0 WHERE profile_id = $1;",
              [tech1.profileId],
            ),
          "42501",
          "authenticated technician direct UPDATE on rating must fail 42501",
        );
        for (const anonTable of [
          "equipment",
          "equipment_hour_logs",
          "equipment_hour_corrections",
          "technician_profiles",
          "technician_reviews",
        ]) {
          await expectSqlFailure(
            () => anonClient.query(`SELECT count(*) FROM public.${anonTable};`),
            "42501",
            `anon SELECT on public.${anonTable} must fail 42501`,
          );
        }

        // 3. Static SQL contracts & placement of #47 preflight and alignment blocks
        const migrationSql = fs.readFileSync(
          path.join(ROOT, "supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql"),
          "utf8",
        );
        const preflightMatch = migrationSql.match(
          /DO \$m1_crit_01_owner_preflight\$[\s\S]*?\$m1_crit_01_owner_preflight\$;/,
        );
        const alignMatch = migrationSql.match(
          /DO \$m1_crit_01_owner_align\$[\s\S]*?\$m1_crit_01_owner_align\$;/,
        );
        assert.ok(preflightMatch, "Migration #47 must define $m1_crit_01_owner_preflight$");
        assert.ok(alignMatch, "Migration #47 must define $m1_crit_01_owner_align$");

        const preflightSql = preflightMatch[0];
        const alignSql = alignMatch[0];
        const firstProfilesAlterIdx = migrationSql.indexOf("ALTER TABLE public.profiles");
        const equipGrantIdx = migrationSql.indexOf(
          "GRANT UPDATE (photo_url, primary_crop, updated_at) ON TABLE public.equipment TO authenticated;",
        );
        const guardFnIdx = migrationSql.indexOf(
          "CREATE OR REPLACE FUNCTION public.guard_equipment_mutation()",
        );

        assert.ok(
          migrationSql.indexOf(preflightSql) < firstProfilesAlterIdx,
          "Preflight block must run as Statement 1 strictly before ALTER TABLE public.profiles",
        );
        assert.ok(
          migrationSql.indexOf(alignSql) > equipGrantIdx &&
            migrationSql.indexOf(alignSql) < guardFnIdx,
          "Alignment block must run strictly after equipment DAC GRANT UPDATE and before guard_equipment_mutation()",
        );

        // Preflight must stay strictly read-only, exception-free, and check auth schema USAGE in both branches
        assert.doesNotMatch(
          preflightSql,
          /\b(ALTER\s+TABLE|CREATE\s+TABLE|CREATE\s+TRIGGER|DROP\s+TRIGGER|INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM|EXCEPTION\s+WHEN)\b/i,
          "Preflight must contain zero DDL, DML, or EXCEPTION suppression",
        );
        assert.doesNotMatch(
          preflightSql,
          /IF\s+v_owner\s*=\s*'postgres'\s+THEN\s+CONTINUE\b/i,
          "Preflight must never short-circuit custom roles on v_owner = 'postgres'",
        );
        assert.match(
          preflightSql,
          /ELSIF[\s\S]*?v_auth_schema_usage\s*:=\s*pg_catalog\.has_schema_privilege\(CURRENT_USER,\s*v_auth_schema_oid,\s*'USAGE'\);[\s\S]*?IF\s+NOT\s+\(v_auth_schema_usage\s+AND\s+v_can_act_as_owner\)/,
          "Preflight auth.users ELSIF branch must check auth schema USAGE privilege",
        );
        assert.doesNotMatch(
          alignSql,
          /\bEXCEPTION\s+WHEN\b/i,
          "Alignment block must not swallow exceptions",
        );
        const alignTablesBlock = alignSql.match(/ARRAY\[([\s\S]*?)\]/);
        assert.ok(alignTablesBlock, "Alignment block must list target tables");
        for (const tName of aligned4Tables) {
          assert.match(alignTablesBlock[1], new RegExp(`'${tName}'`));
        }
        assert.equal(
          (alignTablesBlock[1].match(/'[^']+'/g) || []).length,
          4,
          "Alignment block must scope OWNER TO postgres strictly to the 4 target tables only",
        );

        // 4. Live runtime idempotency & fail-closed preflight/alignment checks (100% rollback-isolated)
        await master.query("BEGIN;");
        try {
          await master.query(preflightSql);
          await master.query("SET LOCAL ROLE postgres;");
          await master.query(alignSql);
        } finally {
          await master.query("ROLLBACK;");
        }

        // Check Topology A/C2 vs B pre-M1 non-transferred table ownership parity under SET LOCAL ROLE postgres
        const preM1PgCountRes = await master.query(
          `SELECT count(*)::int AS cnt
           FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
           WHERE n.nspname = 'public'
             AND c.relname IN ('profiles', 'repair_requests', 'repair_notes', 'repair_timeline')
             AND r.rolname = 'postgres';`,
        );
        if (preM1PgCountRes.rows[0].cnt === 4) {
          await master.query("BEGIN;");
          try {
            await master.query("SET LOCAL ROLE postgres;");
            await master.query(preflightSql);
          } finally {
            await master.query("ROLLBACK;");
          }
        } else {
          await expectSqlFailure(
            async () => {
              await master.query("BEGIN;");
              try {
                await master.query("SET LOCAL ROLE postgres;");
                await master.query(preflightSql);
              } finally {
                await master.query("ROLLBACK;");
              }
            },
            /42501.*M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED.*pre_m1_ddl_table:public\.profiles/,
            "Preflight must fail closed for non-superuser postgres on partially aligned supabase_admin pre-M1 tables",
          );
        }

        // Unprivileged role & custom non-postgres executor fail closed on Statement-1 preflight
        await expectSqlFailure(
          async () => {
            await master.query("BEGIN;");
            try {
              await master.query("SET LOCAL ROLE authenticated;");
              await master.query(preflightSql);
            } finally {
              await master.query("ROLLBACK;");
            }
          },
          /42501.*M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED/,
          "Preflight must reject authenticated caller before any DDL/DML",
        );

        await expectSqlFailure(
          async () => {
            await master.query("BEGIN;");
            try {
              await master.query("CREATE ROLE __m1_test_custom_exec NOLOGIN;");
              await master.query(
                "DO $$ BEGIN EXECUTE pg_catalog.format('GRANT __m1_test_custom_exec TO %I WITH SET TRUE', CURRENT_USER); END $$;",
              );
              await master.query("SET LOCAL ROLE __m1_test_custom_exec;");
              await master.query(preflightSql);
            } finally {
              await master.query("ROLLBACK;");
            }
          },
          /42501.*M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED.*use_target_postgres=f/,
          "Preflight must reject custom non-superuser executor lacking postgres USAGE even on postgres-owned tables",
        );

        // Isolated superuser-only rolled-back simulation for PG17 INHERIT FALSE vs owner_usage & unaligned OWNER failure
        const execRoleRes = await master.query(
          "SELECT COALESCE(r.rolsuper, FALSE) AS is_super FROM pg_catalog.pg_roles r WHERE r.rolname = CURRENT_USER;",
        );
        const masterIsSuper = execRoleRes.rows[0].is_super === true;
        await subT.test(
          "Superuser rollback probe: PG17 owner_set_only=true & unaligned alignment fail-closed checks",
          {
            skip:
              !masterIsSuper &&
              "Rollback ALTER TABLE OWNER simulation requires superuser TEST_DATABASE_URL (covered in standard A/B/C2 runs)",
          },
          async () => {
            await expectSqlFailure(
              async () => {
                await master.query("BEGIN;");
                try {
                  await master.query("ALTER TABLE public.equipment OWNER TO supabase_admin;");
                  await master.query("SET LOCAL ROLE postgres;");
                  await master.query(preflightSql);
                } finally {
                  await master.query("ROLLBACK;");
                }
              },
              /42501.*M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED.*aligned_target:public\.equipment\(owner=supabase_admin, owner_usage=f/,
              "Preflight Statement 1 must fail closed as non-superuser postgres when equipment is still owned by supabase_admin",
            );

            await expectSqlFailure(
              async () => {
                await master.query("BEGIN;");
                try {
                  await master.query("ALTER TABLE public.equipment OWNER TO supabase_admin;");
                  await master.query("SET LOCAL ROLE postgres;");
                  await master.query(alignSql);
                } finally {
                  await master.query("ROLLBACK;");
                }
              },
              /42501.*M1_OWNERSHIP_ALIGNMENT_FAILED.*public\.equipment/,
              "Alignment block must raise 42501 M1_OWNERSHIP_ALIGNMENT_FAILED when postgres lacks owner USAGE",
            );

            await expectSqlFailure(
              async () => {
                await master.query("BEGIN;");
                try {
                  await master.query("CREATE ROLE __m1_auth_exec NOLOGIN;");
                  await master.query(
                    "GRANT supabase_auth_admin TO __m1_auth_exec WITH INHERIT TRUE, SET TRUE;",
                  );
                  await master.query("GRANT USAGE, CREATE ON SCHEMA public TO __m1_auth_exec;");
                  await master.query(
                    "GRANT REFERENCES ON TABLE public.profiles, public.repair_requests TO __m1_auth_exec;",
                  );
                  await master.query(
                    "CREATE OR REPLACE FUNCTION public.__m1_dummy_auth_trg() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;",
                  );
                  await master.query("DROP TRIGGER on_auth_user_created ON auth.users;");
                  await master.query(
                    "CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.__m1_dummy_auth_trg();",
                  );
                  await master.query("REVOKE USAGE ON SCHEMA auth FROM supabase_auth_admin;");
                  await master.query("SET LOCAL ROLE __m1_auth_exec;");
                  await master.query(preflightSql);
                } finally {
                  await master.query("ROLLBACK;");
                }
              },
              /42501.*M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED.*auth_trigger_replace:auth\.users\(auth_owner=supabase_auth_admin, .*auth_schema_usage=f, owner_usage=t/,
              "Preflight auth.users ELSIF branch must fail closed when executor lacks auth schema USAGE",
            );

            await expectSqlFailure(
              async () => {
                await master.query("BEGIN;");
                try {
                  await master.query("CREATE ROLE __m1_setonly_owner NOLOGIN;");
                  await master.query("CREATE ROLE __m1_setonly_exec NOLOGIN;");
                  await master.query(
                    "GRANT __m1_setonly_owner TO __m1_setonly_exec WITH INHERIT FALSE, SET TRUE;",
                  );
                  await master.query(
                    "GRANT postgres TO __m1_setonly_exec WITH INHERIT TRUE, SET TRUE;",
                  );
                  await master.query(
                    "GRANT USAGE, CREATE ON SCHEMA public TO __m1_setonly_exec, __m1_setonly_owner;",
                  );
                  await master.query(
                    "GRANT REFERENCES ON TABLE public.profiles, public.repair_requests TO __m1_setonly_exec;",
                  );
                  await master.query("ALTER TABLE public.equipment OWNER TO __m1_setonly_owner;");
                  await master.query("SET LOCAL ROLE __m1_setonly_exec;");
                  await master.query(preflightSql);
                } finally {
                  await master.query("ROLLBACK;");
                }
              },
              /42501.*M1_OWNERSHIP_ALIGNMENT_PREFLIGHT_FAILED.*aligned_target:public\.equipment\(owner=__m1_setonly_owner, owner_usage=f, owner_set_only=t/,
              "Preflight must catch PG17 INHERIT FALSE (SET-only) role membership on current owner",
            );

            await expectSqlFailure(
              async () => {
                await master.query("BEGIN;");
                try {
                  await master.query("CREATE ROLE __m1_setonly_owner NOLOGIN;");
                  await master.query("CREATE ROLE __m1_setonly_exec NOLOGIN;");
                  await master.query(
                    "GRANT __m1_setonly_owner TO __m1_setonly_exec WITH INHERIT FALSE, SET TRUE;",
                  );
                  await master.query(
                    "GRANT postgres TO __m1_setonly_exec WITH INHERIT TRUE, SET TRUE;",
                  );
                  await master.query("GRANT CREATE ON SCHEMA public TO postgres;");
                  await master.query("ALTER TABLE public.equipment OWNER TO __m1_setonly_owner;");
                  await master.query("SET LOCAL ROLE __m1_setonly_exec;");
                  await master.query(alignSql);
                } finally {
                  await master.query("ROLLBACK;");
                }
              },
              /42501.*M1_OWNERSHIP_ALIGNMENT_FAILED.*owner_usage=f \(owner_set_only=t\)/,
              "Alignment block must fail loudly on PG17 INHERIT FALSE (owner_set_only=true)",
            );

            // Confirm rolled-back simulations left public.equipment owner & ACL untouched
            const eqPostRollback = await master.query(
              `SELECT r.rolname AS owner
               FROM pg_catalog.pg_class c
               JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
               JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
               WHERE n.nspname = 'public' AND c.relname = 'equipment';`,
            );
            assert.equal(eqPostRollback.rows[0].owner, "postgres");
          },
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01G: M1-HIGH-01 Facility Owner Deletion, Solo Closure Lifecycle, Concurrency & Security Contracts
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01G: M1-HIGH-01 Facility Owner Deletion, Solo Closure Lifecycle, Concurrency & Security Contracts",
      async (subT) => {
        async function createPersona({
          email,
          role,
          name,
          phone,
          isVerified = true,
          demoCode = null,
        }) {
          const uRes = await master.query(
            `INSERT INTO auth.users (id, email)
             VALUES (gen_random_uuid(), $1)
             RETURNING id;`,
            [email],
          );
          const uid = uRes.rows[0].id;
          const pRes = await master.query(
            `INSERT INTO public.profiles (id, auth_user_id, role, full_name, phone, village, email, demo_code)
             VALUES (gen_random_uuid(), $1, $2::public.user_role, $3, $4, 'Hingna', $5, $6)
             RETURNING id;`,
            [uid, role, name, phone, email, demoCode],
          );
          const pid = pRes.rows[0].id;
          await master.query(
            `INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email, demo_code)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (profile_id) DO NOTHING;`,
            [pid, uid, email, demoCode],
          );
          if (role === "technician") {
            await master.query(
              `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone)
               VALUES ($1, $2, $3, TRUE, $4)
               ON CONFLICT (profile_id) DO UPDATE SET is_verified = $3, workshop_name = $2, phone = $4;`,
              [pid, `${name} Workshop`, isVerified, phone],
            );
          }
          return { authId: uid, profileId: pid, email, name, phone };
        }

        async function createFacility({
          ownerProfileId,
          name,
          phone,
          email = null,
          address = "Plot 12, Hingna MIDC",
          isActive = true,
          dropOffApproved = true,
          latitude = 21.1458,
          longitude = 79.0882,
          village = "Hingna",
          tahsil = "Nagpur",
        }) {
          const fRes = await master.query(
            `INSERT INTO public.repair_facilities (
               owner_profile_id, name, phone, email, address, is_active, drop_off_approved, drop_off_approved_at,
               latitude, longitude, village, tahsil
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 THEN now() ELSE NULL END, $8, $9, $10, $11)
             RETURNING id;`,
            [
              ownerProfileId,
              name,
              phone,
              email,
              address,
              isActive,
              dropOffApproved,
              latitude,
              longitude,
              village,
              tahsil,
            ],
          );
          return fRes.rows[0].id;
        }

        async function createEquipment({ farmerProfileId, serialNumber, operatingHours = 100 }) {
          const eqRes = await master.query(
            `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours, primary_crop)
             VALUES ($1, 'Tractor', 'Mahindra', '575 DI', $2, $3, 'COTTON')
             RETURNING id;`,
            [farmerProfileId, serialNumber, operatingHours],
          );
          return eqRes.rows[0].id;
        }

        // Part A.1: D1 Strict Two-Step Enforcement
        await subT.test(
          "Part A.1: D1 Strict Two-Step Enforcement (solo active owner rejected with FACILITY_SOLO_CLOSURE_REQUIRED)",
          async () => {
            const soloTech = await createPersona({
              email: "solo.active@test.demo",
              role: "technician",
              name: "Solo Active Tech",
              phone: "+919800010001",
            });
            const soloFacId = await createFacility({
              ownerProfileId: soloTech.profileId,
              name: "Solo Active Workshop",
              phone: "+919800010001",
              isActive: true,
              dropOffApproved: true,
            });
            await master.query(
              "UPDATE public.technician_profiles SET primary_facility_id = $1 WHERE profile_id = $2;",
              [soloFacId, soloTech.profileId],
            );

            const soloClient = await trackClient(soloTech.authId, "authenticated");
            await expectSqlFailure(
              () => soloClient.query("SELECT public.delete_user_account();"),
              /FACILITY_SOLO_CLOSURE_REQUIRED/,
              "Active solo facility owner calling delete_user_account must fail P0001 FACILITY_SOLO_CLOSURE_REQUIRED",
            );

            // Verify 0 partial deletes
            const pCheck = await master.query(
              "SELECT count(*)::int AS cnt FROM public.profiles WHERE id = $1;",
              [soloTech.profileId],
            );
            assert.equal(pCheck.rows[0].cnt, 1, "profiles row must remain intact");
            const fCheck = await master.query(
              "SELECT is_active, drop_off_approved FROM public.repair_facilities WHERE id = $1;",
              [soloFacId],
            );
            assert.equal(
              fCheck.rows[0].is_active,
              true,
              "repair_facilities is_active must remain TRUE",
            );
            assert.equal(
              fCheck.rows[0].drop_off_approved,
              true,
              "repair_facilities drop_off_approved must remain TRUE",
            );
            const uCheck = await master.query(
              "SELECT count(*)::int AS cnt FROM auth.users WHERE id = $1;",
              [soloTech.authId],
            );
            assert.equal(uCheck.rows[0].cnt, 1, "auth.users row must remain intact");
          },
        );

        // Part A.2: Owner-Only Closure (R2-05) & Complete 5-Status Membership Lifecycle
        await subT.test(
          "Part A.2: Owner-Only Closure (R2-05) & Complete 5-Status Membership Lifecycle",
          async () => {
            const ownerTech = await createPersona({
              email: "owner.lifecycle@test.demo",
              role: "technician",
              name: "Lifecycle Owner",
              phone: "+919800010002",
            });
            const facId = await createFacility({
              ownerProfileId: ownerTech.profileId,
              name: "Lifecycle Workshop",
              phone: "+919800010002",
              isActive: true,
              dropOffApproved: true,
            });
            await master.query(
              "UPDATE public.technician_profiles SET primary_facility_id = $1 WHERE profile_id = $2;",
              [facId, ownerTech.profileId],
            );

            // Non-owner unauthorized checks
            const adminClient = await trackClient(admin.authId, "authenticated");
            await expectSqlFailure(
              () => adminClient.query("SELECT public.close_owned_facility($1);", [facId]),
              /42501.*UNAUTHORIZED/,
              "Admin cannot call close_owned_facility directly",
            );

            const farmerClient = await trackClient(farmer1.authId, "authenticated");
            await expectSqlFailure(
              () => farmerClient.query("SELECT public.close_owned_facility($1);", [facId]),
              /42501.*UNAUTHORIZED/,
              "Farmer cannot call close_owned_facility",
            );

            const anonClient = await trackClient(null, "anon");
            await expectSqlFailure(
              () => anonClient.query("SELECT public.close_owned_facility($1);", [facId]),
              /42501/,
              "anon cannot call close_owned_facility",
            );

            // Seed members with different statuses
            const techInv = await createPersona({
              email: "tech.inv@test.demo",
              role: "technician",
              name: "Invited Tech",
              phone: "+919800010003",
            });
            const techSusp = await createPersona({
              email: "tech.susp@test.demo",
              role: "technician",
              name: "Suspended Tech",
              phone: "+919800010004",
            });
            const techRes = await createPersona({
              email: "tech.res@test.demo",
              role: "technician",
              name: "Prior Resigned Tech",
              phone: "+919800010005",
            });

            await master.query(
              `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
             VALUES
               ($1, $2, 'TECHNICIAN', 'INVITED'),
               ($1, $3, 'TECHNICIAN', 'SUSPENDED'),
               ($1, $4, 'TECHNICIAN', 'RESIGNED')
             ON CONFLICT (facility_id, technician_profile_id) DO NOTHING;`,
              [facId, techInv.profileId, techSusp.profileId, techRes.profileId],
            );

            // Owner calls close_owned_facility
            const ownerClient = await trackClient(ownerTech.authId, "authenticated");
            const closeRes = await ownerClient.query(
              "SELECT public.close_owned_facility($1) AS res;",
              [facId],
            );
            const data = closeRes.rows[0].res;
            assert.equal(data.success, true);
            assert.equal(data.already_closed, false);

            // Check facility attributes
            const facRow = (
              await master.query(
                "SELECT is_active, drop_off_approved, drop_off_approved_at FROM public.repair_facilities WHERE id = $1;",
                [facId],
              )
            ).rows[0];
            assert.equal(facRow.is_active, false, "Facility must be inactive");
            assert.equal(facRow.drop_off_approved, false, "Drop-off approval must be false");
            assert.equal(facRow.drop_off_approved_at, null, "drop_off_approved_at must be NULL");

            // Check memberships: INVITED deleted, SUSPENDED->RESIGNED, prior RESIGNED preserved, OWNER->RESIGNED
            const memRows = (
              await master.query(
                "SELECT technician_profile_id, role, status FROM public.facility_memberships WHERE facility_id = $1;",
                [facId],
              )
            ).rows;
            const memByTech = new Map(memRows.map((r) => [r.technician_profile_id, r]));

            assert.equal(
              memByTech.has(techInv.profileId),
              false,
              "INVITED membership must be deleted",
            );
            assert.equal(
              memByTech.get(techSusp.profileId)?.status,
              "RESIGNED",
              "SUSPENDED membership must become RESIGNED",
            );
            assert.equal(
              memByTech.get(techRes.profileId)?.status,
              "RESIGNED",
              "Prior RESIGNED membership must stay RESIGNED",
            );
            assert.equal(
              memByTech.get(ownerTech.profileId)?.role,
              "OWNER",
              "Owner membership role must remain OWNER",
            );
            assert.equal(
              memByTech.get(ownerTech.profileId)?.status,
              "RESIGNED",
              "Owner membership status must become RESIGNED",
            );

            // Check primary_facility_id cleared
            const tpRow = (
              await master.query(
                "SELECT primary_facility_id FROM public.technician_profiles WHERE profile_id = $1;",
                [ownerTech.profileId],
              )
            ).rows[0];
            assert.equal(
              tpRow.primary_facility_id,
              null,
              "primary_facility_id must be cleared to NULL",
            );

            // Idempotent second call
            const secondClose = await ownerClient.query(
              "SELECT public.close_owned_facility($1) AS res;",
              [facId],
            );
            assert.equal(
              secondClose.rows[0].res.already_closed,
              true,
              "Second closure must be idempotent",
            );
          },
        );

        // Part A.3: Co-Staffed Facility Block (F1) & Post-Transfer Exit
        await subT.test(
          "Part A.3: Co-Staffed Facility Block (F1) & Post-Transfer Exit",
          async () => {
            const ownerTech = await createPersona({
              email: "owner.costaffed@test.demo",
              role: "technician",
              name: "CoStaffed Owner",
              phone: "+919800010006",
            });
            const staffTech = await createPersona({
              email: "staff.active@test.demo",
              role: "technician",
              name: "Active Staff Tech",
              phone: "+919800010007",
            });
            const facId = await createFacility({
              ownerProfileId: ownerTech.profileId,
              name: "Co-Staffed Workshop",
              phone: "+919800010006",
              isActive: true,
              dropOffApproved: true,
            });
            await master.query(
              `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
             VALUES ($1, $2, 'TECHNICIAN', 'ACTIVE')
             ON CONFLICT (facility_id, technician_profile_id) DO NOTHING;`,
              [facId, staffTech.profileId],
            );

            const ownerClient = await trackClient(ownerTech.authId, "authenticated");

            // close_owned_facility fails F1
            await expectSqlFailure(
              () => ownerClient.query("SELECT public.close_owned_facility($1);", [facId]),
              /FACILITY_OWNERSHIP_TRANSFER_REQUIRED/,
              "close_owned_facility must fail F1 when active staff members exist",
            );

            // delete_user_account fails F1
            await expectSqlFailure(
              () => ownerClient.query("SELECT public.delete_user_account();"),
              /FACILITY_OWNERSHIP_TRANSFER_REQUIRED/,
              "delete_user_account must fail F1 when active staff members exist",
            );

            // Transfer ownership to staffTech
            const xferRes = await ownerClient.query(
              "SELECT public.transfer_facility_ownership($1, $2) AS res;",
              [facId, staffTech.profileId],
            );
            assert.equal(xferRes.rows[0].res.success, true);

            // Verify ownership updated
            const facCheck = (
              await master.query(
                "SELECT owner_profile_id FROM public.repair_facilities WHERE id = $1;",
                [facId],
              )
            ).rows[0];
            assert.equal(
              facCheck.owner_profile_id,
              staffTech.profileId,
              "Facility owner must become new technician",
            );

            const staffMem = (
              await master.query(
                "SELECT role, status FROM public.facility_memberships WHERE facility_id = $1 AND technician_profile_id = $2;",
                [facId, staffTech.profileId],
              )
            ).rows[0];
            assert.equal(staffMem.role, "OWNER");
            assert.equal(staffMem.status, "ACTIVE");

            const oldOwnerMem = (
              await master.query(
                "SELECT role, status FROM public.facility_memberships WHERE facility_id = $1 AND technician_profile_id = $2;",
                [facId, ownerTech.profileId],
              )
            ).rows[0];
            assert.equal(oldOwnerMem.role, "MANAGER");
            assert.equal(oldOwnerMem.status, "ACTIVE");

            // Former owner can now delete account cleanly
            const delRes = await ownerClient.query("SELECT public.delete_user_account() AS res;");
            assert.equal(delRes.rows[0].res.success, true);

            // New owner remains completely intact
            const staffMemAfter = (
              await master.query(
                "SELECT role, status FROM public.facility_memberships WHERE facility_id = $1 AND technician_profile_id = $2;",
                [facId, staffTech.profileId],
              )
            ).rows[0];
            assert.equal(staffMemAfter.role, "OWNER");
            assert.equal(staffMemAfter.status, "ACTIVE");
          },
        );

        // Part A.4: Facility Repair (F2), Cancelled Custody (F3) & Active Reservation (F4) Gates
        await subT.test(
          "Part A.4: Facility Repair (F2), Cancelled Custody (F3) & Active Reservation (F4) Gates",
          async () => {
            const farmerF = await createPersona({
              email: "farmer.f4@test.demo",
              role: "farmer",
              name: "Farmer F4",
              phone: "+919800010008",
            });

            // Gate F2: Active repair request
            const ownerF2 = await createPersona({
              email: "owner.f2@test.demo",
              role: "technician",
              name: "Owner F2",
              phone: "+919800010009",
            });
            const facF2 = await createFacility({
              ownerProfileId: ownerF2.profileId,
              name: "Workshop F2",
              phone: "+919800010009",
              isActive: true,
              dropOffApproved: true,
            });
            const eqF2 = await createEquipment({
              farmerProfileId: farmerF.profileId,
              serialNumber: "SN-F2-001",
            });

            const rrF2Res = await master.query(
              `INSERT INTO public.repair_requests (
               job_number, farmer_id, equipment_id, facility_id, delivery_mode, status, description, location
             ) VALUES ('TB-F2-001', $1, $2, $3, 'WORKSHOP_DROPOFF', 'REQUESTED', 'Active Repair Gate', 'Hingna')
             RETURNING id;`,
              [farmerF.profileId, eqF2, facF2],
            );
            const rrF2Id = rrF2Res.rows[0].id;

            const clientF2 = await trackClient(ownerF2.authId, "authenticated");
            await expectSqlFailure(
              () => clientF2.query("SELECT public.close_owned_facility($1);", [facF2]),
              /FACILITY_ACTIVE_REPAIRS_EXIST/,
              "close_owned_facility must fail F2 when active repair requests exist",
            );
            await expectSqlFailure(
              () => clientF2.query("SELECT public.delete_user_account();"),
              /FACILITY_ACTIVE_REPAIRS_EXIST/,
              "delete_user_account must fail F2 when active repair requests exist",
            );

            // Cancel repair to unblock
            await master.query(
              "UPDATE public.repair_requests SET status = 'CANCELLED' WHERE id = $1;",
              [rrF2Id],
            );
            const unblockedF2 = await clientF2.query(
              "SELECT public.close_owned_facility($1) AS res;",
              [facF2],
            );
            assert.equal(unblockedF2.rows[0].res.success, true);

            // Gate F3: Cancelled repair with unreleased custody
            const ownerF3 = await createPersona({
              email: "owner.f3@test.demo",
              role: "technician",
              name: "Owner F3",
              phone: "+919800010010",
            });
            const facF3 = await createFacility({
              ownerProfileId: ownerF3.profileId,
              name: "Workshop F3",
              phone: "+919800010010",
              isActive: true,
              dropOffApproved: true,
            });
            const eqF3 = await createEquipment({
              farmerProfileId: farmerF.profileId,
              serialNumber: "SN-F3-001",
            });

            const rrF3Res = await master.query(
              `INSERT INTO public.repair_requests (
               job_number, farmer_id, equipment_id, facility_id, delivery_mode, status, dropped_off_at,
               handover_status, description, location
             ) VALUES ('TB-F3-001', $1, $2, $3, 'WORKSHOP_DROPOFF', 'CANCELLED', now(), 'PENDING', 'Custody Check', 'Hingna')
             RETURNING id;`,
              [farmerF.profileId, eqF3, facF3],
            );
            const rrF3Id = rrF3Res.rows[0].id;

            const clientF3 = await trackClient(ownerF3.authId, "authenticated");
            await expectSqlFailure(
              () => clientF3.query("SELECT public.close_owned_facility($1);", [facF3]),
              /FACILITY_UNRELEASED_CUSTODY_EXISTS/,
              "close_owned_facility must fail F3 when unreleased custody exists",
            );
            await expectSqlFailure(
              () => clientF3.query("SELECT public.delete_user_account();"),
              /FACILITY_UNRELEASED_CUSTODY_EXISTS/,
              "delete_user_account must fail F3 when unreleased custody exists",
            );

            // Release custody via release_cancelled_workshop_equipment
            const relRes = await clientF3.query(
              "SELECT public.release_cancelled_workshop_equipment($1, 'Equipment handed back to farmer') AS res;",
              [rrF3Id],
            );
            assert.equal(relRes.rows[0].res.success, true);

            // Now closure succeeds
            const unblockedF3 = await clientF3.query(
              "SELECT public.close_owned_facility($1) AS res;",
              [facF3],
            );
            assert.equal(unblockedF3.rows[0].res.success, true);

            // Gate F4: Active bay reservation
            const ownerF4 = await createPersona({
              email: "owner.f4@test.demo",
              role: "technician",
              name: "Owner F4",
              phone: "+919800010011",
            });
            const facF4 = await createFacility({
              ownerProfileId: ownerF4.profileId,
              name: "Workshop F4",
              phone: "+919800010011",
              isActive: true,
              dropOffApproved: true,
            });
            const eqF4 = await createEquipment({
              farmerProfileId: farmerF.profileId,
              serialNumber: "SN-F4-001",
            });

            const rrF4Res = await master.query(
              `INSERT INTO public.repair_requests (
               job_number, farmer_id, equipment_id, facility_id, delivery_mode, status, description, location
             ) VALUES ('TB-F4-001', $1, $2, $3, 'WORKSHOP_DROPOFF', 'CANCELLED', 'Bay Reservation Check', 'Hingna')
             RETURNING id;`,
              [farmerF.profileId, eqF4, facF4],
            );
            const rrF4Id = rrF4Res.rows[0].id;

            const bayRes = await master.query(
              `INSERT INTO public.facility_bay_reservations (
               facility_id, repair_request_id, farmer_profile_id, status, expires_at
             ) VALUES ($1, $2, $3, 'RESERVED', now() + interval '2 hours')
             RETURNING id;`,
              [facF4, rrF4Id, farmerF.profileId],
            );
            const bayId = bayRes.rows[0].id;

            const clientF4 = await trackClient(ownerF4.authId, "authenticated");
            await expectSqlFailure(
              () => clientF4.query("SELECT public.close_owned_facility($1);", [facF4]),
              /FACILITY_ACTIVE_RESERVATIONS_EXIST/,
              "close_owned_facility must fail F4 when active reservations exist",
            );
            await expectSqlFailure(
              () => clientF4.query("SELECT public.delete_user_account();"),
              /FACILITY_ACTIVE_RESERVATIONS_EXIST/,
              "delete_user_account must fail F4 when active reservations exist",
            );

            // Cancel reservation
            await master.query(
              "UPDATE public.facility_bay_reservations SET status = 'CANCELLED' WHERE id = $1;",
              [bayId],
            );
            const unblockedF4 = await clientF4.query(
              "SELECT public.close_owned_facility($1) AS res;",
              [facF4],
            );
            assert.equal(unblockedF4.rows[0].res.success, true);
          },
        );

        // Part A.5: Solo Account Deletion, D2 PII Scrubbing & 1:N Multi-Facility Atomicity
        await subT.test(
          "Part A.5: Solo Account Deletion, D2 PII Scrubbing & 1:N Multi-Facility Atomicity",
          async () => {
            const farmerA5 = await createPersona({
              email: "farmer.a5@test.demo",
              role: "farmer",
              name: "Farmer A5",
              phone: "+919800010012",
            });
            const eqA5 = await createEquipment({
              farmerProfileId: farmerA5.profileId,
              serialNumber: "SN-A5-001",
            });

            const techA5 = await createPersona({
              email: "tech.a5@test.demo",
              role: "technician",
              name: "Tech A5 Solo",
              phone: "+919800010013",
            });
            const facA5 = await createFacility({
              ownerProfileId: techA5.profileId,
              name: "Workshop A5",
              phone: "+919800010013",
              email: "workshop.a5@test.demo",
              isActive: true,
              dropOffApproved: true,
            });

            // Insert historical completed repair & service history
            const histRepair = await master.query(
              `INSERT INTO public.repair_requests (
               job_number, farmer_id, technician_id, equipment_id, facility_id, delivery_mode, status, description, location
             ) VALUES ('TB-A5-001', $1, $2, $3, $4, 'WORKSHOP_DROPOFF', 'COMPLETED', 'Historical check', 'Hingna')
             RETURNING id;`,
              [farmerA5.profileId, techA5.profileId, eqA5, facA5],
            );
            const histRepairId = histRepair.rows[0].id;

            await master.query(
              `INSERT INTO public.service_history (
               equipment_id, repair_request_id, facility_id, service_type,
               issue_description, technician_name, workshop_name, invoice_reference
             ) VALUES (
               $1, $2, $3, 'Annual Service',
               'Historical service completed', 'Tech A5 Solo', 'Workshop A5', 'INV-A5-001'
             );`,
              [eqA5, histRepairId, facA5],
            );

            // Close facility first (Step 1)
            const techClient = await trackClient(techA5.authId, "authenticated");
            const closeRes = await techClient.query(
              "SELECT public.close_owned_facility($1) AS res;",
              [facA5],
            );
            assert.equal(closeRes.rows[0].res.success, true);

            // Delete user account (Step 2)
            const delRes = await techClient.query("SELECT public.delete_user_account() AS res;");
            const delData = delRes.rows[0].res;
            assert.equal(delData.success, true);
            assert.equal(delData.anonymized, true);

            // Assert PII scrubbing on closed facility
            const facPost = (
              await master.query(
                "SELECT phone, email, is_active FROM public.repair_facilities WHERE id = $1;",
                [facA5],
              )
            ).rows[0];
            assert.equal(
              facPost.phone,
              "REDACTED",
              "repair_facilities.phone must be set to 'REDACTED'",
            );
            assert.equal(facPost.email, null, "repair_facilities.email must be scrubbed to NULL");
            assert.equal(facPost.is_active, false, "repair_facilities must stay closed");

            // Profile anonymized
            const profPost = (
              await master.query(
                "SELECT full_name, auth_user_id FROM public.profiles WHERE id = $1;",
                [techA5.profileId],
              )
            ).rows[0];
            assert.equal(
              profPost.full_name,
              "Former Member",
              "profiles.full_name must be 'Former Member'",
            );
            assert.equal(profPost.auth_user_id, null, "profiles.auth_user_id must be NULL");

            // auth.users deleted
            const authPost = await master.query(
              "SELECT count(*)::int AS cnt FROM auth.users WHERE id = $1;",
              [techA5.authId],
            );
            assert.equal(authPost.rows[0].cnt, 0, "auth.users row must be deleted");

            // profile_auth_secrets deleted
            const secPost = await master.query(
              "SELECT count(*)::int AS cnt FROM public.profile_auth_secrets WHERE profile_id = $1;",
              [techA5.profileId],
            );
            assert.equal(secPost.rows[0].cnt, 0, "profile_auth_secrets row must be deleted");

            // Historical repairs & service history preserved
            const reqPost = await master.query(
              "SELECT count(*)::int AS cnt FROM public.repair_requests WHERE id = $1;",
              [histRepairId],
            );
            assert.equal(reqPost.rows[0].cnt, 1, "Historical repair request must be preserved");

            const shPost = await master.query(
              "SELECT count(*)::int AS cnt FROM public.service_history WHERE repair_request_id = $1;",
              [histRepairId],
            );
            assert.equal(shPost.rows[0].cnt, 1, "Historical service_history must be preserved");

            // Email re-registration works cleanly
            const reReg = await master.query(
              "INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), $1) RETURNING id;",
              [techA5.email],
            );
            assert.ok(reReg.rows[0].id, "Re-registration with scrubbed email must succeed");

            // 1:N Multi-Facility Atomicity
            const techMulti = await createPersona({
              email: "tech.multi@test.demo",
              role: "technician",
              name: "Multi Fac Owner",
              phone: "+919800010014",
            });
            const facM1 = await createFacility({
              ownerProfileId: techMulti.profileId,
              name: "Multi Workshop 1",
              phone: "+919800010014",
              email: "m1@test.demo",
              isActive: true,
              dropOffApproved: true,
            });
            const facM2 = await createFacility({
              ownerProfileId: techMulti.profileId,
              name: "Multi Workshop 2",
              phone: "+919800010014",
              email: "m2@test.demo",
              isActive: true,
              dropOffApproved: true,
            });

            const multiClient = await trackClient(techMulti.authId, "authenticated");
            // Close facM1 only
            await multiClient.query("SELECT public.close_owned_facility($1);", [facM1]);

            // Attempt delete_user_account while facM2 is still active
            await expectSqlFailure(
              () => multiClient.query("SELECT public.delete_user_account();"),
              /FACILITY_SOLO_CLOSURE_REQUIRED/,
              "delete_user_account must fail when any owned facility is still active",
            );

            // Assert facM1 was NOT scrubbed (atomicity maintained)
            const facM1Check = (
              await master.query(
                "SELECT phone, email FROM public.repair_facilities WHERE id = $1;",
                [facM1],
              )
            ).rows[0];
            assert.notEqual(
              facM1Check.phone,
              "REDACTED",
              "facM1 phone must NOT be redacted on aborted deletion",
            );
            assert.equal(
              facM1Check.email,
              "m1@test.demo",
              "facM1 email must NOT be scrubbed on aborted deletion",
            );

            const multiProfCheck = (
              await master.query("SELECT full_name FROM public.profiles WHERE id = $1;", [
                techMulti.profileId,
              ])
            ).rows[0];
            assert.equal(
              multiProfCheck.full_name,
              "Multi Fac Owner",
              "Profile must NOT be renamed to Former Member on aborted deletion",
            );
          },
        );

        // Part A.6: Permanent Closure Immutability & Post-Closure Boundaries (R2-02)
        await subT.test(
          "Part A.6: Permanent Closure Immutability & Post-Closure Boundaries (R2-02)",
          async () => {
            const techA6 = await createPersona({
              email: "tech.a6@test.demo",
              role: "technician",
              name: "Immutability Tech",
              phone: "+919800010015",
            });
            const facA6 = await createFacility({
              ownerProfileId: techA6.profileId,
              name: "Immutability Workshop",
              phone: "+919800010015",
              isActive: true,
              dropOffApproved: true,
            });

            const techClient = await trackClient(techA6.authId, "authenticated");
            await techClient.query("SELECT public.close_owned_facility($1);", [facA6]);

            // Direct SQL reopen fails
            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_facilities SET is_active = TRUE WHERE id = $1;",
                  [facA6],
                ),
              /FACILITY_CLOSED/,
              "Direct SQL update to reopen closed facility must fail 22000 FACILITY_CLOSED",
            );

            // Direct SQL rename fails
            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_facilities SET name = 'Tampered' WHERE id = $1;",
                  [facA6],
                ),
              /FACILITY_CLOSED/,
              "Direct SQL update on closed facility must fail 22000 FACILITY_CLOSED",
            );

            // Direct DELETE from facility_memberships where role = 'OWNER' fails 23503
            await expectSqlFailure(
              () =>
                master.query(
                  "DELETE FROM public.facility_memberships WHERE facility_id = $1 AND role = 'OWNER';",
                  [facA6],
                ),
              "23503",
              "Direct DELETE of OWNER membership on closed facility must fail 23503 CANNOT_DELETE_FACILITY_OWNER",
            );

            // RPCs fail on closed facility
            const otherTech = await createPersona({
              email: "tech.other6@test.demo",
              role: "technician",
              name: "Other Tech 6",
              phone: "+919800010016",
            });
            await expectSqlFailure(
              () =>
                techClient.query("SELECT public.transfer_facility_ownership($1, $2);", [
                  facA6,
                  otherTech.profileId,
                ]),
              /FACILITY_CLOSED/,
              "transfer_facility_ownership on closed facility must fail 22000 FACILITY_CLOSED",
            );
            await expectSqlFailure(
              () =>
                techClient.query(
                  "SELECT public.invite_technician_to_facility($1, $2, 'TECHNICIAN');",
                  [facA6, otherTech.phone],
                ),
              /FACILITY_CLOSED/,
              "invite_technician_to_facility on closed facility must fail 22000 FACILITY_CLOSED",
            );

            // Client GUC spoofing fails: on closed facility raises 22000 FACILITY_CLOSED
            await expectSqlFailure(
              async () => {
                await techClient.query(
                  "SELECT set_config('terrabyte.facility_op', 'governed_closure', false);",
                );
                await techClient.query(
                  "UPDATE public.repair_facilities SET drop_off_approved = TRUE WHERE id = $1;",
                  [facA6],
                );
              },
              /FACILITY_CLOSED/,
              "Explicit manipulation of terrabyte.facility_op on closed facility must fail 22000 FACILITY_CLOSED",
            );

            // On active facility, client GUC spoofing cannot bypass closure guard (fails 42501 ACCESS_DENIED)
            const facActiveSpoof = await createFacility({
              ownerProfileId: techA6.profileId,
              name: "Active Spoof Workshop",
              phone: "+919800010099",
              isActive: true,
              dropOffApproved: true,
            });
            await expectSqlFailure(
              async () => {
                await techClient.query(
                  "SELECT set_config('terrabyte.facility_op', 'governed_closure', false);",
                );
                await techClient.query(
                  "UPDATE public.repair_facilities SET is_active = FALSE WHERE id = $1;",
                  [facActiveSpoof],
                );
              },
              /42501.*ACCESS_DENIED/,
              "Explicit manipulation of terrabyte.facility_op by authenticated client cannot close facility directly",
            );

            // Intra-transaction GUC clean restore
            await master.query("BEGIN;");
            try {
              await master.query("SELECT set_config('terrabyte.facility_op', 'demo_reset', true);");
            } finally {
              await master.query("ROLLBACK;");
            }
            const gucCheck = await master.query(
              "SELECT current_setting('terrabyte.facility_op', true) AS val;",
            );
            assert.ok(
              !gucCheck.rows[0].val,
              "terrabyte.facility_op must be cleanly cleared after rollback",
            );

            // reset_demo_data restores canonical demo workshop phone
            const demoClient = await trackClient(
              "00000000-0000-0000-0001-000000000001",
              "authenticated",
            );
            await demoClient.query("SELECT public.reset_demo_data();");
            const demoFac = (
              await master.query(
                "SELECT phone FROM public.repair_facilities WHERE id = '00000000-0000-0000-0020-000000000001'::uuid;",
              )
            ).rows[0];
            assert.equal(
              demoFac.phone,
              "+91-98230-11223",
              "reset_demo_data must restore canonical demo facility phone",
            );
          },
        );

        // Part A.7: D5/U1 Transfer Hardening, U3 Historical Visibility, Phone Matching & D4 Scope Check
        await subT.test(
          "Part A.7: D5/U1 Transfer Hardening, U3 Historical Visibility, Phone Matching & D4 Scope Check",
          async () => {
            const ownerA7 = await createPersona({
              email: "owner.a7@test.demo",
              role: "technician",
              name: "Transfer Owner A7",
              phone: "+919800010017",
            });
            const facA7 = await createFacility({
              ownerProfileId: ownerA7.profileId,
              name: "Transfer Workshop A7",
              phone: "+919800010017",
              isActive: true,
              dropOffApproved: true,
            });

            const activeMemberTech = await createPersona({
              email: "member.a7@test.demo",
              role: "technician",
              name: "Active Member A7",
              phone: "+919800010018",
            });
            await master.query(
              `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
             VALUES ($1, $2, 'TECHNICIAN', 'ACTIVE')
             ON CONFLICT (facility_id, technician_profile_id) DO NOTHING;`,
              [facA7, activeMemberTech.profileId],
            );

            const externalTech = await createPersona({
              email: "external.a7@test.demo",
              role: "technician",
              name: "External Tech A7",
              phone: "+919800010019",
            });

            const ownerClient = await trackClient(ownerA7.authId, "authenticated");

            // Transfer to self rejected
            await expectSqlFailure(
              () =>
                ownerClient.query("SELECT public.transfer_facility_ownership($1, $2);", [
                  facA7,
                  ownerA7.profileId,
                ]),
              /INVALID_TARGET.*different/,
              "transfer_facility_ownership to self must fail INVALID_TARGET",
            );

            // Transfer to non-technician rejected
            await expectSqlFailure(
              () =>
                ownerClient.query("SELECT public.transfer_facility_ownership($1, $2);", [
                  facA7,
                  farmer1.profileId,
                ]),
              /INVALID_TARGET.*(active|verified)/,
              "transfer_facility_ownership to non-technician must fail INVALID_TARGET",
            );

            // Transfer to unverified technician rejected
            await expectSqlFailure(
              () =>
                ownerClient.query("SELECT public.transfer_facility_ownership($1, $2);", [
                  facA7,
                  techUnverified.profileId,
                ]),
              /INVALID_TARGET.*(active|verified)/,
              "transfer_facility_ownership to unverified technician must fail INVALID_TARGET",
            );

            // Owner cannot transfer to non-active-member external tech (U1)
            await expectSqlFailure(
              () =>
                ownerClient.query("SELECT public.transfer_facility_ownership($1, $2);", [
                  facA7,
                  externalTech.profileId,
                ]),
              /INVALID_TARGET.*must be an active member of this facility/,
              "Owner calling transfer_facility_ownership to non-member must fail INVALID_TARGET (U1)",
            );

            // Admin CAN transfer to external verified tech (U1)
            const adminClient = await trackClient(admin.authId, "authenticated");
            const adminXfer = await adminClient.query(
              "SELECT public.transfer_facility_ownership($1, $2) AS res;",
              [facA7, externalTech.profileId],
            );
            assert.equal(
              adminXfer.rows[0].res.success,
              true,
              "Admin can transfer facility to external verified tech",
            );

            // U3: Historical repair participant visibility on closed facility
            const farmerU3 = await createPersona({
              email: "farmer.u3@test.demo",
              role: "farmer",
              name: "Farmer U3",
              phone: "+919800010020",
            });
            const unrelatedFarmer = await createPersona({
              email: "unrelated.u3@test.demo",
              role: "farmer",
              name: "Unrelated Farmer U3",
              phone: "+919800010021",
            });
            const facU3Owner = await createPersona({
              email: "owner.u3@test.demo",
              role: "technician",
              name: "Owner U3",
              phone: "+919800010022",
            });
            const facU3 = await createFacility({
              ownerProfileId: facU3Owner.profileId,
              name: "Historical Facility U3",
              phone: "+919800010022",
              isActive: true,
              dropOffApproved: true,
            });
            const eqU3 = await createEquipment({
              farmerProfileId: farmerU3.profileId,
              serialNumber: "SN-U3-001",
            });

            await master.query(
              `INSERT INTO public.repair_requests (
               job_number, farmer_id, technician_id, equipment_id, facility_id, delivery_mode, status, description, location
             ) VALUES ('TB-U3-001', $1, $2, $3, $4, 'WORKSHOP_DROPOFF', 'COMPLETED', 'U3 Repair', 'Hingna');`,
              [farmerU3.profileId, facU3Owner.profileId, eqU3, facU3],
            );

            // Close facU3
            const u3OwnerClient = await trackClient(facU3Owner.authId, "authenticated");
            await u3OwnerClient.query("SELECT public.close_owned_facility($1);", [facU3]);

            // Farmer U3 (historical participant) can see coarse metadata
            const farmerU3Client = await trackClient(farmerU3.authId, "authenticated");
            const visibleRows = await farmerU3Client.query(
              "SELECT id, name, village, tahsil FROM public.repair_facilities WHERE id = $1;",
              [facU3],
            );
            assert.equal(
              visibleRows.rows.length,
              1,
              "Historical repair participant must be able to view closed facility",
            );
            assert.equal(visibleRows.rows[0].name, "Historical Facility U3");

            // Unrelated farmer sees 0 rows
            const unrelatedClient = await trackClient(unrelatedFarmer.authId, "authenticated");
            const emptyRows = await unrelatedClient.query(
              "SELECT id, name, village, tahsil FROM public.repair_facilities WHERE id = $1;",
              [facU3],
            );
            assert.equal(
              emptyRows.rows.length,
              0,
              "Unrelated user must see 0 rows for closed facility",
            );

            // Farmer U3 selecting phone or email fails closed under column DAC 42501
            await expectSqlFailure(
              () =>
                farmerU3Client.query("SELECT phone FROM public.repair_facilities WHERE id = $1;", [
                  facU3,
                ]),
              "42501",
              "Selecting phone on repair_facilities without UPDATE privilege must fail closed 42501",
            );

            // Phone matching in invite_technician_to_facility
            const facInvOwner = await createPersona({
              email: "inv.owner@test.demo",
              role: "technician",
              name: "Inviter Owner",
              phone: "+919800010023",
            });
            const facInv = await createFacility({
              ownerProfileId: facInvOwner.profileId,
              name: "Invitation Workshop",
              phone: "+919800010023",
              isActive: true,
              dropOffApproved: true,
            });
            const invOwnerClient = await trackClient(facInvOwner.authId, "authenticated");

            // Test with matching 10-digit phone
            await createPersona({
              email: "invitee.tech@test.demo",
              role: "technician",
              name: "Invitee Tech",
              phone: "+919811122233",
            });
            const invRes = await invOwnerClient.query(
              "SELECT public.invite_technician_to_facility($1, $2, 'TECHNICIAN') AS res;",
              [facInv, "9811122233"],
            );
            assert.equal(
              invRes.rows[0].res.success,
              true,
              "invite_technician_to_facility must match normalized 10-digit phone",
            );

            // D4 Scope Check: Migration #48 preserves M1-MED-03 in ELSE branch
            const m48Sql = fs.readFileSync(
              path.join(
                ROOT,
                "supabase/migrations/20261110120000_phase15_m1_high01_facility_owner_deletion.sql",
              ),
              "utf8",
            );
            assert.match(
              m48Sql,
              /DELETE\s+FROM\s+public\.equipment_hour_corrections[\s\S]*?requested_by\s*=\s*v_profile\.id/,
              "Migration #48 must preserve M1-MED-03 equipment_hour_corrections delete in ELSE branch",
            );
            assert.match(
              m48Sql,
              /DELETE\s+FROM\s+public\.equipment_hour_logs[\s\S]*?submitted_by\s*=\s*v_profile\.id/,
              "Migration #48 must preserve M1-MED-03 equipment_hour_logs delete in ELSE branch",
            );
          },
        );

        // Part B: Two-Session PG17 Concurrency Matrix (CONC-01 to CONC-06)
        await subT.test(
          "Part B: Two-Session PG17 Concurrency Matrix (CONC-01 to CONC-06)",
          async (concT) => {
            // CONC-01: close_owned_facility FOR UPDATE vs accept_facility_invitation
            await concT.test(
              "CONC-01: close_owned_facility(F) FOR UPDATE vs accept_facility_invitation(M) fail closed",
              async () => {
                const ownerC1 = await createPersona({
                  email: "owner.c1@test.demo",
                  role: "technician",
                  name: "Owner C1",
                  phone: "+919800020001",
                });
                const techC1 = await createPersona({
                  email: "tech.c1@test.demo",
                  role: "technician",
                  name: "Tech C1",
                  phone: "+919800020002",
                });
                const facC1 = await createFacility({
                  ownerProfileId: ownerC1.profileId,
                  name: "Facility C1",
                  phone: "+919800020001",
                  isActive: true,
                  dropOffApproved: true,
                });
                const memC1Res = await master.query(
                  `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
               VALUES ($1, $2, 'TECHNICIAN', 'INVITED')
               RETURNING id;`,
                  [facC1, techC1.profileId],
                );
                const memC1Id = memC1Res.rows[0].id;

                const clientA = new Client({ connectionString: DB_URL });
                const clientB = new Client({ connectionString: DB_URL });
                await clientA.connect();
                await clientB.connect();
                try {
                  await clientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
                  await clientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

                  // Session A (owner): starts tx, locks repair_facilities FOR UPDATE
                  await clientA.query("BEGIN;");
                  await clientA.query(
                    "SELECT id FROM public.repair_facilities WHERE id = $1 FOR UPDATE;",
                    [facC1],
                  );

                  // Session B (techC1): attempts accept_facility_invitation -> locks repair_facilities FOR SHARE -> blocks on A
                  await clientB.query(
                    `SELECT set_config('request.jwt.claim.sub', '${techC1.authId}', false);`,
                  );
                  await clientB.query("SET ROLE authenticated;");

                  let bDone = false;
                  let bErr = null;
                  const bPromise = (async () => {
                    try {
                      await clientB.query("SELECT public.accept_facility_invitation($1);", [
                        memC1Id,
                      ]);
                      bDone = true;
                    } catch (err) {
                      bErr = err;
                    }
                  })();

                  await sleep(250);
                  assert.equal(bDone, false, "Session B must be blocked waiting on Session A lock");

                  // Session A completes facility closure and commits
                  await clientA.query(
                    `SELECT set_config('request.jwt.claim.sub', '${ownerC1.authId}', false);`,
                  );
                  await clientA.query("SET ROLE authenticated;");
                  await clientA.query("SELECT public.close_owned_facility($1);", [facC1]);
                  await clientA.query("COMMIT;");

                  await bPromise;
                  assert.ok(bErr, "Session B must fail after facility closure");
                  assert.notEqual(bErr.code, "40P01", "Zero 40P01 deadlock!");
                  assert.match(`${bErr.code} ${bErr.message}`, /22000.*FACILITY_CLOSED|02000/);
                } finally {
                  try {
                    await clientA.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientB.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientA.end();
                  } catch {}
                  try {
                    await clientB.end();
                  } catch {}
                }
              },
            );

            // CONC-02: accept_facility_invitation committing 'ACTIVE' vs close_owned_facility
            await concT.test(
              "CONC-02: accept_facility_invitation commits ACTIVE vs close_owned_facility blocks",
              async () => {
                const ownerC2 = await createPersona({
                  email: "owner.c2@test.demo",
                  role: "technician",
                  name: "Owner C2",
                  phone: "+919800020003",
                });
                const techC2 = await createPersona({
                  email: "tech.c2@test.demo",
                  role: "technician",
                  name: "Tech C2",
                  phone: "+919800020004",
                });
                const facC2 = await createFacility({
                  ownerProfileId: ownerC2.profileId,
                  name: "Facility C2",
                  phone: "+919800020003",
                  isActive: true,
                  dropOffApproved: true,
                });
                const memC2Res = await master.query(
                  `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
               VALUES ($1, $2, 'TECHNICIAN', 'INVITED')
               RETURNING id;`,
                  [facC2, techC2.profileId],
                );
                const memC2Id = memC2Res.rows[0].id;

                const clientA = new Client({ connectionString: DB_URL });
                const clientB = new Client({ connectionString: DB_URL });
                await clientA.connect();
                await clientB.connect();
                try {
                  await clientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
                  await clientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

                  // Session A accepts invitation and commits
                  await clientA.query(
                    `SELECT set_config('request.jwt.claim.sub', '${techC2.authId}', false);`,
                  );
                  await clientA.query("SET ROLE authenticated;");
                  await clientA.query("SELECT public.accept_facility_invitation($1);", [memC2Id]);

                  // Session B attempts close_owned_facility
                  await clientB.query(
                    `SELECT set_config('request.jwt.claim.sub', '${ownerC2.authId}', false);`,
                  );
                  await clientB.query("SET ROLE authenticated;");
                  let errB = null;
                  try {
                    await clientB.query("SELECT public.close_owned_facility($1);", [facC2]);
                  } catch (err) {
                    errB = err;
                  }
                  assert.ok(
                    errB,
                    "close_owned_facility must reject when active teammate committed",
                  );
                  assert.notEqual(errB.code, "40P01", "Zero 40P01 deadlock!");
                  assert.match(errB.message, /FACILITY_OWNERSHIP_TRANSFER_REQUIRED/);
                } finally {
                  try {
                    await clientA.end();
                  } catch {}
                  try {
                    await clientB.end();
                  } catch {}
                }
              },
            );

            // CONC-03: close_owned_facility locks repair_facilities FOR UPDATE vs submit_workshop_dropoff_repair
            await concT.test(
              "CONC-03: close_owned_facility FOR UPDATE vs submit_workshop_dropoff_repair",
              async () => {
                const ownerC3 = await createPersona({
                  email: "owner.c3@test.demo",
                  role: "technician",
                  name: "Owner C3",
                  phone: "+919800020005",
                });
                const farmerC3 = await createPersona({
                  email: "farmer.c3@test.demo",
                  role: "farmer",
                  name: "Farmer C3",
                  phone: "+919800020006",
                });
                const facC3 = await createFacility({
                  ownerProfileId: ownerC3.profileId,
                  name: "Facility C3",
                  phone: "+919800020005",
                  isActive: true,
                  dropOffApproved: true,
                });
                const eqC3 = await createEquipment({
                  farmerProfileId: farmerC3.profileId,
                  serialNumber: "SN-C3-001",
                });

                const clientA = new Client({ connectionString: DB_URL });
                const clientB = new Client({ connectionString: DB_URL });
                await clientA.connect();
                await clientB.connect();
                try {
                  await clientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
                  await clientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

                  // Session A locks repair_facilities FOR UPDATE
                  await clientA.query("BEGIN;");
                  await clientA.query(
                    "SELECT id FROM public.repair_facilities WHERE id = $1 FOR UPDATE;",
                    [facC3],
                  );

                  // Session B attempts submit_workshop_dropoff_repair -> blocks at repair_facilities FOR UPDATE
                  await clientB.query(
                    `SELECT set_config('request.jwt.claim.sub', '${farmerC3.authId}', false);`,
                  );
                  await clientB.query("SET ROLE authenticated;");

                  let bDone = false;
                  let bErr = null;
                  const bPromise = (async () => {
                    try {
                      await clientB.query(
                        `SELECT public.submit_workshop_dropoff_repair(
                       $1, $2, ARRAY['Engine breakdown'], 'Desc', 'Hingna', ARRAY[]::text[], '{}'::jsonb, 21.1458, 79.0882, 5.0
                     );`,
                        [eqC3, facC3],
                      );
                      bDone = true;
                    } catch (err) {
                      bErr = err;
                    }
                  })();

                  await sleep(250);
                  assert.equal(
                    bDone,
                    false,
                    "Session B must block waiting on repair_facilities lock",
                  );

                  // Session A closes facility and commits
                  await clientA.query(
                    `SELECT set_config('request.jwt.claim.sub', '${ownerC3.authId}', false);`,
                  );
                  await clientA.query("SET ROLE authenticated;");
                  await clientA.query("SELECT public.close_owned_facility($1);", [facC3]);
                  await clientA.query("COMMIT;");

                  await bPromise;
                  assert.ok(bErr, "Session B must fail because facility was closed");
                  assert.notEqual(bErr.code, "40P01", "Zero 40P01 deadlock!");
                } finally {
                  try {
                    await clientA.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientB.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientA.end();
                  } catch {}
                  try {
                    await clientB.end();
                  } catch {}
                }
              },
            );

            // CONC-04: submit_workshop_dropoff_repair vs farmer delete_user_account (canonical lock order)
            await concT.test(
              "CONC-04: submit_workshop_dropoff_repair vs farmer delete_user_account (zero 40P01)",
              async () => {
                const ownerC4 = await createPersona({
                  email: "owner.c4@test.demo",
                  role: "technician",
                  name: "Owner C4",
                  phone: "+919800020007",
                });
                const farmerC4 = await createPersona({
                  email: "farmer.c4@test.demo",
                  role: "farmer",
                  name: "Farmer C4",
                  phone: "+919800020008",
                });
                const facC4 = await createFacility({
                  ownerProfileId: ownerC4.profileId,
                  name: "Facility C4",
                  phone: "+919800020007",
                  isActive: true,
                  dropOffApproved: true,
                });
                const eqC4 = await createEquipment({
                  farmerProfileId: farmerC4.profileId,
                  serialNumber: "SN-C4-001",
                });

                const clientA = new Client({ connectionString: DB_URL });
                const clientB = new Client({ connectionString: DB_URL });
                await clientA.connect();
                await clientB.connect();
                try {
                  await clientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
                  await clientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

                  // Session A (farmerC4): locks equipment FOR UPDATE (matching delete_user_account Step 3b)
                  await clientA.query("BEGIN;");
                  await clientA.query("SELECT id FROM public.equipment WHERE id = $1 FOR UPDATE;", [
                    eqC4,
                  ]);

                  // Session B: as farmerC4, attempts submit_workshop_dropoff_repair -> locks equipment FOR SHARE -> blocks on A
                  await clientB.query(
                    `SELECT set_config('request.jwt.claim.sub', '${farmerC4.authId}', false);`,
                  );
                  await clientB.query("SET ROLE authenticated;");

                  let bDone = false;
                  let bErr = null;
                  const bPromise = (async () => {
                    try {
                      await clientB.query(
                        `SELECT public.submit_workshop_dropoff_repair(
                       $1, $2, ARRAY['Overheating'], 'Desc', 'Hingna', ARRAY[]::text[], '{}'::jsonb, 21.1458, 79.0882, 5.0
                     );`,
                        [eqC4, facC4],
                      );
                      bDone = true;
                    } catch (err) {
                      bErr = err;
                    }
                  })();

                  await sleep(250);
                  assert.equal(bDone, false, "Session B must block on equipment lock");

                  // Session A rolls back
                  await clientA.query("ROLLBACK;");

                  await bPromise;
                  if (bErr) {
                    assert.notEqual(bErr.code, "40P01", "Zero 40P01 deadlock!");
                  } else {
                    assert.equal(bDone, true);
                  }
                } finally {
                  try {
                    await clientA.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientB.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientA.end();
                  } catch {}
                  try {
                    await clientB.end();
                  } catch {}
                }
              },
            );

            // CONC-05: Concurrent delete_user_account for same solo user
            await concT.test(
              "CONC-05: Concurrent delete_user_account for same solo user serialized by advisory lock",
              async () => {
                const userC5 = await createPersona({
                  email: "solo.c5@test.demo",
                  role: "farmer",
                  name: "Solo Farmer C5",
                  phone: "+919800020009",
                });

                const clientA = new Client({ connectionString: DB_URL });
                const clientB = new Client({ connectionString: DB_URL });
                await clientA.connect();
                await clientB.connect();
                try {
                  await clientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
                  await clientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

                  await clientA.query(
                    `SELECT set_config('request.jwt.claim.sub', '${userC5.authId}', false);`,
                  );
                  await clientA.query("SET ROLE authenticated;");

                  await clientB.query(
                    `SELECT set_config('request.jwt.claim.sub', '${userC5.authId}', false);`,
                  );
                  await clientB.query("SET ROLE authenticated;");

                  const [resA, resB] = await Promise.allSettled([
                    clientA.query("SELECT public.delete_user_account() AS res;"),
                    clientB.query("SELECT public.delete_user_account() AS res;"),
                  ]);

                  const codes = [
                    resA.status === "rejected" ? resA.reason.code : null,
                    resB.status === "rejected" ? resB.reason.code : null,
                  ];
                  for (const code of codes) {
                    assert.notEqual(code, "40P01", "Zero 40P01 deadlock!");
                    assert.notEqual(code, "23503", "Zero 23503 foreign key violation!");
                  }
                  const successes = [
                    resA.status === "fulfilled" ? resA.value.rows[0].res : null,
                    resB.status === "fulfilled" ? resB.value.rows[0].res : null,
                  ].filter(Boolean);
                  assert.ok(
                    successes.some((s) => s.success === true),
                    "At least one session must successfully delete/anonymize user",
                  );
                } finally {
                  try {
                    await clientA.end();
                  } catch {}
                  try {
                    await clientB.end();
                  } catch {}
                }
              },
            );

            // CONC-06: transfer_facility_ownership vs close_owned_facility & vs T2 delete_user_account
            await concT.test(
              "CONC-06: transfer_facility_ownership vs close_owned_facility & vs T2 delete_user_account",
              async () => {
                const ownerC6 = await createPersona({
                  email: "owner.c6@test.demo",
                  role: "technician",
                  name: "Owner C6",
                  phone: "+919800020010",
                });
                const techC6 = await createPersona({
                  email: "tech.c6@test.demo",
                  role: "technician",
                  name: "Tech C6",
                  phone: "+919800020011",
                });
                const facC6 = await createFacility({
                  ownerProfileId: ownerC6.profileId,
                  name: "Facility C6",
                  phone: "+919800020010",
                  isActive: true,
                  dropOffApproved: true,
                });
                await master.query(
                  `INSERT INTO public.facility_memberships (facility_id, technician_profile_id, role, status)
               VALUES ($1, $2, 'TECHNICIAN', 'ACTIVE')
               ON CONFLICT (facility_id, technician_profile_id) DO NOTHING;`,
                  [facC6, techC6.profileId],
                );

                const clientA = new Client({ connectionString: DB_URL });
                const clientB = new Client({ connectionString: DB_URL });
                await clientA.connect();
                await clientB.connect();
                try {
                  await clientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
                  await clientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

                  // Part 1: transfer vs close
                  await clientA.query("BEGIN;");
                  await clientA.query(
                    "SELECT id FROM public.repair_facilities WHERE id = $1 FOR UPDATE;",
                    [facC6],
                  );

                  await clientB.query(
                    `SELECT set_config('request.jwt.claim.sub', '${ownerC6.authId}', false);`,
                  );
                  await clientB.query("SET ROLE authenticated;");

                  let bFin = false;
                  let bErr = null;
                  const bPromise = (async () => {
                    try {
                      await clientB.query("SELECT public.close_owned_facility($1);", [facC6]);
                      bFin = true;
                    } catch (err) {
                      bErr = err;
                    }
                  })();

                  await sleep(250);
                  assert.equal(
                    bFin,
                    false,
                    "Session B must block waiting on repair_facilities lock",
                  );

                  // Session A executes transfer and commits
                  await clientA.query(
                    `SELECT set_config('request.jwt.claim.sub', '${ownerC6.authId}', false);`,
                  );
                  await clientA.query("SET ROLE authenticated;");
                  await clientA.query("SELECT public.transfer_facility_ownership($1, $2);", [
                    facC6,
                    techC6.profileId,
                  ]);
                  await clientA.query("COMMIT;");

                  await bPromise;
                  assert.ok(
                    bErr,
                    "close_owned_facility must fail because caller is no longer owner",
                  );
                  assert.notEqual(bErr.code, "40P01", "Zero 40P01 deadlock!");

                  // Part 2: techC6 is now owner of active facC6. Calling delete_user_account is caught by Step 3g post-lock check
                  await clientA.query(
                    `SELECT set_config('request.jwt.claim.sub', '${techC6.authId}', false);`,
                  );
                  await clientA.query("SET ROLE authenticated;");
                  let delErr = null;
                  try {
                    await clientA.query("SELECT public.delete_user_account();");
                  } catch (err) {
                    delErr = err;
                  }
                  assert.ok(delErr, "techC6 must be rejected by Step 3g after becoming owner");
                  assert.match(
                    delErr.message,
                    /FACILITY_SOLO_CLOSURE_REQUIRED|FACILITY_OWNERSHIP_TRANSFER_REQUIRED/,
                  );
                  assert.notEqual(delErr.code, "40P01", "Zero 40P01 deadlock!");
                } finally {
                  try {
                    await clientA.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientB.query("ROLLBACK;");
                  } catch {}
                  try {
                    await clientA.end();
                  } catch {}
                  try {
                    await clientB.end();
                  } catch {}
                }
              },
            );
          },
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01H: M1-HIGH-02 Pre-Acceptance 'REQUESTED' Lock, Column DAC & Direct PostgREST Hardening
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01H: M1-HIGH-02 Pre-Acceptance 'REQUESTED' Lock, Column DAC & Direct PostgREST Hardening",
      async (subT) => {
        const farmerH = await seedPersona({
          email: "farmer.h02@test.demo",
          role: "farmer",
          name: "Suresh H02 Deshmukh",
          phone: "+919800008001",
        });
        const techH = await seedPersona({
          email: "tech.h02@test.demo",
          role: "technician",
          name: "Ramesh H02 Tech",
          phone: "+919800008002",
        });
        const techOtherH = await seedPersona({
          email: "techother.h02@test.demo",
          role: "technician",
          name: "Dinesh H02 Tech",
          phone: "+919800008003",
        });

        await master.query(
          `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone)
           VALUES
             ($1, 'H02 Garage', TRUE, TRUE, '+919800008002'),
             ($2, 'Other H02 Garage', TRUE, TRUE, '+919800008003')
           ON CONFLICT (profile_id) DO UPDATE SET is_verified = TRUE, is_available = TRUE;`,
          [techH.profileId, techOtherH.profileId],
        );

        const eqHRes = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
           VALUES ($1, 'Tractor', 'Mahindra', '575 DI', 'SN-H02-001', 150)
           RETURNING id;`,
          [farmerH.profileId],
        );
        const eqHId = eqHRes.rows[0].id;

        const farmerClient = await trackClient(farmerH.authId);
        const techClient = await trackClient(techH.authId);
        const techOtherClient = await trackClient(techOtherH.authId);

        // Fetch or create catalog part for parts request testing
        const partCheck = await master.query("SELECT id FROM public.service_centre_parts LIMIT 1;");
        let partHId;
        if (partCheck.rows.length > 0) {
          partHId = partCheck.rows[0].id;
        } else {
          const partRes = await master.query(
            `INSERT INTO public.service_centre_parts (service_centre_id, part_number, name, category, unit_cost, retail_price, stock_quantity)
             VALUES ($1, 'PART-H02-001', 'Drive Belt H02', 'Engine', 350.00, 500.00, 20)
             RETURNING id;`,
            [admin.profileId],
          );
          partHId = partRes.rows[0].id;
        }

        // TEST-15-01H.1: Direct technician update to COMPLETED fails closed (42501: DIRECT_COMPLETION_DISALLOWED)
        await subT.test(
          "TEST-15-01H.1: Direct client UPDATE repair_requests SET status = 'COMPLETED' fails 42501",
          async () => {
            const repComp = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, load_test_passed, symptoms, location)
               VALUES ('TB-H02-COMP-1', $1, $2, $3, 'IN_PROGRESS', 'DOORSTEP', TRUE, ARRAY['Brakes'], 'Farm')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const repCompId = repComp.rows[0].id;

            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_requests SET status = 'COMPLETED' WHERE id = $1;",
                  [repCompId],
                ),
              /42501.*DIRECT_COMPLETION_DISALLOWED/,
              "Direct technician UPDATE to COMPLETED must fail 42501 DIRECT_COMPLETION_DISALLOWED",
            );
            await expectSqlFailure(
              () =>
                farmerClient.query(
                  "UPDATE public.repair_requests SET status = 'COMPLETED' WHERE id = $1;",
                  [repCompId],
                ),
              /42501.*DIRECT_COMPLETION_DISALLOWED/,
              "Direct farmer UPDATE to COMPLETED must fail 42501 DIRECT_COMPLETION_DISALLOWED",
            );
          },
        );

        // TEST-15-01H.2: Direct column DAC update to completion_details fails closed (42501)
        await subT.test(
          "TEST-15-01H.2: Direct column DAC update to completion_details fails closed (42501)",
          async () => {
            const repComp = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, load_test_passed, symptoms, location)
               VALUES ('TB-H02-COMP-2', $1, $2, $3, 'IN_PROGRESS', 'DOORSTEP', TRUE, ARRAY['Brakes'], 'Farm')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const repCompId = repComp.rows[0].id;

            await expectSqlFailure(
              () =>
                techClient.query(
                  `UPDATE public.repair_requests SET completion_details = '{"bypass": true}'::jsonb WHERE id = $1;`,
                  [repCompId],
                ),
              "42501",
              "Direct technician UPDATE on completion_details must fail 42501 (column DAC)",
            );
            await expectSqlFailure(
              () =>
                farmerClient.query(
                  `UPDATE public.repair_requests SET completion_details = '{"bypass": true}'::jsonb WHERE id = $1;`,
                  [repCompId],
                ),
              "42501",
              "Direct farmer UPDATE on completion_details must fail 42501 (column DAC)",
            );
          },
        );

        // TEST-15-01H.3: GUC spoofing (SET LOCAL terrabyte.repair_op = 'complete_repair') fails closed (42501)
        await subT.test(
          "TEST-15-01H.3: GUC spoofing SET LOCAL terrabyte.repair_op fails closed (42501)",
          async () => {
            const repComp = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, load_test_passed, symptoms, location)
               VALUES ('TB-H02-COMP-3', $1, $2, $3, 'IN_PROGRESS', 'DOORSTEP', TRUE, ARRAY['Brakes'], 'Farm')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const repCompId = repComp.rows[0].id;

            await expectSqlFailure(
              async () => {
                await techClient.query("BEGIN;");
                try {
                  await techClient.query("SET LOCAL terrabyte.repair_op = 'complete_repair';");
                  await techClient.query(
                    "UPDATE public.repair_requests SET status = 'COMPLETED' WHERE id = $1;",
                    [repCompId],
                  );
                } finally {
                  await techClient.query("ROLLBACK;");
                }
              },
              /42501.*DIRECT_COMPLETION_DISALLOWED/,
              "GUC spoofing by authenticated technician must fail 42501 DIRECT_COMPLETION_DISALLOWED",
            );
          },
        );

        // TEST-15-01H.4: Farmer direct update from REQUESTED fails closed
        await subT.test(
          "TEST-15-01H.4: Farmer direct update from REQUESTED fails closed",
          async () => {
            const reqFarmer = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-H02-REQ-1', $1, $2, 'REQUESTED', 'DOORSTEP', ARRAY['Hydraulics'], 'Field')
               RETURNING id;`,
              [eqHId, farmerH.profileId],
            );
            const reqFarmerId = reqFarmer.rows[0].id;

            await expectSqlFailure(
              () =>
                farmerClient.query(
                  "UPDATE public.repair_requests SET status = 'ACCEPTED' WHERE id = $1;",
                  [reqFarmerId],
                ),
              /42501.*UNAUTHORIZED_STATUS_TRANSITION/,
              "Farmer direct UPDATE to ACCEPTED must fail 42501 UNAUTHORIZED_STATUS_TRANSITION",
            );
            await expectSqlFailure(
              () =>
                farmerClient.query(
                  "UPDATE public.repair_requests SET status = 'QUOTE_PENDING' WHERE id = $1;",
                  [reqFarmerId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Farmer direct UPDATE to QUOTE_PENDING must fail 22000 INVALID_PRE_ACCEPTANCE_TRANSITION",
            );
            await expectSqlFailure(
              () =>
                farmerClient.query(
                  "UPDATE public.repair_requests SET status = 'QUOTE_REVISED' WHERE id = $1;",
                  [reqFarmerId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Farmer direct UPDATE to QUOTE_REVISED must fail 22000 INVALID_PRE_ACCEPTANCE_TRANSITION",
            );
            await expectSqlFailure(
              () =>
                farmerClient.query(
                  "UPDATE public.repair_requests SET status = 'IN_PROGRESS' WHERE id = $1;",
                  [reqFarmerId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Farmer direct UPDATE to IN_PROGRESS must fail 22000 INVALID_PRE_ACCEPTANCE_TRANSITION",
            );
            await expectSqlFailure(
              () =>
                farmerClient.query(
                  "UPDATE public.repair_requests SET status = 'WAITING_FOR_PARTS' WHERE id = $1;",
                  [reqFarmerId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Farmer direct UPDATE to WAITING_FOR_PARTS must fail 22000 INVALID_PRE_ACCEPTANCE_TRANSITION",
            );
          },
        );

        // TEST-15-01H.5: Technician direct update from REQUESTED fails closed
        await subT.test(
          "TEST-15-01H.5: Technician direct update from REQUESTED fails closed",
          async () => {
            const reqTech = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-H02-REQ-2', $1, $2, $3, 'REQUESTED', 'DOORSTEP', ARRAY['Electrical'], 'Field')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const reqTechId = reqTech.rows[0].id;

            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_requests SET status = 'QUOTE_PENDING' WHERE id = $1;",
                  [reqTechId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Technician direct UPDATE to QUOTE_PENDING on REQUESTED must fail 22000",
            );
            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_requests SET status = 'QUOTE_REVISED' WHERE id = $1;",
                  [reqTechId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Technician direct UPDATE to QUOTE_REVISED on REQUESTED must fail 22000",
            );
            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_requests SET status = 'IN_PROGRESS' WHERE id = $1;",
                  [reqTechId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Technician direct UPDATE to IN_PROGRESS on REQUESTED must fail 22000",
            );
            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_requests SET status = 'WAITING_FOR_PARTS' WHERE id = $1;",
                  [reqTechId],
                ),
              /22000.*INVALID_PRE_ACCEPTANCE_TRANSITION/,
              "Technician direct UPDATE to WAITING_FOR_PARTS on REQUESTED must fail 22000",
            );
            await expectSqlFailure(
              () =>
                techClient.query(
                  "UPDATE public.repair_requests SET status = 'COMPLETED' WHERE id = $1;",
                  [reqTechId],
                ),
              /(22000.*CANNOT_COMPLETE_WITHOUT_LOAD_TEST|42501.*DIRECT_COMPLETION_DISALLOWED)/,
              "Technician direct UPDATE to COMPLETED on REQUESTED must fail closed",
            );
          },
        );

        // TEST-15-01H.6: Sibling RPC & RLS blocks on REQUESTED
        await subT.test(
          "TEST-15-01H.6: Sibling RPC & RLS blocks on REQUESTED repair ticket",
          async () => {
            const reqSib = await master.query(
              `INSERT INTO public.repair_requests (
                 job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location,
                 photos, assessment
               ) VALUES (
                 'TB-H02-REQ-3', $1, $2, $3, 'REQUESTED', 'DOORSTEP', ARRAY['Transmission'], 'Field',
                 ARRAY['https://storage.terrabyte.test/repairs/photo_sib.jpg'],
                 '{"visualDiagnostics": {"consent": {"optInGranted": true}}}'::jsonb
               ) RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const reqSibId = reqSib.rows[0].id;

            // a. create_quote_atomic on REQUESTED
            await expectSqlFailure(
              () =>
                techClient.query(
                  `SELECT public.create_quote_atomic($1, 'Labour notes', 1000, 18, '2 days', 'Warranty', '[]'::jsonb);`,
                  [reqSibId],
                ),
              /22000.*Cannot create quote: Repair ticket is in REQUESTED status/,
              "create_quote_atomic on REQUESTED must fail 22000",
            );

            // b. Direct quotes INSERT via RLS on REQUESTED
            await expectSqlFailure(
              () =>
                techClient.query(
                  `INSERT INTO public.quotes (repair_request_id, technician_id, labour_amount, tax_percent, labour_description, estimated_completion)
                   VALUES ($1, $2, 1000, 18, 'Labour notes', '2 days');`,
                  [reqSibId, techH.profileId],
                ),
              "42501",
              "Direct quote INSERT on REQUESTED repair must fail 42501 RLS policy",
            );

            // c. request_service_centre_part on REQUESTED
            await expectSqlFailure(
              () =>
                techClient.query(
                  `SELECT public.request_service_centre_part($1, $2, 1, 'Need belt');`,
                  [reqSibId, partHId],
                ),
              /22000.*Cannot request parts for repair in REQUESTED status/,
              "request_service_centre_part on REQUESTED must fail 22000",
            );

            // d. record_load_test_signoff on REQUESTED
            await expectSqlFailure(
              () =>
                techClient.query(
                  `SELECT public.record_load_test_signoff($1, TRUE, 'Engine temp normal 85C, pressure 4.2 bar');`,
                  [reqSibId],
                ),
              /22000.*INVALID_STATUS.*REQUESTED/,
              "record_load_test_signoff on REQUESTED must fail 22000",
            );

            // e. record_load_test_signoff on WAITING_FOR_PARTS
            const reqPartsHold = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-H02-WFP-1', $1, $2, $3, 'WAITING_FOR_PARTS', 'DOORSTEP', ARRAY['Clutch'], 'Field')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            await expectSqlFailure(
              () =>
                techClient.query(
                  `SELECT public.record_load_test_signoff($1, TRUE, 'Engine temp normal 85C, pressure 4.2 bar');`,
                  [reqPartsHold.rows[0].id],
                ),
              /22000.*INVALID_STATUS.*WAITING_FOR_PARTS/,
              "record_load_test_signoff on WAITING_FOR_PARTS must fail 22000",
            );

            // f. claim_repair_visual_diagnostic by technician on REQUESTED
            const claimTechRes = await techClient.query(
              `SELECT public.claim_repair_visual_diagnostic($1, FALSE) AS res;`,
              [reqSibId],
            );
            assert.equal(claimTechRes.rows[0].res.success, false);
            assert.equal(
              claimTechRes.rows[0].res.error,
              "CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST",
            );
          },
        );

        // TEST-15-01H.7: Farmer visual diagnostic claim succeeds on REQUESTED with consent and photos
        await subT.test(
          "TEST-15-01H.7: Farmer visual diagnostic claim succeeds on REQUESTED with consent and photos",
          async () => {
            const reqVd = await master.query(
              `INSERT INTO public.repair_requests (
                 job_number, equipment_id, farmer_id, status, delivery_mode, symptoms, location,
                 photos, assessment
               ) VALUES (
                 'TB-H02-VD-1', $1, $2, 'REQUESTED', 'DOORSTEP', ARRAY['Belt worn'], 'Field',
                 ARRAY['https://storage.terrabyte.test/repairs/photo1.jpg'],
                 '{"visualDiagnostics": {"consent": {"optInGranted": true}}}'::jsonb
               ) RETURNING id;`,
              [eqHId, farmerH.profileId],
            );
            const reqVdId = reqVd.rows[0].id;

            const claimFarmerRes = await farmerClient.query(
              `SELECT public.claim_repair_visual_diagnostic($1, FALSE) AS res;`,
              [reqVdId],
            );
            assert.equal(
              claimFarmerRes.rows[0].res.success,
              true,
              "Farmer intake diagnostic on REQUESTED must succeed",
            );
            assert.ok(claimFarmerRes.rows[0].res.claim_token, "Must return claim_token");
          },
        );

        // TEST-15-01H.8: Admin force-rescan visual diagnostic claim succeeds on REQUESTED
        await subT.test(
          "TEST-15-01H.8: Admin force-rescan visual diagnostic claim succeeds on REQUESTED",
          async () => {
            const reqVdAdmin = await master.query(
              `INSERT INTO public.repair_requests (
                 job_number, equipment_id, farmer_id, status, delivery_mode, symptoms, location,
                 photos, assessment
               ) VALUES (
                 'TB-H02-VD-2', $1, $2, 'REQUESTED', 'DOORSTEP', ARRAY['Gear tooth chipped'], 'Field',
                 ARRAY['https://storage.terrabyte.test/repairs/photo2.jpg'],
                 '{"visualDiagnostics": {"status": "FAILED", "consent": {"optInGranted": true}}}'::jsonb
               ) RETURNING id;`,
              [eqHId, farmerH.profileId],
            );
            const reqVdAdminId = reqVdAdmin.rows[0].id;

            const claimAdminRes = await adminClient.query(
              `SELECT public.claim_repair_visual_diagnostic($1, TRUE) AS res;`,
              [reqVdAdminId],
            );
            assert.equal(
              claimAdminRes.rows[0].res.success,
              true,
              "Admin force-rescan on REQUESTED must succeed",
            );
            assert.ok(claimAdminRes.rows[0].res.claim_token, "Must return claim_token for admin");
          },
        );

        // TEST-15-01H.9: Farmer quote approval and change request succeed
        await subT.test(
          "TEST-15-01H.9: Farmer quote approval and change request succeed",
          async () => {
            const reqQ = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-H02-QUOTE-1', $1, $2, $3, 'ACCEPTED', 'DOORSTEP', ARRAY['Alternator'], 'Field')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const reqQId = reqQ.rows[0].id;

            // Technician formulates quote -> moves to QUOTE_PENDING
            const quoteRes = await techClient.query(
              `SELECT public.create_quote_atomic($1, 'Alternator rewinding', 1200, 18, '1 day', '3 months', '[]'::jsonb) AS res;`,
              [reqQId],
            );
            assert.ok(quoteRes.rows[0].res.id, "Quote must be created");

            const checkQPending = await master.query(
              "SELECT status FROM public.repair_requests WHERE id = $1;",
              [reqQId],
            );
            assert.equal(checkQPending.rows[0].status, "QUOTE_PENDING");

            // Farmer requests quote revision: update quote to REVISED and repair to QUOTE_REVISED
            await farmerClient.query("UPDATE public.quotes SET status = 'REVISED' WHERE id = $1;", [
              quoteRes.rows[0].res.id,
            ]);
            await farmerClient.query(
              "UPDATE public.repair_requests SET status = 'QUOTE_REVISED', clarification_note = 'Can you lower labour?' WHERE id = $1;",
              [reqQId],
            );
            const checkQRevised = await master.query(
              "SELECT status FROM public.repair_requests WHERE id = $1;",
              [reqQId],
            );
            assert.equal(checkQRevised.rows[0].status, "QUOTE_REVISED");

            // Technician reformulates quote -> moves to QUOTE_PENDING
            await techClient.query(
              `SELECT public.create_quote_atomic($1, 'Alternator rewinding (discounted)', 1000, 18, '1 day', '3 months', '[]'::jsonb);`,
              [reqQId],
            );

            // Farmer approves quote: QUOTE_PENDING -> IN_PROGRESS
            await farmerClient.query(
              "UPDATE public.repair_requests SET status = 'IN_PROGRESS' WHERE id = $1;",
              [reqQId],
            );
            const checkQApproved = await master.query(
              "SELECT status FROM public.repair_requests WHERE id = $1;",
              [reqQId],
            );
            assert.equal(checkQApproved.rows[0].status, "IN_PROGRESS");
          },
        );

        // TEST-15-01H.10: Full legitimate technician lifecycle
        await subT.test(
          "TEST-15-01H.10: Full legitimate technician lifecycle (REQUESTED -> ACCEPTED -> quote -> approve -> load test -> complete_repair())",
          async () => {
            // Step 1: Dedicated equipment and repair request in REQUESTED with assigned technician
            const eqFull = await master.query(
              `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
               VALUES ($1, 'Tractor', 'John Deere', '5050 D', 'SN-H02-FULL-001', 320)
               RETURNING id;`,
              [farmerH.profileId],
            );
            const eqFullId = eqFull.rows[0].id;

            const reqFull = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-H02-FULL-1', $1, $2, $3, 'REQUESTED', 'DOORSTEP', ARRAY['Hydraulic pump leakage'], 'Field')
               RETURNING id;`,
              [eqFullId, farmerH.profileId, techH.profileId],
            );
            const reqFullId = reqFull.rows[0].id;

            // Step 2: Technician accepts request -> status = 'ACCEPTED'
            await techClient.query(
              "UPDATE public.repair_requests SET status = 'ACCEPTED' WHERE id = $1;",
              [reqFullId],
            );
            const fullAccepted = await master.query(
              "SELECT status, technician_id FROM public.repair_requests WHERE id = $1;",
              [reqFullId],
            );
            assert.equal(fullAccepted.rows[0].status, "ACCEPTED");
            assert.equal(fullAccepted.rows[0].technician_id, techH.profileId);

            // Step 3: Technician formulates quote -> QUOTE_PENDING
            const fullQuoteRes = await techClient.query(
              `SELECT public.create_quote_atomic(
                 $1, 'Pump seal replacement & recalibration', 1500, 18, '2 days', '6 months warranty',
                 jsonb_build_array(
                   jsonb_build_object('part_name', 'Pump O-Ring Kit', 'quantity', 1, 'unit_price', 400, 'part_source', 'In van stock')
                 )
               ) AS res;`,
              [reqFullId],
            );
            const fullQuoteId = fullQuoteRes.rows[0].res.id;

            // Step 4: Farmer approves quote -> IN_PROGRESS
            await farmerClient.query(
              "UPDATE public.quotes SET status = 'APPROVED' WHERE id = $1;",
              [fullQuoteId],
            );
            await farmerClient.query(
              "UPDATE public.repair_requests SET status = 'IN_PROGRESS' WHERE id = $1;",
              [reqFullId],
            );

            // Step 5: Technician requisitions part -> service_centre_part_requests
            const partReqRes = await techClient.query(
              `SELECT public.request_service_centre_part($1, $2, 1, 'Backup pump gasket') AS res;`,
              [reqFullId, partHId],
            );
            assert.ok(partReqRes.rows[0].res.part_request_id, "Part request must succeed");

            // Service centre hands off requested parts
            await master.query(
              "UPDATE public.service_centre_part_requests SET status = 'HANDED_OFF', handed_off_at = now() WHERE id = $1;",
              [partReqRes.rows[0].res.part_request_id],
            );

            // Step 6: Technician conducts load test sign-off -> load_test_passed = TRUE
            const ltRes = await techClient.query(
              `SELECT public.record_load_test_signoff($1, TRUE, 'Hydraulic pressure test 180 bar for 20 mins without leakage') AS res;`,
              [reqFullId],
            );
            assert.equal(ltRes.rows[0].res.success, true);
            assert.equal(ltRes.rows[0].res.load_test_passed, true);

            // Step 7: Technician completes repair via complete_repair() RPC
            const compResult = await techClient.query(
              `SELECT public.complete_repair($1, 'Replaced hydraulic pump seal and load tested', NULL, TRUE) AS res;`,
              [reqFullId],
            );
            assert.ok(compResult.rows[0].res.repair_id, "complete_repair must return repair_id");
            assert.ok(
              compResult.rows[0].res.service_history_id,
              "complete_repair must return service_history_id",
            );
            assert.equal(compResult.rows[0].res.equipment_restored, true);

            // Step 8: Verify repair_requests status and completion_details
            const fullRow = await master.query(
              "SELECT status, technician_id, completion_details FROM public.repair_requests WHERE id = $1;",
              [reqFullId],
            );
            assert.equal(fullRow.rows[0].status, "COMPLETED");
            assert.equal(fullRow.rows[0].technician_id, techH.profileId);
            assert.equal(fullRow.rows[0].completion_details.tested, true);
            assert.equal(
              fullRow.rows[0].completion_details.notes,
              "Replaced hydraulic pump seal and load tested",
            );

            // Step 9: Verify service_history record and equipment status
            const fullSh = await master.query(
              "SELECT equipment_id, repair_request_id, technician_profile_id, total_cost::float8 FROM public.service_history WHERE id = $1;",
              [compResult.rows[0].res.service_history_id],
            );
            assert.equal(fullSh.rows[0].equipment_id, eqFullId);
            assert.equal(fullSh.rows[0].repair_request_id, reqFullId);
            assert.equal(fullSh.rows[0].technician_profile_id, techH.profileId);
            assert.equal(fullSh.rows[0].total_cost, 2242);

            const eqRestored = await master.query(
              "SELECT status FROM public.equipment WHERE id = $1;",
              [eqFullId],
            );
            assert.equal(eqRestored.rows[0].status, "Operational");

            // Step 10: Verify session GUC is restored to empty
            const gucCheck = await techClient.query(
              "SELECT current_setting('terrabyte.repair_op', true) AS op;",
            );
            assert.ok(
              !gucCheck.rows[0].op || gucCheck.rows[0].op === "",
              "GUC must be restored to empty after completion",
            );
          },
        );

        // TEST-15-01H.11: GUC restoration verification after failing complete_repair() call
        await subT.test(
          "TEST-15-01H.11: GUC restoration verification after failing complete_repair() call",
          async () => {
            await expectSqlFailure(
              () =>
                techClient.query(
                  `SELECT public.complete_repair('00000000-0000-0000-0000-000000000099'::uuid, 'Failing attempt', NULL, TRUE);`,
                ),
              null,
              "complete_repair on non-existent repair must fail",
            );

            const gucFailCheck = await techClient.query(
              "SELECT current_setting('terrabyte.repair_op', true) AS op;",
            );
            assert.ok(
              !gucFailCheck.rows[0].op || gucFailCheck.rows[0].op === "",
              "GUC must be restored to empty even after complete_repair() throws an exception",
            );
          },
        );

        // TEST-15-01H.12: Two-session PG17 concurrency test: concurrent decline_repair_request vs create_quote_atomic
        await subT.test(
          "TEST-15-01H.12: Two-session PG17 concurrency test: decline_repair_request vs create_quote_atomic",
          async () => {
            const reqConc = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-H02-CONC-1', $1, $2, $3, 'ACCEPTED', 'DOORSTEP', ARRAY['PTO shaft bearing'], 'Field')
               RETURNING id;`,
              [eqHId, farmerH.profileId, techH.profileId],
            );
            const reqConcId = reqConc.rows[0].id;

            const concClientA = new Client({ connectionString: DB_URL });
            const concClientB = new Client({ connectionString: DB_URL });
            await concClientA.connect();
            await concClientB.connect();
            try {
              await concClientA.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");
              await concClientB.query("SET lock_timeout = '3s'; SET statement_timeout = '5s';");

              await concClientA.query(
                `SELECT set_config('request.jwt.claim.sub', '${techH.authId}', false);`,
              );
              await concClientA.query("SET ROLE authenticated;");

              await concClientB.query(
                `SELECT set_config('request.jwt.claim.sub', '${techH.authId}', false);`,
              );
              await concClientB.query("SET ROLE authenticated;");

              const results = await Promise.allSettled([
                concClientA.query(
                  `SELECT public.create_quote_atomic($1, 'PTO overhaul', 2000, 18, '3 days', '6 months', '[]'::jsonb);`,
                  [reqConcId],
                ),
                concClientB.query(
                  `SELECT public.decline_repair_request($1, 'Cannot source parts for vintage model') AS res;`,
                  [reqConcId],
                ),
              ]);

              const [resA, resB] = results;
              if (resA.status === "rejected") {
                assert.notEqual(
                  resA.reason.code,
                  "40P01",
                  "Session A must not fail with 40P01 deadlock",
                );
              }
              if (resB.status === "rejected") {
                assert.notEqual(
                  resB.reason.code,
                  "40P01",
                  "Session B must not fail with 40P01 deadlock",
                );
              }

              assert.ok(
                resA.status === "fulfilled" || resB.status === "fulfilled",
                "At least one concurrent operation must resolve successfully",
              );

              const finalRow = await master.query(
                "SELECT status, technician_id FROM public.repair_requests WHERE id = $1;",
                [reqConcId],
              );
              assert.ok(
                ["QUOTE_PENDING", "REQUESTED"].includes(finalRow.rows[0].status),
                `Final status must be QUOTE_PENDING or REQUESTED, got ${finalRow.rows[0].status}`,
              );
            } finally {
              try {
                await concClientA.query("ROLLBACK;");
              } catch {}
              try {
                await concClientB.query("ROLLBACK;");
              } catch {}
              try {
                await concClientA.end();
              } catch {}
              try {
                await concClientB.end();
              } catch {}
            }
          },
        );

        // TEST-15-01H.13: Static UI, API & Service Layer Guards for M1-HIGH-02
        await subT.test(
          "TEST-15-01H.13: Static UI, API & Service Layer Guards for M1-HIGH-02",
          async () => {
            const rootDir = process.cwd();

            // 1. Technician job page gates REQUESTED AI scans with amber banner & preserves photo inspection
            const techJobPath = path.join(rootDir, "src/routes/technician/job/$id.tsx");
            const techJobContent = fs.readFileSync(techJobPath, "utf8");
            assert.match(
              techJobContent,
              /Accept this job to run AI diagnostic scans\./,
              "Technician job page must render amber acceptance banner for REQUESTED jobs",
            );
            assert.match(
              techJobContent,
              /canRescan=\{r\.status\s*!==\s*["']REQUESTED["']\}/,
              "Technician job page must pass canRescan={r.status !== 'REQUESTED'} to VisualDefectDiagnosticViewer",
            );
            assert.match(
              techJobContent,
              /photos=\{breakdownPhotos\}/,
              "Technician job page must preserve breakdown photos inspection in read-only mode",
            );

            // 2. Visual defect API handles CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST cleanly (HTTP 409/400)
            const apiPath = path.join(rootDir, "src/routes/api/assess-visual-defect.ts");
            const apiContent = fs.readFileSync(apiPath, "utf8");
            assert.match(
              apiContent,
              /CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST/,
              "assess-visual-defect.ts must handle CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST",
            );
            assert.match(
              apiContent,
              /errCode === "CANNOT_CLAIM_DIAGNOSTIC_UNACCEPTED_REQUEST"/,
              "assess-visual-defect.ts must map unaccepted request error to client response",
            );

            // 3. Zero client services perform raw .update({ status: "COMPLETED" }) or completion_details writes
            const serviceFiles = [
              "src/lib/services/repair-requests.ts",
              "src/lib/services/quotes.ts",
              "src/lib/services/parts-desk.ts",
              "src/lib/services/handover.ts",
            ];

            for (const relPath of serviceFiles) {
              const fullPath = path.join(rootDir, relPath);
              const content = fs.readFileSync(fullPath, "utf8");

              assert.doesNotMatch(
                content,
                /\.update\(\s*\{[^}]*status\s*:\s*["']COMPLETED["']/i,
                `Client service ${relPath} must not perform raw .update({ status: 'COMPLETED' })`,
              );

              assert.doesNotMatch(
                content,
                /\.update\(\s*\{[^}]*completion_details/i,
                `Client service ${relPath} must not perform raw .update({ completion_details })`,
              );
            }

            // 4. Verify completeRepair RPC delegation
            const repairServiceContent = fs.readFileSync(
              path.join(rootDir, "src/lib/services/repair-requests.ts"),
              "utf8",
            );
            assert.match(
              repairServiceContent,
              /supabase\.rpc\(\s*["']complete_repair["']/,
              "completeRepair service must delegate to supabase.rpc('complete_repair')",
            );
          },
        );
      },
    );

    // -------------------------------------------------------------------------
    // TEST-15-01I: M1-MED-01/02/03 Server Lifecycle Decline Attribution, Notification Scoping, Seed Parity & Audit Nullification
    // -------------------------------------------------------------------------
    await t.test(
      "TEST-15-01I: M1-MED-01/02/03 Server Lifecycle Decline Attribution, Notification Scoping, Seed Parity & Audit Nullification",
      async (subT) => {
        const farmerI = await seedPersona({
          email: "farmer.i01@test.demo",
          role: "farmer",
          name: "Vithalrao I01 Patil",
          phone: "+919800009001",
        });
        const techI = await seedPersona({
          email: "tech.i01@test.demo",
          role: "technician",
          name: "Ramesh I01 Tech",
          phone: "+919800009002",
        });
        const adminI = await seedPersona({
          email: "admin.i01@test.demo",
          role: "admin",
          name: "Nagpur I01 Admin",
          phone: "+919800009003",
        });

        await master.query(
          `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone)
           VALUES ($1, 'I01 Garage', TRUE, TRUE, '+919800009002')
           ON CONFLICT (profile_id) DO UPDATE SET is_verified = TRUE, is_available = TRUE;`,
          [techI.profileId],
        );

        const eqIRes = await master.query(
          `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
           VALUES ($1, 'Tractor', 'Mahindra', '575 DI', 'SN-I01-001', 500)
           RETURNING id;`,
          [farmerI.profileId],
        );
        const eqIId = eqIRes.rows[0].id;

        const techIClient = await trackClient(techI.authId);
        const adminIClient = await trackClient(adminI.authId);

        // Subtest 1: Admin declines assigned 'REQUESTED' ticket (M1-MED-01)
        await subT.test(
          "TEST-15-01I.1: Admin decline on assigned REQUESTED ticket appends assigned tech UUID and logs admin actor in timeline",
          async () => {
            const rep1 = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-I01-DEC-1', $1, $2, $3, 'REQUESTED', 'DOORSTEP', ARRAY['Hydraulics failure'], 'Nagpur Farm 1')
               RETURNING id;`,
              [eqIId, farmerI.profileId, techI.profileId],
            );
            const rep1Id = rep1.rows[0].id;

            const res = await adminIClient.query(
              "SELECT id, status, technician_id, declined_by FROM public.decline_repair_request($1, 'Admin reassigning to field specialist');",
              [rep1Id],
            );
            const row = res.rows[0];
            assert.equal(row.status, "REQUESTED");
            assert.equal(row.technician_id, null);
            assert.ok(
              row.declined_by.includes(techI.profileId),
              "declined_by must contain assigned tech ID",
            );
            assert.ok(
              !row.declined_by.includes(adminI.profileId),
              "declined_by must NOT contain admin ID",
            );

            const tlRes = await master.query(
              "SELECT created_by_role, created_by_id, note FROM public.repair_timeline WHERE repair_request_id = $1 ORDER BY created_at DESC LIMIT 1;",
              [rep1Id],
            );
            assert.equal(tlRes.rows[0].created_by_role, "admin");
            assert.equal(tlRes.rows[0].created_by_id, adminI.profileId);
            assert.ok(tlRes.rows[0].note.includes("Admin reassigning to field specialist"));
          },
        );

        // Subtest 2: Assigned technician declines own 'REQUESTED' ticket (M1-MED-01)
        await subT.test(
          "TEST-15-01I.2: Assigned technician declines own REQUESTED ticket -> returns to queue with technician in declined_by",
          async () => {
            const rep2 = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-I01-DEC-2', $1, $2, $3, 'REQUESTED', 'DOORSTEP', ARRAY['PTO seal leak'], 'Nagpur Farm 2')
               RETURNING id;`,
              [eqIId, farmerI.profileId, techI.profileId],
            );
            const rep2Id = rep2.rows[0].id;

            const res = await techIClient.query(
              "SELECT id, status, technician_id, declined_by FROM public.decline_repair_request($1, 'Too busy with urgent harvester repairs');",
              [rep2Id],
            );
            const row = res.rows[0];
            assert.equal(row.status, "REQUESTED");
            assert.equal(row.technician_id, null);
            assert.ok(row.declined_by.includes(techI.profileId));

            const tlRes = await master.query(
              "SELECT created_by_role, created_by_id, note FROM public.repair_timeline WHERE repair_request_id = $1 ORDER BY created_at DESC LIMIT 1;",
              [rep2Id],
            );
            assert.equal(tlRes.rows[0].created_by_role, "technician");
            assert.equal(tlRes.rows[0].created_by_id, techI.profileId);
          },
        );

        // Subtest 3: Decline unassigned ticket fails closed (M1-MED-01)
        await subT.test(
          "TEST-15-01I.3: Decline on unassigned ticket (technician_id IS NULL) fails closed with CANNOT_DECLINE_UNASSIGNED (22000)",
          async () => {
            const rep3 = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-I01-DEC-3', $1, $2, NULL, 'REQUESTED', 'DOORSTEP', ARRAY['Brake adjustment'], 'Nagpur Farm 3')
               RETURNING id;`,
              [eqIId, farmerI.profileId],
            );
            const rep3Id = rep3.rows[0].id;

            await expectSqlFailure(
              () =>
                adminIClient.query(
                  "SELECT public.decline_repair_request($1, 'Admin attempting unassigned decline');",
                  [rep3Id],
                ),
              "22000",
              "Admin declining unassigned ticket must fail 22000",
            );
            await expectSqlFailure(
              () =>
                techIClient.query(
                  "SELECT public.decline_repair_request($1, 'Tech attempting unassigned decline');",
                  [rep3Id],
                ),
              "22000",
              "Technician declining unassigned ticket must fail 22000",
            );
          },
        );

        // Subtest 4: service_role execute privilege and decline execution (M1-MED-01)
        await subT.test(
          "TEST-15-01I.4: service_role holds EXECUTE privilege and executes decline_repair_request with admin claims",
          async () => {
            const privRes = await master.query(
              "SELECT pg_catalog.has_function_privilege('service_role', 'public.decline_repair_request(uuid, text)', 'EXECUTE') AS has_exec;",
            );
            assert.equal(
              privRes.rows[0].has_exec,
              true,
              "service_role must hold EXECUTE on decline_repair_request",
            );

            const rep4 = await master.query(
              `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, status, delivery_mode, symptoms, location)
               VALUES ('TB-I01-DEC-4', $1, $2, $3, 'REQUESTED', 'DOORSTEP', ARRAY['Electrical short'], 'Nagpur Farm 4')
               RETURNING id;`,
              [eqIId, farmerI.profileId, techI.profileId],
            );
            const rep4Id = rep4.rows[0].id;

            await master.query("BEGIN;");
            try {
              await master.query("SET LOCAL ROLE service_role;");
              await master.query(
                `SELECT set_config('request.jwt.claim.sub', '${adminI.authId}', true);`,
              );
              await master.query(
                "SELECT set_config('request.jwt.claim.role', 'service_role', true);",
              );
              const res = await master.query(
                "SELECT id, status, technician_id, declined_by FROM public.decline_repair_request($1, 'Automated timeout decline');",
                [rep4Id],
              );
              assert.equal(res.rows[0].status, "REQUESTED");
              assert.equal(res.rows[0].technician_id, null);
              assert.ok(res.rows[0].declined_by.includes(techI.profileId));
              await master.query("COMMIT;");
            } catch (err) {
              await master.query("ROLLBACK;");
              throw err;
            }
          },
        );

        // Subtest 5: reset_demo_data() scoped notification cleanup & demo equipment restoration (M1-MED-02)
        await subT.test(
          "TEST-15-01I.5: reset_demo_data cleans demo broadcast & staff notifications, preserves real non-demo notices, and restores baseline",
          async () => {
            const demoFarmerAuth = "00000000-0000-0000-0001-000000000001";
            const demoTechProf = "00000000-0000-0000-0002-000000000001";
            const demoTractorId = "00000000-0000-0000-0010-000000000001";

            // Ensure demo personas exist in auth.users and profile contacts
            await master.query(`
              INSERT INTO auth.users (id, email)
              VALUES
                ('${demoFarmerAuth}', 'farmer.staging@terrabyte.app'),
                ('00000000-0000-0000-0002-000000000001', 'tech.staging@terrabyte.app'),
                ('00000000-0000-0000-0003-000000000001', 'admin.staging@terrabyte.app')
              ON CONFLICT (id) DO NOTHING;
              UPDATE public.profiles SET auth_user_id = '${demoFarmerAuth}', email = 'farmer.staging@terrabyte.app' WHERE id = '${demoFarmerAuth}';
              UPDATE public.profiles SET auth_user_id = '00000000-0000-0000-0002-000000000001', email = 'tech.staging@terrabyte.app' WHERE id = '00000000-0000-0000-0002-000000000001';
              UPDATE public.profiles SET auth_user_id = '00000000-0000-0000-0003-000000000001', email = 'admin.staging@terrabyte.app' WHERE id = '00000000-0000-0000-0003-000000000001';
            `);

            // Advance demo tractor hours above baseline and insert demo correction
            await master.query("BEGIN;");
            await master.query("SET LOCAL ROLE postgres;");
            await master.query("SET terrabyte.equipment_op = 'governed_teardown';");
            await master.query("SET terrabyte.allow_governed_teardown = 'on';");
            await master.query(
              `UPDATE public.equipment SET operating_hours = 1500 WHERE id = '${demoTractorId}';`,
            );
            await master.query(
              `UPDATE public.equipment SET operating_hours = 750 WHERE id = '${eqIId}';`,
            );
            await master.query("COMMIT;");

            await master.query(`
              INSERT INTO public.equipment_hour_corrections (
                equipment_id, current_hours_at_request, proposed_hours, requested_by, requested_by_role, status, reason
              ) VALUES
                ('${demoTractorId}', 1500, 1300, '${demoFarmerAuth}', 'farmer', 'PENDING', 'Demo farmer typo fix'),
                ('${eqIId}', 750, 720, '${farmerI.profileId}', 'farmer', 'PENDING', 'Real farmer meter check');
            `);

            // Insert test notifications:
            // 1. Demo broadcast notice to /admin matching demo equipment
            // 2. Demo staff notice
            // 3. Real non-demo admin broadcast notice (Mahindra 575 DI at real non-demo hours 750 -> 720)
            // 4. Real non-demo technician notification
            // 5. Real non-demo farmer personal notification
            await master.query(`
              INSERT INTO public.notifications (recipient_role, recipient_user_id, notification_text, link_target, is_read, created_at)
              VALUES
                ('admin', NULL, 'Hour correction pending verification for Mahindra 575 DI (1500 -> 1300 hrs).', '/admin', false, NOW()),
                ('technician', '${demoTechProf}', 'Demo Tech Alert: Check TB-8841', '/technician', false, NOW()),
                ('admin', NULL, 'Hour correction pending verification for Mahindra 575 DI (750 -> 720 hrs).', '/admin', false, NOW()),
                ('technician', '${techI.profileId}', 'Real Tech Alert: Scheduled service ready', '/technician', false, NOW()),
                ('farmer', '${farmerI.profileId}', 'Real Farmer Alert: Unique personal tractor update', '/farmer', false, NOW());
            `);

            const demoFarmerClient = await trackClient(demoFarmerAuth);
            const resetRes = (
              await demoFarmerClient.query("SELECT public.reset_demo_data() AS res;")
            ).rows[0].res;
            assert.equal(resetRes.success, true);

            // Assert demo notices deleted
            const demoBrdCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.notifications WHERE notification_text LIKE '%1500 -> 1300%' AND link_target = '/admin';",
              )
            ).rows[0].cnt;
            assert.equal(demoBrdCnt, 0, "Demo broadcast notification must be wiped");

            const demoStaffCnt = (
              await master.query(
                `SELECT count(*)::int AS cnt FROM public.notifications WHERE recipient_user_id = '${demoTechProf}';`,
              )
            ).rows[0].cnt;
            assert.equal(demoStaffCnt, 0, "Demo staff notification must be wiped");

            // Assert real non-demo notices 100% preserved
            const realBrdCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.notifications WHERE notification_text LIKE '%750 -> 720%' AND link_target = '/admin';",
              )
            ).rows[0].cnt;
            assert.equal(
              realBrdCnt,
              1,
              "Real farmer admin broadcast notice must be 100% preserved",
            );

            const realTechCnt = (
              await master.query(
                `SELECT count(*)::int AS cnt FROM public.notifications WHERE recipient_user_id = '${techI.profileId}' AND notification_text = 'Real Tech Alert: Scheduled service ready';`,
              )
            ).rows[0].cnt;
            assert.equal(realTechCnt, 1, "Real tech notification must be 100% preserved");

            const realFarmerCnt = (
              await master.query(
                `SELECT count(*)::int AS cnt FROM public.notifications WHERE recipient_user_id = '${farmerI.profileId}' AND notification_text = 'Real Farmer Alert: Unique personal tractor update';`,
              )
            ).rows[0].cnt;
            assert.equal(realFarmerCnt, 1, "Real farmer notification must be 100% preserved");

            // Assert baseline hours restored
            const eqHours = (
              await master.query(
                `SELECT id, demo_code, operating_hours FROM public.equipment WHERE demo_code IN ('e1', 'e2', 'e3') ORDER BY demo_code;`,
              )
            ).rows;
            assert.equal(eqHours.find((e) => e.demo_code === "e1")?.operating_hours, 1240);
            assert.equal(eqHours.find((e) => e.demo_code === "e2")?.operating_hours, 3120);
            assert.equal(eqHours.find((e) => e.demo_code === "e3")?.operating_hours, 890);
          },
        );

        // Subtest 6: Static check on supabase/seed.sql (M1-MED-02)
        await subT.test(
          "TEST-15-01I.6: Static verification of supabase/seed.sql synchronization (e2, e3, parts conflict, service_history immutability)",
          () => {
            const seedContent = fs.readFileSync(
              path.join(process.cwd(), "supabase/seed.sql"),
              "utf8",
            );

            // e2 synchronized to VST Shakti 130 DI with 3120 hours
            assert.match(
              seedContent,
              /'Power Tiller',\s*'VST Shakti',\s*'130 DI'[\s\S]*?3120[\s\S]*?'e2'/,
              "seed.sql must declare e2 as VST Shakti 130 DI with 3120 hours",
            );

            // e3 synchronized to John Deere W70 with 890 hours
            assert.match(
              seedContent,
              /'Harvester',\s*'John Deere',\s*'W70'[\s\S]*?890[\s\S]*?'e3'/,
              "seed.sql must declare e3 as John Deere W70 with 890 hours",
            );

            // service_centre_parts specifies service_centre_id and ON CONFLICT (service_centre_id, part_number)
            assert.match(
              seedContent,
              /INSERT INTO public\.service_centre_parts\s*\([\s\S]*?service_centre_id[\s\S]*?ON CONFLICT\s*\(\s*service_centre_id\s*,\s*part_number\s*\)\s*DO UPDATE SET/,
              "seed.sql must include service_centre_id and composite conflict target for parts",
            );

            // service_history uses ON CONFLICT (id) DO NOTHING to honor immutability trigger
            assert.match(
              seedContent,
              /INSERT INTO public\.service_history[\s\S]*?ON CONFLICT\s*\(id\)\s*DO NOTHING;/,
              "seed.sql must use ON CONFLICT (id) DO NOTHING on public.service_history",
            );
          },
        );

        // Subtest 7: delete_user_account() hard-delete cross-equipment hour log nullification (M1-MED-03)
        await subT.test(
          "TEST-15-01I.7: delete_user_account sets submitted_by = NULL on cross-equipment hour logs during hard deletion",
          async () => {
            const techDel1 = await seedPersona({
              email: "techdel1.i01@test.demo",
              role: "technician",
              name: "Clean Tech Del 1",
              phone: "+919800009011",
            });
            await master.query(
              `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available)
               VALUES ($1, 'Del Tech 1 Garage', TRUE, TRUE);`,
              [techDel1.profileId],
            );

            // TechDel1 logs hours on farmerI's tractor (eqIId)
            const logRes = await master.query(
              `INSERT INTO public.equipment_hour_logs (equipment_id, previous_hours, recorded_hours, entry_type, submitted_by, submitted_by_role, notes)
               VALUES ($1, 500, 510, 'TECHNICIAN_WORKFLOW', $2, 'technician', 'Test log before deletion')
               RETURNING id;`,
              [eqIId, techDel1.profileId],
            );
            const logId = logRes.rows[0].id;

            const techDel1Client = await trackClient(techDel1.authId);
            const delRes = (
              await techDel1Client.query("SELECT public.delete_user_account() AS res;")
            ).rows[0].res;
            assert.equal(delRes.success, true);
            assert.equal(delRes.anonymized, false);

            // Profile and auth user are purged
            const profCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.profiles WHERE id = $1;",
                [techDel1.profileId],
              )
            ).rows[0].cnt;
            const authCnt = (
              await master.query("SELECT count(*)::int AS cnt FROM auth.users WHERE id = $1;", [
                techDel1.authId,
              ])
            ).rows[0].cnt;
            assert.equal(profCnt, 0);
            assert.equal(authCnt, 0);

            // Farmer's hour log is 100% PRESERVED with submitted_by = NULL
            const survLog = (
              await master.query(
                "SELECT id, equipment_id, recorded_hours, submitted_by FROM public.equipment_hour_logs WHERE id = $1;",
                [logId],
              )
            ).rows[0];
            assert.ok(survLog, "Hour log must survive actor account deletion");
            assert.equal(survLog.equipment_id, eqIId);
            assert.equal(survLog.recorded_hours, 510);
            assert.equal(survLog.submitted_by, null, "submitted_by must be nullified");
          },
        );

        // Subtest 8: delete_user_account() hard-delete cross-equipment hour correction nullification (M1-MED-03)
        await subT.test(
          "TEST-15-01I.8: delete_user_account sets requested_by = NULL and reviewed_by = NULL on cross-equipment hour corrections",
          async () => {
            const techDel2 = await seedPersona({
              email: "techdel2.i01@test.demo",
              role: "technician",
              name: "Clean Tech Del 2",
              phone: "+919800009012",
            });
            await master.query(
              `INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available)
               VALUES ($1, 'Del Tech 2 Garage', TRUE, TRUE);`,
              [techDel2.profileId],
            );

            // Downward hour correction on farmerI's tractor (510 -> 495)
            const corrRes = await master.query(
              `INSERT INTO public.equipment_hour_corrections (equipment_id, current_hours_at_request, proposed_hours, requested_by, requested_by_role, reviewed_by, reviewed_at, status, reason)
               VALUES ($1, 510, 495, $2, 'technician', $2, NOW(), 'APPROVED', 'Meter drift adjustment test')
               RETURNING id;`,
              [eqIId, techDel2.profileId],
            );
            const corrId = corrRes.rows[0].id;

            const techDel2Client = await trackClient(techDel2.authId);
            const delRes = (
              await techDel2Client.query("SELECT public.delete_user_account() AS res;")
            ).rows[0].res;
            assert.equal(delRes.success, true);
            assert.equal(delRes.anonymized, false);

            const profCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.profiles WHERE id = $1;",
                [techDel2.profileId],
              )
            ).rows[0].cnt;
            assert.equal(profCnt, 0);

            // Farmer's hour correction is 100% PRESERVED with requested_by = NULL and reviewed_by = NULL
            const survCorr = (
              await master.query(
                "SELECT id, equipment_id, requested_by, reviewed_by FROM public.equipment_hour_corrections WHERE id = $1;",
                [corrId],
              )
            ).rows[0];
            assert.ok(survCorr, "Hour correction must survive actor account deletion");
            assert.equal(survCorr.equipment_id, eqIId);
            assert.equal(survCorr.requested_by, null, "requested_by must be nullified");
            assert.equal(survCorr.reviewed_by, null, "reviewed_by must be nullified");
          },
        );

        // Subtest 9: delete_user_account() owned equipment hour records purge (M1-MED-03)
        await subT.test(
          "TEST-15-01I.9: delete_user_account cleanly purges owned equipment and all associated hour records without touching other farmers",
          async () => {
            const farmerDel = await seedPersona({
              email: "farmerdel.i01@test.demo",
              role: "farmer",
              name: "Clean Farmer Del",
              phone: "+919800009013",
            });

            const eqDel = await master.query(
              `INSERT INTO public.equipment (farmer_id, type, make, model, serial_number, operating_hours)
               VALUES ($1, 'Tractor', 'Sonalika', 'DI 745', 'SN-DEL-EQ-001', 300)
               RETURNING id;`,
              [farmerDel.profileId],
            );
            const eqDelId = eqDel.rows[0].id;

            const logDel = await master.query(
              `INSERT INTO public.equipment_hour_logs (equipment_id, previous_hours, recorded_hours, entry_type, submitted_by, submitted_by_role, notes)
               VALUES ($1, 0, 300, 'INITIAL_REGISTRATION', $2, 'farmer', 'Initial hours registration')
               RETURNING id;`,
              [eqDelId, farmerDel.profileId],
            );
            const logDelId = logDel.rows[0].id;

            const corrDel = await master.query(
              `INSERT INTO public.equipment_hour_corrections (equipment_id, current_hours_at_request, proposed_hours, requested_by, requested_by_role, status, reason)
               VALUES ($1, 300, 280, $2, 'farmer', 'PENDING', 'Farmer adjustment reason')
               RETURNING id;`,
              [eqDelId, farmerDel.profileId],
            );
            const corrDelId = corrDel.rows[0].id;

            const farmerDelClient = await trackClient(farmerDel.authId);
            const delRes = (
              await farmerDelClient.query("SELECT public.delete_user_account() AS res;")
            ).rows[0].res;
            assert.equal(delRes.success, true);
            assert.equal(delRes.anonymized, false);

            // Assert departing farmer's equipment and records are purged
            const eqCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.equipment WHERE id = $1;",
                [eqDelId],
              )
            ).rows[0].cnt;
            const logCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.equipment_hour_logs WHERE id = $1;",
                [logDelId],
              )
            ).rows[0].cnt;
            const corrCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.equipment_hour_corrections WHERE id = $1;",
                [corrDelId],
              )
            ).rows[0].cnt;
            assert.equal(eqCnt, 0, "Owned equipment must be deleted");
            assert.equal(logCnt, 0, "Owned equipment hour logs must be deleted");
            assert.equal(corrCnt, 0, "Owned equipment hour corrections must be deleted");

            // Assert other farmer's equipment (eqIId) and hour records remain 100% untouched
            const otherEqCnt = (
              await master.query(
                "SELECT count(*)::int AS cnt FROM public.equipment WHERE id = $1;",
                [eqIId],
              )
            ).rows[0].cnt;
            assert.equal(otherEqCnt, 1, "Other farmer's equipment must remain intact");
          },
        );

        // Subtest 10: Static verification of declineRepairRequest client guard & error mapping (M1-MED-01 Task 4)
        await subT.test(
          "TEST-15-01I.10: Static verification of declineRepairRequest client guard for unassigned repairs and CANNOT_DECLINE_UNASSIGNED mapping",
          () => {
            const repairServiceContent = fs.readFileSync(
              path.join(process.cwd(), "src/lib/services/repair-requests.ts"),
              "utf8",
            );

            assert.match(
              repairServiceContent,
              /if\s*\(\s*!repair\.technician_id\s*\)\s*\{\s*throw new Error\(\s*["']Cannot decline an unassigned repair job\.["']\s*\);?\s*\}/,
              "declineRepairRequest must reject unassigned tickets client-side before RPC call",
            );

            assert.match(
              repairServiceContent,
              /declineError\.message\?\.includes\(\s*["']CANNOT_DECLINE_UNASSIGNED["']\s*\)/,
              "declineRepairRequest must explicitly map CANNOT_DECLINE_UNASSIGNED RPC errors",
            );
          },
        );
      },
    );
  },
);
