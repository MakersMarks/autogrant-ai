import { describe, expect, it } from "vitest";

import {
  LEARNING_MIN_EXPORTS,
  approvedInstructions,
  learningReport,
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
      "3 exports had a long paragraph with no number, no named place or partner, and no way to measure the change.",
    );
    expect(items[0]?.change).toContain("one line to the writer prompt");
    expect(items[0]?.why).toContain("reviewer");
  });

  it("keeps collecting below the threshold", () => {
    const items = learningReport(three.slice(0, LEARNING_MIN_EXPORTS - 1));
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
    expect(lines[0]).toContain("bracketed placeholder");
  });

  it("has one plain instruction for every rule it can propose", () => {
    for (const code of [
      "paragraphs_without_detail",
      "figures_not_in_supplied_facts",
      "banned_terms_found",
      "repetitive_lengths_or_sentences",
    ]) {
      const [line] = approvedInstructions([code]);
      expect(line?.length ?? 0, code).toBeGreaterThan(40);
    }
  });
});
