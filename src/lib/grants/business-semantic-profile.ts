/**
 * Semantic business profile extracted from a founder's own story.
 *
 * This is a deterministic parser, not a model call: the same story always gives
 * the same profile, so fit verdicts stay explainable and repeatable. It reads
 * what the business sells, how it operates, who it serves, what the money is
 * for, and which physical trades cannot fit.
 */

export type BusinessProductType =
  | "software_digital"
  | "physical_product"
  | "local_service"
  | "consulting_professional"
  | "manufacturing_hardware"
  | "agriculture_food"
  | "health_clinical"
  | "other";

export type BusinessOperationalModel =
  "purely_digital" | "brick_and_mortar" | "hybrid" | "field_operations";

export type BusinessCustomer = "b2b" | "b2c" | "b2g" | "community_public";

export type BusinessUseOfFunds =
  | "r_and_d"
  | "capital_equipment"
  | "hiring_payroll"
  | "marketing_sales"
  | "facilities_lease"
  | "working_capital";

export type BusinessExcludedTrade =
  | "cosmetology_salon"
  | "agriculture_farming"
  | "food_service_restaurant"
  | "automotive_diesel"
  | "clinical_medical_trials"
  | "maritime_fisheries"
  | "construction_trade"
  | "daycare_childcare";

export interface BusinessSemanticProfile {
  productType: BusinessProductType;
  operationalModel: BusinessOperationalModel;
  primaryCustomer: BusinessCustomer;
  coreCapabilities: string[];
  intendedUseOfFunds: BusinessUseOfFunds[];
  excludedTrades: BusinessExcludedTrade[];
  reflectionSummary: string;
}

export const BUSINESS_STORY_GUIDE =
  "Describe your business in 3 to 5 sentences. Include: 1) what you make, build or provide, and whether it is software, a physical product or a local service; 2) who your customers or users are; 3) where your work happens, such as online or a storefront; 4) what you need grant money for; 5) any founder or community focus.";

export const SEMANTIC_STORY_PLACEHOLDER =
  "Example: We build AI software that helps small businesses automate grant paperwork. We serve other businesses and government teams, work fully online, and need funding for software R&D and technical hiring.";

export const EXCLUDED_TRADE_LABELS: Record<BusinessExcludedTrade, string> = {
  cosmetology_salon: "salon or cosmetology",
  agriculture_farming: "farm or agriculture",
  food_service_restaurant: "restaurant or food service",
  automotive_diesel: "automotive or diesel repair",
  clinical_medical_trials: "clinical or medical trial",
  maritime_fisheries: "maritime or fisheries",
  construction_trade: "construction or building trades",
  daycare_childcare: "daycare or child care",
};

const PRODUCT_LABELS: Record<BusinessProductType, string> = {
  software_digital: "software",
  physical_product: "a physical product",
  local_service: "a local service",
  consulting_professional: "professional services",
  manufacturing_hardware: "manufacturing or hardware",
  agriculture_food: "food or agriculture",
  health_clinical: "health or clinical care",
  other: "a small business",
};

const MODEL_LABELS: Record<BusinessOperationalModel, string> = {
  purely_digital: "fully online",
  brick_and_mortar: "from a physical location",
  hybrid: "online and from a physical location",
  field_operations: "at customer sites",
};

const CUSTOMER_LABELS: Record<BusinessCustomer, string> = {
  b2b: "other businesses",
  b2c: "consumers",
  b2g: "government agencies",
  community_public: "the community",
};

const USE_LABELS: Record<BusinessUseOfFunds, string> = {
  r_and_d: "research and development",
  capital_equipment: "equipment",
  hiring_payroll: "hiring and payroll",
  marketing_sales: "marketing and sales",
  facilities_lease: "facilities or lease costs",
  working_capital: "working capital",
};

export const ALL_EXCLUDED_TRADES: readonly BusinessExcludedTrade[] = [
  "cosmetology_salon",
  "agriculture_farming",
  "food_service_restaurant",
  "automotive_diesel",
  "clinical_medical_trials",
  "maritime_fisheries",
  "construction_trade",
  "daycare_childcare",
];

