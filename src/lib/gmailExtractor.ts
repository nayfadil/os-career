import { sanitizeHttpsUrlWithInfo } from "./jobService.ts";
import type {
  GmailExtractedCandidate,
  GmailRejectedLink,
  JobQuality,
} from "../types/career.ts";

export interface GmailMimeHeader {
  name?: string;
  value?: string;
}

export interface GmailMimePayload {
  mimeType?: string;
  filename?: string;
  headers?: GmailMimeHeader[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailMimePayload[];
}

export interface GmailMessageInput {
  id: string;
  internalDate?: string;
  payload?: GmailMimePayload;
}

export interface MessageExtractionResult {
  candidates: GmailExtractedCandidate[];
  rejected: GmailRejectedLink[];
  extractedLinks: number;
  duplicateLinks: number;
  messageDigest: string;
}

/**
 * Decodes Gmail base64url strings cleanly in both browser and Node without DOM APIs.
 */
export function decodeBase64Url(data: string): string {
  if (!data) return "";
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(padded, "base64").toString("utf8");
  }
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

/**
 * Deterministic lightweight FNV-1a 64-bit hex digest for local message deduplication.
 * Works identically in browser and Node without exposing raw message IDs or content.
 */
export function computeLocalMessageDigest(ownerKey: string, messageId: string): string {
  const input = `${ownerKey || "guest"}::${messageId}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `msg_${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function getHeaderValue(payload: GmailMimePayload | undefined, name: string): string {
  const target = name.toLowerCase();
  const found = (payload?.headers ?? []).find((h) => h.name?.toLowerCase() === target);
  return found?.value?.trim() ?? "";
}

/**
 * Recursively extracts text/plain and text/html bodies from nested MIME parts in memory.
 * Strictly ignores attachments (never downloads or reads attachment payloads).
 */
export function parseMimeMessageParts(payload: GmailMimePayload | undefined): {
  plainText: string;
  htmlText: string;
} {
  const plains: string[] = [];
  const htmls: string[] = [];

  const walk = (part: GmailMimePayload | undefined) => {
    if (!part) return;
    // Never process attachment parts
    if (part.filename && part.filename.trim().length > 0) return;
    if (part.body?.attachmentId) return;

    const mime = (part.mimeType ?? "").toLowerCase();
    if (mime === "text/plain" && part.body?.data) {
      plains.push(decodeBase64Url(part.body.data));
    } else if (mime === "text/html" && part.body?.data) {
      htmls.push(decodeBase64Url(part.body.data));
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  };

  walk(payload);
  return {
    plainText: plains.join("\n"),
    htmlText: htmls.join("\n"),
  };
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&middot;|&centerdot;/gi, "·")
    .replace(/&bull;/gi, "•")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "-")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    });
}

function stripTagsToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function stripHtmlBlockToLines(html: string): string[] {
  const withNewlines = html
    .replace(/<script[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "\n")
    .replace(/<(?:br|\/p|\/div|\/tr|\/td|\/th|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(withNewlines)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 2 && line.length <= 180);
}

interface RawExtractedLink {
  rawUrl: string;
  anchorText: string;
  contextLines: string[];
}

export function extractRawLinksFromContent(htmlText: string, plainText: string): RawExtractedLink[] {
  const results: RawExtractedLink[] = [];

  if (htmlText) {
    // Strip script/style blocks first so we never parse links inside scripts
    const cleanedHtml = htmlText
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ");
    const anchorRegex = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
    const matches: Array<{
      href: string;
      text: string;
      start: number;
      end: number;
    }> = [];

    let match: RegExpExecArray | null;
    while ((match = anchorRegex.exec(cleanedHtml)) !== null) {
      const href = decodeHtmlEntities((match[1] || match[2] || match[3] || "").trim());
      const text = stripTagsToText(match[4] || "");
      if (href) {
        matches.push({
          href,
          text,
          start: match.index,
          end: match.index + match[0].length,
        });
      }
    }

    for (let i = 0; i < matches.length; i += 1) {
      const curr = matches[i];
      const nextStart = i + 1 < matches.length ? matches[i + 1].start : cleanedHtml.length;
      // Capture text sitting immediately after </a> before the next link (up to 700 chars)
      // because LinkedIn, JobStreet, and Indeed place "Company · Location (Remote)" right after </a>.
      const trailingHtml = cleanedHtml.slice(curr.end, Math.min(nextStart, curr.end + 700));
      const contextLines = stripHtmlBlockToLines(trailingHtml).slice(0, 5);
      results.push({
        rawUrl: curr.href,
        anchorText: curr.text,
        contextLines,
      });
    }
  }

  if (plainText) {
    const lines = plainText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const urlRegex = /((?:https?|javascript):\/\/[^\s<>()]+|javascript:[^\s<>()]+)/gi;

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
      const line = lines[lineIdx];
      urlRegex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = urlRegex.exec(line)) !== null) {
        const rawUrl = match[1].replace(/[.,;!?]+$/, "").trim();
        if (!rawUrl) continue;
        // Collect up to 2 preceding non-URL lines (Title / Company · Location) as context
        const contextLines: string[] = [];
        for (let back = Math.max(0, lineIdx - 2); back < lineIdx; back += 1) {
          if (!/^https?:\/\//i.test(lines[back])) {
            contextLines.push(lines[back]);
          }
        }
        results.push({ rawUrl, anchorText: "", contextLines });
      }
    }
  }

  return results;
}

const IGNORED_LINK_PATTERNS = [
  /unsubscribe/i,
  /email-preferences/i,
  /notification-settings/i,
  /manage-alerts/i,
  /privacy-policy/i,
  /terms-of-service/i,
  /help-center/i,
  /\/login\b/i,
  /\/signin\b/i,
  /\/sign-in\b/i,
  /\/auth\//i,
  /\/oauth/i,
  /magic-link/i,
  /reset-password/i,
  /account\/settings/i,
  /myaccount\.google\.com/i,
];

interface ResolvedSourceLink {
  id: string;
  source: string;
  canonicalUrl: string;
  fallbackWarning: boolean;
  ambiguous: boolean;
}

