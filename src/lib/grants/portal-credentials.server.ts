/**
 * Save and read portal logins for one user.
 *
 * A saved login is encrypted in the browser and at rest: the password leaves
 * the browser once, goes to the server over HTTPS, and is stored as AES-GCM
 * ciphertext in the user's account metadata. It is never returned to the
 * client, never logged, and only decrypted inside a server handler that sends
 * it straight to the browser service for one read.
 *
 * The encryption key comes from PORTAL_CREDENTIALS_KEY (32 bytes, base64 or
 * hex). When that secret is not set, the key is derived from the server-only
 * Supabase service role key so saves still work without a new schema.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  sanitizePortalScanResume,
  type PortalSiteScanResume,
} from "@/lib/grants/portal-scan-coverage";
import {
  PORTAL_CONNECTIONS_METADATA_KEY,
  PORTAL_CONNECTION_LIMIT,
  PORTAL_RUN_COOLDOWN_MS,
  maskPortalUsername,
  parsePortalConnectionRecords,
  parsePortalScanCadence,
  portalConnectionSummary,
  portalHttpsUrl,
  portalScanIsDue,
  portalScanStartUrl,
  portalSiteMatches,
  type PortalConnectionRecord,
  type PortalLoginSecret,
  type PortalLoginSummary,
  type PortalScanCadence,
  type PortalScanRunStatus,
} from "@/lib/grants/portal-browser";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function bytesFromHex(value: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/iu.test(value) || value.length !== 64) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < 32; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function credentialKey(): Promise<CryptoKey> {
  const configured = process.env["PORTAL_CREDENTIALS_KEY"]?.trim() ?? "";
  let raw: ArrayBuffer;
  if (configured) {
    const hex = bytesFromHex(configured);
    if (hex) {
      raw = new Uint8Array(hex).buffer;
    } else {
      try {
        const decoded = fromBase64(configured);
        if (decoded.length !== 32) throw new Error("bad length");
        raw = decoded.buffer.slice(
          decoded.byteOffset,
          decoded.byteOffset + decoded.byteLength,
        ) as ArrayBuffer;
      } catch {
        throw new Error(
          "The portal login key is not valid. Set PORTAL_CREDENTIALS_KEY to 32 random bytes in base64.",
        );
      }
    }
  } else {
    const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim() ?? "";
    if (!serviceKey) {
      throw new Error(
        "Portal logins cannot be encrypted yet. Server encryption is not configured.",
      );
    }
    const derived = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`autogrant:portal-logins:v1:${serviceKey}`),
    );
    raw = derived;
  }
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptSecret(secret: PortalLoginSecret): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await credentialKey(),
    encoder.encode(JSON.stringify(secret)),
  );
  const combined = new Uint8Array(iv.length + cipher.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipher), iv.length);
  return toBase64(combined);
}

async function decryptSecret(credential: string): Promise<PortalLoginSecret> {
  let payload: unknown;
  try {
    const bytes = fromBase64(credential);
    if (bytes.length < 13) throw new Error("short");
    const iv = bytes.slice(0, 12);
    const body = bytes.slice(12);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await credentialKey(), body);
    payload = JSON.parse(decoder.decode(plain));
  } catch {
    throw new Error("One saved portal login could not be read. Save it again.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("One saved portal login could not be read. Save it again.");
  }
  const record = payload as Record<string, unknown>;
  const loginUrl = typeof record["loginUrl"] === "string" ? record["loginUrl"] : "";
  const username = typeof record["username"] === "string" ? record["username"] : "";
  const password = typeof record["password"] === "string" ? record["password"] : "";
  const applicationUrl =
    typeof record["applicationUrl"] === "string" && record["applicationUrl"].trim()
      ? record["applicationUrl"]
      : undefined;
  const scanUrl =
    typeof record["scanUrl"] === "string" && record["scanUrl"].trim()
      ? record["scanUrl"]
      : undefined;
  if (!loginUrl || !username || !password) {
    throw new Error("One saved portal login is incomplete. Save it again.");
  }
  return {
    loginUrl,
    username,
    password,
    ...(applicationUrl ? { applicationUrl } : {}),
    ...(scanUrl ? { scanUrl } : {}),
  };
}

async function readAccountMetadata(userId: string): Promise<{
  metadata: Record<string, unknown>;
  records: PortalConnectionRecord[];
}> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error("Could not load your saved portal logins.");
  const metadata = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  return {
    metadata,
    records: parsePortalConnectionRecords(metadata[PORTAL_CONNECTIONS_METADATA_KEY]),
  };
}

async function writeRecords(
  userId: string,
  metadata: Record<string, unknown>,
  records: PortalConnectionRecord[],
): Promise<void> {
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...metadata,
      [PORTAL_CONNECTIONS_METADATA_KEY]: records.slice(0, PORTAL_CONNECTION_LIMIT),
    },
  });
  if (error) throw new Error("Could not save your portal logins. Try again.");
}

/**
 * Re-read the latest account metadata, apply one change to the latest records
 * and write it back. A scan that finishes during a save, delete or schedule
 * change updates its own fields on the newest list instead of overwriting it.
 */