/** Program text patterns for each excluded trade. */
export const TRADE_PATTERNS: Record<BusinessExcludedTrade, RegExp> = {
  cosmetology_salon:
    /\b(?:salons?|salon suite|booth rent\w*|barber(?:shop)?s?|cosmetolog\w*|esthetician\w*|hair stylist\w*|nail (?:salon|tech\w*|artist\w*)|stylist chair\w*|beauty (?:school|industry|salon)|med ?spa|day spa)\b/iu,
  agriculture_farming:
    /\b(?:farms?|farmers?|farming|ranch(?:er|es|ing)?|agricultur\w*|livestock|crop seed\w*|irrigation|fencing|orchards?|vineyards?|dairy|greenhouse (?:farm|grow\w*|equipment|structure)|agribusiness|agri-?business|crop subsidies?|soil conservation)\b/iu,
  food_service_restaurant:
    /\b(?:restaurants?|food service|food trucks?|catering|caf[eé]\b|bakery|bakeries|commercial kitchen|grease traps?|catering permits?|kitchen equipment|chefs?|brewer(?:y|ies)|coffee shops?|pizzerias?|deli\b)\b/iu,
  automotive_diesel:
    /\b(?:automotive|auto repair|auto shop|mechanics?|diesel (?:engine|mechanic|repair|truck)|vehicle lifts?|tire shops?|collision repair|body shop|car wash|detailing|smog checks?|emissions (?:repair|testing)|dealerships?)\b/iu,
  clinical_medical_trials:
    /\b(?:clinical (?:trials?|drug|research|stud(?:y|ies))|patient (?:trials?|care)|drug trials?|hipaa clinic|clinic certifications?|medical (?:clinic|practice)|dental (?:clinic|practice)|patients?|hospitals?|oncolog\w*|therapeutic trials?|pharma(?:ceutical)? trials?)\b/iu,
  maritime_fisheries:
    /\b(?:fisher(?:y|ies)|fishing|commercial fish\w*|maritime|aquaculture|mariculture|seafood|boatyard|shipyard|vessels?|charter boats?|marine trades?|docks?|harbors?)\b/iu,
  construction_trade:
    /\b(?:construction|contractors?|building trades?|plumbing|electrical|roofing|carpentry|hvac|welding|masonry|remodeling|building permits?|general contractor)\b/iu,
  daycare_childcare:
    /\b(?:day ?care|child ?care|childcare|preschool|early childhood|nursery school|after[- ]school|toddlers?|infant care|licensed child care)\b/iu,
};

const SOFTWARE_TERMS =
  /\b(?:software|saas|artificial intelligence|machine learning|ai\b|ai-powered|ai powered|automation|automated|platform|app\b|apps\b|application development|developer tools?|api\b|apis\b|cloud|data analytics|cybersecurity|tech company|technology company|b2b software|document processing|workflow software|algorithm)\b/iu;
const SOFTWARE_WEAK_TERMS = /\b(?:digital|online tool|remote|web-based|web app|tech-enabled)\b/iu;
const FOOD_TERMS =
  /\b(?:bakery|bakeries|restaurant|caf[eé]|coffee shop|food truck|catering|commercial kitchen|kitchen|pastry|chef|menu|food service|food business|pizzeria|deli|brewer(?:y|ies))\b/iu;
const AGRICULTURE_TERMS =
  /\b(?:farm|farmer|farming|ranch|agriculture|agricultural|livestock|crop|crops|dairy|orchard|vineyard|greenhouse|agribusiness)\b/iu;
const HEALTH_TERMS =
  /\b(?:clinic|medical|dental|dentist|healthcare|health care|therapy|therapist|pharmacy|patient|patients|telehealth|physician|nursing|home health|clinical practice)\b/iu;
const LOCAL_SERVICE_TERMS =
  /\b(?:salon|barber|cosmetolog\w*|esthetician|nail tech|spa|cleaning|janitorial|landscaping|lawn care|plumbing|electrical|hvac|contractor|construction|roofing|auto repair|mechanic|detailing|car wash|pest control|moving company|home services|field service|mobile service)\b/iu;
const CONSULTING_TERMS =
  /\b(?:consulting|consultant|accounting|bookkeeping|law firm|legal services|marketing agency|advertising agency|design studio|architect|professional services|advisory|coaching|freelance)\b/iu;
const MANUFACTURING_TERMS =
  /\b(?:manufactur\w*|factory|hardware|fabrication|3d printing|machining|injection molding|assembly line|electronics manufacturing|industrial product)\b/iu;
