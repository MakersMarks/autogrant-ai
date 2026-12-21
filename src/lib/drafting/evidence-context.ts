import type { BudgetInput } from "@/lib/budget";

/**
 * The evidence the studio already holds outside the interview answers: the
 * saved profile, the budget worksheet and the Vault. Step 5 checks this text
 * before it asks the founder a high-weight rubric question, so an answer
 * already on file is never requested again.
 */

export type EvidenceSource = "Profile" | "Budget" | "Vault";

function cleanPart(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value).replace(/\s+/gu, " ").trim();
  return text;
}

/** One labelled evidence line, or "" when no part has content. */
export function evidenceLine(
  source: EvidenceSource,
  parts: readonly (string | number | null | undefined)[],
): string {
  const clean = parts.map(cleanPart).filter(Boolean);
  return clean.length ? `${source}: ${clean.join("; ")}` : "";
}

/** Budget lines and totals as evidence lines. */
export function budgetEvidenceLines(budget: BudgetInput | null | undefined): string[] {
  if (!budget) return [];
  const lines: string[] = [];
  if ((budget.track ?? "small_business") === "federal" && budget.federalCosts) {
    for (const [label, amount] of Object.entries(budget.federalCosts)) {
      if (typeof amount === "number" && amount > 0) {
        lines.push(`Budget: ${label} $${amount.toLocaleString("en-US")}`);
      }
    }
  } else {
    for (const item of budget.equipment ?? []) {
      const total = item.quantity * item.unitCost + item.freight + item.tax;
      if (Number.isFinite(total) && total > 0) {
        lines.push(
          evidenceLine("Budget", [
            item.vendor,
            `${item.quantity} unit(s)`,
            `$${Math.round(total * 100) / 100}`,
            item.purpose,
            item.milestone,
          ]),
        );
      }
    }
    for (const item of budget.institutional ?? []) {
      if (typeof item.amount === "number" && item.amount > 0) {
        lines.push(
          evidenceLine("Budget", [
            item.category,
            `$${item.amount.toLocaleString("en-US")}`,
            item.purpose,
            item.milestone,
          ]),
        );
      }
    }
  }
  if (typeof budget.awardCeiling === "number" && budget.awardCeiling > 0) {
    lines.push(`Budget: award ceiling $${budget.awardCeiling.toLocaleString("en-US")}`);
  }
  if (typeof budget.exactAward === "number" && budget.exactAward > 0) {
    lines.push(`Budget: exact award $${budget.exactAward.toLocaleString("en-US")}`);
  }
  return lines.filter(Boolean);
}

/** Vault files as evidence lines. A short text excerpt, when present, adds content proof. */
export function vaultEvidenceLines(
  documents: readonly { name?: string | null | undefined; text?: string | null | undefined }[],
  limit = 60,
): string[] {
  const lines: string[] = [];
  for (const document of documents.slice(0, limit)) {
    const name = cleanPart(document.name);
    const excerpt = cleanPart(document.text).slice(0, 1200);
    if (!name && !excerpt) continue;
    lines.push(evidenceLine("Vault", [name, excerpt]));
  }
  return lines;
}

export function joinEvidenceLines(
  lines: readonly (string | null | undefined)[],
): string {
  return lines.map((line) => cleanPart(line)).filter(Boolean).join("\n");
}
