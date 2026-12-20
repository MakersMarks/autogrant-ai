/**
 * The business-story interview that runs before grant matching.
 *
 * The questions are rules, not an AI guess: a food business gets kitchen and
 * permit questions, a contractor gets licensing and bond questions, and a
 * pre-launch founder is asked for a legal route and a test instead of three
 * years of financials. Answers are stored on the account and reused.
 */

import { readinessTrackFor, type ReadinessTrack } from "@/lib/drafting/readiness-interview";
import { parseLocation } from "@/lib/grants-gov/rules";
import { standardizedDemographicTags } from "@/lib/grants-gov/scoring";
import type { QuizAnswers } from "@/lib/quiz/types";

export type BusinessFollowUp = {
  id: string;
  /** Prefix used when the answer becomes a fact line. */
  label: string;
  question: string;
  help: string;
  placeholder: string;
  kind: "text" | "choice";
  choices?: readonly string[];
};

export type BusinessAnswer = {
  id: string;
  label: string;
  question: string;
  answer: string;
};

type InterviewInput = {
  story: string;
  sectorCode?: string | undefined;
  industry?: string | undefined;
  stage?: string | undefined;
};

const clean = (value: string) => value.replace(/\s+/gu, " ").trim();

const ENTITY_QUIZ_VALUES: Record<string, string> = {
  "Not registered yet": "not_registered",
  "LLC / Corporation": "llc",
  "LLC / Corp registered": "llc",
  "Sole Proprietor / Creator": "sole_proprietor",
  "501(c)(3) Nonprofit": "501c3",
  "Partnership": "partnership",
  "Fiscal Sponsorship": "fiscal_sponsorship",
  "Faith-Based Church": "faith_based",
};

const CAPITAL_QUIZ_VALUES: Record<string, string> = {
  "Equipment & Machinery": "equipment",
  "Working Capital & Payroll": "working_capital",
  "Real Estate / Rent": "real_estate",
  "R&D / Prototype": "r_and_d",
  "Community Program": "community_program",
};

const RACE_BY_TAG: Record<string, string> = {
  black_owned: "black",
  hispanic_owned: "hispanic",
  asian_owned: "asian",
  indigenous_owned: "native",
  pacific_islander_owned: "pacific",
  mena_owned: "mena",
};

function capitalUseFromPurpose(purpose: string): string | null {
  const exact = CAPITAL_QUIZ_VALUES[purpose.trim()];
  if (exact) return exact;
  if (/equipment|machinery|build[- ]?out/iu.test(purpose)) return "equipment";
  if (/working capital|payroll/iu.test(purpose)) return "working_capital";
  if (/real estate|rent/iu.test(purpose)) return "real_estate";
  if (/r&d|prototype|research/iu.test(purpose)) return "r_and_d";
  if (/community program|community service/iu.test(purpose)) return "community_program";
  return null;
}

/**
 * Seed the quiz with answers the wizard or the guest sitting already has. This
 * keeps the quiz from asking for the name, entity, industry, stage, location,
 * funding goal, capital use, or identity facts a second time, and it still lets
 * the quiz branch on the entity (for example, nonprofit questions).
 */
