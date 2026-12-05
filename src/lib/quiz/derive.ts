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

export type QuizOutcome = {
  demographics: string[];
  profilePatch: DerivedProfilePatch;
  documentNotes: string[];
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
  if (bool(answers, "i_disability")) {
    tags.add("disability_owned");
    notes.push("The owner identifies as neurodivergent or as a person with a disability.");
  }
  if (bool(answers, "i_tribal")) {
    tags.add("indigenous_owned");
    notes.push("The business is tribally owned or affiliated with a tribal enterprise.");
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
  if (bool(answers, "c_prior_federal") || str(answers, "c_sbir_phase")) {
    notes.push("The applicant has a prior federal award or SBIR/STTR phase.");
  }

  for (const [id, label] of Object.entries(EVIDENCE_LABELS)) {
    if (answers[id] === false) missingEvidence.push(label);
  }

  const profilePatch: DerivedProfilePatch = {};
  const businessName = str(answers, "b_business_name");
  if (businessName) profilePatch.project_name = businessName;
  const industry = str(answers, "b_industry");
  if (industry) profilePatch.industry = industry;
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
