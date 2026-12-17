/**
 * Facts the founder types in the studio just before drafting: a number, a date,
 * a quote, a partner. They go to the writer as self-reported facts, so a draft
 * carries real values instead of brackets. Stored in this browser, per grant.
 */

const KEY = "autogrant:draft-proof-notes";

function readAll(): Record<string, string[]> {
  if (typeof localStorage === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, string[]> = {};
    for (const [grantId, lines] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(lines)) continue;
      const clean = lines
        .filter((line): line is string => typeof line === "string")
        .map((line) => line.trim().slice(0, 2000))
        .filter(Boolean)
        .slice(0, 40);
      if (clean.length) result[grantId] = clean;
    }
    return result;
  } catch {
    return {};
  }
}

export function loadDraftFacts(grantId: string): string[] {
  return readAll()[grantId] ?? [];
}

export function saveDraftFacts(grantId: string, lines: readonly string[]) {
  if (typeof localStorage === "undefined") return;
  const clean = lines
    .map((line) => line.trim().slice(0, 2000))
    .filter(Boolean)
    .slice(0, 40);
  const all = readAll();
  if (clean.length) all[grantId] = clean;
  else delete all[grantId];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // The draft still works without the saved copy.
  }
}
