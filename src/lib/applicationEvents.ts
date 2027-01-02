import {
  computeLocalMessageDigest,
  extractRawLinksFromContent,
  getHeaderValue,
  parseMimeMessageParts,
} from "./gmailExtractor.ts";
import type { GmailMessageInput, GmailMimePayload } from "./gmailExtractor.ts";
import { sanitizeHttpsUrlWithInfo } from "./jobService.ts";
import type {
  ApplicationEvent,
  ApplicationEventKind,
  ApplicationEventReasonCode,
  ApplicationStage,
} from "../types/career.ts";

export const ALLOWED_RECEIPT_DOMAINS = [
  "linkedin.com",
  "jobstreet.com",
  "jobstreet.com.my",
  "jobstreet.co.id",
  "seek.com",
  "indeed.com",
  "indeedemail.com",
  "glassdoor.com",
  "greenhouse.io",
  "lever.co",
  "workday.com",
  "myworkdayjobs.com",
  "ashbyhq.com",
  "smartrecruiters.com",
] as const;

export const KNOWN_SUBMISSION_TEMPLATES = [
  {
    id: "linkedin_application_sent_v1",
    label: "LinkedIn: Your application was sent",
    domain: "linkedin.com",
  },
  {
    id: "jobstreet_application_sent_v1",
    label: "JobStreet / SEEK: Application submitted",
    domain: "jobstreet.com",
  },
  {
    id: "indeed_application_sent_v1",
    label: "Indeed: Application submitted",
    domain: "indeed.com",
  },
] as const;

export interface SenderAuthResult {
  authenticated: boolean;
  senderDomain: string | null;
  matchedAllowedDomain: string | null;
  reason: string;
}

