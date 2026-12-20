import { findCountryInText, parseLocation, stateCodeFromLocation } from "@/lib/grants-gov/rules";

/**
 * A non-dilutive funding plan.
 *
 * The applicant asked for money that does not have to be paid back and does not
 * take ownership. This module therefore contains grants, prizes, fellowships,
 * project-preparation grants, and research grants only. Loans, guarantees,
 * equity, royalties, offtake prepayments, and forgivable loans are deliberately
 * excluded and listed with the reason, so the app never dresses a repayable
 * instrument up as a grant.
 *
 * Program facts were checked against the provider's own page in December 2026.
 * Amounts and terms change; the UI presents this as guidance, never as an award
 * or a commitment.
 */

export type FundingArchetype =
  "capital_intensive" | "innovation" | "main_street" | "services" | "nonprofit";

export type NonDilutiveKind =
  | "grant"
  | "prize"
  | "fellowship"
  | "project_preparation"
  | "research_grant"
  | "technical_assistance";

export type NonDilutivePriority = "primary" | "supporting" | "conditional";

export type NonDilutiveInstrument = {
  id: string;
  name: string;
  provider: string;
  /** Official provider page; absent when the program is the in-app matched list. */
  url?: string;
  kind: NonDilutiveKind;
  priority: NonDilutivePriority;
  range: string;
  funds: string;
  why: string;
  requirements: string[];
  /** Conditions that are not repayment but still cost money or time. */
  conditions: string[];
  caution: string;
  /** This plan contains no repayable instrument. */
  repayable: false;
  /** This plan contains no instrument that takes ownership. */
  dilutive: false;
};

export type NonDilutiveUse = {
  purpose: string;
  fit: string;
  amount: string;
  note: string;
};

export type ExcludedFunding = {
  name: string;
  reason: string;
};

export type NonDilutivePlan = {
  archetype: FundingArchetype;
  archetypeLabel: string;
  headline: string;
  verdict: string;
  grantRole: string;
  targetAmount: number | null;
  overseasProject: string | null;
  uses: NonDilutiveUse[];
  instruments: NonDilutiveInstrument[];
  excluded: ExcludedFunding[];
  nextSteps: string[];
  cautions: string[];
  localHelp: { name: string; url: string; detail: string } | null;
};

export type NonDilutiveProfile = {
  industry: string;
  fundingGoal: string | number | null | undefined;
  location: string;
  entityType: string;
  lifecycleStage: string;
  fundingPurpose?: string | null;
  projectName?: string | null;
};

const USTDA: NonDilutiveInstrument = {
  id: "ustda",
  name: "USTDA project-preparation grant",
  provider: "U.S. Trade and Development Agency",
  url: "https://ustda.gov/work/propose-a-project",
  kind: "project_preparation",
  priority: "conditional",
  range:
    "Grant funding for feasibility studies, technical assistance, and pilot projects performed by a U.S. contractor",
  funds:
    "The upfront technical work that helps an overseas infrastructure project reach financial close.",
  why: "This is a grant, not a loan: USTDA pays a U.S. contractor for the study and does not take equity or require repayment.",
  requirements: [
    "An eligible overseas project sponsor or partner",
    "A project in a USTDA-eligible emerging market",
    "A U.S. contractor to perform the study or technical assistance",
    "Project preparation is genuinely needed before financial close",
  ],
  conditions: [
    "The study is performed by a U.S. contractor; USTDA does not fund equipment, construction, or implementation.",
    "The project must fit USTDA's sector and country priorities; mining is not an automatic fit.",
    "USTDA sets the eligible grantee and sponsor structure for each project.",
  ],
  repayable: false,
  dilutive: false,
  caution:
    "USTDA pays for the study, not the mine. It requires an eligible overseas sponsor, a U.S. contractor, and a project that fits USTDA's infrastructure and country priorities.",
};

