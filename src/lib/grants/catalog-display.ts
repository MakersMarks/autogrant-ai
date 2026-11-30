import type { UnifiedGrant } from "@/lib/grants";
import { formatMoney } from "@/lib/grants-gov/rules";

/** Formats a catalog award without overstating fixed-amount programs. */
export function grantAmountLabel(grant: Pick<UnifiedGrant, "awardFloor" | "awardCeiling">): string {
  const floor = grant.awardFloor;
  const ceiling = grant.awardCeiling;
  if (floor > 0 && ceiling > 0 && floor !== ceiling) {
    return `${formatMoney(floor)}–${formatMoney(ceiling)}`;
  }
  if (ceiling > 0)
    return floor === ceiling ? formatMoney(ceiling) : `Up to ${formatMoney(ceiling)}`;
  if (floor > 0) return formatMoney(floor);
  return "Amount varies";
}