export function extractDomainFromAddressHeader(fromHeader: string): string | null {
  if (!fromHeader) return null;
  const angleMatch = fromHeader.match(/<[^>]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})>/);
  const plainMatch = fromHeader.match(/\b[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
  const domain = (angleMatch?.[1] || plainMatch?.[1] || "").trim().toLowerCase();
  return domain || null;
}

function domainMatchesAllowed(domain: string, allowed: string): boolean {
  const d = domain.toLowerCase();
  const a = allowed.toLowerCase();
  return d === a || d.endsWith(`.${a}`);
}

function findMatchedAllowedDomain(
  domain: string | null,
  allowedDomains: readonly string[]
): string | null {
  if (!domain) return null;
  for (const allowed of allowedDomains) {
    if (domainMatchesAllowed(domain, allowed)) {
      return allowed;
    }
  }
  return null;
}

/**
 * Verifies Gmail-received authentication evidence (Authentication-Results or
 * ARC-Authentication-Results) aligned with an allowed sender domain.
 * A From header label alone NEVER authenticates a sender.
 */
export function verifySenderAuthentication(
  payload: GmailMimePayload | undefined,
  allowedDomains: readonly string[] = ALLOWED_RECEIPT_DOMAINS
): SenderAuthResult {
  const fromHeader = getHeaderValue(payload, "From");
  const senderDomain = extractDomainFromAddressHeader(fromHeader);
  const matchedAllowedDomain = findMatchedAllowedDomain(senderDomain, allowedDomains);

  if (!senderDomain || !matchedAllowedDomain) {
    return {
      authenticated: false,
      senderDomain,
      matchedAllowedDomain: null,
      reason: "Sender domain is not in the allowed receipt sender list.",
    };
  }

  const headers = payload?.headers ?? [];
  const authHeaders = headers
    .filter((h) => {
      const n = (h.name ?? "").toLowerCase();
      return n === "authentication-results" || n === "arc-authentication-results";
    })
    .map((h) => (h.value ?? "").toLowerCase())
    .filter(Boolean);

  if (authHeaders.length === 0) {
    return {
      authenticated: false,
      senderDomain,
      matchedAllowedDomain,
      reason: "Missing Gmail Authentication-Results header; cannot verify sender provenance.",
    };
  }

  const combined = authHeaders.join(" ; ");
  const hasDkimPass = /dkim=pass\b/.test(combined);
  const dkimDomainMatch = combined.match(/dkim=pass[^;]*?header\.[di]=@?([a-z0-9.-]+)/);
  const dkimDomain = dkimDomainMatch?.[1] ?? "";

  if (hasDkimPass && dkimDomain && domainMatchesAllowed(dkimDomain, matchedAllowedDomain)) {
    return {
      authenticated: true,
      senderDomain,
      matchedAllowedDomain,
      reason: `Verified DKIM pass aligned with ${matchedAllowedDomain}.`,
    };
  }

  const hasSpfPass = /spf=pass\b/.test(combined);
  const hasDmarcPass = /dmarc=pass\b/.test(combined);
  const dmarcFromMatch = combined.match(/dmarc=pass[^;]*?header\.from=([a-z0-9.-]+)/);
  const dmarcFrom = dmarcFromMatch?.[1] ?? "";

  if (
    hasSpfPass &&
    hasDmarcPass &&
    dmarcFrom &&
    domainMatchesAllowed(dmarcFrom, matchedAllowedDomain)
  ) {
    return {
      authenticated: true,
      senderDomain,
      matchedAllowedDomain,
      reason: `Verified SPF + DMARC pass aligned with ${matchedAllowedDomain}.`,
    };
  }

  return {
    authenticated: false,
    senderDomain,
    matchedAllowedDomain,
    reason: "Authentication-Results did not establish aligned DKIM or SPF+DMARC pass.",
  };
}

export function detectForwardedOrQuoted(
  payload: GmailMimePayload | undefined,
  subject: string,
  plainText: string,
  htmlText: string
): boolean {
  if (/^\s*(?:fwd|fw|terusan)\s*:/i.test(subject)) {
    return true;
  }
  const forwardedHeader =
    getHeaderValue(payload, "X-Forwarded-For") ||
    getHeaderValue(payload, "X-Forwarded-To") ||
    getHeaderValue(payload, "Resent-From");
  if (forwardedHeader) {
    return true;
  }
  if (/----------\s*forwarded message\s*----------|begin forwarded message/i.test(plainText)) {
    return true;
  }
  if (/gmail_quote|<blockquote\b/i.test(htmlText)) {
    // Check if primary body outside blockquote is empty or just a short forward header
    const withoutQuotes = htmlText
      .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (withoutQuotes.length < 40 || /forwarded|fyi|see below/i.test(withoutQuotes)) {
      return true;
    }
  }
  const nonEmptyLines = plainText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (nonEmptyLines.length > 0) {
    const quotedCount = nonEmptyLines.filter((l) => l.startsWith(">")).length;
    if (quotedCount > 0 && quotedCount / nonEmptyLines.length >= 0.4) {
      return true;
    }
  }
  return false;
}

const CAROUSEL_OR_FOOTER_CUTOFF_PATTERNS = [
  /jobs you may be interested in/i,
  /similar jobs/i,
  /recommended for you/i,
  /more jobs for you/i,
  /people also applied to/i,
  /top job picks for you/i,
  /lowongan serupa/i,
  /rekomendasi lowongan/i,
  /manage your email preferences/i,
  /you are receiving (?:this|jobs?) email/i,
  /unsubscribe/i,
];

/**
 * Strips quoted replies, recommendation carousels, and footers so only the primary
 * confirmation block is scanned for links and status phrases.
 */
export function stripNonPrimaryEmailSections(text: string): string {
  if (!text) return "";
  // Remove quoted reply sections first
  let primary = text
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, " ")
    .replace(/On\s+.{5,120}\s+wrote:[\s\S]*$/im, " ");

  primary = primary
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith(">"))
    .join("\n");

  let cutoff = primary.length;
  for (const pattern of CAROUSEL_OR_FOOTER_CUTOFF_PATTERNS) {
    const match = pattern.exec(primary);
    if (match && match.index < cutoff) {
      cutoff = match.index;
    }
  }

  return primary.slice(0, cutoff).trim();
}

