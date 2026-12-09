import { describe, expect, it } from "vitest";
import {
  applicantPronoun,
  buildDocumentPrompt,
  measureFounderVoice,
  voiceDirective,
} from "@/lib/ai/proposal-policy";

describe("applicant pronoun", () => {
  it("uses the pronoun the applicant actually writes in", () => {
    expect(voiceDirective(null, "I run a catering kitchen.")).toContain(
      'first-person singular ("I")',
    );
    expect(voiceDirective(null, "We run a catering kitchen.")).toContain(
      'first-person plural ("we")',
    );
    // No first-person signal at all: a proposal is the business speaking to a
    // funder, so the fallback is the funder-facing "we", never "the applicant".
    expect(applicantPronoun("AutoGrant.ai", "Equipment & Assets")).toBe("we");
    expect(applicantPronoun()).toBe("we");
  });

  it("prefers the founder's own sample over the intake template", () => {
    const voice = voiceDirective(
      null,
      "I need working capital.",
      "We cook soul food for our neighbors. Our family runs the kitchen.",
    );
    expect(voice).toContain('first-person plural ("we")');
  });

  it("tells the model not to switch pronouns mid-document", () => {
    expect(voiceDirective(null, "I serve families.")).toContain(
      'do not switch between "I" and "we"',
    );
  });
});

describe("measured voice signals reach drafting", () => {
  it("carries the deterministic sample signals into the document system prompt", () => {
    const sample =
      "We build tools for local families. Our platform uses data to help rural communities.";
    const voice = voiceDirective(null, "AutoGrant.ai General Working Capital", sample);
    const request = buildDocumentPrompt("executive_summary", {}, [], {}, voice);

    expect(request.system).toContain("words per sentence");
    expect(request.system).toContain("no passive cues detected");
    expect(request.system).toContain('first-person plural ("we")');
  });

  it("does not block drafting when the sample is outside the 2–3 sentence window", () => {
    expect(measureFounderVoice("Only one sentence here.")).toBeNull();
    const voice = voiceDirective(null, "I serve families.", "Only one sentence here.");
    expect(voice).not.toContain("words per sentence");
    expect(voice).toContain('first-person singular ("I")');
  });
});