async function commitPortalRecords(
  userId: string,
  build: (records: PortalConnectionRecord[]) => PortalConnectionRecord[] | null,
): Promise<boolean> {
  const { metadata, records } = await readAccountMetadata(userId);
  const next = build(records);
  if (!next) return false;
  await writeRecords(userId, metadata, next);
  return true;
}

/** List saved logins without decrypting any credential. */
export async function listPortalLoginSummaries(userId: string): Promise<PortalLoginSummary[]> {
  const { records } = await readAccountMetadata(userId);
  return records
    .map((record) => portalConnectionSummary(record))
    .sort((left, right) =>
      (right.lastUsedAt ?? right.updatedAt).localeCompare(left.lastUsedAt ?? left.updatedAt),
    );
}

/** Save or replace one portal login. The password is never returned. */
export async function savePortalLogin(
  userId: string,
  input: {
    id?: string | undefined;
    loginUrl: string;
    applicationUrl?: string | undefined;
    scanUrl?: string | undefined;
    username: string;
    password: string;
  },
): Promise<PortalLoginSummary> {
  const login = portalHttpsUrl(input.loginUrl, "sign-in link");
  const application = input.applicationUrl?.trim()
    ? portalHttpsUrl(input.applicationUrl, "application form link")
    : null;
  const username = input.username.trim().slice(0, 254);
  const password = input.password.slice(0, 500);
  if (!username) throw new Error("Enter the email or username for this portal.");
  if (!password) throw new Error("Enter the password for this portal.");
  const loginUrl = login.toString();
  const applicationUrl = application?.toString();
  if (applicationUrl && !portalSiteMatches(loginUrl, applicationUrl)) {
    throw new Error("Enter an application form link on the same website as the sign-in page.");
  }
  const { metadata, records } = await readAccountMetadata(userId);
  let existingId =
    input.id && records.some((record) => record.id === input.id) ? input.id : undefined;
  if (!existingId) {
    for (const record of records) {
      if (record.loginUrl !== loginUrl) continue;
      try {
        const saved = await decryptSecret(record.credential);
        if (saved.username.toLowerCase() === username.toLowerCase()) {
          existingId = record.id;
          break;
        }
      } catch {
        // A row that cannot be read does not block a new save.
      }
    }
  }
  const existing = existingId ? records.find((record) => record.id === existingId) : undefined;
  if (!existing && records.length >= PORTAL_CONNECTION_LIMIT) {
    throw new Error(
      `You can save up to ${PORTAL_CONNECTION_LIMIT} portal logins. Remove one before adding another.`,
    );
  }
  const requestedScan = input.scanUrl?.trim()
    ? portalHttpsUrl(input.scanUrl, "grant list link").toString()
    : undefined;
  const scanUrl = input.scanUrl !== undefined ? requestedScan : existing?.scanUrl;
  if (scanUrl && !portalSiteMatches(loginUrl, scanUrl)) {
    throw new Error("Enter a grant list link on the same website as the sign-in page.");
  }
  const scanUrlProvided = input.scanUrl !== undefined;
  const secret: PortalLoginSecret = {
    loginUrl,
    ...(applicationUrl ? { applicationUrl } : {}),
    username,
    password,
  };
  const credential = await encryptSecret(secret);
  const now = new Date().toISOString();
  const nextId = existingId ?? crypto.randomUUID();
  const next: PortalConnectionRecord = {
    id: nextId,
    loginUrl,
    ...(applicationUrl ? { applicationUrl } : {}),
    ...(scanUrl ? { scanUrl } : {}),
    usernameHint: maskPortalUsername(username),
    credential,
    updatedAt: now,
    ...(existing?.lastUsedAt ? { lastUsedAt: existing.lastUsedAt } : {}),
  };
  let savedRecord = next;
  const committed = await commitPortalRecords(userId, (current) => {
    const fresh = current.find((record) => record.id === nextId);
    if (fresh) {
      const { scanUrl: _nextScanUrl, ...base } = next;
      const freshScanUrl = scanUrlProvided ? scanUrl : fresh.scanUrl;
      savedRecord = {
        ...base,
        ...(freshScanUrl ? { scanUrl: freshScanUrl } : {}),
        ...(fresh.scanCadence ? { scanCadence: fresh.scanCadence } : {}),
        ...(fresh.lastScanAt ? { lastScanAt: fresh.lastScanAt } : {}),
        ...(fresh.lastScanStatus ? { lastScanStatus: fresh.lastScanStatus } : {}),
        ...(fresh.lastScanMessage ? { lastScanMessage: fresh.lastScanMessage } : {}),
        ...(fresh.lastScanSaved !== undefined ? { lastScanSaved: fresh.lastScanSaved } : {}),
        ...(fresh.scanResume ? { scanResume: fresh.scanResume } : {}),
      };
      return current.map((record) => (record.id === nextId ? savedRecord : record));
    }
    if (current.length >= PORTAL_CONNECTION_LIMIT) return null;
    return [...current, next];
  });
  if (!committed) {
    throw new Error(
      `You can save up to ${PORTAL_CONNECTION_LIMIT} portal logins. Remove one before adding another.`,
    );
  }
  return portalConnectionSummary(savedRecord);
}

