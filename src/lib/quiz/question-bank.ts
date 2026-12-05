import type { QuizAnswers, QuizOption, QuizQuestion, QuizSection } from "./types";

/**
 * The bank: 100 questions, of which an applicant is asked at most 25. Branch
 * conditions are declared with `branch(deps, predicate)` so the dependency is
 * checkable rather than buried in a closure, and so a test can prove every
 * branch points at a question that really exists earlier in the bank.
 *
 * Order is priority: business context first, then identity, capital, evidence
 * and program fit. Identity comes early because it decides which demographic
 * questions are worth asking at all.
 */

type Draft = Omit<QuizQuestion, "priority">;

function branch(deps: readonly string[], predicate: (answers: QuizAnswers) => boolean) {
  return { showIf: predicate, dependsOn: deps };
}

function option(value: string, label: string, tags?: readonly string[]): QuizOption {
  return tags ? { value, label, tags: [...tags] } : { value, label };
}

function single(
  id: string,
  section: QuizSection,
  prompt: string,
  options: QuizOption[],
  extra: Partial<Pick<QuizQuestion, "help" | "showIf" | "dependsOn">> = {},
): Draft {
  return { id, section, prompt, kind: "single", options, ...extra };
}

function multi(
  id: string,
  section: QuizSection,
  prompt: string,
  options: QuizOption[],
  maxSelections: number,
  extra: Partial<Pick<QuizQuestion, "help" | "showIf" | "dependsOn">> = {},
): Draft {
  return { id, section, prompt, kind: "multi", options, maxSelections, ...extra };
}

function boolean(
  id: string,
  section: QuizSection,
  prompt: string,
  extra: Partial<Pick<QuizQuestion, "help" | "showIf" | "dependsOn">> = {},
): Draft {
  return { id, section, prompt, kind: "boolean", ...extra };
}

function number(
  id: string,
  section: QuizSection,
  prompt: string,
  extra: Partial<Pick<QuizQuestion, "help" | "showIf" | "dependsOn">> = {},
): Draft {
  return { id, section, prompt, kind: "number", ...extra };
}

function text(
  id: string,
  section: QuizSection,
  prompt: string,
  extra: Partial<Pick<QuizQuestion, "help" | "showIf" | "dependsOn">> = {},
): Draft {
  return { id, section, prompt, kind: "text", ...extra };
}

