import { describe, expect, it } from "vitest";
import {
  SAM_REGISTRATION_UI_VISIBLE,
  isFederalGrantTarget,
  isValidSamUei,
  parseSamEntityResponse,
  samBackendReview,
  samBusinessNameMatch,
  samPurposeSupportsAssistance,
  samRegistrationSignals,
  samRegistrationVerdict,
  samReviewIssues,
  samStateMatch,
  visibleSamTextLines,
} from "@/lib/grants/sam-registration";

describe("SAM.gov registration helpers", () => {
  it("keeps the SAM.gov feature out of the front end for now", () => {
    expect(SAM_REGISTRATION_UI_VISIBLE).toBe(false);
  });

  it("accepts valid UEIs that contain Q and rejects I or O", () => {
    expect(isValidSamUei("WM1KQNQGV7M9")).toBe(true);
    expect(isValidSamUei("UE9QJD4KK1L6")).toBe(true);
    expect(isValidSamUei("wm1kqnqgv7m9")).toBe(true);
    expect(isValidSamUei("ABCDEFGHIJKL")).toBe(false);
    expect(isValidSamUei("ABCDEFGHOKLM")).toBe(false);
    expect(isValidSamUei("ABCDEFGHJKL")).toBe(false);
  });

  it("reads SAM.gov word and code statuses", () => {
    expect(samRegistrationVerdict("Active")).toBe("active");
    expect(samRegistrationVerdict("ACTIVE")).toBe("active");
    expect(samRegistrationVerdict("A")).toBe("active");
    expect(samRegistrationVerdict("Expired")).toBe("expired");
    expect(samRegistrationVerdict("E")).toBe("expired");
    expect(samRegistrationVerdict("Inactive")).toBe("inactive");
    expect(samRegistrationVerdict("I")).toBe("inactive");
    expect(samRegistrationVerdict("Submitted")).toBe("unknown");
    expect(samRegistrationVerdict(undefined)).toBe("unknown");
  });

  it("reads the verified entity identity and status for backend use", () => {
    const result = parseSamEntityResponse(
      {
        entityData: [
          {
            entityRegistration: {
              ueiSAM: "WM1KQNQGV7M9",
              cageCode: "1A2B3",
              legalBusinessName: "Mercer Auto & Diesel LLC",
              registrationStatus: "Active",
              registrationExpirationDate: "2027-01-07",
              purposeOfRegistrationDesc: "Federal Assistance Awards",
            },
            physicalAddress: {
              city: "St. Cloud",
              stateOrProvinceCode: "MN",
              countryCode: "USA",
            },
            naicsCode: ["811111", "811198"],
          },
        ],
      },
      { uei: "wm1kqnqgv7m9" },
    );
    expect(result).toMatchObject({
      status: "active",
      expirationDate: "2027-01-07",
      entity: {
        uei: "WM1KQNQGV7M9",
        cageCode: "1A2B3",
        legalName: "Mercer Auto & Diesel LLC",
        purposeOfRegistration: "Federal Assistance Awards",
        city: "St. Cloud",
        state: "MN",
        country: "USA",
        naicsCodes: ["811111", "811198"],
      },
    });
  });

  it("reports a missing record or a UEI/CAGE mismatch", () => {
    expect(parseSamEntityResponse({ entityData: [] }, { uei: "WM1KQNQGV7M9" })).toEqual({
      status: "not_found",
    });
    expect(
      parseSamEntityResponse(
        {
          entityData: [
            {
              entityRegistration: {
                ueiSAM: "WM1KQNQGV7M9",
                cageCode: "ZZZZZ",
                registrationStatus: "A",
              },
            },
          ],
        },
        { uei: "WM1KQNQGV7M9", cageCode: "1A2B3" },
      ),
    ).toEqual({ status: "identifier_mismatch" });
  });

  it("throws on a response that is not a SAM.gov entity list", () => {
    expect(() => parseSamEntityResponse({ error: "bad" }, { uei: "WM1KQNQGV7M9" })).toThrow(
      /unexpected response/u,
    );
  });

  it("turns status and expiry into backend signals for a federal deadline", () => {
    const active = parseSamEntityResponse(
      {
        entityData: [
          {
            entityRegistration: {
              ueiSAM: "WM1KQNQGV7M9",
              registrationStatus: "Active",
              registrationExpirationDate: "2027-01-07",
            },
          },
        ],
      },
      { uei: "WM1KQNQGV7M9" },
    );
    expect(
      samRegistrationSignals(active, { now: "2026-12-19", deadline: "2027-01-01" }),
    ).toMatchObject({
      federalAwardsReady: true,
      renewalDueSoon: true,
      expiresBeforeDeadline: false,
      nextStep: "ready_for_federal_awards",
    });
    expect(
      samRegistrationSignals(active, { now: "2026-12-19", deadline: "2027-02-15" }),
    ).toMatchObject({
      federalAwardsReady: false,
      expiresBeforeDeadline: true,
      nextStep: "renew_before_applying",
    });
    expect(
      samRegistrationSignals(
        { status: "expired", expirationDate: "2026-11-01", entity: {} as never },
        { now: "2026-12-19" },
      ),
    ).toMatchObject({
      federalAwardsReady: false,
      nextStep: "renew_before_applying",
    });
    expect(samRegistrationSignals({ status: "not_found" }, { now: "2026-12-19" })).toMatchObject({
      federalAwardsReady: false,
      nextStep: "verify_registration",
    });
  });

  it("hides source requirement lines that name a hidden SAM or UEI rule", () => {
    expect(
      visibleSamTextLines([
        "A for-profit business with five or fewer employees",
        "A full SAM.gov registration with a Unique Entity ID; the process can start before the deadline",
        "Provide your UEI",
      ]),
    ).toEqual(["A for-profit business with five or fewer employees"]);
  });

  it("compares business names and states for backend identity checks", () => {
    expect(samBusinessNameMatch("Mercer Auto & Diesel LLC", "Mercer Auto and Diesel")).toBe(true);
    expect(samBusinessNameMatch("Mercer Auto LLC", "Mercer Diesel")).toBe(false);
    expect(samBusinessNameMatch(null, "Mercer Auto")).toBeNull();
    expect(samStateMatch("MN", "St. Cloud, MN")).toBe(true);
    expect(samStateMatch("MN", "Iowa")).toBe(false);
    expect(samStateMatch(null, "MN")).toBeNull();
  });

  it("reads whether the registration purpose covers federal assistance", () => {
    expect(samPurposeSupportsAssistance("Federal Assistance Awards")).toBe(true);
    expect(samPurposeSupportsAssistance("All Awards")).toBe(true);
    expect(samPurposeSupportsAssistance("Contracts")).toBe(false);
    expect(samPurposeSupportsAssistance("Family owned business")).toBeNull();
    expect(samPurposeSupportsAssistance(null)).toBeNull();
  });

  it("builds one backend review for renewal and identity checks", () => {
    const result = parseSamEntityResponse(
      {
        entityData: [
          {
            entityRegistration: {
              ueiSAM: "WM1KQNQGV7M9",
              legalBusinessName: "Mercer Auto & Diesel LLC",
              registrationStatus: "Active",
              registrationExpirationDate: "2027-01-07",
              purposeOfRegistrationDesc: "Federal Assistance Awards",
            },
            physicalAddress: { stateOrProvinceCode: "MN" },
          },
        ],
      },
      { uei: "WM1KQNQGV7M9" },
    );
    const good = samBackendReview(result, {
      now: "2026-12-19",
      deadline: "2027-01-01",
      profile: { legalName: "Mercer Auto and Diesel", state: "St. Cloud, MN" },
    });
    expect(good).toMatchObject({
      supportsFederalAssistance: true,
      legalNameMatch: true,
      stateMatch: true,
      nextStep: "ready_for_federal_awards",
    });
    expect(good.flags).toEqual(["renewal_due_soon"]);

    const mismatched = samBackendReview(result, {
      now: "2026-12-19",
      deadline: "2027-02-15",
      profile: { legalName: "Another Shop LLC", state: "IA" },
    });
    expect(mismatched.nextStep).toBe("renew_before_applying");
    expect(mismatched.flags).toEqual(
      expect.arrayContaining([
        "expires_before_deadline",
        "renewal_due_soon",
        "legal_name_mismatch",
        "state_mismatch",
      ]),
    );
  });

  it("recognizes federal grant targets from the tier, pool or id", () => {
    expect(isFederalGrantTarget({ tier: "[Federal]" })).toBe(true);
    expect(isFederalGrantTarget({ poolTier: "federal" })).toBe(true);
    expect(isFederalGrantTarget({ poolTier: "federal_innovation" })).toBe(true);
    expect(isFederalGrantTarget({ grantId: "123456" })).toBe(true);
    expect(isFederalGrantTarget({ grantId: "sbir-topic-abc" })).toBe(true);
    expect(
      isFederalGrantTarget({
        grantId: "awesome-foundation",
        poolTier: "foundation",
        tier: "[Foundation]",
      }),
    ).toBe(false);
  });

  it("turns review flags into plain issues with no hidden feature labels", () => {
    const result = parseSamEntityResponse(
      {
        entityData: [
          {
            entityRegistration: {
              ueiSAM: "WM1KQNQGV7M9",
              registrationStatus: "Expired",
              registrationExpirationDate: "2026-11-01",
            },
          },
        ],
      },
      { uei: "WM1KQNQGV7M9" },
    );
    const issues = samReviewIssues(
      samBackendReview(result, { now: "2026-12-19", deadline: "2027-01-15" }),
    );
    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        "expired_or_inactive",
        "expires_before_deadline",
        "renewal_due_soon",
      ]),
    );
    expect(issues.find((issue) => issue.code === "expired_or_inactive")?.blocksSubmission).toBe(
      true,
    );
    expect(issues.find((issue) => issue.code === "renewal_due_soon")?.blocksSubmission).toBe(false);
    expect(
      issues.every((issue) => !/\b(?:sam\.gov|uei|cage)\b|unique entity/iu.test(issue.message)),
    ).toBe(true);
  });
});
