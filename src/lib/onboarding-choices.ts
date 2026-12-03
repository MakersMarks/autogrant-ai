import { OFFICIAL_SECTORS } from "@/lib/grants";
import { LEGAL_ENTITY_OPTIONS } from "@/lib/legal-entity";

/** One answer choice: the stored value, the label, and plain-language help. */
export type Choice = {
  value: string;
  label: string;
  help: string;
};

export const US_STATE_OPTIONS = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
  ["DC", "District of Columbia"],
  ["PR", "Puerto Rico"],
  ["GU", "Guam"],
  ["AS", "American Samoa"],
  ["MP", "Northern Mariana Islands"],
  ["VI", "U.S. Virgin Islands"],
] as const;

export const DEMOGRAPHIC_CHOICES: readonly Choice[] = [
  {
    value: "Woman-Owned",
    label: "Woman-Owned",
    help: "At least 51% of the business is owned by one or more women. Selecting it here is self-reported; some funders later ask for certification.",
  },
  {
    value: "Black/African Diaspora",
    label: "Black/African Diaspora",
    help: "The business is majority-owned by a person of Black or African descent.",
  },
  {
    value: "Hispanic/Latino",
    label: "Hispanic/Latino",
    help: "The business is majority-owned by a person of Hispanic, Latino or Spanish origin.",
  },
  {
    value: "Native American",
    label: "Native American",
    help: "Owned by a Native American, Alaska Native, Native Hawaiian or Pacific Islander person, or by a tribal enterprise.",
  },
  {
    value: "Veteran / Disabled Veteran",
    label: "Veteran / Disabled Veteran",
    help: "Owned by a veteran, including a service-disabled veteran.",
  },
  {
    value: "First-Gen American",
    label: "First-Gen American",
    help: "You are the first in your family born in the U.S., or you immigrated here yourself.",
  },
];

export const GEOGRAPHY_CHOICES: readonly Choice[] = [
  {
    value: "Rural County (<50k pop)",
    label: "Rural area or small town",
    help: "A county with fewer than 50,000 people — open country or a small town, not a city. If you are not sure, pick this only when your town is clearly small.",
  },
  {
    value: "SBA HUBZone",
    label: "SBA HUBZone",
    help: "A historically underutilized business zone. The SBA's HUBZone map shows whether your business address is inside one.",
  },
  {
    value: "Federal Opportunity Zone",
    label: "Federal Opportunity Zone",
    help: "A low-income census tract that federal tax rules encourage investors to fund. Your address either is or is not in one.",
  },
  {
    value: "Appalachian/Delta Region",
    label: "Appalachian or Delta region",
    help: "Counties in the Appalachian or Mississippi Delta regions, which many funders target specifically.",
  },
  {
    value: "State of Headquarters",
    label: "Headquartered in my state",
    help: "Your business is registered and based in the state you entered above, so you can apply as an in-state business.",
  },
];

const ENTITY_HELP: Record<(typeof LEGAL_ENTITY_OPTIONS)[number], string> = {
  "Not registered yet":
    "You are testing the idea or selling informally, without an LLC, corporation or nonprofit.",
  "LLC / Corp registered": "The business is a registered LLC or corporation with the state.",
  "Sole Proprietor / Creator":
    "You work for yourself and report the income on your personal taxes, with no separate company.",
  "501(c)(3) Nonprofit": "A tax-exempt charity the IRS has recognized under section 501(c)(3).",
  "Fiscal Sponsorship": "Another nonprofit receives and manages grants on your project's behalf.",
  "Faith-Based Church":
    "A church or religious organization, which some funders treat as its own category.",
};

/** The legal entity catalog comes from the normalizer so both stay one list. */
export const ENTITY_CHOICES: readonly Choice[] = LEGAL_ENTITY_OPTIONS.map((value) => ({
  value,
  label: value,
  help: ENTITY_HELP[value],
}));

export const STAGE_CHOICES: readonly Choice[] = [
  {
    value: "Idea / Pre-Launch",
    label: "Idea / Pre-Launch",
    help: "Nothing is built or sold yet; you are still testing the idea.",
  },
  {
    value: "New Startup / Creator (Under 1 Year)",
    label: "New Startup / Creator (Under 1 Year)",
    help: "You have started selling or operating within the last 12 months.",
  },
  {
    value: "Established Business (1+ Years)",
    label: "Established Business (1+ Years)",
    help: "The business has been operating for a year or more.",
  },
];

