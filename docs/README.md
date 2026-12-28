# OS Career — frontend-first starter v0.2

## Brand refresh

OS Career is the selected product name, replacing the provisional brand. The interface follows common professional career-tool conventions: corporate blue primary actions, teal positive status, warm amber review indicators, neutral white/slate surfaces, Inter typography and consistent line icons. Existing browser demo data is migrated from the legacy storage key on first open when available.

## Start
1. Open Frontend-Prototype.html in a modern browser. No installation, account, network calls, or AI API is required.
2. Use the sample opportunities to explore Overview, Radar, details, Applications, Profile, Sources and brand.
3. Under Sources & import, select Sample-Heca-Import.json. A new unassessed demo vacancy should appear in Radar.
4. For later real use, ask Heca to produce schemaVersion 1 JSON after reviewing your confirmed profile and authorized job-alert sources. Review the JSON manually before importing. Do not put credentials, complete private emails, or sensitive resumes into this prototype.

This is a UI prototype, not a deployed site or production app. Browser localStorage behavior for file URLs can vary; hosting it on an ordinary local HTTP server is an alternative. The included JSON import accepts job records only; a workspace export contains profile and jobs, but importing it re-imports jobs and does not overwrite the profile. Existing job stages/notes are preserved on update. The demo does not independently verify vacancies, scores, eligibility or evidence. Full profile versioning, application event histories, browser-tested accessibility, and authenticated backend are later acceptance criteria.

## Files
- PRD.md — scope, user stories, MVP, scoring policy, acceptance criteria, architecture and milestones.
- Brand-Identity.md — name, concept, logo, typography, color palette and voice.
- Relationship-Diagrams.md — editable Mermaid system diagrams, ERD and entity definitions.
- System-Relationship.png — frontend-first flow.
- Data-Relationship.png — logical ERD for future backend.
- context.dot / erd.dot — editable Graphviz sources.
- Frontend-Prototype.html — single-file interactive concept.
- Sample-Heca-Import.json — safe mock import data.

## Validation status
- Node VM: JS parsed and executed using stubbed DOM. All six screen render functions, search and quality filtering, sample JSON validation, rejection of invalid/duplicate IDs, HTTPS URL sanitization, escaped output, stage update and persistence logic passed. v0.2 also verified legacy workspace migration, optional salary and experience fields, icon output and all six screen render functions. Calculated token color pair contrast ratios are listed in Brand-Identity.md.
- Review of both rebranded, rendered diagram PNGs completed.
- Chromium launch failed because the browser executable was missing in this environment. Interactive browser/layout and accessibility verification is still pending. Do not interpret the code-level tests as end-to-end browser QA.

## Recommended next development task
Migrate prototype into a Next.js TypeScript project with reusable route components and a typed job service. Test actual browser flows and responsive states, then validate the Heca handoff on 20–50 authorized real job alerts. Implement the standalone backend only when a clear need emerges. Keep all submissions under user control.