export function quizAnswersFromProfile(input: {
  entity_type?: string | null;
  project_name?: string | null;
  location?: string | null;
  industry?: string | null;
  lifecycle_stage?: string | null;
  funding_goal?: string | null;
  funding_purpose?: string | null;
  demographics?: readonly string[];
}): QuizAnswers {
  const answers: QuizAnswers = {};
  const entity = ENTITY_QUIZ_VALUES[(input.entity_type ?? "").trim()];
  if (entity) answers["b_entity"] = entity;
  if (input.project_name?.trim()) answers["b_business_name"] = input.project_name.trim();
  if (input.industry?.trim()) answers["b_industry"] = input.industry.trim();
  const place = parseLocation(input.location ?? "");
  if (place.city) answers["b_city"] = place.city;
  if (place.stateCode) answers["b_state"] = place.stateCode;
  if (input.lifecycle_stage?.trim()) {
    const track = readinessTrackFor(input.lifecycle_stage, input.entity_type ?? "");
    answers["b_stage"] =
      track === "pre_launch" ? "pre_launch" : track === "established" ? "established" : "startup";
  }
  const digits = (input.funding_goal ?? "").replace(/[^\d]/gu, "");
  if (digits && Number(digits) > 0) answers["c_goal"] = Number(digits);
  const purpose = (input.funding_purpose ?? "").trim();
  const use = purpose ? capitalUseFromPurpose(purpose) : null;
  if (use) answers["c_use"] = [use];

  // Identity facts the guest Smart Match quiz already collected. Mapping them
  // to the main quiz ids makes the adaptive quiz skip the same questions.
  const tags = new Set([
    ...standardizedDemographicTags(input.demographics ?? []),
    ...(input.demographics ?? []),
  ]);
  const races = [...tags].map((tag) => RACE_BY_TAG[tag]).filter(Boolean) as string[];
  if (races.length === 1) answers["i_ownership"] = races[0]!;
  else if (races.length > 1) answers["i_ownership"] = "multi";
  if (tags.has("women_owned") || tags.has("woman_owned")) answers["i_woman"] = true;
  if (tags.has("veteran_owned")) answers["i_veteran"] = true;
  if (tags.has("lgbtq_owned")) answers["i_lgbtq"] = true;
  if (tags.has("disability_owned")) answers["i_disability"] = true;
  if (tags.has("immigrant_owned")) answers["i_immigrant"] = true;
  if (tags.has("student_founder") || tags.has("student")) answers["i_student"] = true;
  if (tags.has("rural_business") || tags.has("rural")) answers["b_rural"] = true;
  if (tags.has("hubzone_or_low_income")) answers["b_hubzone"] = true;
  return answers;
}

function sectorText(input: InterviewInput) {
  return `${input.story ?? ""} ${input.industry ?? ""} ${input.sectorCode ?? ""}`.toLowerCase();
}

function has(text: string, pattern: RegExp) {
  return pattern.test(text);
}

function permitsQuestion(text: string): BusinessFollowUp {
  if (has(text, /food|catering|restaurant|bakery|kitchen|chef|meal|coffee|juice|food truck/iu))
    return {
      id: "permits",
      label: "Licenses and permits",
      question:
        "Which food-service license, permit, or kitchen inspection does your city or state require, and which do you already have?",
      help: "Name the license and the agency. If you do not know, write “not sure” and check with the local health department. Do not guess.",
      placeholder:
        "e.g. Iowa food service license, inspected kitchen; permit application in progress.",
      kind: "text",
    };
  if (has(text, /childcare|daycare|preschool|after[- ]school|nanny/iu))
    return {
      id: "permits",
      label: "Licenses and permits",
      question:
        "Which childcare license or registration does your state require, and do you already have it?",
      help: "State the license type and the agency. If you are not licensed yet, say so and name the step you are on.",
      placeholder: "e.g. licensed family child care home; state application submitted 1/2027.",
      kind: "text",
    };
  if (has(text, /construction|contractor|plumbing|electrical|hvac|roofing|landscap/iu))
    return {
      id: "permits",
      label: "Licenses and permits",
      question:
        "Which contractor license, bond, or insurance does your state or city require, and which do you already have?",
      help: "Name the license, bond, and insurance. If a license is not required for this work, say so.",
      placeholder: "e.g. state contractor license, $1M liability, surety bond; all current.",
      kind: "text",
    };
  return {
    id: "permits",
    label: "Licenses and permits",
    question:
      "Which licenses, permits, or inspections does this work require, and which do you already have?",
    help: "Name the permit and the agency. If none is required, say so. Do not guess.",
    placeholder: "e.g. city business license and a fire inspection; both current.",
    kind: "text",
  };
}

