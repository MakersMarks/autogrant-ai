/**
 * The Smart Match question bank.
 *
 * The quiz asks the facts that decide a match, and nothing else. The research
 * on eligibility screeners (GOV.UK form guidance, SBA's "Should I apply?", the
 * UK childcare checker) is consistent: ask the hard gates first, one topic per
 * screen, branch on the answers, and keep the flow short.
 *
 * So: three questions about the business, one about what the money pays for,
 * one about federal willingness, two about the trade, one about place, and two
 * about the majority owner. Ownership is asked once — asking "are you 51%
 * Black?", then "51% Hispanic?" and so on is the same fact asked six times.
 *
 * Deeper questions are keyed by the tag an answer sets, so a path opens only
 * when it can actually change the matches.
 */
import { SAM_REGISTRATION_UI_VISIBLE } from "@/lib/grants/sam-registration";

export type YesNoOption = {
  value: string;
  label: string;
  /** Matching tags this choice implies (see canonicalDemographicTag). */
  tags?: readonly string[];
};

export type YesNoQuestion = {
  id: string;
  tag: string;
  category: string;
  question: string;
  helper: string;
  parentTag?: string;
  /** A question this tag makes pointless for the picked trade; see skippedIndustryQuestions. */
  skippedForTrade?: boolean;
  satisfiedByDocument?: readonly string[];
  /** Present on a choice question; the same question is not asked twice. */
  options?: YesNoOption[];
  /** Present on a multi-choice question: how many answers are accepted. */
  maxSelections?: number;
  /** Tags that make this question irrelevant to the business, so it is skipped. */
  skipForTags?: readonly string[];
};

const STARTER: Omit<YesNoQuestion, "id">[] = [
  {
    // One legal-setup answer replaces the old nonprofit-only starter and the
    // pre-launch legal-structure follow-up. It sets the entity rule matching
    // uses, and it does not call a sole proprietor unregistered.
    tag: "legal_entity",
    category: "Your business",
    question: "How is the business set up today?",
    helper:
      "Pick the closest. A sole proprietor or DBA is a different fact from a business that is not registered yet.",
    options: [
      {
        value: "not_registered",
        label: "Not registered yet",
        tags: ["entity_not_registered"],
      },
      {
        value: "sole_proprietor",
        label: "Sole proprietor or DBA",
        tags: ["entity_sole_proprietor"],
      },
      { value: "llc", label: "LLC", tags: ["entity_llc"] },
      { value: "corporation", label: "Corporation", tags: ["entity_corporation"] },
      { value: "partnership", label: "Partnership", tags: ["entity_partnership"] },
      {
        value: "nonprofit",
        label: "Nonprofit (501(c)(3))",
        tags: ["entity_nonprofit"],
      },
    ],
  },
  {
    // One question splits new businesses from established ones, because funders
    // set different rules: some want 12 months of trading before they will read
    // an application. "Not open yet" sets pre_launch, so no separate pre-launch
    // question is needed.
    tag: "early_stage",
    category: "Your business",
    question: "How long has the business been open?",
    helper: "New and established businesses see different programs.",
    options: [
      { value: "not_open", label: "Not open yet", tags: ["pre_launch", "under_one_year"] },
      {
        value: "under_one_year",
        label: "Less than 1 year",
        tags: ["early_stage", "under_one_year"],
      },
      { value: "one_to_three", label: "1 to 3 years", tags: ["early_stage"] },
      { value: "over_three", label: "More than 3 years", tags: ["over_three_years"] },
    ],
  },
  {
    tag: "c_use",
    category: "What the money is for",
    question: "What would the grant pay for?",
    helper: "Pick up to three. This decides which programs can fund your project.",
    maxSelections: 3,
    options: [
      {
        value: "equipment",
        label: "Equipment, machinery or a build-out",
        tags: ["equipment_purchase"],
      },
      { value: "working_capital", label: "Working capital or payroll" },
      {
        value: "research",
        label: "Research, testing or a prototype",
        tags: ["research_development"],
      },
      { value: "hiring", label: "Hiring or training staff", tags: ["hiring_workers"] },
      { value: "community", label: "A community program or service" },
    ],
  },
  {
    tag: "f_federal",
    category: "Where the money comes from",
    question: "Are you willing to apply for federal funding?",
    helper: "Federal awards are often larger. They may need extra registrations.",
  },
  {
    tag: "technology_business",
    category: "Your work",
    question: "Does the business build software, hardware or another technology product?",
    helper: "For example software, hardware, a device or a lab prototype.",
    skippedForTrade: true,
  },
  {
    tag: "food_agriculture",
    category: "Your work",
    question: "Does the business produce, process or sell food or farm products?",
    helper: "For example a farm, a kitchen, a restaurant or a packaged food product.",
    skippedForTrade: true,
  },
  {
    tag: "rural_business",
    category: "Where you work",
    question: "Is the business in a rural area or a small town?",
    helper: "A county under 50,000 people. Many programs set money aside for rural businesses.",
  },
  {
    tag: "minority_owned",
    category: "Who owns it",
    question: "Who owns 51% or more of the business?",
    helper:
      "Asked once. Pick the closest; the next question lets you add any other group that also owns 51% or more.",
    options: [
      { value: "black", label: "Black or African American", tags: ["black_owned"] },
      { value: "hispanic", label: "Hispanic or Latino", tags: ["hispanic_owned"] },
      { value: "asian", label: "Asian", tags: ["asian_owned"] },
      {
        value: "native",
        label: "Native American, Alaska Native or tribal",
        tags: ["indigenous_owned"],
      },
      {
        value: "pacific",
        label: "Native Hawaiian or Pacific Islander",
        tags: ["pacific_islander_owned"],
      },
      { value: "mena", label: "Middle Eastern or North African", tags: ["mena_owned"] },
      { value: "multi", label: "More than one group", tags: ["minority_owned"] },
      { value: "white", label: "White" },
      { value: "prefer_not", label: "Prefer not to say" },
    ],
  },
  {
    tag: "owner_traits",
    category: "Who owns it",
    question: "Which of these describe the majority owner?",
    helper: "Choose all that apply, or None of these. This is separate from the group above.",
    maxSelections: 5,
    options: [
      { value: "woman", label: "A woman", tags: ["women_owned"] },
      { value: "veteran", label: "A military veteran", tags: ["veteran_owned"] },
      { value: "lgbtq", label: "LGBTQ+", tags: ["lgbtq_owned"] },
      { value: "disability", label: "A person with a disability", tags: ["disability_owned"] },
      {
        value: "immigrant",
        label: "An immigrant or first-generation American",
        tags: ["immigrant_owned"],
      },
      { value: "none", label: "None of these" },
    ],
  },
];

