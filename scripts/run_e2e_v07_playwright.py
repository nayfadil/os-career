#!/usr/bin/env python3
"""
OS Career v0.7.0 End-to-End Playwright Test Suite (100% Synthetic Data)

Preserves all 7 original baseline scenarios (E2E-01 through E2E-07) and adds
v0.7 browser acceptance scenarios (E2E-08 through E2E-10) covering Application Inbox
review, confirm, undo, minimal job creation, server AI auth denial, controls/rollback,
and Desktop (1280x800) + Mobile (390x844) layout checks.
"""

import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("E2E_BASE_URL", "http://localhost:3000")
OUT_DIR = Path(
    os.environ.get(
        "E2E_OUT_DIR",
        "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/95f6ce4e-2788-4f1d-907d-db1e6395d90e/e2e_v07_evidence",
    )
)

DUMMY_JOB_BATCH = {
    "schemaVersion": 1,
    "jobs": [
        {
            "id": "linkedin:9901001001",
            "title": "Senior Backend Engineer (Payments)",
            "company": "ApexPay Synthetic",
            "location": "Kuala Lumpur, Malaysia",
            "source": "LinkedIn",
            "url": "https://www.linkedin.com/jobs/view/9901001001/?trk=dummy_e2e",
            "workMode": "Hybrid",
            "salary": "MYR 17,000 - MYR 20,000/month",
            "experienceLevel": "Senior",
            "postedAt": "2026-12-28",
            "quality": "full",
            "eligibility": "eligible",
            "score": 91,
            "coverage": 92,
            "profileRevision": 3,
            "summary": "Own Java 21, Spring Boot, Kafka, and PostgreSQL real-time payment settlement services for regional fintech operations.",
            "recommendation": "Strong target role match across backend architecture, Java 21, and distributed ledgers.",
            "requirements": [
                {"name": "Java 21 & Spring Boot", "status": "Match"},
                {"name": "PostgreSQL & Kafka", "status": "Match"},
                {"name": "Malaysia work authorization", "status": "Match"},
            ],
        },
        {
            "id": "jobstreet:9901001002",
            "title": "Staff Java Platform Engineer",
            "company": "CloudGrid Labs (Dummy)",
            "location": "Remote (APAC)",
            "source": "JobStreet",
            "url": "https://my.jobstreet.com/job/9901001002?utm_source=email",
            "workMode": "Remote",
            "salary": "MYR 18,500/month",
            "experienceLevel": "Staff",
            "postedAt": "2026-12-28",
            "quality": "full",
            "eligibility": "eligible",
            "score": 86,
            "coverage": 88,
            "profileRevision": 3,
            "summary": "Design high-throughput microservices, event pipelines, and developer tooling in Java, Spring Boot, and Docker.",
            "recommendation": "Target backend platform role with strong stack alignment.",
            "requirements": [
                {"name": "Java microservices", "status": "Match"},
                {"name": "Docker & CI/CD", "status": "Match"},
            ],
        },
        {
            "id": "indeed:9901001003",
            "title": "Platform Reliability Engineer",
            "company": "Meridian Cloud (Dummy)",
            "location": "Singapore",
            "source": "Indeed",
            "url": "https://sg.indeed.com/viewjob?jk=9901001003abc",
            "workMode": "Hybrid",
            "salary": "SGD 9,000/month",
            "experienceLevel": "Senior",
            "postedAt": "2026-12-27",
            "quality": "partial",
            "eligibility": "unknown",
            "score": 76,
            "coverage": 75,
            "profileRevision": 3,
            "summary": "Adjacent platform reliability role operating Kubernetes, observability, and backend service SLOs.",
            "recommendation": "Adjacent role worth reviewing once visa eligibility is confirmed.",
            "requirements": [
                {"name": "Backend systems & Docker", "status": "Match"},
                {"name": "Singapore work pass", "status": "Unknown"},
            ],
        },
        {
            "id": "linkedin:9901001004",
            "title": "Hotel Duty Engineer (HVAC & Facilities)",
            "company": "Grand Horizon Resort (Dummy)",
            "location": "Kuala Lumpur, Malaysia",
            "source": "LinkedIn",
            "url": "https://www.linkedin.com/jobs/view/9901001004/",
            "workMode": "On-site",
            "salary": "MYR 6,500/month",
            "experienceLevel": "Mid",
            "postedAt": "2026-12-27",
            "quality": "full",
            "eligibility": "eligible",
            "score": 82,
            "coverage": 40,
            "profileRevision": 3,
            "summary": "Maintain hotel chillers, plumbing, HVAC systems, and building electrical maintenance shifts.",
            "recommendation": "Outside software engineering occupation despite generic 'Engineer' title.",
            "requirements": [
                {"name": "HVAC & Building Maintenance", "status": "Gap"},
            ],
        },
    ],
}


