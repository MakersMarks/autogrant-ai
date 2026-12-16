import { businessCategoryLabel } from "@/lib/grants/business-categories";
import type { QuizAnswers } from "./types";

/**
 * Turns raw quiz answers into the three things the rest of the app consumes:
 * matching tags (the same vocabulary grants-gov/rules.ts canonicalizes), a
 * patch for the applicant's profile, and short factual notes a proposal prompt
 * may state. Nothing here invents a fact: an unanswered question contributes
 * nothing, and the notes are always labelled self-reported.
 */

export type DerivedProfilePatch = {
  project_name?: string;
  industry?: string;
  lifecycle_stage?: string;
  location?: string;
  funding_goal?: string;
  funding_purpose?: string;
  entity_type?: string;
};

export type DisclosureTopic = "justice" | "legal";

/**
 * A sensitive fact and the kind of question that may ask for it. These never go
 * into `documentNotes`: the drafting path releases them only when the notice's
 * own text asks about that topic.
 */
export type DisclosureNote = { topic: DisclosureTopic; text: string };

export type QuizOutcome = {
  demographics: string[];
  profilePatch: DerivedProfilePatch;
  documentNotes: string[];
  disclosureNotes: DisclosureNote[];
  missingEvidence: string[];
};

/** Ownership answer that already clears a "minority-owned" requirement. */
const OWNERSHIP_TAGS: Record<string, readonly string[]> = {
  black: ["black_owned", "minority_owned"],
  hispanic: ["hispanic_owned", "minority_owned"],
  asian: ["asian_owned", "minority_owned"],
  native: ["indigenous_owned", "minority_owned"],
  pacific: ["pacific_islander_owned", "minority_owned"],
  mena: ["mena_owned", "minority_owned"],
  white: [],
  prefer_not: [],
};

const OWNERSHIP_LABELS: Record<string, string> = {
  black: "Black or African American",
  hispanic: "Hispanic or Latino",
  asian: "Asian",
  native: "Native American, Alaska Native or tribal",
  pacific: "Native Hawaiian or Pacific Islander",
  mena: "Middle Eastern or North African",
  white: "White",
  prefer_not: "not stated",
};

const STAGE_VALUES: Record<string, string> = {
  pre_launch: "Idea / Pre-Launch",
  startup: "New Startup / Creator (Under 1 Year)",
  established: "Established Business (1+ Years)",
};

const CAPITAL_LABELS: Record<string, string> = {
  equipment: "Equipment & Machinery",
  working_capital: "Working Capital & Payroll",
  real_estate: "Real Estate / Rent",
  r_and_d: "R&D / Prototype",
  community_program: "Community Program",
};

const EVIDENCE_LABELS: Record<string, string> = {
  e_license: "Business license or registration",
  e_ein: "EIN confirmation letter",
  e_bank: "Business bank statements",
  e_tax: "Business tax returns",
  e_financials: "Financial statements or projections",
  e_pitch: "Pitch deck or one-page summary",
  e_photo_id: "Government photo ID for the owner",
  e_contracts: "Signed contracts or purchase orders",
  e_letters: "Letters of support",
  e_lease: "Lease or proof of business address",
  e_patent: "Patent or IP documentation",
  e_insurance: "Business insurance certificate",
  e_permits: "Required permits or licenses",
  e_payroll: "Payroll records",
  e_quotes: "Equipment or vendor quotes",
  e_customer_refs: "Customer references",
  e_photos: "Photos of the business or product",
  e_website: "Website or social presence",
  e_media: "Press or media coverage",
  e_awards: "Prior awards or recognition",
};

function str(answers: QuizAnswers, id: string): string {
  const value = answers[id];
  return typeof value === "string" ? value.trim() : "";
}

function bool(answers: QuizAnswers, id: string): boolean {
  return answers[id] === true;
}

