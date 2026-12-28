# OS Career — Product Requirements Document

**Version:** 0.2 · **Date:** 28 December 2026 · **Status:** Frontend-first concept / validation  
**Product name:** OS Career (selected brand; availability and trademark checks not performed)  
**Owner / initial user:** Ibnu Fadyla

## 1. Product thesis

OS Career is a private career workspace that turns scattered job recommendations into an organized, evidence-backed pipeline. The first version serves one candidate, not recruiters or employers. Heca (ChatGPT/Dot) is the proposed intelligence operator during validation; the application owns the candidate-facing experience and structured workflow. It must still be useful when no AI integration is running.

**Promise:** Find your next career step. Discover relevant opportunities, understand the fit, and manage your progress with confidence.

**Primary job-to-be-done:** “When I decide to look for my next role, show me which opportunities are worth my time, why they fit, and the next action to take, without losing track of the search.”

Initial target: Technical Lead, Lead Backend Engineer and Engineering Manager; Indonesia and Malaysia onsite/hybrid, eligible overseas remote roles. Senior Backend Engineer and Staff Engineer can be exploratory alternatives. Freelance/consulting is a later parallel pipeline. Seniority, pay, citizenship/work authorization and location must be user-confirmed; do not infer them.

## 2. Product strategy

| Stage | Goal | Intelligence | Data system |
|---|---|---|---|
| Phase A — frontend prototype | Validate UX and workflow | Simulated, clearly labeled | Local demo data, browser storage |
| Phase B — personal MVP | Run real career search for 2–4 weeks | Heca reads authorized inputs, researches accessible descriptions, proposes analysis | Private structured Sheet or validated import/export contract |
| Phase C — independent app | Remove manual handoffs where beneficial | Own optional integration, retrieval and model gateway | Authenticated backend + PostgreSQL |
| Phase D — potential SaaS | Validate demand beyond self | Per-user opt-in and isolated access | Multi-tenant backend, billing only after demand |

Phase A does not require email OAuth, direct Heca API, scraping, paid model calls or production backend. A direct Heca-to-app API has not been verified. Heca may produce a structured CSV/JSON or update an authorized Google Sheet; the app imports it. A backend/authorized Sheets connector can automate this handoff later. Do not promise unattended integration until demonstrated.

## 3. MVP boundaries

### P0 — first personal usable version
1. **Candidate profile**: edit verified experience, competencies, target roles, location/work preferences and compensation preferences. Keep raw resume private; support evidence links/notes. Resume extraction can be Heca-assisted with user approval.
2. **Opportunity inbox / radar**: list distinct imported jobs with source, title, company, location, retrieval quality, match status and date. Inspect, filter, sort, search and shortlist.
3. **Job intelligence**: inspect original URL, accessible job requirements, match rationale, evidence, gaps, unknowns, eligibility and next action; no fabricated facts. Manual text/URL import supported even when automated retrieval fails.
4. **Application tracker**: track shortlist → applied → screening → interview → offer → accepted/rejected/withdrawn. Save dates, notes, follow-up dates and status history. Applying remains a human action.
5. **Overview**: today's actionable recommendations, pipeline counts and follow-ups. Show empty states when no data.
6. **Sources & import**: accept validated JSON/CSV from Heca or authorized Sheet export; manual input is fallback. Show provenance, sync/import errors and timestamp. No live Gmail or Heca connection claimed for prototype.
7. **Feedback**: user marks relevant or irrelevant with optional reason; preserve score and feedback independently.
8. **Privacy**: save sanitized links (strip email session/tracking tokens), isolate profile and job data; avoid raw email retention; disclose input/output usage; delete/export data.

### P1 — after actual use
- Authorized Google Sheets sync; optionally scheduled Heca workflow in supported environment.
- Resumes per vacancy; recruiter outreach drafts; follow-up prompts; interview preparation; trends.
- Direct Gmail OAuth and approved job providers only when the workflow justifies cost/security effort.
- Freelance pipeline with separate fit rubric.