function resolveSupportedJobLink(rawUrl: string): {
  resolved?: ResolvedSourceLink;
  rejectedReason?: string;
  domain?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { rejectedReason: "Malformed URL." };
  }

  const host = parsed.hostname.toLowerCase();

  if (parsed.protocol !== "https:") {
    return { rejectedReason: `Unsafe or non-HTTPS scheme (${parsed.protocol}).`, domain: host };
  }
  if (parsed.username || parsed.password) {
    return { rejectedReason: "URL contains embedded credentials.", domain: host };
  }
  if (IGNORED_LINK_PATTERNS.some((re) => re.test(parsed.pathname + parsed.search))) {
    return { rejectedReason: "Non-vacancy utility, unsubscribe, or login link.", domain: host };
  }

  // LinkedIn: /jobs/view/<id>, /comm/jobs/view/<id>, or currentJobId=<id>
  if (/(^|\.)linkedin\.com$/i.test(host)) {
    const pathMatch = parsed.pathname.match(/\/(?:comm\/)?jobs\/view\/(?:[^/]*-)?(\d{5,20})/i);
    const paramId = parsed.searchParams.get("currentJobId") || parsed.searchParams.get("jobId");
    const jobId = pathMatch?.[1] || (paramId && /^\d{5,20}$/.test(paramId) ? paramId : null);
    if (!jobId) {
      return {
        rejectedReason: "LinkedIn link does not contain a verifiable job listing ID.",
        domain: host,
      };
    }
    return {
      resolved: {
        id: `linkedin:${jobId}`,
        source: "LinkedIn",
        canonicalUrl: `https://www.linkedin.com/jobs/view/${jobId}`,
        fallbackWarning: false,
        ambiguous: false,
      },
    };
  }

  // JobStreet: /job/<id> or jobId=<id>
  if (/(^|\.)jobstreet\.(com|com\.my|co\.id|com\.sg|com\.ph)$/i.test(host)) {
    const pathMatch = parsed.pathname.match(/\/job\/(?:[^/]*-)?(\d{5,20})/i);
    const paramId = parsed.searchParams.get("jobId");
    const jobId = pathMatch?.[1] || (paramId && /^\d{5,20}$/.test(paramId) ? paramId : null);
    if (!jobId) {
      return {
        rejectedReason: "JobStreet link does not identify a specific vacancy ID.",
        domain: host,
      };
    }
    return {
      resolved: {
        id: `jobstreet:${jobId}`,
        source: "JobStreet",
        canonicalUrl: `https://${host}/job/${jobId}`,
        fallbackWarning: false,
        ambiguous: false,
      },
    };
  }

  // Indeed: jk=<hex/alnum> or vjk=<hex/alnum>
  if (/(^|\.)indeed\.(com|com\.my|co\.id|com\.sg|co\.uk)$/i.test(host)) {
    const jk = parsed.searchParams.get("jk") || parsed.searchParams.get("vjk");
    if (!jk || !/^[a-z0-9_-]{6,40}$/i.test(jk)) {
      return {
        rejectedReason: "Indeed link is missing a valid job key (jk/vjk).",
        domain: host,
      };
    }
    return {
      resolved: {
        id: `indeed:${jk}`,
        source: "Indeed",
        canonicalUrl: `https://${host}/viewjob?jk=${encodeURIComponent(jk)}`,
        fallbackWarning: false,
        ambiguous: false,
      },
    };
  }

  // Glassdoor: /job-listing/...?jl=<numeric>
  if (/(^|\.)glassdoor\.(com|co\.uk|com\.my|co\.id|sg)$/i.test(host)) {
    const sanitized = sanitizeHttpsUrlWithInfo(rawUrl);
    const jl = sanitized.url ? new URL(sanitized.url).searchParams.get("jl") : null;
    if (!sanitized.url || !jl || sanitized.fallbackWarning) {
      return {
        rejectedReason: "Glassdoor link is missing a valid single listing ID (jl).",
        domain: host,
      };
    }
    return {
      resolved: {
        id: `glassdoor:${jl}`,
        source: "Glassdoor",
        canonicalUrl: sanitized.url,
        fallbackWarning: false,
        ambiguous: false,
      },
    };
  }

  // Generic / Recruiter HTTPS job page fallback
  const looksLikeJobPath = /\/(jobs?|careers?|vacanc|positions?|openings?|apply|posting)/i.test(
    parsed.pathname
  );
  if (!looksLikeJobPath) {
    return {
      rejectedReason: "Link does not match a supported job portal or career listing path.",
      domain: host,
    };
  }

  const sanitized = sanitizeHttpsUrlWithInfo(rawUrl);
  if (!sanitized.url) {
    return { rejectedReason: "Failed HTTPS URL sanitization.", domain: host };
  }

  const digest = computeLocalMessageDigest(host, sanitized.url).slice(4, 16);
  return {
    resolved: {
      id: `recruiter:${digest}`,
      source: "Recruiter",
      canonicalUrl: sanitized.url,
      fallbackWarning: sanitized.fallbackWarning,
      ambiguous: true,
    },
  };
}

const GENERIC_ANCHOR_RE =
  /^(view job|view jobs|apply|apply now|easy apply|see job|see more jobs|see all jobs|learn more|click here|save|save job|view all|get started|open)$/i;

function normalizeTextForKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isPlaceholderCompany(company: string): boolean {
  const norm = normalizeTextForKey(company);
  return !norm || norm === "confirm from listing" || norm === "unknown" || norm === "unknown company";
}

function isPlaceholderLocation(location: string): boolean {
  const norm = normalizeTextForKey(location);
  return !norm || norm === "unknown";
}