function sectorQuestions(text: string): readonly BusinessFollowUp[] {
  if (has(text, /food|catering|restaurant|bakery|kitchen|chef|meal|coffee|juice|food truck/iu))
    return [
      {
        id: "kitchen",
        label: "Kitchen access",
        question:
          "Do you have a licensed commercial kitchen or a written kitchen-access agreement?",
        help: "A shared kitchen is allowed only with a written agreement. A home kitchen is not automatically legal for retail food sales.",
        placeholder: "Choose the closest match.",
        kind: "choice",
        choices: [
          "Yes, I have a licensed commercial kitchen",
          "Yes, a shared kitchen with a written agreement",
          "No, I use a home kitchen",
          "No, I do not have kitchen access yet",
          "Not sure",
        ],
      },
      {
        id: "equipment",
        label: "Equipment and quotes",
        question: "What equipment do you already own, and what do you need the grant to buy?",
        help: "List the item, quantity, and a quote or estimate if you have one. Do not list equipment you have not priced.",
        placeholder:
          "e.g. own one commercial mixer; need two prep tables and a reach-in cooler, quotes attached.",
        kind: "text",
      },
    ];
  if (has(text, /childcare|daycare|preschool|after[- ]school|nanny/iu))
    return [
      {
        id: "facility",
        label: "Facility agreement",
        question:
          "Where will you provide care, and do you have a lease or written facility agreement?",
        help: "Name the address or type of space and the agreement. Do not claim a lease you have not signed.",
        placeholder: "e.g. leased 1,200 sq ft space; 2-year lease signed 2/2027.",
        kind: "text",
      },
      {
        id: "staffing",
        label: "Staffing and checks",
        question:
          "How many staff will you need, and what qualifications or background checks are required?",
        help: "State the required ratios and checks for your state. Give the number you will hire, not a range you cannot support.",
        placeholder: "e.g. 3 staff; state background checks and CPR certification required.",
        kind: "text",
      },
    ];
  if (has(text, /construction|contractor|plumbing|electrical|hvac|roofing|landscap/iu))
    return [
      {
        id: "bonding",
        label: "Bond and insurance",
        question: "Do you have the bond and insurance this work requires?",
        help: "Name the coverage and the limit. If you do not have it, say what you must obtain before work starts.",
        placeholder: "e.g. $1M general liability, $25,000 surety bond; both current.",
        kind: "text",
      },
      {
        id: "projects",
        label: "Past projects",
        question:
          "What similar projects have you completed? Give dates, values, and a reference if you have one.",
        help: "Use completed work, not bids. A reference must have agreed to be contacted.",
        placeholder:
          "e.g. 3 kitchen remodels in 2025–2026, $18,000–$42,000; one reference available.",
        kind: "text",
      },
    ];
  if (has(text, /retail|shop|store|boutique|e-?commerce|online store/iu))
    return [
      {
        id: "lease",
        label: "Location agreement",
        question: "Do you have a lease or a written location agreement?",
        help: "Name the location and the term. If you sell online only, say so.",
        placeholder: "e.g. 2-year lease for a 900 sq ft storefront, signed 1/2027.",
        kind: "text",
      },
      {
        id: "sales",
        label: "Sales evidence",
        question:
          "What sales or customer counts can you document? Give the period and the numbers.",
        help: "Use receipts, POS reports, or platform sales. Do not use social-media likes as sales.",
        placeholder: "e.g. $48,000 in sales and 610 orders from 1/2026 to 12/2026.",
        kind: "text",
      },
    ];
  if (has(text, /software|saas|app|platform|tech|artificial intelligence|\bai\b|data/iu))
    return [
      {
        id: "product",
        label: "Product stage",
        question: "What is built and working today? Give the stage and any users.",
        help: "Separate a prototype from a live product. Give the number of active users, not sign-ups alone.",
        placeholder: "e.g. live beta, 42 active users, 6 paying customers.",
        kind: "text",
      },
      {
        id: "ip",
        label: "IP and data agreements",
        question: "What IP, licenses, or data agreements do you have?",
        help: "Name the patent, license, or agreement. If you have none, say so. Do not claim a filing that is not complete.",
        placeholder: "e.g. provisional patent filed 5/2026; customer data agreement in place.",
        kind: "text",
      },
    ];
  if (has(text, /truck|transport|delivery|logistics|rideshare|freight/iu))
    return [
      {
        id: "vehicles",
        label: "Vehicles and permits",
        question:
          "What vehicles or equipment do you own or lease, and what permits and insurance do you have?",
        help: "List the vehicle, ownership or lease, and the required authority. Do not count a vehicle you do not control.",
        placeholder: "e.g. one owned box truck, commercial insurance, state authority active.",
        kind: "text",
      },
      {
        id: "contracts",
        label: "Committed routes",
        question: "Which routes, customers, or contracts are committed in writing?",
        help: "Name the customer and the period. A verbal promise is not a contract.",
        placeholder: "e.g. 3 weekly routes under a signed 12-month contract.",
        kind: "text",
      },
    ];
  if (has(text, /farm|agriculture|ranch|greenhouse|produce/iu))
    return [
      {
        id: "land",
        label: "Land and water access",
        question: "Do you have written access to land, water, and storage?",
        help: "Name the lease, easement, or agreement and its term. Do not count handshake access as secured.",
        placeholder: "e.g. 5-year land lease and a shared water agreement, both signed.",
        kind: "text",
      },
      {
        id: "production",
        label: "Production evidence",
        question: "What have you produced or sold, and what yields can you document?",
        help: "Use harvest records, sales, or buyer contracts. Label a projection as a projection.",
        placeholder: "e.g. 4,200 lbs of produce sold in 2026; two wholesale accounts.",
        kind: "text",
      },
    ];
  if (has(text, /clinic|health|dental|therapy|wellness|care|nursing/iu))
    return [
      {
        id: "clinician",
        label: "Clinical license",
        question:
          "Which clinical license or certification does the service require, and who holds it?",
        help: "Name the license and the person. Do not claim a license that is pending unless you say it is pending.",
        placeholder: "e.g. licensed clinical social worker on staff; license current.",
        kind: "text",
      },
      {
        id: "care-facility",
        label: "Care facility",
        question:
          "Where will you deliver care, and what facility or insurance agreements do you have?",
        help: "Name the site and the agreement. If care is mobile, say how you will meet privacy and safety rules.",
        placeholder: "e.g. leased clinic space; malpractice insurance active.",
        kind: "text",
      },
    ];
  if (has(text, /studio|artist|design|photograph|music|film|creative|craft/iu))
    return [
      {
        id: "portfolio",
        label: "Paid work",
        question: "What paid work or audience can you document? Give dates and numbers.",
        help: "Use paid commissions, ticket sales, or contracts. Do not count followers as revenue.",
        placeholder: "e.g. 14 paid commissions in 2026; $22,000 in sales.",
        kind: "text",
      },
      {
        id: "space",
        label: "Space and equipment",
        question: "Do you have a studio, venue, or equipment agreement?",
        help: "Name the space or equipment and the written agreement. If you work from home, say so.",
        placeholder: "e.g. shared studio lease, signed through 2028.",
        kind: "text",
      },
    ];
  return [
    {
      id: "customers",
      label: "People served and delivery",
      question: "Who are your customers, and how many have you served? Give the period.",
      help: "Use a real count from your records. If you are pre-launch, say how many you expect and why.",
      placeholder: "e.g. 140 customers from 6/2026 to 12/2026.",
      kind: "text",
    },
    {
      id: "use-of-funds",
      label: "Use of funds and quotes",
      question: "What will the grant pay for, and what quotes or estimates do you have?",
      help: "List the main costs and the source of each price. Do not use a round guess as a quote.",
      placeholder: "e.g. $18,400 oven quote from a vendor, valid to 3/2027.",
      kind: "text",
    },
  ];
}