const PHYSICAL_PRODUCT_TERMS =
  /\b(?:physical product|handmade|clothing brand|apparel|skincare products?|candles?|jewelry|e-?commerce|online store|shopify|etsy|wholesale|inventory|sell products?|sells products?|product brand)\b/iu;

function score(text: string, terms: RegExp[]): number {
  return terms.reduce((total, pattern) => total + (pattern.test(text) ? 1 : 0), 0);
}

function hasTrade(text: string, trade: BusinessExcludedTrade): boolean {
  return TRADE_PATTERNS[trade].test(text);
}

function detectedOwnTrade(text: string): BusinessExcludedTrade | null {
  // The concrete trade the founder names comes first. A story about "software
  // for restaurants" names a customer, not the founder's own trade; callers
  // pass that story to product detection before this helper is used.
  const order: BusinessExcludedTrade[] = [
    "cosmetology_salon",
    "food_service_restaurant",
    "agriculture_farming",
    "automotive_diesel",
    "clinical_medical_trials",
    "maritime_fisheries",
    "construction_trade",
    "daycare_childcare",
  ];
  return order.find((trade) => hasTrade(text, trade)) ?? null;
}

function detectProductType(text: string): BusinessProductType {
  const software = score(text, [SOFTWARE_TERMS]) * 2 + (SOFTWARE_WEAK_TERMS.test(text) ? 1 : 0);
  const food = FOOD_TERMS.test(text) ? 2 : 0;
  const agriculture = AGRICULTURE_TERMS.test(text) ? 2 : 0;
  const health = HEALTH_TERMS.test(text) ? 2 : 0;
  const local = LOCAL_SERVICE_TERMS.test(text) ? 2 : 0;
  const consulting = CONSULTING_TERMS.test(text) ? 2 : 0;
  const manufacturing = MANUFACTURING_TERMS.test(text) ? 2 : 0;
  const physical = PHYSICAL_PRODUCT_TERMS.test(text) ? 2 : 0;

  if (software >= 2 && software >= food && software >= agriculture && software >= local) {
    return "software_digital";
  }
  if (food > 0 || agriculture > 0) return "agriculture_food";
  if (health > 0) return "health_clinical";
  if (manufacturing > 0) return "manufacturing_hardware";
  if (local > 0) return "local_service";
  if (consulting > 0) return "consulting_professional";
  if (physical > 0) return "physical_product";
  if (software > 0) return "software_digital";
  return "other";
}

