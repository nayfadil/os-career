# OS Career: Implementation Report (v0.3.0)

**Date:** 28 December 2026  
**Product:** OS Career (Private career workspace)  
**Owner:** Ibnu Fadyla  
**Source specifications:** `PRD.md` (v0.2), `Brand-Identity.md` (v0.2), `Relationship-Diagrams.md`, `Frontend-Prototype.html`, `Sample-Heca-Import.json` (Google Drive folder `OS Career/`)  
**Workspace location:** `/home/antigravity/os-career`

---

## 1. Executive Summary

The single-file HTML prototype (`Frontend-Prototype.html`) has been migrated into a modular **Next.js 15 (App Router) + React 19 + TypeScript** application in `/home/antigravity/os-career`, incorporating pre-build product refinements and passing a full **antislop** design and browser accessibility Delivery Gate.

- **Environment setup:** Idempotent project setup script saved at `/home/antigravity/env-setup.sh` (verified across two consecutive runs, exit code `0`). Starter Drive docs are synced to `/home/antigravity/os-career/docs/`, and a reusable project skill is generated at `/home/antigravity/.agents/skills/os-career/SKILL.md`.
- **Type & build verification:** `pnpm typecheck` (`tsc --noEmit`) and `pnpm build` (`next build`) succeeded with zero errors across all 5 application routes (`/`, `/opportunities`, `/applications`, `/profile`, `/sources`) plus `/icon.svg`.
- **Browser QA:** Verified live in Chromium across desktop (`1280x800`), tablet (`820x900`), and mobile (`390x844`) viewports with **0 console errors** and **0 horizontal overflow**.

---

## 2. PRD Phase Coverage Matrix

| PRD Phase | PRD Goal | Status | Implementation & Evidence |
|---|---|---|---|
| **Phase A: Frontend prototype** | Validate UX, workflow, and local storage contract | **Completed & Verified** | Migrated to Next.js 15 + TypeScript with typed domain models, localStorage persistence + legacy key migration (`os-career-prototype-v1`, `nukta-career-prototype-v1`), full browser QA, and WCAG contrast verification. |
| **Phase B: Personal MVP** | Run real career search for 2 to 4 weeks using Heca JSON or private Google Sheet handoff | **Ready for Trial** | Implemented `schemaVersion: 1` JSON validation, **direct JSON paste**, **Google Sheets TSV row paste**, `.json` file upload, manual job capture, HTTPS URL tracking-token sanitization, stage/notes/history preservation on re-import, and `Remove sample records` control. Real-world 20 to 50 alert evaluation is the next user step. |
| **Phase C: Independent app** | Spring Boot modular monolith, PostgreSQL, authenticated backend, AI gateway | **Deferred by PRD Gate** | Per `PRD.md` Sections 2 and 9 ("Implement the standalone backend only when a clear need emerges"), UI domain models (`src/types/career.ts`) and pure job/import logic (`src/lib/jobService.ts`) are cleanly decoupled from storage (`src/lib/storage.ts`) so a future REST adapter can replace localStorage without rewriting screens. |
| **Phase D: Potential SaaS** | Multi-tenant backend and billing after validated demand | **Out of Scope** | Explicitly excluded per `PRD.md` Section 3 (no accounts, subscriptions, recruiter portal, or automated applying). |

---

## 3. P0 MVP & Screen Requirements Coverage

