import {
  MAX_NARRATIVE_FUNDER_PROMPTS,
  NO_STRUCTURE_MESSAGE,
  isNarrativeFunderPrompt,
  narrativeFunderPrompts,
  planProposalSections,
  type FunderRequirements,
} from "@/lib/ai/proposal-policy";
import { redTeamFindingIsProblem, type RedTeamResult } from "@/lib/ai/red-team";
import type { BudgetGateStatus } from "@/lib/budget";
import type { DossierState } from "@/lib/grants/dossier-state";
import type { GrantPlaybook } from "@/lib/grants/grant-playbook";
import type { DraftReadinessWarning } from "@/lib/drafting/readiness";
import type { ReadinessTrack } from "@/lib/drafting/readiness-interview";
import {
  HIGH_WEIGHT_PERCENT,
  criterionIsHighWeight,
  playbookInterviewCriteria,
  starkEligibilityGate,
  starkInterviewPlan,
  type StarkCriterion,
} from "@/lib/drafting/stark-interview";

export type GateFixTarget =
  | "requirements"
  | "interview"
  | "budget"
  | "eligibility"
  | "profile"
  | "documents"
  | "audit";

export type GateBlocker = {
  id: string;
  message: string;
  fix: GateFixTarget;
};

export type GenerateGateInput = {
  dossierState?: DossierState | null | undefined;
  dossierMissing?: readonly string[] | undefined;
  requirements?: FunderRequirements | null | undefined;
  deadlinePassed?: boolean | undefined;
  readChecked?: boolean | undefined;
  eligibilityReason?: string | null | undefined;
  track: ReadinessTrack;
  factsText: string;
  /** Profile, budget and Vault evidence, checked before asking a rubric question. */
  evidenceText?: string | undefined;
  /** The Step 3 Grant Playbook; its high-weight criteria drive the interview. */
  playbook?: GrantPlaybook | null | undefined;
  budgetRequired: boolean;
  budgetStatus?: BudgetGateStatus | null | undefined;
  preflightWarnings?: readonly DraftReadinessWarning[] | undefined;
};

function interviewInputs(
  requirements?: FunderRequirements | null,
  playbook?: GrantPlaybook | null,
): { criteria: StarkCriterion[]; prompts: ReturnType<typeof narrativeFunderPrompts> } {
  const playbookCriteria = playbookInterviewCriteria(playbook);
  const criteria = playbookCriteria.length
    ? playbookCriteria
    : (requirements?.rubricCriteria ?? []).map((criterion) => ({
        criterion: criterion.criterion,
        ...(criterion.weightPercent === undefined
          ? {}
          : { weightPercent: criterion.weightPercent }),
      }));
  const prompts = narrativeFunderPrompts(requirements?.extractedPrompts);
  return { criteria, prompts };
}

/**
 * The one readiness check in front of Generate. The studio shows these items
 * with a fix link, and the server repeats the same checks before it starts a
 * draft job. A Funder question, rubric criterion, or budget rule that is not
 * satisfied stops the draft instead of appearing later as a bracket.
 */