export function extractCanonicalSourceIdFromUrl(rawUrl: string): string | null {
  const sanitized = sanitizeHttpsUrlWithInfo(rawUrl).url;
  if (!sanitized) return null;

  try {
    const u = new URL(sanitized);
    const host = u.hostname.toLowerCase();

    if (host.includes("linkedin.com")) {
      const m = u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,14})/) ||
        u.pathname.match(/\/comm\/jobs\/view\/(\d{6,14})/);
      const qId = u.searchParams.get("currentJobId");
      const id = m?.[1] || (qId && /^\d{6,14}$/.test(qId) ? qId : null);
      if (id) return `linkedin:${id}`;
    }

    if (host.includes("jobstreet.") || host.includes("seek.com")) {
      const m = u.pathname.match(/\/job\/(\d{5,14})/);
      if (m?.[1]) return `jobstreet:${m[1]}`;
    }

    if (host.includes("indeed.")) {
      const jk = u.searchParams.get("jk") || u.searchParams.get("vjk");
      if (jk && /^[a-zA-Z0-9_-]{8,32}$/.test(jk)) return `indeed:${jk}`;
    }

    if (host.includes("glassdoor.")) {
      const jl = u.searchParams.get("jobListingId") || u.searchParams.get("jl");
      if (jl && /^\d{6,14}$/.test(jl)) return `glassdoor:${jl}`;
    }
  } catch {
    return null;
  }

  return null;
}

function htmlToPlainLines(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/tr|\/td|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&middot;/gi, "·")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function detectLanguage(text: string): "en" | "id" | "unknown" {
  const lower = text.toLowerCase();
  const idHits = (
    lower.match(
      /\b(lamaran|terkirim|melamar|wawancara|lowongan|penawaran|perusahaan|terima kasih|mohon maaf|belum dapat|tahap)\b/g
    ) ?? []
  ).length;
  const enHits = (
    lower.match(
      /\b(application|applied|submitted|interview|offer|unfortunately|position|recruiter|candidate|resume|shortlisted)\b/g
    ) ?? []
  ).length;
  if (idHits >= 2 && idHits >= enHits) return "id";
  if (enHits >= 1) return "en";
  if (idHits >= 1) return "id";
  return "unknown";
}

function hasAmbiguousRelativeDate(text: string): boolean {
  return /\b(next week|tomorrow|this friday|this monday|this week|minggu depan|besok|lusa|pekan depan)\b/i.test(
    text
  );
}

function inferSourceName(senderDomain: string | null): string {
  if (!senderDomain) return "Email";
  if (senderDomain.includes("linkedin.")) return "LinkedIn";
  if (senderDomain.includes("jobstreet.") || senderDomain.includes("seek.")) return "JobStreet";
  if (senderDomain.includes("indeed.")) return "Indeed";
  if (senderDomain.includes("glassdoor.")) return "Glassdoor";
  return "Recruiter";
}

function detectSubmissionTemplate(
  senderDomain: string | null,
  subject: string,
  primaryText: string
): string | null {
  if (!senderDomain) return null;
  const combined = `${subject}\n${primaryText}`;
  if (
    domainMatchesAllowed(senderDomain, "linkedin.com") &&
    /your application was sent to|application was sent/i.test(combined)
  ) {
    return "linkedin_application_sent_v1";
  }
  if (
    (domainMatchesAllowed(senderDomain, "jobstreet.com") ||
      domainMatchesAllowed(senderDomain, "jobstreet.com.my") ||
      domainMatchesAllowed(senderDomain, "jobstreet.co.id") ||
      domainMatchesAllowed(senderDomain, "seek.com")) &&
    /application (?:was )?submitted|lamaran anda telah terkirim/i.test(combined)
  ) {
    return "jobstreet_application_sent_v1";
  }
  if (
    (domainMatchesAllowed(senderDomain, "indeed.com") ||
      domainMatchesAllowed(senderDomain, "indeedemail.com")) &&
    /application submitted|applied to/i.test(combined)
  ) {
    return "indeed_application_sent_v1";
  }
  return null;
}

