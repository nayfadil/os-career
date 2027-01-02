"use client";
import { useWorkspace } from "@/context/WorkspaceContext";

export function FitPanel() {
  const { fit, authSession, syncStatus, aiServerStatus } = useWorkspace();
  const enabled = authSession.authenticated && aiServerStatus.fitEnabled;
  const running = fit.mode === "auto" || fit.mode === "batch";
  return <section className="panel panel-pad" style={{marginBottom:16}} aria-label="AI job matching">
    <h2>AI job matching</h2>
    <p>{fit.count} ready · {fit.skipped} insufficient data · {fit.usage || "No requests recorded in this tab"}</p>
    <p className="small muted">Checks unassessed or outdated opportunities in Discovered and Shortlisted.
      Requires verified evidence and at least 120 characters of job description. Your application stage stays unchanged.</p>
    {!enabled ? <p>{authSession.authenticated ? "Server matching disabled or unconfigured." :
      "Sign in with the owner Google account in Sources to run matching."}</p> : <>
      {fit.preview && <details><summary>Preview next redacted input</summary>
        <pre style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{JSON.stringify(fit.preview,null,2)}</pre></details>}
      <label style={{display:"block",marginBlock:12}}>
        <input type="checkbox" checked={fit.mode !== "off"}
          onChange={e => fit.change(e.target.checked ? "ready" : "off")}/> Allow this tab to send role, skills, markets,
        up to 20 verified evidence items and job details to the configured AI provider for matching.
        Check free text for sensitive details. Each analysis may cost money.
      </label>
      <div className="badge-row">
        {running ? <button className="btn btn-secondary" onClick={() => fit.change("ready")}>Stop matching</button> :
          <><button className="btn btn-primary" disabled={!fit.count || fit.mode === "off" || syncStatus !== "Synced"}
            onClick={() => fit.change("batch")}>Analyze all ready jobs</button>
          <button className="btn btn-secondary" disabled={fit.mode === "off" || syncStatus !== "Synced"}
            onClick={() => fit.change("auto")}>Auto-match existing and new jobs</button></>}
      </div>
      <p role="status">{fit.mode === "auto" ? "Auto-match on until reload · " : ""}{fit.message}</p>
    </>}
  </section>;
}