function historyQuestion(track: ReadinessTrack): BusinessFollowUp {
  if (track === "pre_launch")
    return {
      id: "history",
      label: "Pilot or test evidence",
      question:
        "What have you tested, sold, or prepared so far? Give dates and numbers. If nothing yet, say what you will test first.",
      help: "A small real test is stronger than a large projection. If there is no test yet, name the first one and its success measure.",
      placeholder:
        "e.g. 3 pop-up markets, 140 customers, $4,800 in sales; next test is a 30-day preorder list.",
      kind: "text",
    };
  if (track === "established")
    return {
      id: "history",
      label: "Operating history and financials",
      question:
        "How many years have you operated, and what were your revenue and expenses in each of the last three years?",
      help: "Use your books or tax returns. If a year is not final, say so. Do not combine years or hide a loss.",
      placeholder: "e.g. 8 years; 2023 $410k / $388k; 2024 $445k / $421k; 2025 $472k / $439k.",
      kind: "text",
    };
  return {
    id: "history",
    label: "Trading history",
    question: "When did you start selling or operating, and what has changed since launch?",
    help: "Use the first paid sale or service date, not the idea date. Name the change that matters.",
    placeholder: "e.g. first sale 6/2026; now 22 repeat customers and one part-time employee.",
    kind: "text",
  };
}

function legalQuestion(track: ReadinessTrack): BusinessFollowUp {
  if (track === "pre_launch")
    return {
      id: "legal",
      label: "Legal route and fiscal sponsor",
      question:
        "How will you apply: as your own registered entity, through a fiscal sponsor, or through an eligible partner? Name the entity and say whether they agreed in writing.",
      help: "A fiscal sponsor can sometimes apply for a group without 501(c)(3) status, but only if the funder allows it. Get the agreement in writing. Do not claim a status you do not have.",
      placeholder:
        "e.g. applying through Example Community Foundation as fiscal sponsor; letter signed 2/2027.",
      kind: "text",
    };
  return {
    id: "legal",
    label: "Legal status and EIN",
    question: "What is your legal status, when did you register, and do you have an EIN?",
    help: "If you are not registered, say so. Do not invent a registration date or number.",
    placeholder: "e.g. LLC registered in Iowa on 4/2026; EIN received 5/2026.",
    kind: "text",
  };
}