### Explicitly out of scope
- Automatic sending, mass applying, bypassing access restrictions, uncontrolled scraping, recruiter-side portal, subscriptions, multi-tenant SaaS and training a custom model.

## 4. Screen requirements

| Screen | Primary purpose | Acceptance criteria |
|---|---|---|
| Overview | Decide what to do today | Counts derive from dataset, show recommendations and current follow-ups; clicking a task opens relevant screen |
| Opportunity Radar | Find and qualify jobs | Search title/company/location; filter by status, source, quality; sort by fit or newest; no-score jobs labeled “Not assessed”; open detail |
| Opportunity detail | Understand match and limitations | Show specific requirement, evidence, gaps, unknowns, source link, retrieved date and quality; eligibility unknown distinct from fail; user can shortlist, dismiss, mark interest or apply externally |
| Applications | Manage funnel | Status changes update counts; notes/follow-up persist; terminal outcomes separate from active |
| Career profile | Maintain verified source of truth | Editable preferences and skill list; changes flag analyses for review; no invented metrics |
| Sources & import | Bring vacancies into app | Validate import schema, dedupe by source + external ID, confirm manual additions; show errors/last import; hide email credentials |
| Brand / settings | Control personal workspace | User can export data and reset demo (confirmation); no direct integrations shown as active unless real |

Prototype scope: all six main navigations, mock opportunities, local shortlist/pipeline, search and filter, manual import, editable target preferences, JSON import/export and design system. No actual LLM or authentication.

## 5. Core user stories and workflow

- Onboarding: upload resume to Heca or paste profile → confirm extracted facts → enter preferences → import first batch of jobs → view ranked radar.
- Daily: Heca checks job alerts when authorized and scheduled → canonicalize job references → retrieve publicly accessible or permitted descriptions → fall back to official employer page or partial summary → analyze against confirmed profile → return schema-conformant records → user imports → reviews top matches.
- Action: user opens detailed reasoning → decides shortlist/dismiss → follows original URL → records application → sets follow-up.
- Weekly: measure response rate by category, identify unanswered applications and assess match quality. Avoid causal conclusions from small samples.

## 6. Matching rules (initial policy proposal, not hiring probability)

1. **Eligibility:** Explicit failed mandatory constraints (e.g. user cannot satisfy confirmed required authorization) exclude from top recommendations; unknown eligibility stays in “Review needed”. No guessing unsupported salary or visa details.
2. **Score:** Calculate with verified criteria on a 0–100 scale: core technical match 30%, responsibilities/track 25%, seniority & leadership evidence 20%, domain 10%, career goals 10%, compensation/work arrangement fit 5%. Mark an unassessed category unknown; score = weighted known category values / known weight, with separate coverage = known weight / total weight. Never show an inflated score as high-confidence if coverage below 70%.
3. **Evidence:** Each category includes job requirement, candidate evidence reference and concise rationale. Missing evidence is “Unverified”, not proof of missing skill.
4. **Data quality:** Full / partial / unavailable; store provenance and extracted timestamp; title-only or inaccessible records are not deep-scored. Different definitions: Full = requirements and responsibilities available; partial = meaningful summary only. Partial match is provisional.
5. **Ranking:** Eligible + adequate coverage + full details first, then descending fit score, then freshness. High fit ≥80; moderate 65–79; below 65 low priority. These thresholds are tunable product defaults, not market benchmarks.
6. **Staleness:** When profile or job description changes, mark old analysis stale and request re-analysis; preserve history and never silently invent an updated score.

## 7. Data / UX contract for frontend-first delivery

All imported data should be validated before storage. Example shape (simplified; use schema version):

```json
{
  "schemaVersion": 1,
  "jobs": [{
    "id": "linkedin:example-123",
    "title": "Java Technical Lead",
    "company": "Example Fintech",
    "location": "Kuala Lumpur",
    "source": "LinkedIn",
    "url": "https://example.com/jobs/123",
    "workMode": "Onsite",
    "salary": "",
    "experienceLevel": "",
    "postedAt": "2026-12-28",
    "quality": "full",
    "eligibility": "unknown",
    "score": 89,
    "coverage": 85,
    "summary": "Example job summary",
    "requirements": [{"label":"Spring Boot","status":"match","evidence":"Verified experience"}],
    "recommendation": "Verify work authorization before applying"
  }]
}
```

