/**
 * Money the applicant recorded by hand.
 *
 * Deliberately limited to manually recorded deposits: an application marked
 * `submitted` is a request, not money received, so those amounts are excluded.
 * Nothing here is checked against a bank or a funder.
 */
export const RECORDED_AWARDED_LABEL = "Recorded awarded funds";

export const RECORDED_AWARDED_NOTE =
  "Awarded funds are only the deposits you recorded yourself. Submitted applications are not counted until you record a deposit, and AutoGrant has no bank connection, so nothing is pulled from your account automatically. When you paste the award email or letter, AutoGrant checks that the amount appears in it; it never confirms the money with the funder or your bank.";

/**
 * Award evidence.
 *
 * A founder types the amount they received. If they also paste the award email
 * or the letter, we can check one fact: does that amount appear in their own
 * document? A match says "this number appears in what you pasted". It is not a
 * funder confirmation, and the wording must never suggest one.
 */
export type AwardEvidenceResult = "matches" | "differs" | "not-found" | "no-text";

export const AWARD_EVIDENCE_LABEL: Record<AwardEvidenceResult, string> = {
  matches: "Amount appears in your award text",
  differs: "Your award text shows a different amount",
  "not-found": "No dollar amount found in your award text",
  "no-text": "Self-reported, no award text checked",
};

/** Dollar figures in the founder's own text: "$12,500", "12,500.00", "USD 5000". */
export function amountsInAwardText(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(
    /(?:\$|\busd\s*)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/giu,
  )) {
    const value = Number((match[1] ?? "").replace(/,/g, ""));
    if (Number.isFinite(value) && value >= 100) found.push(value);
  }
  return found;
}

export function checkAwardEvidence(
  amount: number,
  text: string | null | undefined,
): {
  result: AwardEvidenceResult;
  found: number[];
} {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return { result: "no-text", found: [] };
  const found = amountsInAwardText(trimmed);
  if (!found.length) return { result: "not-found", found };
  const target = Math.round(amount);
  if (found.some((value) => Math.round(value) === target)) return { result: "matches", found };
  return { result: "differs", found };
}

/**
 * Parses a hand-typed amount, ignoring currency symbols and thousands separators.
 *
 * Negative values — including accounting-style `(500)` — return 0: a refund or
 * correction must never be counted as an award credit.
 */
export function parseRecordedAmount(raw: string | number): number {
  const text = String(raw).trim();
  if (!text) return 0;
  // A minus anywhere is a correction or refund, even behind a currency prefix
  // ("$-500", "USD -500"). Accounting-style "(500)" is negative too.
  if (text.includes("-") || /^\(.*\)$/.test(text)) return 0;
  const cleaned = Number(text.replace(/[^0-9.]/g, ""));
  return Number.isFinite(cleaned) && cleaned > 0 ? cleaned : 0;
}

/** Total of deposits the applicant recorded, rounded to whole cents. */
export function recordedAwardedTotal(deposits: readonly { amount: string | number }[]): number {
  const total = deposits.reduce((sum, deposit) => sum + parseRecordedAmount(deposit.amount), 0);
  return Math.round(total * 100) / 100;
}
