import type { CandidateProfile, JobOpportunity, RequirementEvidence } from "../types/career.ts";
import { sanitizeExcerptForAi } from "./aiSanitizer.ts";

function clean(value: string) {
  const result = sanitizeExcerptForAi(value);
  return result.safeToSend ? result.excerpt : "";
}

// Explicit allowlist. Neither workspace backups nor email excerpts belong in a fit prompt.
export function fitInput(profile: CandidateProfile, job: JobOpportunity) {
  const evidence = profile.evidenceItems.filter(e => !e.mock && e.verifiedAt && e.detail.trim())
    .map(e => clean(e.title + " — " + e.detail)).filter(Boolean).slice(0, 20);
  if (/^(?:Extracted from .* alert email|Title-only link extracted)/i.test(job.summary.trim())) return null;
  const safe = sanitizeExcerptForAi(job.summary, 8000);
  const description = safe.safeToSend ? safe.excerpt : "";
  if (!profile.sampleConfirmed || !evidence.length || job.mock || job.quality === "unavailable" ||
      description.length < 120 || !clean(job.title)) return null;
  return {
    profile: { title: clean(profile.title), roles: clean(profile.roles), skills: clean(profile.skills),
      markets: clean(profile.markets), evidence },
    job: { title: clean(job.title), location: clean(job.location), mode: clean(job.workMode),
      level: clean(job.experienceLevel), description },
  };
}

export type FitInput = NonNullable<ReturnType<typeof fitInput>>;

export async function fitKey(input: FitInput) {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

export function parseFit(raw: string, input: FitInput) {
  const result = JSON.parse(raw);
  if (!result || !Array.isArray(result.checks) || result.checks.length > 12) throw Error("Invalid checks");
  if (result.checks.length < 2) return null;
  const labels = new Set<string>();
  const requirements: RequirementEvidence[] = result.checks.map((row: Record<string, unknown>) => {
    const { label, status, ref } = row;
    if (typeof label !== "string" || label.trim().length < 3 || label.length > 160 ||
        !input.job.description.includes(label) || labels.has(label.trim().toLowerCase()) ||
        (status !== "match" && status !== "gap" && status !== "unknown" && status !== "review")) throw Error("Invalid requirement");
    labels.add(label.trim().toLowerCase());
    const fact = typeof ref === "number" && Number.isInteger(ref) ? input.profile.evidence[ref] : undefined;
    if ((status === "match" || status === "review") ? !fact : ref !== null) throw Error("Invalid evidence");
    return { label, status, evidence: fact || (status === "gap" ? "No supporting evidence found" : "Needs verification") };
  });
  const count = (status: string) => requirements.filter(r => r.status === status).length;
  const coverage = Math.floor(100 * (requirements.length - count("unknown")) / requirements.length);
  if (coverage < 50) return null;
  const score = Math.floor(100 * (count("match") + count("review") / 2) / requirements.length);
  const suggestion = [result.reason, result.cvTip].map(value => {
    if (typeof value !== "string" || !clean(value)) throw Error("Missing explanation");
    return clean(value).slice(0, 350);
  });
  return { score, coverage, requirements, recommendation: suggestion[0] + " · CV tip: " + suggestion[1] };
}

export type Assessment = NonNullable<ReturnType<typeof parseFit>>;
export function withFit(job: JobOpportunity, result: Assessment | null, key: string, revision: number, at: string): JobOpportunity {
  const history = [...(job.analysisHistory ?? [])];
  if (job.score !== null || job.recommendation) history.push({
    score: job.score, coverage: job.coverage, profileRevision: job.profileRevision ?? null,
    quality: job.quality, eligibility: job.eligibility, recommendation: job.recommendation,
    analyzedAt: job.fitAt ?? at,
  });
  return { ...job, ...(result ?? { score: null, coverage: null, recommendation: "Insufficient data", requirements: [] }),
    profileRevision: revision, stale: false, fitKey: key, fitAt: at, analysisHistory: history };
}