function qualityRank(quality: JobQuality): number {
  if (quality === "full") return 3;
  if (quality === "partial") return 2;
  return 1;
}

/**
 * Computes a normalized deduplication fingerprint for a Gmail-extracted candidate
 * so identical vacancies reposted with different tracking/job IDs or repeated
 * across alert emails collapse into a single distinct candidate.
 */
export function computeCandidateDedupKey(cand: {
  source: string;
  title: string;
  company: string;
  location: string;
}): string {
  const sourceKey = normalizeTextForKey(cand.source);
  const titleKey = normalizeTextForKey(cand.title);
  const companyKey = isPlaceholderCompany(cand.company) ? "" : normalizeTextForKey(cand.company);
  const locationKey = isPlaceholderLocation(cand.location) ? "" : normalizeTextForKey(cand.location);
  return `${sourceKey}|${titleKey}|${companyKey}|${locationKey}`;
}

/**
 * Returns true if `incoming` has richer metadata than `existing` (better quality,
 * real company instead of placeholder, known location, or newer postedAt).
 */
export function isRicherCandidate(
  incoming: GmailExtractedCandidate,
  existing: GmailExtractedCandidate
): boolean {
  const qDiff = qualityRank(incoming.quality) - qualityRank(existing.quality);
  if (qDiff !== 0) return qDiff > 0;

  const incomingHasCompany = !isPlaceholderCompany(incoming.company);
  const existingHasCompany = !isPlaceholderCompany(existing.company);
  if (incomingHasCompany !== existingHasCompany) return incomingHasCompany;

  const incomingHasLoc = !isPlaceholderLocation(incoming.location);
  const existingHasLoc = !isPlaceholderLocation(existing.location);
  if (incomingHasLoc !== existingHasLoc) return incomingHasLoc;

  if (incoming.title.length !== existing.title.length && incoming.title.length <= 140) {
    return incoming.title.length > existing.title.length;
  }

  return incoming.postedAt > existing.postedAt;
}

