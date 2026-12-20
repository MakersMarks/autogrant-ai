import type { BudgetCalculation, BudgetInput } from "@/lib/budget";
import type { RedTeamBudget } from "@/lib/ai/red-team";

export type AuditBudgetLine = {
  label: string;
  amount: number;
  purpose?: string;
  milestone?: string;
};

/** Only a positive cost-share percentage makes matching funds required. */
export function matchRequiredForCostShare(value: number | null | undefined): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Build the budget slice for the studio audit. A blank or zero cost-share
 * field means no match is required, so the audit must not say matching funds
 * are missing when the founder entered 0 or left it empty.
 */
export function auditBudgetFor(input: {
  budgetInput: BudgetInput | null;
  budgetCalculation: BudgetCalculation | null;
  lineItems: readonly AuditBudgetLine[];
}): RedTeamBudget {
  const { budgetInput, budgetCalculation, lineItems } = input;
  const matchPercentage = budgetInput?.costSharingPercentage;
  const matchRequired = matchRequiredForCostShare(matchPercentage);
  return {
    matchRequired,
    ...(budgetCalculation?.valid
      ? {
          requestedAmount: budgetCalculation.grantRequest,
          ...(matchRequired ? { requiredMatchAmount: budgetCalculation.requiredMatch } : {}),
        }
      : {}),
    ...(budgetInput?.awardCeiling != null ? { ceiling: budgetInput.awardCeiling } : {}),
    ...(matchRequired && typeof matchPercentage === "number"
      ? { matchRate: matchPercentage / 100 }
      : {}),
    ...(lineItems.length ? { lineItems: [...lineItems] } : {}),
  };
}
