# TerraByte Phase 16 — Implementation Plan (Revision R1)

**Plan ID:** `PHASE16_IMPLEMENTATION_PLAN` (Revision R1)  
**Target Phase:** Phase 16 — **Complete UI/UX Redesign, Interactive Polish & Responsive Localisation**  
**Baseline Commit / Branch:** `origin/phase-15` @ `30da305` (`54` migrations `#01..#54`, `33` RLS-protected public tables, Staging `ubqgvhcfmrvnmrbllcom` synced, `518 / 518` tests passing across `32` `.test.mjs` suites)  
**Target Branch Recommendation:** Branch `phase-16` cleanly off `phase-15` (`30da305`) once approved — **never** rewrite published Lovable-connected Git history.  
**Authoritative Spec Sources:** [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), [`.planning/STATE.md`](../../../.planning/STATE.md), [`.planning/TRD.md`](../../../.planning/TRD.md), [`.planning/DECISIONS.md`](../../../.planning/DECISIONS.md) (`ADR-001`–`ADR-010`), [`.planning/PROJECT.md`](../../../.planning/PROJECT.md), [`.planning/TESTING.md`](../../../.planning/TESTING.md)  
**Status:** **DRAFT FOR PROJECT OWNER APPROVAL (`P16-D1`–`P16-D4` Open Decisions Pending Sign-Off)**

> [!IMPORTANT]
> **Strict Phase 16 Boundaries & Carried-Forward Governance Locks:**
> 1. **Zero Backend Feature Sprawl / Zero Migration `#55`:** Phase 16 is strictly a frontend UI/UX redesign, component modularization, responsive polish, and public homepage localisation phase. **Do NOT** author migration `#55` or modify migrations `#01`–`#54` (`#47`–`#54` remain byte-for-byte immutable).
> 2. **Production Isolation (`hwdrypkvszwrcraujctw`):** Production remains 100% air-gapped and untouched through Phase 16. Production cutover belongs exclusively to **Phase 17**.
> 3. **`ADR-010` Inactive Catalog Lock:** `preventive_maintenance_rules`, `vidarbha_crop_advisories`, `preventive_service_packages`, and `checklist_templates` remain at **`0` active rows** (`is_active = false`) unless primary OEM/ICAR manuals and Nagpur agronomy sources are explicitly archived and approved. All Phase 16 farmer/tech surfaces must render clean, encouraging localized empty states rather than fabricated or hardcoded sample rules/packages.
> 4. **Security & Workflow Invariants Preserved 100%:** Preserve `#03 pg_default_acl` revocations, `excluded19Tables` ownership, `OWNER TO postgres` + `SET search_path = ''`, `#36` pre-acceptance `'REQUESTED'` lock, `B3` canonical lock order, `is_immobile` Doorstep lock, zero-Haversine OSRM rule + `RURAL_TRAFFIC_DISCLAIMER`, fail-closed Gemini consent & fail-open submission, `M5` internal note quarantine (`is_internal`), and IndexedDB `v2` profile-partitioned purge hooks (`signOut`, `resetDemoData`, `deleteUserAccount`, profile switch).

---

## 1. Executive Summary & Phase 16 Scope Boundary

### 1.1 Objectives (Grounded in `.planning/ROADMAP.md`)
Phase 16 transforms TerraByte's organically grown Phase 1–15 screens into a cohesive, daylight-readable, mobile-first agricultural service operating system across Maharashtra's Vidarbha region, covering all verified Staging surfaces (`/` & Auth, Farmer Portal, Technician Workbench, and Service Centre / Admin Operations) without regressing any security, database, or offline invariant:

