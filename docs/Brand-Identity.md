# OS Career — Brand Identity & Digital Design System

**Version:** 0.2 · **Date:** 28 December 2026  
**Status:** Selected product name; logo concept and palette proposed for implementation. Domain and trademark availability are not verified.

## 1. Brand foundation

| Element | Definition |
|---|---|
| Product name | **OS Career** — always in this order and casing |
| Descriptor | AI-powered career workspace |
| Tagline | **Find your next career step.** |
| Positioning | A professional career intelligence workspace that helps people discover, evaluate and pursue the right opportunities. |
| Promise | Clarity, confidence and control throughout the career journey. |
| Primary audience | Professionals exploring new opportunities while employed; initial focus on experienced technical talent. |
| Future audience | Job seekers at every career stage, including graduates, specialists, leaders and independent professionals. |
| Personality | Professional, supportive, trustworthy, direct, inclusive and practical. |

OS Career is a career operating system, not a recruiter-side marketplace. Its distinction is the actionable intelligence and personal workflow on top of existing job sources. Use a familiar professional recruitment-tool visual language without reproducing any particular platform's logo, brand or interface.

## 2. Logo and wordmark

**Concept: Career orbit.** A blue rounded square containing a white open ring and a small teal waypoint. The ring suggests a career operating system and continuous progress; the waypoint represents the next step. Use a clean “OS Career” title-case wordmark, with OS at 700 weight and Career at 600. Never use distressed effects, gradients, interview-handshake imagery or robotic AI clichés.

- Primary lockup: mark + OS Career on white; dark navy wordmark.
- Inverse: white wordmark on navy; use the blue mark on an appropriately contrasting surface.
- Icon-only: 24px minimum with at least 8px clear space (or one-quarter of the icon width).
- Small-size use: app icon, favicon, sidebar collapsed.
- Use supplied CSS mark in the prototype; create production vector exports from the approved concept after brand review. This is not a registered trademark-ready logo.

## 3. Color palette

Blue conveys the intended trust/professional positioning; teal is associated with opportunity and progress; a restrained orange/amber accent provides attention and energy. These are design conventions and brand intentions, not guarantees of user psychology.

| Token | Hex | Role |
|---|---|---|
| Primary blue | #1D4ED8 | Main CTA, links, selected navigation, focus context |
| Primary hover | #1E40AF | Hover/pressed primary actions |
| Navy | #14233D | Headlines, text, dark brand background |
| Pale blue | #EAF1FF | Selected tabs, informative callouts |
| Growth teal | #0F766E | Positive match evidence, progress, confirmed statuses |
| Pale teal | #E6F5F1 | Success backgrounds |
| Action orange | #B45309 | Attention and occasional secondary high-intent action |
| Review amber | #92400E | Review-state text |
| Pale amber | #FFF2D9 | Review-needed, uncertainty, pending requirements |
| Canvas | #F5F7FB | Page workspace background |
| Surface | #FFFFFF | Job detail, cards, forms |
| Border | #E0E7F0 | Dividers, card and input boundaries |
| Slate | #475569 | Supporting copy and metadata |
| Error | #B42318 | Error/failed constraints |
| Pale red | #FEECEB | Failure backgrounds |

**Usage:** About 70–80% neutral surfaces, 15–20% blue/navy, and a small amount of teal and amber/orange by purpose (guideline, not a required ratio). No rainbow status system. Prefer blue for ordinary primary CTAs. Apply/Review actions can use orange only if that action is the clearly identified primary attention target; do not compete with a blue primary CTA. Use teal for success rather than relying on it as the main brand color. Every state has a text label and appropriate icon, not color alone.

Contrast targets: WCAG AA 4.5:1 for normal text, 3:1 large text and relevant UI indicators. Use white text on primary blue, navy/slate on white, dark teal on pale teal, and dark amber on pale amber. Color pair checks are documented in the implementation notes; production components require actual contrast and keyboard/accessibility QA.

## Checked contrast pairs

Calculated WCAG relative-luminance contrast for selected design-token pairs (not a full UI accessibility audit):

| Pair | Contrast |
|---|---|
| Primary blue / white | 6.70:1 |
| Navy / white | 15.70:1 |
| Slate / white | 7.58:1 |
| Teal / pale teal | 4.87:1 |
| Amber / pale amber | 6.40:1 |
| Orange / white | 5.02:1 |
| Error / pale red | 5.76:1 |
| Blue / pale blue | 5.91:1 |

## 4. Typography & hierarchy