/**
 * Deeper questions, keyed by the tag that makes them relevant. A tag can come
 * from a choice, a yes answer, or a saved profile, so the set-aside still works
 * when the answer was given in another sitting.
 *
 * Every one asks for a fact. A question about whether coaching, mentorship or
 * some other help would be nice is a survey: no funder checks it and it never
 * changes a match, so it is not asked.
 */
const FOLLOW_UPS: Record<string, readonly string[]> = {
  pre_launch: [
    "Do you have a prototype or initial service offering?",
    "Are you planning to launch in the next 12 months?",
  ],
  early_stage: [
    "Has the business generated revenue in the last 12 months?",
    "Are you seeking funds to validate product-market fit?",
  ],
  equipment_purchase: [
    "Do you have vendor quotes or estimates for the equipment?",
    "Can the business provide matching funds if required?",
    "Will the purchase increase production capacity?",
  ],
  research_development: [
    "Do you have a working prototype or proof of concept?",
    "Are you interested in SBIR or STTR federal funding?",
    "Would testing or validation equipment advance the project?",
  ],
  hiring_workers: [
    "Would employee training or upskilling be part of the expansion?",
    "Will the planned hires be located in a rural or distressed area?",
    "Do you have a hiring timeline and job descriptions?",
  ],
  technology_business: [
    "Is the product at prototype or testing stage?",
    "Are you seeking funding for software or hardware R&D?",
  ],
  food_agriculture: [
    "Do you process or add value to locally produced agricultural products?",
    "Would food-safety or production equipment expand capacity?",
    "Does the business operate in a rural area?",
  ],
  rural_business: [
    "Is your business in a town with fewer than 50,000 residents?",
    "Does your project create or retain jobs locally?",
  ],
  f_federal: [
    "Is the business registered in SAM.gov?",
    "Does the business have a UEI from SAM.gov?",
    "Do you have a Grants.gov account?",
  ],
  black_owned: [
    "Do you hold or plan to pursue MBE certification?",
    "Are you seeking capital for business growth within the next year?",
  ],
  asian_owned: ["Are you pursuing a new product or market launch?"],
  pacific_islander_owned: [
    "Does your business serve Native Hawaiian or Pacific Islander communities?",
    "Are you seeking funds for equipment or expansion?",
  ],
  indigenous_owned: [
    "Is your business tribally enrolled, certified, or affiliated?",
    "Does your project benefit a tribal or Native community?",
  ],
  mena_owned: [
    "Does your business serve a multilingual customer base?",
    "Are you seeking funds to expand into a new market?",
  ],
  immigrant_owned: ["Is the business creating jobs in your local community?"],
  women_owned: [
    "Do you hold or plan to pursue WBE or WOSB certification?",
    "Are you seeking working capital or equipment funding?",
  ],
  lgbtq_owned: ["Are you interested in supplier-diversity certification?"],
  veteran_owned: [
    "Are you service-disabled-veteran-owned or pursuing SDVOSB certification?",
    "Does your business provide services to military communities?",
  ],
  disability_owned: ["Do you hold or plan to pursue a disability-owned business certification?"],
};

