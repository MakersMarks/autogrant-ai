import { sectorName } from "@/lib/grants";

/**
 * Some programs are only for one kind of work. A general software profile must
 * not be matched to a DoD submarine topic, an NIH clinical trial, a farm grant or
 * a school-teacher externship just because the notice is "open to small
 * businesses". This gate uses the sector and industry the founder already gave
 * us; it adds no intake boxes or feed toggles.
 */
export type ProgramDomain =
  | "defense"
  | "health"
  | "agriculture"
  | "education"
  | "international"
  | "construction"
  | "hospitality"
  | "waste"
  | "energy"
  | "fisheries"
  | "social_services";

export type ProgramDomainText = {
  title: string;
  funderName?: string | null | undefined;
  agency?: string | null | undefined;
  categories?: readonly string[] | null | undefined;
  summaryText?: string | null | undefined;
};

export type ProgramDomainProfile = {
  sectorCode: string;
  industry: string;
  problemStatement?: string | undefined;
  solutionArchitecture?: string | undefined;
};

const DEFENSE_FUNDER =
  /\b(?:department of defense|department of the navy|department of the air force|department of the army|dept\.?\s+of\s+the\s+(?:navy|air\s+force|army)|united states\s+(?:navy|army|air force|space force|marine corps)|u\.?\s*s\.?\s+(?:navy|army|air force|space force|marine corps)|dod|department of war|darpa|afwerx|afrl|navsea|navair|naval research|office of naval research|army research|air force research|materiel command|missile defense agency|defense advanced research projects agency)\b/iu;
const DEFENSE_TOPIC =
  /\b(?:anti[- ]?submarine|submarine warfare|subsea warfare|undersea warfare|collapsible drones?|unmanned (?:air|sea|underwater) (?:systems?|vehicles?|drones?)|mobile sea[- ]based launch|sea[- ]based launch|b-?52|bomber|missile guidance|missiles?|weapons?|munitions?|ballistic|hypersonic|radar|electronic warfare|cyber warfare|lethal|torpedo|sonar|naval fleet|fleet warfare|battlefield|national security|defense research|defense technology|military (?:research|technology|hardware|systems?|operations?|contracts?|solicitations?|topics?))\b/iu;

const FEDERAL_HEALTH_FUNDER =
  /\b(?:national institutes? of health|nih|hhs|health and human services|centers? for disease control|food and drug administration|fda|health resources and services|hrsa|substance abuse and mental health|samhsa|centers? for medicare|medicaid|national cancer institute|nci|ninds|nhlbi|niddk)\b/iu;
const STATE_HEALTH_FUNDER =
  /\b(?:state\s+)?(?:department|dept\.?)\s+of\s+(?:public\s+)?health\b/iu;
