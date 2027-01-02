export const MAX_AI_EXCERPT_LENGTH = 1200;

export interface SanitizedExcerptResult {
  excerpt: string;
  removedPatterns: string[];
  blockedReasons: string[];
  safeToSend: boolean;
}

const SIGNATURE_CUTOFF_PATTERNS = [
  /\n--\s*\n[\s\S]*$/m,
  /\n(?:best regards|kind regards|warm regards|sincerely|cheers|regards|hormat kami|salam hangat),?\s*\n[\s\S]*$/im,
  /\nsent from my (?:iphone|ipad|android|mobile)[\s\S]*$/im,
  /\nthis email (?:and any attachments|is confidential)[\s\S]*$/im,
];

/**
 * Strips signatures, quoted threads, URLs/tracking links, email addresses,
 * phone numbers, OAuth/Bearer/API tokens, and attachment references before
 * showing the outbound preview or transmitting to the server.
 */
export function sanitizeExcerptForAi(rawText: string, limit = MAX_AI_EXCERPT_LENGTH): SanitizedExcerptResult {
  const removedPatterns: string[] = [];
  let text = (rawText || "").replace(/\r\n/g, "\n");

  // 1. Strip quoted reply blocks
  const beforeQuotes = text;
  text = text
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, " ")
    .replace(/On\s+.{5,120}\s+wrote:[\s\S]*$/im, " ")
    .replace(/----------\s*forwarded message\s*----------[\s\S]*$/im, " ")
    .split("\n")
    .filter((line) => !line.trim().startsWith(">"))
    .join("\n");
  if (text !== beforeQuotes) removedPatterns.push("quoted threads");

  // 2. Strip signatures and confidentiality footers
  for (const sigPattern of SIGNATURE_CUTOFF_PATTERNS) {
    if (sigPattern.test(text)) {
      text = text.replace(sigPattern, "");
      if (!removedPatterns.includes("signature/footer")) {
        removedPatterns.push("signature/footer");
      }
    }
  }

  // 3. Strip OAuth/JWT/API tokens and Bearer credentials
  const tokenRegex =
    /\b(?:Bearer\s+[A-Za-z0-9._\-~+/]+=*|ya29\.[A-Za-z0-9._\-]+|eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}|sk-[A-Za-z0-9_\-]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_\-]{20,})\b/g;
  if (tokenRegex.test(text)) {
    text = text.replace(tokenRegex, "[REDACTED_TOKEN]");
    removedPatterns.push("tokens/credentials");
  }

  // 4. Strip URLs and tracking links
  const urlRegex = /\bhttps?:\/\/[^\s<>()]+/gi;
  if (urlRegex.test(text)) {
    text = text.replace(urlRegex, "[LINK_REMOVED]");
    removedPatterns.push("links/tracking URLs");
  }

  // 5. Strip email addresses
  const emailRegex = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
  if (emailRegex.test(text)) {
    text = text.replace(emailRegex, "[EMAIL_REMOVED]");
    removedPatterns.push("email addresses");
  }

  // 6. Strip phone numbers (international and local formats)
  const phoneRegex = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}\b/g;
  if (phoneRegex.test(text)) {
    text = text.replace(phoneRegex, "[PHONE_REMOVED]");
    removedPatterns.push("phone numbers");
  }

  // 7. Strip attachment filename references
  const attachmentRegex = /\b[\w.\- ]+\.(?:pdf|docx?|xlsx?|pptx?|zip)\b/gi;
  if (attachmentRegex.test(text)) {
    text = text.replace(attachmentRegex, "[ATTACHMENT_REMOVED]");
    removedPatterns.push("attachment names");
  }

  // Collapse whitespace and enforce bounded length
  text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length > limit) {
    text = text.slice(0, limit).trim();
    removedPatterns.push(`truncated to ${limit} chars`);
  }

  const blockedReasons = detectResidualSensitiveContent(text, limit);
  return {
    excerpt: text,
    removedPatterns,
    blockedReasons,
    safeToSend: text.length > 0 && blockedReasons.length === 0,
  };
}

/**
 * Server-side and client-side residual sensitive content check.
 * Blocks transmission if any unredacted credential, token, URL, email, or phone remains.
 */
export function detectResidualSensitiveContent(text: string, limit = MAX_AI_EXCERPT_LENGTH): string[] {
  const reasons: string[] = [];
  if (!text || !text.trim()) {
    reasons.push("Excerpt is empty after redaction.");
    return reasons;
  }
  if (text.length > limit) {
    reasons.push(`Excerpt exceeds maximum length of ${limit} characters.`);
  }
  if (
    /\b(?:Bearer\s+[A-Za-z0-9._\-~+/]+=*|ya29\.[A-Za-z0-9._\-]+|eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}|sk-[A-Za-z0-9_\-]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_\-]{20,})\b/.test(
      text
    )
  ) {
    reasons.push("Residual access token or API credential detected.");
  }
  if (/\bhttps?:\/\/[^\s<>()]+/i.test(text)) {
    reasons.push("Residual URL or tracking link detected.");
  }
  if (/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/.test(text)) {
    reasons.push("Residual email address detected.");
  }
  if (/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}\b/.test(text)) {
    reasons.push("Residual phone number detected.");
  }
  return reasons;
}