export function cleanRole(value: string) {
  const role = value.trim().replace(/^(?:(?:thank you for )?submitting your application for (?:the position of )?|(?:the )?position of )/i, "").trim();
  return /^(?:more success|your interest in a role|a role|this role|the position|your application)$/i.test(role) ? "" : role;
}

export function extractRoleAndCompany(subject: string, primaryText: string): {
  roleLabel: string;
  companyLabel: string;
} {
  const cleanSubject = subject.replace(/^\s*(?:re|fwd|fw)\s*:\s*/gi, "").trim();

  // Pattern: "Your application was sent to <Company>" + role line in body
  const sentToCompany = cleanSubject.match(/your application was sent to\s+([^|\-\n]{2,80})/i);
  const atCompany = cleanSubject.match(/([^|\-\n]{3,80}?)\s+(?:at|@|di)\s+([^|\-\n]{2,60})/i);
  const forRole = primaryText.match(
    /(?:position|role|for|posisi|lowongan)\s*[:\-]?\s*([A-Za-z0-9 ,/&()\-]{3,90}?)(?:\s+(?:at|with|di)\s+([A-Za-z0-9 .,&()\-]{2,60}))?(?:\.|,|\n|$)/i
  );

  let roleLabel = "";
  let companyLabel = "";

  if (sentToCompany?.[1]) {
    companyLabel = sentToCompany[1].trim();
  }
  if (atCompany) {
    const candidateRole = atCompany[1]
      .replace(/^(?:your application (?:for|to)|application (?:for|submitted for)|interview invitation for|update on your application for|lamaran anda untuk)\s+/i, "")
      .trim();
    if (candidateRole.length >= 3) roleLabel = candidateRole;
    if (!companyLabel && atCompany[2]) companyLabel = atCompany[2].trim();
  }

  if (!roleLabel && forRole?.[1]) {
    roleLabel = forRole[1].trim();
  }
  if (!companyLabel && forRole?.[2]) {
    companyLabel = forRole[2].trim();
  }

  roleLabel = cleanRole(roleLabel);
  if (!roleLabel) {
    // Check first short non-greeting line of primary body
    const lines = primaryText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 4 && l.length <= 90 && !/^https?:\/\//i.test(l));
    const roleLine = lines.find((l) =>
      /\b(engineer|developer|architect|lead|manager|analyst|specialist|designer|devops|sre|backend|frontend|fullstack)\b/i.test(
        l
      )
    );
    if (roleLine) {
      roleLabel = roleLine.replace(/\s*[·|]\s*.*$/, "").trim();
    }
  }

  return {
    roleLabel: (cleanRole(roleLabel) || "Unresolved role").slice(0, 140),
    companyLabel: (companyLabel || "Unresolved employer").slice(0, 120),
  };
}

export function buildApplicationEventDedupKey(
  ownerKey: string,
  messageDigest: string,
  kind: ApplicationEventKind,
  primarySourceId: string | null
): string {
  return `${ownerKey || "guest"}::${messageDigest}::${kind}::${primarySourceId || "none"}`;
}

export interface ParsedApplicationMessage {
  event: ApplicationEvent;
  ephemeralRawText: string;
  language: "en" | "id" | "unknown";
}

/**
 * Pure local parser that converts a Gmail message into an owner-scoped ApplicationEvent
 * without storing email bodies, full subjects, sender addresses, or tokens.
 */
