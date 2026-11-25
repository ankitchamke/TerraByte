# TerraByte Phase 15 — Milestone M5 (Technician Offline Mutation Queue & Conflict-Safe Replay): Detailed Implementation Plan (Revision R1)

**Document ID:** `PHASE15_M5_IMPLEMENTATION_PLAN`  
**Revision:** `R1` (Planning-Only Blueprint — Pending Project Owner Decisions & Task 1 Authorization)  
**Date:** 2026-11-25  
**Target Branch:** `phase-15` (Post-M1/M2/M3/M4 Baseline: `#01`–`#53`, `32` RLS-Protected `public` Tables, `506 / 506` Tests Passing Across `30` Suites)  
**Target Migration:** `#54` — `supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql`  
**Immutable Migrations Preserved:**  
`#47` (`42756D0E1A46B88EDB07B0DA5613B15683BAF7E1DB1C2813777E1A093C96940F`), `#48` (`60714569FB4030324E3E0A6F6A42E653B45C82BBBAE8BC19A6F079A186AF7146`), `#49` (`304CAF4326CB68C6D8AFB54B78675D0BB7956ABDA4ED6931A16A1B7F2ABE6A23`), `#50` (`BEA0AEECAA3D64BBFA59E681EB8CD405352575F322A5565CC30A2CE7BB99BD62`), `#51` (`3B008A29820145B91DC93481036A79CCE448B05DF84DB7F29D625702C67D5F57`), `#52` (`7391E3CC071279837A0E932D658954821A2978F8A17E73F948A01A6AADD690E0`), `#53` (`F06D7AD8953978DF151314293C3F31E12928B3C4DBFC1667377F600FE17BF142`).  
**Explicit Scope Exclusions:** Milestone **M6** (Staging Reconciliation & Checkpoint S1), **Phase 16** UI/UX redesign, and **Phase 17** exclusive Production cutover (`hwdrypkvszwrcraujctw`) are strictly out of M5 scope.

---

## 1. Executive Summary & Approved Policy Alignment (`D7`, `D8`, `#36`, `Gap 5`, `Gap 6`, `Gap 9`)

Milestone **M5** transitions the Technician Workbench from M4's read-only offline cache to a **bounded, idempotent, conflict-safe Offline Mutation Queue & Sync Engine**, while enforcing zero bypass of workflow locks, zero silent overwrite of concurrent technician/staff updates, and strict shared-device IndexedDB hygiene:

1. **Strictly Bounded Offline Action Scope (`D7`):**
   - **Queued Offline (Technician Workbench ONLY):**
     1. `UPSERT_CHECKLIST_ITEM` (`repair_checklist_items` state `PENDING | PASS | ATTENTION_NEEDED | REPLACED | NOT_APPLICABLE` + optional notes `<= 500` chars + `expected_version`).
     2. `ADD_REPAIR_NOTE` (`repair_notes` note text `<= 1000` chars + optional internal flag pending `M5-D1`).
   - **Strictly Online-Only (Never Queued Offline):**
     - `repair_requests.assessment` / `SAVE_DIAGNOSIS_FINDINGS`, quote creation/revision/approval, spare-part requisitions/handoffs, job acceptance/decline, admin dispatch/reassignment, load testing & `complete_repair()` sign-off, payment clearance, equipment release/collection, hour logging/corrections, and all Farmer / Service Centre Admin mutations.
