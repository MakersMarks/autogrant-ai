import { isStageOptionValue } from "@/lib/business-stage";

export const LEGAL_ENTITY_OPTIONS = [
  "Not registered yet",
  "LLC / Corp registered",
  "Sole Proprietor / Creator",
  "501(c)(3) Nonprofit",
  "Fiscal Sponsorship",
  "Faith-Based Church",
] as const;

const LEGAL_ENTITY_ALIASES: Record<string, string> = {
  "LLC / Corporation": "LLC / Corp registered",
  LLC: "LLC / Corp registered",
  "Sole Proprietorship": "Sole Proprietor / Creator",
  "Non-Profit Organization": "501(c)(3) Nonprofit",
  Nonprofit: "501(c)(3) Nonprofit",
  "Not registered": "Not registered yet",
};

/**
 * Keep a legal entity separate from the workspace's stage selector. Older
 * builds could store "Idea / Pre-Launch Founder" in entity_type; those values
 * and blank values become the honest unset option. Known UI aliases are
 * canonicalized so existing profiles do not lose their meaning.
 */
export function normalizeLegalEntityType(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || isStageOptionValue(trimmed)) return "Not registered yet";
  return LEGAL_ENTITY_ALIASES[trimmed] ?? trimmed;
}