const drafts: Draft[] = [
  // ── Business context ──────────────────────────────────────────────────────
  text("b_business_name", "business", "What is the business or project called?", {
    help: "This is the name funders will see on your documents.",
  }),
  single(
    "b_entity",
    "business",
    "How is the business registered today?",
    [
      option("not_registered", "Not registered yet"),
      option("llc", "LLC or corporation"),
      option("sole_proprietor", "Sole proprietor or creator"),
      option("501c3", "501(c)(3) nonprofit"),
      option("fiscal_sponsorship", "Applying under a fiscal sponsor"),
      option("faith_based", "Church or faith-based organization"),
    ],
    { help: "Pick the closest; you can change it later." },
  ),
  single(
    "b_stage",
    "business",
    "Where is the business right now?",
    [
      option("pre_launch", "Idea or pre-launch"),
      option("startup", "Operating for under a year"),
      option("established", "Operating for a year or more"),
    ],
    { help: "This decides which programs and evidence make sense for you." },
  ),
  number("b_months", "business", "About how many months have you been operating?", {
    ...branch(["b_stage"], (answers) => answers["b_stage"] !== "pre_launch"),
    help: "A rough number is fine.",
  }),
  text("b_industry", "business", "What industry or sector are you in?", {
    help: "For example: commercial food service, trucking, software, agriculture.",
  }),
  text("b_city", "business", "What city or town is the business based in?"),
  text("b_state", "business", "What state is it based in?", {
    help: "Use the two-letter code, such as IA or SC.",
  }),
  boolean("b_rural", "business", "Is the business in a rural county or a small town?", {
    help: "A county under 50,000 people. Many programs set funds aside for rural businesses.",
  }),
  boolean("b_hubzone", "business", "Is the business address in an SBA HUBZone?", {
    help: "The SBA's HUBZone map shows this; pick no if you are unsure.",
  }),
  boolean("b_opportunity_zone", "business", "Is the address in a federal Opportunity Zone?", {
    help: "Opportunity Zones are specific census tracts; pick no if you are unsure.",
  }),
  single("b_business_model", "business", "How does the business make money?", [
    option("product", "Selling a physical product"),
    option("service", "Providing a service"),
    option("saas", "Software or subscription"),
    option("retail", "Retail or food service"),
    option("mixed", "A mix of these"),
  ]),
  text("b_customers", "business", "Who pays you, in one or two sentences?"),
  number("b_employees", "business", "How many people work in the business, including you?"),
  number("b_revenue", "business", "What was revenue in the last 12 months?", {
    help: "Enter 0 if you have not started selling. This is self-reported.",
  }),
  single("b_revenue_model", "business", "Which best describes your revenue today?", [
    option("pre_revenue", "No revenue yet"),
    option("recurring", "Recurring or subscription revenue"),
    option("project", "Project or contract revenue"),
    option("retail", "Per-sale retail revenue"),
  ]),
  single(
    "b_profitability",
    "business",
    "Is the business profitable?",
    [
      option("loss", "Running at a loss"),
      option("break_even", "Breaking even"),
      option("profit", "Profitable"),
    ],
    { ...branch(["b_revenue_model"], (answers) => answers["b_revenue_model"] !== "pre_revenue") },
  ),
  text("b_website", "business", "Is there a website or social page for the business?", {
    help: "A link is optional; leave it blank if you do not have one.",
  }),
  boolean("b_franchise", "business", "Is the business a franchise?"),
  boolean("b_ownership_change", "business", "Has ownership changed in the last three years?"),
  boolean(
    "b_supplier_dependence",
    "business",
    "Does more than half of your business depend on one customer or supplier?",
  ),

  // ── Identity ──────────────────────────────────────────────────────────────
  // The one 51% question. Ownership is a single mutually exclusive answer: you
  // cannot hold 51% of a business as two different races at once, so the other
  // group questions are never asked after this.
  single(
    "i_ownership",
    "identity",
    "Which group owns 51% or more of the business?",
    [
      option("black", "Black or African American", ["black_owned"]),
      option("hispanic", "Hispanic or Latino", ["hispanic_owned"]),
      option("asian", "Asian", ["asian_owned"]),
      option("native", "Native American, Alaska Native or tribal", ["indigenous_owned"]),
      option("pacific", "Native Hawaiian or Pacific Islander", ["pacific_islander_owned"]),
      option("mena", "Middle Eastern or North African", ["mena_owned"]),
      option("white", "White"),
      option("multi", "More than one group"),
      option("prefer_not", "Prefer not to say"),
    ],
    {
      help: "This is self-reported and used only to find programs that fit you. It is asked once.",
    },
  ),
  multi(
    "i_ownership_extra",
    "identity",
    "Which other group(s) do you own the business with?",
    [
      option("black", "Black or African American", ["black_owned"]),
      option("hispanic", "Hispanic or Latino", ["hispanic_owned"]),
      option("asian", "Asian", ["asian_owned"]),
      option("native", "Native American, Alaska Native or tribal", ["indigenous_owned"]),
      option("pacific", "Native Hawaiian or Pacific Islander", ["pacific_islander_owned"]),
      option("mena", "Middle Eastern or North African", ["mena_owned"]),
      option("white", "White"),
    ],
    4,
    {
      ...branch(["i_ownership"], (answers) => answers["i_ownership"] === "multi"),
      help: "Choose every group that shares ownership with you. Your combined ownership percentages must add to 100%.",
    },
  ),
  boolean("i_woman", "identity", "Do women own 51% or more of the business?"),
  single(
    "i_woman_cert",
    "identity",
    "Is the business certified woman-owned?",
    [
      option("certified", "Yes, certified"),
      option("not_certified", "No, not certified"),
      option("unsure", "Not sure"),
    ],
    {
      ...branch(["i_woman"], (answers) => answers["i_woman"] === true),
      help: "Certification is issued by WBENC or a state program; self-reporting is enough for now.",
    },
  ),
  boolean("i_veteran", "identity", "Is the owner a military veteran?"),
  boolean(
    "i_veteran_disabled",
    "identity",
    "Is the owner a service-disabled veteran?",
    branch(["i_veteran"], (answers) => answers["i_veteran"] === true),
  ),
  single(
    "i_veteran_era",
    "identity",
    "Which era of service applies?",
    [
      option("post_911", "Post-9/11"),
      option("gulf", "Gulf War"),
      option("vietnam", "Vietnam era"),
      option("peacetime", "Peacetime"),
      option("other", "Another era or prefer not to say"),
    ],
    branch(["i_veteran"], (answers) => answers["i_veteran"] === true),
  ),
  single(
    "i_veteran_cert",
    "identity",
    "Is veteran status documented for a certification?",
    [
      option("certified", "Yes, documented"),
      option("not_certified", "No documentation yet"),
      option("unsure", "Not sure"),
    ],
    branch(["i_veteran"], (answers) => answers["i_veteran"] === true),
  ),
  boolean(
    "i_immigrant",
    "identity",
    "Was the owner born outside the United States, or are they a first-generation American?",
    { help: "Several funds specifically support immigrant and first-generation founders." },
  ),
  single(
    "i_work_auth",
    "identity",
    "What is the owner's US work authorization?",
    [
      option("citizen", "US citizen"),
      option("permanent_resident", "Permanent resident (green card)"),
      option("work_visa", "Work visa"),
      option("other", "Other or prefer not to say"),
    ],
    branch(["i_immigrant"], (answers) => answers["i_immigrant"] === true),
  ),
  text("i_visa_type", "identity", "Which visa does the owner hold?", {
    ...branch(["i_work_auth"], (answers) => answers["i_work_auth"] === "work_visa"),
    help: "For example H-1B, O-1 or E-2. Some programs require a specific status.",
  }),
  boolean(
    "i_first_gen",
    "identity",
    "Is the owner the first in their family born in the United States?",
    branch(["i_immigrant"], (answers) => answers["i_immigrant"] === true),
  ),
  boolean("i_lgbtq", "identity", "Does the owner identify as LGBTQ+?"),
  boolean(
    "i_disability",
    "identity",
    "Does the owner identify as neurodivergent or as a person with a disability?",
  ),
  single(
    "i_age_band",
    "identity",
    "What is the owner's age band?",
    [
      option("under_25", "Under 25"),
      option("25_39", "25 to 39"),
      option("40_54", "40 to 54"),
      option("55_plus", "55 or older"),
      option("prefer_not", "Prefer not to say"),
    ],
    { help: "Some youth and encore-entrepreneur programs use this." },
  ),
  boolean(
    "i_tribal",
    "identity",
    "Is the business owned by a tribe or a tribal enterprise?",
    branch(["i_ownership"], (answers) => answers["i_ownership"] === "native"),
  ),
  text("i_primary_language", "identity", "What language does the owner work in day to day?", {
    help: "Used to find programs with translation or bilingual support.",
  }),
  single(
    "i_household_income",
    "identity",
    "Is the owner's household income at or below 80% of the area median?",
    [
      option("lmi", "Yes, low or moderate income"),
      option("above_lmi", "No, above that limit"),
      option("prefer_not", "Prefer not to say"),
    ],
    { help: "Some programs use this to target low-income entrepreneurs." },
  ),
  single("i_credit", "identity", "How would you describe the owner's personal credit?", [
    option("strong", "Strong"),
    option("fair", "Fair"),
    option("poor", "Poor"),
    option("unsure", "Not sure"),
  ]),
  boolean("i_prior_bankruptcy", "identity", "Has the owner had a bankruptcy in the last 7 years?"),

  // ── Capital ───────────────────────────────────────────────────────────────
  number("c_goal", "capital", "How much funding are you looking for?", {
    help: "A round number is fine. This is your goal, not a program's maximum.",
  }),
  multi(
    "c_use",
    "capital",
    "What would the money pay for?",
    [
      option("equipment", "Equipment and machinery"),
      option("working_capital", "Working capital and payroll"),
      option("real_estate", "Real estate or build-out"),
      option("r_and_d", "Research, testing or a prototype"),
      option("community_program", "A community program or service"),
    ],
    3,
  ),
  number(
    "c_equipment_cost",
    "capital",
    "About how much of that is equipment?",
    branch(
      ["c_use"],
      (answers) => Array.isArray(answers["c_use"]) && answers["c_use"].includes("equipment"),
    ),
  ),
  number(
    "c_real_estate_cost",
    "capital",
    "About how much of that is real estate or build-out?",
    branch(
      ["c_use"],
      (answers) => Array.isArray(answers["c_use"]) && answers["c_use"].includes("real_estate"),
    ),
  ),
  number(
    "c_rd_cost",
    "capital",
    "About how much of that is research or prototyping?",
    branch(
      ["c_use"],
      (answers) => Array.isArray(answers["c_use"]) && answers["c_use"].includes("r_and_d"),
    ),
  ),
  number(
    "c_payroll",
    "capital",
    "About how much of that is payroll or working capital?",
    branch(
      ["c_use"],
      (answers) => Array.isArray(answers["c_use"]) && answers["c_use"].includes("working_capital"),
    ),
  ),
  boolean("c_cost_share", "capital", "Can the business contribute a cost share or match?", {
    help: "Some programs require you to cover part of the project yourself.",
  }),
  number(
    "c_match_funds",
    "capital",
    "How much can the business contribute?",
    branch(["c_cost_share"], (answers) => answers["c_cost_share"] === true),
  ),
  boolean("c_prior_grant", "capital", "Has the business received a grant before?"),
  boolean("c_prior_federal", "capital", "Has the business received a federal award before?"),
  single(
    "c_sbir_phase",
    "capital",
    "Which federal phase or program was it?",
    [
      option("phase_i", "SBIR/STTR Phase I"),
      option("phase_ii", "SBIR/STTR Phase II"),
      option("sttr", "STTR"),
      option("other", "Another federal award"),
    ],
    branch(["c_prior_federal"], (answers) => answers["c_prior_federal"] === true),
  ),
  boolean("c_debt", "capital", "Does the business currently carry debt?"),
  boolean(
    "c_collateral",
    "capital",
    "Is there collateral available for a loan?",
    branch(["c_debt"], (answers) => answers["c_debt"] === true),
  ),
  number("c_runway", "capital", "How many months can the business operate on its current cash?"),
  boolean("c_budget_ready", "capital", "Do you already have a line-item budget for this project?"),
  boolean("c_projection_ready", "capital", "Do you have 12-month financial projections?"),
  boolean("c_growth_plan", "capital", "Do you have a written growth plan?"),
  number("c_new_jobs", "capital", "How many jobs would this funding create in the next two years?"),
  number(
    "c_revenue_year1",
    "capital",
    "What revenue do you expect in the next 12 months?",
    branch(["b_revenue_model"], (answers) => answers["b_revenue_model"] !== "pre_revenue"),
  ),
  boolean("c_fundraising_other", "capital", "Are you raising other funding at the same time?"),

  // ── Evidence ──────────────────────────────────────────────────────────────
  boolean("e_license", "evidence", "Do you have a business license or registration?"),
  boolean("e_ein", "evidence", "Do you have an EIN confirmation letter?"),
  boolean("e_bank", "evidence", "Do you have business bank statements?"),
  boolean("e_tax", "evidence", "Do you have business tax returns?"),
  boolean("e_financials", "evidence", "Do you have financial statements or projections?"),
  boolean("e_pitch", "evidence", "Do you have a pitch deck or one-page summary?"),
  boolean("e_photo_id", "evidence", "Do you have a government photo ID for the owner?"),
  boolean("e_contracts", "evidence", "Do you have signed contracts or purchase orders?"),
  boolean("e_letters", "evidence", "Do you have letters of support?"),
  boolean("e_lease", "evidence", "Do you have a lease or proof of business address?"),
  boolean("e_patent", "evidence", "Do you have a patent or other IP documentation?"),
  boolean("e_insurance", "evidence", "Do you have a business insurance certificate?"),
  boolean("e_permits", "evidence", "Do you have the permits or licenses your industry requires?"),
  boolean("e_payroll", "evidence", "Do you have payroll records?"),
  boolean("e_quotes", "evidence", "Do you have equipment or vendor quotes?"),
  boolean("e_customer_refs", "evidence", "Do you have customer references or testimonials?"),
  boolean("e_photos", "evidence", "Do you have photos of the business, product or location?"),
  boolean("e_website", "evidence", "Is there a website or social presence?"),
  boolean("e_media", "evidence", "Do you have press or media coverage?"),
  boolean("e_awards", "evidence", "Do you have prior awards or recognition?"),

  // ── Program fit ───────────────────────────────────────────────────────────
  multi(
    "f_funder_type",
    "fit",
    "Which kinds of funders do you want to be matched with?",
    [
      option("federal", "Federal agencies"),
      option("state", "State programs"),
      option("foundation", "Private foundations"),
      option("corporate", "Corporate programs"),
      option("local", "Local or regional programs"),
    ],
    5,
    { help: "Choose all that apply; leaving them all unchecked includes everything." },
  ),
  boolean("f_state_program", "fit", "Do you want programs limited to your own state?"),
  boolean("f_federal", "fit", "Are you willing to apply for federal funding?", {
    help: "Federal applications need registrations that take time to set up.",
  }),
  boolean(
    "f_sam",
    "fit",
    "Is the business registered in SAM.gov?",
    branch(["f_federal"], (answers) => answers["f_federal"] === true),
  ),
  boolean(
    "f_uei",
    "fit",
    "Does the business have a UEI from SAM.gov?",
    branch(["f_federal"], (answers) => answers["f_federal"] === true),
  ),
  boolean(
    "f_grants_gov",
    "fit",
    "Do you have a Grants.gov account?",
    branch(["f_federal"], (answers) => answers["f_federal"] === true),
  ),
  boolean("f_reporting", "fit", "Can you commit to submitting progress reports if awarded?"),
  single("f_deadline", "fit", "When would you like to submit an application?", [
    option("asap", "As soon as possible"),
    option("30", "Within 30 days"),
    option("90", "Within 90 days"),
    option("none", "No deadline yet"),
  ]),
  boolean("f_geography", "fit", "Does the business serve a specific community or neighborhood?"),
  text("f_industry_fit", "fit", "Is there a funding topic you specifically want to pursue?", {
    help: "Optional: for example workforce training, clean energy or export growth.",
  }),
  boolean("f_size_cap", "fit", "Does the business have fewer than 500 employees?"),
  boolean(
    "f_nonprofit_status",
    "fit",
    "Is the 501(c)(3) status already approved by the IRS?",
    branch(["b_entity"], (answers) => answers["b_entity"] === "501c3"),
  ),
  boolean(
    "f_fiscal_sponsor",
    "fit",
    "Do you have a signed agreement with your fiscal sponsor?",
    branch(["b_entity"], (answers) => answers["b_entity"] === "fiscal_sponsorship"),
  ),
  boolean(
    "f_board",
    "fit",
    "Does the organization have an active board of directors?",
    branch(["b_entity"], (answers) => answers["b_entity"] === "501c3"),
  ),
  number(
    "f_volunteers",
    "fit",
    "How many volunteers support the organization?",
    branch(["b_entity"], (answers) => answers["b_entity"] === "501c3"),
  ),
  text(
    "f_community_benefit",
    "fit",
    "Who benefits from the organization's work, and how many people?",
    branch(["b_entity"], (answers) => answers["b_entity"] === "501c3"),
  ),
  boolean(
    "f_measurable_outcomes",
    "fit",
    "Can you measure results with numbers (people served, jobs, sales)?",
  ),
  boolean(
    "f_sustainability",
    "fit",
    "Can you explain how the work continues after the grant ends?",
  ),
  boolean("f_partners", "fit", "Do you have partner organizations who would confirm the work?"),
  boolean("f_application_owner", "fit", "Will you personally complete and submit the application?"),
];

/**
 * Identity first, because it decides which programs are even worth asking
 * about, then the business, the money, the paperwork and finally fit. Within a
 * section the written order is the ask order.
 */
const SECTION_ORDER: readonly QuizSection[] = [
  "identity",
  "business",
  "capital",
  "evidence",
  "fit",
];

const ordered = [...drafts].sort((a, b) => {
  const bySection = SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section);
  return bySection !== 0 ? bySection : drafts.indexOf(a) - drafts.indexOf(b);
});

export const questions: QuizQuestion[] = ordered.map((draft, index) => ({
  ...draft,
  priority: index + 1,
}));
