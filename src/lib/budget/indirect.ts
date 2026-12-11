/**
 * Indirect cost arithmetic only. Whether a rate is allowed, and which costs
 * belong in the MTDC base, comes from the funder and 2 CFR 200.414 — not from
 * this function.
 */
export function indirectCostAtRate(base: number, ratePercent: number): number | null {
  if (!Number.isFinite(base) || base < 0) return null;
  if (!Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) return null;
  return Math.round(((base * ratePercent) / 100 + Number.EPSILON) * 100) / 100;
}