function detectOperationalModel(
  text: string,
  productType: BusinessProductType,
): BusinessOperationalModel {
  const field =
    /\b(?:on-?site|field (?:work|service|operations|crew)|at (?:the )?customer(?:'s)? (?:home|site|location)|house calls?|mobile service|route|job ?site|deliver(?:y|ies)|landscaping|lawn care|plumbing|electrical|hvac|construction|cleaning service|pest control)\b/iu.test(
      text,
    );
  const physical =
    /\b(?:storefront|brick[- ]and[- ]mortar|physical (?:store|shop|location)|retail store|restaurant|caf[eé]|bakery|commercial kitchen|salon|clinic|warehouse|factory|farm|land|garage|workshop|gym|studio|office space|kitchen space)\b/iu.test(
      text,
    );
  const digital =
    /\b(?:purely digital|fully online|online only|remote|work from home|from home|no storefront|e-?commerce|online store|saas|software|app|digital platform|web-based)\b/iu.test(
      text,
    );
  // Software companies serve restaurants and shops without operating them.
  if (productType === "software_digital" && digital) return "purely_digital";
  if (field && !physical) return "field_operations";
  if (physical && digital) return "hybrid";
  if (physical) return "brick_and_mortar";
  if (digital || productType === "software_digital") return "purely_digital";
  if (productType === "local_service") return "brick_and_mortar";
  return "purely_digital";
}

function detectCustomer(text: string, productType: BusinessProductType): BusinessCustomer {
  if (
    /\b(?:b2g|government (?:agencies|clients|customers|contracts)|public sector|municipalit(?:y|ies)|federal agenc(?:y|ies)|state agenc(?:y|ies)|defense department|dod|public procurement)\b/iu.test(
      text,
    )
  ) {
    return "b2g";
  }
  if (
    /\b(?:b2b|business(?:es)? (?:clients|customers)|other businesses|companies|enterprise(?:s)?|firms|wholesale|vendors|organizations|organisations|teams|employers|agencies as clients)\b/iu.test(
      text,
    )
  ) {
    return "b2b";
  }
  if (
    /\b(?:students?|schools?|families|residents|neighbors|neighbours|community|communities|public|youth|seniors?|local families|underserved|patients?)\b/iu.test(
      text,
    )
  ) {
    return "community_public";
  }
  if (
    /\b(?:consumers?|shoppers|individuals|retail customers|homeowners?|customers|clients?|people|everyone)\b/iu.test(
      text,
    )
  ) {
    return "b2c";
  }
  if (
    productType === "software_digital" ||
    productType === "consulting_professional" ||
    productType === "manufacturing_hardware"
  ) {
    return "b2b";
  }
  return "b2c";
}

const CAPABILITY_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /\b(?:artificial intelligence|\bai\b|ai-powered|machine learning|llm|large language model)\b/iu,
    "artificial intelligence",
  ],
  [/\bsaas\b/iu, "SaaS"],
  [/\b(?:document|paperwork|grant) automation\b|\bdocument processing\b/iu, "document automation"],
  [
    /\b(?:workflow|process) automation\b|\bautomation tools?\b|\bautomat(?:e|es|ed|ing|ion)\b/iu,
    "workflow automation",
  ],
  [/\bsoftware development\b|\bbuild software\b|\bsoftware products?\b/iu, "software development"],
  [
    /\b(?:web|app|application|mobile app|platform) (?:development|building)\b/iu,
    "application development",
  ],
  [/\bcybersecurity\b|\binformation security\b/iu, "cybersecurity"],
  [/\bdata analytics\b|\bdata analysis\b|\bdata science\b/iu, "data analytics"],
  [/\bcloud\b|\bcloud infrastructure\b/iu, "cloud infrastructure"],
  [/\b(?:api|apis|integrations?)\b/iu, "API integration"],
  [/\be-?commerce\b|\bonline store\b|\bshopify\b|\betsy\b/iu, "e-commerce"],
  [/\b(?:retail|storefront|shop|boutique)\b/iu, "retail"],
  [/\b(?:bakery|baking|pastry|bread)\b/iu, "baking"],
  [/\b(?:restaurant|food service|kitchen|catering|food truck)\b/iu, "food service"],
  [/\b(?:auto repair|automotive|mechanic|diesel)\b/iu, "auto repair"],
  [/\b(?:landscap|lawn care|gardening)\b/iu, "landscaping"],
  [/\b(?:cleaning|janitorial)\b/iu, "cleaning"],
  [/\b(?:construction|contracting|plumbing|electrical|hvac|roofing)\b/iu, "construction or trades"],
  [/\b(?:consulting|advisory|coaching)\b/iu, "consulting"],
  [/\b(?:accounting|bookkeeping|tax preparation)\b/iu, "accounting"],
  [/\b(?:marketing|advertising|branding|social media)\b/iu, "marketing"],
  [/\b(?:design|graphic design|ux|ui design)\b/iu, "design"],
  [
    /\b(?:healthcare|health care|clinic|medical|dental|therapy|biomedical|clinical|biotech)\b/iu,
    "health care",
  ],
  [/\b(?:farm|farming|agriculture|ranch|livestock|crop)\b/iu, "agriculture"],
  [/\b(?:manufactur|fabrication|machining|factory|hardware)\b/iu, "manufacturing"],
  [/\b(?:logistics|trucking|delivery|freight|shipping)\b/iu, "logistics"],
  [/\b(?:training|tutoring|education|teaching)\b/iu, "education or training"],
  [/\b(?:photography|videography|video production|writing|editing)\b/iu, "creative services"],
];

function extractCapabilities(text: string): string[] {
  const found: string[] = [];
  for (const [pattern, label] of CAPABILITY_PATTERNS) {
    if (pattern.test(text) && !found.includes(label)) found.push(label);
  }
  return found.slice(0, 8);
}

