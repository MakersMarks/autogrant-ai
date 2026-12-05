import { describe, expect, it } from "vitest";

import {
  disclosureTopics,
  intakeForDraft,
  publicDemographics,
} from "@/lib/grants-gov/sensitive-questions";

describe("disclosureTopics", () => {
  it("recognizes a notice that asks about a criminal record", () => {
    expect(disclosureTopics("Open to formerly incarcerated founders.")).toContain("justice");
    expect(disclosureTopics("Describe your criminal history in the narrative.")).toContain(
      "justice",
    );
    expect(disclosureTopics("This is a second chance program for returning citizens.")).toContain(
      "justice",
    );
    expect(disclosureTopics("Applicants undergo a background check before award.")).toContain(
      "justice",
    );
  });

  it("recognizes a notice that asks about litigation or tax debt", () => {
    expect(disclosureTopics("Disclose any pending litigation or judgments.")).toContain("legal");
    expect(disclosureTopics("List any tax liens or back taxes owed.")).toContain("legal");
  });

  it("stays silent for a notice that asks nothing of the kind", () => {
    expect(disclosureTopics("Equipment grants for Iowa manufacturers under 50 employees.")).toEqual(
      [],
    );
    expect(disclosureTopics("")).toEqual([]);
    expect(disclosureTopics(null)).toEqual([]);
  });

  it("reports both topics when one notice asks about both", () => {
    expect(
      disclosureTopics(
        "Applicants with a criminal record must disclose pending litigation in an attachment.",
      ),
    ).toEqual(["justice", "legal"]);
  });
});

describe("draft-safe intake", () => {
  it("drops the justice tag from the demographics a draft receives", () => {
    expect(publicDemographics(["black_owned", "justice_impacted", "rural_business"])).toEqual([
      "black_owned",
      "rural_business",
    ]);
  });

  it("keeps every other tag and ignores malformed values", () => {
    expect(publicDemographics(["minority_owned", 42, null, "veteran_owned"])).toEqual([
      "minority_owned",
      "veteran_owned",
    ]);
  });

  it("leaves the rest of the intake untouched", () => {
    const profile = {
      project_name: "Cedar & Sage",
      location: "Des Moines, IA",
      demographics: ["black_owned", "justice_impacted"],
    };
    expect(intakeForDraft(profile)).toEqual({
      project_name: "Cedar & Sage",
      location: "Des Moines, IA",
      demographics: ["black_owned"],
    });
  });

  it("passes a profile with no demographics through unchanged", () => {
    const profile = { project_name: "Cedar & Sage" };
    expect(intakeForDraft(profile)).toBe(profile);
  });
});
