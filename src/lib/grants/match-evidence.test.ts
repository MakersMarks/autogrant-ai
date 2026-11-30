import { describe, expect, it } from "vitest";
import { summarizeMatchEvidence } from "./match-evidence";

describe("summarizeMatchEvidence", () => {
  it("returns nothing for missing proof", () => {
    expect(summarizeMatchEvidence(undefined)).toEqual({ evidence: [], caveats: [] });
    expect(summarizeMatchEvidence(["  ", ""])).toEqual({ evidence: [], caveats: [] });
  });

  it("keeps positive matches out of the caveat list and deduplicates", () => {
    expect(
      summarizeMatchEvidence([
        "Applicant location matches the listed IA geographic scope.",
        "No demographic/set-aside restriction is listed for this opportunity.",
        "Applicant location matches the listed IA geographic scope.",
      ]),
    ).toEqual({
      evidence: ["Applicant location matches the listed IA geographic scope."],
      caveats: ["No demographic/set-aside restriction is listed for this opportunity."],
    });
  });

  it("treats set-aside, missing-evidence, and zero-of lines as caveats", () => {
    const result = summarizeMatchEvidence([
      "Listed set-aside(s) veteran_owned are not confirmed by the profile; verify the official eligibility rules.",
      "Required Vault evidence is missing.",
      "0 of 4 baseline Vault documents are available.",
      "Self-reported profile qualification matches the listed women_owned set-aside; certification is not verified.",
    ]);

    expect(result.caveats).toHaveLength(3);
    expect(result.evidence).toEqual([
      "Self-reported profile qualification matches the listed women_owned set-aside; certification is not verified.",
    ]);
  });
});