const USE_PATTERNS: ReadonlyArray<readonly [RegExp, BusinessUseOfFunds]> = [
  [
    /\b(?:r&d|r & d|research(?: and development)?|develop(?:ment)?|prototype|mvp|innovation|product development|commercializ\w*|software development)\b/iu,
    "r_and_d",
  ],
  [
    /\b(?:equipment|machinery|tools?|oven|espresso machine|vehicle|van|fleet|furniture|fixtures|computers?|hardware|capital)\b/iu,
    "capital_equipment",
  ],
  [
    /\b(?:hire|hiring|payroll|employees?|staff|wages|salaries|team growth|recruit\w*|technical hiring|workforce)\b/iu,
    "hiring_payroll",
  ],
  [
    /\b(?:marketing|advertis\w*|sales|branding|customer acquisition|website|social media|promotion)\b/iu,
    "marketing_sales",
  ],
  [
    /\b(?:rent|lease|facilit(?:y|ies)|storefront|kitchen space|buildout|renovation|utilities|office space)\b/iu,
    "facilities_lease",
  ],
  [
    /\b(?:working capital|inventory|cash flow|operating expenses|bills|supplies|day-to-day|overhead)\b/iu,
    "working_capital",
  ],
];

function extractUses(text: string): BusinessUseOfFunds[] {
  const found: BusinessUseOfFunds[] = [];
  for (const [pattern, use] of USE_PATTERNS) {
    if (pattern.test(text) && !found.includes(use)) found.push(use);
  }
  return found;
}

function excludedTradesFor(
  productType: BusinessProductType,
  ownTrade: BusinessExcludedTrade | null,
): BusinessExcludedTrade[] {
  if (productType === "software_digital" || productType === "physical_product") {
    return [...ALL_EXCLUDED_TRADES];
  }
  if (productType === "agriculture_food") {
    return ALL_EXCLUDED_TRADES.filter(
      (trade) => trade !== "food_service_restaurant" && trade !== "agriculture_farming",
    );
  }
  if (ownTrade) {
    return ALL_EXCLUDED_TRADES.filter((trade) => trade !== ownTrade);
  }
  if (
    productType === "local_service" ||
    productType === "consulting_professional" ||
    productType === "other"
  ) {
    return [];
  }
  if (productType === "health_clinical") {
    return ALL_EXCLUDED_TRADES.filter((trade) => trade !== "clinical_medical_trials");
  }
  if (productType === "manufacturing_hardware") {
    return ALL_EXCLUDED_TRADES.filter((trade) => trade !== "automotive_diesel");
  }
  if (productType === "other") return [];
  return [...ALL_EXCLUDED_TRADES];
}

function productPhrase(
  productType: BusinessProductType,
  customer: BusinessCustomer,
  capabilities: readonly string[],
): string {
  const prefix =
    customer === "b2b"
      ? "B2B "
      : customer === "b2g"
        ? "government-facing "
        : customer === "community_public"
          ? "community-focused "
          : "";
  if (productType === "software_digital") {
    const parts: string[] = [];
    if (capabilities.includes("artificial intelligence")) parts.push("AI");
    parts.push("software");
    if (capabilities.includes("SaaS")) parts.push("SaaS");
    if (
      capabilities.includes("automation tools") ||
      capabilities.includes("workflow automation") ||
      capabilities.includes("document automation")
    ) {
      parts.push("and automation tools");
    }
    return `${prefix}${parts.join(" ").replace(" and automation tools", "")}${
      parts.includes("and automation tools") ? " and automation tools" : ""
    }`
      .replace(/\s+/gu, " ")
      .trim();
  }
  const base = PRODUCT_LABELS[productType];
  const focused = capabilities.slice(0, 2).filter((item) => !/^software$/iu.test(item));
  return `${prefix}${base}${focused.length ? ` (${focused.join(", ")})` : ""}`.trim();
}