### P0 Requirements (`PRD.md` Section 3)
1. **Candidate profile (`src/app/profile/page.tsx`):** Editable verified facts, target roles, target markets/work mode, skills, compensation preference, and search notes, plus a structured **Verified evidence** library (category, title, concrete detail, source, verified date). Saving any profile or evidence change marks existing scored jobs `stale` without inventing updated scores.
2. **Opportunity radar (`src/app/opportunities/page.tsx`):** Lists distinct opportunities with source, title, company, location, work mode, optional salary/experience, description quality, eligibility, and decision band. Supports search, decision band / stage / quality filters, sorting (`Best evidence and fit` or `Newest posted`), shortlisting, and actionable empty states.
3. **Job intelligence (`src/components/JobDetailModal.tsx`):** Displays decision band (`Strong fit`, `Needs review`, `Not assessed`, `Low priority`, `Ineligible`), secondary numeric score and evidence coverage (explicitly marked `Not hiring probability`), requirement-by-requirement evidence (`Matched`, `Needs evidence`, `Gap`, `Unknown`), stale warning, stage history, working notes, relevance feedback, and sanitized HTTPS external link.
4. **Application tracker (`src/app/applications/page.tsx`):** Tracks `shortlisted -> applied -> screening -> interview -> offer` separately from closed outcomes (`accepted`, `rejected`, `withdrawn`, `dismissed`). Logs timestamped `StageEvent` history on every stage change, surfaces overdue follow-ups in an alert banner and sidebar badge, and keeps applying strictly manual on the employer site.
5. **Overview (`src/app/page.tsx`):** Replaced the prototype's marketing hero and 4-card stock shell with a triage-first layout: **Waiting for your decision** queue, **Follow-ups** panel (with overdue badges), **Verification needed** summary, and a live **Active pipeline** strip.
6. **Sources & import (`src/app/sources/page.tsx`):** Accepts pasted `schemaVersion: 1` JSON, pasted Google Sheets TSV rows, `.json` file upload, and manual single-job capture. Shows persistent inline validation errors (`role="alert"`), import summary counts, last import timestamp, and honest connector status (`Manual only` / `Not connected`).
7. **Feedback:** `Mark relevant` / `Mark not relevant` stored independently of fit score and preserved across re-imports.
8. **Privacy:** `sanitizeHttpsUrl` strips non-essential query parameters (email/session tracking tokens) and rejects non-HTTPS or credentialed URLs. All imported fields are rendered as escaped React text (never `dangerouslySetInnerHTML`). Export workspace JSON, remove sample records, and reset demo (with inline confirmation) are all available.

### Matching Policy Enforcement (`PRD.md` Section 6)
- **Eligibility:** `ineligible` records rank lowest (`rankWeight = 0`) and receive the `Ineligible` decision band; `unknown` eligibility stays in `Needs review`, never promoted to `Strong fit`.
- **Coverage & quality gate:** Jobs require `score >= 80`, `coverage >= 70`, `quality === "full"`, `eligibility === "eligible"`, and `!stale` to enter the `Strong fit` (`Ready to prioritize`) band. Partial or unavailable descriptions remain clearly labeled and uninflated.
- **Staleness:** Editing profile fields or verified evidence sets `stale: true` on all scored jobs and surfaces a re-analysis notice instead of fabricating new scores.

---

## 4. Pre-Build Product Challenges & Approved Refinements

Before writing application code, four structural improvements were proposed and approved:
1. **Lower-friction import path:** Added direct JSON paste and Google Sheets TSV paste alongside `.json` file upload so daily Phase B usage does not depend on saving files manually.
2. **Decision-band-first triage:** Replaced big percentage scores as the primary visual signal with a clear decision band (`Strong fit`, `Needs review`, `Not assessed`, `Low priority`, `Ineligible`) backed by requirement match/unknown counts, while retaining numeric score and coverage as secondary metadata.
3. **Triage-first Overview & streamlined navigation:** Removed the promotional hero banner from Overview and removed `Brand & design` from primary sidebar navigation so all 5 top-level routes correspond to real daily candidate tasks.
4. **Stage history, overdue follow-ups, and structured evidence:** Added automatic `StageEvent` history logging, overdue follow-up surfacing on Overview and Applications, and a structured Verified Evidence manager in Career Profile.

---

## 5. Antislop Design Audit & Delivery Gate Results

### Direction & Recorded R-37 Decisions
- **Dials:** `ENERGY 1 / RHYTHM 2 / MOTION 1` (calm, structured hierarchy, subtle hover/focus/drawer transitions only, disabled under `prefers-reduced-motion: reduce`).
- **R-16 ("AI-powered"):** Dropped from brand descriptor; replaced with `"Private career workspace"`.
- **R-04 (Lucide-style icons):** Dropped; reduced to text-first layout with only the custom geometric Career Orbit SVG logo mark (`BrandMark.tsx` and `src/app/icon.svg`).
- **R-06 (Inter typeface):** Switched to `Plus Jakarta Sans` (approved in `Brand-Identity.md`), loaded via `next/font/google`.