export function parseApplicationEventFromMessage(
  msg: GmailMessageInput,
  ownerKey: string,
  nowIso = new Date().toISOString()
): ParsedApplicationMessage {
  const messageDigest = computeLocalMessageDigest(ownerKey, msg.id);
  const subject = getHeaderValue(msg.payload, "Subject");
  const dateHeader = getHeaderValue(msg.payload, "Date");
  const parsedDateMs = dateHeader ? Date.parse(dateHeader) : NaN;
  const sourceTimestamp = Number.isFinite(parsedDateMs)
    ? new Date(parsedDateMs).toISOString()
    : msg.internalDate && /^\d+$/.test(msg.internalDate)
    ? new Date(Number(msg.internalDate)).toISOString()
    : nowIso;

  const { plainText, htmlText } = parseMimeMessageParts(msg.payload);
  const auth = verifySenderAuthentication(msg.payload);
  const forwardedOrQuoted = detectForwardedOrQuoted(msg.payload, subject, plainText, htmlText);

  // Strip recommendation carousels, quoted replies, and footers BEFORE extracting primary links
  const primaryHtml = stripNonPrimaryEmailSections(htmlText);
  const primaryPlain = stripNonPrimaryEmailSections(plainText || htmlToPlainLines(primaryHtml));
  const combinedPrimary = `${subject}\n${primaryPlain}`.trim();
  const language = detectLanguage(combinedPrimary);

  const primaryLinks = extractRawLinksFromContent(primaryHtml, primaryPlain);
  const primarySourceIds: string[] = [];
  for (const link of primaryLinks) {
    const cid = extractCanonicalSourceIdFromUrl(link.rawUrl);
    if (cid && !primarySourceIds.includes(cid)) {
      primarySourceIds.push(cid);
    }
  }
  const hasConflictingIds = primarySourceIds.length > 1;
  const primarySourceId = primarySourceIds.length === 1 ? primarySourceIds[0] : null;

  const { roleLabel, companyLabel } = extractRoleAndCompany(subject, primaryPlain);
  const source = inferSourceName(auth.senderDomain);
  const relativeDateAmbiguous = hasAmbiguousRelativeDate(combinedPrimary);

  let kind: ApplicationEventKind = "UNKNOWN";
  let proposedStage: ApplicationStage | null = null;
  let reasonCode: ApplicationEventReasonCode = "MANUAL_REVIEW";
  let reasonDetail = "Could not classify locally with high confidence. Review manually or use optional AI.";
  let templateId: string | null = null;
  let disposition: ApplicationEvent["disposition"] = "pending";

  // 1. Negated submission phrases MUST win before positive submission patterns (A07)
  if (
    /your application was not submitted|application (?:could not|wasn't|was not) (?:be )?submitted|did not complete your application|application failed to submit|lamaran anda (?:belum|tidak) terkirim|gagal mengirim lamaran/i.test(
      combinedPrimary
    )
  ) {
    kind = "INCOMPLETE";
    proposedStage = null;
    reasonCode = "NEGATED_SUBMISSION";
    reasonDetail = "Message indicates the application was not submitted. Stage remains unchanged.";
    disposition = "ignored";
  }
  // 2. Reminders, job alerts, and marketing notices are ignored as status signals (A06)
  else if (
    /finish your application|complete your application|don't forget to apply|selesaikan lamaran|new jobs? for you|job alert|jobs matching your|lowongan baru untuk anda|weekly job digest/i.test(
      combinedPrimary
    )
  ) {
    kind = /job alert|new jobs? for you|jobs matching|lowongan baru|job digest/i.test(combinedPrimary)
      ? "JOB_ALERT"
      : "INCOMPLETE";
    proposedStage = null;
    reasonCode = "REMINDER_OR_ALERT";
    reasonDetail = "Reminder or job alert email ignored as an application status signal.";
    disposition = "ignored";
  }
  // 3. Viewed or CV downloaded -> activity only, never changes stage (A06)
  else if (
    /downloaded your (?:resume|cv)|resume was downloaded|mengunduh cv|cv anda diunduh/i.test(
      combinedPrimary
    )
  ) {
    kind = "CV_DOWNLOADED";
    proposedStage = null;
    reasonCode = "CV_DOWNLOADED";
    reasonDetail = "Employer downloaded your CV/resume. Activity event only; stage is not changed.";
  } else if (
    /your application was viewed|viewed your application|lamaran anda (?:telah )?dilihat/i.test(
      combinedPrimary
    )
  ) {
    kind = "VIEWED";
    proposedStage = null;
    reasonCode = "VIEWED_NOTICE";
    reasonDetail = "Application viewed notice. Activity event only; stage is not changed.";
  }
  // 4. Offer (English + Indonesian) -> review required (A07)
  else if (
    /\b(pleased to offer|formal offer|job offer|offer letter|offering you the (?:role|position)|surat penawaran kerja|penawaran kerja)\b/i.test(
      combinedPrimary
    )
  ) {
    kind = "OFFER";
    proposedStage = "offer";
    reasonCode = "OFFER";
    reasonDetail = "Possible job offer detected. Confirm manually before moving to Offer.";
  }
  // 5. Rejection (English + Indonesian) -> review required (A07)
  else if (
    /\b(not moving forward|will not be moving forward|decided not to proceed|not selected|unfortunately we will not|position has been filled|mohon maaf.*(?:belum dapat|tidak dapat)|belum dapat melanjutkan|tidak dapat kami proses|tidak lolos)\b/i.test(
      combinedPrimary
    )
  ) {
    kind = "REJECTED";
    proposedStage = "rejected";
    reasonCode = "REJECTION";
    reasonDetail = "Possible rejection update detected. Confirm manually before moving to Rejected.";
  }
  // 6. Interview or Screening invitation (English + Indonesian) -> review required (A07)
  else if (
    /\b(technical interview|interview invitation|schedule an interview|invite you to (?:an )?interview|technical discussion|undangan wawancara|jadwal (?:wawancara|interview)|tahap wawancara)\b/i.test(
      combinedPrimary
    )
  ) {
    kind = "INTERVIEW_INVITATION";
    proposedStage = "interview";
    reasonCode = "INVITATION";
    reasonDetail = relativeDateAmbiguous
      ? "Possible interview invitation detected (contains relative date; confirm exact schedule manually)."
      : "Possible interview invitation detected. Confirm manually before updating stage.";
  } else if (
    /\b(screening call|phone screen|initial screen|recruiter call|hr call|panggilan screening|wawancara hr)\b/i.test(
      combinedPrimary
    )
  ) {
    kind = "SCREENING_INVITATION";
    proposedStage = "screening";
    reasonCode = "INVITATION";
    reasonDetail = "Possible screening invitation detected. Confirm manually before moving to Screening.";
  }
  // 7. Application submission receipt (English + Indonesian)
  else if (
    /\b(your application was sent|application was submitted|application submitted|thanks for applying|thank you for applying|we received your application|lamaran anda telah terkirim|terima kasih telah melamar)\b/i.test(
      combinedPrimary
    )
  ) {
    kind = "SUBMITTED";
    proposedStage = "applied";
    templateId = detectSubmissionTemplate(auth.senderDomain, subject, primaryPlain);
    if (forwardedOrQuoted) {
      reasonCode = "FORWARDED_OR_QUOTED";
      reasonDetail = "Forwarded or quoted confirmation requires manual review.";
    } else if (!auth.authenticated) {
      reasonCode = "UNVERIFIED_SENDER";
      reasonDetail = `${auth.reason} Review manually before confirming Applied.`;
    } else if (hasConflictingIds) {
      reasonCode = "AMBIGUOUS_MATCH";
      reasonDetail = "Multiple vacancy IDs found in primary block. Choose the matching job manually.";
    } else {
      reasonCode = "VERIFIED_SUBMISSION";
      reasonDetail = templateId
        ? `Verified submission receipt (${templateId}).`
        : "Submission receipt detected from authenticated sender; template requires review.";
    }
  }

  const dedupKey = buildApplicationEventDedupKey(ownerKey, messageDigest, kind, primarySourceId);

  const event: ApplicationEvent = {
    id: `appev_${messageDigest}_${kind.toLowerCase()}`,
    messageDigest,
    dedupKey,
    kind,
    source,
    sourceTimestamp,
    capturedAt: nowIso,
    relativeDateAmbiguous,
    jobId: null,
    primarySourceId,
    roleLabel,
    companyLabel,
    proposedStage,
    method: "rule",
    reasonCode,
    reasonDetail,
    senderAuthenticated: auth.authenticated,
    templateId,
    confidence: null,
    disposition,
    priorStage: null,
    newStage: null,
    stageEventId: null,
    undoneByEventId: null,
    language,
    forwardedOrQuoted,
  };

  return {
    event,
    ephemeralRawText: primaryPlain.slice(0, 4000),
    language,
  };
}
