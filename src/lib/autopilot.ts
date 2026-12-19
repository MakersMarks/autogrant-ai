import { findBracketPlaceholders } from "@/lib/drafting/draft-placeholders";
import { samReviewIssues, type SamBackendReview } from "@/lib/grants/sam-registration";

export interface ProposalDraft {
  id: string;
  grantId: string;
  grantTitle: string;
  amount?: string;
  funder?: string;
  generatedContent: string;
  status: "draft" | "submission_ready" | "submitted" | "under_review" | "awarded" | "not_selected";
  createdAt: string;
  confirmation?: string;
}

function isProposalStatus(value: string): value is ProposalDraft["status"] {
  return [
    "draft",
    "submission_ready",
    "submitted",
    "under_review",
    "awarded",
    "not_selected",
  ].includes(value);
}

const ALLOWED_STATUS_TRANSITIONS: Record<
  ProposalDraft["status"],
  readonly ProposalDraft["status"][]
> = {
  draft: ["submission_ready"],
  submission_ready: ["draft", "submitted"],
  submitted: ["draft", "under_review", "awarded", "not_selected"],
  under_review: ["awarded", "not_selected"],
  awarded: [],
  not_selected: [],
};

export function canTransitionProposalStatus(current: string, next: ProposalDraft["status"]) {
  return isProposalStatus(current) && ALLOWED_STATUS_TRANSITIONS[current].includes(next);
}

export function proposalPreflightBlockers(narrative: string): string[] {
  const evidenceMarkers =
    narrative.match(/\[(?:needs evidence|missing_user_evidence)\s*:?[^\]]*\]/giu) ?? [];
  return [...new Set([...findBracketPlaceholders(narrative), ...evidenceMarkers])];
}

export interface ProposalStatusAttestations {
  accuracy: boolean;
  funderRules: boolean;
  requirements: boolean;
  auditReviewed: boolean;
  freshEyes: boolean;
}

export function proposalStatusBlockers(input: {
  currentStatus: string;
  nextStatus: ProposalDraft["status"];
  narrative: string;
  attestations?: ProposalStatusAttestations;
  externalSubmissionConfirmed?: boolean;
  /** Backend-only review for a federal application, when one could run. */
  federalRegistration?: SamBackendReview | null;
}): string[] {
  const currentStatus = input.currentStatus.split("::", 1)[0]!.trim().toLowerCase();
  const blockers: string[] = [];

  if (input.nextStatus === "submission_ready") {
    if (!input.narrative.trim()) blockers.push("A saved proposal is required.");
    const attestations = input.attestations;
    if (
      !attestations?.accuracy ||
      !attestations.funderRules ||
      !attestations.requirements ||
      !attestations.auditReviewed ||
      !attestations.freshEyes
    ) {
      blockers.push("All human review confirmations are required.");
    }
    blockers.push(...proposalPreflightBlockers(input.narrative));
    if (input.federalRegistration) {
      blockers.push(
        ...samReviewIssues(input.federalRegistration)
          .filter((issue) => issue.blocksSubmission)
          .map((issue) => issue.message),
      );
    }
  }

  if (
    input.nextStatus === "submitted" &&
    (currentStatus !== "submission_ready" || input.externalSubmissionConfirmed !== true)
  ) {
    blockers.push("Confirm manual submission from the submission-ready state.");
  }

  if (
    ["under_review", "awarded", "not_selected"].includes(input.nextStatus) &&
    !["submitted", "under_review"].includes(currentStatus)
  ) {
    blockers.push("Only an externally submitted application can move to review or a decision.");
  }

  if (!canTransitionProposalStatus(currentStatus, input.nextStatus)) {
    blockers.push(`Application status cannot change from ${currentStatus} to ${input.nextStatus}.`);
  }

  return [...new Set(blockers)];
}

/** Adapter for persisted application rows; AI generation is server-only in ai.functions.ts. */
export function applicationToProposal(row: {
  id: string;
  grant_id: string;
  name: string;
  narrative: string;
  status: string;
  created_at: string;
  amount?: string;
  funder?: string;
}): ProposalDraft {
  const statusValue = row.status.split("::", 1)[0]!.trim().toLowerCase();
  const confirmation = row.status.includes("::")
    ? row.status.slice(row.status.indexOf("::") + 2)
    : undefined;
  return {
    id: row.id,
    grantId: row.grant_id,
    grantTitle: row.name,
    ...(row.amount === undefined ? {} : { amount: row.amount }),
    ...(row.funder === undefined ? {} : { funder: row.funder }),
    generatedContent: row.narrative,
    status: isProposalStatus(statusValue) ? statusValue : "draft",
    createdAt: row.created_at,
    ...(confirmation === undefined ? {} : { confirmation }),
  };
}

export function applicationNextStep(status: ProposalDraft["status"]): string {
  switch (status) {
    case "draft":
      return "Finish the narrative, check every requirement, then mark it submission-ready.";
    case "submission_ready":
      return "Submit through the funder's own portal, then record the confirmation here.";
    case "submitted":
      return "Watch for the funder's notice and update this record when review begins or a decision arrives.";
    case "under_review":
      return "Answer funder questions promptly and record the decision when it arrives.";
    case "awarded":
      return "Review award conditions, assign reporting owners, and track deliverables.";
    case "not_selected":
      return "Read the funder's feedback and decide whether to reapply in a later cycle.";
  }
}

export function createPostAwardChecklist(proposal: Pick<ProposalDraft, "grantTitle" | "funder">) {
  const lines = [
    `# Post-award follow-through: ${proposal.grantTitle}`,
    ...(proposal.funder ? [`Funder: ${proposal.funder}`] : []),
    "",
    "- [ ] Review the award letter, approved scope, deliverables, and reporting conditions.",
    "- [ ] Record report and deliverable due dates and assign an owner for each.",
    "- [ ] Track project outcomes and retain evidence needed for required reports.",
    "- [ ] Ask the funder to approve scope or timeline changes before making them.",
    "- [ ] Keep copies of funder communications and submitted reports.",
    "",
  ];
  return lines.join("\n");
}
