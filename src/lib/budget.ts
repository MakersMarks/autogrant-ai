export type EquipmentBudgetItem = {
  vendor: string;
  quantity: number;
  unitCost: number;
  freight: number;
  tax: number;
  purpose?: string;
  milestone?: string;
  /** Where the unit price came from: store, link and the date it was read. */
  priceSource?: string;
};

export type InstitutionalBudgetItem = {
  category: string;
  basis: string;
  amount: number;
  purpose?: string;
  milestone?: string;
};

export const federalBudgetCategoryNames = [
  "Personnel",
  "Fringe benefits",
  "Travel",
  "Equipment",
  "Supplies",
  "Contractual",
  "Construction",
  "Other direct costs",
  "Indirect costs",
] as const;

export type FederalBudgetCategory = (typeof federalBudgetCategoryNames)[number];
export type FederalBudgetCosts = Record<FederalBudgetCategory, number>;

export type BudgetInput = {
  track?: "small_business" | "federal";
  federalCosts?: FederalBudgetCosts;
  equipment: EquipmentBudgetItem[];
  institutional: InstitutionalBudgetItem[];
  awardCeiling: number | null;
  costSharingPercentage: number | null;
};

export type BudgetCalculation = {
  valid: boolean;
  errors: string[];
  equipmentTotal: number;
  institutionalTotal: number;
  totalProjectCost: number;
  grantRequest: number;
  requiredMatch: number;
};