/** A question that belongs to an established business plan only. */
const FOLLOW_UP_SKIP_FOR_TAGS: Record<string, readonly string[]> = {
  "Can the business provide matching funds if required?": ["under_one_year"],
};

const FOLLOW_UP_CATEGORY: Record<string, string> = {
  pre_launch: "Your business",
  early_stage: "Your business",
  equipment_purchase: "What the money is for",
  research_development: "What the money is for",
  hiring_workers: "What the money is for",
  technology_business: "Your work",
  food_agriculture: "Your work",
  rural_business: "Where you work",
  f_federal: "Federal funding",
  black_owned: "Who owns it",
  hispanic_owned: "Who owns it",
  asian_owned: "Who owns it",
  pacific_islander_owned: "Who owns it",
  indigenous_owned: "Who owns it",
  mena_owned: "Who owns it",
  immigrant_owned: "Who owns it",
  women_owned: "Who owns it",
  lgbtq_owned: "Who owns it",
  veteran_owned: "Who owns it",
  disability_owned: "Who owns it",
};

/**
 * The order a stranger reads them: the business first, the owner at the end.
 * The site's own events show visitors leave on question one, so question one is
 * never a personal question.
 */
const ASK_ORDER = [
  "legal_entity",
  "early_stage",
  "c_use",
  "f_federal",
  "technology_business",
  "food_agriculture",
  "rural_business",
  "minority_owned",
  "owner_traits",
];

const ORDERED_STARTERS = ASK_ORDER.flatMap((tag) =>
  STARTER.filter((question) => question.tag === tag),
);

export const STARTER_QUESTIONS: readonly YesNoQuestion[] = ORDERED_STARTERS.map(
  (question, index) => ({
    ...question,
    id: `starter-${index + 1}`,
  }),
);

/** A Vault document that already answers a deeper question, so it is skipped. */
const FOLLOW_UP_DOCUMENTS: Record<string, readonly string[]> = {
  "Is the business registered in SAM.gov?": ["sam_registration_record", "sam_gov_registration"],
  "Does the business have a UEI from SAM.gov?": ["uei_number"],
};

const ALL_FOLLOW_UPS: readonly YesNoQuestion[] = Object.entries(FOLLOW_UPS).flatMap(
  ([tag, prompts]) =>
    prompts.map((prompt, followUpIndex) => {
      const skipForTags = FOLLOW_UP_SKIP_FOR_TAGS[prompt];
      return {
        id: `${tag}-followup-${followUpIndex + 1}`,
        tag: `${tag}_detail_${followUpIndex + 1}`,
        category: FOLLOW_UP_CATEGORY[tag] ?? "Program fit",
        question: prompt,
        helper: `Helps prioritize ${(FOLLOW_UP_CATEGORY[tag] ?? "program").toLowerCase()} opportunities.`,
        parentTag: tag,
        ...(FOLLOW_UP_DOCUMENTS[prompt]
          ? { satisfiedByDocument: FOLLOW_UP_DOCUMENTS[prompt] }
          : {}),
        ...(skipForTags ? { skipForTags } : {}),
      };
    }),
);

export function buildFollowUpQuestionBank(
  includeSam: boolean = SAM_REGISTRATION_UI_VISIBLE,
): readonly YesNoQuestion[] {
  if (includeSam) return ALL_FOLLOW_UPS;
  return ALL_FOLLOW_UPS.filter(
    (question) => !/\bsam\.gov\b|\buei\b|\bcage\b/iu.test(question.question),
  );
}

export const FOLLOW_UP_QUESTION_BANK: readonly YesNoQuestion[] = buildFollowUpQuestionBank();

export const YES_NO_QUESTION_BANK: readonly YesNoQuestion[] = [
  ...STARTER_QUESTIONS,
  ...FOLLOW_UP_QUESTION_BANK,
];