function reflectionFor(profile: Omit<BusinessSemanticProfile, "reflectionSummary">): string {
  const product = productPhrase(
    profile.productType,
    profile.primaryCustomer,
    profile.coreCapabilities,
  );
  const uses = profile.intendedUseOfFunds
    .map((use) =>
      use === "r_and_d" && profile.productType === "software_digital"
        ? "software R&D"
        : USE_LABELS[use],
    )
    .map((label) =>
      label === "hiring and payroll" && profile.productType === "software_digital"
        ? "technical hiring"
        : label,
    );
  const useText = uses.length
    ? uses.length === 1
      ? uses[0]!
      : `${uses.slice(0, -1).join(", ")} and ${uses.at(-1)}`
    : "general business costs";
  const excluded = profile.excludedTrades.map((trade) => EXCLUDED_TRADE_LABELS[trade]);
  const exclusionText = excluded.length ? ` We will exclude ${excluded.join(", ")} programs.` : "";
  return `You build ${product}. You operate ${MODEL_LABELS[profile.operationalModel]} and serve ${CUSTOMER_LABELS[profile.primaryCustomer]}. You want funding for ${useText}.${exclusionText}`;
}

export type BusinessSemanticInput =
  | string
  | {
      story?: string | null | undefined;
      industry?: string | null | undefined;
      fundingPurpose?: string | null | undefined;
    };

function inputText(input: BusinessSemanticInput): string {
  if (typeof input === "string") return input;
  return [input.industry, input.story, input.fundingPurpose].filter(Boolean).join(". ");
}

/** Extract the typed profile from a founder's story or profile fields. */
export function extractBusinessSemanticProfile(
  input: BusinessSemanticInput,
): BusinessSemanticProfile {
  const text = inputText(input).replace(/\s+/gu, " ").trim();
  const productType = detectProductType(text);
  // A concrete trade only counts as the founder's own trade when the business is
  // not a software or physical-product company. "Software for restaurants" is a
  // software business, not a restaurant.
  const ownTrade =
    productType === "software_digital" || productType === "physical_product"
      ? null
      : detectedOwnTrade(text);
  const operationalModel = detectOperationalModel(text, productType);
  const primaryCustomer = detectCustomer(text, productType);
  const coreCapabilities = extractCapabilities(text);
  const intendedUseOfFunds = extractUses(text);
  const excludedTrades = excludedTradesFor(productType, ownTrade);
  const base = {
    productType,
    operationalModel,
    primaryCustomer,
    coreCapabilities,
    intendedUseOfFunds,
    excludedTrades,
  };
  return { ...base, reflectionSummary: reflectionFor(base) };
}

/** Convenience helper for profile rows and feed props. */
export function semanticProfileForBusiness(input: {
  businessStory?: string | null | undefined;
  industry?: string | null | undefined;
  fundingPurpose?: string | null | undefined;
}): BusinessSemanticProfile {
  return extractBusinessSemanticProfile({
    ...(input.businessStory ? { story: input.businessStory } : {}),
    ...(input.industry ? { industry: input.industry } : {}),
    ...(input.fundingPurpose ? { fundingPurpose: input.fundingPurpose } : {}),
  });
}

/** The negative trade gate. Returns the label to show, or null when it fits. */
export function semanticTradeDisqualification(
  profile: BusinessSemanticProfile,
  text: string,
): string | null {
  const haystack = String(text ?? "");
  if (!haystack.trim()) return null;
  const digitalSoftware =
    profile.productType === "software_digital" || profile.operationalModel === "purely_digital";
  // The physical-trade hard gate applies to digital software profiles. A food,
  // salon, or health business may still see programs that mention its own trade;
  // the software-only gate below keeps it out of R&D money that cannot fit.
  if (digitalSoftware) {
    for (const trade of profile.excludedTrades) {
      if (!TRADE_PATTERNS[trade].test(haystack)) continue;
      // A medical or clinical software company may apply to clinical research
      // calls. A general AI company still stays out of patient trials.
      if (
        trade === "clinical_medical_trials" &&
        profile.coreCapabilities.includes("health care") &&
        !profile.coreCapabilities.includes("artificial intelligence")
      ) {
        continue;
      }
      return "No-Go: Incompatible Trade (Requires physical trade infrastructure not matching your digital software profile)";
    }
  }
  // A food or local business must not be shown software-only R&D money just
  // because the notice says "small business".
  if (profile.productType !== "software_digital") {
    const softwareOnly =
      /\b(?:software (?:development|r&d)|software product|saas|artificial intelligence|machine learning|app development|developer tools?|algorithm development|open[- ]source software|cybersecurity research)\b/iu;
    if (softwareOnly.test(haystack)) {
      const ownWord =
        profile.productType === "agriculture_food"
          ? /\b(?:food|bakery|restaurant|kitchen|caf[eé]|catering|farm|agricultur\w*|crop|livestock)\b/iu
          : profile.productType === "health_clinical"
            ? /\b(?:health|clinic|medical|dental|patient|therapy)\b/iu
            : profile.productType === "manufacturing_hardware"
              ? /\b(?:manufactur\w*|factory|hardware|fabrication|machining)\b/iu
              : /\b(?:salon|cleaning|landscap\w*|construction|plumb\w*|electrical|hvac|auto repair|consulting|accounting)\b/iu;
      if (!ownWord.test(haystack)) {
        return `No-Go: Incompatible Trade (This is a software or research grant, not funding for ${PRODUCT_LABELS[profile.productType]})`;
      }
    }
  }
  return null;
}