function parseTitleCompanyText(rawText: string): {
  title: string;
  company: string;
  location: string;
  quality: JobQuality;
} | null {
  const clean = rawText
    .replace(/^(re:|fwd:|job alert:|new job alert:)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean || clean.length < 4 || GENERIC_ANCHOR_RE.test(clean)) {
    return null;
  }

  // Format: "Company is hiring: Role Title" (common LinkedIn alert format)
  const hiringMatch = clean.match(/^(.+?)\s+is\s+hiring\s*:\s*(.+)$/i);
  if (hiringMatch) {
    const company = hiringMatch[1].trim().slice(0, 120);
    const title = hiringMatch[2].trim().slice(0, 140);
    if (title && company) {
      return { title, company, location: "Unknown", quality: "partial" };
    }
  }

  // Format: "Title | Company | Location" or "Title · Company · Location"
  const pipeParts = clean.split(/\s*[|·]\s*/).filter(Boolean);
  if (pipeParts.length >= 2) {
    return {
      title: pipeParts[0].slice(0, 140),
      company: pipeParts[1].slice(0, 120),
      location: (pipeParts[2] || "Unknown").slice(0, 120),
      quality: "partial",
    };
  }

  // Format: "Title at Company - Location" or "Title at Company"
  const atMatch = clean.match(/^(.+?)\s+at\s+([^(-]+?)(?:\s*(?:[-,(]|\u2013|\u2014)\s*(.+?)\)?)?$/i);
  if (atMatch) {
    return {
      title: atMatch[1].trim().slice(0, 140),
      company: atMatch[2].trim().slice(0, 120),
      location: (atMatch[3]?.trim() || "Unknown").slice(0, 120),
      quality: "partial",
    };
  }

  return {
    title: clean.slice(0, 140),
    company: "Confirm from listing",
    location: "Unknown",
    quality: "unavailable",
  };
}

const CARD_NOISE_RE =
  /^(easy apply|actively recruiting|be an early applicant|promoted|top applicant|view all jobs|see all jobs|view job|apply now|apply|save|expand your search|recommendations based on your activity|remote jobs|capital markets jobs|jobs for you|new jobs|\d+\+?\s+(connections?|alumni|applicants?|school alumni)\b|\d+\s+(minutes?|hours?|days?|weeks?)\s+ago)$/i;

const SALARY_LINE_RE =
  /(?:MYR|RM|USD|SGD|IDR|EUR|GBP|AUD|\$|€|£)\s*\d[\d,.]*(?:\s*[kKmM])?(?:\s*[-–to]+\s*(?:MYR|RM|USD|SGD|IDR|EUR|GBP|AUD|\$|€|£)?\s*\d[\d,.]*(?:\s*[kKmM])?)?(?:\s*\/\s*(?:yr|year|mo|month|hr|hour))?/i;

function extractWorkModeAndLocation(rawLocation: string): {
  location: string;
  workMode: string;
} {
  let text = rawLocation.replace(/\s+/g, " ").trim();
  let workMode = "";

  const parenMatch = text.match(/\(\s*(Remote|Hybrid|On-?site|Onsite)\s*\)/i);
  if (parenMatch) {
    const mode = parenMatch[1].toLowerCase();
    workMode = mode === "remote" ? "Remote" : mode === "hybrid" ? "Hybrid" : "On-site";
    text = text.replace(parenMatch[0], "").replace(/\s+/g, " ").trim();
  } else if (/\b(Remote|Hybrid|On-?site)\b/i.test(text)) {
    const m = text.match(/\b(Remote|Hybrid|On-?site)\b/i)!;
    const mode = m[1].toLowerCase();
    workMode = mode === "remote" ? "Remote" : mode === "hybrid" ? "Hybrid" : "On-site";
  }

  const cleanedLocation = text.replace(/^[-·•|,:\s]+|[-·•|,:\s]+$/g, "").trim();
  return {
    location: cleanedLocation || "Unknown",
    workMode,
  };
}

function parseCardContextLines(
  contextLines: string[],
  currentTitle: string
): {
  company: string;
  location: string;
  workMode: string;
  salary: string;
} {
  let company = "";
  let location = "";
  let workMode = "";
  let salary = "";

  const titleNorm = normalizeTextForKey(currentTitle);
  const meaningfulLines: string[] = [];

  for (const raw of contextLines) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || line.length < 2) continue;
    if (CARD_NOISE_RE.test(line) || GENERIC_ANCHOR_RE.test(line)) continue;
    if (normalizeTextForKey(line) === titleNorm) continue;
    if (/^https?:\/\//i.test(line)) continue;

    // Extract salary if present on its own line
    if (!salary && SALARY_LINE_RE.test(line)) {
      const m = line.match(SALARY_LINE_RE);
      if (m) salary = m[0].trim();
      // If the line is purely salary, don't treat it as company/location
      const withoutSalary = line.replace(SALARY_LINE_RE, "").replace(/[\s·•|/-]+/g, "").trim();
      if (!withoutSalary) continue;
    }

    meaningfulLines.push(line);
  }

  for (const line of meaningfulLines) {
    // Primary LinkedIn/JobStreet/Indeed card pattern: "Company · Location (Remote)"
    const sepParts = line
      .split(/\s*[·•|]\s*/)
      .map((p) => p.trim())
      .filter((p) => p && !CARD_NOISE_RE.test(p));

    if (sepParts.length >= 2) {
      if (!company) {
        company = sepParts[0].slice(0, 120);
      }
      if (!location) {
        const locParsed = extractWorkModeAndLocation(sepParts.slice(1).join(", "));
        if (locParsed.location !== "Unknown") location = locParsed.location.slice(0, 120);
        if (!workMode && locParsed.workMode) workMode = locParsed.workMode;
      }
      break;
    }
  }

  // Fallback for two-line cards: Line 1 = Company, Line 2 = Location (Remote/Hybrid/On-site)
  if (!company && meaningfulLines.length >= 1) {
    const first = meaningfulLines[0];
    // Avoid mistaking a pure location+workmode line for a company
    if (/\((Remote|Hybrid|On-?site|Onsite)\)/i.test(first)) {
      const locParsed = extractWorkModeAndLocation(first);
      if (locParsed.location !== "Unknown") location = locParsed.location.slice(0, 120);
      if (!workMode && locParsed.workMode) workMode = locParsed.workMode;
    } else if (first.length <= 90) {
      company = first.slice(0, 120);
      if (meaningfulLines.length >= 2 && !location) {
        const locParsed = extractWorkModeAndLocation(meaningfulLines[1]);
        if (locParsed.location !== "Unknown") location = locParsed.location.slice(0, 120);
        if (!workMode && locParsed.workMode) workMode = locParsed.workMode;
      }
    }
  }

  return { company, location, workMode, salary };
}