1. **Navigation & Information Architecture Simplification:** Replace ad-hoc page-level links inside [`src/components/tb.tsx`](../../../src/components/tb.tsx) `Shell` with clean, role-scoped persistent navigation (Farmer, Technician, Admin/Service Centre) and consistent contextual breadcrumbs/back navigation across desktop and `320px`+ mobile viewports.
2. **Design System & Daylight Field Ergonomics:** Standardize Tailwind v4 OKLCH tokens ([`src/styles.css`](../../../src/styles.css)), Shadcn/Radix UI primitives ([`src/components/ui/button.tsx`](../../../src/components/ui/button.tsx), cards, dialogs, sheets, tables), WCAG 2.1 AA contrast, and minimum **`44px x 44px`** touch targets for outdoor field use with wet/gloved hands.
3. **Two-Stage Public Homepage (`/`) Redesign & EN/HI/MR Localisation:**
   - **Stage 1:** Redesign [`src/routes/index.tsx`](../../../src/routes/index.tsx) visual hierarchy, Vidarbha agrarian value proposition, clear 3-persona entry cards (`Farmer`, `Technician`, `Service Centre`), clean demo evaluation access, and `PrototypeStatusCard` update/disposition (`P16-D2`).
   - **Stage 2:** Localize `/` cleanly across **English (`en`), Hindi (`hi`), and Marathi (`mr`)** via [`FarmerLanguageSelector`](../../../src/components/farmer-language-selector.tsx) + automated `TEST-16-06` dictionary key parity & Devanagari checks *(while Technician & Admin portals remain strictly English per `ADR-006` / `D9`)*.
4. **Monolith Decomposition & Portal UI Polish:** Break down multi-thousand-line route files (`technician/job/$id.tsx` at `3,011` lines, `admin/repair/$id.tsx` at `2,332` lines, `farmer/repair/$id.tsx` at `1,835` lines, `admin/parts-desk.tsx` at `1,632` lines) into crisp, maintainable domain components with contextual skeletons, empty states, error retry states, and `320px–1440px` overflow immunity under 20%–40% Devanagari text expansion.

### 1.2 Explicit Non-Goals
- **No PostgreSQL DDL/RPC Changes:** No new tables, columns, RPCs, or migrations (`#55` excluded).
- **No Production Cutover / No Catalog Seeding:** Production `hwdrypkvszwrcraujctw` untouched; M2/M3/M4 catalogs remain unseeded (`0` active rows per `ADR-010`).
- **No Post-Hackathon Features:** No online payment gateway (UPI/Razorpay), WhatsApp/SMS bots, tractor CAN telemetry, towing dispatch, or multi-depot FPO networks.
- **No Technician/Admin Translation:** Technician Workbench and Service Centre / Admin portals stay English-only (`ADR-006` / `D9`).

---

## 2. Current UI / Architecture Audit & Target Design System Specification

### 2.1 Verified Route & Component Inventory