/** True when the profile meets the trade gate for this program text. */
export function semanticTradeFits(profile: BusinessSemanticProfile, text: string): boolean {
  return semanticTradeDisqualification(profile, text) === null;
}

/** Plain-language list of the trades the profile will exclude. */
export function excludedTradeSummary(profile: BusinessSemanticProfile): string {
  if (!profile.excludedTrades.length) return "";
  return profile.excludedTrades.map((trade) => EXCLUDED_TRADE_LABELS[trade]).join(", ");
}

/** Strict 501(c)(3)-only rules do not allow a for-profit business. */
export function strictNonprofitRequirement(text: string): boolean {
  if (
    /\b(?:for[- ]?profit|small business(?:es)?|limited liability|sole proprietor|corporation)\b[^.]{0,80}\b(?:eligible|may apply|can apply|welcome|allowed|invited)\b/iu.test(
      text,
    )
  ) {
    return false;
  }
  return (
    /\b(?:must|shall|required to)\s+be\s+(?:a\s+)?(?:registered\s+)?(?:501\(c\)\(3\)|501\(c\)3|public charity|non-?profit)\b/iu.test(
      text,
    ) ||
    /\b(?:only|exclusively)\s+(?:501\(c\)\(3\)|501\(c\)3|public charities|non-?profit organizations|tax[- ]exempt organizations)\b/iu.test(
      text,
    ) ||
    /\b(?:501\(c\)\(3\)|501\(c\)3|public charity|non-?profit organizations?)\s+(?:only|applicants only)\b/iu.test(
      text,
    ) ||
    /\beligible applicants\s*[:-]\s*(?:only\s+)?(?:501\(c\)\(3\)|non-?profit|public charities|tax[- ]exempt)\b/iu.test(
      text,
    )
  );
}

export function isForProfitEntity(entityType: string | null | undefined): boolean {
  const value = String(entityType ?? "")
    .trim()
    .toLowerCase();
  if (!value) return false;
  if (/non-?profit|501|charit|foundation|public benefit/i.test(value)) return false;
  return /\b(?:for[- ]?profit|llc|sole\s+propriet(?:or|ors|orship)|corporation|partnership|s-?corp|c-?corp|limited liability|self-employed|independent contractor|dba)\b/i.test(
    value,
  );
}

export function entityRequirementDisqualification(
  entityType: string | null | undefined,
  text: string,
): string | null {
  if (!isForProfitEntity(entityType)) return null;
  if (!strictNonprofitRequirement(text)) return null;
  return "No-Go: This program requires a 501(c)(3) nonprofit or public charity. Your business is a for-profit.";
}

const PRE_LAUNCH_STAGE =
  /\b(?:idea|pre[- ]?launch|pre[- ]?revenue|not launched|new startup|just starting|under 1 year|less than 1 year|under one year|startup idea|concept)\b/iu;