export const CAPITAL_CHOICES: readonly Choice[] = [
  {
    value: "Equipment & Machinery",
    label: "Equipment & Machinery",
    help: "Buying or repairing tools, machines, vehicles or other durable equipment.",
  },
  {
    value: "Working Capital & Payroll",
    label: "Working Capital & Payroll",
    help: "Day-to-day costs: wages, rent, inventory, utilities and bills.",
  },
  {
    value: "Real Estate / Rent",
    label: "Real Estate / Rent",
    help: "Buying, building out or leasing space.",
  },
  {
    value: "R&D / Prototype",
    label: "R&D / Prototype",
    help: "Testing, designing or building a new product or service.",
  },
  {
    value: "Community Program",
    label: "Community Program",
    help: "A program or service delivered to a community rather than a product.",
  },
];

export const UNIQUE_CHOICES: readonly Choice[] = [
  {
    value: "Neurodivergent/Disabled Founder",
    label: "Neurodivergent/Disabled Founder",
    help: "The founder is neurodivergent or has a disability. Some programs set aside funding for this.",
  },
  {
    value: "University Tech Spinout",
    label: "University Tech Spinout",
    help: "The technology was developed at a university and licensed to your company.",
  },
  {
    value: "Patent Pending",
    label: "Patent Pending",
    help: "You have filed a patent application that has not been granted yet.",
  },
  {
    value: "Former Incarcerated Entrepreneur",
    label: "Former Incarcerated Entrepreneur",
    help: "The founder has a past incarceration. Some programs specifically fund returning entrepreneurs.",
  },
];

const SECTOR_HELP: Record<(typeof OFFICIAL_SECTORS)[number]["code"], string> = {
  BC: "General business funding: operations, equipment, hiring and expansion.",
  ST: "Science and technology research, including the federal SBIR/STTR programs.",
  AG: "Farming, food production, processing and agricultural innovation.",
  HL: "Health, medical and biomedical research and services.",
  CD: "Community facilities, regional development and public-benefit projects.",
};

export const SECTOR_CHOICES: readonly Choice[] = OFFICIAL_SECTORS.map((sector) => ({
  value: sector.code,
  label: sector.name,
  help: SECTOR_HELP[sector.code],
}));

/**
 * Tags saved by older builds, or by the free-text field, that mean the same as
 * a catalog choice. Selecting a choice replaces its aliases and deselecting
 * removes them, so a profile never carries both spellings.
 */
const CHOICE_ALIASES: Record<string, readonly string[]> = {
  "Woman-Owned": ["Women-Owned"],
  "Veteran / Disabled Veteran": ["Veteran-Owned"],
  "SBA HUBZone": ["HubZone / Low-Income Area"],
};

function choiceAliases(value: string): readonly string[] {
  return CHOICE_ALIASES[value] ?? [];
}

/** True when the choice, or an equivalent saved tag, is already selected. */
export function isChoiceTagged(tags: readonly string[], value: string): boolean {
  return tags.includes(value) || choiceAliases(value).some((alias) => tags.includes(alias));
}

/**
 * Add or remove a choice, taking any equivalent legacy tag with it. Other tags
 * on the profile are preserved in their original order.
 */
export function toggleChoiceTag(tags: readonly string[], value: string): string[] {
  const selected = isChoiceTagged(tags, value);
  const removed = new Set(selected ? [value, ...choiceAliases(value)] : choiceAliases(value));
  const kept = tags.filter((tag) => !removed.has(tag));
  return Array.from(new Set(selected ? kept : [...kept, value]));
}

/**
 * Lifecycle options for a select, keeping a value saved by an older build (the
 * intake studio once offered its own wording) so opening the form cannot
 * silently change or drop the applicant's answer.
 */
export function lifecycleStageOptions(current: string): string[] {
  const values: string[] = STAGE_CHOICES.map((choice) => choice.value);
  const saved = current.trim();
  if (saved && !values.includes(saved)) values.unshift(saved);
  return values;
}
