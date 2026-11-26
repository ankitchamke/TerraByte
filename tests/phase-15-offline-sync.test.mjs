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

// -----------------------------------------------------------------------------
// TEST-15-05E (Static Contracts): Outbox v2, Sync Engine, Conflict Drawer & Copy
// -----------------------------------------------------------------------------
test("TEST-15-05E: IndexedDB v2 mutation_outbox, bounded sync-queue engine, Conflict Drawer, Shell banner & PrototypeStatusCard", () => {
  const readCacheSrc = fs.readFileSync(path.join(ROOT, "src/lib/offline/read-cache.ts"), "utf8");
  assert.match(readCacheSrc, /DB_VERSION\s*=\s*2/, "read-cache.ts must upgrade IndexedDB to v2");
  assert.match(
    readCacheSrc,
    /STORE_MUTATION_OUTBOX\s*=\s*"mutation_outbox"/,
    "read-cache.ts must define mutation_outbox object store",
  );
  assert.match(
    readCacheSrc,
    /\$\{profileId\}::\$\{clientMutationId\}/,
    "Outbox keys must be partitioned by profileId",
  );
  assert.match(
    readCacheSrc,
    /clearAllOfflineUserData[\s\S]*STORE_MUTATION_OUTBOX/,
    "clearAllOfflineUserData must wipe mutation_outbox",
  );
  assert.match(
    readCacheSrc,
    /purgeProfileOfflineCache[\s\S]*STORE_MUTATION_OUTBOX/,
    "purgeProfileOfflineCache must delete profile mutation_outbox entries",
  );

  const authSrc = fs.readFileSync(path.join(ROOT, "src/lib/auth.ts"), "utf8");
  const tbSrc = fs.readFileSync(path.join(ROOT, "src/components/tb.tsx"), "utf8");
  const profileSvcSrc = fs.readFileSync(path.join(ROOT, "src/lib/services/profile.ts"), "utf8");
  const rootSrc = fs.readFileSync(path.join(ROOT, "src/routes/__root.tsx"), "utf8");
  assert.match(authSrc, /clearAllOfflineUserData/, "signOut() must clear offline cache + outbox");
  assert.match(
    tbSrc,
    /clearAllOfflineUserData/,
    "handleExecuteReset() must clear offline cache + outbox",
  );
  assert.match(
    profileSvcSrc,
    /clearAllOfflineUserData/,
    "deleteUserAccount() must clear offline cache + outbox",
  );
  assert.match(rootSrc, /recordActiveProfileId/, "__root.tsx must enforce cross-profile purge");

  const syncQueuePath = path.join(ROOT, "src/lib/offline/sync-queue.ts");
  assert.ok(fs.existsSync(syncQueuePath), "src/lib/offline/sync-queue.ts must exist");
  const syncSrc = fs.readFileSync(syncQueuePath, "utf8");
  assert.match(
    syncSrc,
    /OFFLINE_ALLOWED_MUTATION_TYPES[^=]*=\s*\[\s*"UPSERT_CHECKLIST_ITEM",\s*"ADD_REPAIR_NOTE",?\s*\]/,
    "sync-queue.ts must strictly restrict queued types to UPSERT_CHECKLIST_ITEM & ADD_REPAIR_NOTE",
  );
  assert.doesNotMatch(
    syncSrc,
    /SAVE_DIAGNOSIS_FINDINGS|complete_repair|approve_quote/,
    "sync-queue.ts must never queue diagnosis, quote, or completion actions",
  );
  assert.match(syncSrc, /replay_offline_checklist_item/, "Must call checklist replay RPC");
  assert.match(syncSrc, /replay_offline_repair_note/, "Must call repair-note replay RPC");
  assert.match(
    syncSrc,
    /FAILED_TRANSIENT/,
    "Must track FAILED_TRANSIENT preserving original clientMutationId across retries",
  );
  assert.match(
    syncSrc,
    /crypto\.randomUUID/,
    "Must generate fresh UUIDv4 on new draft or post-NEEDS_REVIEW overwrite",
  );
  assert.match(syncSrc, /"online"/, "Must auto-flush on window online event");
  assert.match(syncSrc, /"visibilitychange"/, "Must auto-flush on visibilitychange event");
  assert.match(syncSrc, /"focus"/, "Must auto-flush on window focus event");

  const drawerPath = path.join(ROOT, "src/components/offline/sync-outbox-drawer.tsx");
  assert.ok(fs.existsSync(drawerPath), "SyncOutboxDrawer component must exist");
  const drawerSrc = fs.readFileSync(drawerPath, "utf8");
  assert.match(drawerSrc, /Keep Server/, "Conflict drawer must provide Keep Server resolution");
  assert.match(
    drawerSrc,
    /Overwrite with My Change/,
    "Conflict drawer must provide Overwrite with My Change resolution",
  );
  assert.match(drawerSrc, /Sync Now/, "Drawer must expose manual Sync Now control");

  const panelSrc = fs.readFileSync(
    path.join(ROOT, "src/components/checklists/technician-checklist-panel.tsx"),
    "utf8",
  );
  assert.match(
    panelSrc,
    /enqueueOfflineChecklistItem/,
    "TechnicianChecklistPanel must queue checklist edits offline",
  );

  const techJobSrc = fs.readFileSync(path.join(ROOT, "src/routes/technician/job/$id.tsx"), "utf8");
  assert.match(
    techJobSrc,
    /SyncOutboxDrawer/,
    "technician/job/$id.tsx must mount SyncOutboxDrawer",
  );
  assert.match(
    techJobSrc,
    /enqueueOfflineRepairNote/,
    "technician/job/$id.tsx must queue repair notes offline",
  );
  assert.match(
    techJobSrc,
    /isInternal/,
    "technician/job/$id.tsx must support internal technician note toggle",
  );

  assert.doesNotMatch(
    tbSrc,
    /queued sync coming in M5/i,
    "Shell banner must no longer say 'queued sync coming in M5'",
  );

  const protoSrc = fs.readFileSync(
    path.join(ROOT, "src/components/prototype-status-card.tsx"),
    "utf8",
  );
  assert.match(
    protoSrc,
    /Verified preventive rule & package catalog \+ technician offline sync \(staging\)/,
    "PrototypeStatusCard must reflect completed M5 offline sync copy",
  );
});

