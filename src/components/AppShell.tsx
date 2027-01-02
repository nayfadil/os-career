"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AddOpportunityModal } from "@/components/AddOpportunityModal";
import { BrandMark } from "@/components/BrandMark";
import { JobDetailModal } from "@/components/JobDetailModal";
import { useWorkspace } from "@/context/WorkspaceContext";
import { ACTIVE_FUNNEL_STAGES, isFollowUpOverdue } from "@/lib/jobService";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/opportunities", label: "Opportunity Radar" },
  { href: "/applications", label: "Applications" },
  { href: "/profile", label: "Career Profile" },
  { href: "/sources", label: "Sources & Import" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    state,
    authSession,
    isLoading,
    syncStatus, retrySync, discardDraft,
    storageError,
    corruptedRaw,
    dismissStorageError,
    exportCorruptedRaw,
    exportWorkspace,
    hasMockData,
    localTodayIso,
    openAddModal,
    toastMessage,
  } = useWorkspace();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [staticAuthActive, setStaticAuthActive] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (pathname === "/login") return;
    let cancelled = false;
    fetch("/api/auth/static/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { enabled?: boolean; authenticated?: boolean } | null) => {
        if (!cancelled && data) {
          setStaticAuthActive(Boolean(data.enabled && data.authenticated));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  if (pathname === "/login") {
    return <>{children}</>;
  }

  const handleStaticLogout = async () => {
    try {
      await fetch("/api/auth/static/logout", { method: "POST" });
    } catch {
      // Redirect to /login even on network error
    }
    window.location.assign("/login");
  };

  const currentNav = NAV_ITEMS.find((item) => item.href === pathname) ?? NAV_ITEMS[0];
  const overdueCount = state.jobs.filter(
    (j) =>
      ACTIVE_FUNNEL_STAGES.includes(j.stage) &&
      isFollowUpOverdue(j.followUp, localTodayIso)
  ).length;
  const initials = (state.profile.name || "ME")
    .split(/\s+/)
    .map((p) => p[0] || "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="shell">
        {drawerOpen && (
          <div
            className="drawer-backdrop"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
        )}

        <aside
          id="primary-sidebar"
          className={`sidebar ${drawerOpen ? "sidebar-open" : ""}`}
          aria-label="Workspace navigation"
        >
          <div className="sidebar-top">
            <BrandMark />
            <button
              type="button"
              className="btn btn-secondary drawer-close"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
            >
              Close
            </button>
          </div>

          <nav className="nav-list" aria-label="Main sections">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${active ? "nav-link-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  <span>{item.label}</span>
                  {item.href === "/applications" && overdueCount > 0 && (
                    <span className="nav-count-warn" aria-label={`${overdueCount} overdue follow-ups`}>
                      {overdueCount} due
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="sidebar-foot" style={{ flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
              <div className="avatar-badge" aria-hidden="true">
                {initials || "ME"}
              </div>
              <div className="sidebar-foot-meta">
                <strong className="sidebar-user">{state.profile.name || "Candidate"}</strong>
                <span className="small muted">
                  Rev {state.profile.revision} ·{" "}
                  {authSession.authenticated && authSession.user
                    ? authSession.user.email
                    : "Local guest"}
                </span>
              </div>
            </div>
            {staticAuthActive && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: "100%" }}
                onClick={() => void handleStaticLogout()}
              >
                Sign out
              </button>
            )}
          </div>
        </aside>

        <div className="main-column">
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="btn btn-secondary menu-trigger"
                aria-expanded={drawerOpen}
                aria-controls="primary-sidebar"
                onClick={() => setDrawerOpen((v) => !v)}
              >
                Menu
              </button>
              <span className="crumb" aria-label="Current section">
                Workspace / <strong>{currentNav.label}</strong>
              </span>
            </div>

            <div className="topbar-right">
              {hasMockData && (
                <span className="sample-pill" role="note">
                  Sample data active
                </span>
              )}
              <button type="button" className="btn btn-primary" onClick={openAddModal}>
                Add opportunity
              </button>
            </div>
          </header>

          <main id="main-content" className="content" tabIndex={-1}>
            <div role="status" className="badge-row">
              Workspace · {syncStatus}
              {["Unsaved", "Unavailable"].includes(syncStatus) && (
                <button className="btn btn-secondary" onClick={retrySync}>Retry sync</button>
              )}
              {syncStatus === "Conflict" && <>
                Server version or account changed. Export this draft before reloading and reconciling edits.
                <button className="btn btn-secondary" onClick={exportWorkspace}>Export draft</button>
                <button className="btn btn-secondary" onClick={discardDraft}>Discard draft and reload</button>
              </>}
            </div>
            {storageError && (
              <div className="alert-banner alert-error" role="alert">
                <div>
                  <strong>Storage recovery required:</strong> {storageError}
                </div>
                <div className="badge-row">
                  {corruptedRaw && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={exportCorruptedRaw}
                    >
                      Download raw stored data
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={exportWorkspace}
                  >
                    Export current backup
                  </button>
                  <Link href="/sources" className="btn btn-secondary">
                    Open Restore in Sources
                  </Link>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={dismissStorageError}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {isLoading ? (
              <section className="loading-panel" aria-live="polite" aria-busy="true">
                <p>{syncStatus === "Unavailable"
                  ? "Workspace unavailable. Check your connection, login and owner access."
                  : "Loading your career workspace..."}</p>
              </section>
            ) : (
              <div inert={syncStatus === "Conflict"} style={{ display: "contents" }}>{children}</div>
            )}
          </main>

          <footer className="workspace-footer">
            <span>
              OS Career v0.7.0 private workspace (trusted single-user device). Never store passwords,
              raw mail bodies, or private CV files here.
            </span>
          </footer>
        </div>
      </div>

      <JobDetailModal />
      <AddOpportunityModal />

      <div className="toast" role="status" aria-live="polite" hidden={!toastMessage}>
        {toastMessage}
      </div>
    </>
  );
}
