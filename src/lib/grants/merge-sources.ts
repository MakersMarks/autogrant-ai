import removed from "@/data/removed-grants.json";

/**
 * Ids that were removed from the database on purpose.
 *
 * The signed-in feed reads both the `site_grants` table and the checked
 * directory file. A row deleted from the table is still in the file, so without
 * this list the next render would bring it back. An id stays out until someone
 * deletes it from `src/data/removed-grants.json`.
 */
export const removedGrantIds: ReadonlySet<string> = new Set(
  (removed as { ids?: string[] }).ids ?? [],
);

/**
 * Merge grant sources in priority order. The first source that names an id wins,
 * so the database copy is used when it exists, and a removed id never returns
 * from a later source.
 */
export function mergeGrantSources<T extends { id?: string | null }>(
  sources: readonly (readonly T[])[],
  removedIds: ReadonlySet<string> = removedGrantIds,
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const source of sources) {
    for (const row of source) {
      const id = row?.id;
      if (!id || seen.has(id) || removedIds.has(id)) continue;
      seen.add(id);
      merged.push(row);
    }
  }
  return merged;
}