function parseAnchorMetadata(
  anchorTexts: string[],
  contextLines: string[],
  subject: string
): {
  title: string;
  company: string;
  location: string;
  workMode: string;
  salary: string;
  quality: JobQuality;
} {
  // Prefer the richest non-generic anchor text among all links sharing this canonical job ID
  let best: { title: string; company: string; location: string; quality: JobQuality } | null = null;
  for (const text of anchorTexts) {
    const parsed = parseTitleCompanyText(text);
    if (!parsed) continue;
    if (
      !best ||
      qualityRank(parsed.quality) > qualityRank(best.quality) ||
      (qualityRank(parsed.quality) === qualityRank(best.quality) &&
        parsed.title.length > best.title.length)
    ) {
      best = parsed;
    }
  }

  if (!best) {
    best = parseTitleCompanyText(subject) ?? {
      title: "Untitled vacancy from alert",
      company: "Confirm from listing",
      location: "Unknown",
      quality: "unavailable",
    };
  }

  const cardCtx = parseCardContextLines(contextLines, best.title);

  const finalCompany =
    !isPlaceholderCompany(best.company)
      ? best.company
      : cardCtx.company || "Confirm from listing";

  const baseLoc = extractWorkModeAndLocation(best.location);
  const finalLocation =
    !isPlaceholderLocation(baseLoc.location)
      ? baseLoc.location
      : cardCtx.location || "Unknown";

  const finalWorkMode = baseLoc.workMode || cardCtx.workMode || "";
  const finalSalary = cardCtx.salary || "";

  const hasCardDetails =
    !isPlaceholderCompany(finalCompany) || !isPlaceholderLocation(finalLocation) || Boolean(finalWorkMode);

  return {
    title: best.title,
    company: finalCompany,
    location: finalLocation,
    workMode: finalWorkMode,
    salary: finalSalary,
    quality: hasCardDetails ? "partial" : best.quality,
  };
}

/**
 * Pure extractor: parses one synthetic or live Gmail message into deduplicated
 * unassessed job candidates + rejected link reasons.
 */
