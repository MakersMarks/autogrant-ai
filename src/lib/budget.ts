import { unallowableCostFindings } from "@/lib/budget/unallowable";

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
  /** Applicant's own quote or documented basis when no store page was read. */
  basis?: string;
  /** True when AutoGrant suggested this item; it is a suggestion, not a fact. */
  suggested?: boolean;
  /** True for an AutoGrant planning line added to fill an award gap. */
  planningEstimate?: boolean;
  /** Applicant confirmed this line now uses their own quote or documented estimate. */
  estimateConfirmed?: boolean;
};

export type InstitutionalBudgetItem = {
  category: string;
  basis: string;
  amount: number;
  purpose?: string;
  milestone?: string;
  /** True when AutoGrant suggested this item; it is a suggestion, not a fact. */
  suggested?: boolean;
  /** True for an AutoGrant planning line added to fill an award gap. */
  planningEstimate?: boolean;
  /** Applicant confirmed this line now uses their own quote or documented estimate. */
  estimateConfirmed?: boolean;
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
  /**
   * The exact amount a program awards, when it names one amount. A budget for
   * that program must equal it, not only stay under a ceiling.
   */
  exactAward?: number | null;
  /**
   * The founder's choice when a valid request is below the award ceiling:
   * "keep" keeps the lean wishlist and asks the narrative to explain it;
   * "maximize" filled the remaining award with itemized launch costs.
   */
  requestStrategy?: "keep" | "maximize";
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

/** True when a basis is still the automatic split that Maximize Grant writes. */
export function isAutoPlanningBasis(basis: string | undefined): boolean {
  return /^Estimate:\s*\d+%\s+share of the \$[\d,]+(?:\.\d{2})? remaining project cost\.?$/iu.test(
    (basis ?? "").trim(),
  );
}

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
      const priceBasis = item.priceSource?.trim() || item.basis?.trim() || "";
      if (lineTotal > 0 && !priceBasis)
        errors.push(
          `Equipment item ${row}: add a store basis or your own quote or documented basis.`,
        );
      if (lineTotal > 0 && item.planningEstimate)
        errors.push(
          `Equipment item ${row}: planning estimate must be replaced with your own quote or documented basis and confirmed before the budget is complete.`,
        );
      if (
        lineTotal > 0 &&
        item.estimateConfirmed &&
        (!item.basis?.trim() || isAutoPlanningBasis(item.basis))
      )
        errors.push(
          `Equipment item ${row}: replace the automatic planning basis with your own quote or documented estimate.`,
        );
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
      if (item.amount > 0 && item.planningEstimate)
        errors.push(
          `Institutional item ${row}: planning estimate must be replaced with your own quote or documented basis and confirmed before the budget is complete.`,
        );
      if (
        item.amount > 0 &&
        item.estimateConfirmed &&
        isAutoPlanningBasis(item.basis)
      )
        errors.push(
          `Institutional item ${row}: replace the automatic planning basis with your own quote or documented estimate.`,
        );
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
  // A fixed award must tie out to the cent. A reviewer throws out a budget
  // whose lines do not add up to the amount the program pays.
  if (input.exactAward !== null && input.exactAward !== undefined) {
    if (!isNonnegativeFinite(input.exactAward)) {
      errors.push("Award amount must be a nonnegative finite number.");
    } else {
      const gap = money(input.exactAward - grantRequest);
      if (Math.abs(gap) >= 0.01) {
        errors.push(
          `This program awards ${formatMoney(input.exactAward)}. The request is ${formatMoney(grantRequest)}, so the budget is ${formatMoney(Math.abs(gap))} ${gap > 0 ? "short" : "over"}.`,
        );
      }
    }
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
  const belowCeilingBy =
    input.awardCeiling !== null && isNonnegativeFinite(input.awardCeiling)
      ? money(input.awardCeiling - calculation.grantRequest)
      : 0;
  const leanRequest =
    input.requestStrategy === "keep" && belowCeilingBy > 0.004
      ? ` The request is intentionally ${formatMoney(belowCeilingBy)} below the ceiling to cover only the direct costs needed to start.`
      : "";
  paragraphs.push(
    `The total project cost is ${formatMoney(calculation.totalProjectCost)}. The applicant requests ${formatMoney(calculation.grantRequest)}. ${share}${
      input.awardCeiling === null
        ? " No award ceiling was stated in the terms provided; verify the request against the official opportunity."
        : ` The request is within the stated award ceiling of ${formatMoney(input.awardCeiling)}.${leanRequest}`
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
            `${item.vendor}: ${item.quantity} unit(s) at ${formatMoney(item.unitCost)} each, plus ${formatMoney(item.freight)} freight and ${formatMoney(item.tax)} tax; line total ${formatMoney(item.total)}. Purpose: ${withoutFinalPeriod(item.purpose)}. Milestone: ${withoutFinalPeriod(item.milestone)}.${item.priceSource?.trim() ? ` Basis: ${withoutFinalPeriod(item.priceSource)}.` : item.basis?.trim() ? ` Basis: ${withoutFinalPeriod(item.basis)}.` : ""}${item.planningEstimate ? " Planning estimate (not final)." : item.estimateConfirmed ? " Applicant-confirmed estimate." : ""}`,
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
              `${budgetCategoryLabel(item.category)} (${item.basis}): ${formatMoney(item.amount)}. Purpose: ${withoutFinalPeriod(item.purpose)}. Milestone: ${withoutFinalPeriod(item.milestone)}.${item.planningEstimate ? " Planning estimate (not final)." : item.estimateConfirmed ? " Applicant-confirmed estimate." : ""}`,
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

/**
 * Fit a budget under a funder's award cap.
 *
 * A funder rejects a budget that asks for more than its published maximum, so
 * the worksheet can trim itself to the cap instead of leaving the founder to
 * guess which line to cut. It never invents a price: an equipment line keeps its
 * real unit cost and loses units, and a line that cannot be split is left out.
 * On the federal track the applicant's own category amounts are scaled, because
 * those are an allocation rather than a vendor price.
 */
export type BudgetFitResult = {
  fitted: BudgetInput;
  /** Calls left out or reduced, in plain words. */
  changes: string[];
};

export function fitBudgetToCeiling(input: BudgetInput, ceiling: number): BudgetFitResult {
  const track = input.track ?? "small_business";
  const share = input.costSharingPercentage ?? 0;
  const shareFactor = 1 - share / 100;
  // The cap limits the request, so the project cost may be higher by the match.
  const allowance = money(
    Number.isFinite(ceiling) && ceiling > 0
      ? shareFactor > 0
        ? ceiling / shareFactor
        : ceiling
      : 0,
  );
  const changes: string[] = [];
  let remaining = allowance;

  const equipment = input.equipment.map((item) => {
    const quantity = Math.max(0, Math.floor(Number.isFinite(item.quantity) ? item.quantity : 0));
    const unit = Number.isFinite(item.unitCost) ? item.unitCost : 0;
    const freight = Number.isFinite(item.freight) ? item.freight : 0;
    const tax = Number.isFinite(item.tax) ? item.tax : 0;
    const full = money(quantity * unit + freight + tax);
    if (full <= 0) return item;
    if (full <= remaining + 0.004) {
      remaining = money(remaining - full);
      return item;
    }
    // Keep the real unit price and buy fewer units.
    const fitCount = unit > 0 ? Math.floor((remaining - freight - tax) / unit) : 0;
    if (fitCount >= 1) {
      const kept = money(fitCount * unit + freight + tax);
      remaining = money(Math.max(0, remaining - kept));
      changes.push(
        `${item.vendor.trim() || "Equipment line"}: ${fitCount} of ${quantity} unit(s), ${money(spareUnits(quantity, fitCount))} left out.`,
      );
      return { ...item, quantity: fitCount };
    }
    changes.push(`${item.vendor.trim() || "Equipment line"}: left out, ${formatMoney(full)}.`);
    return { ...item, quantity: 0, unitCost: 0, freight: 0, tax: 0 };
  });

  const institutional = input.institutional.map((item) => {
    const amount = Number.isFinite(item.amount) ? item.amount : 0;
    const full = money(amount);
    if (full <= 0) return item;
    if (full <= remaining + 0.004) {
      remaining = money(remaining - full);
      return item;
    }
    changes.push(`${item.category.trim() || "Other direct cost"}: left out, ${formatMoney(full)}.`);
    return { ...item, amount: 0 };
  });

  let federalCosts = input.federalCosts;
  if (track === "federal" && input.federalCosts) {
    const entries = Object.entries(input.federalCosts).filter(
      ([, amount]) => Number.isFinite(amount) && amount > 0,
    );
    const total = money(entries.reduce((sum, [, amount]) => sum + amount, 0));
    if (total > allowance && total > 0) {
      const factor = allowance / total;
      let assigned = 0;
      let largestIndex = 0;
      entries.forEach(([, amount], index) => {
        if (amount > entries[largestIndex]![1]) largestIndex = index;
      });
      const scaled: Record<string, number> = { ...input.federalCosts };
      entries.forEach(([category, amount], index) => {
        const value = index === largestIndex ? 0 : money(amount * factor);
        scaled[category] = value;
        assigned = money(assigned + value);
      });
      const largestCategory = entries[largestIndex]![0];
      scaled[largestCategory] = money(Math.max(0, allowance - assigned));
      federalCosts = scaled as FederalBudgetCosts;
      changes.push(
        `Federal categories scaled down from ${formatMoney(total)} to ${formatMoney(allowance)} to stay under the cap.`,
      );
    }
  }

  return {
    fitted: {
      ...input,
      equipment,
      institutional,
      ...(federalCosts ? { federalCosts } : {}),
      awardCeiling: ceiling,
    },
    changes,
  };
}

/** Units removed from a line, for the plain note. */
function spareUnits(total: number, kept: number) {
  return Math.max(0, total - kept);
}

/**
 * Itemized operating costs that turn funded equipment into a working business.
 * The shares sum to 1, so the lines cover the exact remaining award when there
 * is no cost share. A founder edits them and replaces the basis with a quote.
 */
const AWARD_ESSENTIALS = [
  {
    share: 0.5,
    category: "Opening inventory and supplies",
    purpose: "Stock the supplies the funded equipment needs to earn revenue.",
    milestone: "Have supplies ready for opening.",
  },
  {
    share: 0.3,
    category: "Local launch marketing",
    purpose: "Bring the first local customers to the newly equipped business.",
    milestone: "Start local outreach and track new customer contacts.",
  },
  {
    share: 0.2,
    category: "Licenses, permits, and insurance",
    purpose: "Cover the permits and insurance needed to operate.",
    milestone: "Have every required permit and insurance policy in place.",
  },
] as const;

export type BudgetMaximizeResult = {
  expanded: BudgetInput;
  added: InstitutionalBudgetItem[];
  /** Additional total project cost, including the cost share it requires. */
  amountAdded: number;
};

/**
 * Raise a valid request to the funder's ceiling (or exact award) by adding
 * editable operating lines for the gap. It never shrinks an existing line and
 * never changes an existing price. Added lines are planning estimates with a
 * plain basis, so the founder must replace each one with their own quote or
 * estimate before filing. With a cost share, the added project cost also
 * covers the match so the grant request lands on the ceiling.
 */
export function maximizeBudgetToCeiling(input: BudgetInput, ceiling: number): BudgetMaximizeResult {
  const unchanged: BudgetMaximizeResult = { expanded: input, added: [], amountAdded: 0 };
  const target = money(ceiling);
  const share = input.costSharingPercentage ?? 0;
  const shareFactor = 1 - share / 100;
  if (
    !Number.isFinite(target) ||
    target <= 0 ||
    !Number.isFinite(share) ||
    share < 0 ||
    share > 100 ||
    shareFactor <= 0
  )
    return unchanged;

  const current = calculateBudget(input);
  const targetProjectTotal = money(target / shareFactor);
  const gap = money(targetProjectTotal - current.totalProjectCost);
  if (!(gap > 0.004)) return unchanged;

  const added: InstitutionalBudgetItem[] = [];
  let assigned = 0;
  AWARD_ESSENTIALS.forEach((item, index) => {
    const isLast = index === AWARD_ESSENTIALS.length - 1;
    const amount = isLast ? money(gap - assigned) : money(gap * item.share);
    assigned = money(assigned + amount);
    if (amount <= 0) return;
    const percent = Math.round(item.share * 100);
    added.push({
      category: item.category,
      basis: `Estimate: ${percent}% share of the ${formatMoney(gap)} remaining project cost.`,
      amount,
      purpose: item.purpose,
      milestone: item.milestone,
      suggested: true,
      planningEstimate: true,
      estimateConfirmed: false,
    });
  });
  if (!added.length) return unchanged;

  const withLines = (lines: InstitutionalBudgetItem[]): BudgetInput => ({
    ...input,
    institutional: [...input.institutional, ...lines],
    requestStrategy: "maximize",
  });
  let expanded = withLines(added);
  for (let pass = 0; pass < 2; pass += 1) {
    const difference = money(target - calculateBudget(expanded).grantRequest);
    if (Math.abs(difference) < 0.01) break;
    const last = added[added.length - 1]!;
    added[added.length - 1] = {
      ...last,
      amount: Math.max(0, money(last.amount + money(difference / shareFactor))),
    };
    expanded = withLines(added);
  }
  return { expanded, added, amountAdded: gap };
}

/** What the Funder's rules say about a required budget. */
export type FunderBudgetRules = {
  budgetRequired?: boolean | null;
  requiredDocuments?: readonly {
    type?: string | undefined;
    documentType?: string | undefined;
    label?: string | undefined;
    documentTitle?: string | undefined;
    name?: string | undefined;
  }[];
  administrativeRequirements?: readonly {
    category?: string | undefined;
    label?: string | undefined;
    requirement?: string | undefined;
  }[];
  costSharingPercentage?: number | null;
  matchRequired?: boolean | null;
};

/** True only when the Funder asks for a budget, budget justification, or match. */
export function budgetRequiredByFunder(rules: FunderBudgetRules): boolean {
  if (rules.budgetRequired === true) return true;
  if (rules.budgetRequired === false) return false;
  if ((rules.costSharingPercentage ?? 0) > 0 || rules.matchRequired === true) return true;
  for (const document of rules.requiredDocuments ?? []) {
    const type = `${document.documentType ?? document.type ?? ""}`.toLowerCase();
    const text = `${document.label ?? ""} ${document.documentTitle ?? ""} ${document.name ?? ""}`;
    if (type === "budget_justification" || type.includes("budget")) return true;
    if (/\bbudget\b/iu.test(text)) return true;
  }
  for (const requirement of rules.administrativeRequirements ?? []) {
    const category = (requirement.category ?? "").toLowerCase();
    const text = `${requirement.label ?? ""} ${requirement.requirement ?? ""}`;
    if (category === "budget") return true;
    if (/\b(?:no|not)\s+(?:a\s+)?(?:matching\s+funds?|match(?:ing)?\s+(?:requirement|funds?|cost)|cost\s+shar(?:e|ing))\b/iu.test(text))
      continue;
    if (
      /\b(?:budget(?:\s+(?:justification|narrative|proposal|worksheet|template))?|cost\s+proposal|matching\s+funds?|match(?:ing)?\s+(?:requirement|funds?|cost)|cost\s+shar(?:e|ing))\b/iu.test(
        text,
      )
    )
      return true;
  }
  return false;
}

export type BudgetGateBlockerCode =
  | "missing-budget"
  | "invalid-budget"
  | "planning-estimate"
  | "missing-basis"
  | "missing-line-detail"
  | "match-shortfall"
  | "over-ceiling"
  | "exact-award-mismatch"
  | "unallowable-cost";

export type BudgetGateBlocker = { code: BudgetGateBlockerCode; message: string };

export type BudgetGateTerms = {
  awardCeiling?: number | null;
  exactAward?: number | null;
  matchPercentage?: number | null;
  matchRequired?: boolean | null;
  /** Costs the notice's own text says the money cannot pay for. */
  unallowableCosts?: readonly string[] | undefined;
};

export type BudgetGateStatus = {
  required: boolean;
  ready: boolean;
  complete: boolean;
  blockers: BudgetGateBlocker[];
  warnings: string[];
};

function budgetBlockerCode(error: string): BudgetGateBlockerCode {
  if (/planning estimate|automatic planning basis/i.test(error)) return "planning-estimate";
  if (/store basis|documented basis|documented estimate|quote or documented/i.test(error))
    return "missing-basis";
  if (/exceeds the entered award ceiling/i.test(error)) return "over-ceiling";
  if (/^This program awards /i.test(error)) return "exact-award-mismatch";
  if (/vendor|quantity|unit cost|freight|tax|purpose|milestone|category|basis|amount/i.test(error))
    return "missing-line-detail";
  return "invalid-budget";
}

function unallowableBudgetLines(
  input: BudgetInput,
  exclusions: readonly string[],
): { blockers: string[]; warnings: string[] } {
  const lines = [
    ...input.equipment
      .map((item) => ({
        label: `${item.vendor} ${item.purpose ?? ""}`.trim(),
        amount: item.quantity * item.unitCost + item.freight + item.tax,
      }))
      .filter((line) => line.label),
    ...input.institutional
      .map((item) => ({ label: `${item.category} ${item.basis}`.trim(), amount: item.amount }))
      .filter((line) => line.label),
  ];
  const findings = unallowableCostFindings(lines, exclusions);
  return {
    // A cost the notice itself excludes stops the gate. A general rule only
    // warns, because a funder can allow an exception in writing.
    blockers: findings
      .filter((finding) => finding.rule === "Funder rule")
      .map(
        (finding) =>
          `Budget line “${finding.label}” is on the notice's unallowable list. ${finding.detail}`,
      ),
    warnings: findings
      .filter((finding) => finding.rule !== "Funder rule")
      .map(
        (finding) =>
          `Budget line “${finding.label}” may be unallowable (${finding.rule}). ${finding.detail}`,
      ),
  };
}

