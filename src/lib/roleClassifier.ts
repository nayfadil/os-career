import { compareJobsByRank, getDecisionBand } from "./jobService.ts";
import type { CandidateProfile, DecisionBand, JobOpportunity } from "../types/career.ts";

export type RoleAlignment = "target" | "adjacent" | "uncertain" | "outside";

export type OccupationFamily =
  | "software_leadership"
  | "software_backend_ic"
  | "analyst_finance_data"
  | "facilities_maintenance"
  | "operations_coordinator"
  | "unknown";

export type ExclusionReasonKey =
  | "outside_target"
  | "uncertain_role"
  | "low_priority"
  | "unassessed_or_stale"
  | "ineligible"
  | "closed_stage"
  | "sample_record"
  | "already_rated";

export interface RoleClassification {
  alignment: RoleAlignment;
  detectedFamily: OccupationFamily;
  reason: string;
  matchedProfileRole: string | null;
  profileConfigured: boolean;
}

export interface EvaluatedRecommendation {
  job: JobOpportunity;
  decisionBand: DecisionBand;
  role: RoleClassification;
  isRecommended: boolean;
  isProvisional: boolean;
  exclusionReasons: ExclusionReasonKey[];
  explanation: string;
}

export interface RecommendationSelection {
  profileConfigured: boolean;
  recommended: EvaluatedRecommendation[];
  allEvaluated: EvaluatedRecommendation[];
  excludedCounts: Record<ExclusionReasonKey, number>;
}