export async function deletePortalLogin(userId: string, id: string): Promise<void> {
  const removed = await commitPortalRecords(userId, (records) => {
    if (!records.some((record) => record.id === id)) return null;
    return records.filter((record) => record.id !== id);
  });
  if (!removed) throw new Error("That saved portal login was not found.");
}

/** Find the most recently used saved login that belongs to this portal site. */
export async function findPortalLoginIdForUrl(
  userId: string,
  targetUrl: string,
): Promise<string | null> {
  const { records } = await readAccountMetadata(userId);
  const ordered = records
    .slice()
    .sort((left, right) =>
      (right.lastUsedAt ?? right.updatedAt).localeCompare(left.lastUsedAt ?? left.updatedAt),
    );
  const match = ordered.find(
    (record) =>
      portalSiteMatches(targetUrl, record.loginUrl) ||
      (record.applicationUrl ? portalSiteMatches(targetUrl, record.applicationUrl) : false),
  );
  return match?.id ?? null;
}

/**
 * Decrypt one saved login and claim the short run window. Two clicks in quick
 * succession cannot start two browsers for the same saved login. For an owner
 * site scan, an optional grant list link updates the saved start page.
 */
export async function claimPortalLogin(
  userId: string,
  id: string,
  options?: { scanUrl?: string | undefined },
): Promise<PortalLoginSecret & { scanResume?: PortalSiteScanResume }> {
  const { metadata, records } = await readAccountMetadata(userId);
  const index = records.findIndex((record) => record.id === id);
  if (index < 0) throw new Error("That saved portal login was not found. Save it again.");
  const record = records[index]!;
  const now = Date.now();
  if (record.lastRunAt && now - record.lastRunAt < PORTAL_RUN_COOLDOWN_MS) {
    throw new Error("Wait a few seconds before reading this portal again.");
  }
  const secret = await decryptSecret(record.credential);
  let requestedScanUrl: string | undefined;
  if (options?.scanUrl !== undefined) {
    requestedScanUrl = options.scanUrl.trim()
      ? portalHttpsUrl(options.scanUrl, "grant list link").toString()
      : undefined;
    if (requestedScanUrl && !portalSiteMatches(secret.loginUrl, requestedScanUrl)) {
      throw new Error("Enter a grant list link on the same website as the sign-in page.");
    }
  }
  let nextScanUrl: string | undefined;
  let nextScanResume: PortalSiteScanResume | undefined;
  const claimed = await commitPortalRecords(userId, (current) => {
    const latestIndex = current.findIndex((row) => row.id === id);
    if (latestIndex < 0) return null;
    const latest = current[latestIndex]!;
    if (latest.lastRunAt && now - latest.lastRunAt < PORTAL_RUN_COOLDOWN_MS) {
      throw new Error("Wait a few seconds before reading this portal again.");
    }
    if (latest.credential !== record.credential) {
      throw new Error("The saved portal login changed. Try again.");
    }
    nextScanUrl =
      options?.scanUrl !== undefined
        ? requestedScanUrl
        : portalScanStartUrl(latest.scanUrl, secret.scanUrl);
    // A saved queue belongs to the same grant list page. Changing the start
    // link starts a fresh scan instead of mixing two lists.
    nextScanResume =
      options?.scanUrl !== undefined && requestedScanUrl !== latest.scanUrl
        ? undefined
        : latest.scanResume;
    const { scanUrl: _oldScanUrl, scanResume: _oldScanResume, ...recordWithoutScan } = latest;
    const updated = current.slice();
    updated[latestIndex] = {
      ...recordWithoutScan,
      ...(nextScanUrl ? { scanUrl: nextScanUrl } : {}),
      ...(nextScanResume ? { scanResume: nextScanResume } : {}),
      lastRunAt: now,
      lastUsedAt: new Date(now).toISOString(),
    };
    return updated;
  });
  if (!claimed) throw new Error("That saved portal login was not found. Save it again.");
  const { scanUrl: _oldSecretScan, ...secretWithoutScan } = secret;
  return {
    ...secretWithoutScan,
    ...(nextScanUrl ? { scanUrl: nextScanUrl } : {}),
    ...(nextScanResume ? { scanResume: nextScanResume } : {}),
  };
}

