#!/usr/bin/env node
/**
 * Shared guard for grants removed from the directory on purpose.
 *
 * `src/data/removed-grants.json` is the one list. The app hides these ids on
 * read, every crawler drops them before a database write, and the daily
 * lifecycle job deletes them from `site_grants`. An id stays on the list, so a
 * later crawl cannot add the row back.
 */
import fs from "node:fs";
import path from "node:path";

export const REMOVED_GRANTS_PATH = path.resolve(process.cwd(), "src/data/removed-grants.json");

export function loadRemovedGrantIds(filePath = REMOVED_GRANTS_PATH) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const ids = Array.isArray(parsed?.ids) ? parsed.ids : [];
    return new Set(
      ids
        .filter((id) => typeof id === "string")
        .map((id) => id.trim())
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

/** Drop rows whose id is on the removed list. */
export function filterRemovedGrants(rows, removedIds = loadRemovedGrantIds()) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (row) => row && typeof row.id === "string" && !removedIds.has(row.id),
  );
}

function cleanIds(removedIds) {
  return [
    ...new Set(
      [...(removedIds ?? [])]
        .filter((id) => typeof id === "string")
        .map((id) => id.trim())
        .filter((id) => id && !/["\\]/u.test(id)),
    ),
  ];
}

function idFilter(ids) {
  return `in.(${ids.map((id) => `"${id}"`).join(",")})`;
}

/**
 * Delete removed grants from the live `site_grants` table through the REST
 * API. Returns the ids that existed and were deleted (or would be deleted in a
 * dry run). Missing ids are not an error.
 */
export async function deleteRemovedSiteGrants({
  supabaseUrl,
  serviceRoleKey,
  removedIds = loadRemovedGrantIds(),
  fetchImpl = fetch,
  dryRun = false,
}) {
  const base = String(supabaseUrl ?? "").replace(/\/+$/u, "");
  if (!base || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  const ids = cleanIds(removedIds);
  if (ids.length === 0) return { deletedIds: [], dryRun };
  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    accept: "application/json",
  };
  const deletedIds = [];
  for (let index = 0; index < ids.length; index += 50) {
    const filter = `id=${idFilter(ids.slice(index, index + 50))}`;
    const response = dryRun
      ? await fetchImpl(`${base}/rest/v1/site_grants?select=id&${filter}`, { headers })
      : await fetchImpl(`${base}/rest/v1/site_grants?${filter}`, {
          method: "DELETE",
          headers: { ...headers, prefer: "return=representation" },
        });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `site_grants removed-grant ${dryRun ? "read" : "delete"} failed: HTTP ${response.status} ${detail.slice(0, 200)}`,
      );
    }
    const rows = await response.json().catch(() => []);
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (typeof row?.id === "string" && !deletedIds.includes(row.id)) {
          deletedIds.push(row.id);
        }
      }
    }
  }
  return { deletedIds, dryRun };
}

/** Delete removed grants with an already-created Supabase client. */
export async function deleteRemovedSiteGrantsWithClient(
  supabase,
  removedIds = loadRemovedGrantIds(),
) {
  const ids = cleanIds(removedIds);
  if (ids.length === 0) return 0;
  let removed = 0;
  for (let index = 0; index < ids.length; index += 100) {
    const chunk = ids.slice(index, index + 100);
    const { error } = await supabase.from("site_grants").delete().in("id", chunk);
    if (error) throw new Error(`Removed grant cleanup failed: ${error.message}`);
    removed += chunk.length;
  }
  return removed;
}
