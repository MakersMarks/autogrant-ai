import { describe, expect, it } from "vitest";

import {
  LEARNING_MIN_DRAFTS,
  approvedInstructions,
  learningReport,
  ruleProof,
} from "@/lib/analytics/learning";
import type { AnalyticsEvent } from "@/lib/analytics/events";

function exported(reviewCodes: string, id = "e"): AnalyticsEvent {
  return {
    id,
    sessionId: "sess-12345678",
    eventType: "draft_action",
    eventName: "application_package_exported",
    path: "/",
    createdAt: "2026-12-13T10:00:00.000Z",
    properties: { review_codes: reviewCodes },
  };
}

const three = ["a", "b", "c"].map((id) => exported("paragraphs_without_detail", id));

describe("what AutoGrant learned", () => {
  it("waits for the owner once the sample is large enough", () => {
    const items = learningReport(three);
    expect(items).toHaveLength(1);
    expect(items[0]?.status).toBe("waiting");
    expect(items[0]?.learned).toBe(
      "3 drafts had a long paragraph with no number, no named place or partner, and no way to measure the change.",
    );
    expect(items[0]?.change).toContain("one line to the writer prompt");
    expect(items[0]?.why).toContain("reviewer");
  });

  it("keeps collecting below the threshold", () => {
    const items = learningReport(three.slice(0, LEARNING_MIN_DRAFTS - 1));
    expect(items[0]?.status).toBe("collecting");
  });

  it("does not let repeated actions on one draft reach the threshold", () => {
    const events = ["a", "b", "c"].map((id) => ({
      ...exported("paragraphs_without_detail", id),
      eventName: id === "a" ? "proposal_sections_saved" : "proposal_section_regenerated",
      properties: { review_codes: "paragraphs_without_detail", draft_id: "app-1" },
    }));
    const items = learningReport(events);
    expect(items[0]?.learned).toContain("1 draft had");
    expect(items[0]?.status).toBe("collecting");
  });

  it("marks a rule approved only when the owner said yes", () => {
    const items = learningReport(three, ["paragraphs_without_detail"]);
    expect(items[0]?.status).toBe("approved");
  });

  it("gives the writer only the approved rules, once each", () => {
    const lines = approvedInstructions([
      "paragraphs_without_detail",
      "paragraphs_without_detail",
      "an_unknown_code",
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("do not add a bracket");
    expect(lines[0]).not.toContain("bracketed placeholder");
  });

  it("has one plain instruction for every rule it can propose", () => {
    for (const code of [
      "paragraphs_without_detail",
      "figures_not_in_supplied_facts",
      "banned_terms_found",
      "repetitive_lengths_or_sentences",
      "bullet_heavy",
      "repeated_paragraph_openers",
      "long_sentences",
      "weak_criteria",
    ]) {
      const [line] = approvedInstructions([code]);
      expect(line?.length ?? 0, code).toBeGreaterThan(40);
      expect(line, code).not.toMatch(
        /bracketed placeholder|placeholder instead|\[\$X,XXX\]|\[N clients\]|\[Month Year\]/i,
      );
    }
  });

  it("turns a weak scored criterion into a critical-thinking rule", () => {
    const events = ["a", "b", "c"].map((id) => ({
      ...exported("", id),
      properties: { weak_criteria: 2 },
    }));
    const items = learningReport(events);
    const weak = items.find((item) => item.id === "weak_criteria");
    expect(weak?.status).toBe("waiting");
    expect(weak?.why).toContain("scores one criterion at a time");
    expect(approvedInstructions(["weak_criteria"])[0]).toContain("how the funder will measure");
  });

  it("counts saved edits and regenerations with the same finding", () => {
    const events = ["a", "b", "c"].map((id, index) => ({
      ...exported("", id),
      eventName:
        index === 0
          ? "application_package_exported"
          : index === 1
            ? "proposal_sections_saved"
            : "proposal_section_regenerated",
      properties: { review_codes: "repeated_paragraph_openers" },
    }));
    const items = learningReport(events);
    expect(items[0]?.id).toBe("repeated_paragraph_openers");
    expect(items[0]?.learned).toContain("3 drafts had consecutive paragraphs");
    expect(items[0]?.status).toBe("waiting");
    expect(approvedInstructions(["repeated_paragraph_openers"])[0]).toContain(
      "Open every paragraph with different words",
    );
  });

  it("turns a long sentence into a humanization rule", () => {
    const events = ["a", "b", "c"].map((id) => ({
      ...exported("", id),
      properties: { review_codes: "long_sentences" },
    }));
    const items = learningReport(events);
    expect(items[0]?.id).toBe("long_sentences");
    expect(items[0]?.why).toContain("buries the point");
    expect(approvedInstructions(["long_sentences"])[0]).toContain("one clear idea");
  });

  it("reports whether an approved rule lowered the finding rate", () => {
    const event = (id: string, createdAt: string, code = "") => ({
      ...exported(code, id),
      createdAt,
    });
    const events = [
      event("b1", "2026-12-01T10:00:00.000Z", "paragraphs_without_detail"),
      event("b2", "2026-12-02T10:00:00.000Z"),
      event("a1", "2026-12-05T10:00:00.000Z"),
      event("a2", "2026-12-06T10:00:00.000Z"),
      event("a3", "2026-12-07T10:00:00.000Z"),
    ];
    const proof = ruleProof(events, "paragraphs_without_detail", "2026-12-04T00:00:00.000Z");
    expect(proof.status).toBe("proven_drop");
    expect(proof.beforeDrafts).toBe(2);
    expect(proof.afterDrafts).toBe(3);
    expect(proof.summary).toContain("fell from 50%");
    const notProven = ruleProof(
      [
        event("b1", "2026-12-01T10:00:00.000Z", "paragraphs_without_detail"),
        event("a1", "2026-12-05T10:00:00.000Z", "paragraphs_without_detail"),
        event("a2", "2026-12-06T10:00:00.000Z", "paragraphs_without_detail"),
        event("a3", "2026-12-07T10:00:00.000Z", "paragraphs_without_detail"),
      ],
      "paragraphs_without_detail",
      "2026-12-04T00:00:00.000Z",
    );
    expect(notProven.status).toBe("not_proven");
    expect(notProven.summary).toContain("not fall");
  });

  it("keeps a humanization rule for a bullet-heavy draft", () => {
    const events = ["a", "b", "c"].map((id) => ({
      ...exported("", id),
      properties: { review_codes: "bullet_heavy" },
    }));
    const items = learningReport(events);
    expect(items[0]?.id).toBe("bullet_heavy");
    expect(approvedInstructions(["bullet_heavy"])[0]).toContain("connected paragraphs");
  });
});