// -----------------------------------------------------------------------------
// Live PG17 Integration Suite (TEST-15-05A .. TEST-15-05D)
// -----------------------------------------------------------------------------
if (dbAvailable) {
  test("TEST-15-05 (PG17): M5 Offline Mutation Receipts, Idempotent Replay, OCC Conflicts, Reassignment, Pruning & Teardown", async (t) => {
    const master = await getContextClient(null, "supabase_admin");
    await master.query("SELECT pg_advisory_lock(140001);");

    const f1Auth = "a5100000-0000-4000-8000-000000000001";
    const f1Prof = "b5100000-0000-4000-8000-000000000001";
    const fHardAuth = "a5100000-0000-4000-8000-000000000002";
    const fHardProf = "b5100000-0000-4000-8000-000000000002";
    const t1Auth = "a5100000-0000-4000-8000-000000000003";
    const t1Prof = "b5100000-0000-4000-8000-000000000003";
    const t2Auth = "a5100000-0000-4000-8000-000000000004";
    const t2Prof = "b5100000-0000-4000-8000-000000000004";
    const adminAuth = "a5100000-0000-4000-8000-000000000005";
    const adminProf = "b5100000-0000-4000-8000-000000000005";

    const eq1 = "d5100000-0000-4000-8000-000000000001";
    const eqHard = "d5100000-0000-4000-8000-000000000002";
    const rReq = "e5100000-0000-4000-8000-000000000001";
    const rAct1 = "e5100000-0000-4000-8000-000000000002";
    const rAct2 = "e5100000-0000-4000-8000-000000000003";
    const rOld = "e5100000-0000-4000-8000-000000000004";
    const rRec = "e5100000-0000-4000-8000-000000000005";

    const seededAuthIds = [f1Auth, fHardAuth, t1Auth, t2Auth, adminAuth];
    const seededProfIds = [f1Prof, fHardProf, t1Prof, t2Prof, adminProf];
    const seededEqIds = [eq1, eqHard];

    t.after(async () => {
      try {
        await master.query("BEGIN;");
        await master.query("SET LOCAL ROLE postgres;");
        await master.query("SET LOCAL terrabyte.allow_governed_teardown = 'on';");
        await master.query("SET LOCAL terrabyte.equipment_op = 'governed_teardown';");
        await master.query("SET LOCAL terrabyte.facility_op = 'governed_closure';");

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
          "DELETE FROM public.offline_mutation_receipts WHERE actor_profile_id = ANY($1::uuid[]) OR repair_request_id = ANY($2::uuid[]);",
          [seededProfIds, repIds],
        );
        await master.query(
          "DELETE FROM public.repair_checklist_items WHERE repair_request_id = ANY($1::uuid[]);",
          [repIds],
        );
        await master.query(
          "DELETE FROM public.repair_notes WHERE repair_request_id = ANY($1::uuid[]);",
          [repIds],
        );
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
        await master.query(
          "DELETE FROM public.equipment_hour_logs WHERE equipment_id = ANY($1::uuid[]);",
          [seededEqIds],
        );
        await master.query("DELETE FROM public.equipment WHERE id = ANY($1::uuid[]);", [
          seededEqIds,
        ]);
        await master.query(
          "DELETE FROM public.technician_profiles WHERE profile_id = ANY($1::uuid[]);",
          [seededProfIds],
        );
        await master.query(
          "DELETE FROM public.profile_contacts WHERE profile_id = ANY($1::uuid[]);",
          [seededProfIds],
        );
        await master.query(
          "DELETE FROM public.profile_auth_secrets WHERE profile_id = ANY($1::uuid[]);",
          [seededProfIds],
        );
        await master.query("DELETE FROM public.profiles WHERE id = ANY($1::uuid[]);", [
          seededProfIds,
        ]);
        await master.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[]);", [seededAuthIds]);
        await master.query("COMMIT;");
      } catch (err) {
        try {
          await master.query("ROLLBACK;");
        } catch {}
        console.error("TEST-15-05 cleanup error:", err);
      } finally {
        try {
          await master.query("SELECT pg_advisory_unlock(140001);");
        } catch {}
        await master.end();
      }
    });

    await master.query(`
      INSERT INTO auth.users (id, email) VALUES
        ('${f1Auth}', 't05.f1@t.test'),
        ('${fHardAuth}', 't05.fhard@t.test'),
        ('${t1Auth}', 't05.t1@t.test'),
        ('${t2Auth}', 't05.t2@t.test'),
        ('${adminAuth}', 't05.admin@t.test')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.profiles (id, auth_user_id, role, full_name, village, phone, email) VALUES
        ('${f1Prof}', '${f1Auth}', 'farmer', 'T05 Farmer 1', 'Hingna', '+919850100001', 't05.f1@t.test'),
        ('${fHardProf}', '${fHardAuth}', 'farmer', 'T05 Farmer Hard', 'Saoner', '+919850100002', 't05.fhard@t.test'),
        ('${t1Prof}', '${t1Auth}', 'technician', 'T05 Tech 1', 'Hingna', '+919850100003', 't05.t1@t.test'),
        ('${t2Prof}', '${t2Auth}', 'technician', 'T05 Tech 2', 'Hingna', '+919850100004', 't05.t2@t.test'),
        ('${adminProf}', '${adminAuth}', 'admin', 'T05 Admin', 'Nagpur', '+919850100005', 't05.admin@t.test')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.profile_auth_secrets (profile_id, auth_user_id, email) VALUES
        ('${f1Prof}', '${f1Auth}', 't05.f1@t.test'),
        ('${fHardProf}', '${fHardAuth}', 't05.fhard@t.test'),
        ('${t1Prof}', '${t1Auth}', 't05.t1@t.test'),
        ('${t2Prof}', '${t2Auth}', 't05.t2@t.test'),
        ('${adminProf}', '${adminAuth}', 't05.admin@t.test')
      ON CONFLICT (profile_id) DO NOTHING;

      INSERT INTO public.technician_profiles (profile_id, workshop_name, is_verified, is_available, phone) VALUES
        ('${t1Prof}', 'T05 Hub 1', TRUE, TRUE, '+919850100003'),
        ('${t2Prof}', 'T05 Hub 2', TRUE, TRUE, '+919850100004')
      ON CONFLICT (profile_id) DO NOTHING;

      INSERT INTO public.equipment (id, farmer_id, type, make, model, serial_number, operating_hours) VALUES
        ('${eq1}', '${f1Prof}', 'Tractor', 'Mahindra', '575 DI', 'T05-EQ-01', 900),
        ('${eqHard}', '${fHardProf}', 'Pump', 'Kirloskar', 'KDS 5HP', 'T05-EQ-02', 200);

      INSERT INTO public.repair_requests (id, job_number, farmer_id, technician_id, equipment_id, delivery_mode, status, location, status_since, created_at) VALUES
        ('${rReq}', 'TB-05-REQ', '${f1Prof}', '${t1Prof}', '${eq1}', 'DOORSTEP', 'REQUESTED', 'Hingna', NOW(), NOW()),
        ('${rAct1}', 'TB-05-ACT1', '${f1Prof}', '${t1Prof}', '${eq1}', 'DOORSTEP', 'IN_PROGRESS', 'Hingna', NOW() - interval '96 days', NOW() - interval '96 days'),
        ('${rAct2}', 'TB-05-ACT2', '${f1Prof}', '${t1Prof}', '${eq1}', 'DOORSTEP', 'IN_PROGRESS', 'Hingna', NOW(), NOW()),
        ('${rOld}', 'TB-05-OLD', '${f1Prof}', '${t1Prof}', '${eq1}', 'DOORSTEP', 'COMPLETED', 'Hingna', NOW() - interval '95 days', NOW() - interval '105 days'),
        ('${rRec}', 'TB-05-REC', '${f1Prof}', '${t1Prof}', '${eq1}', 'DOORSTEP', 'COMPLETED', 'Hingna', NOW() - interval '12 days', NOW() - interval '20 days');

      INSERT INTO public.repair_checklist_items (repair_request_id, item_key, category, label, is_required, state) VALUES
        ('${rAct1}', 'oil_check', 'Engine', 'Inspect engine oil level', TRUE, 'PENDING'),
        ('${rAct1}', 'belt_check', 'Drive', 'Inspect fan belt tension', TRUE, 'PENDING'),
        ('${rAct2}', 'filter_check', 'Fuel', 'Inspect primary fuel filter', TRUE, 'PENDING');
    `);

    const demoF = (
      await master.query(
        "SELECT id FROM auth.users WHERE id = '00000000-0000-0000-0001-000000000001'::uuid;",
      )
    ).rows[0];

    await t.test(
      "TEST-15-05A: Direct DML denial across roles & actor-scoped SELECT RLS on offline_mutation_receipts",
      async () => {
        const mutId = "55100000-0000-4000-8000-000000000001";
        for (const role of ["authenticated", "anon", "service_role"]) {
          const cli = await getContextClient(role === "authenticated" ? t1Auth : null, role);
          try {
            await expectSqlFailure(
              () =>
                cli.query(
                  `INSERT INTO public.offline_mutation_receipts (client_mutation_id, actor_profile_id, repair_request_id, mutation_type, outcome) VALUES ('${mutId}', '${t1Prof}', '${rAct1}', 'ADD_REPAIR_NOTE', 'APPLIED');`,
                ),
              "42501",
              `${role} direct INSERT on offline_mutation_receipts must fail 42501`,
            );
          } finally {
            await cli.end();
          }
        }
      },
    );

    const mutChk1 = "55200000-0000-4000-8000-000000000001";

    await t.test(
      "TEST-15-05B: Idempotent checklist replay (APPLIED -> DUPLICATE_NOOP) & cross-actor/repair/type UUID isolation",
      async () => {
        const cT1 = await getContextClient(t1Auth);
        const cT2 = await getContextClient(t2Auth);
        const cF1 = await getContextClient(f1Auth);
        const cAdm = await getContextClient(adminAuth);
        try {
          const first = (
            await cT1.query(
              "SELECT public.replay_offline_checklist_item($1, $2, 'oil_check', 'PASS', 'Level good offline', 1, NOW() - interval '4 minutes') AS res;",
              [mutChk1, rAct1],
            )
          ).rows[0].res;
          assert.equal(first.outcome, "APPLIED");
          assert.equal(first.item.version, 2);
          assert.equal(first.item.last_client_mutation_id, mutChk1);

          const retry = (
            await cT1.query(
              "SELECT public.replay_offline_checklist_item($1, $2, 'oil_check', 'PASS', 'Level good offline', 1, NOW() - interval '4 minutes') AS res;",
              [mutChk1, rAct1],
            )
          ).rows[0].res;
          assert.equal(retry.outcome, "DUPLICATE_NOOP");
          assert.equal(retry.item.version, 2, "Duplicate retry must not bump version");

          // Farmer & unrelated tech denied replay
          await expectSqlFailure(
            () =>
              cF1.query(
                "SELECT public.replay_offline_checklist_item($1, $2, 'oil_check', 'PASS', NULL, 2);",
                ["55200000-0000-4000-8000-000000000009", rAct1],
              ),
            "42501",
            "Farmer denied offline checklist replay",
          );

          // Cross-actor collision -> 42501 DUPLICATE_MUTATION_ID_CONFLICT
          await expectSqlFailure(
            () =>
              cT2.query(
                "SELECT public.replay_offline_checklist_item($1, $2, 'oil_check', 'PASS', NULL, 2);",
                [mutChk1, rAct1],
              ),
            /42501 .*DUPLICATE_MUTATION_ID_CONFLICT/,
            "Cross-actor UUID collision rejected",
          );
          // Cross-repair collision
          await expectSqlFailure(
            () =>
              cT1.query(
                "SELECT public.replay_offline_checklist_item($1, $2, 'filter_check', 'PASS', NULL, 1);",
                [mutChk1, rAct2],
              ),
            /42501 .*DUPLICATE_MUTATION_ID_CONFLICT/,
            "Cross-repair UUID collision rejected",
          );
          // Cross-type collision
          await expectSqlFailure(
            () =>
              cT1.query(
                "SELECT public.replay_offline_repair_note($1, $2, 'Reuse UUID on note', FALSE);",
                [mutChk1, rAct1],
              ),
            /42501 .*DUPLICATE_MUTATION_ID_CONFLICT/,
            "Cross-type UUID collision rejected",
          );

          // Tech 2 sees 0 Tech 1 receipts; Admin sees Tech 1 receipt
          const t2Receipts = (
            await cT2.query(
              "SELECT id FROM public.offline_mutation_receipts WHERE client_mutation_id = $1;",
              [mutChk1],
            )
          ).rows;
          assert.equal(t2Receipts.length, 0);
          const admReceipts = (
            await cAdm.query(
              "SELECT id FROM public.offline_mutation_receipts WHERE client_mutation_id = $1;",
              [mutChk1],
            )
          ).rows;
          assert.equal(admReceipts.length, 1);
        } finally {
          await Promise.all([cT1.end(), cT2.end(), cF1.end(), cAdm.end()]);
        }
      },
    );

    await t.test(
      "TEST-15-05C: OCC stale version (NEEDS_REVIEW + fresh UUID overwrite), REQUESTED lock & reassignment isolation (D8)",
      async () => {
        const cT1 = await getContextClient(t1Auth);
        const cAdm = await getContextClient(adminAuth);
        try {
          // Stale version 1 vs current version 2 -> NEEDS_REVIEW + server_snapshot
          const mutStale = "55300000-0000-4000-8000-000000000001";
          const staleRes = (
            await cT1.query(
              "SELECT public.replay_offline_checklist_item($1, $2, 'oil_check', 'ATTENTION_NEEDED', 'Minor drip', 1) AS res;",
              [mutStale, rAct1],
            )
          ).rows[0].res;
          assert.equal(staleRes.outcome, "NEEDS_REVIEW");
          assert.equal(staleRes.conflict_code, "CONFLICT_VERSION");
          assert.equal(staleRes.server_snapshot.version, 2);
          assert.equal(staleRes.server_snapshot.state, "PASS");

          // Fresh UUIDv4 with server version 2 succeeds
          const mutFresh = "55300000-0000-4000-8000-000000000002";
          const okRes = (
            await cT1.query(
              "SELECT public.replay_offline_checklist_item($1, $2, 'oil_check', 'ATTENTION_NEEDED', 'Confirmed minor drip', 2) AS res;",
              [mutFresh, rAct1],
            )
          ).rows[0].res;
          assert.equal(okRes.outcome, "APPLIED");
          assert.equal(okRes.item.version, 3);

          // #36 REQUESTED pre-acceptance fail closed
          const mutReq = "55300000-0000-4000-8000-000000000003";
          const reqRes = (
            await cT1.query(
              "SELECT public.replay_offline_repair_note($1, $2, 'Note before accept', FALSE) AS res;",
              [mutReq, rReq],
            )
          ).rows[0].res;
          assert.equal(reqRes.outcome, "NEEDS_REVIEW");
          assert.equal(reqRes.conflict_code, "CONFLICT_PRE_ACCEPTANCE");
          assert.equal(reqRes.server_snapshot, null);

          // Reassign rAct1 to Tech 2 -> Tech 1 replay fails closed (NULL snapshot), while sibling rAct2 succeeds cleanly
          await cAdm.query("SELECT public.admin_dispatch_technician($1, $2, 'Shift to T2');", [
            rAct1,
            t2Prof,
          ]);
          const mutAfterReas = "55300000-0000-4000-8000-000000000004";
          const reasRes = (
            await cT1.query(
              "SELECT public.replay_offline_checklist_item($1, $2, 'belt_check', 'REPLACED', 'Tech 1 draft', 1) AS res;",
              [mutAfterReas, rAct1],
            )
          ).rows[0].res;
          assert.equal(reasRes.outcome, "NEEDS_REVIEW");
          assert.equal(reasRes.conflict_code, "CONFLICT_REASSIGNED");
          assert.equal(reasRes.server_snapshot, null);

          // Unrelated sibling job rAct2 continues syncing cleanly in same batch
          const mutSib = "55300000-0000-4000-8000-000000000005";
          const sibRes = (
            await cT1.query(
              "SELECT public.replay_offline_checklist_item($1, $2, 'filter_check', 'REPLACED', 'Filter swapped', 1) AS res;",
              [mutSib, rAct2],
            )
          ).rows[0].res;
          assert.equal(sibRes.outcome, "APPLIED");
          assert.equal(sibRes.item.version, 2);

          // Terminal COMPLETED replay fails closed instead of DUPLICATE_NOOP
          const staleCompleted = (
            await cT1.query(
              "SELECT public.replay_offline_repair_note($1, $2, 'Completed retry', FALSE) AS res;",
              ["55300000-0000-4000-8000-000000000006", rRec],
            )
          ).rows[0].res;
          assert.equal(staleCompleted.outcome, "NEEDS_REVIEW");
          assert.equal(staleCompleted.conflict_code, "CONFLICT_COMPLETED");
        } finally {
          await Promise.all([cT1.end(), cAdm.end()]);
        }
      },
    );

    await t.test(
      "TEST-15-05D: M5-D1 internal vs public offline notes, 90-day bounded pruning, >90d stale replay & teardown",
      async () => {
        const cT1 = await getContextClient(t1Auth);
        const cF1 = await getContextClient(f1Auth);
        const cAdm = await getContextClient(adminAuth);
        const cHard = await getContextClient(fHardAuth);
        try {
          // Public vs internal repair notes on rAct2
          const mutNotePub = "55400000-0000-4000-8000-000000000001";
          const mutNoteInt = "55400000-0000-4000-8000-000000000002";
          const pubRes = (
            await cT1.query(
              "SELECT public.replay_offline_repair_note($1, $2, 'Replaced filter cartridge offline', FALSE) AS res;",
              [mutNotePub, rAct2],
            )
          ).rows[0].res;
          assert.equal(pubRes.outcome, "APPLIED");
          assert.equal(pubRes.note.is_internal, false);

          const pubRetry = (
            await cT1.query(
              "SELECT public.replay_offline_repair_note($1, $2, 'Replaced filter cartridge offline', FALSE) AS res;",
              [mutNotePub, rAct2],
            )
          ).rows[0].res;
          assert.equal(pubRetry.outcome, "DUPLICATE_NOOP");

          const intRes = (
            await cT1.query(
              "SELECT public.replay_offline_repair_note($1, $2, 'Internal wear observation', TRUE) AS res;",
              [mutNoteInt, rAct2],
            )
          ).rows[0].res;
          assert.equal(intRes.outcome, "APPLIED");
          assert.equal(intRes.note.is_internal, true);

          const farmerNotes = (
            await cF1.query(
              "SELECT note_text, is_internal FROM public.repair_notes WHERE repair_request_id = $1;",
              [rAct2],
            )
          ).rows;
          assert.equal(farmerNotes.length, 1, "Farmer sees only public note, not is_internal note");
          assert.equal(farmerNotes[0].is_internal, false);

          const noteTimelineCnt = (
            await master.query(
              "SELECT count(*)::int AS cnt FROM public.repair_timeline WHERE repair_request_id = $1 AND status = 'NOTE';",
              [rAct2],
            )
          ).rows[0].cnt;
          assert.equal(noteTimelineCnt, 1, "Internal note skips repair_timeline NOTE broadcast");

          // 90-day pruning permissions & boundary safety
          await expectSqlFailure(
            () => cT1.query("SELECT public.prune_old_offline_mutation_receipts(90);"),
            "42501",
            "Technician denied prune_old_offline_mutation_receipts",
          );
          await expectSqlFailure(
            () => cAdm.query("SELECT public.prune_old_offline_mutation_receipts(30);"),
            /22000 .*INVALID_RETENTION_DAYS/,
            "Retention < 90 days rejected cleanly",
          );

          const mutOld = "55400000-0000-4000-8000-000000000003";
          const mutRec = "55400000-0000-4000-8000-000000000004";
          await master.query(`
            INSERT INTO public.offline_mutation_receipts (client_mutation_id, actor_profile_id, repair_request_id, mutation_type, outcome, created_at) VALUES
              ('${mutOld}', '${t1Prof}', '${rOld}', 'ADD_REPAIR_NOTE', 'APPLIED', NOW() - interval '95 days'),
              ('${mutRec}', '${t1Prof}', '${rRec}', 'ADD_REPAIR_NOTE', 'APPLIED', NOW() - interval '12 days');
          `);

          const prune = (
            await cAdm.query("SELECT public.prune_old_offline_mutation_receipts(90) AS res;")
          ).rows[0].res;
          assert.equal(prune.deleted_count, 1, "Only >=90d post-terminal receipt pruned");

          const stillActiveOrRecent = (
            await master.query(
              "SELECT count(*)::int AS cnt FROM public.offline_mutation_receipts WHERE client_mutation_id = ANY($1::uuid[]);",
              [[mutNotePub, mutRec]],
            )
          ).rows[0].cnt;
          assert.equal(stillActiveOrRecent, 2, "Active and <90d receipts remain intact");

          // Stale >90d replay after pruning fails closed with CONFLICT_COMPLETED
          const postPruneReplay = (
            await cT1.query(
              "SELECT public.replay_offline_repair_note($1, $2, 'Late retry', FALSE) AS res;",
              [mutOld, rOld],
            )
          ).rows[0].res;
          assert.equal(postPruneReplay.outcome, "NEEDS_REVIEW");
          assert.equal(postPruneReplay.conflict_code, "CONFLICT_COMPLETED");

          // Hard-delete user & reset_demo_data teardown continuity
          const delHard = (await cHard.query("SELECT public.delete_user_account() AS res;")).rows[0]
            .res;
          assert.equal(delHard.anonymized, false);

          if (demoF) {
            const mutDemo = "55400000-0000-4000-8000-000000000099";
            const demoRep = (
              await master.query(
                `INSERT INTO public.repair_requests (job_number, equipment_id, farmer_id, technician_id, delivery_mode, status, location, description)
                 VALUES ('TB-DEMO-05D', '00000000-0000-0000-0010-000000000001', '00000000-0000-0000-0001-000000000001', '00000000-0000-0000-0002-000000000001', 'DOORSTEP', 'ACCEPTED', 'Hingna', 'Demo receipt teardown')
                 RETURNING id;`,
              )
            ).rows[0].id;
            const cDemoTech = await getContextClient("00000000-0000-0000-0002-000000000001");
            try {
              await cDemoTech.query(
                "SELECT public.replay_offline_repair_note($1, $2, 'Demo offline note', FALSE);",
                [mutDemo, demoRep],
              );
            } finally {
              await cDemoTech.end();
            }
            const cDemoF = await getContextClient("00000000-0000-0000-0001-000000000001");
            try {
              const rst = (await cDemoF.query("SELECT public.reset_demo_data() AS res;")).rows[0]
                .res;
              assert.equal(rst.success, true);
              const leftDemo = (
                await master.query(
                  "SELECT count(*)::int AS cnt FROM public.offline_mutation_receipts WHERE client_mutation_id = $1;",
                  [mutDemo],
                )
              ).rows[0].cnt;
              assert.equal(leftDemo, 0);
              const keptReal = (
                await master.query(
                  "SELECT count(*)::int AS cnt FROM public.offline_mutation_receipts WHERE client_mutation_id = $1;",
                  [mutRec],
                )
              ).rows[0].cnt;
              assert.equal(keptReal, 1, "reset_demo_data preserves non-demo offline receipts");
            } finally {
              await cDemoF.end();
            }
          }
        } finally {
          await Promise.all([cT1.end(), cF1.end(), cAdm.end(), cHard.end()]);
        }
      },
    );
  });
}
