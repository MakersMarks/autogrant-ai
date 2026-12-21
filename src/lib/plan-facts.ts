/**
 * Structured fact lines stored with one application (`applications.plan.facts`
 * and the browser plan cache). Each line is `Label: answer`; the label tells
 * the writer which funder question or rubric criterion the answer proves.
 *
 * The same merge rules run in the browser and on the server so a tracker edit,
 * a second device or a fresh draft job never drops or duplicates a fact.
 */

export const MAX_PLAN_FACTS = 40;

function cleanLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/gu, " ").trim().slice(0, 2000);
}

/** The label of one fact line, lowercased, or "" when the line has no label. */
export function factLineLabel(line: string): string {
  const match = /^([^:\n]{1,300}):\s*\S/u.exec(line.trim());
  return match?.[1]?.trim().toLowerCase() ?? "";
}

/** Keep only shaped fact lines: a label, a colon and a real answer. */
export function parsePlanFacts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return mergePlanFacts(
    [],
    value.filter(
      (item): item is string => typeof item === "string" && factLineLabel(item).length > 0,
    ),
  );
}

/**
 * Merge saved and new fact lines. A newer line replaces an older line with the
 * same label, order follows the input, and the list stays at the shared cap.
 */
export function mergePlanFacts(
  existing: readonly string[],
  incoming: readonly string[],
): string[] {
  const byLabel = new Map<string, string>();
  const anonymous: string[] = [];
  for (const raw of [...existing, ...incoming]) {
    const line = cleanLine(raw);
    if (!line) continue;
    const label = factLineLabel(line);
    if (label) {
      byLabel.delete(label);
      byLabel.set(label, line);
    } else {
      anonymous.push(line);
    }
  }
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const line of [...byLabel.values(), ...anonymous]) {
    if (seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
  }
  return lines.slice(-MAX_PLAN_FACTS);
}

/** Merge fact lines into an application plan without touching its other fields. */
export function mergeFactsIntoPlan(
  plan: unknown,
  facts: readonly string[],
): Record<string, unknown> {
  const base =
    plan && typeof plan === "object" && !Array.isArray(plan)
      ? { ...(plan as Record<string, unknown>) }
      : {};
  const merged = mergePlanFacts(parsePlanFacts(base["facts"]), facts);
  if (merged.length) base["facts"] = merged;
  else delete base["facts"];
  return base;
}

/** The facts an interview answer saved for the writer. */
export function planFactLine(label: string, answer: string): string {
  return `${label.replace(/:/gu, " —").trim()}: ${answer.replace(/\s+/gu, " ").trim()}`;
}