export function generateGateBlockers(input: GenerateGateInput): GateBlocker[] {
  const blockers: GateBlocker[] = [];
  const add = (id: string, message: string, fix: GateFixTarget) => {
    if (!blockers.some((item) => item.id === id && item.message === message)) {
      blockers.push({ id, message, fix });
    }
  };

  if (input.readChecked === false) {
    add(
      "read-check",
      "Wait for the saved notice check to finish before drafting.",
      "requirements",
    );
  }
  if (input.deadlinePassed) {
    add(
      "deadline-passed",
      "The stated deadline has passed. Check the Funder page for a new cycle before drafting.",
      "requirements",
    );
  }
  const requirements = input.requirements ?? null;
  // A founder who pasted the exact portal questions gets a partial checklist,
  // not a verified one. That checklist still opens drafting, with the caveat
  // kept in view, so a login-gated portal is never a dead end.
  const pastedStructure =
    (requirements?.extractedPrompts ?? []).some((prompt) => prompt.userProvided === true) ||
    (requirements?.rubricCriteria ?? []).some((criterion) => criterion.userProvided === true);
  const dossierAllowsDrafting =
    input.dossierState === "verified" ||
    (input.dossierState === "partial" && pastedStructure);
  if (!dossierAllowsDrafting) {
    const stateName =
      input.dossierState === "partial"
        ? "partial"
        : input.dossierState === "blocked"
          ? "blocked"
          : "not verified";
    const missing = (input.dossierMissing ?? []).filter(Boolean);
    add(
      "dossier-state",
      `The Funder dossier is ${stateName}. Read or upload the full notice before drafting.${
        missing.length
          ? ` Still missing: ${missing.slice(0, 3).join("; ")}${missing.length > 3 ? ` (+${missing.length - 3} more)` : ""}.`
          : ""
      }`,
      "requirements",
    );
  }
  const plan = planProposalSections(requirements as FunderRequirements | null);
  if (plan.source === "none") {
    add("no-structure", NO_STRUCTURE_MESSAGE, "requirements");
  }
  const rawNarrativePrompts = (requirements?.extractedPrompts ?? []).filter((prompt) =>
    isNarrativeFunderPrompt(prompt.question),
  );
  if (rawNarrativePrompts.length > MAX_NARRATIVE_FUNDER_PROMPTS) {
    add(
      "prompt-cap",
      `The notice has ${rawNarrativePrompts.length} written questions. AutoGrant drafts up to ${MAX_NARRATIVE_FUNDER_PROMPTS} narrative prompts at once. Split the application or add the remaining answers yourself.`,
      "requirements",
    );
  }
  if (input.eligibilityReason?.trim()) {
    add("eligibility", input.eligibilityReason.trim(), "eligibility");
  }

  for (const warning of input.preflightWarnings ?? []) {
    if (warning.severity !== "blocker") continue;
    const fix: GateFixTarget =
      warning.id === "no-intake"
        ? "profile"
        : warning.id === "federal-registration"
          ? "eligibility"
          : warning.id === "funder-prompts"
            ? "requirements"
            : "documents";
    add(`preflight:${warning.id}`, `${warning.title}: ${warning.detail}`, fix);
  }

  if (!requirements) {
    add(
      "requirements",
      "Read or upload the Funder's application instructions before drafting.",
      "requirements",
    );
  } else {
    const { criteria, prompts } = interviewInputs(requirements, input.playbook);
    const eligibilityGate = starkEligibilityGate({
      track: input.track,
      factsText: input.factsText,
    });
    if (!eligibilityGate.open && eligibilityGate.question) {
      add(
        "interview-eligibility",
        `Answer the eligibility question “${eligibilityGate.question.question}” with a real fact. "Not sure" cannot open the drafting gate.`,
        "interview",
      );
    }
    const interview = starkInterviewPlan({
      track: input.track,
      factsText: input.factsText,
      criteria,
      prompts,
      ...(input.evidenceText ? { evidenceText: input.evidenceText } : {}),
    });
    // Coverage means the Funder's own written prompts, or high-weight rubric
    // criteria (20% or more, or explicit reviewer instructions). A vague saved
    // answer or "Not sure" does not close a question. The generic bank stays
    // advice when the notice gives no prompts and no high-weight rubric.
    const requiredQuestions = interview.questions.filter(
      (question) =>
        question.id.startsWith("funder-prompt-") ||
        question.matchedCriteria.some((criterion) => criterionIsHighWeight(criterion)),
    );
    if (requiredQuestions.length > 0) {
      const first = requiredQuestions[0]!;
      const criterion = first.matchedCriteria.find((item) => criterionIsHighWeight(item));
      const scored = criterion
        ? criterion.reviewerInstructions
          ? criterion.weightPercent !== undefined &&
            criterion.weightPercent >= HIGH_WEIGHT_PERCENT
            ? ` It carries ${criterion.weightPercent}% of the score and the notice states reviewer instructions for it.`
            : " The notice states reviewer instructions for it."
          : criterion.weightPercent !== undefined
            ? ` It carries ${criterion.weightPercent}% of the score.`
            : ""
        : "";
      add(
        "interview",
        `Answer ${requiredQuestions.length} more Funder interview ${requiredQuestions.length === 1 ? "question" : "questions"} before drafting. Start with: “${first.question}”${scored}`,
        "interview",
      );
    }
  }

  if (input.budgetRequired) {
    const status = input.budgetStatus;
    if (!status) {
      add(
        "budget-missing",
        "This Funder requires a budget. Build and confirm it before drafting.",
        "budget",
      );
    } else if (!status.ready) {
      for (const blocker of status.blockers) {
        add(`budget:${blocker.code}`, blocker.message, "budget");
      }
    }
  }

  return blockers;
}

