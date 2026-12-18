import { describe, expect, it } from "vitest";
import { countWords, readingGrade, splitSentences } from "@/lib/plain-language";
import { studioNextStep } from "@/lib/drafting/studio-next-step";

const base = {
  parsedBOM: true,
  parseBusy: false,
  readChecked: true,
  parseError: false,
  canReadNotice: true,
  pendingRequired: [] as string[],
  requiredCount: 2,
  draftedCount: 2,
};

describe("studio next-step guidance", () => {
  it("names the exact documents left to draft", () => {
    const step = studioNextStep({
      ...base,
      pendingRequired: ["Project Narrative", "Budget Justification"],
    });
    expect(step.title).toBe("Next step: draft 2 required documents");
    expect(step.body).toContain("Left to draft: Project Narrative, Budget Justification.");
    expect(step.action).toBe("Draft all required (2 left)");
  });

  it("names one remaining document in the title", () => {
    const step = studioNextStep({ ...base, pendingRequired: ["Project Narrative"] });
    expect(step.title).toBe("Next step: draft Project Narrative");
  });

  it("tells the founder what the notice read gives them", () => {
    const step = studioNextStep({ ...base, parsedBOM: false });
    expect(step.title).toBe("Next step: read the official notice");
    expect(step.body).toContain("questions, limits and scoring criteria");
    const add = studioNextStep({ ...base, parsedBOM: false, canReadNotice: false });
    expect(add.action).toBe("Add the notice link");
  });

  it("explains what to check before export", () => {
    const step = studioNextStep(base);
    expect(step.title).toBe("Next step: check your drafts, then export");
    expect(step.body).toContain("2 of 2 required documents have a draft");
    expect(step.body).toContain("submit it on the funder's own site");
  });

  it("keeps every next-step sentence short and easy to read", () => {
    const steps = [
      studioNextStep({ ...base, parsedBOM: false }),
      studioNextStep({ ...base, parsedBOM: false, parseError: true }),
      studioNextStep({ ...base, parsedBOM: false, canReadNotice: false }),
      studioNextStep({ ...base, pendingRequired: ["Project Narrative"] }),
      studioNextStep(base),
    ];
    for (const step of steps) {
      for (const text of [step.title, step.body, step.action]) {
        for (const sentence of splitSentences(text)) {
          expect(readingGrade(sentence), sentence).toBeLessThanOrEqual(9);
          expect(countWords(sentence), sentence).toBeLessThanOrEqual(22);
        }
      }
    }
  });
});
