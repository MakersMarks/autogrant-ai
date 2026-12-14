import { describe, expect, it } from "vitest";

import { isTestAccountEmail } from "@/lib/analytics/events";

describe("isTestAccountEmail", () => {
  it("recognises the one QA account and the old audit accounts", () => {
    for (const email of [
      "qa.autogrant.20261213@example.com",
      "qa.citystate.20261130@example.com",
      "audit5_1796531745@autogrant.ai",
      "audit-applicant@example.com",
      "live_1796520904@autogrant-live.test",
      "buffy.check.20261201@example.com",
      "iowa_founder_1796444051@example.com",
    ]) {
      expect(isTestAccountEmail(email), email).toBe(true);
    }
  });

  it("leaves a real founder's address alone", () => {
    for (const email of [
      "magoneesupport@gmail.com",
      "miawash745@gmail.com",
      "jordan@breadandco.com",
      "owner@riversidebakery.com",
      "",
      null,
    ]) {
      expect(isTestAccountEmail(email), String(email)).toBe(false);
    }
  });

  it("ignores letter case and spaces", () => {
    expect(isTestAccountEmail("  QA.Tester@Example.com ")).toBe(true);
  });
});
