export type VaultCategoryTag = "legal_tax" | "license_permit" | "vendor_quote" | "financial";

export type IndustryDocumentRequirement = {
  key: string;
  name: string;
  category: VaultCategoryTag;
  grantId?: string;
};

export function getIndustryDocumentRequirements(
  industry: string,
  entityType: string,
): IndustryDocumentRequirement[] {
  const normalized = industry.toLowerCase();
  const requirements: IndustryDocumentRequirement[] = [];
  if (
    normalized.includes("food") ||
    normalized.includes("restaurant") ||
    normalized.includes("catering") ||
    normalized.includes("bakery") ||
    normalized.includes("baking") ||
    normalized.includes("pastry") ||
    normalized.includes("bread") ||
    normalized.includes("cake") ||
    normalized.includes("dessert")
  ) {
    requirements.push(
      {
        key: "health_permit",
        name: "Retail Food Establishment / Health Permit",
        category: "license_permit",
      },
      {
        key: "servsafe",
        name: "ServSafe Food Protection Certification",
        category: "license_permit",
      },
      { key: "business_license", name: "City Business License", category: "license_permit" },
      {
        key: "commissary_agreement",
        name: "Commissary / Shared Kitchen Agreement (if applicable)",
        category: "vendor_quote",
      },
      {
        key: "menu_product_list",
        name: "Menu, Product List & Pricing",
        category: "vendor_quote",
      },
      {
        key: "insurance_certificate",
        name: "Food Product Liability Insurance",
        category: "legal_tax",
      },
    );
  }
  if (
    normalized.includes("mining") ||
    normalized.includes("mineral") ||
    normalized.includes("extraction") ||
    normalized.includes("quarry")
  ) {
    // Mines are usually owned by a U.S. company and located somewhere else, so
    // the checklist separates the U.S. entity records from the host country's
    // mineral, environmental and community approvals. MSHA applies only to a
    // U.S. mine site; a Liberian site needs Liberia's own safety and mining rules.
    requirements.push(
      {
        key: "entity_proof",
        name: "U.S. Entity Formation / Good Standing",
        category: "legal_tax",
      },
      { key: "ein", name: "EIN Confirmation Letter (CP 575)", category: "legal_tax" },
      {
        key: "sam_registration_record",
        name: "SAM.gov UEI Registration Record",
        category: "legal_tax",
      },
      {
        key: "mineral_license",
        name: "Host-Country Mineral Exploration / Exploitation License",
        category: "license_permit",
      },
      {
        key: "environmental_clearance",
        name: "Host-Country Environmental Permit / ESIA",
        category: "legal_tax",
      },
      {
        key: "social_license",
        name: "Community, Land-Access, or Social-License Agreement",
        category: "legal_tax",
      },
      {
        key: "mine_safety_plan",
        name: "Mine Safety & Health Plan (MSHA only for U.S. sites)",
        category: "license_permit",
      },
      {
        key: "technical_report",
        name: "Independent Technical Report (S-K 1300 / NI 43-101)",
        category: "financial",
      },
      {
        key: "offtake_agreement",
        name: "Offtake or Buyer Letter of Intent",
        category: "financial",
      },
      {
        key: "export_license",
        name: "Mineral Export or Transit Permit (if exporting)",
        category: "license_permit",
      },
    );
  }
  if (
    entityType.includes("501") ||
    normalized.includes("nonprofit") ||
    entityType.includes("Church")
  ) {
    requirements.push(
      {
        key: "determination_letter",
        name: "501(c)(3) Determination Letter",
        category: "legal_tax",
      },
      { key: "board_roster", name: "Board Roster", category: "legal_tax" },
    );
  }
  if (
    normalized.includes("creative") ||
    normalized.includes("media") ||
    normalized.includes("art") ||
    normalized.includes("film")
  ) {
    requirements.push(
      { key: "portfolio", name: "Portfolio or Reel", category: "vendor_quote" },
      { key: "client_testimonials", name: "Client Testimonials", category: "vendor_quote" },
    );
  }
  return requirements;
}
