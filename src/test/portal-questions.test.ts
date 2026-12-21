import { describe, expect, it } from "vitest";
import { portalOnlyRequirements } from "@/lib/ai/rfp-parser";
import {
  mergePortalQuestions,
  portalQuestionsFromText,
} from "@/lib/grants/portal-questions";

describe("portal question paste", () => {
  it("reads one question per line with its word or character limit", () => {
    const parsed = portalQuestionsFromText(
      [
        "1. Describe your business. (500 characters)",
        "2. How will you use the grant funds? (250 words)",
        "3. What is your email address?",
      ].join("\n"),
    );
    expect(parsed.prompts.map((prompt) => prompt.question)).toEqual([
      "Describe your business.",
      "How will you use the grant funds?",
    ]);
    expect(parsed.prompts[0]?.maxCharacters).toBe(500);
    expect(parsed.prompts[1]?.maxWords).toBe(250);
    expect(parsed.prompts.every((prompt) => prompt.userProvided)).toBe(true);
  });

  it("keeps narrative prompts that mention a business name or a website", () => {
    const parsed = portalQuestionsFromText(
      [
        "Describe your business name and what problem you solve.",
        "Tell us about your website and how customers find you.",
        "What is your website?",
      ].join("\n"),
    );
    expect(parsed.prompts.map((prompt) => prompt.question)).toEqual([
      "Describe your business name and what problem you solve.",
      "Tell us about your website and how customers find you.",
    ]);
  });

  it("reads scoring weights printed on their own lines", () => {
    const parsed = portalQuestionsFromText(
      "Impact and outcomes — 25%\nDescribe the plan for your business.",
    );
    expect(parsed.criteria.map((item) => item.criterion)).toContain("Impact and outcomes");
    expect(parsed.criteria[0]?.weightPercent).toBe(25);
    expect(parsed.criteria.every((item) => item.userProvided)).toBe(true);
  });

  it("merges pasted questions into a gated checklist as partial and skips duplicates", () => {
    const base = portalOnlyRequirements({
      grantId: "gated-1",
      grantTitle: "Gated Grant",
      note: "The funder portal needs a sign-in.",
    });
    const parsed = portalQuestionsFromText(
      "Describe your business. (500 characters)\nHow will you use the grant funds? (250 words)",
    );
    const merged = mergePortalQuestions(base, parsed);
    expect(merged.addedPrompts).toBe(2);
    expect(merged.requirements.extractionStatus).toBe("partial");
    expect(merged.requirements.extractedPrompts?.every((prompt) => prompt.userProvided)).toBe(true);
    expect(merged.requirements.dossierState).not.toBe("verified");
    expect(merged.requirements.extractionNotes?.join(" ")).toMatch(/2 questions were pasted from the funder portal/i);
    expect(merged.requirements.extractionNotes?.join(" ")).not.toMatch(/and 0 scoring items/u);

    const again = mergePortalQuestions(merged.requirements, parsed);
    expect(again.addedPrompts).toBe(0);
    expect(again.addedCriteria).toBe(0);
  });
});