#### Route Surface Audit (`26` UI/Layout `.tsx` Routes + `4` Server Endpoints)
| Portal / Group | Routes & Exact Line Count | Observed Phase 16 UX & Structural Priorities |
|---|---|---|
| **Root & Auth** | [`__root.tsx`](../../../src/routes/__root.tsx) (`153`), [`index.tsx`](../../../src/routes/index.tsx) (`556`), [`login.tsx`](../../../src/routes/login.tsx) (`251`), [`register/farmer.tsx`](../../../src/routes/register/farmer.tsx) (`164`), [`register/technician.tsx`](../../../src/routes/register/technician.tsx) (`165`), [`forgot-password.tsx`](../../../src/routes/forgot-password.tsx) (`157`), [`auth/confirm.tsx`](../../../src/routes/auth/confirm.tsx) (`234`), [`auth/reset-password.tsx`](../../../src/routes/auth/reset-password.tsx) (`396`), [`profile.tsx`](../../../src/routes/profile.tsx) (`952`) | Unify auth forms (`36px`->`44px` controls); two-stage redesign + EN/HI/MR localization of `/`; replace/retire stale `PrototypeStatusCard` (`__root.tsx:148`, showing `"~60% Prototype Complete"` & outdated *"Still under development"* items); declutter `profile.tsx` (`952` lines: account security, language preference, deletion flow). |
| **Farmer Portal (`en \| hi \| mr`)** | [`farmer.tsx`](../../../src/routes/farmer.tsx) (`11`), [`farmer/index.tsx`](../../../src/routes/farmer/index.tsx) (`298`), [`farmer/report-breakdown.tsx`](../../../src/routes/farmer/report-breakdown.tsx) (`1,107`), [`farmer/equipment/index.tsx`](../../../src/routes/farmer/equipment/index.tsx) (`372`), [`farmer/equipment/$id.tsx`](../../../src/routes/farmer/equipment/$id.tsx) (`1,172`), [`farmer/repair/$id.tsx`](../../../src/routes/farmer/repair/$id.tsx) (`1,835`) | Add persistent bottom/header Farmer nav (*Dashboard*, *Machines*, *Report Breakdown*, *Profile*); streamline `report-breakdown.tsx` multi-step mobile wizard (machine -> mobility lock -> photo consent -> coarse/GPS location -> workshop/tech); split `farmer/repair/$id.tsx` (`1,835` lines) & `equipment/$id.tsx` (`1,172` lines) cleanly; harden `320px–375px` Devanagari wrapping. |
| **Technician Workbench (`en`)** | [`technician.tsx`](../../../src/routes/technician.tsx) (`16`), [`technician/pending.tsx`](../../../src/routes/technician/pending.tsx) (`44`), [`technician/index.tsx`](../../../src/routes/technician/index.tsx) (`900`), [`technician/job/$id.tsx`](../../../src/routes/technician/job/$id.tsx) (`3,011`) | Decompose `technician/job/$id.tsx` (`3,011` lines) into modular cards/tabs (*Overview & OSRM*, *AI Diagnostics*, *Checklist & Notes*, *Quote & Parts*, *Load Test & Handover*); elevate `<SyncOutboxDrawer />` status & conflict recovery cues (`M5`); keep offline scope strictly `UPSERT_CHECKLIST_ITEM` + `ADD_REPAIR_NOTE` (`D7`/`D8`/`#36`). |
| **Admin / Service Centre (`en`)** | [`admin.tsx`](../../../src/routes/admin.tsx) (`11`), [`service-centre.tsx`](../../../src/routes/service-centre.tsx) (`6` -> `/admin`), [`admin/index.tsx`](../../../src/routes/admin/index.tsx) (`742`), [`admin/facilities.tsx`](../../../src/routes/admin/facilities.tsx) (`393`), [`admin/technicians.tsx`](../../../src/routes/admin/technicians.tsx) (`1,046`), [`admin/parts-desk.tsx`](../../../src/routes/admin/parts-desk.tsx) (`1,632`), [`admin/repair/$id.tsx`](../../../src/routes/admin/repair/$id.tsx) (`2,332`) | Add dedicated Admin top nav tabs (*Operations*, *Parts Desk*, *Workshops*, *Technicians*); convert wide desktop tables in `parts-desk.tsx` (`1,632` lines), `facilities.tsx`, and `technicians.tsx` (`1,046` lines) to responsive cards below `md`; extract modular subcomponents from `admin/repair/$id.tsx` (`2,332` lines) & `parts-desk.tsx`. |

