# TerraByte — Phase 15 Milestone M1 Recovery & Change-Classification Plan

> [!CAUTION]
> **RECOVERY PLANNING ONLY — ZERO CODE, SQL, TEST, OR GIT CHANGES EXECUTED**  
> Prepared per Project Owner authorization gate following [`PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md). This document classifies every uncommitted file change against `HEAD` (`034c3778fefba25164ee73c19572b6906851c969`), separates **Original M1 (`step 4765`)** work from **Interrupted Remediation (`steps 5591–7266`)** and **Pre-M1 Stage 1 Clean-Install Compatibility Fixes (`step 2581`)**, triages remediation correctness, proves deterministic recoverability, and defines the pre-recovery quarantine and file-by-file restoration plan. **No Git reset/revert/commit, source edit, migration run, or container change has been executed.**

---

## Executive Summary

| Verification Dimension | Verified Current State |
| :--- | :--- |
| **Git Branch & Base Commit** | Branch `phase-15` at `HEAD = 034c3778fefba25164ee73c19572b6906851c969` (`034c377`), remote `origin -> https://github.com/ankitchamke/TerraByte.git` |
| **Uncommitted Working Tree** | **`28` modified (`M`)**, **`1` deleted (`D`)**, **`15` pre-existing untracked (`??`)** (`16` including this report), **`18` ignored entries (`!!`)**; tracked diff stat: `29 files changed, 2,181 insertions(+), 2,297 deletions(-)` |
| **Migration `#47` Expansion** | [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) grew from **`3,043` lines** (Original M1) to **`5,713` lines (`221,733` bytes)** during remediation |
| **Original M1 Recoverability (`step 4765`)** | **VERIFIED YES (100% deterministic)** — Zero loss to Stage 1 (`5` migrations), Planning (`.planning/*`), Reports (`docs/audits/phase-15/*`), or Stage 2 (`scratch/phase-15/*`). |
| **Verification Baseline Today** | `npx tsc --noEmit` **FAIL (`232` errors / `19` files; `17` new)** · `npx eslint .` **FAIL (`2,097` problems)** · `tests/phase-15-hours-and-rls.test.mjs` **FAIL (`3 pass / 3 fail` + `ReferenceError`)** · Builds & `25` legacy suites **UNVERIFIED** |
| **Recommended Path Forward** | **Option R1 (Recommended):** Quarantine full interrupted state first → cleanly roll back all broken/entangled remediation files (`#47`, `types.ts`, `repair-notes.ts`, `repair-requests.ts`, `quotes.ts`, `parts-desk.ts`, `quote-action-handler.ts`, `assess-visual-defect.ts`, `tests/phase-15-hours-and-rls.test.mjs`) to verified `step 4765` Original M1 → selectively retain only isolated, static-clean hygiene fixes (`seed.sql`, `service-history.ts`, `i18n` split, `Promise.allSettled`, viewer hide) → run clean, ordered forward remediation on a genuine Supabase PG17 stack. *(Alternative: **Option R2**, full strict revert of all remediation changes back to `step 4765`.)* |

---

## 1. Verified Working-Tree Delta vs. `HEAD` (`034c377`) & Work Epochs

### 1.1 Tracked & Untracked Epoch Provenance (Verified via `transcript_full.jsonl`)

Analysis of [`transcript_full.jsonl`](file:///C:/Users/ankit/.gemini/antigravity/brain/5b859ae4-85e4-4ca4-9504-e40da2ad9b64/.system_generated/logs/transcript_full.jsonl) establishes exact non-overlapping step boundaries for every edit on top of `HEAD = 034c377`:

| Epoch # | Conversation Step Range | Timestamp Window (UTC) | Scope & Architectural Contents |
| :---: | :---: | :---: | :--- |
| **E1** | `0 – 1673` | `2026-11-09 06:48 – 09:11` | Phase 15 planning, decisions `D1–D10`, initial `.planning/*` and [`PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md). |
| **E2** | `1813 – 2834` | `2026-11-09 09:18 – 10:17` | **Stage 1–3 Option B Clean-Install Compatibility:** `step 2581` edited the **5 historical migrations** (`#01, #10, #21, #26, #33`); `steps 2641–2828` created `scratch/phase-15/` Stage 2 parity scripts/logs & verification reports. |
| **E3** | `2835 – 3037` | `2026-11-09 16:16 – 16:31` | Strictly read-only `on_auth_user_created` Auth trigger & registration audit (zero file writes). |
| **E4** | `3038 – 4765` | `2026-11-09 16:31 – 17:52` | **Original M1 Implementation (`maxStep = 4765`):** `#47` v1 (`3,043` L), types, services, UI routes, trilingual `phase15.ts`, auth regression test, `phase-15-hours-and-rls.test.mjs`, pre-review `.planning/*` completion sync, M1 report & checklist (`step 4746`). |
| **E5** | `4766 – 5590` | `2026-11-09 18:02 – 18:43` | **Independent M1 Review (`BLOCKED` verdict):** Strictly read-only inspection; produced [`PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md) (`steps 5570, 5584`). |
| **E6** | `5591 – 7266` | `2026-11-09 18:46 – 2026-11-10 01:55` | **Interrupted Remediation + Continuation:** Quota pause + aggressive Section `8g` expansion (`+2,670` L in `#47`), RPC rewrites, `quotes.ts` / `parts-desk.ts` / `repair-notes.ts` / `repair-requests.ts` edits, `i18n/index.tsx` split, broken appended tests (`L1289–1436`), and unverified `test-replay.mjs` on container `54434`. |
| **E7** | `7267 – 7638` | `2026-11-10 11:01 – 11:30` | **Interruption Status Audit:** Read-only forensic check; produced [`PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md). |
| **E8** | `7639+` | `2026-11-10 11:30+` | **Recovery Planning Only** (current read-only pass; creates only this recovery plan). |

### 1.2 Git Working-Tree Inventory Summary (`phase-15` @ `034c377`)

- **Tracked Modified (`28 M`):**
  - `.planning/*`: `7` files (`236+ / 189-`)
  - `supabase/migrations/` (Stage 1 historical files `#01, #10, #21, #26, #33`): `5` files (`76+ / 42-`)
  - `supabase/seed.sql`: `1` file (`12+ / 12-`)
  - `src/*` (types, services, routes, store): `15` files (`1,857+ / 1,925-`)
- **Tracked Deleted (`1 D`):** `src/lib/i18n/index.tsx` (`0+ / 129-` vs `HEAD`; pre-remediation Orig M1 copy held `141` L)
- **Untracked Non-Ignored (`15 ??` pre-existing + `1 ??` this report = `16 ??`):**
  - `docs/audits/phase-15/*`: `7` pre-existing markdown reports (`+ 1` this plan = `8`)
  - `supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql` (`5,713` L, `221,733` B)
  - `src/components/admin/hour-governance-panel.tsx` (`342` L, `13,775` B)
  - `src/lib/i18n/{context.ts, index.ts, phase15.ts, provider.tsx}` (`4` files)
  - `tests/phase-15-auth-registration-regression.test.mjs` (`336` L, `13,198` B)
  - `tests/phase-15-hours-and-rls.test.mjs` (`1,436` L, `61,224` B)
- **Ignored Paths (`18 !!`):** `.archify/`, `.env*` (`4`), `.output/`, `.tanstack/`, `.vercel/`, `.wrangler/`, `dist/`, `node_modules/`, `scratch/{phase-11,12,14,15,a1}`, `scratch/step5b10_drill_execution.log`, `supabase/.temp/` *(plus untracked/ignored `scratch/visual-audit/`, `scratch/__pycache__/`, and legacy root files inside `scratch/`)*.

> **Count Alignment Note:** [`PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md#L10) counted `14` untracked non-ignored files prior to writing itself as the `15`th file; creating this recovery plan brings the untracked non-ignored count to `16`. Line counts reported here reflect exact disk newline counts (`[IO.File]::ReadAllLines`, matching editor display line indices minus EOF marker where applicable).

---

## 2. Exhaustive File-by-File Classification

Every modified (`28 M`), deleted (`1 D`), and untracked (`15` pre-existing + `1` this plan = `16 ??`) file is classified below into explicit buckets. Pre-M1 Stage 1 compatibility work is broken out explicitly so it is never confused with M1 code.

### 2.1 Bucket A — Pre-M1 Stage 1 Historical Clean-Install Fixes (`5 M`)

Zero Original M1 code and zero Remediation edits. Edited strictly at **`step 2581`** under approved Option B, verified during Stage 2 clean PG17 baseline replay. **Must be preserved verbatim under every recovery strategy.**

| Status | File | Diff vs `HEAD` | Verified Purpose |
| :---: | :--- | :---: | :--- |
| `M` | [`supabase/migrations/20260930000001_initial_schema.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20260930000001_initial_schema.sql) | `+3 / -0` | Adds `email TEXT` and `clerk_user_id TEXT` to `public.profiles` so `#10` (`phase3_7`) and downstream views/functions resolve on fresh PG17 replay. |
| `M` | [`supabase/migrations/20261001153500_set_demo_users_password.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261001153500_set_demo_users_password.sql) | `+24 / -10` | Guards demo-user password update when empty DB has no seeded users yet; dynamically resolves `pgcrypto` schema (`extensions` / `public`). |
| `M` | [`supabase/migrations/20261029100000_phase9_1_parts_pickup.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261029100000_phase9_1_parts_pickup.sql) | `+29 / -20` | Resolves `CANCELLATION_REQUESTED` enum same-transaction commit restriction (`55P04`) & guards demo seed block cleanly. |
| `M` | [`supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261031170000_phase9_2_quote_catalog_and_inventory.sql) | `+18 / -10` | Guards Nagpur depot part catalog seeding on empty baseline when demo admin profile is absent. |
| `M` | [`supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261101140000_phase9_3_unavailable_parts_eta.sql) | `+2 / -2` | Replaces invalid `'service_centre'` literal compared against `public.user_role` enum with `'admin'`. |

---

### 2.2 Bucket B — Documentation, Planning & Audit Reports (`7 M` + `8 ??`)

Zero source/SQL runtime code. All `.planning/*` files (`steps 275–1651` and `4712–4734`) reflect the **pre-`BLOCKED`-review M1 state** (`443/443`, prior to remediation & halt) and have **not** been touched by remediation; they must eventually be synced once M1 is re-verified (`M1-MED-04`).

| Status | File | Last Edit Epoch | Classification & Recovery Disposition |
| :---: | :--- | :---: | :--- |
| `M` | [`.planning/DECISIONS.md`](file:///d:/Projects/TerraByte/.planning/DECISIONS.md) | E1 + E4 (`4715`) | Core planning doc (pre-`BLOCKED` D1–D10, `#36–#37`). **Preserve**; update `M1-MED-04` / remediation decisions after recovery. |
| `M` | [`.planning/PROJECT.md`](file:///d:/Projects/TerraByte/.planning/PROJECT.md) | E1 + E4 (`4722`) | Core planning doc (Phase 15 M1 scope). **Preserve**. |
| `M` | [`.planning/ROADMAP.md`](file:///d:/Projects/TerraByte/.planning/ROADMAP.md) | E1 + E4 (`4722`) | Core planning doc (Phase 15 M1 checklist). **Preserve**; align milestone completion markers post-re-verification. |
| `M` | [`.planning/STATE.md`](file:///d:/Projects/TerraByte/.planning/STATE.md) | E1 + E4 (`4727`) | Core planning doc (**currently claims pre-BLOCKED M1 completion**). **Preserve** as planning state; update status banner once remediation resumes. |
| `M` | [`.planning/TESTING.md`](file:///d:/Projects/TerraByte/.planning/TESTING.md) | E1 + E4 (`4730`) | Core test registry (`phase-15-*` suites). **Preserve**; update suite count & prerequisites (`service_role` / Section `8g` decision). |
| `M` | [`.planning/TRD.md`](file:///d:/Projects/TerraByte/.planning/TRD.md) | E1 + E4 (`4734`) | Technical reference (M1 schema/RPCs). **Preserve**; extend with final remediation RPC contracts if kept. |
| `M` | [`.planning/codebase/CONCERNS.md`](file:///d:/Projects/TerraByte/.planning/codebase/CONCERNS.md) | E1 + E4 (`4734`) | Technical debt tracker (`BLK-B01/B02`). **Preserve**. |
| `??` | [`docs/audits/phase-15/PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_BASELINE_AND_GUARD_REMEDIATION_PLAN.md) (`563` L) | E2 (`2371–2533`) | Approved Stage 1–3 Option B baseline & guard plan. **Preserve untouched.** |
| `??` | [`docs/audits/phase-15/PHASE15_CLEAN_INSTALL_VERIFICATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_CLEAN_INSTALL_VERIFICATION_REPORT.md) (`136` L) | E2 (`2828`) | Clean PG17 baseline & parity evidence report. **Preserve untouched.** |
| `??` | [`docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_IMPLEMENTATION_PLAN.md) (`771` L) | E1 + E4 (`4746`) | Authoritative Phase 15 master blueprint (`M1-COMPLETE` banner from `4746`). **Preserve.** |
| `??` | [`docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md) (`144` L) | E4 (`4746`) | Original M1 completion report (stale per `M1-MED-04`; untouched in remediation). **Preserve**, update in `M1-MED-04`. |
| `??` | [`docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md) (`89` L) | E4 (`4746`) | Original M1 manual checklist (stale per `M1-MED-04`; untouched in remediation). **Preserve**, update in `M1-MED-04`. |
| `??` | [`docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md) (`256` L) | E5 (`5570, 5584`) | Authoritative `BLOCKED` review findings register (`M1-CRIT-01..M1-LOW-01`). **Preserve untouched.** |
| `??` | [`docs/audits/phase-15/PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_REMEDIATION_INTERRUPTION_STATUS.md) (`285` L) | E7 (`7634`) | Forensic interruption audit report. **Preserve untouched.** |
| `??` | [`docs/audits/phase-15/PHASE15_M1_RECOVERY_PLAN.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_RECOVERY_PLAN.md) | E8 (this report) | This recovery & classification plan. **Preserve.** |

---

### 2.3 Bucket C — Pure Original M1 Implementation (`5 M` + `2 ??`)

Verified to contain **only Epoch E4 edits (`steps 4285–4638`)** and **zero remediation edits (`E6`)**.

| Status | File | Diff / Size | Edit Steps | Summary of Pure Original M1 Changes |
| :---: | :--- | :---: | :---: | :--- |
| `M` | [`src/lib/services/equipment.ts`](file:///d:/Projects/TerraByte/src/lib/services/equipment.ts) | `+385 / -2` | `4285, 4446` | Adds `PRIMARY_CROPS`, `updateEquipmentProfile()`, hour logging (`recordEquipmentHours`), downward correction requests (`requestEquipmentHourCorrection`), moderation/review wrappers, and ledger queries (`getEquipmentHourLogs`, `getEquipmentHourCorrections`, `getPendingHourCorrectionsAdmin`). |
| `M` | [`src/lib/services/notifications.ts`](file:///d:/Projects/TerraByte/src/lib/services/notifications.ts) | `+5 / -1` | `4285` | Adds `hour_correction_request` classification routing `/admin` meter alerts cleanly in Admin notification center. |
| `M` | [`src/lib/tb-store.ts`](file:///d:/Projects/TerraByte/src/lib/tb-store.ts) | `+76 / -44` | `4285` | Adds pre-acceptance `'REQUESTED'` and terminal state guards on local demo-store technician actions (accept, decline, start, wait, resume, testing, complete). |
| `M` | [`src/routes/admin/index.tsx`](file:///d:/Projects/TerraByte/src/routes/admin/index.tsx) | `+3 / -0` | `4317, 4323` | Imports and mounts `<HourGovernancePanel />` on `/admin` dashboard *(note: file has pre-existing Prettier formatting noise unrelated to M1)*. |
| `M` | [`src/routes/farmer/equipment/index.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/index.tsx) | `+63 / -14` | `4310, 4441` | Adds `primary_crop` selector and integer `operating_hours` display on fleet overview (`$primary_crop`). |
| `??` | [`src/lib/i18n/phase15.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/phase15.ts) | `348` L / `20,768` B | `4301, 4446` | Trilingual (`en`, `hi`, `mr`) Phase 15 M1 dictionary namespace; verified formatting-only prettier touch at `L156` in `step 4446`. Zero ESLint/TSC errors. |
| `??` | [`tests/phase-15-auth-registration-regression.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-auth-registration-regression.test.mjs) | `336` L / `13,198` B | `4602–4638` | Strategy B `on_auth_user_created` farmer, technician (plus admin alert), and admin registration tests; zero E6 edits (**unverified post-E6**). |

---

### 2.4 Bucket D — Pure Remediation-Only Changes (`6 M`, `1 D`, `3 ??`)

Files touched **exclusively during Epoch E6 (`steps 5591–7266`)** relative to `HEAD` (except [`src/lib/i18n/index.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/index.tsx), which had a `+12/-1` Orig M1 `PHASE15_DICTIONARIES` wiring before E6 deleted and split it into 3 files).

| Status | File | Diff / Size | Edit Steps | Classification & Immediate Status |
| :---: | :--- | :---: | :---: | :--- |
| `M` | [`supabase/seed.sql`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L532) | `+12 / -12` | `6370, 6376` | Aligns `e2` (`Power Tiller / VST Shakti / 130 DI / 3120`) & `e3` (`Harvester / John Deere / W70 / 890`) + fixes `L532` `ON CONFLICT (service_centre_id, part_number)`. **Demonstrably Correct (`M1-MED-02`)**, runtime-unverified on CLI reset. |
| `M` | [`src/lib/services/service-history.ts`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts) | `+0 / -186` | `6496` | Removes dead `createServiceHistoryFromRepair()` (`0` runtime callers verified). **Demonstrably Correct (`M1-LOW-01`)**. |
| `M` | [`src/routes/api/assess-visual-defect.ts`](file:///d:/Projects/TerraByte/src/routes/api/assess-visual-defect.ts#L212-L214) | `+2 / -1` | `6807` | Maps `PRE_ACCEPTANCE_LOCKED` RPC claim error to HTTP `403`. **Correct by inspection**, depends on Section `8g` `claim_repair_visual_diagnostic`, runtime-unverified. |
| `M` | [`src/lib/services/quote-action-handler.ts`](file:///d:/Projects/TerraByte/src/lib/services/quote-action-handler.ts#L393-L445) | `+35 / -138` | `6705` | Routes API approve/reject/revise decisions through `respond_to_quote` RPC (`0` tsc/eslint errors). Depends on Section `8g` RPC, **runtime-unverified**. |
| `M` | [`src/lib/services/quotes.ts`](file:///d:/Projects/TerraByte/src/lib/services/quotes.ts#L642-L1555) | `+42 / -150` | `6711, 6713` | **INCORRECT / BROKEN:** Checks `rpcData.id` instead of `rpcData.quote_id` (`L682, L932`), silently falling through to blocked direct writes (`L642–810, L973–1085` → `42501`); introduces `TS2304: photoUrl` at `L1537`; `10` `no-explicit-any` errors. |
| `M` | [`src/lib/services/parts-desk.ts`](file:///d:/Projects/TerraByte/src/lib/services/parts-desk.ts#L408-L1294) | `+61 / -325` | `6727, 6732, 6913` | **INCORRECT / INCOMPLETE:** Undeclared `request` at `L435–452` (**`15` TS errors**), `18` `no-explicit-any` errors, retains direct `.from("repair_requests").update(...)` at `L665, L885, L1283` (`42501` under Section `8g`). |
| `D` | `src/lib/i18n/index.tsx` | `0 / -129` | `6848` | *(Had `+12/-1` Orig M1 `PHASE15_DICTIONARIES` lookup at E4, `141` L pre-E6.)* Deleted during E6 split (`M1-LOW-01`) to clear `react-refresh/only-export-components` warning. |
| `??` | [`src/lib/i18n/context.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/context.ts) | `71` L / `2,206` B | `6837, 6932` | Split context, helpers, & `useTranslation()` preserving Orig M1 `PHASE15_DICTIONARIES` lookup (`L62`); expands `TranslationParams` with `| string` fallback (`L19`). `0` tsc/eslint errors. |
| `??` | [`src/lib/i18n/provider.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/provider.tsx) | `81` L / `2,401` B | `6841, 6942` | Split `I18nProvider` preserving `PHASE15_DICTIONARIES` lookup (`L58, L60`) + string fallback (`L63, L65`). `0` tsc/eslint errors. |
| `??` | [`src/lib/i18n/index.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/index.ts) | `8` L / `242` B | `6845` | Barrel re-export for `./provider`, `./context`, `./types`. `0` tsc/eslint errors. |

---

### 2.5 Bucket E — Mixed Original M1 + Remediation Files (`5 M` + `3 ??` = `8` Files)

All `8` files below received Epoch E4 Original M1 changes **and** Epoch E6 Remediation changes (detailed line-by-line in **§3**):

1. [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`??`, `3,043` L Orig M1 → **`5,713` L** Cur)
2. [`src/integrations/supabase/types.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts) (`M`, `+285` Orig M1 → **`+395`** Cur)
3. [`src/lib/services/repair-notes.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts) (`M`, `340` L Orig M1 → **`344` L** Cur)
4. [`src/lib/services/repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts) (`M`, `2,136` L Orig M1 → **`1,665` L** Cur)
5. [`src/components/admin/hour-governance-panel.tsx`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx) (`??`, `335` L Orig M1 → **`342` L** Cur)
6. [`src/routes/farmer/equipment/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx) (`M`, `614` L Orig M1 → **`631` L** Cur)
7. [`src/routes/technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx) (`M`, `2,568` L Orig M1 → **`2,570` L** Cur)
8. [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) (`??`, `1,086` L Orig M1 → **`1,436` L** Cur)

---

### 2.6 Bucket F — Ignored, Temporary & Generated Artifacts (`18 !!` + `scratch/`)

*(Detailed preservation triage is provided in **§7**.)*

- **`scratch/phase-15/` Stage 2 Evidence (MUST PRESERVE):** `clean-baseline-verify/`, `mandatory-security-poc.sql`, `run-mandatory-security-poc.mjs`, `stage2-parity-audit.mjs`, `stage2-parity-audit.json`.
- **`scratch/phase-15/` E6 Remediation Diagnostic Artifacts (Review/Archive):** `supabase_base_schemas.sql` (`422,082` B), `apply_section_8g.mjs` (`90,662` B), `fix-quotes.mjs` (`2,278` B), `test-replay.mjs` (`2,793` B), `list-tables.mjs` (`341` B).
- **Other Ignored Directories & Configs:** `scratch/{phase-11, phase-12, phase-14, phase-a1, visual-audit, __pycache__}`, `scratch/step5b10_drill_execution.log`, `300+` root `scratch/*` historical verification scripts (`2026-11-03`–`05`), `supabase/.temp/`, `.env*`, `.archify/`, `.output/`, `.tanstack/`, `.vercel/`, `.wrangler/`, `dist/`, `node_modules/`.

---

## 3. Exact Original M1 vs. Remediation Decomposition for All `8` Mixed Files

Every hunk below was verified against the transcript (`transcript_full.jsonl`) and disk contents.

### 3.1 [`supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql) (`3,043` L Orig M1 → `5,713` L Cur)

| Current Line Range | Section / Symbol | Epoch Origin | Exact Logical Attribution & Verification Status |
| :---: | :--- | :---: | :--- |
| [`L1–L560`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1-L560) | Sections `1–3` | **Original M1** (`steps 3640, 4038`) | Strategy B `handle_new_user()` (`#L46`) + `notify_admin_on_technician_registration()` (`#L221`) + `on_auth_user_created` restoration; M1 columns (`baseline_hours`, `primary_crop`, `last_meter_source`, etc.); `equipment_hour_logs` & `equipment_hour_corrections` tables + immutability triggers (`#L430`, `#L481`). |
| [`L561–L609`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L561-L609) | Section `3b` (`DO $tb_owner_norm$`) | **Remediation (`M1-CRIT-01`, `step 6386`)** | Pre-backfill ownership loop (`OWNER TO postgres`). **INCOMPLETE:** omits `relkind = 'f'` & `app_security` relations checked in test `L1296–1297`, swallows `insufficient_privilege` via `NULL`, unverified on genuine `supabase db reset` / `#46 -> #47` upgrade. |
| [`L611–L1619`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L611-L1619) | Sections `4–7d` | **Original M1** (`+50` L line shift) | Idempotent backfill & open immobile recompute; `terrabyte.equipment_op` GUC + column grants + `guard_equipment_mutation()`; `fn_log_initial_equipment_hours` & `fn_sync_equipment_immobility`; 4 core hour RPCs (`record_equipment_hours`, `request_equipment_hour_correction`, `review_equipment_hour_correction`, `admin_moderate_equipment_hours` — note grants remain `TO authenticated` only). |
| [`L1620–L2539`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L1620-L2539) | Sections `8a–8e` (`submit_workshop_dropoff_repair` .. `approve_repair_cancellation`) | **Mixed: Orig M1 + `M1-MED-01` (`steps 6400–6406`)** | Core bodies are Original M1; Remediation added `service_role` to `GRANT EXECUTE` at `#L1982`, `#L2251`, `#L2406`, `#L2537` (and `L1817` check) to prevent `42501` regression in `service_role` tests/helpers. **Runtime-unverified** across the 25 legacy suites. |
| [`L2540–L2649`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2540-L2649) | Section `8f` (`decline_repair_request`) | **Mixed: Orig M1 + `M1-MED-01` (`steps 6408–6410`)** | Original M1 RPC body, modified at `#L2589–L2602` (`v_rep.technician_id IS NULL` `NO_ASSIGNED_TECHNICIAN` check + appends `v_rep.technician_id` instead of `v_caller_id` to `declined_by`) + `service_role` grant at `#L2648`. **Complete in SQL, runtime-unverified.** |
| [`L2651–L5137`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L2651-L5137) | Section `8g` (`2,486` L) | **Pure Remediation (`M1-HIGH-02`, `steps 6472–7193`)** | Revokes `UPDATE, DELETE, TRUNCATE` on `repair_requests`/`quotes` (incl. `service_role`); `guard_repair_requests_lifecycle()`/`guard_quotes_mutation()`; RLS tightening (`quotes`, `quote_items`, `service_centre_part_requests`); `7` legacy RPC overrides (`5a–5g`); `12` new lifecycle RPCs (`6a–6l`). **CONTAINS CONFIRMED SQL CRASHES:** `#L4150` `start_repair_work` (`parts_hold = FALSE` on `jsonb` → `42804`), `#L4708` / `#L4790` `request/reject_repair_cancellation` (nonexistent `cancellation_notes`, missing state restoration/clear/admin response → `42703`), `#L4880–4896` `update_repair_diagnosis` (7 nonexistent columns + wrong `diagnosisFindings` key → `42703`). *(Confirmed false alarm: `#L3009–3022` `v_existing_quote.item_count`/`labour_amt` ARE valid aliases; `$$` quoting & `record_load_test_signoff` return type were fixed before halt, though unverified at runtime.)* |
| [`L5141–L5345`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5141-L5345) | Section `9a` (`guard_facility_drop_off_approval` & `delete_user_account`) | **Mixed: Orig M1 + `M1-HIGH-01` & `M1-MED-03` (`step 6416`)** | Remediation added `guard_facility_drop_off_approval()` (`#L5141–5162`), anonymization deactivation of `repair_facilities` + `SUSPENDED` `OWNER` memberships (`#L5260–5281`), and equipment-scoped child log/correction hard-delete + cross-equipment `SET NULL` (`#L5297–5312`). *(Recommend defensive `AND role <> 'OWNER'` at `#L5320`.)* **Complete in SQL by inspection, runtime-unverified.** |
| [`L5347–L5663`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5347-L5663) | Section `9b` (`reset_demo_data`) | **Mixed: Orig M1 + `M1-MED-02` (`steps 6424, 6426`)** | Original M1 demo reset updated at `#L5591–5596` (`'DEMO_SEED'` cleanup: valid) and `#L5489–5525`. **DEFECTIVE at `#L5508–5511`:** `OR (recipient_user_id IS NULL AND recipient_role = 'admin' AND (link_target = '/admin' OR ...))` wipes ALL real non-demo `/admin` hour-correction alerts. |
| [`L5665–L5713`](file:///d:/Projects/TerraByte/supabase/migrations/20261110000000_phase15_m1_hours_lifecycle_auth.sql#L5665-L5713) | Section `10` (`DO $tb_owner_norm$`) | **Remediation (`M1-CRIT-01`, `step 6454`)** | Post-migration ownership normalization pass; mirrors same Section `3b` omissions (`'f'`, `app_security` tables, swallowed exceptions). |

> **Deterministic Reconstruction Check:** Original M1 `#47` (`3,043` L) is 100% reconstructable directly from `transcript_full.jsonl` (`steps 3640, 4027, 4038, 4616`) with byte-level exactness, OR by stripping Section `3b`, Section `8g`, Section `10`, and the E6 hunks in `8a–8f`/`9`.

---

### 3.2 [`src/integrations/supabase/types.ts`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts) (`+285` Orig M1 → `+395` Cur)

- **Original M1 (`step 4280`, `+285` L):** Adds M1 table types (`equipment_hour_logs`, `equipment_hour_corrections`), `equipment` columns (`baseline_hours`, `baseline_established_at`, `hours_updated_at`, `hours_updated_by`, `last_meter_source`, `primary_crop`), and M1 RPC signatures (`record_equipment_hours`, `request_equipment_hour_correction`, `review_equipment_hour_correction`, `admin_moderate_equipment_hours`, `decline_repair_request`, `submit_workshop_dropoff_repair`, `create_breakdown_repair_request`, `complete_repair`, `cancel_repair_request`, `approve_repair_cancellation`). **Zero TSC/ESLint errors.**
- **Remediation (`step 6482`, `+110` L at [`L2162–L2271`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts#L2162-L2271)):** Adds signatures for Sections `6a–6l` RPCs. **Contains defect:** [`L2247`](file:///d:/Projects/TerraByte/src/integrations/supabase/types.ts#L2247) defines `p_parts_category?: string | null` instead of `string[] | string | null`, causing `TS2322` in [`repair-notes.ts#L314`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L314).

### 3.3 [`src/lib/services/repair-notes.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts) (`340` L Orig M1 → `344` L Cur)

- **Original M1 (`step 4285`, `+24/-1` L vs `HEAD`):** Adds `'REQUESTED'` pre-acceptance lock and `'CANCELLATION_REQUESTED'` hold checks before note/diagnosis mutations; kept working `.from("repair_requests").update(...)` under M1 pre-`8g` rules.
- **Remediation (`step 6797`, [`L307–L322`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L307-L322)):** Replaces diagnosis `.update()` with `supabase.rpc("update_repair_diagnosis", ...)` → introduces `TS2322` on [`L314`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L314), targets broken `42703` SQL RPC, while leaving client-side `repair_timeline.insert` at [`L329`](file:///d:/Projects/TerraByte/src/lib/services/repair-notes.ts#L329).

### 3.4 [`src/lib/services/repair-requests.ts`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts) (`2,136` L Orig M1 → `1,665` L Cur)

- **Original M1 (`steps 4295–4329`):** Routed `createRepairRequest`, `cancelRepairRequest`, `approveCancellation`, `declineRepairRequest`, and `completeRepair` to authoritative M1 RPCs.
- **Remediation (`steps 6528–6909`, `-471` L net reduction across [`L504–L1620`](file:///d:/Projects/TerraByte/src/lib/services/repair-requests.ts#L504-L1620)):** Replaced client-side direct updates & side-effect notification/timeline writes in `requestCancellation` (`L504`), `rejectCancellation` (`L635`), `acceptRepairRequest` (`L870`), `startRepair` (`L998`), `waitForParts` (`L1064`), `updatePartsEta` (`L1161`), `resumeRepair` (`L1252`), `startTesting` (`L1311`), and `failTesting` (`L1410`) with calls to Section `8g` RPCs. **Status:** `0` new TSC errors (pre-existing `TS2322` at `L422`) and `0` ESLint errors, **but completely blocked/broken at runtime** for `startRepair` (`42804`), `requestCancellation` (`42703`), and `rejectCancellation` (`42703`), and **100% runtime-unverified**.

### 3.5 [`src/components/admin/hour-governance-panel.tsx`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx) (`335` L Orig M1 → `342` L Cur)

- **Original M1 (`steps 4313, 4317, 4446`):** Built full `/admin` hour moderation & pending correction queue component (`335` L).
- **Remediation (`step 6870`, [`L41–L56`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L41-L56), `+7` L):** Converts `.catch(() => [])` in `loadGovernanceData()` to `Promise.allSettled` + `console.error` + `toast.error(...)`. **Statically Clean (`0` TSC/ESLint errors)**, though toast text remains hardcoded English (`M1-LOW-01`).

### 3.6 [`src/routes/farmer/equipment/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx) (`614` L Orig M1 → `631` L Cur)

- **Original M1 (`steps 4329–4441`, `+369/-33` vs `HEAD`):** Added `primary_crop` edit form, meter update & downward correction workflow UI, hour ledger & correction history cards (`614` L).
- **Remediation (`step 6874`, [`L96–L128`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L96-L128), `+17` L):** Replaced `.catch(() => [])` in `loadData()` with `Promise.allSettled` + `console.warn` warnings. **Statically Clean (`0` TSC/ESLint errors)**.

### 3.7 [`src/routes/technician/job/$id.tsx`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx) (`2,568` L Orig M1 → `2,570` L Cur)

- **Original M1 (`steps 4329–4462`, `+220/-44` vs `HEAD`):** Added pre-acceptance `'REQUESTED'` lock banner and `TechnicianHoursCard` ([`L787–L799`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L787-L799)).
- **Remediation (`step 6819`, [`L804–L816`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L804-L816), `+2` L):** Conditionally hides `<VisualDefectDiagnosticViewer>` in `'REQUESTED'` and `'CANCELLATION_REQUESTED'` (`M1-HIGH-02` UI alignment). **Demonstrably clean** at the guard line (file still carries `49` pre-existing/M1 Prettier/lint issues).

### 3.8 [`tests/phase-15-hours-and-rls.test.mjs`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs) (`1,086` L Orig M1 → `1,436` L Cur)

- **Original M1 (`steps 4590–4638`, `1,086` L):** Covered `TEST-15-01A` through `TEST-15-01E` (`L1–L1288` shifted/edited). Passed `443/443` under `supabase_admin` before review.
- **Remediation (`steps 6884–6894`):**
  1. **`steps 6884, 6890` (`TEST-15-01A/C` edits at [`L408–L450`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L408-L450), [`L557`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L557), [`L940–L963`](file:///d:/Projects/TerraByte/tests/phase-15-hours-and-rls.test.mjs#L940-L963)):** Switched test fixtures from direct `repair_requests`/`quotes` SQL updates to `accept_repair_request`, `start_repair_work` (**CRASHES `42804`**), `set_repair_testing_state`, `request_repair_cancellation` (**CRASHES `42703`**), and `respond_to_quote`.
  2. **`step 6894` (`L1289–L1435`, `+147` L appended `describe("Remediation Verification Matrix...")`):** **BROKEN FOUR WAYS:**
     - Missing `describe` import → crashes `ReferenceError: describe is not defined` before running any remediation test.
     - Queries nonexistent `service_centres` / `facility_staff` tables & columns, calls nonexistent `createTestUser()`/`makeClientForUser()`, passes `2` args to 0-arg `delete_user_account()`.
     - References `repairId` out of scope (`const repairId` scoped in `TEST-15-01A`), omits `type`/`serial_number` `NOT NULL` equipment columns, omits admin-decline test (`M1-MED-01`), omits testing `create_quote_atomic`/`request_service_centre_part`/`record_load_test_signoff`/`claim_repair_visual_diagnostic` in `'REQUESTED'` (`M1-HIGH-02`), and asserts deleting broadcast `/admin` notice instead of preserving non-demo farmer alerts (`M1-MED-02`).

### 3.9 Interaction Pair: `src/lib/i18n/index.tsx` (`D`) ↔ `context.ts` / `provider.tsx` / `index.ts` (`3 ??`)

- **Original M1 (`step 4317`):** Modified `src/lib/i18n/index.tsx` (`+12/-1` L) to wire `PHASE15_DICTIONARIES` lookup into `useTranslation()` and `I18nProvider`.
- **Remediation (`steps 6837–6942`):** Preserved all Original M1 `PHASE15_DICTIONARIES` wiring inside [`context.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/context.ts) and [`provider.tsx`](file:///d:/Projects/TerraByte/src/lib/i18n/provider.tsx), exposed via [`index.ts`](file:///d:/Projects/TerraByte/src/lib/i18n/index.ts), deleted `src/lib/i18n/index.tsx`, and widened `TranslationParams` with `| string` fallback (`steps 6932, 6942`). Static check: `0` TSC/ESLint errors; `npm run build` / runtime Vite bundling unverified.

---

## 4. Triage of Remediation Changes (`M1-CRIT-01` – `M1-LOW-01`)

> [!IMPORTANT]
> **Critical Evidentiary Distinction:** Because **no runtime test suite, Vite production/staging build, or real Supabase CLI `db reset` passed after Epoch E6 edits**, **no SQL or runtime remediation change is end-to-end runtime-verified**. Items listed under **4.1** are strictly those verified by code inspection and/or local `tsc` / `eslint` static checks; all SQL runtime items remain **Unverified** or **Broken**.

### 4.1 Demonstrably Correct (By Diff Inspection & Static Checks; Runtime Verification Still Pending Where Applicable)

| Artifact / Hunk | Finding | Evidence |
| :--- | :---: | :--- |
| [`supabase/seed.sql#L139–161, L532`](file:///d:/Projects/TerraByte/supabase/seed.sql#L139-L532) | `M1-MED-02` | Matches `#47` `reset_demo_data()` machines (`e2` `VST Shakti 130 DI / 3120`, `e3` `John Deere W70 / 890`) & unique index `(service_centre_id, part_number)`. |
| [`src/lib/services/service-history.ts`](file:///d:/Projects/TerraByte/src/lib/services/service-history.ts) | `M1-LOW-01` | Removed dead `createServiceHistoryFromRepair()` (`0` callers verified repo-wide). `0` TSC/ESLint impact. |
| [`src/lib/i18n/{context.ts, provider.tsx, index.ts}`](file:///d:/Projects/TerraByte/src/lib/i18n/index.ts) + `D index.tsx` | `M1-LOW-01` | Clears `react-refresh/only-export-components` warning, preserves `PHASE15_DICTIONARIES` wiring, `0` TSC/ESLint errors *(Vite build pending)*. |
| [`src/components/admin/hour-governance-panel.tsx#L41–56`](file:///d:/Projects/TerraByte/src/components/admin/hour-governance-panel.tsx#L41-L56) | `M1-LOW-01` | Replaces `.catch(() => [])` with `Promise.allSettled` + explicit error toasts; `0` TSC/ESLint errors. |
| [`src/routes/farmer/equipment/$id.tsx#L96–128`](file:///d:/Projects/TerraByte/src/routes/farmer/equipment/$id.tsx#L96-L128) | `M1-LOW-01` | Replaces `.catch(() => [])` with `Promise.allSettled` + explicit warnings; `0` TSC/ESLint errors. |
| [`src/routes/technician/job/$id.tsx#L804–816`](file:///d:/Projects/TerraByte/src/routes/technician/job/$id.tsx#L804-L816) | `M1-HIGH-02` | Prevents rendering `<VisualDefectDiagnosticViewer>` in `'REQUESTED'` and `'CANCELLATION_REQUESTED'` statuses. |
| [`src/routes/api/assess-visual-defect.ts#L212–214`](file:///d:/Projects/TerraByte/src/routes/api/assess-visual-defect.ts#L212-L214) | `M1-HIGH-02` | Cleanly maps `PRE_ACCEPTANCE_LOCKED` RPC error to HTTP `403`. `0` TSC/ESLint errors *(runtime depends on Section `8g` RPC)*. |
| [`src/lib/services/quote-action-handler.ts#L393–445`](file:///d:/Projects/TerraByte/src/lib/services/quote-action-handler.ts#L393-L445) | `M1-HIGH-02` | Cleanly invokes `respond_to_quote` RPC (`0` TSC/ESLint errors; *runtime depends on Section `8g` RPC*). |

### 4.2 Incorrect / Regressing Changes (Confirmed Defects)

1. **`#47:4150` `start_repair_work()`:** `SET parts_hold = FALSE` on `jsonb` column → crashes deterministically with `42804` (`TEST-15-01A` failed at `L444`).
2. **`#47:4708, L4790` `request_repair_cancellation()` & `reject_repair_cancellation()`:** References nonexistent column `cancellation_notes` (actual: `cancellation_note` → `42703`); `reject_repair_cancellation` ignores `cancellation_previous_status`, leaves `cancellation_requested_*` dirty, and omits `cancellation_admin_response`.
3. **`#47:4880–4896` `update_repair_diagnosis()`:** Updates `7` nonexistent `repair_requests` columns (`system_category`, `possible_issue`, `severity`, `advice`, `parts_category`, `required_skill`, `technician_notes` → `42703`) and writes `diagnosisFindings` instead of `findings`.
4. **`#47:5508–5511` `reset_demo_data()`:** Unconditional `OR (recipient_user_id IS NULL AND recipient_role = 'admin' AND link_target = '/admin' ...)` destroys pending non-demo farmer hour-correction notifications.
5. **`src/integrations/supabase/types.ts#L2247`:** `p_parts_category?: string | null` causes `TS2322` in `repair-notes.ts#L314`.
6. **`src/lib/services/repair-notes.ts#L308–329`:** Calls broken `update_repair_diagnosis`, fails `tsc` (`TS2322`), still performs client `repair_timeline.insert` at `L329`.
7. **`src/lib/services/quotes.ts#L682, L932, L1537` + `L642–810, L973–1085`:** `TS2304: photoUrl` at `L1537`; checks `rpcData.id` instead of `rpcData.quote_id`, silently falling back to dead direct `quotes` updates/deletes (`42501`); `10` `no-explicit-any` errors.
8. **`src/lib/services/parts-desk.ts#L435–452, L665, L885, L1283`:** Undeclared `request` (`15` TS errors), `18` `no-explicit-any` errors, retains direct `repair_requests` updates (`42501`).
9. **`tests/phase-15-hours-and-rls.test.mjs#L1289–1435`:** Missing `describe` import (`ReferenceError`), nonexistent helpers/tables/args, out-of-scope `repairId`, missing `NOT NULL` columns, wrong notification-wipe assertion, `36` Prettier errors.
*(Cleared false-positive from static verification: `5a. create_quote_atomic` at `#47:3009–3022` DOES declare `item_count` and `labour_amt` in `v_existing_quote`, and `$$` quoting + `record_load_test_signoff` return type were fixed before stop — both remain runtime-unverified.)*

### 4.3 Incomplete / Runtime-Unverified Changes

1. **`M1-CRIT-01` (`$tb_owner_norm$` `#47:562–609, L5665–5712`):** Omits `'f'` foreign tables & `app_security` tables checked in test `L1296–1297`; swallows errors silently (`NULL`); tested **only** via `supabase_admin` on manually patched container `54434`; **zero** verification against genuine Supabase PG17 (`54422` / `supabase db reset`), clean `postgres`, `#46 -> #47` upgrade, or the `15` failing + `phase-14-m3-live-db.test.mjs` infinite-hang legacy tests.
2. **`M1-HIGH-01` (`#47:5141–5281`):** Facility owner anonymization & `guard_facility_drop_off_approval()` implemented in SQL (`L5320` hard-delete branch should add `AND role <> 'OWNER'` defensively), **broken test / unverified**.
3. **`M1-HIGH-02` (`service_role` lockdown & `repair-requests.ts`):** Section `8g` revokes `service_role` `UPDATE`/`DELETE` on `repair_requests` and `quotes` and enforces trigger blocks (`guard_repair_requests_lifecycle`/`guard_quotes_mutation`); impact on existing `25` legacy tests using `service_role` fixtures (e.g. `phase-13-db-invariants`, `phase-14-m5-dispatch`) is **unassessed**. `repair-requests.ts` is statically clean *(pre-existing `L422` excluded)* but **100% runtime-unverified** and hard-coupled to broken RPCs (`start_repair_work`, `request/reject_repair_cancellation`).
4. **`M1-MED-01` (`decline_repair_request` `#47:2589–2602` + `service_role` grants):** SQL complete by inspection (noting the `4` core hour RPCs remain `authenticated`-only); admin-decline assertion omitted from test; runtime unverified.
5. **`M1-MED-03` (`delete_user_account` `#47:5297–5312`):** SQL equipment-scoped delete & `SET NULL` complete by inspection; broken test & unverified.
6. **`M1-LOW-01` remaining scope:** `.catch(() => [])` persists (`18` occurrences across `7` files); hardcoded English UI/toasts remain across M1 routes (`farmer/equipment/{index,$id}.tsx`, `hour-governance-panel.tsx`, `technician/job/$id.tsx`, `farmer/index.tsx`).

### 4.4 Not Started

- **`M1-MED-04`:** [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md) and [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md) remain completely unedited with all `6` original inaccuracies.

---

## 5. Independent Recoverability Proof (`step 4765` Original M1 Boundary)

**Finding: Original M1 (`step 4765`) IS 100% independently recoverable without losing any unrelated Phase 15 work.**

### Proof of Non-Overlap & Exact Reconstruction

1. **Stage 1 (`5` historical migrations):** Edited strictly at `step 2581` (**zero** M1 or remediation overlap).
2. **Stage 2 evidence & reports (`scratch/phase-15/` + 7 audit/planning docs) & `.planning/*` (`7 M`):** Untouched by Epoch E6 (**zero** remediation overlap; `.planning/*` only need post-remediation status sync later).
3. **Pure Original M1 (`5 M` + `2 ??`):** `equipment.ts`, `notifications.ts`, `tb-store.ts`, `admin/index.tsx`, `farmer/equipment/index.tsx`, `src/lib/i18n/phase15.ts`, `tests/phase-15-auth-registration-regression.test.mjs` — **zero** Epoch E6 edits exist in any of these files.
4. **Pure Remediation (`6 M` + `1 D` + `3 ??`):** Cleanly reversible (note `D src/lib/i18n/index.tsx` pre-E6 content is `HEAD:src/lib/i18n/index.tsx` plus the verified `+12/-1` `step 4317` edit recorded verbatim in `transcript_full.jsonl` and equivalent to what is preserved in `context.ts`/`provider.tsx`).
5. **All `8` Mixed Files Have Deterministic Pre-Remediation State (`step 4765`):**
   - `20261110000000_phase15_m1_hours_lifecycle_auth.sql` (`3,043` L) is preserved verbatim across `steps 3640, 4027, 4038, 4616` in `transcript_full.jsonl` AND can also be cross-checked structurally by removing E6 Sections `3b`, `8g`, `10` and `E6` hunks in `8a–8f`/`9`.
   - `types.ts`, `repair-notes.ts`, `repair-requests.ts`, `hour-governance-panel.tsx`, `farmer/equipment/$id.tsx`, `technician/job/$id.tsx`, and `tests/phase-15-hours-and-rls.test.mjs` (`1,086` L) all have complete `write_file`/`edit_file` histories in `steps 4280–4638` of `transcript_full.jsonl` prior to `step 5591`.

> [!WARNING]
> **Critical Architectural Caveat:** Recovering pure `step 4765` Original M1 removes **all E6 regressions and broken half-edits**, restoring the exact `443/443` `supabase_admin` pre-review state — **which STILL carries the original `BLOCKED` findings (`M1-CRIT-01` through `M1-LOW-01`)** documented in [`PHASE15_M1_INDEPENDENT_REVIEW.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_INDEPENDENT_REVIEW.md). Therefore, recovery is the **clean reset foundation** before executing structured, incremental remediation — NOT a sign-off state by itself.

---

## 6. Proposed File-by-File Recovery Strategy (Plan Only — Do Not Execute Yet)

### Two Recovery Options for Project Owner Selection

| Option | Summary | Pros | Cons |
| :--- | :--- | :--- | :--- |
| **Option R1 (Recommended): Quarantine + Surgical Rollback Keeping Verified Standalone Hygiene Fixes** | Quarantine full interrupted state (**§8**); revert **all** broken/entangled remediation files (`#47`, `types.ts`, `repair-notes.ts`, `repair-requests.ts`, `quotes.ts`, `parts-desk.ts`, `quote-action-handler.ts`, `assess-visual-defect.ts`, `tests/phase-15-hours-and-rls.test.mjs`) to deterministic `step 4765`; **selectively keep** only the `5` standalone, static-clean hygiene improvements (`seed.sql`, `service-history.ts`, `i18n` split, `Promise.allSettled` in 2 UI files, `<VisualDefectDiagnosticViewer>` hide); then run disciplined sequential remediation (`M1-CRIT-01` → `M1-HIGH-01` → `M1-MED-01/02/03` → debugged `M1-HIGH-02` → `M1-MED-04`/`M1-LOW-01`). | Eliminates every broken E6 file (`0` new `tsc` errors, `0` broken SQL RPCs, `0` broken Section `8g` coupling) without redoing `seed.sql`, `service-history.ts`, `i18n` split, or `Promise.allSettled`. | Slightly higher care needed during selective rollback vs blind revert (`git diff` verify after rollback). |
| **Option R2: Quarantine + Strict Pure `step 4765` Reset** | Quarantine full interrupted state (**§8**); revert **100%** of Epoch E6 edits across all files (`#47`, `seed.sql`, `i18n`, services, UI routes, tests) back to `step 4765` while keeping Stage 1 (`5` migrations), `.planning/*`, Stage 2 `scratch/`, and reports. | Simplest clean audit boundary (`1:1` reproduction of pre-review M1 baseline `443/443`). | Discards clean fixes (`seed.sql`, `service-history.ts`, `i18n` split, `Promise.allSettled`, viewer hide) that must be re-applied during remediation. |

### Complete File-by-File Recovery Action Matrix

*(Stage 1 `5 M`, Pure Orig M1 `5 M + 2 ??`, and Docs/Reports `7 M + 8 ??` are **KEEP AS-IS** in both Option R1 and Option R2.)*

| Group & File | Option R1 Action | Option R2 Action | Exact Restoration / Verification Note |
| :--- | :--- | :--- | :--- |
| **Stage 1 (`5 M`):** `#01, #10, #21, #26, #33` migrations | **KEEP** | **KEEP** | Clean-install compatibility fixes (`step 2581`). Never revert to `HEAD`. |
| **Planning (`7 M`):** `.planning/*` | **KEEP** | **KEEP** | Pre-review M1 state; synchronize `STATE.md` / `DECISIONS.md` / `ROADMAP.md` after remediation passes. |
| **Audit / Plan Docs (`8 ??`):** `docs/audits/phase-15/*` | **KEEP** | **KEEP** | Preserve audit trail; update `M1_IMPLEMENTATION_REPORT.md` & `MANUAL_TESTING_CHECKLIST.md` only in `M1-MED-04`. |
| **Pure Orig M1 (`5 M + 2 ??`):** `equipment.ts`, `notifications.ts`, `tb-store.ts`, `admin/index.tsx`, `farmer/equipment/index.tsx`, `i18n/phase15.ts`, `auth-registration-regression.test.mjs` | **KEEP** | **KEEP** | Zero remediation edits; verified Original M1 surface. |
| **Migration `#47`:** `20261110000000_phase15_m1_hours_lifecycle_auth.sql` | **RESTORE TO `step 4765`** (`3,043` L) | **RESTORE TO `step 4765`** (`3,043` L) | Removes broken Sections `3b`, `8g`, `10`, broken `reset_demo_data` `/admin` wipe, and unverified `service_role` lockouts cleanly before clean re-remediation. |
| `src/integrations/supabase/types.ts` | **RESTORE TO `step 4765`** (`step 4280`) | **RESTORE TO `step 4765`** (`step 4280`) | Drops Section `8g` RPC types (`L2162–2271`, incl. `TS2322` `p_parts_category`), keeping Orig M1 types. |
| `src/lib/services/quotes.ts` | **REVERT TO `HEAD`** | **REVERT TO `HEAD`** | Eliminates `TS2304: photoUrl`, `rpcData.id` mismatch, and partial RPC fallback mix. |
| `src/lib/services/parts-desk.ts` | **REVERT TO `HEAD`** | **REVERT TO `HEAD`** | Eliminates `15` TS errors (`request` undeclared), `18` `no-explicit-any` errors, and partial RPC mix. |
| `src/lib/services/quote-action-handler.ts` | **REVERT TO `HEAD`** | **REVERT TO `HEAD`** | Re-coupled cleanly only once Section `8g` `respond_to_quote` is verified. |
| `src/routes/api/assess-visual-defect.ts` | **REVERT TO `HEAD`** | **REVERT TO `HEAD`** | Trivial 3-line re-application when hardened `claim_repair_visual_diagnostic` returns cleanly. |
| `src/lib/services/repair-notes.ts` | **RESTORE TO `step 4765`** | **RESTORE TO `step 4765`** | Removes broken `update_repair_diagnosis` call & `TS2322`, preserving Orig M1 `'REQUESTED'` guard. |
| `src/lib/services/repair-requests.ts` | **RESTORE TO `step 4765`** | **RESTORE TO `step 4765`** | Removes runtime-unverified Section `8g` callers coupled to broken SQL RPCs while preserving Orig M1 RPC callers (`complete_repair`, `decline_repair_request`, `submit_workshop_dropoff_repair`, etc.). |
| `tests/phase-15-hours-and-rls.test.mjs` | **RESTORE TO `step 4765`** (`1,086` L) | **RESTORE TO `step 4765`** (`1,086` L) | Drops crashing `L1289–1435` block & `start_repair_work` edits; restores passing pre-review suite baseline. |
| `supabase/seed.sql` | **KEEP** | **REVERT TO `HEAD`** | Fixes `e2`/`e3` & `L532` conflict target (`M1-MED-02`). |
| `src/lib/services/service-history.ts` | **KEEP** | **REVERT TO `HEAD`** | Clean dead-code removal (`M1-LOW-01`, `0` callers). |
| `src/lib/i18n/` (`-index.tsx`, `+context.ts`, `+provider.tsx`, `+index.ts`) | **KEEP** *(verify `npm run build` / consider dropping `\| string` param loosening if strict)* | **RESTORE `index.tsx` TO `step 4317`, REMOVE 3 NEW FILES** | Clears `react-refresh` warning & keeps `PHASE15_DICTIONARIES` (`M1-LOW-01`). |
| `src/components/admin/hour-governance-panel.tsx` | **KEEP** | **RESTORE TO `step 4765`** | `Promise.allSettled` improvement verified `0` ESLint/TSC errors. |
| `src/routes/farmer/equipment/$id.tsx` | **KEEP** | **RESTORE TO `step 4765`** | `Promise.allSettled` improvement verified `0` ESLint/TSC errors. |
| `src/routes/technician/job/$id.tsx` | **KEEP** | **RESTORE TO `step 4765`** | Hides `<VisualDefectDiagnosticViewer>` in `'REQUESTED'` & `'CANCELLATION_REQUESTED'`. |

### Execution Order & Baseline Gate **When Authorized Later**

1. **Quarantine First (§8):** Create verified offline archive + binary diff patch in `scratch/phase-15/quarantine-remediation-20261110/`.
2. **Apply File-by-File Recovery (R1 or R2):** Reconstruct pure `step 4765` files from `transcript_full.jsonl` & `git checkout HEAD -- <pure-E6-files>`.
3. **Verify Baseline Restoration Gate Before Any New Remediation Edits:**
   - `npx tsc --noEmit` returns **zero** Phase-15-introduced errors (`<= 215` baseline pre-existing errors, zero in M1/remediation files).
   - Targeted `npx eslint` on all Phase 15 service/UI/test files passes (or matches pre-review counts cleanly without `no-explicit-any` additions).
   - `npm run build` / `vite build` succeeds cleanly (specifically verifying `i18n` split if Option R1 chosen).
   - Replay `#01..#47` on a fresh local Supabase stack (`supabase_admin`-owned `#01..#46` on disposable clone of clean PG17 or fresh container) and confirm `tests/phase-15-hours-and-rls.test.mjs` + `tests/phase-15-auth-registration-regression.test.mjs` reproduce baseline behavior.
4. **Structured Re-Remediation (Only After Baseline Gate Passes):**
   - **Step A (`M1-CRIT-01`):** Fix ownership (`'r','p','S','v','m','f'` + `public` & `app_security` relations/routines without silent swallowing), verify on **all 3 topologies**: (i) `supabase_admin`-owned `#01..#47`, (ii) clean `postgres`-owned `#01..#47`, and (iii) `#01..#46 -> #47` upgrade, then **re-run all `27` test suites** confirming the `15` legacy failures & `phase-14-m3-live-db.test.mjs` hang are 100% eliminated.
   - **Step B (`M1-HIGH-01`, `M1-MED-01`, `M1-MED-02`, `M1-MED-03`):** Land targeted SQL fixes (fixing `reset_demo_data()` `/admin` scope carefully with NO broad `link_target = '/admin'` delete!) + **accurate, passing** tests using real schema tables (`repair_facilities`, `facility_memberships`, 0-arg `delete_user_account()`).
   - **Step C (`M1-HIGH-02` Properly Designed & Tested):** Audit `service_role` impact across legacy tests first; fix every SQL schema column (`parts_hold = NULL`, `cancellation_note` + state restore, `assessment` JSONB fields + `findings`), fix `quote_id` contract & remove dead fallback branches in `quotes.ts` / `parts-desk.ts` / `repair-notes.ts`, and verify every client route + service test live.
   - **Step D (`M1-LOW-01` & `M1-MED-04`):** Finish `.catch(() => [])` cleanup + `t(...)` keys across M1 routes, and update [`PHASE15_M1_IMPLEMENTATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_IMPLEMENTATION_REPORT.md), [`PHASE15_M1_MANUAL_TESTING_CHECKLIST.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_M1_MANUAL_TESTING_CHECKLIST.md), and `.planning/*`.

---

## 7. Preservation Inventory: Untracked, Ignored, `scratch/`, Container & Log Assets

### 7.1 `scratch/phase-15/` Asset Disposition

| Path (`scratch/phase-15/...`) | Size / Timestamp | Origin Epoch | Must Preserve? | Purpose & Disposition |
| :--- | :---: | :---: | :---: | :--- |
| `clean-baseline-verify/` (`46` migrations + `config.toml`) | `2026-11-09 14:52` | E2 (Stage 2) | **YES — MUST PRESERVE** | Isolated disposable Stage 2 verification workspace backing [`PHASE15_CLEAN_INSTALL_VERIFICATION_REPORT.md`](file:///d:/Projects/TerraByte/docs/audits/phase-15/PHASE15_CLEAN_INSTALL_VERIFICATION_REPORT.md). |
| `mandatory-security-poc.sql` | `84,459` B (`15:45`) | E2 (Stage 2) | **YES — MUST PRESERVE** | Stage 2 Mandatory Security PoC SQL test harness. |
| `run-mandatory-security-poc.mjs` | `46,450` B (`15:45`) | E2 (Stage 2) | **YES — MUST PRESERVE** | Stage 2 Mandatory Security PoC runner. |
| `stage2-parity-audit.mjs` & `stage2-parity-audit.json` | `19,636` / `29,398` B (`15:35`) | E2 (Stage 2) | **YES — MUST PRESERVE** | Clean PG17 vs `54332` schema/trigger/policy/function parity proof. |
| `apply_section_8g.mjs` | `90,662` B (`2026-11-10 01:01`) | E6 (Rem.) | **ARCHIVE IN QUARANTINE** | Continuation script that generated & injected Section `8g` via `String.replace()` (`$$` corruption vector). Archive in quarantine; do not re-run. |
| `supabase_base_schemas.sql` | `422,082` B (`22:48`) | E6 (Rem.) | **ARCHIVE / DISPOSABLE LATER** | Raw-PG workaround DDL dump used only on container `54434`; not equivalent to Supabase CLI stack. |
| `fix-quotes.mjs`, `test-replay.mjs`, `list-tables.mjs` | `2,278` / `2,793` / `341` B | E6 (Rem.) | **ARCHIVE IN QUARANTINE** | Ad-hoc `54434` workaround/replay helpers. Keep in quarantine only for audit traceability. |

### 7.2 Other Untracked / Ignored Files, Containers & External Logs

- **Historical Scratch Folders (`scratch/phase-11/`, `12`, `14`, `a1`, `visual-audit`, `step5b10_drill_execution.log`, `300+` root `scratch/` files):** Created `2026-11-03`–`08`; unrelated to Phase 15 recovery. **Preserve untouched.**
- **`supabase/.temp/` (`project-ref = hwdrypkvszwrcraujctw`, `linked-project.json`, `remote_migrations.json`):** Contains CLI project metadata (`2026-10-02`/`11-04`). **Preserve untouched**; **NEVER** run `--linked` / `db push`.
- **`.env`, `.env.development`, `.env.staging`, `.env.production`:** Local environment configs. **Preserve untouched.**
- **Docker Containers (`docker ps -a` verified):**
  - `terrabyte_phase14_m1_test` (`127.0.0.1:54332`, `Exited (255)`): Pre-Phase-15 Phase 14 database. **MUST PRESERVE UNTOUCHED.**
  - `supabase_*_ubqgvhcfmrvnmrbllcom` (`54421` API / `54422` DB, `Up (healthy)`): Stage 2 clean 46-migration Supabase PG17 baseline. **MUST PRESERVE UNTOUCHED** (use a disposable clone or fresh temporary DB for M1 remediation tests so clean Stage 2 baseline evidence remains intact, or rebuild from `clean-baseline-verify/` only if needed).
  - `terrabyte_phase15_remediation_test` (`127.0.0.1:54434`, `Exited (255)`): Non-standard container with manually altered `auth.users` & `storage` policies. **Preserve untouched until Project Owner approves post-quarantine cleanup**, after which it should be replaced by a genuine Supabase CLI container (`54422`-class) rather than reused as a passing gate.
- **Conversation Transcript (`transcript_full.jsonl`):** Located outside the repo under `<appDataDir>/brain/5b859ae4-85e4-4ca4-9504-e40da2ad9b64/.system_generated/logs/transcript_full.jsonl`. **Must remain untouched** until recovery & extraction are completely verified because it holds the exact `step 4765` file revisions of `#47`, `repair-requests.ts`, `repair-notes.ts`, `types.ts`, `i18n/index.tsx` (E4 copy), and `tests/phase-15-hours-and-rls.test.mjs`.

---

## 8. Safest Method to Preserve the Interrupted State Before Recovery

> [!IMPORTANT]
> **Lovable & History-Safety Rule ([`AGENTS.md`](file:///d:/Projects/TerraByte/AGENTS.md)):** Branch `phase-15` syncing with `origin` / Lovable must **NOT** receive experimental/broken commits, amended commits, force pushes, or rewrites. Preserving the interrupted state via an **offline filesystem quarantine archive + patch inside gitignored `scratch/phase-15/`** (optionally paired with a disposable **unpushed local-only branch via temporary `git worktree`**) guarantees **zero impact** on `phase-15` @ `034c377`, `origin`, and Lovable.

### Recommended Pre-Recovery Quarantine Protocol *(Do Not Run Until Authorized)*

1. **Create a Gitignored Quarantine Directory** (compliant with [`AGENTS.md`](file:///d:/Projects/TerraByte/AGENTS.md) Root Directory Invariant):
   - Target path: `scratch/phase-15/quarantine-interrupted-20261110/` *(plus optional copy outside repo if local disk isolation desired)*.
2. **Capture Tracked Working-Tree Diff & Index State Read-Only:**
   ```powershell
   $q = "scratch/phase-15/quarantine-interrupted-20261110"
   New-Item -ItemType Directory -Force $q | Out-Null
   git status --short --ignored > "$q/git-status-snapshot.txt"
   git diff --binary 034c3778fefba25164ee73c19572b6906851c969 > "$q/tracked-changes-vs-034c377.patch"
   ```
3. **Archive Every Modified, Deleted-List & Untracked Non-Ignored File Verbatim (`tar` / `Compress-Archive`):**
   - Export all `M` (`28`) and `??` (`16`) files retaining relative directory structure into `$q/working-tree-files.zip` (or mirrored directory `$q/files/`), plus copy the `5` E6 `scratch/phase-15/` remediation scripts (`apply_section_8g.mjs`, `fix-quotes.mjs`, `test-replay.mjs`, `list-tables.mjs`, `supabase_base_schemas.sql`) and record SHA-256 checksums (`Get-FileHash`) into `$q/manifest.sha256.txt`.
   - **Why avoid `git stash` as the sole backup?** `git stash` can be accidentally dropped (`stash clear`), complicates branch hygiene across deletions (`D src/lib/i18n/index.tsx`), and leaves ignored `scratch/phase-15/` scripts uncaptured. A filesystem archive + `--binary` patch is immutable, inspectable, and completely independent of Git reflog GC.
4. **Optional Belt-and-Suspenders Git Object Snapshot (Zero Impact on `phase-15` or Lovable):**
   - If a native Git commit snapshot is desired for `git diff` browsing during re-remediation, create an isolated **temporary linked worktree** on a **strictly local, unpushed branch** `quarantine/phase15-m1-remediation-interrupted` rooted at `034c377`, copy the archived working tree there, commit it in that side worktree only, verify `git rev-parse phase-15` equals `034c3778fefba25164ee73c19572b6906851c969`, and remove the temporary worktree directory (leaving the local branch ref unpushed and **never** pushing it to `origin`).

---

## 9. Next Step — Awaiting Project Owner Authorization

All recovery planning checks are complete and **zero project files were modified** outside creating this report. Implementation, recovery, database operations, and Git mutations remain **HALTED** pending explicit Project Owner decision on:

1. Approving **Pre-Recovery Quarantine (§8)** execution.
2. Selecting **Option R1** (recommended surgical rollback retaining static-clean `seed.sql`, `service-history.ts`, `i18n` split, `Promise.allSettled`, and diagnostic viewer hide) vs. **Option R2** (strict revert of all remediation edits back to `step 4765`).
3. Confirming whether post-recovery **M1-HIGH-02** (`service_role` lockdown + remaining direct-write client routes) should be completed in full within M1 remediation (with legacy test compatibility verified) or tightly scoped to pre-acceptance lock enforcement + lifecycle RPC wiring per `PHASE15_M1_INDEPENDENT_REVIEW.md`.
