import { parseApplicationEventFromMessage } from "./applicationEvents.ts";
import {
  computeCandidateDedupKey,
  computeLocalMessageDigest,
  extractVacanciesFromGmailMessage,
  getHeaderValue,
  isRicherCandidate,
} from "./gmailExtractor.ts";
import type { GmailMessageInput } from "./gmailExtractor.ts";
import type {
  AlertSenderKey,
  ApplicationEvent,
  ApplicationScanResult,
  GmailExtractedCandidate,
  GmailRejectedLink,
  GmailScanFilter,
  GmailScanResult,
} from "../types/career.ts";

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const GOOGLE_PERMISSIONS_URL = "https://myaccount.google.com/permissions";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export const ALERT_SENDER_DOMAINS: Record<AlertSenderKey, string[]> = {
  linkedin: ["jobalerts-noreply@linkedin.com", "jobs-noreply@linkedin.com", "linkedin.com"],
  jobstreet: ["jobstreet.com", "jobstreet.com.my", "jobstreet.co.id", "seek.com"],
  indeed: ["alert@indeed.com", "indeedemail.com", "indeed.com"],
  glassdoor: ["noreply@glassdoor.com", "glassdoor.com"],
};

export const DEFAULT_GMAIL_FILTER: GmailScanFilter = {
  days: 7,
  senders: ["linkedin", "jobstreet", "indeed", "glassdoor"],
  label: "",
  recruiterSender: "",
  maxMessages: 25,
};

export class GmailClientError extends Error {
  public readonly code:
    | "TOKEN_EXPIRED"
    | "PERMISSION_DENIED"
    | "MAILBOX_MISMATCH"
    | "RATE_LIMITED"
    | "SERVER_ERROR"
    | "CANCELLED"
    | "NETWORK_ERROR";

  constructor(code: GmailClientError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Builds a bounded Gmail search query using Unix epoch timestamps, excluding spam and trash,
 * restricted to selected job-alert senders, optional user label, and optional explicit recruiter sender.
 */
export function buildGmailSearchQuery(
  filter: GmailScanFilter,
  nowEpochSec = Math.floor(Date.now() / 1000)
): string {
  const safeDays = Math.min(30, Math.max(1, Math.floor(filter.days || 7)));
  const afterEpoch = nowEpochSec - safeDays * 86400;
  const parts: string[] = [`after:${afterEpoch}`, "-in:spam", "-in:trash"];

  const fromClauses: string[] = [];
  for (const key of filter.senders) {
    const domains = ALERT_SENDER_DOMAINS[key] ?? [];
    for (const d of domains) {
      fromClauses.push(`from:${d}`);
    }
  }

  const recruiter = filter.recruiterSender.trim().replace(/["'()]/g, "");
  if (recruiter) {
    fromClauses.push(`from:${recruiter}`);
  }

  if (fromClauses.length > 0) {
    parts.push(`(${fromClauses.join(" OR ")})`);
  }

  const cleanLabel = filter.label.trim().replace(/[^a-zA-Z0-9_\-/ ]/g, "");
  if (cleanLabel) {
    const quoted = cleanLabel.includes(" ") ? `"${cleanLabel}"` : cleanLabel;
    parts.push(`label:${quoted}`);
  }

  return parts.join(" ");
}

/**
 * Verifies that a message's From header matches the user's selected alert senders
 * or explicitly entered recruiter sender before fetching full message content.
 */
export function isVerifiedAlertSender(fromHeader: string, filter: GmailScanFilter): boolean {
  const fromLower = fromHeader.toLowerCase();
  if (!fromLower) return false;

  const recruiter = filter.recruiterSender.trim().toLowerCase();
  if (recruiter && fromLower.includes(recruiter)) {
    return true;
  }

  for (const key of filter.senders) {
    const domains = ALERT_SENDER_DOMAINS[key] ?? [];
    if (domains.some((d) => fromLower.includes(d.toLowerCase()))) {
      return true;
    }
  }

  // If user selected only a Gmail label and no senders, allow messages in that label
  if (filter.senders.length === 0 && !recruiter && filter.label.trim().length > 0) {
    return true;
  }

  return false;
}

async function fetchGmailJson<T>(
  url: string,
  accessToken: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
  maxRetries = 2
): Promise<T> {
  let attempt = 0;
  while (true) {
    if (signal?.aborted) {
      throw new GmailClientError("CANCELLED", "Scan cancelled by user.");
    }

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        signal,
      });
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
        throw new GmailClientError("CANCELLED", "Scan cancelled by user.");
      }
      throw new GmailClientError(
        "NETWORK_ERROR",
        "Could not reach Gmail API. Check your network connection and try again."
      );
    }

    if (response.status === 401) {
      throw new GmailClientError(
        "TOKEN_EXPIRED",
        "Gmail access token expired or was revoked. Reconnect Gmail to continue."
      );
    }
    if (response.status === 403) {
      throw new GmailClientError(
        "PERMISSION_DENIED",
        "Gmail API returned 403 Forbidden. Confirm gmail.readonly consent was granted, Gmail API is enabled, and your Google account is listed as an OAuth test user."
      );
    }
    if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
      attempt += 1;
      const delayMs = 250 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }
    if (response.status === 429) {
      throw new GmailClientError(
        "RATE_LIMITED",
        "Gmail API rate limit reached (429). Wait a moment and try scanning a smaller window."
      );
    }
    if (!response.ok) {
      throw new GmailClientError(
        "SERVER_ERROR",
        `Gmail API request failed with HTTP ${response.status}.`
      );
    }