function documentsQuestion(track: ReadinessTrack): BusinessFollowUp {
  if (track === "established")
    return {
      id: "documents",
      label: "Financial documents",
      question: "Which financial documents can you provide today?",
      help: "Not every funder requires an audit. Check the notice before you pay for one. If you do not have a document, say so.",
      placeholder: "Choose the closest match.",
      kind: "choice",
      choices: [
        "Audited financial statements",
        "Reviewed or compiled statements",
        "Internal profit and loss and bank statements",
        "IRS Form 990 or tax return only",
        "None of these yet",
        "Not sure",
      ],
    };
  return {
    id: "documents",
    label: "Business documents",
    question: "Which business documents can you provide today?",
    help: "This is not a funder requirement list. It tells AutoGrant what you already have so it does not ask again.",
    placeholder: "Choose the closest match.",
    kind: "choice",
    choices: [
      "Registration, EIN, bank account, and insurance",
      "Registration and EIN",
      "EIN only",
      "None yet",
      "Not sure",
    ],
  };
}

export function businessFollowUpQuestionsFor(input: InterviewInput): readonly BusinessFollowUp[] {
  const track = readinessTrackFor(input.stage, "");
  const text = sectorText(input);
  const questions: BusinessFollowUp[] = [historyQuestion(track)];
  if (track !== "established") questions.push(legalQuestion(track));
  questions.push(permitsQuestion(text));
  questions.push(documentsQuestion(track));
  questions.push(...sectorQuestions(text).slice(0, 2));
  return questions.slice(0, 6);
}

/**
 * A question the quiz already answered should not be asked again. The quiz is
 * optional, so a missing answer stays missing rather than becoming a guess.
 */
export function quizPrefillFor(
  question: BusinessFollowUp,
  quiz: Readonly<Record<string, unknown>>,
): string {
  if (question.id === "permits" && typeof quiz["e_permits"] === "boolean")
    return quiz["e_permits"]
      ? "The required permits or licenses are in hand."
      : "No required permits or licenses yet.";
  if (question.id === "documents") {
    const keys = ["e_license", "e_ein", "e_bank", "e_insurance"] as const;
    const values = keys.map((key) => quiz[key]);
    if (values.every((value) => value === true))
      return "Registration, EIN, bank account, and insurance";
    if (quiz["e_license"] === true && quiz["e_ein"] === true) return "Registration and EIN";
    if (quiz["e_ein"] === true) return "EIN only";
    if (values.every((value) => value === false)) return "None yet";
  }
  return "";
}

export function answersWithQuizPrefills(
  answers: readonly BusinessAnswer[],
  questions: readonly BusinessFollowUp[],
  quiz: Readonly<Record<string, unknown>>,
): BusinessAnswer[] {
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  for (const question of questions) {
    if (byId.has(question.id)) continue;
    const answer = quizPrefillFor(question, quiz);
    if (!answer) continue;
    byId.set(question.id, {
      id: question.id,
      label: question.label,
      question: question.question,
      answer,
    });
  }
  return [...byId.values()];
}

/** One fact line per answer, clipped to the same 300-character limit as studio facts. */
export function businessFactLines(answers: readonly BusinessAnswer[]): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const answer of answers) {
    const label = clean(answer.label);
    const value = clean(answer.answer);
    if (!label || !value || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    lines.push(`${label}: ${value.slice(0, Math.max(40, 300 - label.length - 2))}`);
  }
  return lines;
}

/** Read the saved metadata without trusting its shape. */
export function businessAnswersFromMetadata(value: unknown): BusinessAnswer[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const answers: BusinessAnswer[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record["id"] === "string" ? record["id"].trim() : "";
    const label = typeof record["label"] === "string" ? record["label"].trim() : "";
    const answer = typeof record["answer"] === "string" ? record["answer"].trim() : "";
    if (!id || !label || !answer || seen.has(id)) continue;
    seen.add(id);
    answers.push({
      id: id.slice(0, 80),
      label: label.slice(0, 120),
      question: typeof record["question"] === "string" ? record["question"].slice(0, 300) : label,
      answer: answer.slice(0, 1000),
    });
    if (answers.length === 8) break;
  }
  return answers;
}