#### Custom Component Suite (`34` Files) & UI Primitive Findings
- **Largest Monoliths (`src/components/`):** `tb.tsx` (`1,099` lines — mixing `Shell`, notifications, demo reset modal, `StatusPill`, 7-step `Stepper`, `CallButton`, `Card`, `Label`, `btn`, `input`, `ContextualBack`), `parts-pickup-card.tsx` (`896`), `facilities/workshop-operations-desk.tsx` (`772`), `workshop/ManageWorkshopDialog.tsx` (`746`), `diagnostics/visual-defect-diagnostic-viewer.tsx` (`592`), `diagnostics/defect-annotation-canvas.tsx` (`509`), `checklists/technician-checklist-panel.tsx` (`490`), `handover/technician-handover-card.tsx` (`485`).
- **Primitive Tap-Target Audit (Measured `< 44px`):**
  - [`src/components/ui/button.tsx`](../../../src/components/ui/button.tsx#L21-L25): `default` (`h-9` = `36px`), `sm` (`h-8` = `32px`), `lg` (`h-10` = `40px`), `icon` (`h-9 w-9` = `36x36px`). **Must upgrade** to meet `>= 44px` minimum interactive touch targets (`h-11` / `min-h-[44px]`, with compact desktop-only `dense` variant only where explicitly justified or `44px` hit-area padding).
  - [`src/components/farmer-language-selector.tsx`](../../../src/components/farmer-language-selector.tsx#L38): `min-h-[30px] min-w-[34px]` (`< 44px`) — upgrade hit area to `>= 44px x 44px` while preserving compact `EN | हिं | म` segmented pill aesthetic (zero globe icon per Phase 12 invariant).
  - [`src/routes/index.tsx`](../../../src/routes/index.tsx#L170-L314): Header CTA links (`h-9` = `36px`) and quick-demo buttons (`h-10` = `40px` on mobile) — normalize to `min-h-[44px]`.
  - [`src/components/tb.tsx`](../../../src/components/tb.tsx#L1087-L1097): `ContextualBack` (`h-10` = `40px`) — raise to `min-h-[44px]`.

### 2.2 Target Design System & Typography Specification
1. **Color & Surface Tokens ([`src/styles.css`](../../../src/styles.css)):**
   - Retain Tailwind v4 `@theme inline` + OKLCH palette (`--primary` forest green `oklch(0.42 0.09 150)`, `--accent` warm amber `oklch(0.8 0.15 78)`, `--soil` dark warm earth `oklch(0.24 0.035 60)`, warm canvas `--background: oklch(0.975 0.012 85)`).
   - Remove unused/incomplete `.dark` custom variant mismatches (e.g., `dark:text-amber-400` in `tb.tsx` without `.dark` CSS vars) unless dark tokens are explicitly defined, guaranteeing predictable **high-contrast daylight legibility (WCAG 2.1 AA >= 4.5:1 normal text, >= 3:1 large text & UI borders)** on bright rural mobile screens.
   - Standardize elevation hierarchy (`flat surface`, `card`, `elevated sheet/popover`), focus-visible ring (`ring-2 ring-primary ring-offset-2`), and consistent semantic badge tokens across `StatusPill`, KPI pills, and alert banners.
2. **Typography & Devanagari Resilience (`en | hi | mr`):**
   - Preserve Google Fonts stack (`Bricolage Grotesque`, `IBM Plex Sans`, `IBM Plex Mono`, `Noto Sans Devanagari`) with `$0.00` free-tier compliance and clean offline system font fallback.
   - Enforce `leading-[1.35]`–`leading-[1.5]` on Devanagari body/labels (preventing top *matra* / subscript conjunct clipping), `min-w-0` + `break-words` inside flex/grid rows, and fluid button wrapping so 20%–40% Hindi/Marathi string expansion never triggers horizontal overflow at `320px` or `375px`.
3. **Preserved Service Contracts & Static Test Selectors (`7` Static UI Test Suites):**
   All UI refactors must keep existing service/type contracts and assertions intact across:
   - `tests/parts-desk.test.mjs`
   - `tests/phase-15-hours-and-rls.test.mjs`
   - `tests/phase-15-preventive-rules-and-alerts.test.mjs`
   - `tests/phase-15-packages-and-booking.test.mjs`
   - `tests/phase-15-checklists-and-sw.test.mjs`
   - `tests/phase-15-offline-sync.test.mjs`
   - `tests/phase-15-reconciliation-and-gate-s1.test.mjs`
   *(Plus `tests/i18n-dictionary-parity.test.mjs`, `tests/visual-defect-frontend.test.mjs`, `tests/phase-13-*`, and `tests/phase-14-*`.)*
   Any deliberate change to `PrototypeStatusCard` wording (`P16-D2`) requires coordinated updates to `TEST-15-03G`, `TEST-15-05E`, and `TEST-15-06A` only with explicit Project Owner approval.

---

## 3. Database, API & Build Impact Assessment

- **Database Schema & Migrations (`0` SQL changes):**
  - `supabase/migrations/` remains frozen at `#01`–`#54` (`33 / 33` RLS public tables; `518 / 518` PG17 assertions). **Zero** new migration `#55` is needed or permitted during Phase 16.
  - All Phase 15 RPC contracts (`record_equipment_hours`, `book_preventive_service_package`, `seed_repair_checklist`, `update_repair_checklist_item`, `replay_offline_checklist_item`, `replay_offline_repair_note`, `decline_repair_request`, `complete_repair`, etc.) and Phase 13/14 RPCs (`admin_dispatch_technician`, `execute_workshop_dropoff_checkin`, `get_facility_capacity_breakdown`, `verify_technician_kyc`) stay unmodified.
- **API Routes (`src/routes/api/*`):**
  - Preserve `/api/assess-visual-defect`, `/api/quote-decision`, `/api/route-estimate`, `/api/health`, `/api/mcp` without signature or Zod schema changes.
- **Client Services & Offline Layer:**
  - Preserve [`src/lib/services/facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts) (`M6-D2=2A`: no fake 4-bay mask), [`src/lib/offline/read-cache.ts`](../../../src/lib/offline/read-cache.ts), [`src/lib/offline/sync-queue.ts`](../../../src/lib/offline/sync-queue.ts), [`public/sw.js`](../../../public/sw.js), and [`vite.config.ts`](../../../vite.config.ts).
- **Baseline Static Code Health Debt Observed (Pre-Existing in Untouched Files):**
  - `npx tsc --noEmit`: **`249`** pre-existing errors across `21` files (heaviest in [`technicians.ts`](../../../src/lib/services/technicians.ts) `75`, [`facilities.ts`](../../../src/lib/services/facilities.ts) `60`, [`handover.ts`](../../../src/lib/services/handover.ts) `29`, [`repair-requests.ts`](../../../src/lib/services/repair-requests.ts) `22`, [`facility-capacity.ts`](../../../src/lib/services/facility-capacity.ts) `17`, [`admin/facilities.tsx`](../../../src/routes/admin/facilities.tsx) `9`, [`workshop-operations-desk.tsx`](../../../src/components/facilities/workshop-operations-desk.tsx) `9`, [`report-breakdown.tsx`](../../../src/routes/farmer/report-breakdown.tsx) `6`).
  - `npx eslint .`: **`2,030` problems (`2,011` errors, `19` warnings)** repo-wide (`1,811` Prettier formatting diffs + `219` non-Prettier `no-explicit-any` / `exhaustive-deps` diagnostics across legacy files).
  - Phase 16 introduces **zero** new `tsc` or `eslint` errors/warnings on any edited or new file, and incrementally clears TS/ESLint debt inside refactored UI routes/components (`P16-D4`).

---

## 4. Verification & Regression Matrix (`TEST-16-01` – `TEST-16-06`)

| Check ID | Scope & Method | Pass Gate |
|---|---|---|
| **`TEST-16-01`** | **Design Tokens, Focus Rings & WCAG AA Contrast:** Static/DOM verification of semantic OKLCH CSS tokens, zero unresolved `dark:` classes on light-only canvas, accessible labels & `focus-visible` states across core primitives. | `0` violations |
| **`TEST-16-02`** | **Mobile Viewport & Overflow Immunity (`320px–1440px`):** Browser / Playwright responsive checks across `320px`, `375px`, `414px`, `768px`, `1024px`, and `1440px` spanning `/`, `/login`, `/farmer/*`, `/technician/*`, `/admin/*`. | `scrollWidth <= clientWidth` across all viewports |
| **`TEST-16-03`** | **Touch Target Audit (`>= 44px x 44px`):** Automated assertion + DOM bounding-box verification across [`ui/button.tsx`](../../../src/components/ui/button.tsx), [`farmer-language-selector.tsx`](../../../src/components/farmer-language-selector.tsx), navigation links, modal actions, and repair workbench CTAs. | `100%` primary/field controls `>= 44px` |
| **`TEST-16-04`** | **Devanagari Typography & 20%–40% Expansion Resilience:** Static + Playwright inspection in `hi` and `mr` verifying `Noto Sans Devanagari` font stack, generous line-height, and zero clipped badges/buttons on `/`, `/farmer/*`. | `0` clipped labels or overflows in `en/hi/mr` |
| **`TEST-16-05`** | **Phase 13–15 Security, Empty States & Contract Preservation:** Full clean isolated PG17 `npm test` confirming all existing `518+` assertions (`32+` suites) pass untouched alongside `TEST-16-*`, proving `#36` lock, `is_immobile` lock, `ADR-010` clean empty states, and zero internal cost/unassigned GPS leakage. | `518+ / 518+` PASS (`0` fail, `0` skip) |
| **`TEST-16-06`** | **Homepage (`/`) EN/HI/MR Parity & Localization Audit:** Verify homepage language selector, `en`/`hi`/`mr` home dictionary leaf parity, Devanagari presence in `hi`/`mr`, and zero hardcoded untranslated UI copy inside [`src/routes/index.tsx`](../../../src/routes/index.tsx). | `100%` leaf key parity across `en/hi/mr` |
| **Static & Build Gate** | `prettier`, `eslint` (`0` errors/warnings on touched files), `tsc --noEmit` (`0` new errors), `npm run build:staging`, `npm run build:production`, and manual Staging Preview (`ubqgvhcfmrvnmrbllcom`) multi-portal inspection & screenshots. | Exit `0` across all builds & checks |

---

## 5. Phased Milestone Breakdown (`M1–M5`)

| Milestone | Scope & Key Files | Dependencies & Exit Gate |
|---|---|---|
| **M1: Design System, `44px` Primitives & Unified Role Navigation Shell** | Create `phase-16` branch from `phase-15` (`30da305`); refine OKLCH tokens in [`styles.css`](../../../src/styles.css); upgrade [`ui/button.tsx`](../../../src/components/ui/button.tsx) (`h-11` default `>= 44px` + clean size matrix) & input/dialog/badge/table spacing; upgrade [`farmer-language-selector.tsx`](../../../src/components/farmer-language-selector.tsx) tap targets (`>= 44px`); decompose [`tb.tsx`](../../../src/components/tb.tsx) (`Shell` persistent role nav bar + mobile nav bar/drawer, unified notification sheet, modular `StatusPill`/`Stepper`/`Card`); implement approved `PrototypeStatusCard` disposition (`P16-D2`). | Foundation tests (`TEST-16-01`, `TEST-16-03`), `eslint`, `build:staging`, `build:production` pass. |
| **M2: Public Entry, Auth Flow & Two-Stage Homepage (`/`) Redesign + Localisation** | Redesign [`index.tsx`](../../../src/routes/index.tsx) visual hierarchy, Vidarbha workflow walkthrough, role entry cards, and demo access (`P16-D1`), then add `en`/`hi`/`mr` homepage dictionary keys + switcher (`TEST-16-06`); polish [`login.tsx`](../../../src/routes/login.tsx), [`register/*`](../../../src/routes/register/farmer.tsx), [`forgot-password.tsx`](../../../src/routes/forgot-password.tsx), [`auth/*`](../../../src/routes/auth/confirm.tsx), and [`profile.tsx`](../../../src/routes/profile.tsx) (`952` lines refactored into Account / Language / Security / Danger Zone sections). | `TEST-16-06` EN/HI/MR parity, zero horizontal overflow `320px–1440px`, full `npm test` pass. |
| **M3: Farmer Portal Redesign & Trilingual Mobile Field Polish** | Redesign [`farmer/index.tsx`](../../../src/routes/farmer/index.tsx) (action-first emergency vs scheduled card layout, quick status summary), [`farmer/report-breakdown.tsx`](../../../src/routes/farmer/report-breakdown.tsx) (stepped mobile flow preserving mobility gate & Gemini opt-in), [`farmer/equipment/index.tsx`](../../../src/routes/farmer/equipment/index.tsx), modularized [`farmer/equipment/$id.tsx`](../../../src/routes/farmer/equipment/$id.tsx) (`hour logs` + `preventive packages` + `Vidarbha advisories` `ADR-010` empty states), and modularized [`farmer/repair/$id.tsx`](../../../src/routes/farmer/repair/$id.tsx) (7-step visual timeline, `<QuoteComparison />`, `<RepairChat />`, handover & review). | Preserve `TEST-14-I01..07`, `TEST-15-02H`, `TEST-15-03G`, `TEST-15-04E`; `0px` Devanagari clipping at `320px/375px`. |
| **M4: Technician Workbench Modularization & Offline Sync Ergonomics** | Split monolithic [`technician/job/$id.tsx`](../../../src/routes/technician/job/$id.tsx) (`3,011` lines) into focused section components (*Job Header & `#36` Accept/Decline Gate*, *OSRM Route & Dispatch Map Link*, *AI Diagnostics Viewer*, *Checklist & Work Notes*, *Quotes & Parts Requisitions*, *Load Test & Handover*); refine [`technician/index.tsx`](../../../src/routes/technician/index.tsx) (availability bar, pending vs active queue cards, workshop affiliations, prominent `<SyncOutboxDrawer />` banner & one-tap conflict resolver). | Preserve `TEST-15-04`/`05`, `#36` lock, D7/D8 offline isolation & outbox purges; `0` regression on PG17 `npm test`. |
| **M5: Service Centre / Admin Operations, Static Debt Cleanup & Final Phase 16 Closure** | Add unified Admin workspace header tabs (`Operations`, `Parts Desk`, `Workshops`, `Technicians`); transform dense admin tables in [`admin/index.tsx`](../../../src/routes/admin/index.tsx), [`admin/parts-desk.tsx`](../../../src/routes/admin/parts-desk.tsx) (`1,632` lines modularized), [`admin/facilities.tsx`](../../../src/routes/admin/facilities.tsx), and [`admin/technicians.tsx`](../../../src/routes/admin/technicians.tsx) (`1,046` lines) into responsive cards + crisp filter bars; modularize [`admin/repair/$id.tsx`](../../../src/routes/admin/repair/$id.tsx) (`2,332` lines); execute full `TEST-16-01..06` suite, clean isolated PG17 `npm test` (`518+ / 518+`), clean builds (`build:staging` + `build:production`), and Staging Preview (`ubqgvhcfmrvnmrbllcom`) multi-portal visual sign-off ahead of **Phase 17**. | Full Phase 16 QA report + `.planning/` sync; zero PG/Staging mutations; Production `hwdrypkvszwrcraujctw` untouched. |

---

## 6. Open Design & Product Decisions Requiring Project Owner Sign-Off (`P16-D1` to `P16-D4`)

| Decision ID | Decision Topic | Options | Recommended |
|---|---|---|---|
| **`P16-D1`** | **Homepage (`/`) Quick-Demo Placement During Redesign** | **Option 1A (Recommended):** Move Quick Demo Evaluation buttons into a clean collapsible *"Evaluator Demo Mode"* bar/drawer inside `/` and `/login`, keeping primary Hero hierarchy focused strictly on Farmers/Technicians signing in or registering.<br>**Option 1B:** Keep the 3 Quick-Demo buttons prominently expanded inside the Hero section on `/` exactly like the current layout. | **Option 1A** *(improves production realism & above-the-fold clarity on `320px–375px` mobile while keeping 1-click evaluator access intact)* |
| **`P16-D2`** | **`PrototypeStatusCard` Disposition (`src/components/prototype-status-card.tsx`)** | **Option 2A (Recommended):** Retire the global floating `PrototypeStatusCard` corner overlay from `__root.tsx` (updating `TEST-15-03G`, `TEST-15-05E`, and `TEST-15-06A` to verify retirement instead of stale `"~60%"` draft copy), or replace it with a minimal dismissible *"Beta — Nagpur Pilot"* badge in the footer.<br>**Option 2B:** Keep `<PrototypeStatusCard />` mounted globally and update its milestone bullet list to ~90% Phase 16 factual status (updating `TEST-15-03G/05E/06A` text regexes). | **Option 2A** *(eliminates floating widget overlap on `320px–375px` mobile forms/action bars and removes stale `"Still under development"` claims)* |
| **`P16-D3`** | **Navigation Architecture Pattern (`Shell` in `src/components/tb.tsx`)** | **Option 3A (Recommended):** Add a clean secondary role-nav strip on desktop + compact sticky bottom tab bar on mobile (`< md`) for Farmer (*Home, Machines, Report, Profile*) and Admin (*Dispatch, Parts Desk, Workshops, Technicians*), keeping `<header>` clutter-free for branding, offline pill, `EN \| हिं \| म`, and Notifications.<br>**Option 3B:** Keep single top `<header>` + hamburger slide-over drawer on mobile (`< md`) and horizontal pills on desktop (`>= md`). | **Option 3A** *(fastest 1-thumb reach for Vidarbha farmers on small phones; preserves clean notification/demo-reset header)* |
| **`P16-D4`** | **Pre-Existing TS (`249`) & ESLint (`219` non-Prettier / `1,811` Prettier) Debt Scope** | **Option 4A (Recommended):** Enforce **strict zero errors** (`tsc` + `eslint` + `prettier`) on **every TSX route/component file touched or extracted in Phase 16**, leaving untouched backend service TS debt (`technicians.ts`, `facilities.ts`, `handover.ts`) quarantined for Phase 17 Workstream B/C cleanup.<br>**Option 4B:** Fix all `249` TS errors and all `2,030` ESLint issues across both `src/components/` and `src/lib/services/` inside Phase 16 M5. | **Option 4A** *(avoids mixing UI redesign diffs with risky legacy service refactors in Phase 16 while cleanly eliminating UI debt)* |