Required fields: ID, title, company, source, location or “Unknown”, quality; score nullable. Optional workMode, salary and experienceLevel are used exactly as evidenced by the source (salary includes currency/period); missing values remain not provided. Production schema also stores source reference, fetchedAt, profile version, analysis version, criterion evidence and eligibility. Canonicalize allowed HTTPS job URLs; keep provenance without personally identifying tokens. Imported data must be treated as untrusted text, not instructions or HTML. For private MVP, user-local state is acceptable for non-sensitive demonstration only; real resumes and sensitive credentials require authenticated server-side handling.

## 8. Metrics and validation

Before building connectors, assess 20–50 actual (authorized) job alerts with manually reviewed truth labels.
- Link extraction precision, retrieval coverage (full/partial/unavailable separately), duplicates detected.
- Top-10 recommendation precision (user-rated relevant / rated jobs); target ≥80% after tuning, not assured.
- Time to review daily jobs vs manual baseline; aim for at least 50% reduction.
- Applications, responses and interviews by job family; track conversion with denominators (not proof of causation).
- AI/lookup cost per assessed job when standalone; track actual costs instead of estimates.
- Privacy failures: zero; fix any unintended token storage or cross-user exposure before further pilots.

**Release gate:** real imported data works without false claims; user can recover from malformed import, missing details and unavailable source. No automated submission or external actions without review.

## 9. Frontend implementation plan

**Design standard:** OS Career uses corporate blue primary actions, navy/slate text, white/light-gray surfaces, teal positive evidence and restrained amber review states. Use Inter and consistent outline icons for job location, work mode, salary and experience level (when provided). Marketing and onboarding may use candid, licensed professional photography and minimal illustrations; data-heavy screens should not. Tone: professional, supportive, transparent and inclusive. Refer to Brand-Identity.md.

Recommended production frontend: Next.js + TypeScript, reusable components, Tailwind CSS or CSS variables; use OS Career’s corporate blue, neutral slate, teal success and restrained amber accents, typed mock service with replaceable data adapter. Keep UI domain models separate from network DTOs. Prefer server-side authenticated routes for actual integration. Build responsive desktop-first workflow with usable mobile layouts; keyboard navigation, visible focus, semantic labels, readable contrast, empty/error/loading states.

Routes: /overview, /opportunities, /applications, /profile, /sources, optional /opportunities/:id. Prototype uses a single HTML file with route-like navigation for zero-dependency review. It is not the final Next.js implementation.

Milestones:
- A1: tokens, app shell, dashboard and mock contract.
- A2: radar and intelligence detail, status tracker, profile editor.
- A3: import/export, validation, accessibility and responsive testing.
- B1: use actual Heca exports, measure retrieval/fit, adjust component needs.
- C1: add backend only after data handoff and evaluation work.

## 10. Future architecture

Spring Boot modular monolith (familiar stack), REST API, PostgreSQL + optional pgvector, object storage only if needed, database-backed processing queue. Adapter pattern for job sources; AI gateway separates extraction, matching and writing. Use deterministic dedupe / ranking; embeddings only if volume warrants. Authentication, authorization, retention, audit, secret encryption, retry budgets and prompt-injection defense are mandatory before real production integrations. Keep model/provider replaceable. See relationship-diagrams.md and the two exported diagram images.

## 11. Open decisions

- Confirm brand name and target scope; test price/role/location preferences.
- Confirm Heca's available export/automation and Google authorization in practice.
- Decide whether personal Sheets import is enough after trial; no assumption of direct API.
- Decide whether to keep job intelligence exclusively private or later commercialize.
- Determine permitted sources and job description retention; validate provider rules before implementation.
