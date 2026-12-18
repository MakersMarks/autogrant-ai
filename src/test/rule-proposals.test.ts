import { describe, expect, it } from "vitest";
import { ruleProposals } from "@/lib/analytics/rule-proposals";
import type { AnalyticsEvent } from "@/lib/analytics/events";

function exported(problemCodes: string, id = "e"): AnalyticsEvent {
  return {
    id,
    sessionId: "sess-12345678",
    eventType: "draft_action",
    eventName: "application_package_exported",
    path: "/",
    createdAt: "2026-12-13T10:00:00.000Z",
    properties: { audit_problems: 1, problem_codes: problemCodes },
  };
}

describe("rule proposals", () => {
  it("names the most common finding and one rule to try", () => {
    const proposals = ruleProposals([
      exported("figures_not_in_supplied_facts,paragraphs_without_detail", "a"),
      exported("figures_not_in_supplied_facts", "b"),
      exported("figures_not_in_supplied_facts", "c"),
    ]);
    expect(proposals[0]?.code).toBe("figures_not_in_supplied_facts");
    expect(proposals[0]?.drafts).toBe(3);
    expect(proposals[0]?.suggestion).toContain("Re-run the baseline");
  });

  it("keeps a human in the loop with a default rule for an unknown code", () => {
    const proposals = ruleProposals([exported("some_new_finding")]);
    expect(proposals[0]?.suggestion).toContain("Read three drafts");
  });

  it("counts saved edits and regenerations that carry a humanization finding", () => {
    const proposals = ruleProposals([
      {
        ...exported("", "s"),
        eventName: "proposal_sections_saved",
        properties: { review_codes: "repeated_paragraph_openers" },
      },
      {
        ...exported("", "r"),
        eventName: "proposal_section_regenerated",
        properties: { review_codes: "repeated_paragraph_openers" },
      },
      {
        ...exported("", "d"),
        eventName: "proposal_edits_discarded",
        properties: { review_codes: "long_sentences" },
      },
    ]);
    expect(proposals.map((item) => item.code)).toEqual([
      "repeated_paragraph_openers",
      "long_sentences",
    ]);
    expect(proposals[0]?.drafts).toBe(2);
    expect(proposals[0]?.label).toBe("Paragraphs that start the same way");
    expect(proposals[1]?.label).toBe("A sentence that runs long");
  });

  it("reads a review code, so a nudge can still become a rule", () => {
    const proposals = ruleProposals([
      {
        ...exported("", "r"),
        properties: { review_codes: "paragraphs_without_detail" },
      },
    ]);
    expect(proposals[0]?.code).toBe("paragraphs_without_detail");
    expect(proposals[0]?.label).toContain("paragraph");
  });

  it("keeps a missing input out of the writer's rule list", () => {
    const proposals = ruleProposals([
      {
        ...exported("", "m"),
        properties: { review_codes: "figures_not_checked,budget_line_items_not_supplied" },
      },
    ]);
    expect(proposals).toEqual([]);
  });

  it("counts a weak scored criterion from its stored number", () => {
    const proposals = ruleProposals([
      { ...exported("", "w1"), properties: { weak_criteria: 2 } },
      { ...exported("", "w2"), properties: { weak_criteria: 1 } },
      { ...exported("", "w3"), properties: { weak_criteria: 0 } },
    ]);
    expect(proposals[0]?.code).toBe("weak_criteria");
    expect(proposals[0]?.drafts).toBe(2);
    expect(proposals[0]?.suggestion).toContain("need, the approach");
  });

  it("counts one draft once across repeated actions on it", () => {
    const events = [
      {
        ...exported("", "s1"),
        eventName: "proposal_sections_saved",
        properties: { review_codes: "long_sentences", draft_id: "app-1" },
      },
      {
        ...exported("", "r1"),
        eventName: "proposal_section_regenerated",
        properties: { review_codes: "long_sentences", draft_id: "app-1" },
      },
      {
        ...exported("", "d1"),
        eventName: "proposal_edits_discarded",
        properties: { review_codes: "long_sentences", draft_id: "app-1" },
      },
      {
        ...exported("", "s2"),
        eventName: "proposal_sections_saved",
        properties: { review_codes: "long_sentences", draft_id: "app-2" },
      },
    ];
    expect(ruleProposals(events)[0]?.drafts).toBe(2);
  });

  it("reports nothing when no export carried a finding", () => {
    expect(ruleProposals([])).toEqual([]);
    expect(ruleProposals([exported("")])).toEqual([]);
  });
});
