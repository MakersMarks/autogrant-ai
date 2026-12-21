import { describe, expect, it } from "vitest";
import { evaluateProposalRedTeam } from "@/lib/ai/red-team";
import {
  longSentenceDetails,
  longSentences,
  repeatedParagraphOpeners,
} from "@/lib/drafting/humanization";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

const bom: GrantRequirementBOM = {
  grantId: "grant-1",
  grantTitle: "Humanization check",
  formatting: { submissionMedium: "portal_text_fields" },
  aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
  userRequiredEvidence: [],
};

describe("draft humanization checks", () => {
  it("flags three paragraphs in a row that open the same way", () => {
    const text = [
      "## Need",
      "Our team serves 96 families in Cedar Rapids with 212 cakes each year. Every family comes through a caseworker.",
      "Our team will add a second oven in June 2027 and reach 300 cakes a year. That adds 24 slots for local children.",
      "Our team trains six volunteers in July 2027. Each volunteer bakes and delivers cakes within seven days.",
    ].join("\n\n");
    expect(repeatedParagraphOpeners(text)).toEqual([{ opener: "our team", paragraphs: 3 }]);
  });

  it("does not flag paragraphs that open in different ways", () => {
    const text = [
      "## Need",
      "Families in Cedar Rapids ask for 212 cakes each year. Every family comes through a caseworker.",
      "We will add a second oven in June 2027. That adds 24 slots for local children.",
      "Staff train six volunteers in July 2027. Each volunteer delivers cakes within seven days.",
    ].join("\n\n");
    expect(repeatedParagraphOpeners(text)).toEqual([]);
  });

  it("flags a sentence longer than 35 words and leaves short ones alone", () => {
    const long = Array(40).fill("word").join(" ") + ".";
    const short = "We will open two rooms in March 2027.";
    expect(longSentences(short)).toEqual([]);
    expect(longSentences(short + " " + long)).toHaveLength(1);
    expect(longSentenceDetails(long)[0]?.words).toBe(40);
    expect(longSentenceDetails(long)[0]?.suggestion).toContain("Split");
  });

  it("reports repeated openers and long sentences as humanization reviews", () => {
    const long = Array(40).fill("word").join(" ") + ".";
    const text = [
      "## Need",
      `Our team serves 96 families in Cedar Rapids. ${long}`,
      "Our team will add a second oven in June 2027 and reach 300 cakes a year. That adds 24 slots for local children.",
      "Our team trains six volunteers in July 2027. Each volunteer bakes and delivers cakes within seven days.",
    ].join("\n\n");
    const result = evaluateProposalRedTeam({ proposalText: text, bom });
    const writing = result.modules.find((module) => module.id === "writing");
    const codes = writing?.findings.map((finding) => finding.code) ?? [];
    expect(codes).toContain("repeated_paragraph_openers");
    expect(codes).toContain("long_sentences");
    expect(result.fiveCs.find((item) => item.id === "coherence")?.status).toBe("review");
    const longFix = result.reviewerReadiness.fixes.find((fix) => fix.code === "long_sentences");
    const openerFix = result.reviewerReadiness.fixes.find(
      (fix) => fix.code === "repeated_paragraph_openers",
    );
    expect(longFix?.suggestion).toContain("Split");
    expect(openerFix?.suggestion).toContain("different way");
  });

  it("keeps low-density paragraph excerpts and inline fixes in the readiness report", () => {
    const filler =
      "Our team is deeply committed to serving every family with care, respect and a strong focus on quality, and we believe that this work matters to the whole region in a lasting way.";
    const result = evaluateProposalRedTeam({ proposalText: `## Approach\n\n${filler}`, bom });
    const fix = result.reviewerReadiness.fixes.find(
      (item) => item.code === "paragraphs_without_detail",
    );
    expect(fix?.severity).toBe("review");
    expect(fix?.excerpt).toContain("Our team is deeply committed");
    expect(fix?.suggestion).toContain("named partner");
  });

  it("passes a short draft with varied openings and short sentences", () => {
    const text = [
      "## Need",
      "Families in Cedar Rapids ask for 212 cakes each year.",
      "We will add a second oven in June 2027.",
    ].join("\n\n");
    const result = evaluateProposalRedTeam({ proposalText: text, bom });
    const codes = result.modules
      .find((module) => module.id === "writing")
      ?.findings.map((finding) => finding.code);
    expect(codes).toContain("varied_openers");
    expect(codes).toContain("sentences_readable");
    expect(codes).not.toContain("repeated_paragraph_openers");
    expect(codes).not.toContain("long_sentences");
  });
});