- **Typeface:** Inter, with system sans-serif fallback. Plus Jakarta Sans or DM Sans are acceptable alternatives only if intentionally adopting them across the entire product.
- **Heading:** 30–32px / 700, line-height 1.2; mobile 26px.
- **Section title:** 18–20px / 650; job title 15–16px / 650–700.
- **Company name:** 14px / 550; location, salary, work mode and experience level 13–14px / 400–500.
- **Long descriptions:** 15–16px with ~1.55–1.65 line-height and readable column widths. Keep headings distinct from body paragraphs.
- **KPI figures:** 30–34px, tabular numbers; no excessive all-caps or tiny fine print.
- **Spacing:** 4/8/12/16/24/32/48px. Control radius 8–10px; panel radius 12–16px. Subtle 1px border, minimal shadow. Maintain predictable alignment and whitespace.

## 5. Tone of voice

| Principle | Do | Avoid |
|---|---|---|
| Professional, supportive | “Find your next career step.” | “Don't miss out — apply now before it's too late!” |
| Direct, transparent | “Salary not provided.” “Work authorization not confirmed.” | Guessing pay or assuming eligibility |
| Evidence-led | “Strong match based on verified Spring Boot experience.” | “AI guarantees a 91% chance of being hired.” |
| Inclusive | “Choose your target roles and work preferences.” | Age, gender, prestige or experience-level stereotypes |
| Helpful | “Add the full job description to improve the analysis.” | Technical error codes as the only guidance |
| Discreet | “Review and confirm before submitting.” | Claiming AI sent applications when it did not |

Use plain English and short verb-first labels. Never conflate fit with hiring likelihood. Avoid fake urgency, gamification and overconfident career advice. Localize currencies, date formatting and terminology when expanding to other markets; show salary only when provided and currency/period known.

## 6. Visual elements and iconography

**Photography:** Future marketing pages and onboarding can use realistic, candid images of colleagues collaborating, remote work and confident professionals in natural light. Represent diverse career stages, ages, identities and work environments without stereotypes. Avoid staged handshakes, generic suits, exaggerated office luxury, or photos that imply an endorsement. Use licensed/owned photos, respectful alt text and consent where applicable. Do not insert stock photography into job lists, tracker tables or dense detail screens; keep those focused on evidence and navigation.

**Illustrations:** Empty states and onboarding may use minimal flat or lightly dimensional vector art showing direction, discovery, growth or achievement. Use the blue/neutral palette with subtle teal. An empty space should contain an informative sentence and one helpful action rather than decoration. Avoid anthropomorphic AI robot illustrations.

**Icon system:** Single outline family (Lucide-style), consistent 2px stroke, round caps/joins, 20px base and 16px metadata icons. Pair each icon with a label or accessible name. Location: map pin; compensation: wallet/banknote; work mode: monitor/office; experience level: briefcase; opportunity discovery: compass/search; application tracker: checklist; profile: user; sources: inbox/link; positive: check circle; uncertainty: circle-alert. Icons for salary/experience appear only when provided or explicitly marked not specified; never infer missing metadata. Use the same style across navigation, cards and dialogs.

## 7. UI patterns & accessibility

- Overall application: neutral light canvas, white sidebar/content panels, corporate-blue selected navigation and primary action. Support clear desktop hierarchy and readable mobile layouts.
- Opportunity card: job title first, company second, concise location/work-mode/salary/experience metadata, source/freshness, labeled fit score. Use teal for positive fit, amber for uncertainty, neutral for unknown.
- Job intelligence: evidence and gaps grouped under readable headings; partial/stale descriptions visibly labeled; display original source when accessible.
- Applications: consistent stage names, dates and follow-up; progress is descriptive rather than decorative.
- Profile/source screens: familiar form layout, visible labels, explanatory errors, explicit authorization status.
- Buttons: one dominant blue action per screen; secondary outlined controls. Orange action reserved for a deliberate high-intent moment. Minimum target 44px where practical; keyboard focus visible and consistent. Text labels alongside status color.
- Brand & design page: swatches, logo, typography and sample status components. The prototype implements the new palette and outline icons; authentic photography and illustrated onboarding remain future marketing/onboarding assets.
- Default light theme; dark mode can be added only after semantic color testing.

## 8. Brand implementation checklist

- [x] Rename product, project docs, system diagrams and prototype to OS Career.
- [x] Apply blue/navy/slate with teal and amber semantic status colors.
- [x] Apply Inter/system typography and professional CTA vocabulary.
- [x] Use consistent line icons in navigation and relevant job metadata.
- [ ] Approve final logo and create production vector/app-icon assets.
- [ ] Validate domain/trademark availability.
- [ ] Test all responsive, keyboard and accessibility behavior in a real browser.
- [ ] Commission/select licensed imagery and optional onboarding illustrations when those screens exist.

The frontend continues to be a mock-data prototype. Design conventions are based on the supplied career-industry standard, not a claim that every recruitment platform uses the same identity.