### Computed WCAG Contrast Verification (`R-25`)
All text and interactive component boundaries were verified via relative-luminance calculation:
- Navy ink `#14233D` on white `#FFFFFF`: **15.70:1** (PASS AA)
- Muted slate `#475569` on white `#FFFFFF`: **7.58:1** (PASS AA)
- Muted slate `#475569` on subtle `#EDF2F7`: **6.73:1** (PASS AA)
- Primary blue `#1D4ED8` on white `#FFFFFF`: **6.70:1** (PASS AA)
- Primary blue `#1D4ED8` on pale blue `#EAF1FF`: **5.91:1** (PASS AA)
- Growth teal `#0F766E` on pale teal `#E6F5F1`: **4.87:1** (PASS AA)
- Review amber `#92400E` on pale amber `#FFF2D9`: **6.40:1** (PASS AA)
- Error `#B42318` on pale red `#FEECEB`: **5.76:1** (PASS AA)
- Interactive control border `#7B8BA1` on `#FFFFFF` (**3.47:1**) and `#F5F7FB` (**3.24:1**): **PASS WCAG 1.4.11** (fixed the prototype's `#E0E7F0` border which measured `1.25:1`).

### Live Browser Verification Summary (`R-35`)
- **Console errors:** `0` across all 5 routes after adding `src/app/icon.svg`.
- **Interactive flows verified:** Job Detail modal + Escape close, Shortlist/Unshortlist state sync, Radar search + empty-state `Clear all filters` + band filter, Applications stage transition + history event logging, Profile verified evidence creation + stale-score propagation, Sources empty-paste rejection + Sample Heca JSON paste + Sample Sheet TSV paste + inline Reset demo confirmation, and Topbar `Add opportunity` validation + creation.
- **Responsive verification:**
  - Desktop (`1280x800`): `Menu`/`Close` hidden, sort dropdown unclipped, `0` overflow.
  - Tablet (`820x900`): `Menu`/`Close` hidden, `<aside>` width `212px` with `0` horizontal overflow, 2-column Applications board.
  - Mobile (`390x844`): `0` horizontal overflow, `Sample data active` badge remains visible, labeled `Menu` button (`44px` height) opens/closes `100dvh` drawer cleanly.
- **Em-dash hygiene (`R-02`):** `rg "—" src/` returned zero matches.
- **Core Web Vitals (`R-40`):** Field metrics not measured.

---

## 6. Architecture & File Map

```text
/home/antigravity/
├── env-setup.sh                          # Project-scoped idempotent setup script
├── .agents/skills/os-career/SKILL.md     # Auto-generated project skill for future sessions
└── os-career/
    ├── docs/                             # Synced Drive specifications & this report
    ├── package.json                      # Next.js 15.5, React 19, TypeScript 5.9
    ├── next.config.ts
    ├── tsconfig.json
    └── src/
        ├── types/career.ts               # Domain types (JobOpportunity, StageEvent, EvidenceItem, etc.)
        ├── lib/
        │   ├── seedData.ts               # Clearly labeled sample workspace & Heca sample JSON
        │   ├── jobService.ts             # Ranking, decision bands, HTTPS sanitizer, JSON/TSV import, merge
        │   └── storage.ts                # localStorage persistence & legacy migration
        ├── context/WorkspaceContext.tsx  # Client workspace state, actions, loading/error handling
        ├── components/
        │   ├── AppShell.tsx              # Sidebar, mobile drawer, skip link, sample indicator
        │   ├── BrandMark.tsx             # Career Orbit SVG mark + wordmark
        │   ├── JobDetailModal.tsx        # Evidence, stage history, notes, feedback, external link
        │   └── AddOpportunityModal.tsx   # Manual job capture with post-interaction validation
        └── app/
            ├── icon.svg                  # Career Orbit favicon
            ├── layout.tsx                # Plus Jakarta Sans + WorkspaceProvider
            ├── globals.css               # Design tokens, WCAG 1.4.11 borders, 3-breakpoint layout
            ├── page.tsx                  # Overview (Triage-first)
            ├── opportunities/page.tsx    # Opportunity Radar
            ├── applications/page.tsx     # Application Tracker
            ├── profile/page.tsx          # Career Profile & Verified Evidence
            └── sources/page.tsx          # Sources & Import (Paste JSON/TSV, File, Export, Reset)
```

---

## 7. Recommended Next Steps (Phase B Validation)

1. Click **Remove sample records** on `/sources` when ready to begin your personal trial.
2. Run **20 to 50 real authorized job alerts** through Heca (or a private Google Sheet) and import them via `/sources` paste or `.json` upload.
3. Track real precision (relevant vs not relevant feedback), retrieval completeness (`full` vs `partial` vs `unavailable`), and daily triage time for 2 to 4 weeks.
4. Only after Phase B proves recurring value, implement Phase C (Spring Boot + PostgreSQL + authenticated API replacing `src/lib/storage.ts`).
