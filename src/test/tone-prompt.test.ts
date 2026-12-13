import { describe, expect, it } from "vitest";
import { buildDocumentPrompt, calibrateFounderVoiceSample } from "@/lib/ai/proposal-policy";

const sample = "We open the door at six and the first parent is already waiting under the awning.";

function promptWith(toneSample?: string) {
  return buildDocumentPrompt(
    "statement_of_need",
    { project_name: "Hannah's Daycare" },
    [],
    { title: "Community Child Care Grant", requirements: {} },
    "VOICE: write as the founder in first-person plural.",
    undefined,
    [],
    [],
    toneSample,
  );
}

describe("founder-edited tone sample", () => {
  it("reaches the prompt with a tone-only rule", () => {
    const result = promptWith(sample);
    expect(result.prompt).toContain("the first parent is already waiting under the awning");
    expect(result.system).toContain("founderToneSample");
    expect(result.system).toContain("never reuse a fact");
  });

  it("is absent when the founder edited nothing", () => {
    const result = promptWith(undefined);
    expect(result.prompt).not.toContain("founderToneSample");
    expect(result.system).not.toContain("founderToneSample");
  });

  it("keeps the onboarding calibration on its own two-sentence sample", () => {
    const calibration = calibrateFounderVoiceSample("We serve families. We open at six.");
    expect(calibration.sentenceCount).toBe(2);
  });
});
