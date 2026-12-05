import type { UnifiedGrant } from "@/lib/grants";

export type DirectoryTierFilter =
  "All" | "Federal" | "State" | "Local" | "Corporate" | "Foundation";

type DirectoryEntry = {
  title: string;
  funder?: string;
  prerequisites?: readonly string[];
  grantTier?: UnifiedGrant["grantTier"];
  poolTier?: string;
};

/** The tier a directory card belongs to, matching how the pool labels it. */
export function directoryTier(entry: DirectoryEntry): Exclude<DirectoryTierFilter, "All"> {
  if (entry.grantTier) return entry.grantTier;
  if (entry.poolTier === "state_territory") return "State";
  if (entry.poolTier === "corporate_diversity") return "Corporate";
  return "Foundation";
}

/**
 * The program-directory list used to ignore the search box and the tier tabs, so
 * typing "Hello Alice" or picking "State" changed nothing. Every word typed must
 * appear in the program name, funder or its stated requirements.
 */
export function filterProgramDirectories<T extends DirectoryEntry>(
  entries: readonly T[],
  filter: { query?: string; tier?: DirectoryTierFilter },
): T[] {
  const tokens = (filter.query ?? "").toLowerCase().split(/\s+/u).filter(Boolean);
  const tier = filter.tier ?? "All";
  return entries.filter((entry) => {
    if (tier !== "All" && directoryTier(entry) !== tier) return false;
    if (!tokens.length) return true;
    const haystack = [entry.title, entry.funder ?? "", ...(entry.prerequisites ?? [])]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