function num(answers: QuizAnswers, id: string): number | null {
  const value = answers[id];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function list(answers: QuizAnswers, id: string): string[] {
  const value = answers[id];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function deriveQuizOutcome(answers: QuizAnswers): QuizOutcome {
  const tags = new Set<string>();
  const notes: string[] = [];
  const disclosure: DisclosureNote[] = [];
  const missingEvidence: string[] = [];

  const ownership = str(answers, "i_ownership");
  for (const tag of OWNERSHIP_TAGS[ownership] ?? []) tags.add(tag);
  // The follow-up only exists for "more than one group"; it never replaces the
  // single majority answer, so no second 51% race question is ever inferred.
  for (const group of list(answers, "i_ownership_extra")) {
    for (const tag of OWNERSHIP_TAGS[group] ?? []) tags.add(tag);
  }
  if (ownership && ownership !== "prefer_not") {
    const label = OWNERSHIP_LABELS[ownership] ?? ownership;
    const extra = list(answers, "i_ownership_extra")
      .map((group) => OWNERSHIP_LABELS[group] ?? group)
      .filter((labelText) => labelText !== undefined);
    notes.push(
      extra.length
        ? `The owner identifies as ${label} and also as ${extra.join(" and ")}; together they hold 51% or more of the business (self-reported).`
        : `The owner identifies as ${label} and holds 51% or more of the business (self-reported).`,
    );
  }

  if (bool(answers, "i_woman")) {
    tags.add("women_owned");
    notes.push("The business is majority-owned by one or more women (self-reported).");
  }
  if (str(answers, "i_woman_cert") === "certified") {
    notes.push("Woman-owned certification is on file.");
  } else if (bool(answers, "i_woman")) {
    missingEvidence.push("Woman-owned business certification (WBENC or state equivalent)");
  }

  if (bool(answers, "i_veteran")) {
    tags.add("veteran_owned");
    const disabled = bool(answers, "i_veteran_disabled");
    notes.push(
      disabled
        ? "The owner is a service-disabled veteran (self-reported)."
        : "The owner is a veteran (self-reported).",
    );
    const era = str(answers, "i_veteran_era");
    if (era) notes.push(`The owner's service era is ${era}.`);
    if (!statusCoversCertification(answers)) {
      missingEvidence.push("Veteran status documentation (DD-214)");
    }
  }

  if (bool(answers, "i_spouse")) {
    tags.add("military_spouse_owned");
    notes.push("The owner is the spouse of a service member or veteran (self-reported).");
  }

  if (bool(answers, "i_immigrant")) {
    tags.add("immigrant_owned");
    const status = str(answers, "i_work_auth");
    const workAuthorized =
      status === "citizen" || status === "permanent_resident" || status === "work_visa";
    notes.push(
      workAuthorized
        ? "The owner is an immigrant and is authorized to work in the United States."
        : "The owner is an immigrant; work authorization must be confirmed before applying.",
    );
    if (!workAuthorized) missingEvidence.push("Proof of US work authorization");
    if (bool(answers, "i_first_gen")) {
      notes.push("The owner is a first-generation American.");
    }
  }

  if (bool(answers, "i_lgbtq")) {
    tags.add("lgbtq_owned");
    notes.push("The owner identifies as LGBTQ+ (self-reported).");
  }
  if (bool(answers, "i_student")) {
    tags.add("student_founder");
    notes.push("The owner is a student or recent graduate (self-reported).");
  }
  if (bool(answers, "i_disability")) {
    tags.add("disability_owned");
    notes.push("The owner identifies as neurodivergent or as a person with a disability.");
  }
  if (bool(answers, "i_tribal")) {
    tags.add("indigenous_owned");
    notes.push("The business is tribally owned or affiliated with a tribal enterprise.");
  }
  // Justice-system and legal answers are disclosures, not profile facts. A
  // founder told AutoGrant so it could match and prepare; a funder only hears
  // about it when the notice's own questions ask. Volunteering it in every
  // narrative would punish the applicant for answering honestly.
  const justice = str(answers, "j_justice_impacted");
  const mayDiscloseJustice = str(answers, "j_disclosure") !== "avoid";
  const justiceNotes: string[] = [];
  if (justice === "returning_citizen" || justice === "arrest_record") {
    tags.add("justice_impacted");
    justiceNotes.push(
      justice === "returning_citizen"
        ? "The founder is a returning citizen with lived experience of incarceration (self-reported)."
        : "The founder has an arrest or conviction record without incarceration (self-reported).",
    );
  } else if (justice === "family_member") {
    justiceNotes.push(
      "An immediate family member of the founder is justice-impacted (self-reported).",
    );
  }

  const supervision = str(answers, "j_supervision");
  if (supervision === "active") {
    justiceNotes.push("The founder is currently on parole, probation, or supervised release.");
    missingEvidence.push("Proof of supervision status or a letter from the supervising officer");
  } else if (supervision === "completed") {
    justiceNotes.push("The founder has completed all supervision.");
  } else if (supervision === "expunged") {
    justiceNotes.push("The founder's record is expunged, sealed, or pardoned.");
  } else if (supervision === "pretrial") {
    justiceNotes.push("The founder is pre-trial or awaiting resolution of a case.");
  }

  const offense = str(answers, "j_offense_exclusion");
  if (offense === "financial") {
    justiceNotes.push(
      "The founder's record involves a financial or fraud-related offense; federal and SBA programs that exclude it are not a fit.",
    );
  } else if (offense === "none") {
    justiceNotes.push(
      "The founder's record does not involve a financial, fraud, or child-related offense (self-reported).",
    );
  }

  const reentryHiring = str(answers, "j_reentry_hiring");
  if (reentryHiring === "quarter") {
    justiceNotes.push("At least 25% of the team is justice-impacted (self-reported).");
  } else if (reentryHiring === "planning") {
    justiceNotes.push("The business plans to hire justice-impacted people.");
  }

  const reentryProgram = str(answers, "j_reentry_program");
  if (reentryProgram === "completed") {
    justiceNotes.push("The founder completed a reentry entrepreneurship program.");
  } else if (reentryProgram === "enrolled") {
    justiceNotes.push("The founder is currently enrolled in a reentry entrepreneurship program.");
  } else if (reentryProgram === "interested") {
    justiceNotes.push("The founder is interested in a reentry entrepreneurship program.");
  }

  const licensing = str(answers, "j_licensing_barrier");
  if (licensing === "blocked") {
    justiceNotes.push("A state occupational license is currently blocked by the founder's record.");
    missingEvidence.push("State occupational license or a written waiver");
  } else if (licensing === "obtained") {
    justiceNotes.push(
      "The founder holds the state occupational license or waiver the industry requires.",
    );
  }

  const restitution = str(answers, "j_restitution");
  if (restitution === "unresolved") {
    justiceNotes.push("Court-ordered restitution or fees remain unresolved.");
    missingEvidence.push("Proof that restitution is resolved or on a payment plan");
  } else if (restitution === "plan") {
    justiceNotes.push("Court-ordered restitution is on a payment plan in good standing.");
  }

  // "Prefer programs that do not ask" is honored even when one does: nothing
  // about the record is released for drafting.
  if (mayDiscloseJustice) {
    for (const text of justiceNotes) disclosure.push({ topic: "justice", text });
  }

  const litigation = str(answers, "j_active_litigation");
  if (litigation === "lawsuit") {
    disclosure.push({
      topic: "legal",
      text: "The business or owner is party to an active lawsuit or dispute.",
    });
    missingEvidence.push("Statement of any active lawsuit or dispute");
  } else if (litigation === "judgment") {
    disclosure.push({
      topic: "legal",
      text: "A judgment, lien, or collection action is open against the business or owner.",
    });
    missingEvidence.push("Payoff statement or payment plan for the open judgment or lien");
  }

  const taxDebt = str(answers, "j_tax_debt");
  if (taxDebt === "delinquent") {
    disclosure.push({
      topic: "legal",
      text: "The business owes back taxes and has no payment plan in place.",
    });
    missingEvidence.push("Back-tax payment plan or payoff confirmation");
  } else if (taxDebt === "installment") {
    disclosure.push({
      topic: "legal",
      text: "The business owes back taxes and is on an installment plan.",
    });
  }

  const residency = str(answers, "i_residency_years");
  if (residency) {
    const labels: Record<string, string> = {
      lt2: "less than 2 years",
      "2_5": "2 to 5 years",
      "5_10": "5 to 10 years",
      "10_plus": "10 years or more",
    };
    notes.push(`The owner has lived in the United States for ${labels[residency] ?? residency}.`);
  }

  const taxFiling = str(answers, "i_tax_filing");
  if (taxFiling === "itin_only" || taxFiling === "itin_ein") {
    notes.push(
      taxFiling === "itin_only"
        ? "The owner files with an ITIN only, so portals that require an SSN cannot be used."
        : "The owner files with an ITIN and an EIN.",
    );
    if (taxFiling === "itin_only") missingEvidence.push("ITIN letter (CP565) or W-7 confirmation");
  } else if (taxFiling === "none") {
    notes.push("The owner has not filed U.S. taxes yet.");
  }

  const cofounder = str(answers, "i_cofounder_citizen");
  if (cofounder === "majority") {
    notes.push("A co-founder who is a U.S. citizen or permanent resident owns 51% or more.");
  } else if (cofounder === "minority") {
    notes.push("A co-founder who is a U.S. citizen or permanent resident owns less than 50%.");
  } else if (cofounder === "no") {
    notes.push(
      "Every owner is foreign-born; federal programs limited to citizen-majority entities do not fit.",
    );
  }

  if (bool(answers, "b_rural")) {
    tags.add("rural_business");
    notes.push("The business is in a rural county or small town (fewer than 50,000 people).");
  }
  if (bool(answers, "b_hubzone") || bool(answers, "b_opportunity_zone")) {
    tags.add("hubzone_or_low_income");
    notes.push(
      bool(answers, "b_hubzone")
        ? "The business address is in an SBA HUBZone (self-reported)."
        : "The business address is in a federal Opportunity Zone (self-reported).",
    );
    missingEvidence.push("HUBZone or Opportunity Zone address verification");
  }

  const stage = str(answers, "b_stage");
  const months = num(answers, "b_months");
  if (stage === "pre_launch") {
    notes.push("The business is pre-launch: no product or service is operating yet.");
  } else if (months !== null) {
    notes.push(`The business has operated for about ${Math.round(months)} months.`);
  }

  const entity = str(answers, "b_entity");
  if (entity === "501c3") {
    notes.push("The applicant is a 501(c)(3) nonprofit organization.");
  } else if (entity === "fiscal_sponsorship") {
    notes.push("The applicant applies under a fiscal sponsor.");
    missingEvidence.push("Fiscal sponsor agreement");
  } else if (entity === "not_registered") {
    notes.push("The applicant is not yet a registered legal entity.");
    missingEvidence.push("Business registration");
  }

  const goal = num(answers, "c_goal");
  if (goal !== null && goal > 0) {
    notes.push(`The applicant is seeking about $${Math.round(goal).toLocaleString("en-US")}.`);
  }
  const uses = list(answers, "c_use")
    .map((value) => CAPITAL_LABELS[value] ?? value)
    .filter(Boolean);
  if (uses.length) notes.push(`Requested funds would pay for: ${uses.join(", ")}.`);

  if (bool(answers, "c_cost_share")) {
    notes.push("The applicant can provide a cost share or match.");
  }

  const reimbursement = str(answers, "c_reimbursement");
  if (reimbursement === "float") {
    notes.push("The applicant can float costs for 30 to 90 days while awaiting reimbursement.");
  } else if (reimbursement === "advance") {
    notes.push(
      "The applicant needs advance or upfront disbursement, not reimbursement-only awards.",
    );
  }

  const prohibited = str(answers, "c_prohibited_use");
  if (prohibited === "owner_salary") {
    notes.push("Funds are needed for owner salary, which many programs exclude.");
  } else if (prohibited === "debt_or_tax") {
    // Withholding it from every draft is the honest default: a funder reads it
    // as a disqualifying use of funds. It surfaces only when asked.
    disclosure.push({
      topic: "legal",
      text: "Requested funds would pay debt or back taxes, which nearly every grant excludes.",
    });
  }

  const indirect = str(answers, "c_indirect_rate");
  if (indirect === "nicra") {
    notes.push("The organization holds a negotiated indirect cost rate (NICRA).");
  } else if (indirect === "de_minimis") {
    notes.push("The organization uses the 10-15% federal de minimis indirect rate.");
  }
  if (bool(answers, "c_prior_federal") || str(answers, "c_sbir_phase")) {
    notes.push("The applicant has a prior federal award or SBIR/STTR phase.");
  }

  for (const [id, label] of Object.entries(EVIDENCE_LABELS)) {
    if (answers[id] === false) missingEvidence.push(label);
  }

  const boardSize = str(answers, "f_board_size");
  if (boardSize === "under_3") {
    notes.push("The board has fewer than three independent voting members.");
    missingEvidence.push("Board of at least three independent voting members");
  }
  if (str(answers, "f_board_giving") === "none") {
    notes.push("No board member made a personal gift last year, which weakens foundation fit.");
  }
  const form990 = str(answers, "f_990");
  if (form990 && form990 !== "not_required") {
    const labels: Record<string, string> = {
      "990n": "Form 990-N (e-Postcard)",
      "990ez": "Form 990-EZ",
      "990": "the full Form 990",
    };
    notes.push(`The organization most recently filed ${labels[form990] ?? "an IRS Form 990"}.`);
    if (form990 === "990n") missingEvidence.push("Reviewed financial statements from a CPA");
  }

  const feeTolerance = str(answers, "f_fee_tolerance");
  if (feeTolerance === "free_only") {
    notes.push("The applicant asked for free-to-apply programs only.");
  }
  const pitchVideo = str(answers, "f_pitch_video");
  if (pitchVideo === "written_only") {
    notes.push("The applicant submits written applications only, not pitch videos.");
  } else if (pitchVideo === "with_script") {
    notes.push("The applicant will record a pitch video if given a script.");
  }
  const tone = str(answers, "f_tone");
  if (tone) {
    const labels: Record<string, string> = {
      formal: "data-driven and formal",
      story: "story-forward and mission-driven",
      roi: "concise and commercial",
    };
    notes.push(`Generated drafts should sound ${labels[tone] ?? tone}.`);
  }

  const profilePatch: DerivedProfilePatch = {};
  const businessName = str(answers, "b_business_name");
  if (businessName) profilePatch.project_name = businessName;
  const industry = str(answers, "b_industry");
  const category = businessCategoryLabel(str(answers, "b_sector"));
  if (category) notes.push(`The business works in ${category}.`);
  const industryText = [industry, category].filter(Boolean).join(" · ");
  if (industryText) profilePatch.industry = industryText;
  const stageValue = STAGE_VALUES[stage];
  if (stageValue) profilePatch.lifecycle_stage = stageValue;
  const city = str(answers, "b_city");
  const state = str(answers, "b_state");
  if (city && state) profilePatch.location = `${city}, ${state}`;
  else if (state) profilePatch.location = state;
  if (goal !== null && goal > 0) profilePatch.funding_goal = String(Math.round(goal));
  if (uses.length) profilePatch.funding_purpose = uses.join(", ");
  const entityValue = ENTITY_VALUES[entity];
  if (entityValue) profilePatch.entity_type = entityValue;

  return {
    demographics: [...tags],
    profilePatch,
    documentNotes: notes,
    disclosureNotes: disclosure,
    missingEvidence: [...new Set(missingEvidence)],
  };
}

const ENTITY_VALUES: Record<string, string> = {
  not_registered: "Not registered yet",
  llc: "LLC / Corp registered",
  sole_proprietor: "Sole Proprietor / Creator",
  "501c3": "501(c)(3) Nonprofit",
  fiscal_sponsorship: "Fiscal Sponsorship",
  faith_based: "Faith-Based Church",
};

function statusCoversCertification(answers: QuizAnswers): boolean {
  return str(answers, "i_veteran_cert") === "certified";
}