/** Pre-launch businesses cannot meet audited-return or $100k-revenue rules. */
export function stageRequirementDisqualification(
  lifecycleStage: string | null | undefined,
  monthsInBusiness: number | null | undefined,
  text: string,
): string | null {
  const stage = String(lifecycleStage ?? "");
  const preLaunch =
    PRE_LAUNCH_STAGE.test(stage) ||
    (typeof monthsInBusiness === "number" && monthsInBusiness >= 0 && monthsInBusiness < 1);
  if (!preLaunch) return null;
  if (
    /\b(?:2|two)\+?\s+years?\s+(?:of\s+)?(?:audited\s+)?(?:corporate\s+)?(?:tax returns?|in business|of operation|operating history)\b/iu.test(
      text,
    )
  ) {
    return "No-Go: This program requires two years of business history. Your business is pre-launch.";
  }
  if (
    /\b(?:minimum|at least|over|more than)\s+\$?100,?000\b[^.]{0,50}\b(?:revenue|gross receipts|sales)\b/iu.test(
      text,
    ) ||
    /\$\s?100,?000\b[^.]{0,30}\b(?:annual revenue|trailing revenue|gross revenue|sales)\b/iu.test(
      text,
    ) ||
    /\b(?:annual revenue|trailing revenue|gross receipts|sales)\b[^.]{0,40}\$\s?100,?000\b/iu.test(
      text,
    )
  ) {
    return "No-Go: This program requires at least $100,000 in revenue. Your business is pre-launch.";
  }
  return null;
}

export type SemanticScoutTerms = {
  tier1: string[];
  tier2: string[];
  tier3: string[];
  all: string[];
};

/**
 * Translate a semantic profile into tiered search terms:
 * Tier 1 = core capabilities, Tier 2 = use of funds and growth terms,
 * Tier 3 = founder or community set-asides.
 */
export function semanticScoutTerms(
  profile: BusinessSemanticProfile,
  options: { demographics?: readonly string[] | null | undefined; rural?: boolean } = {},
): SemanticScoutTerms {
  const tier1: string[] = [];
  for (const capability of profile.coreCapabilities) {
    const clean = capability.trim().toLowerCase();
    if (clean && !tier1.includes(clean)) tier1.push(clean);
  }
  if (!tier1.length) {
    const fallback: Record<BusinessProductType, string[]> = {
      software_digital: ["software", "artificial intelligence", "saas"],
      physical_product: ["physical product", "ecommerce", "retail"],
      local_service: ["local service", "small business"],
      consulting_professional: ["consulting", "professional services"],
      manufacturing_hardware: ["manufacturing", "hardware"],
      agriculture_food: ["food business", "agriculture"],
      health_clinical: ["health care", "clinic"],
      other: ["small business"],
    };
    tier1.push(...fallback[profile.productType]);
  }
  if (profile.productType === "software_digital") {
    for (const term of ["sbir", "sttr", "commercialization", "innovation"]) {
      if (!tier1.includes(term)) tier1.push(term);
    }
  }
  const tier2: string[] = [];
  const useTerms: Record<BusinessUseOfFunds, string[]> = {
    r_and_d: ["research and development", "commercialization"],
    capital_equipment: ["equipment", "machinery", "tools"],
    hiring_payroll: ["workforce", "job training", "hiring"],
    marketing_sales: ["marketing", "sales growth"],
    facilities_lease: ["facilities", "lease improvement"],
    working_capital: ["working capital", "small business growth"],
  };
  for (const use of profile.intendedUseOfFunds) {
    for (const term of useTerms[use]) if (!tier2.includes(term)) tier2.push(term);
  }
  for (const term of ["small business growth", "working capital"]) {
    if (!tier2.includes(term) && tier2.length < 8) tier2.push(term);
  }
  const tier3: string[] = [];
  const tags = (options.demographics ?? []).map((tag) => String(tag).toLowerCase());
  const setAsidePatterns: Array<[RegExp, string]> = [
    [/women|woman|female|wosb/, "women owned small business"],
    [/veteran/, "veteran owned small business"],
    [
      /minority|black|african|hispanic|latino|asian|indigenous|pacific|mena/,
      "minority owned small business",
    ],
    [/lgbtq/, "LGBTQ owned small business"],
    [/disability|disabled/, "disability owned small business"],
    [/immigrant|refugee/, "immigrant owned small business"],
    [/rural/, "rural small business"],
    [/hubzone|low income/, "hubzone small business"],
  ];
  for (const tag of tags) {
    for (const [pattern, phrase] of setAsidePatterns) {
      if (pattern.test(tag) && !tier3.includes(phrase)) tier3.push(phrase);
    }
  }
  if (options.rural && !tier3.includes("rural small business")) tier3.push("rural small business");
  if (profile.productType === "software_digital" && !tier3.includes("technology small business")) {
    tier3.push("technology small business");
  }
  return { tier1, tier2, tier3, all: [...new Set([...tier1, ...tier2, ...tier3])] };
}