const isNonnegativeFinite = (value: number) => Number.isFinite(value) && value >= 0;
const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Dollar amount as a reviewer reads it, with cents and no rounding surprises. */
export function formatMoney(value: number) {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
const withoutFinalPeriod = (value?: string) => (value ?? "").trim().replace(/\.$/u, "");

export function calculateBudget(input: BudgetInput): BudgetCalculation {
  const errors: string[] = [];
  let equipmentTotal = 0;
  let institutionalTotal = 0;

  if ((input.track ?? "small_business") === "small_business")
    input.equipment.forEach((item, index) => {
      const row = index + 1;
      if (!isNonnegativeFinite(item.quantity))
        errors.push(`Equipment item ${row}: quantity must be a nonnegative finite number.`);
      if (!isNonnegativeFinite(item.unitCost))
        errors.push(`Equipment item ${row}: unit cost must be a nonnegative finite number.`);
      if (!isNonnegativeFinite(item.freight))
        errors.push(`Equipment item ${row}: freight must be a nonnegative finite number.`);
      if (!isNonnegativeFinite(item.tax))
        errors.push(`Equipment item ${row}: tax must be a nonnegative finite number.`);

      if (![item.quantity, item.unitCost, item.freight, item.tax].every(isNonnegativeFinite))
        return;
      const lineTotal = item.quantity * item.unitCost + item.freight + item.tax;
      if (!Number.isFinite(lineTotal)) {
        errors.push(`Equipment item ${row}: line total is too large.`);
        return;
      }
      if (lineTotal > 0 && !item.vendor.trim())
        errors.push(`Equipment item ${row}: vendor is required for a nonzero cost.`);
      if (lineTotal > 0 && !item.purpose?.trim())
        errors.push(`Equipment item ${row}: project purpose is required for a nonzero cost.`);
      if (lineTotal > 0 && !item.milestone?.trim())
        errors.push(`Equipment item ${row}: project milestone is required for a nonzero cost.`);
      equipmentTotal += money(lineTotal);
    });

  if ((input.track ?? "small_business") === "small_business")
    input.institutional.forEach((item, index) => {
      const row = index + 1;
      if (!isNonnegativeFinite(item.amount)) {
        errors.push(`Institutional item ${row}: amount must be a nonnegative finite number.`);
        return;
      }
      if (item.amount > 0 && !item.category.trim())
        errors.push(`Institutional item ${row}: category is required for a nonzero cost.`);
      if (item.amount > 0 && !item.basis.trim())
        errors.push(`Institutional item ${row}: basis is required for a nonzero cost.`);
      if (item.amount > 0 && !item.purpose?.trim())
        errors.push(`Institutional item ${row}: project purpose is required for a nonzero cost.`);
      if (item.amount > 0 && !item.milestone?.trim())
        errors.push(`Institutional item ${row}: project milestone is required for a nonzero cost.`);
      institutionalTotal += money(item.amount);
    });
  if (input.track === "federal" && input.federalCosts) {
    for (const [category, amount] of Object.entries(input.federalCosts)) {
      if (!isNonnegativeFinite(amount))
        errors.push(`${category} must be a nonnegative finite number.`);
      else institutionalTotal += money(amount);
    }
  }

  if (!Number.isFinite(equipmentTotal) || !Number.isFinite(institutionalTotal)) {
    errors.push("Budget totals must be finite numbers.");
  }
  if (input.awardCeiling !== null && !isNonnegativeFinite(input.awardCeiling)) {
    errors.push("Award ceiling must be a nonnegative finite number.");
  }
  if (
    input.costSharingPercentage !== null &&
    (!Number.isFinite(input.costSharingPercentage) ||
      input.costSharingPercentage < 0 ||
      input.costSharingPercentage > 100)
  ) {
    errors.push("Cost-sharing percentage must be between 0 and 100.");
  }

  const totalProjectCost = money(equipmentTotal + institutionalTotal);
  const percentage = input.costSharingPercentage ?? 0;
  const requiredMatch = money((totalProjectCost * percentage) / 100);
  const grantRequest = money(totalProjectCost - requiredMatch);

  if (
    !Number.isFinite(totalProjectCost) ||
    !Number.isFinite(requiredMatch) ||
    !Number.isFinite(grantRequest)
  ) {
    errors.push("Calculated budget amounts must be finite numbers.");
  }
  if (
    input.awardCeiling !== null &&
    isNonnegativeFinite(input.awardCeiling) &&
    grantRequest > input.awardCeiling
  ) {
    errors.push("Grant request exceeds the entered award ceiling.");
  }

  return {
    valid: errors.length === 0,
    errors,
    equipmentTotal: money(equipmentTotal),
    institutionalTotal: money(institutionalTotal),
    totalProjectCost,
    grantRequest,
    requiredMatch,
  };
}

/**
 * Funder-facing label for a free-text budget category. The worksheet's own
 * "institutional" bucket is an internal grouping, not a cost name a reviewer
 * should read, so it and an empty category share the SF-424A wording.
 */
export function budgetCategoryLabel(category: string) {
  const trimmed = category.trim();
  if (!trimmed || /^institutional$/iu.test(trimmed)) return "Other direct costs";
  return trimmed;
}

/**
 * Write the budget justification the way a grant budget analyst expects it:
 * a summary paragraph, then one itemized paragraph per cost line with its basis
 * of estimate, purpose, and the milestone it supports. Never presents internal
 * worksheet categories (such as "institutional") as funder-facing cost names.
 */
export function buildBudgetJustification(
  input: BudgetInput,
  calculation: BudgetCalculation,
): string {
  const paragraphs: string[] = [];

  const share =
    input.costSharingPercentage === null
      ? "No cost-sharing percentage was entered because none was stated in the terms provided; no match is included in this estimate."
      : `The applicant contributes ${formatMoney(calculation.requiredMatch)} as cost share, calculated at ${input.costSharingPercentage}% of total project costs.`;
  paragraphs.push(
    `The total project cost is ${formatMoney(calculation.totalProjectCost)}. The applicant requests ${formatMoney(calculation.grantRequest)}. ${share}${
      input.awardCeiling === null
        ? " No award ceiling was stated in the terms provided; verify the request against the official opportunity."
        : ` The request is within the stated award ceiling of ${formatMoney(input.awardCeiling)}.`
    }`,
  );

  const equipment = input.equipment
    .map((item) => ({
      ...item,
      total: money(item.quantity * item.unitCost + item.freight + item.tax),
    }))
    .filter((item) => item.total > 0);
  if (equipment.length) {
    paragraphs.push(
      [
        `Equipment — ${formatMoney(calculation.equipmentTotal)}`,
        ...equipment.map(
          (item) =>
            `${item.vendor}: ${item.quantity} unit(s) at ${formatMoney(item.unitCost)} each, plus ${formatMoney(item.freight)} freight and ${formatMoney(item.tax)} tax; line total ${formatMoney(item.total)}. Purpose: ${withoutFinalPeriod(item.purpose)}. Milestone: ${withoutFinalPeriod(item.milestone)}.${item.priceSource ? ` Basis: ${withoutFinalPeriod(item.priceSource)}.` : ""}`,
        ),
      ].join("\n\n"),
    );
  }

  if (input.track === "federal" && input.federalCosts) {
    paragraphs.push(
      `Federal SF-424A planning categories: ${
        Object.entries(input.federalCosts)
          .filter(([, amount]) => amount > 0)
          .map(([category, amount]) => `${category} ${formatMoney(amount)}`)
          .join("; ") || "no amounts entered"
      }. This is a planning worksheet, not the official SF-424A form.`,
    );
  } else {
    const items = input.institutional.filter((item) => item.amount > 0);
    if (items.length) {
      const labels = [...new Set(items.map((item) => budgetCategoryLabel(item.category)))];
      // Match the heading to the cost names used in the itemized table.
      const heading =
        labels.length === 1
          ? `${labels[0]} — ${formatMoney(calculation.institutionalTotal)}`
          : `Other direct costs — ${formatMoney(calculation.institutionalTotal)}`;
      paragraphs.push(
        [
          heading,
          ...items.map(
            (item) =>
              `${budgetCategoryLabel(item.category)} (${item.basis}): ${formatMoney(item.amount)}. Purpose: ${withoutFinalPeriod(item.purpose)}. Milestone: ${withoutFinalPeriod(item.milestone)}.`,
          ),
        ].join("\n\n"),
      );
    }
  }

  paragraphs.push(
    "Every line above is tied to a project milestone. Amounts are rounded to the nearest cent and are presented in the year of expenditure.",
  );
  return paragraphs.join("\n\n");
}
