import { sectorName } from "@/lib/grants";

/**
 * Some programs are only for one kind of work. A general software profile must
 * not be matched to a DoD submarine topic, an NIH clinical trial, a farm grant or
 * a school-teacher externship just because the notice is "open to small
 * businesses". This gate uses the sector and industry the founder already gave
 * us; it adds no intake boxes or feed toggles.
 */
export type ProgramDomain = "defense" | "health" | "agriculture" | "education" | "international";

export type ProgramDomainText = {
  title: string;
  funderName?: string | null | undefined;
  agency?: string | null | undefined;
  categories?: readonly string[] | null | undefined;
};

export type ProgramDomainProfile = {
  sectorCode: string;
  industry: string;
  problemStatement?: string | undefined;
  solutionArchitecture?: string | undefined;
};

const DEFENSE_FUNDER =
  /\b(?:department of defense|department of the navy|department of the air force|department of the army|united states\s+(?:navy|army|air force|space force|marine corps)|u\.?\s*s\.?\s+(?:navy|army|air force|space force|marine corps)|dod|department of war|darpa|afwerx|afrl|navsea|navair|naval research|office of naval research|army research|air force research|missile defense agency|defense advanced research projects agency)\b/iu;
const DEFENSE_TOPIC =
  /\b(?:anti[- ]?submarine|submarine warfare|subsea warfare|undersea warfare|collapsible drones?|unmanned (?:air|sea|underwater) (?:systems?|vehicles?|drones?)|mobile sea[- ]based launch|sea[- ]based launch|b-?52|bomber|missile guidance|missiles?|weapons?|munitions?|ballistic|hypersonic|radar|electronic warfare|cyber warfare|lethal|torpedo|sonar|naval fleet|fleet warfare|battlefield|national security|defense research|defense technology|military (?:research|technology|hardware|systems?|operations?|contracts?|solicitations?|topics?))\b/iu;

const HEALTH_FUNDER =
  /\b(?:national institutes? of health|nih|hhs|health and human services|centers? for disease control|food and drug administration|fda|health resources and services|hrsa|substance abuse and mental health|samhsa|centers? for medicare|medicaid|national cancer institute|nci|ninds|nhlbi|niddk)\b/iu;
const HEALTH_TOPIC =
  /\b(?:clinical trials?|medical research|biomedic\w*|biotech\w*|biomanufactur\w*|pharmaceutic\w*|pharmac(?:y|ies|ist\w*)|prescription drugs?|therap\w*|diagnos\w*|vaccines?|oncology|cancers?|hiv(?:\s*(?:\/|and)\s*aids)?|alzheimer'?s?|dementia|neuroscience|brain initiative|genom\w*|patients?|hospitals?|diseases?|drug discovery|medical devices?|health benefits management|medical scientists?|physicians?|nurs\w*|dental|dentist\w*|behavioral health|mental health|substance use|public health|telehealth|healthcare|health care|medical|medicare|medicaid)\b/iu;

const AGRICULTURE_TOPIC =
  /\b(?:farms?|farmers?|farming|ranch(?:es?|ing)?|agricultur\w*|agri[- ]?business\w*|agribusiness\w*|crops?|livestock|dairy|orchards?|vineyards?|greenhouse\s+(?:farms?|growers?|nursery|production)|aquaculture|forestry|food processing|food production|agricultural commodities?|agricultural producers?|growing (?:crops|food)|specialty crops?)\b/iu;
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
  /\bWIDU\b|\bafrican diaspora\b[^.]{0,120}\b(?:europe|ghana|cameroon|kenya|togo)\b|\b(?:ghana|cameroon|kenya|togo)\b[^.]{0,90}\b(?:small\s+)?enterprises?\b/iu;

const DEFENSE_PROFILE =
  /\b(?:defen[cs]e|aerospace|aviation|avionics|military|national security|homeland security|cyber ?security|information security|security clearance|space force|navy|naval|army|air force|darpa|weapons?|defense tech|dual[- ]use|missiles?|drones?|unmanned|radar)\b/iu;
const HEALTH_PROFILE =
  /\b(?:health(?:care)?|medical|medicin\w*|biomed\w*|biotech\w*|biomanufactur\w*|clinical|pharma\w*|therap\w*|diagnos\w*|nurs\w*|dent(?:al|ist\w*)|mental health|behavioral health|patients?|hospitals?|clinics?|life sciences?|genom\w*|telehealth|medtech|healthtech)\b/iu;
const AGRICULTURE_PROFILE =
  /\b(?:farms?|farmers?|farming|ranch(?:es?|ing)?|agricultur\w*|agri[- ]?business\w*|agribusiness\w*|agri[- ]?food|ag(?:ri)?tech|ag[- ]?tech|crops?|livestock|dairy|orchards?|vineyards?|aquaculture|food processing|food production|food manufacturing|farm-to-table)\b/iu;
const EDUCATION_PROFILE =
  /\b(?:educat\w*|teachers?|teaching|schools?|tutors?|tutoring|curricul\w*|k[-–]?12|colleges?|universit(?:y|ies)|students?|academic|edtech|child ?care|daycare|preschool|early childhood)\b/iu;

/** Every hard domain that owns this opportunity. A program can be both
 * defense and health, such as a DoD medical research topic. */
export function detectProgramDomains(input: ProgramDomainText): ProgramDomain[] {
  const title = input.title;
  const funderAndAgency = `${input.funderName ?? ""} ${input.agency ?? ""}`;
  const categories = (input.categories ?? []).join(" ");
  const domains: ProgramDomain[] = [];
  if (
    DEFENSE_FUNDER.test(funderAndAgency) ||
    DEFENSE_TOPIC.test(title) ||
    DEFENSE_TOPIC.test(categories)
  ) {
    domains.push("defense");
  }
  if (
    HEALTH_FUNDER.test(funderAndAgency) ||
    HEALTH_TOPIC.test(title) ||
    HEALTH_TOPIC.test(categories)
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
  if (INTERNATIONAL_TOPIC.test(title)) domains.push("international");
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
  }
}
