import { describe, expect, it } from "vitest";

import {
  applicantFactsFromQuiz,
  applicantRequirementWarnings,
  detectApplicantRequirements,
} from "@/lib/grants-gov/applicant-requirements";

const NO_FACTS = { citizenship: null, age: null };
const CITIZEN = { citizenship: "us_citizen" as const, age: { minYears: 25, maxYears: 39 } };

describe("detectApplicantRequirements", () => {
  it("finds a citizen-or-permanent-resident rule", () => {
    expect(
      detectApplicantRequirements(
        "Eligible applicants must be U.S. citizens or permanent residents of the United States.",
      ).citizenship,
    ).toBe("us_citizen_or_pr");
  });

  it("finds a citizen-only rule", () => {
    expect(
      detectApplicantRequirements("This program is open to U.S. citizens only.").citizenship,
    ).toBe("us_citizen");
  });

  it("does not invent a requirement from unrelated prose", () => {
    expect(
      detectApplicantRequirements("Funding for civic technology that improves citizen services.")
        .citizenship,
    ).toBeNull();
  });

  it("reads an age range and a minimum", () => {
    expect(detectApplicantRequirements("Open to founders ages 16 to 24.")).toMatchObject({
      ageMin: 16,
      ageMax: 24,
    });
    expect(
      detectApplicantRequirements("Applicants must be at least 21 years of age."),
    ).toMatchObject({ ageMin: 21, ageMax: null });
  });

  it("ignores numbers that cannot be an applicant age", () => {
    expect(detectApplicantRequirements("Up to 500 employees may apply.").ageMax).toBeNull();
  });

  it("does not show a program's participant age rule as an applicant requirement", () => {
    const cases = [
      "The program serves youth participants between the ages of 14 and 24.",
      "Serves youth ages 14-24 through paid internships.",
      "Participants must be at least 18 years old to enroll.",
      "Eligible applicants are organizations serving students aged 14-24.",
      "Enrolled participants aged 16 to 21 receive a stipend.",
      "The applicant must serve children ages 5 through 12 in its after-school program.",
    ];
    for (const text of cases) {
      expect(detectApplicantRequirements(text), text).toMatchObject({
        ageMin: null,
        ageMax: null,
      });
    }
  });

  it("keeps an applicant age rule and drops the participant sentence beside it", () => {
    expect(
      detectApplicantRequirements(
        "Applicants must be at least 18 years of age. Participants ages 6-12 are enrolled in the summer program.",
      ),
    ).toMatchObject({ ageMin: 18, ageMax: null });
  });

  it("ignores an age range with no subject instead of guessing it applies", () => {
    expect(detectApplicantRequirements("Ages 18-24.")).toMatchObject({
      ageMin: null,
      ageMax: null,
    });
  });
});

describe("applicantRequirementWarnings", () => {
  it("warns a permanent resident about a citizen-only program", () => {
    const warnings = applicantRequirementWarnings(
      { citizenship: "us_citizen", ageMin: null, ageMax: null },
      { citizenship: "permanent_resident", age: null },
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Requires U.S. citizenship");
    expect(warnings[0]).toContain("permanent resident");
  });

  it("warns when the profile does not record citizenship at all", () => {
    const warnings = applicantRequirementWarnings(
      { citizenship: "us_citizen", ageMin: null, ageMax: null },
      NO_FACTS,
    );
    expect(warnings[0]).toContain("does not say");
  });

  it("stays quiet when the applicant is a citizen", () => {
    expect(
      applicantRequirementWarnings(
        { citizenship: "us_citizen_or_pr", ageMin: null, ageMax: null },
        CITIZEN,
      ),
    ).toEqual([]);
  });

  it("warns when the age band cannot satisfy the age rule", () => {
    const tooYoung = applicantRequirementWarnings(
      { citizenship: null, ageMin: 40, ageMax: null },
      CITIZEN,
    );
    expect(tooYoung[0]).toContain("aged 40 or older");

    const tooOld = applicantRequirementWarnings(
      { citizenship: null, ageMin: null, ageMax: 24 },
      CITIZEN,
    );
    expect(tooOld[0]).toContain("24 or younger");
  });
});

describe("applicantFactsFromQuiz", () => {
  it("maps the quiz answers it can trust", () => {
    expect(applicantFactsFromQuiz({ i_work_auth: "citizen", i_age_band: "25_39" })).toEqual({
      citizenship: "us_citizen",
      age: { minYears: 25, maxYears: 39 },
    });
  });

  it("leaves unanswered facts unknown instead of guessing", () => {
    expect(applicantFactsFromQuiz({})).toEqual({ citizenship: null, age: null });
    expect(applicantFactsFromQuiz({ i_work_auth: "prefer_not" })).toEqual({
      citizenship: null,
      age: null,
    });
  });
});