const MATCHED_GRANTS: NonDilutiveInstrument = {
  id: "matched-grants",
  name: "Matched small-business grants and prizes",
  provider: "Corporate, foundation, and public programs in AutoGrant's directory",
  kind: "grant",
  priority: "supporting",
  range: "Typically $1,000–$25,000 per award; a few reach $50,000",
  funds:
    "Working capital, equipment, marketing, certification, and founder support for the U.S. operation.",
  why: "These are the programs AutoGrant matches and drafts. They do not have to be repaid and do not take equity.",
  requirements: [
    "U.S.-registered for-profit for most programs",
    "Program-specific demographic, revenue, stage, or location rules",
    "A short application and use-of-funds plan",
  ],
  conditions: [
    "AutoGrant leaves programs with an application fee out of its active matches.",
    "Use-of-funds, reporting, and eligibility rules apply.",
    "A grant to a for-profit may be taxable.",
  ],
  repayable: false,
  dilutive: false,
  caution:
    "Application fees and prizes are not government grants. Check the official rules. Do not pay a finder who promises an award.",
};

const SBIR: NonDilutiveInstrument = {
  id: "sbir",
  name: "SBIR / STTR research grant",
  provider: "Federal agencies through SBIR.gov",
  url: "https://www.sbir.gov",
  kind: "research_grant",
  priority: "conditional",
  range: "Agency-specific Phase I and Phase II awards",
  funds:
    "Research and development with commercial potential, not construction or routine extraction.",
  why: "SBIR/STTR is non-dilutive: the agency pays for the research and does not take equity or require repayment.",
  requirements: [
    "U.S. small business",
    "An innovative technology and research plan",
    "A matching agency solicitation topic",
    "SAM.gov registration and the agency's proposal format",
  ],
  conditions: [
    "The work must fit a published solicitation topic.",
    "Some agencies require cost share or matching; read the notice.",
  ],
  repayable: false,
  dilutive: false,
  caution:
    "Only a genuine R&D project fits. A mine's construction is not an SBIR project, even when the company uses new equipment.",
};

const FEDERAL_MINERALS: NonDilutiveInstrument = {
  id: "federal-minerals-grants",
  name: "Federal critical-minerals and mineral-recovery grants",
  provider: "U.S. federal agencies, listed on Grants.gov",
  url: "https://www.grants.gov",
  kind: "grant",
  priority: "conditional",
  range: "Agency-specific; many are research or pilot awards and some require cost share",
  funds: "Research, pilot testing, and technology development — not mine construction.",
  why: "Critical-minerals and mineral-recovery funding is the closest federal grant category to a mining project, and it does not have to be repaid.",
  requirements: [
    "A current federal solicitation that matches the project",
    "A research or pilot scope, not construction",
    "SAM.gov UEI and the agency's application package",
    "Cost share when the notice requires it",
  ],
  conditions: [
    "Read whether the award is a grant, cooperative agreement, or contract.",
    "Cost share, if required, is your cash — not a loan.",
  ],
  repayable: false,
  dilutive: false,
  caution:
    "Most of these awards fund research or a pilot, not a producing mine. If the notice requires cost share, confirm you can fund it before applying.",
};

const FOUNDATION_GRANTS: NonDilutiveInstrument = {
  id: "foundation-grants",
  name: "Foundation and government grants",
  provider: "Private foundations and public agencies",
  url: "https://www.grants.gov",
  kind: "grant",
  priority: "primary",
  range: "Program-specific; often restricted to a project or program budget",
  funds: "Program delivery, capacity, evaluation, and sometimes capital improvements.",
  why: "These grants do not have to be repaid and do not take ownership; they fund the approved program.",
  requirements: [
    "501(c)(3) status or an eligible fiscal sponsor",
    "Program budget, outcomes, and evaluation plan",
    "The funder's own application and reporting requirements",
  ],
  conditions: [
    "Restricted to the approved program budget.",
    "Reporting and audit requirements apply.",
  ],
  repayable: false,
  dilutive: false,
  caution:
    "Restricted money: spend it on the approved program, keep the receipts, and file the report.",
};

