/**
 * The questions a grant writer asks before drafting, split by business stage.
 *
 * These are prompts, not facts. An answer is saved only when the applicant
 * types it, and every answer is sent to the writer as the applicant's own
 * fact. The list deliberately asks for the funder's 990-PF history and local
 * need data instead of pretending AutoGrant can infer either one.
 */

import { businessStageFromLifecycle } from "@/lib/business-stage";

export type ReadinessTrack = "pre_launch" | "new" | "established";

export type ReadinessQuestion = {
  id: string;
  /** Prefix used when the answer is saved as one fact line. */
  label: string;
  question: string;
  help: string;
  placeholder: string;
  kind: "text" | "choice";
  choices?: readonly string[];
};

export type ReadinessDocument = {
  name: string;
  note: string;
  /** What to do when the applicant does not have the document. */
  alternative: string;
};

export type ReadinessSource = {
  label: string;
  url: string;
  note: string;
};

export function readinessTrackFor(
  stage: string | undefined,
  entityType?: string | undefined,
): ReadinessTrack {
  const lifecycle = businessStageFromLifecycle(stage);
  if (lifecycle === "early_business") return "new";
  const value = `${stage ?? ""} ${entityType ?? ""}`.toLowerCase();
  if (/pre[- ]?launch|idea|not (?:yet )?(?:registered|formed)|concept/u.test(value))
    return "pre_launch";
  if (/established|1\+|one year|more than (?:one|1) year|operating for/u.test(value))
    return "established";
  return "new";
}

export function readinessTrackLabel(track: ReadinessTrack): string {
  if (track === "pre_launch") return "Pre-launch";
  if (track === "established") return "Established Business (more than 1 year)";
  return "Early Business (1 year or less)";
}

export function readinessIntro(track: ReadinessTrack): string {
  if (track === "pre_launch")
    return "You do not need a finished business to apply. You do need a legal route, proof the founder can deliver, and early evidence. Answer what is true and skip what you do not know. AutoGrant will not fill a gap with an invented fact.";
  if (track === "established")
    return "Funders will check your track record, financial documents, and capacity. Use real numbers from your books. If a document does not exist yet, say so instead of estimating.";
  return "You have started operating. Funders will look for early customers, a real first-year plan, and proof this is more than an idea. Use dates and numbers.";
}

/** Short copy for the onboarding stage card, so the help changes with the stage. */
export function readinessNextStep(track: ReadinessTrack): string {
  if (track === "pre_launch")
    return "The Studio will ask for your legal route or fiscal sponsor, founder proof, pilot evidence, a first-year plan, local need data, and how you will deliver the work. It will not pretend you have years of financials.";
  if (track === "established")
    return "The Studio will ask for up to three years of financials, outcomes, financial documents, your indirect rate and match, local need data, and delivery capacity.";
  return "The Studio will ask for your registration and EIN, trading date, early customer evidence, a first-year plan, local need data, and delivery capacity.";
}

const commonQuestions: readonly ReadinessQuestion[] = [
  {
    id: "need-evidence",
    label: "Local need evidence",
    question:
      "What local data, survey results, waitlist numbers, or beneficiary statements show the need? Include the place, year, and source.",
    help: "Use a public source such as Census QuickFacts or ACS, BLS, or a local report, or your own records. Do not write “many” or “a lot”.",
    placeholder:
      "e.g. 18% of children in Linn County live in poverty (ACS 2023 5-year estimate, table S1701).",
    kind: "text",
  },
  {
    id: "people-delivery",
    label: "People served and delivery",
    question:
      "How many people, businesses, or households will you serve, over what period, and who runs the work day to day? What happens if that person leaves?",
    help: "Give the count and the basis. A capacity calculation or a waitlist is stronger than a guess. Name a backup or a written plan for continuity.",
    placeholder:
      "e.g. 60 families in year one, calculated from 5 intake slots a week; program lead plus a trained backup.",
    kind: "text",
  },
  {
    id: "budget-capacity",
    label: "Budget and capacity",
    question:
      "What is your current annual budget or revenue, and what share of it would this grant represent?",
    help: "A grant that is larger than the organization can manage is a capacity risk, not just a win. If you are pre-launch, give the first-year budget and label it a projection.",
    placeholder: "e.g. current annual budget $180,000; request $50,000, about 28% of the budget.",
    kind: "text",
  },
  {
    id: "plan-risk",
    label: "Biggest risk and the plan for it",
    question: "What is the biggest risk to this plan, and what will you do if it happens?",
    help: "Name one real risk: a delay, a cost, a hiring gap, or a partner who may not sign. Say the step you will take. A risk you already solved is not a risk.",
    placeholder:
      "e.g. oven delivery may slip 6 weeks; the quote has a 4-week lead time and a backup shared kitchen is reserved.",
    kind: "text",
  },
  {
    id: "confirmed-partners",
    label: "Confirmed partners",
    question: "Which partners have agreed in writing to a role, and what will each one do?",
    help: "Only list a partner that confirmed. A letter of support is not a commitment until the partner signs it. Do not write or sign a letter for a partner.",
    placeholder:
      "e.g. Cedar Rapids Food Bank will supply cold storage and a signed letter; no other partner is confirmed.",
    kind: "text",
  },
];