const EXCLUSION_KEYS: ExclusionReasonKey[] = [
  "outside_target",
  "uncertain_role",
  "low_priority",
  "unassessed_or_stale",
  "ineligible",
  "closed_stage",
  "sample_record",
  "already_rated",
];

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2010-\u2015\-_/|(),.:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasAnyPhrase(text: string, phrases: readonly string[]): boolean {
  for (const phrase of phrases) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escaped}\\b`, "i");
    if (regex.test(text)) return true;
  }
  return false;
}

const SOFTWARE_TECH_SIGNALS = [
  "java",
  "spring boot",
  "spring framework",
  "backend",
  "back end",
  "microservices",
  "rest api",
  "rest apis",
  "graphql",
  "distributed systems",
  "software engineering",
  "software development",
  "software architecture",
  "backend architecture",
  "postgresql",
  "mysql",
  "redis",
  "kafka",
  "kubernetes",
  "docker",
  "aws",
  "gcp",
  "azure",
  "golang",
  "node js",
  "typescript",
  "python",
  "kotlin",
  "scala",
  "data engineering",
  "data pipeline",
  "platform engineering",
  "cloud infrastructure",
  "api development",
  "payment services",
  "payment integrations",
  "event driven",
  "ci cd",
  "sre",
  "devops",
] as const;

const SOFTWARE_LEADERSHIP_TITLE_PHRASES = [
  "technical lead",
  "tech lead",
  "lead backend",
  "backend lead",
  "backend tech lead",
  "lead java",
  "java lead",
  "java technical lead",
  "lead software engineer",
  "software engineering manager",
  "engineering manager",
  "head of engineering",
  "vp of engineering",
  "vp engineering",
  "director of engineering",
  "platform engineering lead",
  "platform lead",
  "data engineering lead",
  "lead platform engineer",
  "lead data engineer",
  "engineering lead",
] as const;

const SOFTWARE_IC_TITLE_PHRASES = [
  "senior backend engineer",
  "senior backend developer",
  "backend engineer",
  "backend developer",
  "java developer",
  "java engineer",
  "senior java",
  "staff software engineer",
  "staff backend engineer",
  "staff engineer",
  "principal software engineer",
  "principal backend engineer",
  "principal engineer",
  "senior software engineer",
  "software engineer",
  "software developer",
  "platform engineer",
  "data engineer",
  "distributed systems engineer",
  "full stack engineer",
  "full stack developer",
  "site reliability engineer",
] as const;

const ANALYST_TITLE_PHRASES = [
  "finance analyst",
  "financial analyst",
  "fp a analyst",
  "fpa analyst",
  "business analyst",
  "data analyst",
  "credit analyst",
  "risk analyst",
  "investment analyst",
  "accounting analyst",
  "treasury analyst",
  "budget analyst",
  "commercial analyst",
  "reporting analyst",
] as const;

const ANALYST_CONTEXT_PHRASES = [
  "financial modeling",
  "general ledger",
  "accounts payable",
  "accounts receivable",
  "budgeting and forecasting",
  "variance analysis",
  "financial statements",
  "balance sheet",
  "p l",
  "profit and loss",
  "cost accounting",
  "reconciliation",
] as const;

const FACILITIES_TITLE_PHRASES = [
  "duty engineer",
  "maintenance engineer",
  "building engineer",
  "facilities engineer",
  "facility engineer",
  "hotel engineer",
  "chief engineer hotel",
  "hvac engineer",
  "plant engineer",
  "mechanical maintenance",
  "electrical maintenance",
  "shift engineer",
  "property engineer",
  "maintenance technician",
] as const;

const FACILITIES_CONTEXT_PHRASES = [
  "hotel maintenance",
  "preventive maintenance",
  "building maintenance",
  "hvac",
  "plumbing",
  "chiller",
  "boiler",
  "guest rooms",
  "housekeeping",
  "facility operations",
  "property maintenance",
  "electrical wiring",
  "mechanical equipment",
] as const;

const NON_SW_COORDINATOR_TITLE_PHRASES = [
  "waste coordinator",
  "waste data coordinator",
  "waste program coordinator",
  "waste management coordinator",
  "sustainability coordinator",
  "environmental coordinator",
  "recycling coordinator",
  "administrative coordinator",
  "office coordinator",
  "operations coordinator",
  "logistics coordinator",
  "supply chain coordinator",
  "procurement coordinator",
  "hr coordinator",
  "human resources",
  "account executive",
  "sales representative",
  "marketing manager",
  "customer success manager",
  "project coordinator",
] as const;

const NON_SW_COORDINATOR_CONTEXT_PHRASES = [
  "waste collection",
  "waste reduction",
  "waste diversion",
  "waste program",
  "waste tracking",
  "recycling program",
  "landfill",
  "composting",
  "municipal waste",
  "sustainability reporting",
  "office administration",
] as const;

interface ParsedProfileTarget {
  raw: string;
  family: OccupationFamily;
}

export function parseProfileRoleTargets(rolesText: string): ParsedProfileTarget[] {
  if (!rolesText || !rolesText.trim()) return [];
  const parts = rolesText
    .split(/[,;\n/|]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const targets: ParsedProfileTarget[] = [];
  for (const part of parts) {
    const norm = normalizeText(part);
    if (!norm) continue;
    if (hasAnyPhrase(norm, SOFTWARE_LEADERSHIP_TITLE_PHRASES)) {
      targets.push({ raw: part, family: "software_leadership" });
    } else if (hasAnyPhrase(norm, SOFTWARE_IC_TITLE_PHRASES)) {
      targets.push({ raw: part, family: "software_backend_ic" });
    } else if (hasAnyPhrase(norm, ANALYST_TITLE_PHRASES)) {
      targets.push({ raw: part, family: "analyst_finance_data" });
    } else if (hasAnyPhrase(norm, FACILITIES_TITLE_PHRASES)) {
      targets.push({ raw: part, family: "facilities_maintenance" });
    } else if (hasAnyPhrase(norm, NON_SW_COORDINATOR_TITLE_PHRASES)) {
      targets.push({ raw: part, family: "operations_coordinator" });
    }
  }
  return targets;
}

function detectJobOccupation(job: JobOpportunity): {
  family: OccupationFamily;
  conflicting: boolean;
  ambiguous: boolean;
} {
  const titleNorm = normalizeText(job.title || "");
  const reqLabelsNorm = normalizeText((job.requirements ?? []).map((r) => r.label).join(" "));
  const summaryNorm = normalizeText(job.summary || "");
  const contextNorm = `${summaryNorm} ${reqLabelsNorm}`.trim();

  const swTechCount = SOFTWARE_TECH_SIGNALS.filter((sig) =>
    hasAnyPhrase(`${titleNorm} ${contextNorm}`, [sig])
  ).length;
  const hasStrongSwContext = swTechCount >= 2 || hasAnyPhrase(contextNorm, [
    "spring boot",
    "backend architecture",
    "software engineering",
    "distributed systems",
    "microservices",
    "rest api",
    "rest apis",
    "backend services",
    "software development",
    "data engineering",
    "platform engineering",
  ]);

  const isFacilitiesTitle = hasAnyPhrase(titleNorm, FACILITIES_TITLE_PHRASES);
  const isFacilitiesContext = hasAnyPhrase(contextNorm, FACILITIES_CONTEXT_PHRASES);

  const isAnalystTitle =
    hasAnyPhrase(titleNorm, ANALYST_TITLE_PHRASES) ||
    (hasAnyPhrase(titleNorm, ["analyst"]) &&
      hasAnyPhrase(titleNorm, [
        "finance",
        "financial",
        "business",
        "accounting",
        "treasury",
        "budget",
        "credit",
        "risk",
        "commercial",
      ]));
  const isAnalystContext = hasAnyPhrase(contextNorm, ANALYST_CONTEXT_PHRASES);

  const isCoordinatorTitle =
    hasAnyPhrase(titleNorm, NON_SW_COORDINATOR_TITLE_PHRASES) ||
    (hasAnyPhrase(titleNorm, ["coordinator"]) &&
      hasAnyPhrase(titleNorm, [
        "waste",
        "sustainability",
        "environmental",
        "recycling",
        "administrative",
        "office",
        "logistics",
        "procurement",
        "program",
      ]));
  const isCoordinatorContext = hasAnyPhrase(contextNorm, NON_SW_COORDINATOR_CONTEXT_PHRASES);

  const isSwLeadTitle = hasAnyPhrase(titleNorm, SOFTWARE_LEADERSHIP_TITLE_PHRASES);
  const isSwIcTitle = hasAnyPhrase(titleNorm, SOFTWARE_IC_TITLE_PHRASES);

  // Explicit non-software occupations take precedence when title is non-software
  if (isFacilitiesTitle || (isFacilitiesContext && !isSwLeadTitle && !isSwIcTitle)) {
    return { family: "facilities_maintenance", conflicting: false, ambiguous: false };
  }

  if (isCoordinatorTitle || (isCoordinatorContext && !isSwLeadTitle && !isSwIcTitle)) {
    return { family: "operations_coordinator", conflicting: false, ambiguous: false };
  }

  if (isAnalystTitle) {
    // Even if an analyst role mentions SQL/Python/Java once, an analyst title belongs to analyst family
    return { family: "analyst_finance_data", conflicting: false, ambiguous: false };
  }

  // Software leadership title: verify it is not contradicted by hotel/facilities/accounting-only context
  if (isSwLeadTitle) {
    if (isFacilitiesContext || (isAnalystContext && !hasStrongSwContext)) {
      return { family: "unknown", conflicting: true, ambiguous: true };
    }
    // Generic "engineering manager" or "engineering lead" requires software context OR software title qualifiers
    const titleHasSwQualifier = hasAnyPhrase(titleNorm, [
      "java",
      "backend",
      "back end",
      "software",
      "platform",
      "data engineering",
      "technical lead",
      "tech lead",
    ]);
    if (titleHasSwQualifier || hasStrongSwContext || swTechCount >= 1) {
      return { family: "software_leadership", conflicting: false, ambiguous: false };
    }
    // Bare "Engineering Manager" with zero description/tech signals -> uncertain unless software context exists
    if (!contextNorm) {
      return { family: "unknown", conflicting: false, ambiguous: true };
    }
    // Common product/engineering team management phrasing
    if (hasAnyPhrase(contextNorm, ["engineers", "engineering team", "product team", "hiring", "delivery"])) {
      return { family: "software_leadership", conflicting: false, ambiguous: false };
    }
    return { family: "unknown", conflicting: false, ambiguous: true };
  }

  // Software IC / Senior / Staff / Principal titles
  if (isSwIcTitle) {
    if (isFacilitiesContext) {
      return { family: "facilities_maintenance", conflicting: true, ambiguous: false };
    }
    const bareStaffOrPrincipal =
      (hasAnyPhrase(titleNorm, ["staff engineer", "principal engineer"]) &&
        !hasAnyPhrase(titleNorm, ["software", "backend", "java", "platform", "data"])) &&
      !hasStrongSwContext;
    if (bareStaffOrPrincipal) {
      return { family: "unknown", conflicting: false, ambiguous: true };
    }
    return { family: "software_backend_ic", conflicting: false, ambiguous: false };
  }

  // Generic "lead" or "manager" titles without software qualifiers
  if (hasAnyPhrase(titleNorm, ["lead", "team lead", "manager", "specialist", "consultant"])) {
    if (isAnalystContext && !hasStrongSwContext) {
      return { family: "analyst_finance_data", conflicting: false, ambiguous: false };
    }
    return { family: "unknown", conflicting: false, ambiguous: true };
  }

  if (isAnalystContext && !hasStrongSwContext) {
    return { family: "analyst_finance_data", conflicting: false, ambiguous: false };
  }

  return { family: "unknown", conflicting: false, ambiguous: true };
}

export function classifyJobRole(
  job: JobOpportunity,
  profile: CandidateProfile
): RoleClassification {
  const targets = parseProfileRoleTargets(profile.roles);
  if (targets.length === 0) {
    return {
      alignment: "uncertain",
      detectedFamily: "unknown",
      reason: "Target roles are not configured in Career Profile; using legacy ranking.",
      matchedProfileRole: null,
      profileConfigured: false,
    };
  }

  const targetFamilies = new Set(targets.map((t) => t.family));
  const detected = detectJobOccupation(job);

  if (detected.conflicting) {
    return {
      alignment: "uncertain",
      detectedFamily: detected.family,
      reason: "Title and description contain conflicting occupation signals; review manually.",
      matchedProfileRole: null,
      profileConfigured: true,
    };
  }

  if (detected.family === "unknown" || detected.ambiguous) {
    return {
      alignment: "uncertain",
      detectedFamily: "unknown",
      reason: "Role scope is ambiguous or lacks clear occupation details; review manually.",
      matchedProfileRole: null,
      profileConfigured: true,
    };
  }

  // Direct target family match
  if (targetFamilies.has(detected.family)) {
    const matched = targets.find((t) => t.family === detected.family)?.raw ?? null;
    return {
      alignment: "target",
      detectedFamily: detected.family,
      reason: matched
        ? `Matches target role family (${matched}).`
        : "Matches your configured target role family.",
      matchedProfileRole: matched,
      profileConfigured: true,
    };
  }

  // Adjacent software tracks: software_leadership <-> software_backend_ic
  if (
    detected.family === "software_backend_ic" &&
    targetFamilies.has("software_leadership")
  ) {
    return {
      alignment: "adjacent",
      detectedFamily: detected.family,
      reason: "Adjacent senior/staff backend engineering role related to your target lead roles.",
      matchedProfileRole: targets.find((t) => t.family === "software_leadership")?.raw ?? null,
      profileConfigured: true,
    };
  }

  if (
    detected.family === "software_leadership" &&
    targetFamilies.has("software_backend_ic")
  ) {
    return {
      alignment: "adjacent",
      detectedFamily: detected.family,
      reason: "Adjacent engineering leadership role related to your target backend track.",
      matchedProfileRole: targets.find((t) => t.family === "software_backend_ic")?.raw ?? null,
      profileConfigured: true,
    };
  }

  // Outside target family
  const outsideLabels: Record<OccupationFamily, string> = {
    facilities_maintenance: "Outside target: facilities or maintenance engineering, not software.",
    analyst_finance_data: "Outside target: finance or business analyst role.",
    operations_coordinator: "Outside target: non-software coordinator or operations role.",
    software_leadership: "Outside target: software leadership does not match your configured roles.",
    software_backend_ic: "Outside target: software engineering does not match your configured roles.",
    unknown: "Outside configured target roles.",
  };

  return {
    alignment: "outside",
    detectedFamily: detected.family,
    reason: outsideLabels[detected.family],
    matchedProfileRole: null,
    profileConfigured: true,
  };
}

export function roleAlignmentLabel(alignment: RoleAlignment): string {
  if (alignment === "target") return "Target role";
  if (alignment === "adjacent") return "Adjacent role";
  if (alignment === "uncertain") return "Uncertain role";
  return "Outside target";
}

export function exclusionReasonLabel(key: ExclusionReasonKey): string {
  switch (key) {
    case "outside_target":
      return "Outside target role";
    case "uncertain_role":
      return "Uncertain role";
    case "low_priority":
      return "Low priority score";
    case "unassessed_or_stale":
      return "Unassessed or stale";
    case "ineligible":
      return "Ineligible";
    case "closed_stage":
      return "Closed or dismissed";
    case "sample_record":
      return "Sample fixture";
    case "already_rated":
      return "Already rated";
  }
}

function roleTierWeight(alignment: RoleAlignment): number {
  if (alignment === "target") return 2;
  if (alignment === "adjacent") return 1;
  return 0;
}

/**
 * Shared deterministic recommendation selector used by both Opportunity Radar
 * and collectFrozenTopTen. Keeps getDecisionBand untouched and treats role
 * alignment as a separate explainable dimension.
 */
export function selectRecommendations(
  jobs: JobOpportunity[],
  profile: CandidateProfile
): RecommendationSelection {
  const targets = parseProfileRoleTargets(profile.roles);
  const profileConfigured = targets.length > 0;

  const excludedCounts: Record<ExclusionReasonKey, number> = {
    outside_target: 0,
    uncertain_role: 0,
    low_priority: 0,
    unassessed_or_stale: 0,
    ineligible: 0,
    closed_stage: 0,
    sample_record: 0,
    already_rated: 0,
  };

  const evaluated: EvaluatedRecommendation[] = jobs.map((job) => {
    const decisionBand = getDecisionBand(job);
    const role = classifyJobRole(job, profile);
    const isProvisional =
      job.score !== null &&
      (job.profileRevision === null ||
        job.profileRevision === undefined ||
        job.quality !== "full");

    const reasons: ExclusionReasonKey[] = [];

    if (job.mock) reasons.push("sample_record");
    if (["dismissed", "rejected", "withdrawn"].includes(job.stage)) {
      reasons.push("closed_stage");
    }
    if (job.eligibility === "ineligible" || decisionBand === "ineligible") {
      reasons.push("ineligible");
    }
    if (job.feedback !== "") {
      reasons.push("already_rated");
    }

    if (profileConfigured) {
      if (role.alignment === "outside") {
        reasons.push("outside_target");
      } else if (role.alignment === "uncertain") {
        reasons.push("uncertain_role");
      }
      if (decisionBand === "low") {
        reasons.push("low_priority");
      } else if (decisionBand === "unassessed" || job.stale) {
        reasons.push("unassessed_or_stale");
      }
    }

    const isRecommended = reasons.length === 0;

    if (!isRecommended) {
      // Count primary non-sample exclusion reasons, plus sample count
      for (const r of reasons) {
        excludedCounts[r] += 1;
      }
    }

    let explanation: string;
    if (isRecommended) {
      explanation = profileConfigured
        ? role.reason
        : "Qualified under legacy ranking (configure target roles in Career Profile to enable occupation filtering).";
    } else if (reasons.includes("outside_target")) {
      explanation = role.reason;
    } else if (reasons.includes("uncertain_role")) {
      explanation = role.reason;
    } else if (reasons.includes("ineligible")) {
      explanation = "Excluded: confirmed ineligible for mandatory role constraints.";
    } else if (reasons.includes("low_priority")) {
      explanation = "Excluded: fit score is below 65 (low priority).";
    } else if (reasons.includes("unassessed_or_stale")) {
      explanation = job.stale
        ? "Excluded: analysis is stale after a profile change. Reassess via Career Profile -> Copy for Heca."
        : "Excluded: not assessed yet (missing score or full description).";
    } else if (reasons.includes("closed_stage")) {
      explanation = `Excluded: marked as ${job.stage}.`;
    } else if (reasons.includes("already_rated")) {
      explanation = `Excluded from new recommendations: already rated ${job.feedback.toLowerCase()}.`;
    } else if (reasons.includes("sample_record")) {
      explanation = "Sample fixture: excluded from live recommendations and trial metrics.";
    } else {
      explanation = role.reason;
    }

    return {
      job,
      decisionBand,
      role,
      isRecommended,
      isProvisional,
      exclusionReasons: reasons,
      explanation,
    };
  });

  const recommended = evaluated
    .filter((item) => item.isRecommended)
    .sort((a, b) => {
      if (profileConfigured) {
        const tierDiff =
          roleTierWeight(b.role.alignment) - roleTierWeight(a.role.alignment);
        if (tierDiff !== 0) return tierDiff;
      }
      const rankDiff = compareJobsByRank(a.job, b.job);
      if (rankDiff !== 0) return rankDiff;
      return a.job.id.localeCompare(b.job.id);
    });

  const allEvaluated = [...evaluated].sort((a, b) => {
    const rankDiff = compareJobsByRank(a.job, b.job);
    if (rankDiff !== 0) return rankDiff;
    return a.job.id.localeCompare(b.job.id);
  });

  // Ensure every key exists
  for (const k of EXCLUSION_KEYS) {
    excludedCounts[k] = excludedCounts[k] ?? 0;
  }

  return {
    profileConfigured,
    recommended,
    allEvaluated,
    excludedCounts,
  };
}