    return (await response.json()) as T;
  }
}

/**
 * Verifies the authorized Gmail mailbox matches the signed-in Google account email
 * before listing any messages. Account hints alone do not enforce identity.
 */
export async function verifyGmailMailbox(
  accessToken: string,
  expectedEmail: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<{ mailboxEmail: string }> {
  const profile = await fetchGmailJson<{ emailAddress?: string }>(
    `${GMAIL_API_BASE}/profile`,
    accessToken,
    fetchImpl,
    signal
  );

  const mailboxEmail = (profile.emailAddress ?? "").trim().toLowerCase();
  const expected = expectedEmail.trim().toLowerCase();

  if (!mailboxEmail || mailboxEmail !== expected) {
    throw new GmailClientError(
      "MAILBOX_MISMATCH",
      "The connected Gmail mailbox does not match your signed-in Google account. Disconnect and reconnect using the same account."
    );
  }

  return { mailboxEmail };
}

export interface ScanGmailParams {
  accessToken: string;
  expectedEmail: string;
  ownerKey: string;
  filter: GmailScanFilter;
  alreadyScannedDigests: string[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onProgress?: (statusText: string) => void;
}

/**
 * Executes a bounded, user-triggered, read-only Gmail scan with concurrency limits,
 * metadata sender verification, cancellation support, and account-scoped deduplication.
 */
export async function scanGmailJobAlerts(params: ScanGmailParams): Promise<GmailScanResult> {
  const {
    accessToken,
    expectedEmail,
    ownerKey,
    filter,
    alreadyScannedDigests,
    signal,
    fetchImpl = fetch,
    onProgress,
  } = params;

  onProgress?.("Verifying authorized Gmail mailbox...");
  await verifyGmailMailbox(accessToken, expectedEmail, fetchImpl, signal);

  const cap = Math.min(100, Math.max(1, Math.floor(filter.maxMessages || 25)));
  const query = buildGmailSearchQuery(filter);
  const messageIds: string[] = [];
  let pageToken: string | undefined;
  let truncatedByCap = false;

  onProgress?.("Listing matching job alert messages...");
  while (messageIds.length < cap) {
    const remaining = cap - messageIds.length;
    const listUrl = new URL(`${GMAIL_API_BASE}/messages`);
    listUrl.searchParams.set("q", query);
    listUrl.searchParams.set("maxResults", String(Math.min(50, remaining)));
    if (pageToken) listUrl.searchParams.set("pageToken", pageToken);

    const page = await fetchGmailJson<{
      messages?: Array<{ id: string }>;
      nextPageToken?: string;
    }>(listUrl.toString(), accessToken, fetchImpl, signal);

    for (const msg of page.messages ?? []) {
      if (messageIds.length >= cap) {
        truncatedByCap = true;
        break;
      }
      if (msg.id) messageIds.push(msg.id);
    }

    if (!page.nextPageToken) break;
    if (messageIds.length >= cap) {
      truncatedByCap = true;
      break;
    }
    pageToken = page.nextPageToken;
  }

  const alreadySet = new Set(alreadyScannedDigests);
  const candidatesById = new Map<string, GmailExtractedCandidate>();
  const idByContentKey = new Map<string, string>();
  const rejected: GmailRejectedLink[] = [];
  const scannedMessageDigests: string[] = [];

  let emailsInspected = 0;
  let emailsSkippedAlreadyScanned = 0;
  let extractedLinks = 0;
  let duplicateLinks = 0;
  let cancelled = false;

  // Bounded concurrency worker pool (max 3 concurrent requests)
  const concurrency = 3;
  let cursor = 0;

  const worker = async () => {
    while (cursor < messageIds.length) {
      if (signal?.aborted) {
        cancelled = true;
        return;
      }
      const idx = cursor;
      cursor += 1;
      const msgId = messageIds[idx];
      const digest = computeLocalMessageDigest(ownerKey, msgId);

      if (alreadySet.has(digest)) {
        emailsSkippedAlreadyScanned += 1;
        continue;
      }

      try {
        onProgress?.(`Inspecting message ${idx + 1} of ${messageIds.length}...`);
        const metaUrl =
          `${GMAIL_API_BASE}/messages/${encodeURIComponent(msgId)}` +
          "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date";
        const metaMsg = await fetchGmailJson<GmailMessageInput>(
          metaUrl,
          accessToken,
          fetchImpl,
          signal
        );

        const fromHeader = getHeaderValue(metaMsg.payload, "From");
        if (!isVerifiedAlertSender(fromHeader, filter)) {
          continue;
        }

        const fullUrl = `${GMAIL_API_BASE}/messages/${encodeURIComponent(msgId)}?format=full`;
        const fullMsg = await fetchGmailJson<GmailMessageInput>(
          fullUrl,
          accessToken,
          fetchImpl,
          signal
        );

        emailsInspected += 1;
        scannedMessageDigests.push(digest);

        const extracted = extractVacanciesFromGmailMessage(fullMsg, ownerKey);
        extractedLinks += extracted.extractedLinks;
        duplicateLinks += extracted.duplicateLinks;
        rejected.push(...extracted.rejected);

        for (const cand of extracted.candidates) {
          const contentKey = computeCandidateDedupKey(cand);

          // Layer 1: Exact canonical listing ID deduplication
          const existingById = candidatesById.get(cand.id);
          if (existingById) {
            duplicateLinks += 1;
            if (isRicherCandidate(cand, existingById)) {
              const oldKey = computeCandidateDedupKey(existingById);
              if (oldKey !== contentKey && idByContentKey.get(oldKey) === existingById.id) {
                idByContentKey.delete(oldKey);
              }
              candidatesById.set(cand.id, cand);
              idByContentKey.set(contentKey, cand.id);
            }
            continue;
          }

          // Layer 2: Exact normalized content fingerprint deduplication
          const existingIdForContent = idByContentKey.get(contentKey);
          if (existingIdForContent) {
            duplicateLinks += 1;
            const existingByContent = candidatesById.get(existingIdForContent);
            if (existingByContent && isRicherCandidate(cand, existingByContent)) {
              candidatesById.delete(existingIdForContent);
              candidatesById.set(cand.id, cand);
              idByContentKey.set(contentKey, cand.id);
            }
            continue;
          }

          candidatesById.set(cand.id, cand);
          idByContentKey.set(contentKey, cand.id);
        }
      } catch (err) {
        if (err instanceof GmailClientError && err.code === "CANCELLED") {
          cancelled = true;
          return;
        }
        throw err;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, messageIds.length || 1) }, worker));

  const candidates = Array.from(candidatesById.values());

  return {
    candidates,
    rejected,
    scannedMessageDigests,
    stats: {
      emailsMatchedQuery: messageIds.length,
      emailsInspected,
      emailsSkippedAlreadyScanned,
      extractedLinks,
      duplicateLinks,
      rejectedLinks: rejected.length,
      uniqueRoles: candidates.length,
      truncatedByCap,
      cancelled,
    },
  };
}

/**
 * Builds an independent Gmail query for application status correspondence (receipts,
 * viewed notices, interviews, rejections, offers) using a 7-day default lookback.
 * Strictly separate from job discovery alert scans.
 */
export function buildApplicationUpdatesQuery(
  days = 7,
  nowEpochSec = Math.floor(Date.now() / 1000)
): string {
  const safeDays = Math.min(30, Math.max(1, Math.floor(days || 7)));
  const afterEpoch = nowEpochSec - safeDays * 86400;
  const phrases = [
    '"your application was sent"',
    '"application submitted"',
    '"thanks for applying"',
    '"thank you for applying"',
    '"your application was viewed"',
    '"downloaded your resume"',
    '"interview invitation"',
    '"technical interview"',
    '"screening call"',
    '"not moving forward"',
    '"job offer"',
    '"lamaran anda"',
    '"undangan wawancara"',
    '"penawaran kerja"',
  ];
  return `after:${afterEpoch} -in:spam -in:trash (${phrases.join(" OR ")})`;
}

export interface ScanApplicationUpdatesParams {
  accessToken: string;
  expectedEmail: string;
  ownerKey: string;
  days?: number;
  maxMessages?: number;
  alreadyProcessedEventDigests: string[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onProgress?: (statusText: string) => void;
}

/**
 * Scans read-only Gmail correspondence for application status events,
 * preserving full Authentication-Results headers for sender verification
 * and keeping event digests strictly separate from discovery scannedMessageIds.
 */
export async function scanGmailApplicationUpdates(
  params: ScanApplicationUpdatesParams
): Promise<ApplicationScanResult> {
  const {
    accessToken,
    expectedEmail,
    ownerKey,
    days = 7,
    maxMessages = 25,
    alreadyProcessedEventDigests,
    signal,
    fetchImpl = fetch,
    onProgress,
  } = params;

  onProgress?.("Verifying authorized Gmail mailbox...");
  await verifyGmailMailbox(accessToken, expectedEmail, fetchImpl, signal);

  const cap = Math.min(100, Math.max(1, Math.floor(maxMessages || 25)));
  const query = buildApplicationUpdatesQuery(days);
  const messageIds: string[] = [];
  let pageToken: string | undefined;

  onProgress?.("Listing recent application correspondence...");
  while (messageIds.length < cap) {
    const remaining = cap - messageIds.length;
    const listUrl = new URL(`${GMAIL_API_BASE}/messages`);
    listUrl.searchParams.set("q", query);
    listUrl.searchParams.set("maxResults", String(Math.min(50, remaining)));
    if (pageToken) listUrl.searchParams.set("pageToken", pageToken);

    const page = await fetchGmailJson<{
      messages?: Array<{ id: string }>;
      nextPageToken?: string;
    }>(listUrl.toString(), accessToken, fetchImpl, signal);

    for (const msg of page.messages ?? []) {
      if (messageIds.length >= cap) break;
      if (msg.id) messageIds.push(msg.id);
    }

    if (!page.nextPageToken || messageIds.length >= cap) break;
    pageToken = page.nextPageToken;
  }

  const alreadySet = new Set(alreadyProcessedEventDigests);
  const events: ApplicationEvent[] = [];
  const ephemeralExcerptsByEventId: Record<
    string,
    { language: "en" | "id" | "unknown"; rawText: string }
  > = {};
  const scannedEventDigests: string[] = [];

  let emailsInspected = 0;
  let emailsSkippedAlreadyScanned = 0;
  let ignored = 0;
  let failed = 0;
  let cancelled = false;

  const concurrency = 3;
  let cursor = 0;

  const worker = async () => {
    while (cursor < messageIds.length) {
      if (signal?.aborted) {
        cancelled = true;
        return;
      }
      const idx = cursor;
      cursor += 1;
      const msgId = messageIds[idx];
      const digest = computeLocalMessageDigest(ownerKey, msgId);

      if (alreadySet.has(digest)) {
        emailsSkippedAlreadyScanned += 1;
        continue;
      }

      try {
        onProgress?.(`Inspecting update ${idx + 1} of ${messageIds.length}...`);
        const fullUrl = `${GMAIL_API_BASE}/messages/${encodeURIComponent(msgId)}?format=full`;
        const fullMsg = await fetchGmailJson<GmailMessageInput>(
          fullUrl,
          accessToken,
          fetchImpl,
          signal
        );

        emailsInspected += 1;
        scannedEventDigests.push(digest);

        const parsed = parseApplicationEventFromMessage(fullMsg, ownerKey);
        events.push(parsed.event);
        if (parsed.event.disposition === "ignored") {
          ignored += 1;
        }
        if (parsed.ephemeralRawText) {
          ephemeralExcerptsByEventId[parsed.event.id] = {
            language: parsed.language,
            rawText: parsed.ephemeralRawText,
          };
        }
      } catch (err) {
        if (err instanceof GmailClientError && err.code === "CANCELLED") {
          cancelled = true;
          return;
        }
        if (
          err instanceof GmailClientError &&
          (err.code === "TOKEN_EXPIRED" || err.code === "PERMISSION_DENIED" || err.code === "MAILBOX_MISMATCH")
        ) {
          throw err;
        }
        failed += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, messageIds.length || 1) }, worker));

  return {
    events,
    ephemeralExcerptsByEventId,
    scannedEventDigests,
    stats: {
      emailsMatchedQuery: messageIds.length,
      emailsInspected,
      emailsSkippedAlreadyScanned,
      eventsFound: events.length,
      autoApplied: 0,
      pending: events.filter((e) => e.disposition === "pending").length,
      ignored,
      failed,
      cancelled,
    },
  };
}

export async function revokeGmailAccessToken(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; message: string }> {
  if (!accessToken) {
    return { ok: true, message: "No active Gmail token in memory." };
  }
  try {
    const resp = await fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: accessToken }).toString(),
    });
    if (!resp.ok) {
      return {
        ok: false,
        message: `Google token revocation returned HTTP ${resp.status}. Remove access manually in Google Account Permissions.`,
      };
    }
    return {
      ok: true,
      message: "Gmail access token revoked and cleared from memory.",
    };
  } catch {
    return {
      ok: false,
      message:
        "Could not reach Google revocation endpoint. Clear permissions manually in Google Account Permissions.",
    };
  }
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          hint?: string;
          callback: (resp: GisTokenResponse) => void;
          error_callback?: (err: { type?: string; message?: string }) => void;
        }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        hasGrantedAllScopes: (resp: GisTokenResponse, ...scopes: string[]) => boolean;
      };
    };
  };
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Identity Services requires a browser environment."));
  }
  const win = window as unknown as GisWindow;
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error("Could not load Google Identity Services script."));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