/**
 * Turn a weekly or monthly automatic scan on or off for one saved login.
 * When a grant list link is sent, save or clear it in the same change.
 */
export async function setPortalScanCadence(
  userId: string,
  id: string,
  cadence: PortalScanCadence,
  options?: { scanUrl?: string | undefined },
): Promise<PortalLoginSummary> {
  const nextCadence = parsePortalScanCadence(cadence);
  let next: PortalConnectionRecord | null = null;
  const saved = await commitPortalRecords(userId, (records) => {
    const index = records.findIndex((record) => record.id === id);
    if (index < 0) return null;
    const record = records[index]!;
    let nextScanUrl = record.scanUrl;
    if (options?.scanUrl !== undefined) {
      const raw = options.scanUrl.trim();
      if (!raw) nextScanUrl = undefined;
      else {
        const requested = portalHttpsUrl(raw, "grant list link").toString();
        if (!portalSiteMatches(record.loginUrl, requested)) {
          throw new Error("Enter a grant list link on the same website as the sign-in page.");
        }
        nextScanUrl = requested;
      }
    }
    const keepResume =
      Boolean(record.scanResume) &&
      (options?.scanUrl === undefined || nextScanUrl === record.scanUrl);
    const {
      scanCadence: _previousCadence,
      scanUrl: _previousScanUrl,
      scanResume: _previousResume,
      ...withoutSchedule
    } = record;
    next = {
      ...withoutSchedule,
      ...(nextCadence === "off" ? {} : { scanCadence: nextCadence }),
      ...(nextScanUrl ? { scanUrl: nextScanUrl } : {}),
      ...(keepResume && record.scanResume ? { scanResume: record.scanResume } : {}),
    };
    const updated = records.slice();
    updated[index] = next;
    return updated;
  });
  if (!saved || !next) throw new Error("That saved portal login was not found. Save it again.");
  return portalConnectionSummary(next);
}

