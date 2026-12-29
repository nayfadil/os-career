# OS Career: User Guide (v0.5.1)

OS Career is a local-first personal career workspace that helps you evaluate job opportunities with explicit evidence, prioritize target roles, track applications and follow-ups, and measure whether assisted job discovery saves time.

---

## 1. Starting the Application

Requirements: Node.js 22+ and `pnpm`.

```bash
pnpm install
pnpm dev
```
Open `http://localhost:3000` in your browser. All data is stored locally in your browser's `localStorage` on this device. No account, backend, or external API key is required.

For a production build:
```bash
pnpm build && pnpm start
```

---

## 2. Initial Configuration (Starting Your Personal Trial)

On first open, OS Career loads 6 clearly labeled sample listings (`Sample data active` in the top bar) so you can explore the interface safely.

When ready for real use:
1. Open **Sources & Import** (`/sources`).
2. Click **Configure and start personal trial**.
3. Review the sample jobs to be removed (any real jobs you already added are preserved) and choose whether to clear or confirm starter profile evidence.
4. Click **Confirm and start trial**.

---

## 3. Creating Your Career Profile

Open **Career Profile** (`/profile`):
1. Fill in your **Name**, **Current role**, **Target roles** (comma-separated, e.g. `Technical Lead, Lead Backend Engineer, Engineering Manager`), **Target locations and work mode**, **Local time zone** (default `Asia/Kuala_Lumpur`), **Compensation preference**, and **Verified skills**.
2. Keep sensitive search notes in **Private eligibility and search notes** (excluded from all Heca exports).
3. Add **Verified evidence** items (Technical, Leadership, Domain, Eligibility) with concrete proof points.
4. Click **Save profile**. Meaningful edits increment your **Profile revision** (e.g. `Rev 1 -> Rev 2`) and mark existing scored jobs as `Stale` so you never rely on outdated scores.

---

## 4. Using Heca & Collecting Real Jobs

OS Career never connects to your inbox or calls AI APIs automatically. You stay in control:
1. Open **Sources & Import** (`/sources`) or **Career Profile** (`/profile`).
2. Click **Copy Job Discovery Prompt** (or **Copy for Heca** for a profile-only brief).
3. Review the preview box (confirming private notes, contact details, and unconfirmed samples are excluded; toggle compensation inclusion if desired).
4. Click **Copy prompt to clipboard** and paste it into Heca alongside your authorized Gmail job alerts from the last 7 days.
5. Heca returns a `schemaVersion: 1` JSON block plus batch totals (emails examined, links extracted, valid links, duplicates).

---

## 5. Importing Vacancies

Open **Sources & Import** (`/sources`):
1. Paste Heca's JSON (or tab-separated rows from Google Sheets) into **Job batch payload**, or click **Choose JSON file**.
2. Click **Preview import** to inspect **New**, **Changed**, **Unchanged**, **Rejected**, and **Conflict** rows before anything is saved.
3. If any row is rejected or conflicting, fix it in the editor and preview again (commit is blocked until errors are resolved).
4. Optionally select **Batch source type** (`Authorized Gmail job alerts` vs `Public job discovery`) and enter Heca's email/link/duplicate counts.
5. Click **Commit import**. Re-importing an existing job preserves your stage, notes, follow-up date, stage history, and feedback.

---

## 6. Reviewing Recommendations

Open **Opportunity Radar** (`/opportunities`):
- **Recommended tab:** Shows target roles first and adjacent roles second (in `Strong fit` or `Needs review` bands), excluding outside-target occupations, uncertain roles, low-priority scores, ineligible roles, samples, and already-rated items.
- **All jobs tab:** Shows every saved vacancy with its role alignment badge (`Target role`, `Adjacent role`, `Uncertain role`, `Outside target`) and a one-line explanation of why it qualified or was excluded.
- Click **Review fit** on any job to inspect requirement evidence, provisional/stale notices, and **Re-analyze with Heca** (generates an updated reassessment prompt without marking the job reassessed until new JSON is imported).

---

## 7. Tracking Applications & Recording Interview Progress

