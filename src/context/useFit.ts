"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceState } from "@/types/career";
import { fitInput, fitKey, withFit } from "@/lib/jobFit";

type Mode = "off" | "ready" | "batch" | "auto";

export function useFit(state: WorkspaceState, synced: boolean, identity: string | null,
  current: React.RefObject<WorkspaceState>, version: React.RefObject<string | null>,
  commit: (update: (prev: WorkspaceState) => WorkspaceState) => boolean) {
  const [mode, setMode] = useState<Mode>("off");
  const [message, setMessage] = useState("");
  const [usage, setUsage] = useState("");
  const running = useRef<AbortController | null>(null);
  const change = useCallback((next: Mode) => {
    running.current?.abort();
    setMode(next);
    setMessage("");
  }, []);

  const candidates = useMemo(() => state.jobs
    .filter(job => !job.mock && ["discovered","shortlisted"].includes(job.stage) &&
      (job.stale || (job.score === null && (!job.fitKey || job.profileRevision !== state.profile.revision))))
    .map(job => ({job, input: fitInput(state.profile, job)})), [state.jobs, state.profile]);
  const queue = useMemo(() => candidates.filter(item => item.input), [candidates]);

  useEffect(() => {
    if (!identity || !synced || (mode !== "batch" && mode !== "auto")) return;
    const next = queue[0];
    if (!next?.input) {
      if (mode === "batch") setMode("ready");
      return;
    }
    const { job, input } = next;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const base = version.current;
    const stale = () => signal.aborted || current.current !== state || base !== version.current;
    // Wait for each result to be acknowledged by storage before taking another job.
    const run = async () => {
      try {
        const key = await fitKey(input!);
        if (stale()) return;
        if (job.fitKey === key) {
          commit(prev => ({...prev, jobs: prev.jobs.map(j => j.id === job.id ?
            {...j, stale: false, profileRevision: prev.profile.revision} : j)}));
          return;
        }
        setMessage("Analyzing " + job.title);
        const res = await fetch("/api/ai/job-fit", {
          method: "POST", signal, headers: {"Content-Type":"application/json",
            "X-Fit-Consent":"profile-v1", "X-Fit-Identity":identity, "If-Match":base ?? "new"},
          body: JSON.stringify({ id:job.id, key }),
        });
        const data = await res.json();
        if (stale()) return;
        if (!res.ok || data.key !== key) {
          setMessage(data.error || "Could not validate this result.");
          setMode("ready");
          return;
        }
        setUsage(data.used + "/" + data.limit + " requests today (UTC)");
        setMessage(job.title + (data.result ? " · " + data.result.score + "/100" : " · Insufficient data"));
        commit(prev => ({...prev, jobs: prev.jobs.map(j => j.id !== job.id ? j :
          withFit(j, data.result, key, prev.profile.revision, new Date().toISOString()))}));
      } catch {
        if (!stale()) {
          setMessage("Connection failed. Review and retry.");
          setMode("ready");
        }
      }
    };
    const timer = window.setTimeout(run, 400);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [commit, current, identity, mode, queue, state, synced, version]);

  return {mode, change, message, usage, count: queue.length, skipped: candidates.length - queue.length,
    preview: queue[0]?.input};
}
