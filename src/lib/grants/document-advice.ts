/**
 * Plain help for the last documents a program asks for.
 *
 * The Vault readiness score already says which documents are missing. This
 * module says how the owner gets each one: make it, download it, or ask for it.
 * It never quotes a fee or a wait time, and it never claims a funder accepts a
 * substitute. Only the document keys the product already uses are listed.
 */
const DOCUMENT_ADVICE: Record<string, string> = {
  ein: "Get the EIN confirmation letter from the IRS. The IRS issues an EIN at no cost.",
  good_standing: "Ask your state business office for a certificate of good standing.",
  tax_returns: "Download the return you filed from your tax software or from the IRS.",
  w9: "Fill in the IRS W-9 form yourself. It is one page.",
  business_plan:
    "Write a short plan yourself: what you sell, who buys it, and how you will use the money.",
  financial_statement: "Export a profit and loss report from your bookkeeping app.",
  financial_projections:
    "Build the forecast from your own sales and costs. Your bookkeeping app may make it.",
  vendor_quote: "Ask the supplier for a written quote. It must name the item and the price.",
  lease_agreement: "Ask your landlord for a signed copy of the lease.",
  business_license: "Download the license from your city or state license portal.",
  license_permit: "Apply for or download the permit from the office that issues it.",
  health_permit: "Ask your local health department for the food permit you hold.",
  photo_id: "Use your state driver's license or state ID card.",
  insurance_certificate: "Ask your insurance agent for the certificate of insurance.",
  entity_proof: "Use your state formation record or your IRS determination letter.",
  determination_letter: "Use the IRS letter that grants 501(c)(3) status.",
  board_roster: "Write the list from your own board records.",
  sam_registration_record:
    "Print your entity record from SAM.gov after the registration is active.",
  pitch_deck: "Make a short deck from your plan: the offer, the customer and the numbers.",
  market_research: "Collect what you already know from customers, quotes and sales.",
  founder_resume: "Write your own work history and skills on one page.",
  support_letter: "Ask a customer, partner or local leader to write one page for you.",
  milestone_metric: "Use your own sales, pilot or letter of intent records.",
  budget: "List each cost and the amount from a real quote.",
  menu_product_list: "Use your current menu or product list with prices.",
  personal_financial_statement: "List your own income, accounts and debts on one page.",
  ownership_certification: "Apply for the certification from the body that issues it.",
  portfolio: "Collect photos and past work you delivered.",
  client_testimonials: "Ask two or three customers for a short written quote.",
};

/** How the owner gets one document, or null when the key is not known. */
export function documentAdvice(key: string): string | null {
  return DOCUMENT_ADVICE[key.trim().toLowerCase()] ?? null;
}

/** The count in words a founder reads at a glance. */
export function documentsAwayNote(missing: readonly string[]): string | null {
  const count = missing.length;
  if (count === 0 || count > 2) return null;
  return count === 1
    ? "You are 1 document away from a complete package."
    : "You are 2 documents away from a complete package.";
}