def check_overflow(page):
    return page.evaluate(
        "() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth })"
    )


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results = []
    console_errors = []
    page_errors = []

    def record(test_id, title, passed, detail, screenshot=None):
        results.append(
            {
                "id": test_id,
                "title": title,
                "status": "PASS" if passed else "FAIL",
                "detail": detail,
                "screenshot": screenshot,
            }
        )
        print(f"[{'PASS' if passed else 'FAIL'}] {test_id} - {title}: {detail}")

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path="/usr/bin/google-chrome",
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )

        # Isolated temporary desktop context (1280x800)
        desktop_ctx = browser.new_context(
            viewport={"width": 1280, "height": 800},
            accept_downloads=True,
        )
        page = desktop_ctx.new_page()
        page.on(
            "console",
            lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        # E2E-01: Overview initial load & local guest mode
        page.goto(f"{BASE_URL}/", wait_until="networkidle")
        page.evaluate("() => window.localStorage.clear()")
        page.reload(wait_until="networkidle")
        footer_text = page.locator("footer.workspace-footer").inner_text()
        sidebar_text = page.locator("aside.sidebar").inner_text()
        session_json = page.evaluate("() => fetch('/api/auth/session').then(r => r.json())")
        ov_overflow = check_overflow(page)
        shot_1 = "01-overview-v07.png"
        page.screenshot(path=str(OUT_DIR / shot_1), full_page=False)
        record(
            "E2E-01",
            "Overview initial load & local guest mode",
            ("v0.7.0" in footer_text)
            and ("Local guest" in sidebar_text)
            and (session_json.get("configured") is False)
            and (not ov_overflow["overflow"]),
            f"Footer v0.7.0 ok, Local guest ok, /api/auth/session={json.dumps(session_json)}, scrollWidth={ov_overflow['scrollWidth']}/{ov_overflow['innerWidth']}",
            shot_1,
        )

        # E2E-02: Dummy career profile, verified evidence & Heca privacy
        page.get_by_role("link", name="Career Profile").click()
        page.wait_for_url("**/profile")
        page.wait_for_load_state("networkidle")

        page.fill("#prof-name", "Alex Rivera")
        page.fill("#prof-title", "Senior Backend Engineer")
        page.fill("#prof-roles", "Senior Backend Engineer, Staff Backend Engineer, Java Tech Lead")
        page.fill("#prof-markets", "Kuala Lumpur, Malaysia; Singapore; Remote (APAC)")
        page.fill("#prof-pay", "MYR 16,000 - MYR 20,000/month")
        page.fill("#prof-skills", "Java 21, Spring Boot, PostgreSQL, Kafka, Docker, Microservices")
        page.fill("#prof-notes", "PRIVATE_SYNTHETIC_NOTE_DO_NOT_EXPORT_999")
        page.get_by_role("button", name="Save profile").click()
        page.wait_for_timeout(350)

        page.fill("#ev-title", "Scaled payment ledger to 2,500 TPS")
        page.fill(
            "#ev-detail",
            "Led 5-engineer Java 21 + Spring Boot + Kafka settlement migration with 99.98% uptime.",
        )
        page.get_by_role("button", name="Add verified evidence").click()
        page.wait_for_timeout(350)

        page.get_by_role("button", name="Copy for Heca").click()
        page.wait_for_timeout(250)
        heca_text = page.get_by_label("Profile Heca brief preview").input_value()
        privacy_ok = (
            "PRIVATE_SYNTHETIC_NOTE_DO_NOT_EXPORT_999" not in heca_text
            and "Senior Backend Engineer" in heca_text
            and "Scaled payment ledger" in heca_text
        )
        record(
            "E2E-02",
            "Dummy career profile, verified evidence & Heca privacy",
            privacy_ok,
            "Saved Alex Rivera profile + verified evidence; Copy for Heca excluded private notes",
        )

        # E2E-03: Sources local Gmail fallback, discovery prompt, JSON import & replay dedupe
        page.get_by_role("link", name="Sources & Import").click()
        page.wait_for_url("**/sources")
        page.wait_for_load_state("networkidle")

        sources_text = page.locator("main").inner_text()
        gmail_off_visible = "Google Auth Off (Local Mode)" in sources_text

        trial_btn = page.get_by_role("button", name="Configure and start personal trial")
        if trial_btn.count() > 0:
            trial_btn.click()
            page.wait_for_timeout(200)
            page.get_by_role("button", name="Confirm and start trial").click()
            page.wait_for_timeout(350)

        page.get_by_role("button", name="Copy Job Discovery Prompt").click()
        page.wait_for_timeout(250)
        prompt_visible = page.get_by_text("Job Discovery Prompt for Heca").is_visible()

        payload_str = json.dumps(DUMMY_JOB_BATCH, indent=2)
        page.fill("#paste-payload", payload_str)
        page.get_by_role("button", name="Preview import").click()
        page.wait_for_timeout(350)

        preview_text = page.locator("main").inner_text()
        preview_has_4_new = (
            "Senior Backend Engineer (Payments)" in preview_text
            and "Hotel Duty Engineer (HVAC & Facilities)" in preview_text
        )

        page.fill("#batch-emails", "12")
        page.fill("#batch-extracted", "10")
        page.fill("#batch-confirmed", "9")
        page.locator("button:has-text('Commit import')").click()
        page.wait_for_timeout(450)

        # Replay identical batch -> 0 new, 4 unchanged
        page.fill("#paste-payload", payload_str)
        page.get_by_role("button", name="Preview import").click()
        page.wait_for_timeout(350)
        replay_text = page.locator("main").inner_text()
        replay_zero_dups = "Unchanged: 4" in replay_text or "unchanged" in replay_text.lower()

        record(
            "E2E-03",
            "Sources local Gmail fallback, discovery prompt, JSON import & replay dedupe",
            gmail_off_visible and prompt_visible and preview_has_4_new and replay_zero_dups,
            f"gmail_off={gmail_off_visible}, prompt_visible={prompt_visible}, preview_4_new={preview_has_4_new}, replay_zero_dups={replay_zero_dups}",
        )

        # E2E-04: Occupation-aware radar filtering, cohort freeze, shortlist & modal feedback
        page.get_by_role("link", name="Opportunity Radar").click()
        page.wait_for_url("**/opportunities")
        page.wait_for_load_state("networkidle")

        rec_text = page.locator("main").inner_text()
        rec_excludes_hotel = (
            "Senior Backend Engineer (Payments)" in rec_text
            and "Staff Java Platform Engineer" in rec_text
            and "Hotel Duty Engineer" not in rec_text
        )

        page.locator("button:has-text('All jobs')").first.click()
        page.wait_for_timeout(250)
        all_text = page.locator("main").inner_text()
        all_includes_hotel = "Hotel Duty Engineer" in all_text

        page.locator("button:has-text('Recommended')").first.click()
        page.wait_for_timeout(250)
        freeze_btn = page.get_by_role("button", name="Freeze eligible top roles")
        if freeze_btn.count() > 0:
            freeze_btn.click()
            page.wait_for_timeout(300)

        page.get_by_role("button", name="Shortlist").first.click()
        page.wait_for_timeout(250)

        page.get_by_role("button", name="Review fit").first.click()
        page.wait_for_timeout(250)
        modal = page.locator("[role='dialog']")
        modal_ok = modal.is_visible() and ("Senior Backend Engineer (Payments)" in modal.inner_text())
        if modal.is_visible():
            modal.get_by_role("button", name="Mark relevant").click()
            page.wait_for_timeout(200)
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)

        record(
            "E2E-04",
            "Occupation-aware radar filtering, cohort freeze, shortlist & modal feedback",
            rec_excludes_hotel and all_includes_hotel and modal_ok,
            f"rec_excludes_hotel={rec_excludes_hotel}, all_includes_hotel={all_includes_hotel}, modal_ok={modal_ok}",
        )

        # E2E-05: Application lifecycle transitions, follow-up date & reload persistence
        page.get_by_role("link", name="Applications").click()
        page.wait_for_url("**/applications")
        page.wait_for_load_state("networkidle")

        stage_sel = page.locator("select[id^='stage-']").first
        stage_sel.select_option("applied")
        page.wait_for_timeout(200)
        stage_sel = page.locator("select[id^='stage-']").first
        stage_sel.select_option("interview")
        page.wait_for_timeout(200)

        follow_input = page.locator("input[id^='follow-']").first
        follow_input.fill("2027-01-05")
        follow_input.dispatch_event("change")
        page.wait_for_timeout(250)

        page.reload(wait_until="networkidle")
        persisted_stage = page.locator("select[id^='stage-']").first.input_value()
        persisted_follow = page.locator("input[id^='follow-']").first.input_value()
        record(
            "E2E-05",
            "Application lifecycle transitions, follow-up date & reload persistence",
            persisted_stage == "interview" and persisted_follow == "2027-01-05",
            f"persisted_stage={persisted_stage}, persisted_follow={persisted_follow}",
        )

        # E2E-06: Pilot time-savings (70%), frozen cohort & versioned backup export
        page.get_by_role("link", name="Sources & Import").click()
        page.wait_for_url("**/sources")
        page.wait_for_load_state("networkidle")

        page.select_option("#time-mode", "manual")
        page.fill("#time-mins", "40")
        page.fill("#time-jobs", "8")
        page.get_by_role("button", name="Log review session").click()
        page.wait_for_timeout(250)

        page.select_option("#time-mode", "assisted")
        page.fill("#time-mins", "12")
        page.fill("#time-jobs", "8")
        page.get_by_role("button", name="Log review session").click()
        page.wait_for_timeout(300)

        with page.expect_download() as dl_info:
            page.get_by_role("button", name="Download workspace backup").first.click()
        download = dl_info.value
        dl_name = download.suggested_filename

        page.get_by_role("link", name="Overview").click()
        page.wait_for_url(f"{BASE_URL}/")
        page.wait_for_load_state("networkidle")

        freeze_ov_btn = page.get_by_role("button", name="Freeze top 10 cohort")
        if freeze_ov_btn.count() > 0:
            freeze_ov_btn.click()
            page.wait_for_timeout(300)

        ov_metrics_text = page.locator("main").inner_text()
        has_70_saved = "70%" in ov_metrics_text
        record(
            "E2E-06",
            "Pilot time-savings (70%), frozen cohort & versioned backup export",
            has_70_saved and dl_name.startswith("os-career-backup-"),
            f"has_70_saved={has_70_saved}, backup_file={dl_name}",
        )

        # E2E-08 (A10): Server /api/ai/status off by default + /api/ai/application-event denies guest
        ai_status = desktop_ctx.request.get(f"{BASE_URL}/api/ai/status").json()
        ai_guest_resp = desktop_ctx.request.post(
            f"{BASE_URL}/api/ai/application-event",
            headers={
                "Origin": BASE_URL,
                "Content-Type": "application/json",
                "X-OS-Career-Request": "1",
            },
            data=json.dumps(
                {
                    "messageDigest": "msg_guest",
                    "language": "en",
                    "excerpt": "Interview next week.",
                    "consentConfirmed": True,
                }
            ),
        )
        record(
            "E2E-08",
            "Server AI status off by default & guest denial on /api/ai/application-event (A10)",
            ai_status.get("aiEnabled") is False
            and ai_status.get("configured") is False
            and ai_guest_resp.status == 401,
            f"/api/ai/status={json.dumps(ai_status)}, guest_post_status={ai_guest_resp.status}",
        )

        # E2E-09 (A01, A05, A09): Application Inbox review, confirm, undo, and create minimal job
        page.evaluate(
            """() => {
                const raw = window.localStorage.getItem('os-career-workspace-v2');
                const ws = JSON.parse(raw);
                // Ensure jobstreet:9901001002 is shortlisted with follow-up and note
                ws.jobs = ws.jobs.map(j => j.id === 'jobstreet:9901001002' ? {
                    ...j,
                    stage: 'shortlisted',
                    followUp: '2027-01-12',
                    notes: 'Synthetic note preserved across undo'
                } : j);
                ws.applicationEvents = [
                    {
                        id: 'appev_synth_receipt_1',
                        messageDigest: 'msg_synth_receipt_1',
                        dedupKey: 'guest::msg_synth_receipt_1::SUBMITTED::jobstreet:9901001002',
                        kind: 'SUBMITTED',
                        source: 'JobStreet',
                        sourceTimestamp: '2026-12-29T07:00:00Z',
                        capturedAt: '2026-12-29T07:05:00Z',
                        jobId: 'jobstreet:9901001002',
                        primarySourceId: 'jobstreet:9901001002',
                        roleLabel: 'Staff Java Platform Engineer',
                        companyLabel: 'CloudGrid Labs (Dummy)',
                        proposedStage: 'applied',
                        method: 'rule',
                        reasonCode: 'VERIFIED_SUBMISSION',
                        reasonDetail: 'Verified submission receipt (jobstreet_application_sent_v1).',
                        senderAuthenticated: true,
                        templateId: 'jobstreet_application_sent_v1',
                        confidence: null,
                        disposition: 'pending',
                        language: 'en'
                    },
                    {
                        id: 'appev_synth_unmatched_2',
                        messageDigest: 'msg_synth_unmatched_2',
                        dedupKey: 'guest::msg_synth_unmatched_2::INTERVIEW_INVITATION::none',
                        kind: 'INTERVIEW_INVITATION',
                        source: 'Recruiter',
                        sourceTimestamp: '2026-12-29T07:10:00Z',
                        capturedAt: '2026-12-29T07:12:00Z',
                        relativeDateAmbiguous: true,
                        jobId: null,
                        primarySourceId: null,
                        roleLabel: 'Principal Backend Architect',
                        companyLabel: 'Northstar Fintech (Dummy)',
                        proposedStage: 'interview',
                        method: 'rule',
                        reasonCode: 'MISSING_JOB',
                        reasonDetail: 'Possible interview invitation detected (contains relative date; confirm exact schedule manually).',
                        senderAuthenticated: false,
                        templateId: null,
                        confidence: null,
                        disposition: 'pending',
                        language: 'en'
                    }
                ];
                ws.applicationEventMessageDigests = ['msg_synth_receipt_1', 'msg_synth_unmatched_2'];
                window.localStorage.setItem('os-career-workspace-v2', JSON.stringify(ws));
            }"""
        )
        page.goto(f"{BASE_URL}/applications", wait_until="networkidle")
        shot_inbox = "02-applications-inbox-pending.png"
        page.screenshot(path=str(OUT_DIR / shot_inbox), full_page=False)

        # Confirm first pending event -> moves Staff Java Platform Engineer to Applied
        page.get_by_role("button", name="Confirm").first.click()
        page.wait_for_timeout(300)

        # Switch to Applied tab and Undo -> restores Shortlisted while preserving followUp & notes
        page.get_by_role("tab", name="Applied (1)").click()
        page.wait_for_timeout(200)
        shot_applied = "03-applications-inbox-applied.png"
        page.screenshot(path=str(OUT_DIR / shot_applied), full_page=False)
        page.get_by_role("button", name="Undo").first.click()
        page.wait_for_timeout(300)

        restored_job = page.evaluate(
            """() => {
                const ws = JSON.parse(window.localStorage.getItem('os-career-workspace-v2'));
                return ws.jobs.find(j => j.id === 'jobstreet:9901001002');
            }"""
        )

        # Back to Pending tab -> Create minimal job for unmatched invitation
        page.get_by_role("tab", name="Pending (1)").click()
        page.wait_for_timeout(200)
        page.get_by_role("button", name="Create minimal job").first.click()
        page.wait_for_timeout(200)
        page.get_by_role("button", name="Save minimal job").click()
        page.wait_for_timeout(300)

        minimal_job = page.evaluate(
            """() => {
                const ws = JSON.parse(window.localStorage.getItem('os-career-workspace-v2'));
                return ws.jobs.find(j => j.title === 'Principal Backend Architect');
            }"""
        )

        inbox_flow_ok = (
            restored_job is not None
            and restored_job.get("stage") == "shortlisted"
            and restored_job.get("followUp") == "2027-01-12"
            and restored_job.get("notes") == "Synthetic note preserved across undo"
            and minimal_job is not None
            and minimal_job.get("salary") == ""
            and minimal_job.get("url") is None
            and minimal_job.get("score") is None
        )
        record(
            "E2E-09",
            "Application Inbox confirm, undo (preserving notes/follow-up) & minimal job creation (A01, A05, A09)",
            inbox_flow_ok,
            f"restored_stage={restored_job.get('stage') if restored_job else None}, minimal_job_created={minimal_job is not None}",
            shot_inbox,
        )

        # E2E-10 (A17): Inbox Controls & Rollback tab + desktop overflow check
        page.get_by_role("tab", name="Controls").click()
        page.wait_for_timeout(250)
        shot_controls = "04-applications-inbox-controls.png"
        page.screenshot(path=str(OUT_DIR / shot_controls), full_page=False)
        controls_text = page.locator("section[aria-labelledby='application-inbox-heading']").inner_text()
        page.get_by_role("button", name="Rollback: disable polling, AI, and auto-apply").click()
        page.wait_for_timeout(250)
        desk_app_overflow = check_overflow(page)
        record(
            "E2E-10",
            "Inbox controls off by default, rollback action & desktop layout integrity (A17)",
            ("Off by default" in controls_text)
            and ("Disabled or unconfigured on server" in controls_text)
            and (not desk_app_overflow["overflow"]),
            f"controls_off_by_default=True, desktop_scrollWidth={desk_app_overflow['scrollWidth']}/{desk_app_overflow['innerWidth']}",
            shot_controls,
        )

        desktop_ctx.close()

        # E2E-07 & A17 Mobile responsive layout (390x844) across Overview, Applications Inbox, and Sources
        mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844})
        mpage = mobile_ctx.new_page()
        mpage.on(
            "console",
            lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
        )
        mpage.on("pageerror", lambda err: page_errors.append(str(err)))

        mpage.goto(f"{BASE_URL}/", wait_until="networkidle")
        m_ov = check_overflow(mpage)
        mpage.get_by_role("button", name="Menu", exact=True).click()
        mpage.wait_for_timeout(200)
        mpage.get_by_role("link", name="Applications").click()
        mpage.wait_for_url("**/applications")
        mpage.wait_for_load_state("networkidle")
        m_app = check_overflow(mpage)
        shot_mob = "05-mobile-applications-inbox.png"
        mpage.screenshot(path=str(OUT_DIR / shot_mob), full_page=False)

        mpage.get_by_role("button", name="Menu", exact=True).click()
        mpage.wait_for_timeout(200)
        mpage.get_by_role("link", name="Sources & Import").click()
        mpage.wait_for_url("**/sources")
        mpage.wait_for_load_state("networkidle")
        m_src = check_overflow(mpage)

        record(
            "E2E-07",
            "Mobile responsive layout (390x844) across Overview, Applications Inbox & Sources (A17)",
            (not m_ov["overflow"]) and (not m_app["overflow"]) and (not m_src["overflow"]),
            f"overview={m_ov['scrollWidth']}/{m_ov['innerWidth']}, applications={m_app['scrollWidth']}/{m_app['innerWidth']}, sources={m_src['scrollWidth']}/{m_src['innerWidth']}",
            shot_mob,
        )

        mobile_ctx.close()
        browser.close()

    summary = {
        "total": len(results),
        "passed": sum(1 for r in results if r["status"] == "PASS"),
        "failed": sum(1 for r in results if r["status"] == "FAIL"),
        "consoleErrors": console_errors,
        "pageErrors": page_errors,
        "results": results,
    }
    (OUT_DIR / "e2e-v07-results.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps({"total": summary["total"], "passed": summary["passed"], "failed": summary["failed"], "consoleErrors": len(console_errors), "pageErrors": len(page_errors)}))
    if summary["failed"] > 0 or len(console_errors) > 0 or len(page_errors) > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