export function extractVacanciesFromGmailMessage(
  message: GmailMessageInput,
  ownerKey = "guest"
): MessageExtractionResult {
  const messageDigest = computeLocalMessageDigest(ownerKey, message.id);
  const subject = getHeaderValue(message.payload, "Subject");
  const postedAt = message.internalDate
    ? new Date(Number(message.internalDate)).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const { plainText, htmlText } = parseMimeMessageParts(message.payload);
  const rawLinks = extractRawLinksFromContent(htmlText, plainText);

  const rejected: GmailRejectedLink[] = [];
  const groupedById = new Map<
    string,
    {
      resolved: ResolvedSourceLink;
      anchorTexts: string[];
      contextLines: string[];
      count: number;
    }
  >();
  let extractedLinks = 0;
  let duplicateLinks = 0;

  // Step 1: Resolve all links and group by canonical job ID so empty logo links
  // never shadow the real title/company anchor text or adjacent card details.
  rawLinks.forEach((link, idx) => {
    const resolution = resolveSupportedJobLink(link.rawUrl);
    if (!resolution.resolved) {
      rejected.push({
        rowNumber: idx + 1,
        source: resolution.domain ?? "Unknown",
        reason: resolution.rejectedReason ?? "Unsupported link.",
        domain: resolution.domain,
      });
      return;
    }

    extractedLinks += 1;
    const item = resolution.resolved;
    const existing = groupedById.get(item.id);
    if (existing) {
      duplicateLinks += 1;
      existing.count += 1;
      if (link.anchorText) {
        existing.anchorTexts.push(link.anchorText);
      }
      if (link.contextLines.length > 0) {
        existing.contextLines.push(...link.contextLines);
      }
      return;
    }

    groupedById.set(item.id, {
      resolved: item,
      anchorTexts: link.anchorText ? [link.anchorText] : [],
      contextLines: [...link.contextLines],
      count: 1,
    });
  });

  // Step 2: Build candidates and collapse exact semantic duplicates (e.g., multiple
  // LinkedIn IDs in the same alert falling back to the identical title/company/location).
  const dedupedByContent = new Map<string, GmailExtractedCandidate>();

  for (const group of groupedById.values()) {
    const item = group.resolved;
    const meta = parseAnchorMetadata(group.anchorTexts, group.contextLines, subject);

    const detailBits = [
      !isPlaceholderCompany(meta.company) ? meta.company : null,
      !isPlaceholderLocation(meta.location) ? meta.location : null,
      meta.workMode || null,
      meta.salary || null,
    ].filter(Boolean);

    const candidate: GmailExtractedCandidate = {
      id: item.id,
      title: meta.title,
      company: meta.company,
      location: meta.location,
      workMode: meta.workMode || undefined,
      salary: meta.salary || undefined,
      source: item.source,
      url: item.canonicalUrl,
      urlFallbackWarning: item.fallbackWarning || item.ambiguous,
      postedAt,
      quality: meta.quality,
      summary:
        meta.quality === "partial" && detailBits.length > 0
          ? `Extracted from ${item.source} alert email (${meta.title} · ${detailBits.join(" · ")}). Confirm full description on employer listing before scoring.`
          : `Title-only link extracted from ${item.source} alert email. Retrieve full description before scoring.`,
      messageDigest,
      ambiguous: item.ambiguous,
    };

    const contentKey = computeCandidateDedupKey(candidate);
    const prior = dedupedByContent.get(contentKey);
    if (prior) {
      duplicateLinks += 1;
      if (isRicherCandidate(candidate, prior)) {
        dedupedByContent.set(contentKey, candidate);
      }
      continue;
    }
    dedupedByContent.set(contentKey, candidate);
  }

  return {
    candidates: Array.from(dedupedByContent.values()),
    rejected,
    extractedLinks,
    duplicateLinks,
    messageDigest,
  };
}

/**
 * Converts selected GmailExtractedCandidate records into a schemaVersion 1 JSON string
 * so they pass through the exact same previewFlexibleImport and applyImportPreview pipeline.
 * Never invents scores, eligibility, salary, requirements, or profile revisions.
 */
export function candidatesToSchemaVersion1Json(candidates: GmailExtractedCandidate[]): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      jobs: candidates.map((c) => ({
        id: c.id,
        title: c.title,
        company: c.company,
        location: c.location,
        source: c.source,
        url: c.url ?? undefined,
        workMode: c.workMode ?? "",
        salary: c.salary ?? "",
        experienceLevel: "",
        postedAt: c.postedAt,
        quality: c.quality,
        eligibility: "unknown",
        score: null,
        coverage: null,
        profileRevision: null,
        summary: c.summary,
        requirements: [],
        recommendation: "Imported from Gmail alert (unassessed). Add the full job description in Radar for matching.",
        mock: false,
      })),
    },
    null,
    2
  );
}
