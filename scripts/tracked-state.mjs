/**
 * No-op guards for tracked crawler state files.
 *
 * A crawler writes its snapshot and status on every run. Writing a fresh
 * timestamp when the crawled facts did not change creates a daily commit for
 * nothing. These helpers compare the content that matters and keep the previous
 * file when only time stamps or run summary counts differ.
 */
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

/** Fields that stamp when a crawler wrote a row, not what the row says. */
const DEFAULT_TIMESTAMP_KEYS = new Set(["syncedAt", "last_synced_at", "updated_at"]);

function normalizedContent(value, ignoreTopKeys, ignoreText, topLevel = false) {
  if (typeof value === "string") {
    let out = value;
    for (const pattern of ignoreText) out = out.replace(pattern, "");
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizedContent(item, ignoreTopKeys, ignoreText));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      if (DEFAULT_TIMESTAMP_KEYS.has(key)) continue;
      if (topLevel && ignoreTopKeys.has(key)) continue;
      out[key] = normalizedContent(child, ignoreTopKeys, ignoreText);
    }
    return out;
  }
  return value;
}

/**
 * True when a tracked crawler JSON file differs in content. Timestamp fields
 * (`syncedAt`, `last_synced_at`, `updated_at`) anywhere, top-level keys in
 * `ignoreKeys` and text matched by `ignoreText` alone are not a change.
 */
export function trackedContentChanged(previous, next, { ignoreKeys = [], ignoreText = [] } = {}) {
  if (!previous || typeof previous !== "object" || Array.isArray(previous)) return next != null;
  const ignoreTop = new Set(ignoreKeys);
  return !isDeepStrictEqual(
    normalizedContent(previous, ignoreTop, ignoreText, true),
    normalizedContent(next, ignoreTop, ignoreText, true),
  );
}

/**
 * Write a tracked snapshot only when its content changed. A quiet run leaves
 * the file (and its previous `syncedAt`) untouched, so no commit is made.
 */
export function writeTrackedSnapshot(filePath, next, options = {}) {
  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    previous = null;
  }
  if (!trackedContentChanged(previous, next, options)) return false;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), "utf8");
  return true;
}

/** True when the daily sync outcomes differ; the run timestamp alone is not a change. */
export function syncStatusOutcomesChanged(previous, next) {
  if (!previous || typeof previous !== "object" || Array.isArray(previous)) return true;
  return !isDeepStrictEqual(previous.outcomes ?? null, next?.outcomes ?? null);
}
