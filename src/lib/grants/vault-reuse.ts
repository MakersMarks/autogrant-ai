export type ReusableSlot = { key: string; name: string; required: boolean };
export type ReusableDocument = { slot_key: string };

/**
 * Tells a grant seeker which required core documents are already in the Vault, so the same
 * evidence can be reused across applications instead of being re-uploaded per opportunity.
 */
export function vaultReuseSummary(
  docs: readonly ReusableDocument[],
  slots: readonly ReusableSlot[],
): { readyRequired: number; requiredTotal: number; missing: string[] } {
  const uploaded = new Set(docs.map((doc) => doc.slot_key));
  const required = slots.filter((slot) => slot.required);
  const missing = required.filter((slot) => !uploaded.has(slot.key)).map((slot) => slot.name);
  return {
    readyRequired: required.length - missing.length,
    requiredTotal: required.length,
    missing,
  };
}