/**
 * The one budget gate for Generate and export. When the Funder does not require
 * a budget, an absent budget never blocks. When it does, every line, price
 * basis, planning estimate, cap, exact award, and match rule must pass.
 */
export function budgetGateStatus(params: {
  budget?: BudgetInput | null;
  input?: BudgetInput | null;
  calculation?: BudgetCalculation | null;
  required: boolean;
  rules?: BudgetGateTerms | undefined;
}): BudgetGateStatus {
  const input = params.budget ?? params.input ?? null;
  const calculation = input ? (params.calculation ?? calculateBudget(input)) : null;
  const blockers: BudgetGateBlocker[] = [];
  const add = (code: BudgetGateBlockerCode, message: string) => {
    if (!blockers.some((blocker) => blocker.message === message)) blockers.push({ code, message });
  };
  const hasCode = (code: BudgetGateBlockerCode) => blockers.some((b) => b.code === code);
  const unallowable = input
    ? unallowableBudgetLines(input, params.rules?.unallowableCosts ?? [])
    : { blockers: [], warnings: [] };

  if (!params.required) {
    return {
      required: false,
      ready: true,
      complete: Boolean(input && calculation?.valid),
      blockers: [],
      warnings: [
        ...(input && calculation && !calculation.valid ? calculation.errors : []),
        ...unallowable.warnings,
      ],
    };
  }

  if (!input || !calculation) {
    add(
      "missing-budget",
      "This Funder requires a budget. Build and confirm it before you generate or export.",
    );
    return { required: true, ready: false, complete: false, blockers, warnings: [] };
  }

  for (const error of calculation.errors) add(budgetBlockerCode(error), error);

  const rules = params.rules ?? {};
  const ceiling = "awardCeiling" in rules ? rules.awardCeiling : input.awardCeiling;
  if (
    !hasCode("over-ceiling") &&
    ceiling !== null &&
    ceiling !== undefined &&
    isNonnegativeFinite(ceiling) &&
    Number.isFinite(calculation.grantRequest) &&
    calculation.grantRequest > ceiling + 0.004
  ) {
    add(
      "over-ceiling",
      `Grant request ${formatMoney(calculation.grantRequest)} exceeds the award ceiling ${formatMoney(ceiling)}.`,
    );
  }

  const exact = "exactAward" in rules ? rules.exactAward : input.exactAward;
  if (
    !hasCode("exact-award-mismatch") &&
    exact !== null &&
    exact !== undefined &&
    isNonnegativeFinite(exact) &&
    Number.isFinite(calculation.grantRequest)
  ) {
    const gap = money(exact - calculation.grantRequest);
    if (Math.abs(gap) >= 0.01) {
      add(
        "exact-award-mismatch",
        `This program awards ${formatMoney(exact)}. The request is ${formatMoney(calculation.grantRequest)}, so the budget is ${formatMoney(Math.abs(gap))} ${gap > 0 ? "short" : "over"}.`,
      );
    }
  }

  const neededMatch = rules.matchPercentage;
  const actualMatch = input.costSharingPercentage;
  if (
    typeof neededMatch === "number" &&
    Number.isFinite(neededMatch) &&
    neededMatch > 0 &&
    (!(actualMatch ?? 0) || (actualMatch ?? 0) + 0.0001 < neededMatch)
  ) {
    add(
      "match-shortfall",
      `This Funder requires a ${neededMatch}% match. Add at least ${neededMatch}% cost share before you generate or export.`,
    );
  } else if (
    rules.matchRequired === true &&
    !((actualMatch ?? 0) > 0)
  ) {
    add(
      "match-shortfall",
      "This Funder requires matching funds. Add the required match percentage and match amount.",
    );
  }

  for (const message of unallowable.blockers) add("unallowable-cost", message);

  return {
    required: true,
    ready: blockers.length === 0,
    complete: blockers.length === 0,
    blockers,
    warnings: unallowable.warnings,
  };
}

function stableNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Stable value the studio can compare before and after a draft to spot a stale budget. */
export function budgetFingerprint(input: BudgetInput | null | undefined): string {
  if (!input) return "";
  return JSON.stringify({
    track: input.track ?? "small_business",
    equipment: input.equipment.map((item) => ({
      vendor: item.vendor,
      quantity: stableNumber(item.quantity),
      unitCost: stableNumber(item.unitCost),
      freight: stableNumber(item.freight),
      tax: stableNumber(item.tax),
      purpose: item.purpose ?? "",
      milestone: item.milestone ?? "",
      priceSource: item.priceSource ?? "",
      basis: item.basis ?? "",
      suggested: Boolean(item.suggested),
      planningEstimate: Boolean(item.planningEstimate),
      estimateConfirmed: Boolean(item.estimateConfirmed),
    })),
    institutional: input.institutional.map((item) => ({
      category: item.category,
      basis: item.basis,
      amount: stableNumber(item.amount),
      purpose: item.purpose ?? "",
      milestone: item.milestone ?? "",
      suggested: Boolean(item.suggested),
      planningEstimate: Boolean(item.planningEstimate),
      estimateConfirmed: Boolean(item.estimateConfirmed),
    })),
    federalCosts: input.federalCosts ?? null,
    awardCeiling: stableNumber(input.awardCeiling),
    costSharingPercentage: stableNumber(input.costSharingPercentage),
    exactAward: stableNumber(input.exactAward),
    requestStrategy: input.requestStrategy ?? null,
  });
}
