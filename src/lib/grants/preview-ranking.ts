import type { UnifiedGrant } from "@/lib/grants";

/**
 * Ranking for the public preview, which has no profile to personalise with.
 * A national program applies to every visitor, so it leads; a state-only
 * program is still shown, labelled, but never first for someone who cannot
 * apply to it. Picking a state raises that state's programs above national.
 */
export const PREVIEW_MICROGRANT_CEILING = 25_000;

export type PreviewScopeFields = {
  amount_max: number | null;
  close_date: string | null;
  states: readonly string[] | null;
};

export type PreviewProgram = PreviewScopeFields & {
  id: string;
  title: string;
  funder_name: string | null;
  funder: string | null;
  is_rolling: boolean | null;
  summary_text: string | null;
  /** The funder's own wording when the row carries no machine-readable date. */
  deadline_text: string | null;
  /** A live directory row, or a curated national program loaded on open. */
  origin?: "live" | "curated";
};

function scopedStates(states: readonly string[] | null): readonly string[] {
  return (states ?? []).filter((code) => Boolean(code) && code.toUpperCase() !== "ALL");
}

/** "National", or the state codes the program is fenced to. */
export function previewScopeLabel(states: readonly string[] | null): string {
  const scoped = scopedStates(states);
  if (!scoped.length) return "National";
  if (scoped.length <= 3) return `${scoped.join(", ")} only`;
  return `${scoped.slice(0, 3).join(", ")} +${scoped.length - 3} only`;
}

export function previewScopeRank(states: readonly string[] | null, activeState: string): number {
  const scoped = scopedStates(states);
  if (!scoped.length) return 2;
  const chosen = activeState.trim().toUpperCase();
  if (chosen && chosen !== "ALL" && chosen !== "NATIONAL" && scoped.includes(chosen)) return 3;
  return 0;
}

/** The same small-grant tier the Copilot and registry search use. */
export function isMicrograntAmount(amount: number | null | undefined): boolean {
  return typeof amount === "number" && amount > 0 && amount <= PREVIEW_MICROGRANT_CEILING;
}

export function previewWeight(row: PreviewScopeFields, activeState: string): number {
  const amount = row.amount_max ?? 0;
  return (
    (amount > 0 ? 2 : 0) + (row.close_date ? 1 : 0) + previewScopeRank(row.states, activeState)
  );
}

/**
 * Curated programs that are open to every visitor: non-dilutive, not a
 * directory note, not closed, with a stated amount. The live directory's
 * future-dated rows are almost all state-fenced, so these are what stop one
 * state's programs leading the preview for the whole country.
 */
export function curatedPreviewRows(
  registry: readonly UnifiedGrant[],
  today = new Date().toISOString().slice(0, 10),
): PreviewProgram[] {
  return registry.flatMap((grant) => {
    if (grant.requiresRepayment === true || grant.isDilutive === true) return [];
    if (grant.directoryOnly === true) return [];
    if (grant.status === "closed" || grant.status === "archived") return [];
    const amount = grant.awardCeiling ?? 0;
    if (!(amount > 0)) return [];
    const close = grant.closeDate ? grant.closeDate.slice(0, 10) : null;
    if (!grant.isRolling && close && close < today) return [];
    const states =
      grant.geographicScope?.level === "state_specific"
        ? (grant.geographicScope.allowedStates ?? [])
        : [];
    return [
      {
        id: grant.id,
        title: grant.title,
        funder_name: grant.funderName,
        funder: grant.funderName,
        amount_max: amount,
        close_date: close,
        is_rolling: grant.isRolling ?? false,
        states,
        summary_text: grant.summaryText ?? "",
        deadline_text: grant.deadline ?? null,
        origin: "curated" as const,
      },
    ];
  });
}

export function sortPreviewRows<T extends PreviewScopeFields>(
  rows: readonly T[],
  activeState: string,
): T[] {
  return [...rows].sort((a, b) => {
    const byWeight = previewWeight(b, activeState) - previewWeight(a, activeState);
    if (byWeight !== 0) return byWeight;
    return String(a.close_date ?? "").localeCompare(String(b.close_date ?? ""));
  });
}