const SBDC: NonDilutiveInstrument = {
  id: "sbdc",
  name: "Free SBDC grant-package review",
  provider: "America's SBDC Iowa",
  url: "https://iowasbdc.org/locations/",
  kind: "technical_assistance",
  priority: "supporting",
  range: "Free, confidential counseling",
  funds:
    "Business planning, cash-flow projections, market research, and review of a grant application.",
  why: "Free help to prepare a stronger application. There is nothing to repay because it is counseling, not capital.",
  requirements: ["Request counseling through iowasbdc.org"],
  conditions: ["Counseling is free; it does not guarantee an award."],
  repayable: false,
  dilutive: false,
  caution: "Counseling is not capital and does not guarantee a grant.",
};

const ARCHETYPE_LABEL: Record<FundingArchetype, string> = {
  capital_intensive: "Capital-intensive project",
  innovation: "Innovation / R&D",
  main_street: "Main-street business",
  services: "Service business",
  nonprofit: "Nonprofit",
};

const EXCLUDED_COMMON: ExcludedFunding[] = [
  { name: "SBA 7(a), 504, and microloans", reason: "Loans that must be repaid." },
  { name: "Bank loans, lines of credit, and CDFI loans", reason: "Must be repaid." },
  { name: "Equipment and vendor financing", reason: "Debt secured by the equipment." },
  { name: "Strategic equity", reason: "Sells ownership; dilutive." },
  { name: "Forgivable loans", reason: "Can become repayable if the conditions are missed." },
];

const EXCLUDED_CAPITAL_INTENSIVE: ExcludedFunding[] = [
  { name: "DFC project debt and guarantees", reason: "Must be repaid." },
  { name: "EXIM guarantees and insurance", reason: "Supports financing that must be repaid." },
  {
    name: "Offtake prepayment, royalty, and streaming",
    reason: "Repaid in product or tied to future production.",
  },
];

const EXCLUDED_IOWA: ExcludedFunding[] = [
  {
    name: "Iowa POCR, Demonstration Fund, Innovation Acceleration Fund, and TSB financing",
    reason: "Loans, loan guarantees, or royalty arrangements that must be repaid.",
  },
  {
    name: "Iowa energy-saving and revolving loan programs",
    reason: "Loans that must be repaid.",
  },
  {
    name: "Iowa SSBCI collateral support",
    reason: "Supports a loan that must be repaid; it cannot accompany an SBA-guaranteed loan.",
  },
  {
    name: "ECICOG, Iowa Microloan, and Cedar Rapids revolving funds",
    reason: "Loans that must be repaid.",
  },
];

