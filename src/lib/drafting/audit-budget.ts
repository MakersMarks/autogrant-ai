import type { BudgetCalculation, BudgetInput } from "@/lib/budget";
import type { RedTeamBudget, RedTeamEquipmentLine } from "@/lib/ai/red-team";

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
  const equipmentLines: RedTeamEquipmentLine[] = [];
  if (
    budgetCalculation?.valid &&
    budgetInput &&
    (budgetInput.track ?? "small_business") === "small_business"
  ) {
    for (const item of budgetInput.equipment) {
      const lineTotal =
        Math.round(
          (item.quantity * item.unitCost + item.freight + item.tax + Number.EPSILON) * 100,
        ) / 100;
      if (lineTotal <= 0) continue;
      equipmentLines.push({
        vendor: item.vendor,
        quantity: item.quantity,
        unitCost: item.unitCost,
        freight: item.freight,
        tax: item.tax,
        lineTotal,
      });
    }
  }
  return {
    matchRequired,
    ...(budgetCalculation?.valid
      ? {
          requestedAmount: budgetCalculation.grantRequest,
          totalProjectCost: budgetCalculation.totalProjectCost,
          equipmentTotal: budgetCalculation.equipmentTotal,
          institutionalTotal: budgetCalculation.institutionalTotal,
          ...(matchRequired ? { requiredMatchAmount: budgetCalculation.requiredMatch } : {}),
        }
      : {}),
    ...(budgetInput?.awardCeiling != null ? { ceiling: budgetInput.awardCeiling } : {}),
    ...(matchRequired && typeof matchPercentage === "number"
      ? { matchRate: matchPercentage / 100 }
      : {}),
    ...(lineItems.length ? { lineItems: [...lineItems] } : {}),
    ...(equipmentLines.length ? { equipmentLines } : {}),
  };
}
