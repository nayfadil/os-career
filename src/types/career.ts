export type JobQuality = "full" | "partial" | "unavailable";

export type EligibilityStatus = "eligible" | "unknown" | "ineligible";

export type RequirementStatus = "match" | "review" | "unknown" | "gap";

export type ApplicationStage =
  | "discovered"
  | "shortlisted"
  | "applied"
  | "screening"
  | "interview"
  | "offer"
  | "accepted"
  | "rejected"
  | "withdrawn"
  | "dismissed";

export type DecisionBand = "strong" | "review" | "low" | "unassessed" | "ineligible";

export type FeedbackReason =
  | ""
  | "Wrong role"
  | "Location or work mode"
  | "Missing evidence"
  | "Expired or closed"
  | "Compensation"
  | "Other";

export interface RequirementEvidence {
  label: string;
  status: RequirementStatus;
  evidence: string;
}

export interface StageEvent {
  id: string;
  fromStage: ApplicationStage | null;
  toStage: ApplicationStage;
  at: string;
  note?: string;
}

export interface AnalysisSnapshot {
  score: number | null;
  coverage: number | null;
  quality: JobQuality;
  eligibility: EligibilityStatus;
  recommendation: string;
  profileRevision: number | null;
  analyzedAt: string;
}

export interface JobOpportunity {
  id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  url: string | null;
  urlFallbackWarning?: boolean;
  workMode: string;
  salary: string;
  experienceLevel: string;
  postedAt: string;
  importedAt?: string;
  sourceQuality?: JobQuality;
  profileRevision?: number | null;
  quality: JobQuality;
  eligibility: EligibilityStatus;
  score: number | null;
  coverage: number | null;
  summary: string;
  recommendation: string;
  requirements: RequirementEvidence[];
  analysisHistory?: AnalysisSnapshot[];
  stage: ApplicationStage;
  stageHistory: StageEvent[];
  followUp: string;
  notes: string;
  feedback: "" | "Relevant" | "Not relevant";
  feedbackReason?: FeedbackReason;
  stale?: boolean;
  mock?: boolean;
}

export interface EvidenceItem {
  id: string;
  category: "Technical" | "Leadership" | "Domain" | "Eligibility" | "Other";
  title: string;
  detail: string;
  source: string;
  verifiedAt: string;
  mock?: boolean;
}

export interface CandidateProfile {
  name: string;
  title: string;
  roles: string;
  markets: string;
  skills: string;
  pay: string;
  notes: string;
  revision: number;
  timeZone: string;
  sampleConfirmed?: boolean;
  evidenceItems: EvidenceItem[];
}

export type TrialBatchSourceType = "email_alerts" | "public_discovery";

export interface TrialBatchRecord {
  id: string;
  recordedAt: string;
  sourceType?: TrialBatchSourceType;
  alertEmailsExamined: number;
  extractedLinks: number;
  confirmedCorrectLinks: number;
  duplicateCount?: number;
  uniqueRoleIds: string[];
  qualityCounts: {
    full: number;
    partial: number;
    unavailable: number;
  };
  notes?: string;
}

export interface FrozenRecommendation {
  jobId: string;
  title: string;
  company: string;
  rank: number;
  decisionBand: DecisionBand;
  score: number | null;
  quality: JobQuality;
  profileRevision: number;
  frozenAt: string;
}

export interface ReviewTimeLog {
  id: string;
  mode: "manual" | "assisted";
  minutes: number;
  uniqueJobsReviewed: number;
  recordedAt: string;
  notes?: string;
}

export interface TrialState {
  startedAt: string | null;
  onboardingDismissed?: boolean;
  lastHecaProfileCopyAt?: string | null;
  lastDiscoveryPromptCopyAt?: string | null;
  batches: TrialBatchRecord[];
  firstSeenQuality: Record<string, JobQuality>;
  frozenTopTen: FrozenRecommendation[];
  timeLogs: ReviewTimeLog[];
}

export interface WorkspaceState {
  schemaVersion: 1;
  cleared?: boolean;
  profile: CandidateProfile;
  jobs: JobOpportunity[];
  lastImport: string | null;
  lastBackupAt?: string | null;
  trial: TrialState;
}

export interface WorkspaceBackupEnvelope {
  backupVersion: 2;
  schemaVersion: 1;
  kind: "os-career-workspace-backup";
  exportedAt: string;
  workspace: WorkspaceState;
}

export interface BackupPreview {
  exportedAt: string;
  candidateName: string;
  profileRevision: number;
  totalJobs: number;
  realJobs: number;
  sampleJobs: number;
  evidenceCount: number;
  stageEventCount: number;
  trialBatchCount: number;
  timeLogCount: number;
  frozenCount: number;
  workspace: WorkspaceState;
}

export interface ImportRowPreview {
  rowNumber: number;
  id: string;
  title: string;
  company: string;
  status: "new" | "changed" | "unchanged" | "rejected" | "conflict";
  reason: string;
  job?: JobOpportunity;
  matchedJobId?: string;
}

export interface ImportPreviewResult {
  rows: ImportRowPreview[];
  counts: {
    new: number;
    changed: number;
    unchanged: number;
    rejected: number;
    conflict: number;
  };
  canCommit: boolean;
  sourceLabel: string;
}

export interface ImportSummary {
  added: number;
  updated: number;
  unchanged: number;
  importedAt: string;
  sourceLabel: string;
}
