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

export type ApplicationEventMethod = "rule" | "deepseek" | "manual";

export interface StageEvent {
  id: string;
  fromStage: ApplicationStage | null;
  toStage: ApplicationStage;
  at: string;
  note?: string;
  sourceTimestamp?: string;
  applicationEventId?: string;
  method?: ApplicationEventMethod;
  compensatesEventId?: string;
  activityOnly?: boolean;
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
  fitKey?: string;
  fitAt?: string;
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
  rejectedLinks?: number;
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
  scannedMessageIds?: string[];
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
  applicationEvents?: ApplicationEvent[];
  applicationEventMessageDigests?: string[];
  applicationSettings?: ApplicationInboxSettings;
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
  applicationEventCount: number;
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

export interface AuthUser {
  ownerKey: string;
  issuer: string;
  subject: string;
  email: string;
  name: string;
}

export interface AuthSessionResponse {
  configured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  googleClientIdConfigured: boolean;
}

export type AlertSenderKey = "linkedin" | "jobstreet" | "indeed" | "glassdoor";

export interface GmailScanFilter {
  days: number;
  senders: AlertSenderKey[];
  label: string;
  recruiterSender: string;
  maxMessages: number;
}

export interface GmailRejectedLink {
  rowNumber: number;
  source: string;
  reason: string;
  domain?: string;
}

export interface GmailExtractedCandidate {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode?: string;
  salary?: string;
  source: string;
  url: string | null;
  urlFallbackWarning?: boolean;
  postedAt: string;
  quality: JobQuality;
  summary: string;
  messageDigest: string;
  ambiguous?: boolean;
}

export interface GmailScanStats {
  emailsMatchedQuery: number;
  emailsInspected: number;
  emailsSkippedAlreadyScanned: number;
  extractedLinks: number;
  duplicateLinks: number;
  rejectedLinks: number;
  uniqueRoles: number;
  truncatedByCap: boolean;
  cancelled: boolean;
}

export interface GmailScanResult {
  candidates: GmailExtractedCandidate[];
  rejected: GmailRejectedLink[];
  scannedMessageDigests: string[];
  stats: GmailScanStats;
}

export type ApplicationEventKind =
  | "SUBMITTED"
  | "VIEWED"
  | "CV_DOWNLOADED"
  | "SCREENING_INVITATION"
  | "INTERVIEW_INVITATION"
  | "REJECTED"
  | "OFFER"
  | "WITHDRAWN"
  | "ACCEPTED"
  | "INCOMPLETE"
  | "JOB_ALERT"
  | "OTHER"
  | "UNKNOWN";

export type ApplicationEventDisposition =
  | "pending"
  | "auto_applied"
  | "confirmed"
  | "ignored"
  | "undone"
  | "conflict";

export type ApplicationEventReasonCode =
  | "VERIFIED_SUBMISSION"
  | "VIEWED_NOTICE"
  | "CV_DOWNLOADED"
  | "INVITATION"
  | "REJECTION"
  | "OFFER"
  | "NEGATED_SUBMISSION"
  | "REMINDER_OR_ALERT"
  | "UNVERIFIED_SENDER"
  | "FORWARDED_OR_QUOTED"
  | "AMBIGUOUS_MATCH"
  | "MISSING_JOB"
  | "HISTORY_CONFLICT"
  | "AI_CLASSIFIED"
  | "MANUAL_REVIEW"
  | "OTHER";

export interface ApplicationEvent {
  id: string;
  messageDigest: string;
  dedupKey: string;
  kind: ApplicationEventKind;
  source: string;
  sourceTimestamp: string;
  capturedAt: string;
  relativeDateAmbiguous?: boolean;
  jobId: string | null;
  candidateJobIds?: string[];
  primarySourceId?: string | null;
  roleLabel: string;
  companyLabel: string;
  proposedStage: ApplicationStage | null;
  method: ApplicationEventMethod;
  reasonCode: ApplicationEventReasonCode;
  reasonDetail: string;
  senderAuthenticated: boolean;
  templateId?: string | null;
  confidence?: number | null;
  disposition: ApplicationEventDisposition;
  priorStage?: ApplicationStage | null;
  newStage?: ApplicationStage | null;
  stageEventId?: string | null;
  undoneByEventId?: string | null;
  language?: "en" | "id" | "unknown";
  forwardedOrQuoted?: boolean;
}

export interface ApplicationInboxSettings {
  autoApplyVerifiedReceipts: boolean;
  enabledAutoTemplates: string[];
  pollingEnabled: boolean;
  aiConsentGranted: boolean;
  aiPolicyReviewed: boolean;
}

export interface ApplicationScanStats {
  emailsMatchedQuery: number;
  emailsInspected: number;
  emailsSkippedAlreadyScanned: number;
  eventsFound: number;
  autoApplied: number;
  pending: number;
  ignored: number;
  failed: number;
  cancelled: boolean;
}

export interface ApplicationScanResult {
  events: ApplicationEvent[];
  ephemeralExcerptsByEventId: Record<string, { language: "en" | "id" | "unknown"; rawText: string }>;
  scannedEventDigests: string[];
  stats: ApplicationScanStats;
}


