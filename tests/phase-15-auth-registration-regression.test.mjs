import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

const { Client } = pg;
const DB_URL =
  process.env.TEST_DATABASE_URL || "postgresql://supabase_admin:postgres@127.0.0.1:54332/postgres";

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

test(
  "Phase 15 M1 Auth & Registration Regression Suite (Strategy B Trigger Restoration)",
  {
    skip: !dbAvailable && "Live PG17 tests require local PostgreSQL container on TEST_DATABASE_URL",
  },
  async (t) => {
    const master = new Client({ connectionString: DB_URL });
    await master.connect();
    await master.query("SET search_path = public, auth, extensions;");
    await master.query("SELECT pg_advisory_lock(140001);");

    t.after(async () => {
      try {
        await master.query("SELECT pg_advisory_unlock(140001);");
      } catch {}
      try {
        await master.end();
      } catch {}
    });

    await master.query(`
      TRUNCATE TABLE
        public.equipment_hour_logs,
        public.equipment_hour_corrections,
        public.notifications,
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

    await t.test(
      "Trigger catalog, ownership, SECURITY DEFINER hardening & grant matrix",
      async () => {
        const trgRes = await master.query(`
          SELECT t.tgname, t.tgenabled, p.proname, r.rolname AS fn_owner, p.prosecdef, p.proconfig
          FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          JOIN pg_proc p ON p.oid = t.tgfoid
          JOIN pg_roles r ON r.oid = p.proowner
          WHERE n.nspname = 'auth' AND c.relname = 'users' AND t.tgname = 'on_auth_user_created';
        `);
        assert.equal(trgRes.rows.length, 1, "on_auth_user_created must exist on auth.users");
        assert.equal(trgRes.rows[0].tgenabled, "O");
        assert.equal(trgRes.rows[0].proname, "handle_new_user");
        assert.equal(trgRes.rows[0].fn_owner, "postgres");
        assert.equal(trgRes.rows[0].prosecdef, true);
        assert.ok(
          Array.isArray(trgRes.rows[0].proconfig) &&
            trgRes.rows[0].proconfig.some(
              (entry) => entry === 'search_path=""' || entry === "search_path=",
            ),
          "handle_new_user() must pin SET search_path = ''",
        );

        const notifFnRes = await master.query(`
          SELECT r.rolname AS fn_owner, p.prosecdef, p.proconfig
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          JOIN pg_roles r ON r.oid = p.proowner
          WHERE n.nspname = 'public' AND p.proname = 'notify_admin_on_technician_registration';
        `);
        assert.equal(notifFnRes.rows.length, 1);
        assert.equal(notifFnRes.rows[0].fn_owner, "postgres");
        assert.equal(notifFnRes.rows[0].prosecdef, true);
        assert.ok(
          Array.isArray(notifFnRes.rows[0].proconfig) &&
            notifFnRes.rows[0].proconfig.some(
              (entry) => entry === 'search_path=""' || entry === "search_path=",
            ),
          "notify_admin_on_technician_registration() must pin SET search_path = ''",
        );

        // Grant checks
        const privRes = await master.query(`
          SELECT
            has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE') AS anon_hnu,
            has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') AS auth_hnu,
            has_function_privilege('supabase_auth_admin', 'public.handle_new_user()', 'EXECUTE') AS sba_hnu,
            has_function_privilege('anon', 'public.notify_admin_on_technician_registration()', 'EXECUTE') AS anon_notif,
            has_function_privilege('authenticated', 'public.notify_admin_on_technician_registration()', 'EXECUTE') AS auth_notif;
        `);
        assert.equal(privRes.rows[0].anon_hnu, false);
        assert.equal(privRes.rows[0].auth_hnu, false);
        assert.equal(privRes.rows[0].sba_hnu, true);
        assert.equal(privRes.rows[0].anon_notif, false);
        assert.equal(privRes.rows[0].auth_notif, false);

        // Legacy duplicate role trigger dropped while #35 tr_protect_profile_role preserved
        const roleTrgRes = await master.query(`
          SELECT tgname
          FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'profiles' AND NOT t.tgisinternal;
        `);
        const names = roleTrgRes.rows.map((r) => r.tgname);
        assert.ok(!names.includes("trg_protect_profile_role"));
        assert.ok(names.includes("tr_protect_profile_role"));
      },
    );

    await t.test(
      "Farmer self-registration (supabase_auth_admin context) creates decoupled profile, contacts & auth secrets",
      async () => {
        const uidRes = await master.query("SELECT gen_random_uuid() AS id;");
        const farmerAuthId = uidRes.rows[0].id;

        await master.query("BEGIN;");
        try {
          await master.query("SET LOCAL SESSION AUTHORIZATION 'supabase_auth_admin';");
          await master.query(
            `INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data, created_at)
             VALUES ($1, 'farmer.reg@terrabyte.demo', 'authenticated', 'authenticated',
               '{"role":"farmer","full_name":"Kisan Borade","village":"Katol","phone":"+919877770001"}'::jsonb,
               now()
             );`,
            [farmerAuthId],
          );
          await master.query("COMMIT;");
        } catch (err) {
          await master.query("ROLLBACK;");
          throw err;
        }

        const profRes = await master.query(
          "SELECT id, role, full_name, village, phone, email, auth_user_id FROM public.profiles WHERE auth_user_id = $1;",
          [farmerAuthId],
        );
        assert.equal(profRes.rows.length, 1);
        const prof = profRes.rows[0];
        assert.notEqual(prof.id, farmerAuthId, "Profile UUID must be decoupled from auth_user_id");
        assert.equal(prof.role, "farmer");
        assert.equal(prof.full_name, "Kisan Borade");
        assert.equal(prof.village, "Katol");
        assert.equal(prof.phone, "+919877770001");
        assert.equal(prof.email, "farmer.reg@terrabyte.demo");

        const contactRes = await master.query(
          "SELECT phone, village FROM public.profile_contacts WHERE profile_id = $1;",
          [prof.id],
        );
        assert.equal(contactRes.rows.length, 1);
        assert.equal(contactRes.rows[0].phone, "+919877770001");

        const secretRes = await master.query(
          "SELECT auth_user_id, email FROM public.profile_auth_secrets WHERE profile_id = $1;",
          [prof.id],
        );
        assert.equal(secretRes.rows.length, 1);
        assert.equal(secretRes.rows[0].auth_user_id, farmerAuthId);

        const techRes = await master.query(
          "SELECT count(*)::int AS cnt FROM public.technician_profiles WHERE profile_id = $1;",
          [prof.id],
        );
        assert.equal(techRes.rows[0].cnt, 0);
      },
    );

    await t.test(
      "Technician self-registration creates unverified technician_profiles & single admin notification",
      async () => {
        const uidRes = await master.query("SELECT gen_random_uuid() AS id;");
        const techAuthId = uidRes.rows[0].id;

        await master.query(
          `INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data, created_at)
           VALUES ($1, 'tech.reg@terrabyte.demo', 'authenticated', 'authenticated',
             '{"role":"technician","full_name":"Sunil Thakare","workshop":"Katol Diesel Works","phone":"+919877770002"}'::jsonb,
             now()
           );`,
          [techAuthId],
        );

        const profRes = await master.query(
          "SELECT id, role FROM public.profiles WHERE auth_user_id = $1;",
          [techAuthId],
        );
        assert.equal(profRes.rows.length, 1);
        assert.equal(profRes.rows[0].role, "technician");
        const techProfId = profRes.rows[0].id;

        const tpRes = await master.query(
          "SELECT workshop_name, is_verified, is_available, phone FROM public.technician_profiles WHERE profile_id = $1;",
          [techProfId],
        );
        assert.equal(tpRes.rows.length, 1);
        assert.equal(tpRes.rows[0].workshop_name, "Katol Diesel Works");
        assert.equal(tpRes.rows[0].is_verified, false);
        assert.equal(tpRes.rows[0].is_available, true);

        const notifRes = await master.query(
          `SELECT recipient_role, link_target, notification_text
           FROM public.notifications
           WHERE link_target = '/admin/technicians' AND notification_text LIKE $1;`,
          [`%[Ref: ${techProfId}]%`],
        );
        assert.equal(
          notifRes.rows.length,
          1,
          "Technician registration must emit exactly one admin notification",
        );
        assert.equal(notifRes.rows[0].recipient_role, "admin");
      },
    );

    await t.test(
      "Pre-provisioned Admin stub links on matching auth.users insert and preserves role = admin",
      async () => {
        const adminProfRes = await master.query(
          `INSERT INTO public.profiles (id, role, full_name, email, phone)
           VALUES (gen_random_uuid(), 'admin', 'Preprovisioned Admin', 'pre.admin@terrabyte.demo', '+919877770099')
           RETURNING id;`,
        );
        const adminProfId = adminProfRes.rows[0].id;
        await master.query(
          `INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email)
           VALUES ($1, NULL, 'pre.admin@terrabyte.demo');`,
          [adminProfId],
        );

        const adminAuthIdRes = await master.query("SELECT gen_random_uuid() AS id;");
        const adminAuthId = adminAuthIdRes.rows[0].id;

        await master.query(
          `INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data, created_at)
           VALUES ($1, 'PRE.ADMIN@terrabyte.demo', 'authenticated', 'authenticated',
             '{"role":"farmer","village":"Nagpur"}'::jsonb, now()
           );`,
          [adminAuthId],
        );

        const linkedRes = await master.query(
          "SELECT id, auth_user_id, role FROM public.profiles WHERE email = 'pre.admin@terrabyte.demo';",
        );
        assert.equal(
          linkedRes.rows.length,
          1,
          "Must link existing admin profile without creating a duplicate",
        );
        assert.equal(linkedRes.rows[0].id, adminProfId);
        assert.equal(linkedRes.rows[0].auth_user_id, adminAuthId);
        assert.equal(linkedRes.rows[0].role, "admin");
      },
    );

    await t.test(
      "Privilege escalation clamp: self-signup claiming role = admin clamps strictly to farmer",
      async () => {
        const uidRes = await master.query("SELECT gen_random_uuid() AS id;");
        const escAuthId = uidRes.rows[0].id;

        await master.query(
          `INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data, created_at)
           VALUES ($1, 'attacker@terrabyte.demo', 'authenticated', 'authenticated',
             '{"role":"admin","full_name":"Escalation Attempt"}'::jsonb, now()
           );`,
          [escAuthId],
        );

        const profRes = await master.query(
          "SELECT role FROM public.profiles WHERE auth_user_id = $1;",
          [escAuthId],
        );
        assert.equal(profRes.rows.length, 1);
        assert.equal(
          profRes.rows[0].role,
          "farmer",
          "Self-signup with role=admin must clamp strictly to farmer",
        );
      },
    );

    await t.test(
      "Strategy B compatibility: bare PG fixture auth.users(id, email) skips auto-provisioning",
      async () => {
        const bareRes = await master.query(
          "INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'bare.fixture@test.demo') RETURNING id;",
        );
        const bareId = bareRes.rows[0].id;

        const profCount = await master.query(
          "SELECT count(*)::int AS cnt FROM public.profiles WHERE auth_user_id = $1;",
          [bareId],
        );
        assert.equal(
          profCount.rows[0].cnt,
          0,
          "Bare PG test fixture must NOT auto-provision profiles",
        );
      },
    );
  },
);