function parseAmount(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  const parsed = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function detectArchetype(profile: NonDilutiveProfile): FundingArchetype {
  const text = [profile.industry, profile.fundingPurpose, profile.projectName]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const entity = profile.entityType.toLowerCase();
  if (/501|nonprofit|non-profit|church|fiscal sponsor/.test(entity)) return "nonprofit";
  if (
    /\b(mining|mineral|extraction|quarry|gold|copper|diamond|rare earth|bauxite|iron ore)\b/.test(
      text,
    ) ||
    /\b(manufactur|industrial|energy|construction|agriculture|farm|logging|timber)\b/.test(text)
  ) {
    return "capital_intensive";
  }
  if (
    /\b(software|saas|artificial intelligence|ai|technology|tech|biotech|bioscience|research|r&d|platform|app|data)\b/.test(
      text,
    )
  ) {
    return "innovation";
  }
  if (
    /\b(bakery|restaurant|food|cafe|coffee|retail|shop|store|salon|barber|hospitality|hotel|florist|boutique)\b/.test(
      text,
    )
  ) {
    return "main_street";
  }
  return "services";
}

function localHelpFor(profile: NonDilutiveProfile): NonDilutivePlan["localHelp"] {
  if (stateCodeFromLocation(profile.location) !== "IA") return null;
  if (parseLocation(profile.location).city.toLowerCase() !== "cedar rapids") {
    return {
      name: "America's SBDC Iowa",
      url: "https://iowasbdc.org/locations/",
      detail:
        "Free, confidential counseling through 15 regional centers across all 99 Iowa counties, including grant-package review and cash-flow projections.",
    };
  }
  return {
    name: "Kirkwood SBDC — Cedar Rapids",
    url: "https://iowasbdc.org/locations/kirkwood",
    detail:
      "Free, confidential counseling at 101 50th Ave SW for Benton, Jones, and Linn counties: grant-package review, business planning, cash-flow projections, and market research.",
  };
}

function usesFor(archetype: FundingArchetype, overseasProject: string | null): NonDilutiveUse[] {
  if (archetype === "capital_intensive") {
    const study: NonDilutiveUse = overseasProject
      ? {
          purpose: "Feasibility, resource, and environmental study",
          fit: "USTDA project-preparation grant",
          amount: "Study cost, paid to a U.S. contractor",
          note: "A grant, not a loan; it requires an eligible overseas sponsor.",
        }
      : {
          purpose: "Feasibility, resource, and environmental study",
          fit: "Not available on a non-dilutive basis",
          amount: "—",
          note: "No project-preparation grant in this plan fits a domestic site; a study is owner-funded unless a specific agency grant says otherwise.",
        };
    return [
      study,
      {
        purpose: "Working capital, equipment, and marketing",
        fit: "Matched small-business grants and prizes",
        amount: "Typically $1,000–$25,000 per award",
        note: "No repayment; fees and use-of-funds rules vary.",
      },
      {
        purpose: "Genuine R&D or a pilot technology",
        fit: "SBIR/STTR or a federal critical-minerals grant",
        amount: "Agency-specific",
        note: "No repayment; cost share may apply.",
      },
      {
        purpose: "Mine construction",
        fit: "Not available on a non-dilutive basis",
        amount: "—",
        note: "No grant in this plan funds construction. If you rule out debt and equity, this remains a gap.",
      },
    ];
  }
  if (archetype === "innovation") {
    return [
      {
        purpose: "Research and prototype",
        fit: "SBIR/STTR",
        amount: "Agency-specific Phase I award",
        note: "No repayment and no equity; the work must fit a solicitation topic.",
      },
      {
        purpose: "Commercialization and hiring",
        fit: "Matched grants and prizes",
        amount: "Typically $1,000–$25,000",
        note: "No repayment; use-of-funds rules apply.",
      },
      {
        purpose: "Working capital",
        fit: "Matched grants and prizes",
        amount: "Award-dependent",
        note: "Small and competitive; plan a cash buffer.",
      },
      {
        purpose: "Scale beyond a grant",
        fit: "Not available on a non-dilutive basis",
        amount: "—",
        note: "Growth capital usually means a loan or equity, which this plan excludes.",
      },
    ];
  }
  if (archetype === "nonprofit") {
    return [
      {
        purpose: "Program delivery",
        fit: "Foundation and government grants",
        amount: "Program-specific",
        note: "No repayment; restricted to the approved program.",
      },
      {
        purpose: "Capacity and evaluation",
        fit: "Foundation and government grants",
        amount: "Program-specific",
        note: "No repayment; reporting is required.",
      },
      {
        purpose: "Capital improvements",
        fit: "Some foundation or public grants",
        amount: "Program-specific",
        note: "Check whether the funder allows capital costs.",
      },
      {
        purpose: "Operating reserve",
        fit: "Rarely grant-funded",
        amount: "—",
        note: "Build it from earned revenue or unrestricted gifts.",
      },
    ];
  }
  return [
    {
      purpose: "Equipment and build-out",
      fit: "Matched grants and prizes",
      amount: "Typically $1,000–$25,000 per award",
      note: "No repayment; get quotes before you apply.",
    },
    {
      purpose: "Working capital",
      fit: "Matched grants and prizes",
      amount: "Award-dependent",
      note: "No repayment; keep six months of expenses in the plan.",
    },
    {
      purpose: "Training, certification, and marketing",
      fit: "Matched grants and free SBDC counseling",
      amount: "Award-dependent",
      note: "No repayment.",
    },
    {
      purpose: "The whole project",
      fit: "Not available on a non-dilutive basis",
      amount: "—",
      note: "Grants rarely cover the full build-out; the rest is owner equity or a loan, which this plan excludes.",
    },
  ];
}

export function buildNonDilutivePlan(profile: NonDilutiveProfile): NonDilutivePlan {
  const archetype = detectArchetype(profile);
  const text = [profile.industry, profile.fundingPurpose, profile.projectName]
    .filter(Boolean)
    .join(" ");
  const overseas = findCountryInText(text);
  const targetAmount = parseAmount(profile.fundingGoal);
  const isIowa = stateCodeFromLocation(profile.location) === "IA";
  const isCedarRapids = parseLocation(profile.location).city.toLowerCase() === "cedar rapids";

  const instruments: NonDilutiveInstrument[] = [];
  const add = (instrument: NonDilutiveInstrument) => {
    if (!instruments.some((existing) => existing.id === instrument.id))
      instruments.push(instrument);
  };

  if (archetype === "capital_intensive") {
    if (overseas) add(USTDA);
    add(MATCHED_GRANTS);
    add({ ...SBIR, priority: "conditional" });
    add(FEDERAL_MINERALS);
    if (isIowa) add(SBDC);
  } else if (archetype === "innovation") {
    add({ ...SBIR, priority: "primary" });
    add({ ...MATCHED_GRANTS, priority: "supporting" });
    if (isIowa) add(SBDC);
  } else if (archetype === "nonprofit") {
    add(FOUNDATION_GRANTS);
    if (isIowa) add(SBDC);
  } else {
    add({ ...MATCHED_GRANTS, priority: "primary" });
    if (isIowa) add(SBDC);
  }

  const excluded = [
    ...EXCLUDED_COMMON,
    ...(archetype === "capital_intensive" ? EXCLUDED_CAPITAL_INTENSIVE : []),
    ...(isIowa ? EXCLUDED_IOWA : []),
  ].filter(
    (item, index, all) => all.findIndex((candidate) => candidate.name === item.name) === index,
  );

  const headline =
    archetype === "capital_intensive"
      ? overseas
        ? `Non-dilutive only: a potential study grant and the operating business can be grant-funded; the ${overseas.name} mine construction cannot.`
        : "Non-dilutive only: grants can fund working capital and R&D, not the construction."
      : archetype === "innovation"
        ? "Non-dilutive only: research grants and prizes, with nothing repaid and no equity given up."
        : archetype === "nonprofit"
          ? "Non-dilutive only: foundation and government grants for the program."
          : "Non-dilutive only: grants and prizes for equipment, hiring, and working capital.";

  const verdict =
    archetype === "capital_intensive"
      ? overseas
        ? `Every loan, guarantee, equity, royalty, and offtake prepayment is excluded. What remains does not have to be paid back and does not dilute ownership. For a project in ${overseas.name}, that means USTDA for the feasibility study if the project fits its infrastructure mandate, the matched small-business grants for the operating business, and SBIR/STTR or federal critical-minerals grants only if there is a genuine R&D project. Construction remains a gap unless you later allow repayable capital.`
        : "Every loan, guarantee, equity, royalty, and offtake prepayment is excluded. What remains does not have to be paid back and does not dilute ownership: the matched small-business grants and, only if the project has a genuine research component, a federal research grant. Construction remains a gap unless you later allow repayable capital."
      : archetype === "innovation"
        ? "SBIR/STTR and program grants are non-dilutive: no repayment and no equity. They fund research and milestones, not hiring at scale; that gap would need a loan or equity, which this plan excludes."
        : archetype === "nonprofit"
          ? "Foundation and government grants are non-dilutive, but they are restricted to the approved program and often reimbursed slowly. Keep an operating reserve outside the grant budget."
          : "Every loan is excluded. What remains is grants and prizes: smaller, slower, and competitive, but not repaid. Use them for equipment, build-out, and working capital; the rest has to come from owner equity or a loan, which this plan does not include.";

  const grantRole =
    archetype === "capital_intensive"
      ? "All instruments in this plan are non-dilutive. Cost share is not repayment, but it is cash you must put in. Grants can fund the study, working capital, equipment, and a genuine R&D pilot; they cannot fund mine construction."
      : "All instruments in this plan are non-dilutive. Cost share is not repayment, but it is cash you must put in; check every program's conditions before applying.";

  const nextSteps =
    archetype === "capital_intensive"
      ? [
          "List the costs a grant can legally pay for: the study, working capital, equipment, and R&D. Construction is not on that list.",
          ...(overseas
            ? [
                "For the study, confirm an eligible in-country sponsor and a U.S. contractor, then approach USTDA.",
              ]
            : [
                "For a domestic study, search Grants.gov for an agency grant that matches; most mine studies are owner-funded.",
              ]),
          "Apply to the matched non-dilutive grants and prizes for the operating business; track every fee and deadline.",
          "If there is a genuine R&D component, find an SBIR/STTR topic and a federal critical-minerals grant.",
          "Keep the U.S. entity, EIN, and SAM.gov UEI current.",
          "Do not sign a loan, equity, royalty, or offtake prepayment if you intend to stay non-dilutive.",
          "Build a sources-and-uses table that separates grant-eligible costs from construction.",
          isCedarRapids
            ? "Ask the Kirkwood SBDC in Cedar Rapids to review the grant package before you submit."
            : "Ask your local SBDC to review the grant package before you submit.",
        ]
      : archetype === "innovation"
        ? [
            "Check the current SBIR/STTR solicitation topics at the agencies that fund your technology.",
            "Build the technical narrative, commercialization plan, and cost proposal before the window closes.",
            "Register in SAM.gov and get a UEI; most federal agencies require it.",
            "Apply to the matched grants and prizes for working capital and commercialization.",
            "Do not sell equity or sign a loan if you intend to stay non-dilutive.",
          ]
        : archetype === "nonprofit"
          ? [
              "Confirm 501(c)(3) status or sign a fiscal-sponsorship agreement.",
              "Build a program budget with outcomes and an evaluation plan.",
              "Apply to foundation and government grants that match the program, not general overhead.",
              "Keep an operating reserve for reimbursement gaps.",
            ]
          : [
              "Write the business plan and three-year projections.",
              "Get equipment quotes and a lease or build-out estimate.",
              "Apply to the matched grants and prizes; track every deadline and fee.",
              "Confirm the city and state permits and licenses the business needs.",
              "Ask the SBDC to review the application before you submit.",
              "Do not take a loan if you intend to stay non-dilutive; the excluded list shows what that rules out.",
            ];

  const cautions = [
    "Non-dilutive does not mean unconditional: use-of-funds, reporting, eligibility, and cost-share rules still apply.",
    "Cost share is your cash, not a loan; confirm you have it before applying.",
    "Application fees are cash out, not repayment; check the fee before you apply.",
    "A grant to a for-profit may be taxable; confirm the treatment with a tax adviser.",
    "Listed amounts are program ceilings, not awards. No grant is guaranteed.",
    "If a program asks you to repay money or give up equity, it is not in this plan.",
    "Do not upload unpublished assay data, material non-public information, or identity and bank details to an AI tool without authorization.",
  ];

  return {
    archetype,
    archetypeLabel: ARCHETYPE_LABEL[archetype],
    headline,
    verdict,
    grantRole,
    targetAmount,
    overseasProject: overseas?.name ?? null,
    uses: usesFor(archetype, overseas?.name ?? null),
    instruments,
    excluded,
    nextSteps,
    cautions,
    localHelp: localHelpFor(profile),
  };
}