const stageQuestions: Record<ReadinessTrack, readonly ReadinessQuestion[]> = {
  pre_launch: [
    {
      id: "legal-route",
      label: "Legal route and fiscal sponsor",
      question:
        "How will you apply: as your own registered entity, through a fiscal sponsor, or through an eligible partner? Name the entity and say whether they agreed in writing.",
      help: "A fiscal sponsor can sometimes apply for a group without 501(c)(3) status, but only if the funder allows it. Get the agreement in writing. Do not claim a status you do not have.",
      placeholder:
        "e.g. applying through Example Community Foundation as fiscal sponsor; letter signed 2/2027.",
      kind: "text",
    },
    {
      id: "founder-proof",
      label: "Founder proof",
      question:
        "What have you done that proves you can deliver this? Include dates, your role, and the result.",
      help: "Relevant work, a pilot, a license, or a completed project can count. A title alone is not proof.",
      placeholder:
        "e.g. managed a 12-person kitchen for 4 years; ran a 6-week pop-up with $9,400 in sales in 2026.",
      kind: "text",
    },
    {
      id: "test-evidence",
      label: "Pilot or test evidence",
      question:
        "What have you tested, sold, or piloted? Give dates and numbers. If nothing yet, say what you will test first and how you will know it worked.",
      help: "A small real test is stronger than a large projection. If there is no test yet, write the first one and its success measure.",
      placeholder:
        "e.g. 3 weekend markets, 140 customers, $4,800 sales; next test is a 30-day preorder list.",
      kind: "text",
    },
    {
      id: "first-year-plan",
      label: "First-year money plan",
      question: "What are your first-year costs, projected revenue, and main assumptions?",
      help: "A simple list is enough. Label every projection as an estimate and show the arithmetic. Do not copy another business’s numbers.",
      placeholder:
        "e.g. costs $96,000 (equipment $38,000, rent $24,000, staff $28,000, other $6,000); revenue estimate $72,000 from 12 covers a day at $25.",
      kind: "text",
    },
  ],
  new: [
    {
      id: "legal-status",
      label: "Legal status and EIN",
      question: "What is your legal status, when did you register, and do you have an EIN?",
      help: "If you are not registered, say so. Do not invent a registration date or number. A fiscal sponsor may be an option for some programs.",
      placeholder: "e.g. LLC registered in Iowa on 4/2026; EIN received 5/2026.",
      kind: "text",
    },
    {
      id: "trading-history",
      label: "Trading history",
      question: "When did you start selling or operating, and what has changed since launch?",
      help: "Use the first paid sale or service date, not the idea date. Name the change that matters: customers, capacity, or a new location.",
      placeholder: "e.g. first sale 6/2026; now 22 repeat customers and one part-time employee.",
      kind: "text",
    },
    {
      id: "customer-evidence",
      label: "Early customer evidence",
      question:
        "What sales, customers, waitlist, or pilot results can you document? Give the period and the numbers.",
      help: "Receipts, booking records, surveys, and signed purchase orders are evidence. A verbal compliment is not a number.",
      placeholder: "e.g. 48 orders and $6,200 in sales from 9/2026 to 12/2026; 31-person waitlist.",
      kind: "text",
    },
    {
      id: "first-year-plan",
      label: "First-year money plan",
      question: "What are your first-year costs, projected revenue, and main assumptions?",
      help: "A simple list is enough. Label every projection as an estimate and show the arithmetic. Do not copy another business’s numbers.",
      placeholder:
        "e.g. costs $96,000 (equipment $38,000, rent $24,000, staff $28,000, other $6,000); revenue estimate $72,000 from 12 covers a day at $25.",
      kind: "text",
    },
  ],
  established: [
    {
      id: "operating-history",
      label: "Operating history and financials",
      question:
        "How many years have you operated, and what were your revenue and expenses in each of the last three years?",
      help: "Use your books or tax returns. If a year is not final, say so. Do not combine years or round away a loss.",
      placeholder:
        "e.g. 8 years; 2023 revenue $410,000 / expenses $388,000; 2024 $445,000 / $421,000; 2025 $472,000 / $439,000.",
      kind: "text",
    },
    {
      id: "outcomes",
      label: "Outcomes",
      question:
        "What outcomes did you achieve in the last one to three years? Give the number, the period, and how you measured it.",
      help: "Outcomes are changes for the people you serve, not activities or outputs. Do not claim a result you cannot document.",
      placeholder:
        "e.g. 74 of 100 participants kept a job for 6 months in 2025, measured by employer verification.",
      kind: "text",
    },
    {
      id: "financial-documents",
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
    },
    {
      id: "indirect-match",
      label: "Indirect cost rate and match",
      question:
        "What indirect cost rate will you use, and what cash or in-kind match is confirmed in writing?",
      help: "A negotiated rate (NICRA) or the 10% de minimis rate is allowed only when the funder permits it. Match must be documented; do not count an informal promise.",
      placeholder:
        "e.g. 10% de minimis rate on a $120,000 MTDC base; $15,000 cash match confirmed by board resolution.",
      kind: "text",
    },
  ],
};