const HEALTH_TOPIC =
  /\b(?:clinical trials?|medical research|biomedic\w*|biotech\w*|biomanufactur\w*|pharmaceutic\w*|pharmac(?:y|ies|ist\w*)|prescription drugs?|therap\w*|diagnos\w*|vaccines?|oncology|cancers?|hiv(?:\s*(?:\/|and)\s*aids)?|alzheimer'?s?|dementia|neuroscience|brain initiative|genom\w*|patients?|hospitals?|diseases?|drug discovery|medical devices?|health benefits management|medical scientists?|physicians?|nurs\w*|dental|dentist\w*|behavioral health|mental health|substance use|public health|telehealth|healthcare|health care|medical|medicare|medicaid|long covid|post[- ]covid|healthy child(?:ren|hood)?|child development|early childhood development)\b/iu;

const AGRICULTURE_TOPIC =
  /\b(?:farms?|farmers?|farming|ranch(?:es?|ing)?|agricultur\w*|agri[- ]?business\w*|agribusiness\w*|crops?|livestock|dairy|orchards?|vineyards?|greenhouse\s+(?:farms?|growers?|nursery|production)|aquaculture|forestry|food processing|food production|food manufactur\w*|food systems?|food (?:and|&) beverage|agricultural commodities?|agricultural producers?|growing (?:crops|food)|specialty crops?)\b/iu;
const AGRICULTURE_FUNDER =
  /\b(?:usda|u\.?\s*s\.?\s+department of agriculture|department of agriculture|agriculture and (?:land stewardship|markets|consumer services|forestry))\b/iu;
const AGRICULTURE_FUNDER_TOPIC =
  /\b(?:value[- ]added|grown\s*(?:&|and)\s*certified|harvest|farms?|food|agricultur\w*|crops?|livestock|dairy)\b/iu;

const EDUCATION_TOPIC =
  /\b(?:teachers?|educators?|teaching|school districts?|(?:public|private|charter|elementary|middle|high|rural|urban)\s+schools?|classrooms?|curricul(?:um|a)|k[-–]?12|students?|early childhood|child ?care|daycare|preschool|career academ(?:y|ies)|work[- ]based learning|cte)\b/iu;
const EDUCATION_FUNDER =
  /\b(?:department of education|board of education|office of education|education (?:foundation|department|agency))\b|(?:^|\s)education(?:\s|$)/iu;
const EDUCATION_FUNDER_TOPIC =
  /\b(?:teachers?|educators?|teaching|schools?|classrooms?|curricul\w*|k[-–]?12|students?|early childhood|child ?care|daycare|preschool|career academ(?:y|ies)|work[- ]based learning|computer science|cte|externships?|residenc(?:y|ies))\b/iu;

const INTERNATIONAL_TOPIC =
  /\bWIDU\b|\bMENA\b|\bMiddle East(?:ern)?\s+(?:region|countries|Gulf)\b|\bNorth Africa\b|\bSub-Saharan Africa\b|\bAfrica\b|\b(?:Ghana|Cameroon|Kenya|Togo|Nigeria|Rwanda|Uganda|Tanzania|Zambia|Malawi|Ethiopia|Senegal|South Africa|Egypt|Morocco|Tunisia|Algeria|Lebanon|Iraq|Syria|Yemen|Colombo|Sri Lanka|Pakistan|Bangladesh|Nepal|Vietnam|Philippines|Indonesia|Thailand|Malaysia|Brazil|Colombia|Peru|Argentina|Haiti|Jamaica|Ukraine|Europe|European Union|Latin America|South America|Central America|South Asia|Southeast Asia|Central Asia|Asia[- ]Pacific|Pacific (?:Islands?|region)|Caribbean (?:region|countries|islands))\b/iu;
const INTERNATIONAL_SUMMARY =
  /\b(?:Pacific (?:Islands?|region)|across (?:the )?Pacific|participating African countries|in Africa|MENA (?:region|countries))\b/iu;
const INTERNATIONAL_FUNDER =
  /\b(?:bureau of (?:african|near eastern|south and central asian|european and eurasian|western hemisphere) affairs|inter[- ]american foundation|widu)\b/iu;

const CONSTRUCTION_TOPIC =
  /\b(?:construction|(?:construction|general|building) contractors?|building trades|skilled trades|highway|roadway|turnpike|remodeling|building remediation|brownfields?|plumbing|electrical|roofing|carpentry|hvac|(?:road|bridge)\s+(?:construction|repair|improvement|replacement|rehabilitation|project|safety))\b/iu;
const CONSTRUCTION_PROFILE =
  /\b(?:construction|contractors?|builder|building trades|trades|plumbing|electrical|roofing|carpentry|hvac|renovation|rehabilitation|remediation|architect\w*|engineering|infrastructure|highway|road|bridge)\b/iu;

const HOSPITALITY_TOPIC =
  /\b(?:restaurants?|(?:wine|cocktail|sports|beer|neighborhood) bars?|bar and grill|cafes?|catering|food service|hospitality|hotels?|motels?|tourism|resorts?|brewer(?:y|ies)|food trucks?|dining)\b/iu;
const HOSPITALITY_PROFILE =
  /\b(?:restaurant|food service|catering|hospitality|hotel|motel|tourism|cafe|bakery|bar|food truck|brewery|dining)\b/iu;

const WASTE_TOPIC =
  /\b(?:waste management|waste services|solid waste|waste collection|recycling|landfill|compost\w*|sanitation|wastewater)\b/iu;
const WASTE_PROFILE =
  /\b(?:waste|recycl\w*|sanitation|landfill|compost\w*|water treatment|utilit\w*)\b/iu;

const ENERGY_TOPIC =
  /\b(?:nuclear(?:\s+energy)?|clean energy|renewable energy|solar|wind (?:power|energy)|energy (?:efficiency|storage|density|technology|infrastructure|systems?|production)|building energy|weatherization|electrification|batter(?:y|ies)|(?:power )?grid|geothermal|fuels?)\b/iu;
const ENERGY_PROFILE =
  /\b(?:energy|solar|renewable|utilit\w*|electric\w*|nuclear|grid|batter(?:y|ies)|clean\s*tech|climate\s*tech|weatherization|fuel)\b/iu;

const FISHERIES_TOPIC =
  /\b(?:bycatch|fisher(?:y|ies)|fishing|marine fisheries|commercial fishing|aquaculture|mariculture|seafood|marine\s+(?:education|science|biology|wildlife|mammals?|animals?|species|conservation|resources|research|habitat|debris|operations|professions|turtles?)|wildlife|species conservation)\b/iu;
const FISHERIES_PROFILE = /\b(?:fisher\w*|fishing|aquaculture|seafood|marine|boat|charter)\b/iu;

const SOCIAL_SERVICES_TOPIC =
  /\b(?:unaccompanied (?:alien )?children|refugee resettlement|office of refugee resettlement|foster care|child welfare|home study|post-release services|residential services|social services|homeless services|disability services)\b/iu;
const SOCIAL_SERVICES_PROFILE =
  /\b(?:social services?|social work|child welfare|foster|refugee|resettlement|human services?|homeless|disability services?|nonprofit|non-profit)\b/iu;

const DEFENSE_PROFILE =
  /\b(?:defen[cs]e|aerospace|aviation|avionics|military|national security|homeland security|cyber ?security|information security|security clearance|space force|navy|naval|army|air force|darpa|weapons?|defense tech|dual[- ]use|missiles?|drones?|unmanned|radar)\b/iu;
const HEALTH_PROFILE =
  /\b(?:health(?:care)?|medical|medicin\w*|biomed\w*|biotech\w*|biomanufactur\w*|clinical|pharma\w*|therap\w*|diagnos\w*|nurs\w*|dent(?:al|ist\w*)|mental health|behavioral health|patients?|hospitals?|clinics?|life sciences?|genom\w*|telehealth|medtech|healthtech)\b/iu;
const AGRICULTURE_PROFILE =
  /\b(?:farms?|farmers?|farming|ranch(?:es?|ing)?|agricultur\w*|agri[- ]?business\w*|agribusiness\w*|agri[- ]?food|ag(?:ri)?tech|ag[- ]?tech|crops?|livestock|dairy|orchards?|vineyards?|aquaculture|food processing|food production|food manufacturing|food systems?|food (?:and|&) beverage|farm-to-table)\b/iu;
const EDUCATION_PROFILE =
  /\b(?:educat\w*|teachers?|teaching|schools?|tutors?|tutoring|curricul\w*|k[-–]?12|colleges?|universit(?:y|ies)|students?|academic|edtech|child ?care|daycare|preschool|early childhood)\b/iu;

/** Every hard domain that owns this opportunity. A program can be both
 * defense and health, such as a DoD medical research topic. */
export function detectProgramDomains(input: ProgramDomainText): ProgramDomain[] {
  const title = input.title;
  const funderAndAgency = `${input.funderName ?? ""} ${input.agency ?? ""}`;
  const categories = (input.categories ?? []).join(" ");
  const summary = input.summaryText ?? "";
  const domains: ProgramDomain[] = [];
  if (
    DEFENSE_FUNDER.test(funderAndAgency) ||
    DEFENSE_TOPIC.test(title) ||
    DEFENSE_TOPIC.test(categories)
  ) {
    domains.push("defense");
  }
  if (
    HEALTH_TOPIC.test(title) ||
    HEALTH_TOPIC.test(categories) ||
    FEDERAL_HEALTH_FUNDER.test(funderAndAgency) ||
    (STATE_HEALTH_FUNDER.test(funderAndAgency) && HEALTH_TOPIC.test(summary))
  ) {
    domains.push("health");
  }
  if (
    AGRICULTURE_TOPIC.test(title) ||
    AGRICULTURE_TOPIC.test(categories) ||
    (AGRICULTURE_FUNDER.test(funderAndAgency) && AGRICULTURE_FUNDER_TOPIC.test(title))
  ) {
    domains.push("agriculture");
  }
  if (
    EDUCATION_TOPIC.test(title) ||
    EDUCATION_TOPIC.test(categories) ||
    (EDUCATION_FUNDER.test(funderAndAgency) && EDUCATION_FUNDER_TOPIC.test(title))
  ) {
    domains.push("education");
  }
  if (
    INTERNATIONAL_TOPIC.test(`${title} ${funderAndAgency}`) ||
    INTERNATIONAL_SUMMARY.test(summary) ||
    INTERNATIONAL_FUNDER.test(funderAndAgency)
  ) {
    domains.push("international");
  }
  if (CONSTRUCTION_TOPIC.test(title) || CONSTRUCTION_TOPIC.test(categories)) {
    domains.push("construction");
  }
  if (HOSPITALITY_TOPIC.test(title) || HOSPITALITY_TOPIC.test(categories)) {
    domains.push("hospitality");
  }
  if (WASTE_TOPIC.test(title) || WASTE_TOPIC.test(categories)) {
    domains.push("waste");
  }
  if (ENERGY_TOPIC.test(title) || /\benergy\b/iu.test(categories)) {
    domains.push("energy");
  }
  if (
    FISHERIES_TOPIC.test(title) ||
    FISHERIES_TOPIC.test(categories) ||
    FISHERIES_TOPIC.test(summary)
  ) {
    domains.push("fisheries");
  }
  if (SOCIAL_SERVICES_TOPIC.test(title) || SOCIAL_SERVICES_TOPIC.test(categories)) {
    domains.push("social_services");
  }
  return domains;
}

/** First hard domain, kept for callers that only need one label. */
export function detectProgramDomain(input: ProgramDomainText): ProgramDomain | null {
  return detectProgramDomains(input)[0] ?? null;
}

function profileDomainText(profile: ProgramDomainProfile): string {
  return [
    profile.industry,
    profile.sectorCode,
    sectorName(profile.sectorCode),
    profile.problemStatement,
    profile.solutionArchitecture,
  ]
    .filter(Boolean)
    .join(" ");
}

/** True when the founder's own sector or industry names the program's domain. */
export function profileMatchesProgramDomain(
  domain: ProgramDomain,
  profile: ProgramDomainProfile,
  countryCode = "",
): boolean {
  const text = profileDomainText(profile);
  switch (domain) {
    case "defense":
      return DEFENSE_PROFILE.test(text);
    case "health":
      return HEALTH_PROFILE.test(text);
    case "agriculture":
      return AGRICULTURE_PROFILE.test(text);
    case "education":
      return EDUCATION_PROFILE.test(text);
    case "international":
      // WIDU and similar programs serve founders and enterprises outside the
      // U.S. The app's founders are U.S.-based unless their location says else.
      return countryCode !== "" && countryCode !== "US";
    case "construction":
      return CONSTRUCTION_PROFILE.test(text);
    case "hospitality":
      return HOSPITALITY_PROFILE.test(text);
    case "waste":
      return WASTE_PROFILE.test(text);
    case "energy":
      return ENERGY_PROFILE.test(text);
    case "fisheries":
      return FISHERIES_PROFILE.test(text);
    case "social_services":
      return SOCIAL_SERVICES_PROFILE.test(text);
  }
}

/** Plain-language reason shown when the hard domain gate removes a listing. */
export function domainMismatchReason(domain: ProgramDomain): string {
  switch (domain) {
    case "defense":
      return "This program is for defense, aerospace or national-security work. The profile sector and industry do not name that field.";
    case "health":
      return "This program is for health, medical or biomedical work. The profile sector and industry do not name that field.";
    case "agriculture":
      return "This program is for farming, agriculture or food production. The profile sector and industry do not name that field.";
    case "education":
      return "This program is for schools, teachers or education work. The profile sector and industry do not name that field.";
    case "international":
      return "This program serves founders and enterprises outside the United States. The profile location is in the United States.";
    case "construction":
      return "This program is for construction or building trades work. The profile sector and industry do not name that field.";
    case "hospitality":
      return "This program is for restaurants, hotels or tourism work. The profile sector and industry do not name that field.";
    case "waste":
      return "This program is for waste management or sanitation work. The profile sector and industry do not name that field.";
    case "energy":
      return "This program is for energy or utilities work. The profile sector and industry do not name that field.";
    case "fisheries":
      return "This program is for fisheries or marine work. The profile sector and industry do not name that field.";
    case "social_services":
      return "This program is for social services, child welfare or refugee services. The profile sector and industry do not name that field.";
  }
}