1. Click **Shortlist** on promising roles from Overview or Radar.
2. Apply manually on the employer's official site via **Open original listing** (tracking tokens are stripped automatically).
3. Open **Applications** (`/applications`) or the job detail modal to advance stages (`Shortlisted -> Applied -> Screening -> Interview -> Offer -> Accepted / Rejected / Withdrawn / Dismissed`).
4. Every stage change logs a timestamped event in **Stage history**.
5. Add **Follow-up dates** and **Working notes**. Follow-ups use your configured local time zone and automatically flag `Due today` and `Overdue` on the next local calendar day.

---

## 8. Measuring Job-Search Effectiveness (Phase 5 Pilot)

1. **Relevance (frozen top 10):** On `/opportunities`, click **Freeze eligible top roles** to lock up to 10 distinct qualified recommendations before rating them. Open each role and mark **Relevant** or **Not relevant** (with optional reason). Target: `>= 8/10` relevant with all 10 rated.
2. **Time savings:** On `/sources`, log **Manual baseline** sessions and **Assisted (Heca + OS Career)** sessions (minutes + unique jobs reviewed, including Heca prep and import time). Target: `>= 50%` time saved.
3. **Pilot Dashboard:** Check **Overview** (`/`) anytime to see pilot duration, email alert progress (`20–50` target), relevance, time saved, extraction precision, and real application/interview/offer/follow-up counts.

---

## 9. Creating and Restoring Backups

Because browser `localStorage` is tied to one device and browser profile:
1. Open **Sources & Import** (`/sources`) and click **Download workspace backup** regularly (or use the backup reminder banner on Overview).
2. Store the downloaded `.json` file safely outside any public repository.
3. To restore on another browser or after clearing data, click **Restore from backup file**, review the preview (candidate name, revision, job/evidence/event/trial counts), optionally export your current workspace first, and click **Confirm restore**.

---

## 12. Optional: Google Sign-In & Manual Gmail Job Alert Scan (v0.6.0)

OS Career continues to work completely offline in **Local guest mode**. If you configure your own local Google Cloud OAuth credentials (see `docs/Google-Cloud-Setup-Guide.md`), you can also enable optional Google sign-in and manual read-only Gmail job-alert scanning on the **Sources & Import** page:

1. **Sign in with Google (`openid email profile`):**
   - Click **Sign in with Google** in the **Google Sign-In & Manual Gmail Job Alert Scan** panel.
   - Your browser workspace is isolated to your Google account (`os-career-workspace-v2::acct::<ownerKey>`).
   - On first sign-in when a guest workspace already exists, download a guest backup first, then choose **Link existing guest workspace** or **Start empty account workspace**.
2. **Connect Gmail (Read-Only):**
   - Click **Connect Gmail (Read-Only)** to grant `gmail.readonly` on demand.
   - OS Career verifies the connected mailbox matches your signed-in Google email and stores the short-lived access token in browser memory only (reloading the page may require reconnecting).
3. **Run a Bounded Manual Scan:**
   - Choose your lookback window (default 7 days, max 30 days), job alert senders (LinkedIn, JobStreet/SEEK, Indeed, Glassdoor), optional Gmail label, optional explicit recruiter sender, and message cap (default 25, max 50).
   - Click **Scan Gmail alerts** (or **Cancel scan** anytime).
4. **Review Preview Before Import:**
   - Inspect the extracted candidates, duplicate count, and rejected links list.
   - Select the roles you want to import, optionally enter the number of manually confirmed valid links for pilot precision tracking, and click **Confirm & import** (or **Cancel (discard preview)** to leave your workspace and trial counts untouched).
   - Reimporting a title-only Gmail alert never overwrites an existing richer job description or verified Heca score.
5. **Disconnect Gmail or Sign Out:**
   - Click **Disconnect Gmail** to revoke the in-memory token without deleting already imported jobs. You can also manage permissions anytime at [https://myaccount.google.com/permissions](https://myaccount.google.com/permissions).
   - Click **Sign out** to clear your session, abort any running scan, clear in-memory Gmail tokens, and return to your separate local guest workspace.