export type PackageGateInput = {
  readiness: { ready: boolean; blocking: readonly string[] };
  dossierState?: DossierState | null | undefined;
  requirements?: FunderRequirements | null | undefined;
  audit?: RedTeamResult | null | undefined;
  budgetRequired: boolean;
  budgetStatus?: BudgetGateStatus | null | undefined;
  openPlaceholders?: readonly string[] | undefined;
  scaffoldSections?: readonly string[] | undefined;
  applicantApproved?: boolean | undefined;
};

/**
 * The automated preflight compliance audit that runs before packaging. Any
 * unresolved critical finding from the deterministic audit blocks export;
 * review-level suggestions stay visible in the studio without locking it.
 */
export function preflightComplianceBlockers(
  audit: RedTeamResult | null | undefined,
): GateBlocker[] {
  if (!audit) return [];
  const blockers: GateBlocker[] = [];
  const add = (id: string, message: string) => {
    if (!blockers.some((item) => item.id === id && item.message === message)) {
      blockers.push({ id, message, fix: "audit" });
    }
  };
  const criticalFixes = audit.reviewerReadiness?.fixes?.filter(
    (fix) => fix.severity === "critical",
  );
  if (audit.reviewerReadiness?.fixes) {
    for (const fix of criticalFixes ?? []) add(`audit:${fix.code}`, fix.message);
    return blockers;
  }
  // Older saved audit shapes have no readiness summary; use the findings map.
  for (const module of audit.modules ?? []) {
    for (const finding of module.findings) {
      if (redTeamFindingIsProblem(finding.code)) {
        add(`audit:${finding.code}`, finding.message);
      }
    }
  }
  return blockers;
}

/**
 * The last lock before export and submission-ready. It keeps the standards
 * check, zero brackets, zero scaffolds, preflight compliance findings,
 * high-weight rubric proof, the Funder budget rule, and Applicant approval in
 * one list.
 */
export function packageGateBlockers(input: PackageGateInput): GateBlocker[] {
  const blockers: GateBlocker[] = [];
  const add = (id: string, message: string, fix: GateFixTarget) => {
    if (!blockers.some((item) => item.id === id && item.message === message)) {
      blockers.push({ id, message, fix });
    }
  };

  if (input.dossierState !== "verified") {
    add(
      "dossier-state",
      "The Funder dossier is not verified. Re-read the full notice before export.",
      "requirements",
    );
  }
  if (!input.readiness.ready) {
    for (const message of input.readiness.blocking) {
      add(`standards:${message}`, message, "documents");
    }
  }
  if ((input.openPlaceholders?.length ?? 0) > 0) {
    add(
      "brackets",
      `${input.openPlaceholders!.length} bracketed placeholder${input.openPlaceholders!.length === 1 ? "" : "s"} remain. Replace each with a real fact.`,
      "documents",
    );
  }
  if ((input.scaffoldSections?.length ?? 0) > 0) {
    add(
      "scaffolds",
      `${input.scaffoldSections!.length} template prompt${input.scaffoldSections!.length === 1 ? "" : "s"} remain. Replace them with your own words.`,
      "documents",
    );
  }

  const plan = planProposalSections((input.requirements ?? null) as FunderRequirements | null);
  if (input.requirements && plan.source === "none") {
    add("no-structure", NO_STRUCTURE_MESSAGE, "requirements");
  }

  for (const blocker of preflightComplianceBlockers(input.audit)) {
    add(blocker.id, blocker.message, blocker.fix);
  }

  const weakHighWeight = (input.audit?.funderRubric?.criteria ?? []).filter(
    (criterion) =>
      typeof criterion.weightPercent === "number" &&
      criterion.weightPercent >= HIGH_WEIGHT_PERCENT &&
      (criterion.score < 60 || !criterion.sectionTitle),
  );
  for (const criterion of weakHighWeight) {
    add(
      `rubric:${criterion.criterion}`,
      `The ${criterion.weightPercent}% criterion “${criterion.criterion}” still needs proof. ${criterion.note}`,
      "audit",
    );
  }

  if (input.budgetRequired) {
    const status = input.budgetStatus;
    if (!status) {
      add("budget-missing", "This Funder requires a valid budget before export.", "budget");
    } else if (!status.ready) {
      for (const blocker of status.blockers) {
        add(`budget:${blocker.code}`, blocker.message, "budget");
      }
    }
  }

  if (input.applicantApproved === false) {
    add(
      "approval",
      "Review every document and budget line, then confirm that you approve this draft before export.",
      "audit",
    );
  }

  return blockers;
}
