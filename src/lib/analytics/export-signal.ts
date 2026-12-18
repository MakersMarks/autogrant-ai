import { redTeamFindingIsProblem, redTeamFindingStatus } from "@/lib/ai/red-team";
import { wordCount } from "@/lib/text/word-count";

/**
 * The counts recorded when a founder exports a package or saves an edit.
 *
 * Numbers and finding codes only. Not one word of the draft leaves the browser
 * in these events, so the owner can see whether drafts needed work without
 * reading the founder's writing.
 */

/** The parts of the studio audit this payload reads. */
type AuditLike = {
  modules: ReadonlyArray<{ findings: ReadonlyArray<{ code: string }> }>;
  funderRubric: { criteria: ReadonlyArray<{ score: number }> } | null;
};

function joinedCodes(codes: readonly string[]): string | null {
  const list = [...new Set(codes.map((code) => code.trim()).filter(Boolean))].slice(0, 12);
  return list.length ? list.join(",") : null;
}

/**
 * One payload for both events. `editedSections` adds the saved-edit fields;
 * `audit` adds the audit fields. A caller passes one or the other.
 */
export function draftSignal(input: {
  documents: number;
  text: string;
  audit?: AuditLike | null;
  editedSections?: number;
  /** The application or local draft this event belongs to. */
  draftId?: string | undefined;
}): Record<string, number | string> {
  const out: Record<string, number | string> = {
    documents: Math.max(0, Math.round(input.documents)),
    words: wordCount(input.text),
  };
  if (input.draftId?.trim()) out["draft_id"] = input.draftId.trim();
  if (input.editedSections !== undefined) {
    out["edited_sections"] = Math.max(0, Math.round(input.editedSections));
  }
  // A null audit means nothing was audited, so no count is written at all.
  if (input.audit) {
    const findings = input.audit.modules.flatMap((module) => module.findings);
    const problems = findings.filter((finding) => redTeamFindingIsProblem(finding.code));
    const reviews = findings.filter((finding) => redTeamFindingStatus(finding.code) === "review");
    out["audit_problems"] = problems.length;
    out["weak_criteria"] = input.audit.funderRubric
      ? input.audit.funderRubric.criteria.filter((criterion) => criterion.score < 60).length
      : 0;
    const problemCodes = joinedCodes(problems.map((finding) => finding.code));
    const reviewCodes = joinedCodes(reviews.map((finding) => finding.code));
    if (problemCodes) out["problem_codes"] = problemCodes;
    if (reviewCodes) out["review_codes"] = reviewCodes;
  }
  return out;
}
