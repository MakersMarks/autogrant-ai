/**
 * Shared page-coverage model for owner portal site scans.
 *
 * The browser script, reply parser, connection record and server all speak
 * this one shape for stop reasons, queued links and continuation state, so a
 * long grant list is handed off without dropping links or miscounting pages.
 */

export type PortalSiteScanStopReason =
  "" | "page_limit" | "time_limit" | "queue_limit" | "captcha" | "mfa" | "sign_in" | "off_site";

export type PortalSiteScanQueueItem = {
  url: string;
  from: string;
  application: boolean;
};

export type PortalSiteScanResume = {
  queue: PortalSiteScanQueueItem[];
  visited: string[];
};

/** One scan queue may hold this many discovered links before counting drops. */
export const PORTAL_SCAN_QUEUE_ITEM_LIMIT = 2_000;
/** Saved visited links used to avoid reading the same page again. */
export const PORTAL_SCAN_VISITED_URL_LIMIT = 2_000;

export const PORTAL_SCAN_STOP_MESSAGES = {
  captcha: "AutoGrant stopped at a CAPTCHA or human check.",
  mfa: "AutoGrant stopped at a verification code.",
  sign_in: "AutoGrant stopped when the site asked for a sign-in again.",
  off_site: "AutoGrant stopped at a link to another website.",
} as const;

export type PortalScanBlockedReason = keyof typeof PORTAL_SCAN_STOP_MESSAGES;

export function parsePortalScanStopReason(value: unknown): PortalSiteScanStopReason {
  return value === "page_limit" ||
    value === "time_limit" ||
    value === "queue_limit" ||
    value === "captcha" ||
    value === "mfa" ||
    value === "sign_in" ||
    value === "off_site"
    ? value
    : "";
}

export function isPortalScanBlockedReason(value: unknown): value is PortalScanBlockedReason {
  return value === "captcha" || value === "mfa" || value === "sign_in" || value === "off_site";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Clean a queued link list and visited list. Every URL passes the caller's
 * allow function (same-site public HTTPS), invalid entries are dropped and
 * one shared queue limit applies everywhere.
 */
export function sanitizePortalScanResume(
  value: unknown,
  allowUrl: (value: string) => string,
): PortalSiteScanResume | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const queue: PortalSiteScanQueueItem[] = [];
  const rawQueue = Array.isArray(record["queue"]) ? record["queue"] : [];
  for (const item of rawQueue) {
    if (queue.length >= PORTAL_SCAN_QUEUE_ITEM_LIMIT) break;
    const entry = asRecord(item);
    if (!entry || typeof entry["url"] !== "string") continue;
    const url = allowUrl(entry["url"]);
    if (!url || queue.some((queued) => queued.url === url)) continue;
    const from = typeof entry["from"] === "string" ? allowUrl(entry["from"]) : "";
    queue.push({ url, from, application: entry["application"] === true });
  }
  const visited: string[] = [];
  const seen = new Set<string>();
  const rawVisited = Array.isArray(record["visited"]) ? record["visited"] : [];
  for (const item of rawVisited) {
    if (visited.length >= PORTAL_SCAN_VISITED_URL_LIMIT) break;
    if (typeof item !== "string") continue;
    const url = allowUrl(item);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    visited.push(url);
  }
  if (!queue.length && !visited.length) return undefined;
  return { queue, visited };
}
