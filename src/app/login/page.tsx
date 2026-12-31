"use client";

import React, { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BrandMark } from "@/components/BrandMark";

function LoginForm() {
  const searchParams = useSearchParams();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawNext = searchParams.get("next") || "/";
  const safeNext =
    rawNext.startsWith("/") && !rawNext.startsWith("//") && rawNext !== "/login"
      ? rawNext
      : "/";

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);

    if (!username.trim() || !password.trim()) {
      setError("Enter both username and today's daily password.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/static/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password: password.trim() }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setError(
          payload?.error ||
            "Invalid credentials. Run `pnpm gen:password` to generate today's password."
        );
        return;
      }

      window.location.assign(safeNext);
    } catch {
      setError("Could not reach the login server. Check that OS Career is running.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      id="main-content"
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 20,
        background: "var(--canvas)",
      }}
    >
      <section
        className="panel panel-pad"
        style={{ width: "100%", maxWidth: 420, display: "grid", gap: 18 }}
        aria-labelledby="static-login-heading"
      >
        <div style={{ display: "grid", gap: 8 }}>
          <BrandMark />
          <h1 id="static-login-heading" style={{ fontSize: "1.35rem", marginTop: 4 }}>
            Workspace Sign-In
          </h1>
          <p className="small muted">
            Protected by a dynamic daily password (based on tomorrow&apos;s date,{" "}
            <code>date + 1</code>). Generate today&apos;s password locally with{" "}
            <code>pnpm gen:password</code>.
          </p>
        </div>

        {error && (
          <div className="alert-banner alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "grid", gap: 14 }}>
          <div className="field-group">
            <label htmlFor="static-login-username">Username</label>
            <input
              id="static-login-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label htmlFor="static-login-password">Today&apos;s dynamic password</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="static-login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="OSC-YYYYMMDD-XXXXXX"
                required
                style={{ flex: 1 }}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
          <p className="small muted">Loading sign-in...</p>
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
