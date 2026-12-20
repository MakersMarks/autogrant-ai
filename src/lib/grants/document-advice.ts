/**
 * Plain help for the last documents a program asks for.
 *
 * The Vault readiness score already says which documents are missing. This
 * module says how the owner gets each one: make it, download it, or ask for it.
 * It never quotes a fee or a wait time, and it never claims a funder accepts a
 * substitute. Only the document keys the product already uses are listed.
 */
import { vaultSlotLabel } from "@/lib/grants";
import { SAM_REGISTRATION_UI_VISIBLE } from "./sam-registration";

const SAM_DOCUMENT_KEYS = new Set([
  "sam_registration_record",
  "sam_gov_registration",
  "uei_number",
]);

const DOCUMENT_ADVICE: Record<string, string> = {
  ein: "Get the EIN confirmation letter from the IRS. The IRS issues an EIN at no cost.",
  ein_letter: "Get the EIN confirmation letter from the IRS. The IRS issues an EIN at no cost.",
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

export type DocumentHelpLink = { label: string; url: string };

export type DocumentHelp = {
  advice: string;
  alternative: string;
  links: readonly DocumentHelpLink[];
};

/** Official pages already checked for the grant FAQ. Never add an unverified link. */
const DOCUMENT_LINKS: Record<string, readonly DocumentHelpLink[]> = {
  w9: [{ label: "Open the IRS W-9 page", url: "https://www.irs.gov/forms-pubs/about-form-w-9" }],
  ein: [
    {
      label: "Open the IRS EIN page",
      url: "https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online",
    },
  ],
  ein_letter: [
    {
      label: "Open the IRS EIN page",
      url: "https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online",
    },
  ],
  sam_registration_record: [
    {
      label: "Open the SAM.gov registration page",
      url: "https://sam.gov/content/entity-registration",
    },
  ],
};

const DOCUMENT_ALTERNATIVE: Record<string, string> = {
  w9: "Do you already have a filled W-9 or an EIN letter? If not, use the free IRS form.",
  ein: "Do you have a W-9 or another IRS letter with your EIN? Ask the funder if it will take that instead.",
  ein_letter:
    "Do you have a W-9 or another IRS letter with your EIN? Ask the funder if it will take that instead.",
  vendor_quote:
    "Do you have a price quote, an estimate, or a store link with a price? Ask the supplier for a written quote.",
  lease_agreement:
    "Do you have a signed lease or a letter from your landlord? Ask your landlord for a signed copy.",
  photo_id: "Do you have a driver's license, state ID card, or passport? Use one of those.",
  business_license:
    "Do you have a state registration record or a city permit? Ask the office that issued it for a copy.",
  sam_registration_record:
    "Do you have your UEI number or a SAM.gov email? Sign in to SAM.gov to print the record.",
  determination_letter:
    "Do you have another IRS letter that shows your tax status? Ask the IRS or the funder what they will take.",
};

/** How the owner gets one document, or null when the key is not known. */
export function documentAdvice(key: string): string | null {
  const clean = key.trim().toLowerCase();
  if (!SAM_REGISTRATION_UI_VISIBLE && SAM_DOCUMENT_KEYS.has(clean)) return null;
  return DOCUMENT_ADVICE[clean] ?? null;
}

/** Plain steps, possible alternatives, and verified official links for one file. */
export function documentHelp(key: string): DocumentHelp | null {
  const clean = key.trim().toLowerCase();
  if (!SAM_REGISTRATION_UI_VISIBLE && SAM_DOCUMENT_KEYS.has(clean)) return null;
  const advice = DOCUMENT_ADVICE[clean];
  if (!advice) return null;
  return {
    advice,
    alternative:
      DOCUMENT_ALTERNATIVE[clean] ??
      "If you have another file that proves the same fact, ask the funder if it will take it.",
    links: DOCUMENT_LINKS[clean] ?? [],
  };
}

/** The count in words a founder reads at a glance. */
export function documentsAwayNote(missing: readonly string[]): string | null {
  const count = missing.length;
  if (count === 0 || count > 2) return null;
  const names = missing.map((key) => vaultSlotLabel(key)).join(" and ");
  return count === 1
    ? `You are 1 document away from a complete application: ${names}.`
    : `You are 2 documents away from a complete application: ${names}.`;
}