2. **Idempotent Receipt Ledger (`public.offline_mutation_receipts`, `32 -> 33` Public Tables):**
   - Stores server receipts for replayed mutations keyed by `(actor_profile_id, client_mutation_id)` alongside a fail-closed cross-actor/cross-repair/cross-type duplicate guard (`42501 DUPLICATE_MUTATION_ID_CONFLICT`) returning **zero** foreign payload leakage.
   - Deterministic replay outcomes:
     - `'APPLIED'`: Mutation validated cleanly against canonical locks and applied to PostgreSQL.
     - `'DUPLICATE_NOOP'`: Exact same `(actor_profile_id, client_mutation_id, repair_request_id, mutation_type)` replayed cleanly after a transient client disconnect/retry (reusing the exact same UUIDv4 `client_mutation_id` per `Gap 5`).
     - `'NEEDS_REVIEW'`: Replay detected stale `expected_version` (`CONFLICT_VERSION`, returning server's current item snapshot) OR lifecycle/assignment conflict (`CONFLICT_REASSIGNED`, `CONFLICT_PRE_ACCEPTANCE`, `CONFLICT_CANCELLED_OR_HOLD`, `CONFLICT_COMPLETED`), safely failing closed without mutating target business rows and preserving the technician's local draft for explicit inspection in `<SyncOutboxDrawer />`.
3. **Bounded `$0.00` Free-Tier Receipt Pruning (`Gap 5`):**
   - `prune_old_offline_mutation_receipts(p_retention_days INTEGER DEFAULT 90)` retains receipts 100% intact across all non-terminal repairs (`status NOT IN ('COMPLETED', 'CANCELLED')`, even > 95 days old) and prunes receipts strictly in bounded `LIMIT 500` batches **only** after the parent repair has been terminal for `>= p_retention_days` (`COALESCE(r.status_since, r.updated_at) < now() - make_interval(days => p_retention_days)`).
   - **>90-Day Stale Replay Safety Proof:** Because Step 1 of every replay RPC locks `repair_requests FOR UPDATE` and rejects terminal repairs **prior** to duplicate-receipt lookup or insert, replaying a pruned UUID > 90 days after closure hits the terminal guard (`CONFLICT_COMPLETED` / `CONFLICT_CANCELLED_OR_HOLD` -> `'NEEDS_REVIEW'`), never re-applying as `'APPLIED'`.
4. **Shared-Device Privacy & Teardown Integrity (`Gap 6` & `D8`):**
   - IndexedDB database `terrabyte-field-offline-v1` upgrades cleanly from `v1` to **`v2`** with `mutation_outbox` partitioned by `profileId` (`${profileId}::${clientMutationId}`), immediately wiped alongside `job_snapshots` & `job_list_snapshots` on `signOut()`, `handleExecuteReset()`, `deleteUserAccount()`, and `recordActiveProfileId()` profile mismatch.
   - Forward updates to `reset_demo_data()` and `delete_user_account()` clean `offline_mutation_receipts` strictly child-before-parent (`v_demo_repair_ids` / `v_demo_profile_ids` in `reset_demo_data()` without touching real users; purge in both anonymize and hard-delete branches of `delete_user_account()`).

---

## 2. Open Architecture Decisions for Project Owner Sign-Off (`M5-D1` to `M5-D3`)

No `.sql`, `.ts`, `.tsx`, `.mjs`, `public/*`, or `.planning/*` edits will start until Project Owner confirms these 3 scoped M5 choices:

| Decision ID | Question | Options | Recommendation |
|---|---|---|---|
| **`M5-D1`** | **Offline `p_is_internal` Note Visibility Enforcement (`public.repair_notes` Schema Parity)** | Audit of [`20260930000001_initial_schema.sql#L244-250`](../../../supabase/migrations/20260930000001_initial_schema.sql#L244-L250) and [`20261002130000_phase3_7_rls_integrity_hardening.sql#L47-L67`](../../../supabase/migrations/20261002130000_phase3_7_rls_integrity_hardening.sql#L47-L67) confirmed `public.repair_notes` currently has `(id, repair_request_id, author_id, note_text, created_at)` and **no `is_internal` column**, while the `"Repair notes view policy"` lets the owning farmer `SELECT` all rows on their ticket.<br>- **Option 1A (Recommended):** Add `is_internal BOOLEAN NOT NULL DEFAULT FALSE` + DB length check (`char_length(note_text) BETWEEN 1 AND 1000`) on `public.repair_notes`, harden `"Repair notes view policy"` (`SELECT`) so `is_internal = FALSE OR r.technician_id = current_profile_id() OR current_user_role()::text IN ('admin', 'service_centre')`, skip `repair_timeline` broadcast when `p_is_internal = TRUE`, and add an optional `"Internal tech-only note"` checkbox (default unchecked) in UI.<br>- **Option 1B:** Keep `public.repair_notes` column schema unchanged, accept `p_is_internal BOOLEAN DEFAULT FALSE` in `replay_offline_repair_note()`, record it in `offline_mutation_receipts`, and skip `repair_timeline` `'NOTE'` broadcast when `true` (note: farmers could still read raw `repair_notes` rows via direct `SELECT`). | **Option 1A** — Ensures `p_is_internal = TRUE` is genuinely hidden from farmers at the PostgreSQL RLS layer with 100% backward compatibility (`DEFAULT FALSE`) for existing online `addRepairNote()` flows and all `506` existing tests. |
| **`M5-D2`** | **`offline_mutation_receipts` Uniqueness & Server-Side `'NEEDS_REVIEW'` Receipt Persistence** | - **Option 2A (Recommended):** Enforce `UNIQUE (client_mutation_id)` globally (plus explicit `PRIMARY KEY (id)` and index `(actor_profile_id, repair_request_id, created_at DESC)`), persist `'NEEDS_REVIEW'` receipts when an **authorized** or **verifiable formerly-assigned** technician hits a version/lifecycle/reassignment conflict (storing `server_snapshot` **strictly ONLY** on same-tech `CONFLICT_VERSION` / own-ticket holds, and `server_snapshot = NULL` on `CONFLICT_REASSIGNED` so Tech A sees zero new-tech edits!), while raising `42501 DUPLICATE_MUTATION_ID_CONFLICT` if a caller passes another actor's existing `client_mutation_id`, and `42501 UNAUTHORIZED` for unrelated/unassigned actors.<br>- **Option 2B:** Store only `'APPLIED'` rows in `offline_mutation_receipts` and return transient JSON conflict objects without inserting `'NEEDS_REVIEW'` receipt rows. | **Option 2A** — Satisfies `PHASE15_IMPLEMENTATION_PLAN.md` (`UNIQUE client_mutation_id` + cross-actor isolation), gives an immutable server audit record of conflict detections (`Gap 5`), and guarantees zero cross-tech data leakage upon reassignment (`D8`). |
| **`M5-D3`** | **Sync Replay Execution Pattern (`FIFO Per-Item RPCs` vs `Batch RPC Wrapper`) & UI Force-Overwrite Flow** | - **Option 3A (Recommended):** Client `src/lib/offline/sync-queue.ts` drains queued items per technician in strict FIFO `createdAt` order, calling `replay_offline_checklist_item()` / `replay_offline_repair_note()` individually per outbox item (also optionally exposing a small PL/pgSQL convenience check helper if needed, keeping per-item TX isolation so one ticket's conflict never rolls back sibling tickets or expands B3 multi-equipment lock scope). Inside `<SyncOutboxDrawer />`, `"Keep Server"` marks the draft `DISCARDED` and refreshes local snapshot; `"Apply My Edit"` / editing a `NEEDS_REVIEW` draft generates a **fresh UUIDv4** `client_mutation_id` (`Gap 5`) and binds the latest `server_snapshot.version`.<br>- **Option 3B:** Additionally add a multi-element PL/pgSQL `batch_replay_technician_mutations(p_mutations JSONB)` function looping with per-element `BEGIN ... EXCEPTION` savepoints. | **Option 3A** — Eliminates multi-ticket single-transaction PG lock chains (`B3`), keeps per-item latency deterministic, and natively satisfies partial-batch isolation across unrelated tickets. *(Note: `batch_replay_technician_mutations()` is trivial to layer cleanly on top later if network profiling ever warrants single-RTT batching.)* |

---

## 3. Repository Audit Cross-Check Findings (`#47`–`#53` & `src/`)

Verification reads against the current repository confirmed these exact integration details:

1. **Cumulative Table Count (`32 -> 33`):**
   - `#53` delivered `checklist_templates` and `repair_checklist_items` (`32` total RLS-protected `public` tables, asserted by [`tests/phase-15-hours-and-rls.test.mjs#L1693`](../../../tests/phase-15-hours-and-rls.test.mjs#L1693)).
   - Adding `public.offline_mutation_receipts` in `#54` increments the verified public table count from **`32` to `33`**.
2. **`public.repair_checklist_items` (`#53:193-618`) Already Prepared for M5:**
   - Column `last_client_mutation_id UUID` already exists (`#53:209`), and `version INTEGER NOT NULL DEFAULT 1` (`#53:210`) increments monotonically in `update_repair_checklist_item()` (`#53:612`).
   - Online `update_repair_checklist_item()` explicitly sets `last_client_mutation_id = NULL`; `replay_offline_checklist_item()` in `#54` writes `last_client_mutation_id = p_client_mutation_id` when `'APPLIED'`, increments `version = v_item.version + 1`, and detects stale `p_expected_version IS DISTINCT FROM v_item.version` cleanly.
   - Wait-note on missing checklist item or pre-acceptance `'REQUESTED'`: If a breakdown job has no seeded item or is still `'REQUESTED'` / reassigned / terminal, `replay_offline_checklist_item()` must handle conflict/auth consistently with `D8` and `#36`.
3. **`public.repair_notes` & `public.repair_timeline` Constraints (`#01`, `#47`, `repair-notes.ts`):**
   - [`20260930000001_initial_schema.sql#L244-250`](../../../supabase/migrations/20260930000001_initial_schema.sql#L244-L250) creates `repair_notes(id, repair_request_id, author_id, note_text, created_at)`.
   - [`20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1368-1413`](../../../supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1368-L1413) already hardened `repair_notes` & `repair_timeline` `INSERT` RLS (`Gap 9` + `'REQUESTED'` lock).
   - [`src/lib/services/repair-notes.ts#L122-219`](../../../src/lib/services/repair-notes.ts#L122-L219) validates `1..1000` trimmed chars, inserts into `repair_notes`, and inserts status `'NOTE'` into `repair_timeline`. Note that [`src/routes/technician/job/$id.tsx#L1096`](../../../src/routes/technician/job/$id.tsx#L1096) currently renders `<InProgress>` (which hosts the `<Add technician note>` card at `lines 2025-2043`) only when `r.status === "IN_PROGRESS" && !pendingQuote`, whereas M5 technicians also expect to inspect & add work notes on `ACCEPTED` / `QUOTE_PENDING` / `QUOTE_REVISED` / `WAITING_FOR_PARTS` offline! Lifting or exposing a clean accepted-job work-notes card (or enabling note queuing inside `<InProgress />` + accepted job panel) when `isAuthorizedTech && !isRequested && !isHoldOrTerminal` aligns UI with DB & RLS cleanly.
4. **Authoring Verification on `reset_demo_data()` & `delete_user_account()` (`#53:1126-1858`):**
   - `#53` already establishes canonical `B3` lock order in `delete_user_account()` and `v_demo_repair_ids` / `v_demo_eq_ids` scoping + `SET LOCAL terrabyte.allow_governed_teardown = 'on'` in `reset_demo_data()`.
   - `#54` forward-updates both functions preserving 100% of `#53` logic plus cleaning `public.offline_mutation_receipts`:
     - In `reset_demo_data()`: delete `WHERE repair_request_id = ANY(v_demo_repair_ids) OR actor_profile_id IN (v_demo_farmer_id, v_demo_tech_id, v_demo_admin_id, '00000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-000000000004'::uuid, '00000000-0000-0000-0000-000000000005'::uuid)` BEFORE deleting `repair_requests`.
     - In `delete_user_account()`: delete `WHERE actor_profile_id = v_profile.id` (anonymize branch) AND `WHERE actor_profile_id = v_profile.id OR repair_request_id IN (...)` (hard-delete branch) BEFORE deleting `repair_requests` / `profiles`.
5. **Existing Client Purge Infrastructure & Offline Surfaces (`src/`):**
   - [`src/lib/offline/read-cache.ts`](../../../src/lib/offline/read-cache.ts) uses IndexedDB `terrabyte-field-offline-v1` at `DB_VERSION = 1` with `job_snapshots` (`${profileId}::${repairId}`) and `job_list_snapshots` (`profileId`), wired cleanly into `signOut()`, `handleExecuteReset()`, `deleteUserAccount()`, and `recordActiveProfileId()`.
   - [`src/components/tb.tsx#L480-489`](../../../src/components/tb.tsx#L480-L489) currently shows `"Offline read cache active — viewing saved assigned jobs (queued sync coming in M5)"` for technicians when offline; [`src/components/prototype-status-card.tsx#L86`](../../../src/components/prototype-status-card.tsx#L86) displays `"Verified preventive rule & package catalog + offline sync (in progress)"`. Both will be updated cleanly in Task 4.

---

## 4. Database Blueprint — Forward Migration `#54` (`20261112120000_phase15_m5_offline_mutation_sync.sql`)

*(Assuming approved decisions `M5-D1=1A`, `M5-D2=2A`, `M5-D3=3A`; adjusts cleanly if any option changes.)*

### 4.1 Statement-0 Read-Only PG17 Ownership & Privilege Preflight
Matches `#50`–`#53` fail-closed `42501` preflight:
- Validates `public` & `auth` schemas, `postgres` target role, execution role `CURRENT_USER IN ('postgres', 'supabase_admin')` (and superuser check).
- Verifies required upstream tables exist (`equipment`, `repair_requests`, `repair_facilities`, `repair_notes`, `repair_timeline`, `repair_checklist_items`, `technician_profiles`, `repair_assignment_history`, `profiles`), verifying aligned tables are owned by `postgres`.
- Verifies required upstream routines (`current_profile_id`, `current_user_role`, `update_repair_checklist_item`, `complete_repair`, `reset_demo_data`, `delete_user_account`) exist and are owned by `postgres`.

### 4.2 Schema Additions (`32 -> 33` Total `public` Tables)

#### A. Optional `public.repair_notes` Hardening (`M5-D1` Option `1A`)
```sql
ALTER TABLE public.repair_notes
  ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.repair_notes'::regclass
      AND conname = 'chk_repair_notes_text_length'
  ) THEN
    ALTER TABLE public.repair_notes
      ADD CONSTRAINT chk_repair_notes_text_length
      CHECK (pg_catalog.char_length(pg_catalog.btrim(note_text)) BETWEEN 1 AND 1000);
  END IF;
END $$;
```
- Update `"Repair notes view policy"` (`SELECT` on `public.repair_notes`) so `is_internal = TRUE` notes are visible strictly to assigned technicians (`r.technician_id = current_profile_id()`) and `admin` / `service_centre`, never to `farmer` or unassigned `'REQUESTED'` viewers.

#### B. New Table: `public.offline_mutation_receipts` (`33`th Public Table)
```sql
CREATE TABLE IF NOT EXISTS public.offline_mutation_receipts (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  client_mutation_id UUID NOT NULL UNIQUE,
  actor_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  repair_request_id UUID NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
  mutation_type TEXT NOT NULL CHECK (
    mutation_type IN ('UPSERT_CHECKLIST_ITEM', 'ADD_REPAIR_NOTE')
  ),
  outcome TEXT NOT NULL CHECK (
    outcome IN ('APPLIED', 'NEEDS_REVIEW', 'REJECTED')
  ),
  conflict_code TEXT CHECK (
    conflict_code IS NULL OR conflict_code IN (
      'CONFLICT_VERSION',
      'CONFLICT_REASSIGNED',
      'CONFLICT_PRE_ACCEPTANCE',
      'CONFLICT_CANCELLED_OR_HOLD',
      'CONFLICT_COMPLETED',
      'CONFLICT_NOT_FOUND'
    )
  ),
  target_record_id UUID,
  result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  server_snapshot JSONB,
  client_recorded_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);
```
- **Indexes:**
  - `idx_offline_receipts_actor_repair ON public.offline_mutation_receipts(actor_profile_id, repair_request_id, created_at DESC)`
  - `idx_offline_receipts_repair_created ON public.offline_mutation_receipts(repair_request_id, created_at DESC)` *(supports fast bounded 90-day terminal cleanup join)*
- **Ownership, `#03 pg_default_acl` Override & RLS:**
  - `ALTER TABLE public.offline_mutation_receipts OWNER TO postgres;`
  - `REVOKE ALL ON TABLE public.offline_mutation_receipts FROM PUBLIC, anon, authenticated, service_role;`
  - `GRANT SELECT ON TABLE public.offline_mutation_receipts TO authenticated;`
  - `ALTER TABLE public.offline_mutation_receipts ENABLE ROW LEVEL SECURITY;`
  - `SELECT` Policy: strictly `actor_profile_id = public.current_profile_id() OR public.current_user_role()::text IN ('admin', 'service_centre')`. Direct client `INSERT`/`UPDATE`/`DELETE` fails `42501`.

### 4.3 M5 Replay & Retention RPC Contracts (`OWNER TO postgres`, `SECURITY DEFINER SET search_path = ''`)

Every RPC below executes `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;` (`service_role` excluded from client business calls matching M4/M1 pattern unless explicitly needed by tests — wait: tests use signed-in `pg.Client` roles with JWT session GUCs as `authenticated`, matching `update_repair_checklist_item()`).

#### 1. `public.replay_offline_checklist_item(...)`
```sql
CREATE OR REPLACE FUNCTION public.replay_offline_checklist_item(
  p_client_mutation_id UUID,
  p_repair_request_id UUID,
  p_item_key TEXT,
  p_state TEXT,
  p_notes TEXT DEFAULT NULL,
  p_expected_version INTEGER DEFAULT NULL,
  p_client_recorded_at TIMESTAMPTZ DEFAULT NULL
) RETURNS JSONB
```
Exact transactional execution sequence:
1. **Input & Caller Auth Validation:**
   - Require `v_caller_id IS NOT NULL`, `v_caller_role = 'technician'` (or `'admin'`/`'service_centre'`? **Strict D7/D8**: only verified `technician` owns an offline queue; reject non-technicians cleanly with `42501 UNAUTHORIZED`), `technician_profiles.is_verified = TRUE` (`42501`).
   - Validate non-null `p_client_mutation_id`, `p_repair_request_id`, trimmed non-empty `p_item_key`, valid `p_state IN ('PENDING', 'PASS', 'ATTENTION_NEEDED', 'REPLACED', 'NOT_APPLICABLE')`, and `p_notes` length `<= 500` (`22000`).
2. **Global Cross-Actor / Cross-Repair / Cross-Type UUID Isolation Check (`Gap 5`):**
   - Look up `public.offline_mutation_receipts WHERE client_mutation_id = p_client_mutation_id FOR UPDATE`? Wait: acquire canonical `B3` locks **FIRST** before modifying child tables, OR do non-locking read on `offline_mutation_receipts` first to catch forged foreign `p_client_mutation_id` immediately:
     - If receipt exists AND (`actor_profile_id IS DISTINCT FROM v_caller_id` OR `repair_request_id IS DISTINCT FROM p_repair_request_id` OR `mutation_type IS DISTINCT FROM 'UPSERT_CHECKLIST_ITEM'`): immediately raise `'DUPLICATE_MUTATION_ID_CONFLICT: Client mutation identifier belongs to another actor, repair, or mutation type.' USING ERRCODE = '42501'` returning **zero** receipt columns or payload!
3. **Canonical `B3` Locking Order (`equipment -> repair_facilities -> repair_requests -> repair_checklist_items -> offline_mutation_receipts`):**
   - Look up `(equipment_id, facility_id)` from `public.repair_requests WHERE id = p_repair_request_id` (if missing, raise `02000 NOT_FOUND`).
   - Lock `equipment FOR UPDATE` -> optional `repair_facilities FOR UPDATE` -> `repair_requests FOR UPDATE`.
   - Confirm `v_rep.technician_id = v_caller_id` OR prior assignment in `public.repair_assignment_history` (`WHERE repair_request_id = p_repair_request_id AND (previous_technician_id = v_caller_id OR new_technician_id = v_caller_id)`):
     - If caller was **never** assigned to this ticket: immediately raise `42501 UNAUTHORIZED` (never disclose ticket status or write a receipt!).
4. **Step 1 Assignment & Terminal/Hold Guards (Runs PRIOR to Idempotent `'DUPLICATE_NOOP'` Return — `Gap 5` >90d Proof!):**
   - Check in strict order:
     - If `v_rep.technician_id IS DISTINCT FROM v_caller_id` -> `v_conflict_code := 'CONFLICT_REASSIGNED'` *(zero `server_snapshot` disclosed!)*
     - Else if `v_rep.status::text = 'REQUESTED'` -> `v_conflict_code := 'CONFLICT_PRE_ACCEPTANCE'`
     - Else if `v_rep.status::text IN ('CANCELLATION_REQUESTED', 'CANCELLED')` -> `v_conflict_code := 'CONFLICT_CANCELLED_OR_HOLD'`
     - Else if `v_rep.status::text = 'COMPLETED'` -> `v_conflict_code := 'CONFLICT_COMPLETED'`
   - When `v_conflict_code IS NOT NULL`:
     - Upsert/reuse `'NEEDS_REVIEW'` receipt for `(v_caller_id, p_client_mutation_id)` (`ON CONFLICT (client_mutation_id) DO NOTHING`, verified matching actor/repair/type above) with `server_snapshot = NULL` (strictly zero disclosure on reassignment/terminal!).
     - Return JSONB `{ ok: false, outcome: 'NEEDS_REVIEW', conflict_code: v_conflict_code, client_mutation_id: p_client_mutation_id, server_snapshot: null }`.
5. **Idempotent Retry Check (`DUPLICATE_NOOP`) Inside Active Assigned Lock:**
   - Re-check `SELECT * FROM public.offline_mutation_receipts WHERE client_mutation_id = p_client_mutation_id FOR UPDATE`.
   - If found (already verified same actor/repair/type in step 2): return JSONB `{ ok: (v_receipt.outcome = 'APPLIED'), outcome: CASE WHEN v_receipt.outcome = 'APPLIED' THEN 'DUPLICATE_NOOP' ELSE v_receipt.outcome END, conflict_code: v_receipt.conflict_code, client_mutation_id: p_client_mutation_id, item: v_receipt.result_payload->'item', server_snapshot: v_receipt.server_snapshot }`.
6. **Target Checklist Row Lock & OCC Version Check:**
   - Lock `SELECT * FROM public.repair_checklist_items WHERE repair_request_id = p_repair_request_id AND item_key = v_clean_key FOR UPDATE`.
   - If `NOT FOUND`: record `'NEEDS_REVIEW'` receipt (`CONFLICT_NOT_FOUND`), return `'NEEDS_REVIEW'` cleanly.
   - If `p_expected_version IS NOT NULL AND v_item.version IS DISTINCT FROM p_expected_version`:
     - Build sanitized `v_server_snapshot` (`id, item_key, category, label, state, notes, is_required, version, updated_at, updated_by`).
     - Insert `'NEEDS_REVIEW'` receipt (`CONFLICT_VERSION`, `target_record_id = v_item.id`, `server_snapshot = v_server_snapshot`).
     - Return JSONB `{ ok: false, outcome: 'NEEDS_REVIEW', conflict_code: 'CONFLICT_VERSION', client_mutation_id: p_client_mutation_id, server_snapshot: v_server_snapshot }`.
7. **Atomic Apply & Receipt Commit:**
   - Update `repair_checklist_items` (`state = p_state`, `notes = v_clean_notes`, `updated_by = v_caller_id`, `updated_at = pg_catalog.now()`, `last_client_mutation_id = p_client_mutation_id`, `version = v_item.version + 1`).
   - Insert `'APPLIED'` receipt in `offline_mutation_receipts` (`result_payload` containing sanitized `{ item: row_to_json(v_item) }`).
   - Return JSONB `{ ok: true, outcome: 'APPLIED', conflict_code: null, client_mutation_id: p_client_mutation_id, item: row_to_json(v_item) }`.

#### 2. `public.replay_offline_repair_note(...)`
```sql
CREATE OR REPLACE FUNCTION public.replay_offline_repair_note(
  p_client_mutation_id UUID,
  p_repair_request_id UUID,
  p_note_text TEXT,
  p_is_internal BOOLEAN DEFAULT FALSE,
  p_client_recorded_at TIMESTAMPTZ DEFAULT NULL
) RETURNS JSONB
```
- Shares identical Steps 1–5 (`DUPLICATE_MUTATION_ID_CONFLICT` isolation, canonical `B3` lock `equipment -> repair_facilities -> repair_requests -> repair_notes -> repair_timeline -> offline_mutation_receipts`, prior-assignment privacy check, Step 1 terminal/hold/reassignment/pre-acceptance conflict checks running before `'DUPLICATE_NOOP'`).
- On clean apply:
  - Inserts into `public.repair_notes (repair_request_id, author_id, note_text, is_internal)` (`author_id := v_caller_id` strictly derived server-side).
  - If `NOT COALESCE(p_is_internal, FALSE)`, inserts coordinated `'NOTE'` row into `public.repair_timeline (repair_request_id, status, note, created_by_role, created_by_id)`.
  - Inserts `'APPLIED'` receipt (`target_record_id = v_note.id`, `result_payload = { note_id, repair_request_id, is_internal, created_at }`).
  - Returns JSONB `{ ok: true, outcome: 'APPLIED', conflict_code: null, client_mutation_id: p_client_mutation_id, note: { id, repair_request_id, author_id, note_text, is_internal, created_at } }`.

#### 3. `public.prune_old_offline_mutation_receipts(...)`
```sql
CREATE OR REPLACE FUNCTION public.prune_old_offline_mutation_receipts(
  p_retention_days INTEGER DEFAULT 90
) RETURNS JSONB
```
- **Authorization:** Restricted strictly to `v_caller_role IN ('admin', 'service_centre')` (or internal superuser/`postgres` maintenance invocation where `v_caller_id IS NULL AND CURRENT_USER = 'postgres'`); technicians & farmers fail `42501`.
- **Bounds:** Enforces `p_retention_days BETWEEN 30 AND 3650` (default `90`; rejects invalid `< 30` so active recent closures cannot be prematurely wiped).
- **Safe Bounded Query (`LIMIT 500` per batch loop / single bounded batch returning `{ deleted_count, remaining_eligible_count }`):**
  ```sql
  WITH eligible AS (
    SELECT omr.id
    FROM public.offline_mutation_receipts omr
    JOIN public.repair_requests r ON r.id = omr.repair_request_id
    WHERE r.status::text IN ('COMPLETED', 'CANCELLED')
      AND COALESCE(r.status_since, r.updated_at, r.created_at)
            < pg_catalog.now() - pg_catalog.make_interval(days => p_retention_days)
    ORDER BY omr.created_at ASC
    LIMIT 500
    FOR UPDATE OF omr SKIP LOCKED
  ), deleted AS (
    DELETE FROM public.offline_mutation_receipts omr
    USING eligible e
    WHERE omr.id = e.id
    RETURNING omr.id
  )
  SELECT pg_catalog.count(*)::int INTO v_deleted FROM deleted;
  ```
- Never touches `repair_checklist_items`, `repair_notes`, `repair_timeline`, or `service_history`.

#### 4. Forward Updates to `reset_demo_data()` and `delete_user_account()`
- Carries forward `#53` verbatim plus child-before-parent cleanup of `public.offline_mutation_receipts` under active `SET LOCAL terrabyte.allow_governed_teardown = 'on'`.

---

## 5. Client IndexedDB Outbox, Auto-Replay Engine & UI Specification

### 5.1 File-by-File Implementation Manifest

| File Path | M5 Responsibility |
|---|---|
| `src/integrations/supabase/types.ts` | Add `offline_mutation_receipts` table row/relationships, optional `repair_notes.is_internal`, and `replay_offline_checklist_item`, `replay_offline_repair_note`, `prune_old_offline_mutation_receipts` RPC types. |
| `src/lib/offline/read-cache.ts` | Bump `DB_VERSION = 2`; add `mutation_outbox` store (`keyPath: "outboxKey"`, `${profileId}::${clientMutationId}`, indexes `by_profile`, `by_repair`, `by_status`, `by_profile_created`). Export typed outbox CRUD (`enqueueOutboxMutation`, `listOutboxMutations`, `listPendingOutboxForRepair`, `updateOutboxMutation`, `discardOutboxMutation`, `clearSyncedOutboxOlderThan`), plus optimistic snapshot overlay helpers so queued checklist updates and queued notes render immediately while offline. Update `purgeProfileOfflineCache()` and `clearAllOfflineUserData()` to wipe `mutation_outbox` cleanly on sign-out, demo reset, account delete, and profile switch. |
| `src/lib/offline/sync-queue.ts` *(New)* | Strictly bounded queue builder + FIFO replay engine:<br>- `OFFLINE_ALLOWED_MUTATION_TYPES = ["UPSERT_CHECKLIST_ITEM", "ADD_REPAIR_NOTE"] as const` (explicitly rejecting any forbidden mutation type at TS & runtime boundary).<br>- Typed outbox states: `'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED_TRANSIENT' | 'NEEDS_REVIEW' | 'DISCARDED'`.<br>- `Gap 5` UUIDv4 discipline: transient network failures (`FAILED_TRANSIENT`) increment `attemptCount`, apply bounded backoff (`5s, 15s, 45s, 120s`), and **strictly reuse the exact same `clientMutationId`**. Resolving a `'NEEDS_REVIEW'` checklist conflict (`overwriteOfflineChecklistMutation`) generates a **fresh UUIDv4** `clientMutationId` bound to `serverSnapshot.version`.<br>- Universal replay triggers: `window 'online'`, `document 'visibilitychange'`, `window 'focus'`, optional progressive `BackgroundSync` (`sync.register("tb-tech-outbox")`), and manual **"Sync Now"** CTA.<br>- Emits lightweight Pub/Sub listener (`subscribeOutboxChanges`) so `Shell`, `/technician`, and `/technician/job/$id` update counts live without polling. |
| `src/lib/services/checklists.ts` | Add `replayOfflineChecklistItem()` RPC wrapper and offline-aware `saveChecklistItemOrQueue()` helper (queues `UPSERT_CHECKLIST_ITEM` cleanly if `!navigator.onLine` or transient network fetch failure when authorized tech is active; never silently queues forbidden `REQUESTED`/terminal writes!). |
| `src/lib/services/repair-notes.ts` | Add `replayOfflineRepairNote()` RPC wrapper and offline-aware `addRepairNoteOrQueue()` helper (preserving strict online validation on assignment, `'REQUESTED'`, `'CANCELLATION_REQUESTED'`, terminal status, and `1..1000` length). |
| `src/components/offline/sync-outbox-drawer.tsx` *(New)* | Technician-only slide-over/inline conflict & queue inspector (`<SyncOutboxDrawer />`) showing pending, transient-retry, and `'NEEDS_REVIEW'` items cleanly in English, displaying side-by-side `"Your Offline Edit"` vs `"Current Server State"` for `CONFLICT_VERSION` with **"Keep Server (Discard Draft)"** and **"Overwrite with My Edit"** actions, plus read-only explanation + **"Discard Draft"** for `CONFLICT_REASSIGNED` / `CONFLICT_CANCELLED_OR_HOLD` / `CONFLICT_COMPLETED` / `CONFLICT_PRE_ACCEPTANCE`. |
| `src/components/checklists/technician-checklist-panel.tsx` | Allow authorized assigned technician (`!isRequested && !isHoldOrTerminal`) to update item states & item notes both online **and offline** (queuing `UPSERT_CHECKLIST_ITEM` via `sync-queue.ts` cleanly and showing `"Queued · Pending sync"` or `"Needs review"` pill per item). Keep checklist seeding (`seed_repair_checklist`) and custom item addition online-only unless explicitly authorized later. |
| `src/routes/technician/job/$id.tsx` | - Replace `"Read-only offline snapshot; interactive updates require signal until M5"` banner text (`line 575`) with live queued/syncing/conflict summary + **"Sync Now"** / **"Review Conflicts"** triggers.<br>- Wire `<InProgress />` (and accepted active ticket note composer) to `addRepairNoteOrQueue()`, rendering queued local notes clearly with `"Pending sync"` pill and rendering `<SyncOutboxDrawer />` cleanly when `outboxCount > 0`. |
| `src/routes/technician/index.tsx` | Initialize background auto-replay hook when technician portal mounts/reconnects; show compact queued-mutations / conflict badge in header + per-job pending count pill on assigned job cards. |
| `src/components/tb.tsx` | Update `Shell` offline banner (`line 486`): Technicians see live offline queue count + *"Changes queue locally and sync automatically on reconnect"*; Farmers & Admins continue seeing *"Offline — reconnect to submit changes"*. Show compact sync/conflict pill when online with pending/conflict items. |
| `src/components/prototype-status-card.tsx` | Update `line 86` per M5 closure from `"(in progress)"` -> accurate status reflecting offline sync implemented & verified rule/package catalog pending archival. |

---

## 6. Verification & PG17 Testing Plan (`TEST-15-01F` + `TEST-15-05`)

### 6.1 Extended `TEST-15-01F` (`tests/phase-15-hours-and-rls.test.mjs`)
- Increment RLS-protected `public` table count assertion from **`32` to `33`** (`m5New1Table = ["offline_mutation_receipts"]`).
- Assert `public.offline_mutation_receipts` has `table_owner = 'postgres'`, `relrowsecurity = true`, `#03` ACL overridden (`authenticated SELECT` ONLY; zero `anon`/`service_role`/`PUBLIC` writes).
- Assert all `#54` M5 routines (`replay_offline_checklist_item`, `replay_offline_repair_note`, `prune_old_offline_mutation_receipts`, `reset_demo_data`, `delete_user_account`) have `proowner = 'postgres'`, `prosecdef = true`, `proconfig` pinning `search_path = ''`, and zero `PUBLIC`/`anon` `EXECUTE`.

### 6.2 Permanent Suite `TEST-15-05` (`tests/phase-15-offline-sync.test.mjs`)
Serialized under `pg_advisory_lock(140001)` + single ordered `t.after()` cleanup alongside offline static/unit tests:
- **`TEST-15-05A` — ACL & `DUPLICATE_MUTATION_ID_CONFLICT` Cross-Actor / Cross-Repair / Cross-Type Isolation:**
  - Direct `INSERT`/`UPDATE`/`DELETE` on `offline_mutation_receipts` fails `42501` for `authenticated`, `anon`, and `service_role`.
  - Tech A applies a valid `UPSERT_CHECKLIST_ITEM` (`client_mutation_id = M1`).
  - Tech B replaying `M1` on their own or Tech A's ticket -> fails closed (`42501 DUPLICATE_MUTATION_ID_CONFLICT`) with zero payload disclosure.
  - Tech A replaying `M1` on a different `repair_request_id` or via `replay_offline_repair_note()` -> fails closed (`42501 DUPLICATE_MUTATION_ID_CONFLICT`).
  - Tech A retrying `M1` cleanly with identical `(actor, repair, type)` -> returns `'DUPLICATE_NOOP'` with **0 duplicate notes, 0 extra version increments**.
- **`TEST-15-05B` — OCC Version Conflict (`CONFLICT_VERSION`), `'NEEDS_REVIEW'` & Fresh UUID Overwrite (`Gap 5`):**
  - Tech A queues `expected_version = 1`; concurrent update bumps item to `v2`.
  - Replay `M1` returns `{ outcome: 'NEEDS_REVIEW', conflict_code: 'CONFLICT_VERSION', server_snapshot: { version: 2, ... } }` without modifying `v2`.
  - Replaying with fresh `M2` + `expected_version = 2` succeeds (`'APPLIED'`, `v3`, `last_client_mutation_id = M2`).
- **`TEST-15-05C` — Reassignment, `#36` `'REQUESTED'`, Hold & Terminal Conflict Isolation (`D8`):**
  - Tech A assigned to Ticket 1 (`IN_PROGRESS`) + Ticket 2 (`IN_PROGRESS`). Admin reassigns Ticket 1 to Tech B via `admin_dispatch_technician()`.
  - Tech A replays offline checklist item & note for Ticket 1 -> both return `'NEEDS_REVIEW'` (`CONFLICT_REASSIGNED`) with `server_snapshot = null` (zero Tech B data leak!) and zero mutations on Ticket 1.
  - Tech A replays valid offline checklist item & note for Ticket 2 in same sync batch -> Ticket 2 succeeds cleanly (`'APPLIED'`).
  - `'REQUESTED'` pre-acceptance -> `'NEEDS_REVIEW'` (`CONFLICT_PRE_ACCEPTANCE`); `'CANCELLATION_REQUESTED'` / `'CANCELLED'` -> `'NEEDS_REVIEW'` (`CONFLICT_CANCELLED_OR_HOLD`); `'COMPLETED'` -> `'NEEDS_REVIEW'` (`CONFLICT_COMPLETED`).
  - Replaying `replay_offline_repair_note(..., p_is_internal => true)` is hidden from owning Farmer `SELECT` RLS (if `M5-D1=1A`), whereas `p_is_internal => false` is visible to Farmer + writes `'NOTE'` timeline event.
- **`TEST-15-05D` — 90-Day Post-Terminal Receipt Pruning, >90d Stale Replay Proof & Teardown Parity:**
  - Active `IN_PROGRESS` repair aged > 95 days -> `prune_old_offline_mutation_receipts(90)` deletes `0` receipts (`deleted_count = 0`).
  - Terminal `'COMPLETED'` repair with `status_since` > 91 days ago -> `prune_old_offline_mutation_receipts(90)` deletes receipt cleanly while `repair_checklist_items`, `repair_notes`, `repair_timeline`, and `service_history` remain 100% intact.
  - Replaying that pruned UUID > 90 days post-completion hits Step 1 terminal guard FIRST -> returns `'NEEDS_REVIEW'` (`CONFLICT_COMPLETED`), never `'APPLIED'`.
  - `reset_demo_data()` removes demo receipts while leaving unrelated real technician receipts untouched; `delete_user_account()` (both hard-delete and anonymize paths) leaves `0` `23503` errors and `0` leftover `offline_mutation_receipts` for deleted actor.
- **`TEST-15-05E` — Static Outbox Boundary, IndexedDB v2 Purge Hooks & UI Contract Verification:**
  - Verify `src/lib/offline/sync-queue.ts` strictly allowlists `UPSERT_CHECKLIST_ITEM` and `ADD_REPAIR_NOTE` (rejecting forbidden mutations), reuses `clientMutationId` on `FAILED_TRANSIENT`, issues fresh UUIDv4 on post-`NEEDS_REVIEW` resolution, and wires `online`/`visibilitychange`/`focus` listeners.
  - Verify `src/lib/offline/read-cache.ts` defines `DB_VERSION = 2`, partitions `mutation_outbox` by `profileId`, and wipes `mutation_outbox` inside `purgeProfileOfflineCache()` and `clearAllOfflineUserData()`.
  - Verify `<SyncOutboxDrawer />`, `Shell` offline banner (`src/components/tb.tsx`), and `PrototypeStatusCard` reflect live M5 behavior.

### 6.3 Multi-Topology & Build Verification Gates
- **Task 2 (Pre-UI DB Gate):** Static validator + 4 isolated disposable PG17 topologies (`A` clean `supabase_admin`, `B` non-superuser `postgres` on `clean_pg`, `C1` stateful upgrade preserving operational rows, `C2` clean upgrade `#01..#53 -> #54`) + Statement-0 negative probes (`42501`) + `seed.sql` x2 + live M5 smoke probes + full `npm test`.
- **Verification Gate (Post-Tasks 3–4):** `npx prettier --write`, `npx eslint` (`0` M5 errors), `npx tsc --noEmit` (`0` M5 errors), `npm run build:staging`, `npm run build:production`, and full `npm test` (`0` fail, `0` skip across `31` suites) across isolated PG17 Topologies `A`, `B`, and `C2`, with complete container teardown proof.

---

## 7. Phased Task Breakdown (Tasks 1–5)

1. **Task 1 — Author Forward Migration `#54` & Static Validator** *(Gated on Project Owner approval of `M5-D1`, `M5-D2`, `M5-D3`)*:
   - Author `supabase/migrations/20261112120000_phase15_m5_offline_mutation_sync.sql` and `scratch/phase-15/m5-verify/validate_migration_54.mjs`.
2. **Task 2 — Disposable 4-Topology PG17 & Live Smoke Verification of `#54`**:
   - Execute Topologies `A`, `B`, `C1`, `C2`, Statement-0 negative probes (`42501`), `33`-table catalog/RLS/ACL parity, live M5 smoke probes, and `506/506` baseline regression before Task 3.
3. **Task 3 — Permanent Automated Tests (`TEST-15-01F` + `TEST-15-05`)**:
   - Extend `TEST-15-01F` (`33` tables + `#54` routines) and author `tests/phase-15-offline-sync.test.mjs`.
4. **Task 4 — Client Types, IndexedDB v2 Outbox, Sync Engine & UI (`<SyncOutboxDrawer />`, Banners & Job Flows)**:
   - Implement `types.ts`, `read-cache.ts` (`v2`), `sync-queue.ts`, `checklists.ts`, `repair-notes.ts`, `<SyncOutboxDrawer />`, `technician-checklist-panel.tsx`, `technician/job/$id.tsx`, `technician/index.tsx`, `tb.tsx`, and `prototype-status-card.tsx`.
   - Run full Verification Gate (`eslint`, `tsc --noEmit`, `build:staging`, `build:production`, and PG17 Topologies `A`, `B`, `C2` full `npm test`).
5. **Task 5 — Gated Documentation & Planning Sync** *(Executes strictly after 100% Task 4 Verification Gate pass)*:
   - Author `docs/audits/phase-15/PHASE15_M5_IMPLEMENTATION_REPORT.md` (with `#47`–`#54` SHA-256 checksums, container teardown proof, M5 offline sync & conflict Manual QA checklist) and sync `.planning/{STATE,ROADMAP,TESTING,TRD,DECISIONS,PROJECT}.md` (`M1–M5` completed; `M6` reconciliation & Gate S1 pending).
