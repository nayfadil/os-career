# OS Career — Relationship diagrams

## Phase A / B: frontend-first context and flow

```mermaid
flowchart LR
    User[Candidate] -->|Confirm profile, review jobs| UI[Career workspace]
    User -->|Authorized profile and alerts| Heca[Heca / ChatGPT]
    Alerts[Job alert emails] --> Heca
    Sources[Permitted job / employer pages] --> Heca
    Heca -->|Verified details, quality, fit, rationale| Export[JSON or private Sheet export]
    Export -->|Validated import| UI
    Manual[Manual job text or URL] --> UI
    UI --> Store[(Local demo storage / private MVP store)]
    Store --> UI
    UI -->|User opens original URL| Employer[Job portal or employer]
    UI -->|Review feedback / export| Heca
```

Heca integration is a human-controlled data exchange initially; no direct API or scheduling has been demonstrated. Private MVP storage must become authenticated for real data. Job-alert link sanitization and permission checks happen before retrieval; partial or inaccessible descriptions stay clearly labeled. The user applies at the original site.

## Phase C: future standalone application

```mermaid
flowchart TB
    Client[Next.js UI] --> API[Spring Boot REST API]
    API --> Profile[Profile and preferences]
    API --> Jobs[Opportunity and applications]
    API --> Import[Import and validation]
    Worker[Scheduler / DB queue] --> Sources[Authorized source adapters]
    Sources --> Normalize[Sanitize, dedupe, retrieve]
    Normalize --> Extract[AI job extraction]
    Extract --> Match[Eligibility, match and analysis]
    Profile --> Match
    Match --> DB[(PostgreSQL)]
    Jobs --> DB
    Profile --> DB
    Import --> DB
    Extract --> AI[Model gateway]
    Match --> AI
    API --> DB
```

## Logical entity relationship (future persistence)

```mermaid
erDiagram
    USER ||--|| PROFILE : owns
    PROFILE ||--o{ EVIDENCE : verifies
    PROFILE ||--o{ PREFERENCE : defines
    USER ||--o{ SOURCE_CONNECTION : authorizes
    USER ||--o{ IMPORT_BATCH : initiates
    SOURCE_CONNECTION o|--o{ IMPORT_BATCH : supplies
    IMPORT_BATCH ||--o{ IMPORT_ITEM : contains
    JOB ||--o{ IMPORT_ITEM : resolves
    JOB ||--o{ JOB_REQUIREMENT : lists
    PROFILE ||--o{ JOB_ANALYSIS : receives
    JOB ||--o{ JOB_ANALYSIS : analyzed
    JOB_ANALYSIS ||--o{ MATCH_EVIDENCE : explains
    JOB_REQUIREMENT ||--o{ MATCH_EVIDENCE : evaluated
    EVIDENCE o|--o{ MATCH_EVIDENCE : supports
    USER ||--o{ APPLICATION : tracks
    JOB ||--o{ APPLICATION : targets
    APPLICATION ||--o{ APPLICATION_EVENT : records
    USER ||--o{ JOB_FEEDBACK : submits
    JOB ||--o{ JOB_FEEDBACK : receives
```

| Entity | Key fields / invariant |
|---|---|
| USER | id, timezone, identity; every personal record belongs to user |
| PROFILE | user_id unique, version; confirmed data |
| EVIDENCE | profile_id, type, description, source, verified_at; applicant-provided facts |
| PREFERENCE | profile_id, role/location/work arrangement, hard vs soft constraint |
| SOURCE_CONNECTION | user_id, provider, authorization reference, status; secrets in secure storage |
| IMPORT_BATCH | user_id, optional connection_id, imported_at, status, schema version |
| IMPORT_ITEM | batch_id, job_id, source reference, source quality, outcome |
| JOB | id, source, external_id; unique canonical provider key scoped to permitted visibility; normalized URL, freshness |
| JOB_REQUIREMENT | job_id, category, text, required flag |
| JOB_ANALYSIS | profile_id, job_id, profile_version, job_version, analyzed_at, score nullable, coverage, eligibility, quality, rationale; keep history |
| MATCH_EVIDENCE | analysis_id, requirement_id, optional evidence_id, status, rationale |
| APPLICATION | user_id + job_id unique, stage, follow_up_at, notes, last_updated |
| APPLICATION_EVENT | application_id, from_stage, to_stage, event_at, actor |
| JOB_FEEDBACK | user_id, job_id, relevance, reason, created_at |

Phase A local data flattens this model into jobs, profile and application state; foreign keys/authorization belong to the backend. Phase B can map records to a private Sheet or import schema. Do not share private job alert data among users by default. Reuse public structured descriptions only if provenance, terms, and permissions support it.

## Data lifecycle and fallback

Discovered → normalized / deduplicated → retrieved full / partial / unavailable → analyzed / pending → reviewed → shortlisted / dismissed → applied → screening → interview → offer → accepted / rejected / withdrawn.

The retrieval method may fail independently of matching. Unknown work authorization and incomplete requirements trigger review. Feedback does not overwrite source truth.