/** Save the last scan time, status and saved count on the connection. */
export async function recordPortalScanOutcome(
  userId: string,
  id: string,
  input: {
    status: PortalScanRunStatus;
    message: string;
    saved: number;
    at?: string | undefined;
    /** Omit to keep a saved queue, null to clear it, or pass the next queue. */
    resume?: PortalSiteScanResume | null | undefined;
  },
): Promise<PortalLoginSummary> {
  const parsedAt = input.at ? new Date(input.at) : new Date();
  const at = Number.isNaN(parsedAt.getTime()) ? new Date() : parsedAt;
  const message = input.message.replace(/\s+/gu, " ").trim().slice(0, 300);
  const savedCount = Number.isFinite(input.saved) ? Math.max(0, Math.floor(input.saved)) : 0;
  let next: PortalConnectionRecord | null = null;
  const saved = await commitPortalRecords(userId, (records) => {
    const index = records.findIndex((record) => record.id === id);
    if (index < 0) return null;
    const current = records[index]!;
    const { scanResume: previousResume, ...withoutResume } = current;
    const nextResume =
      input.resume === undefined
        ? previousResume
        : input.resume === null
          ? undefined
          : sanitizePortalScanResume(input.resume, (value) => {
              try {
                const url = portalHttpsUrl(value, "scan link").toString();
                return portalSiteMatches(current.loginUrl, url) ? url : "";
              } catch {
                return "";
              }
            });
    next = {
      ...withoutResume,
      ...(nextResume ? { scanResume: nextResume } : {}),
      lastScanAt: at.toISOString(),
      lastScanStatus: input.status,
      lastScanMessage: message,
      lastScanSaved: savedCount,
    };
    const updated = records.slice();
    updated[index] = next;
    return updated;
  });
  if (!saved || !next) throw new Error("That saved portal login was not found. Save it again.");
  return portalConnectionSummary(next);
}

/**
 * The oldest automatic scan that is due now across owner accounts, or null.
 * This reads the saved connections directly, so the portal cron does not depend
 * on the site audit owner setting or its cache.
 */
export async function findDuePortalScanConnectionForOwners(now: Date = new Date()): Promise<{
  userId: string;
  id: string;
  scanCadence: "weekly" | "monthly";
} | null> {
  const { isOwnerEmail } = await import("@/lib/analytics/learning.server");
  const perPage = 200;
  let best: { userId: string; id: string; scanCadence: "weekly" | "monthly" } | null = null;
  let bestLastScan = "";
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error("The saved portal logins could not be read.");
    const users = data?.users ?? [];
    for (const user of users) {
      if (!user.id) continue;
      const email = String(user.email ?? "")
        .trim()
        .toLowerCase();
      if (!email || !isOwnerEmail(email)) continue;
      const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
      const records = parsePortalConnectionRecords(metadata[PORTAL_CONNECTIONS_METADATA_KEY]);
      for (const record of records) {
        if (!record.scanCadence || !portalScanIsDue(record, now)) continue;
        const lastScan = record.lastScanAt ?? "";
        if (!best || lastScan < bestLastScan) {
          best = { userId: user.id, id: record.id, scanCadence: record.scanCadence };
          bestLastScan = lastScan;
        }
      }
    }
    if (users.length < perPage) break;
  }
  return best;
}