/**
 * Requests a short-lived gmail.readonly access token in browser memory ONLY on user gesture.
 */
export async function requestGmailReadonlyToken(
  clientId: string,
  loginHint?: string
): Promise<{ accessToken: string; expiresAtMs: number }> {
  if (!clientId || clientId.startsWith("your-")) {
    throw new Error("NEXT_PUBLIC_GOOGLE_CLIENT_ID is not configured.");
  }
  await loadGoogleIdentityScript();
  const win = window as unknown as GisWindow;
  const oauth2 = win.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error("Google Identity Services token client unavailable.");
  }

  return new Promise((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: GMAIL_READONLY_SCOPE,
      hint: loginHint,
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || `Google consent failed: ${resp.error}`));
          return;
        }
        if (!resp.access_token) {
          reject(new Error("Google did not return an access token."));
          return;
        }
        if (!oauth2.hasGrantedAllScopes(resp, GMAIL_READONLY_SCOPE)) {
          reject(
            new Error(
              "Read-only Gmail permission (gmail.readonly) was not granted. Local features remain available."
            )
          );
          return;
        }
        const ttlSec = typeof resp.expires_in === "number" ? resp.expires_in : 3000;
        resolve({
          accessToken: resp.access_token,
          expiresAtMs: Date.now() + ttlSec * 1000,
        });
      },
      error_callback: (err) => {
        reject(new Error(err.message || `Popup or authorization cancelled (${err.type ?? "error"}).`));
      },
    });

    // Use empty prompt so returning users who already authorized gmail.readonly
    // do not have to re-approve the full consent screen every time.
    tokenClient.requestAccessToken({ prompt: "" });
  });
}
