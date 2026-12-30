export const ALLOWED_AI_EVENTS = [
  "SUBMITTED",
  "VIEWED",
  "CV_DOWNLOADED",
  "SCREENING_INVITATION",
  "INTERVIEW_INVITATION",
  "REJECTED",
  "OFFER",
  "INCOMPLETE",
  "JOB_ALERT",
  "OTHER",
  "UNKNOWN",
] as const;

export type AiApplicationEventKind = (typeof ALLOWED_AI_EVENTS)[number];

export const ALLOWED_AI_REASON_CODES = [
  "VERIFIED_SUBMISSION",
  "VIEWED_NOTICE",
  "CV_DOWNLOADED",
  "INVITATION",
  "REJECTION",
  "OFFER",
  "NEGATED_SUBMISSION",
  "REMINDER_OR_ALERT",
  "OTHER",
  "UNKNOWN",
] as const;

export type AiReasonCode = (typeof ALLOWED_AI_REASON_CODES)[number];

export interface AiApplicationEventOutput {
  event: AiApplicationEventKind;
  confidence: number;
  eventAt: string | null;
  reasonCode: AiReasonCode;
  needsReview: true;
}

const PERMITTED_KEYS = new Set(["event", "confidence", "eventAt", "reasonCode", "needsReview"]);
const ISO_WITH_TZ_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface SchemaValidationResult {
  valid: boolean;
  data: AiApplicationEventOutput | null;
  error: string | null;
}

/**
 * Strictly validates the JSON output returned by the OpenAI-compatible router.
 * Rejects extra properties (including jobId, stage, commands), out-of-range confidence,
 * timestamps without timezone, non-true needsReview, or malformed JSON.
 * Used identically on both server and client.
 */
export function validateAiApplicationEventObject(raw: unknown): SchemaValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, data: null, error: "AI response must be a JSON object." };
  }

  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);

  for (const key of keys) {
    if (!PERMITTED_KEYS.has(key)) {
      return {
        valid: false,
        data: null,
        error: `AI response contained unexpected property: ${key}`,
      };
    }
  }

  for (const reqKey of PERMITTED_KEYS) {
    if (!(reqKey in obj)) {
      return {
        valid: false,
        data: null,
        error: `AI response missing required property: ${reqKey}`,
      };
    }
  }

  if (
    typeof obj.event !== "string" ||
    !ALLOWED_AI_EVENTS.includes(obj.event as AiApplicationEventKind)
  ) {
    return { valid: false, data: null, error: "AI response contained an unsupported event value." };
  }

  if (
    typeof obj.confidence !== "number" ||
    !Number.isFinite(obj.confidence) ||
    obj.confidence < 0 ||
    obj.confidence > 1
  ) {
    return { valid: false, data: null, error: "AI confidence must be a finite number in [0, 1]." };
  }

  if (obj.eventAt !== null) {
    if (
      typeof obj.eventAt !== "string" ||
      !ISO_WITH_TZ_REGEX.test(obj.eventAt) ||
      !Number.isFinite(Date.parse(obj.eventAt))
    ) {
      return {
        valid: false,
        data: null,
        error: "AI eventAt must be null or a valid ISO-8601 timestamp with timezone.",
      };
    }
  }

  if (
    typeof obj.reasonCode !== "string" ||
    !ALLOWED_AI_REASON_CODES.includes(obj.reasonCode as AiReasonCode)
  ) {
    return { valid: false, data: null, error: "AI response contained an unsupported reasonCode." };
  }

  if (obj.needsReview !== true) {
    return { valid: false, data: null, error: "AI response must set needsReview to true." };
  }

  return {
    valid: true,
    data: {
      event: obj.event as AiApplicationEventKind,
      confidence: obj.confidence,
      eventAt: obj.eventAt as string | null,
      reasonCode: obj.reasonCode as AiReasonCode,
      needsReview: true,
    },
    error: null,
  };
}

export function parseAndValidateAiEventText(rawContent: string): SchemaValidationResult {
  const trimmed = (rawContent || "").trim();
  if (!trimmed) {
    return { valid: false, data: null, error: "AI returned empty content." };
  }

  // Reject markdown code fences or prose wrapping; must be a single JSON object
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return { valid: false, data: null, error: "AI output was not a strict JSON object." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { valid: false, data: null, error: "AI output could not be parsed as JSON." };
  }

  return validateAiApplicationEventObject(parsed);
}
