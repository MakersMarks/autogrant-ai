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

export type DirectoryFitScore =
  { eligible: boolean; hardDisqualifiers?: readonly string[] } | undefined;

/**
 * A directory entry the scorer says cannot qualify (no prior federal SBIR award,
 * a demographic restriction the profile does not meet, a closed or wrong-state
 * program) is listed separately with its reasons instead of being offered as a
 * match. An entry the scorer has not seen stays visible: the filter must not
 * hide a program just because the score is missing.
 */
export function partitionDirectoriesByFit<T extends { id: string }>(
  entries: readonly T[],
  scoreFor: (id: string) => DirectoryFitScore,
): { fitting: T[]; excluded: Array<{ grant: T; reasons: string[] }> } {
  const fitting: T[] = [];
  const excluded: Array<{ grant: T; reasons: string[] }> = [];
  for (const entry of entries) {
    const score = scoreFor(entry.id);
    // A program that is simply between cycles, or listed as a directory rather
    // than an open application, is still worth preparing for. Only a stated
    // eligibility fact (prior award, demographic, state, size, stage) removes it.
    const reasons = (score?.hardDisqualifiers ?? []).filter(
      (reason) =>
        !/closed or inactive|currently closed/i.test(reason) &&
        !/directory (?:listing )?only|directory-only/i.test(reason),
    );
    if (score && score.eligible === false && reasons.length > 0) {
      excluded.push({ grant: entry, reasons });
    } else {
      fitting.push(entry);
    }
  }
  return { fitting, excluded };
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