/**
 * Stage-specific questions come first so the interview does not feel identical
 * to a pre-launch founder and an established operator. The common questions
 * then cover the evidence every funder will look for.
 */
export function readinessQuestionsFor(track: ReadinessTrack): readonly ReadinessQuestion[] {
  return [...stageQuestions[track], ...commonQuestions];
}

export function readinessDocumentsFor(track: ReadinessTrack): readonly ReadinessDocument[] {
  if (track === "established")
    return [
      {
        name: "Formation document and proof of good standing",
        note: "Articles, certificate, or the state registry record.",
        alternative:
          "If the record is missing, request a current copy from the state before you apply. Do not recreate it.",
      },
      {
        name: "EIN confirmation (CP-575 or IRS letter)",
        note: "The IRS notice that shows the legal name and EIN.",
        alternative:
          "If you cannot find it, request a letter from the IRS. Do not guess or share an EIN in a draft.",
      },
      {
        name: "Last two to three years of financial statements",
        note: "Profit and loss, balance sheet, and any audit or review.",
        alternative:
          "If you do not have audited statements, ask whether a review, compilation, or internal statements are accepted. Do not create an audit.",
      },
      {
        name: "Audit, review, or compilation (only if required)",
        note: "Some funders require one; many do not.",
        alternative:
          "Check the notice first. If it requires an audit and you do not have one, ask about a waiver or a smaller grant before you pay for an audit. Do not create an audit.",
      },
      {
        name: "IRS Form 990 or tax return (if applicable)",
        note: "For nonprofits, the last filed 990; for a business, the required return.",
        alternative:
          "If the funder accepts another financial statement, provide that. Never submit a return you did not file.",
      },
      {
        name: "Current annual budget",
        note: "Revenue and expenses for the current year.",
        alternative:
          "Use a board-approved budget or a signed internal budget. Label it as unaudited if it is.",
      },
      {
        name: "Outcomes report with numbers",
        note: "Results for the people served, with the period and method.",
        alternative:
          "If you have no formal report, use program records and say they are internal. Do not invent an evaluation.",
      },
      {
        name: "Staff résumés and board list",
        note: "The people who will deliver and govern the work.",
        alternative:
          "If a role is open, name the hiring plan and the interim lead. Do not list a person who has not agreed.",
      },
      {
        name: "Insurance certificate",
        note: "General liability or the coverage the notice requires.",
        alternative:
          "Ask the funder whether coverage can be obtained after award. Do not claim coverage you do not have.",
      },
      {
        name: "SAM.gov registration (federal only)",
        note: "An active registration and UEI for federal awards.",
        alternative:
          "Start at SAM.gov early. A UEI alone is not an active SAM registration, and an inactive registration can disqualify a federal application.",
      },
      {
        name: "Negotiated indirect cost rate or de minimis election",
        note: "A NICRA or a documented 10% de minimis election, when allowed.",
        alternative:
          "If you have no rate, ask the funder whether the 10% de minimis rate is allowed. Do not add indirect costs the notice prohibits.",
      },
      {
        name: "Match commitment letters",
        note: "Signed cash or in-kind commitments.",
        alternative:
          "Ask each source for a signed letter that states the amount, form, and period. An informal promise is not match.",
      },
    ];

  if (track === "new")
    return [
      {
        name: "Formation document and EIN",
        note: "The state filing and the IRS EIN notice.",
        alternative:
          "If you are not registered, ask whether a fiscal sponsor or eligible partner can apply. Do not claim a registration you do not have.",
      },
      {
        name: "Twelve-month profit and loss or sales records",
        note: "What you have earned and spent since launch.",
        alternative:
          "Use bank statements, invoices, and receipts. If the period is short, say so and give the exact dates.",
      },
      {
        name: "Founder résumé or bio",
        note: "Relevant work, licenses, and results with dates.",
        alternative:
          "If you have no grant history, show the work that proves you can deliver. Do not invent credentials.",
      },
      {
        name: "Twelve-month projections with assumptions",
        note: "Costs, revenue, and the arithmetic behind them.",
        alternative:
          "Label the numbers as estimates and show the basis. A simple spreadsheet is enough.",
      },
      {
        name: "Customer or pilot evidence",
        note: "Sales, bookings, waitlists, surveys, or a pilot result.",
        alternative:
          "If you have none, describe the first test and its success measure. Do not describe a test that did not happen.",
      },
      {
        name: "Partner letters",
        note: "Signed letters from partners who will actually help.",
        alternative:
          "Ask each partner for a letter on their letterhead. Do not write or sign it for them.",
      },
      {
        name: "SAM.gov registration (federal only)",
        note: "An active registration and UEI for federal awards.",
        alternative: "Start at SAM.gov early. A UEI alone is not an active SAM registration.",
      },
    ];

  return [
    {
      name: "EIN confirmation (CP-575 or IRS letter)",
      note: "The IRS notice that shows the legal name and EIN.",
      alternative:
        "If you do not have an EIN, apply for one before you submit. It is free. Do not invent a number.",
    },
    {
      name: "Formation document or fiscal-sponsor letter",
      note: "Your state filing, or a written agreement with a fiscal sponsor.",
      alternative:
        "If you are not registered, ask whether a fiscal sponsor or eligible partner can apply. Get the letter before you write the application.",
    },
    {
      name: "Founder résumé or bio",
      note: "Relevant work, licenses, and results with dates.",
      alternative:
        "If you have no grant history, show the work that proves you can deliver. Do not invent credentials.",
    },
    {
      name: "Twelve-month projections with assumptions",
      note: "Costs, revenue, and the arithmetic behind them.",
      alternative:
        "Label the numbers as estimates and show the basis. A simple spreadsheet is enough.",
    },
    {
      name: "Pilot, sales, or waitlist evidence",
      note: "Receipts, sign-ups, surveys, or test results.",
      alternative:
        "If you have none, describe the first test and its success measure. Do not describe a test that did not happen.",
    },
    {
      name: "Partner letters",
      note: "Signed letters from partners who will actually help.",
      alternative:
        "Ask each partner for a letter on their letterhead. Do not write or sign it for them.",
    },
    {
      name: "SAM.gov registration (federal only)",
      note: "An active registration and UEI for federal awards.",
      alternative: "Start at SAM.gov early. A UEI alone is not an active SAM registration.",
    },
  ];
}

export const readinessSources: readonly ReadinessSource[] = [
  {
    label: "Census QuickFacts",
    url: "https://www.census.gov/quickfacts/",
    note: "Population, income, poverty, and business counts for a place.",
  },
  {
    label: "Census ACS tables",
    url: "https://data.census.gov/",
    note: "Detailed tables with a named geography and year.",
  },
  {
    label: "Bureau of Labor Statistics",
    url: "https://www.bls.gov/data/",
    note: "Employment, unemployment, and wage data.",
  },
  {
    label: "ProPublica Nonprofit Explorer",
    url: "https://projects.propublica.org/nonprofits/",
    note: "IRS Form 990 and 990-PF filings.",
  },
  {
    label: "IRS Tax Exempt Organization Search",
    url: "https://apps.irs.gov/app/eos/",
    note: "Confirm a nonprofit’s status and filings.",
  },
  {
    label: "SAM.gov",
    url: "https://sam.gov/",
    note: "Federal registration and UEI.",
  },
];
