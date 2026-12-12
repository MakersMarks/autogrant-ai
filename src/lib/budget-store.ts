/**
 * Remember the budget a founder built for each grant.
 *
 * The studio used to forget every line as soon as it closed, so applying to a
 * second funder meant typing the same equipment and costs again. Each grant now
 * keeps its own budget, and a new grant starts from the most recent one so the
 * founder only changes what this funder needs.
 */
import type { BudgetInput } from "@/lib/budget";

const PREFIX = "autogrant:budgets:";

type Entry = { input: BudgetInput; updatedAt: string };
type Store = Record<string, Entry>;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(userId: string | undefined): Store {
  const store = storage();
  if (!store || !userId) return {};
  try {
    const raw = store.getItem(`${PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function isValid(value: unknown): value is BudgetInput {
  if (!value || typeof value !== "object") return false;
  const input = value as BudgetInput;
  return Array.isArray(input.equipment) && Array.isArray(input.institutional);
}

export function loadBudget(userId: string | undefined, grantId: string): BudgetInput | null {
  if (!grantId) return null;
  const entry = read(userId)[grantId];
  return entry && isValid(entry.input) ? entry.input : null;
}

/** The budget this founder built most recently, for a grant that has none yet. */
export function loadRecentBudget(
  userId: string | undefined,
  excludeGrantId?: string,
): { grantId: string; input: BudgetInput } | null {
  const entries = Object.entries(read(userId)).filter(([grantId, entry]) => {
    return grantId !== excludeGrantId && isValid(entry?.input);
  });
  if (entries.length === 0) return null;
  // The saved entry with the latest time wins. Two saves can land in the same
  // millisecond, so a tie goes to the entry written last.
  let latest = entries[0]!;
  for (const entry of entries) {
    if ((entry[1].updatedAt ?? "") >= (latest[1].updatedAt ?? "")) latest = entry;
  }
  return { grantId: latest[0], input: latest[1].input };
}

export function saveBudget(
  userId: string | undefined,
  grantId: string,
  input: BudgetInput | null,
): void {
  const store = storage();
  if (!store || !userId || !grantId) return;
  const entries = read(userId);
  if (input === null) delete entries[grantId];
  else entries[grantId] = { input, updatedAt: new Date().toISOString() };
  try {
    store.setItem(`${PREFIX}${userId}`, JSON.stringify(entries));
  } catch {
    // Full or blocked storage must never break the budget.
  }
}

export function clearBudgets(userId: string | undefined): void {
  const store = storage();
  if (!store || !userId) return;
  try {
    store.removeItem(`${PREFIX}${userId}`);
  } catch {
    // Ignore.
  }
}
