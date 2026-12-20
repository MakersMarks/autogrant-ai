import { describe, expect, it } from "vitest";

import type { UnifiedGrant } from "@/lib/grants";
import { grantFromPool } from "@/lib/grants/draft-grant";
import { draftVerdict } from "@/lib/grants/draft-fit";

/** A complete pooled record, so each test changes only the rule it reads. */
const pool = (over: Partial<UnifiedGrant> = {}): UnifiedGrant => ({
  id: "pool-1",
  poolTier: "foundation",
  title: "Iowa small business grant",
  funderName: "Example Funder",
  funderType: "private_foundation",
  awardFloor: 1_000,
  awardCeiling: 10_000,
  deadline: "Rolling",
  isRolling: true,
  costSharingRequired: false,
  eligibleEntityTypes: ["for_profit"],
  demographicSetAsides: [],
  geographicScope: { level: "national" },
  applicationMethod: "online_portal",
  directApplyUrl: "https://example.org/apply",
  isFreeToApply: true,
  summaryText: "A grant for small businesses.",
  ...over,
});

const owner = {
  entity_type: "LLC",
  location: "Des Moines, IA 50309",
  months_in_business: 38,
  employee_count: 3,
};

const saved = { hasEin: true, hasUei: true, ownerType: "none", city: "Des Moines" };

const check = (
  over: Partial<UnifiedGrant> = {},
  industry = "hair salon",
  answers: Record<string, unknown> = saved,
) => draftVerdict(grantFromPool(pool(over), "BC"), owner, answers, industry);

describe("draft eligibility gate", () => {
  it("blocks a program limited to another state with the state named", () => {
    const verdict = check({
      title: "Alaska small business grant",
      geographicScope: { level: "state_specific", allowedStates: ["AK"] },
    });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("Alaska");
    expect(verdict.reason).toContain("Iowa");
  });

  it("blocks a program for another trade for a salon and for a daycare", () => {
    const marine = {
      title: "Alaska Marine Fisheries Grant",
      summaryText: "For marine and fishery businesses.",
    };
    expect(check(marine, "hair salon").status).toBe("blocked");
    expect(check(marine, "daycare and preschool").status).toBe("blocked");
    expect(check(marine, "hair salon").reason).toContain("trade");
  });

  it("keeps a general program open to a salon and to a daycare", () => {
    expect(check({}, "hair salon").status).toBe("eligible");
    expect(check({}, "daycare and preschool").status).toBe("eligible");
  });

  it("does not block a general program whose summary lists many trades", () => {
    const broad = {
      title: "Main Street small business grant",
      summaryText: "Open to food, agriculture, retail and personal care businesses.",
    };
    expect(check(broad, "hair salon").status).toBe("eligible");
    expect(check(broad, "daycare and preschool").status).toBe("eligible");
  });

  it("does not treat HUBZone as a minority-owner rule", () => {
    expect(
      check({ setAsides: ["HUBZone"], demographicSetAsides: ["hubzone_or_low_income"] }).status,
    ).toBe("eligible");
  });

  it("blocks a women-only program for an owner who is not woman-owned", () => {
    expect(check({ demographicSetAsides: ["women_owned"] }).status).toBe("blocked");
    expect(
      check({ demographicSetAsides: ["women_owned"] }, "hair salon", {
        ...saved,
        ownerType: "woman",
      }).status,
    ).toBe("eligible");
  });

  it("blocks a program that leaves out for-profit businesses", () => {
    const verdict = check({ eligibleEntityTypes: ["nonprofit_501c3"] });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("for-profit");
  });

  it("blocks an owner above the published employee cap", () => {
    expect(
      draftVerdict(
        grantFromPool(pool({ maxEmployees: 20 }), "BC"),
        { ...owner, employee_count: 60 },
        saved,
        "hair salon",
      ).status,
    ).toBe("blocked");
  });

  it("uses exact months for a minimum-age rule", () => {
    expect(check({ minMonthsInBusiness: 36 }).status).toBe("eligible");
    expect(check({ minMonthsInBusiness: 48 }).status).toBe("blocked");
  });

  it("reads an operating-business rule from the program record for any program", () => {
    const first = grantFromPool(
      pool({
        id: "operating-program-one",
        title: "Shophand Small Business Boost Grant",
        prerequisites: ["Actively operating business"],
        summaryText: "A grant for a for-profit business that is already operating.",
      }),
      "BC",
    );
    const second = grantFromPool(
      pool({
        id: "operating-program-two",
        title: "Main Street Growth Grant",
        prerequisites: ["Business must be currently operating"],
        summaryText: "A grant for established Main Street businesses.",
      }),
      "BC",
    );
    expect(first.screen?.requiresOperatingBusiness).toBe(true);
    expect(second.screen?.requiresOperatingBusiness).toBe(true);
    for (const grant of [first, second]) {
      const verdict = draftVerdict(
        grant,
        { lifecycle_stage: "Idea / Pre-Launch" },
        saved,
        "hair salon",
      );
      expect(verdict.status).toBe("blocked");
      expect(verdict.code).toBe("requires_operating_business");
      expect(verdict.reason).toContain("actively operating");
    }

    const withoutRule = grantFromPool(
      pool({
        id: "operating-program-three",
        title: "Open Small Business Grant",
        summaryText: "A grant for small businesses.",
      }),
      "BC",
    );
    expect(withoutRule.screen?.requiresOperatingBusiness).toBeUndefined();
    expect(
      draftVerdict(withoutRule, { lifecycle_stage: "Idea / Pre-Launch" }, saved, "hair salon")
        .status,
    ).toBe("eligible");
  });

  it("blocks a pre-launch applicant when a program sets a minimum operating age", () => {
    const grant = grantFromPool(pool({ minMonthsInBusiness: 6 }), "BC");
    const verdict = draftVerdict(
      grant,
      { lifecycle_stage: "Idea / Pre-Launch" },
      saved,
      "hair salon",
    );
    expect(verdict.status).toBe("blocked");
    expect(verdict.code).toBe("too_new");
    expect(verdict.reason).toContain("6 months");
  });

  it("does not treat a negated operating sentence as a requirement", () => {
    const grant = grantFromPool(
      pool({
        id: "open-to-ideas",
        title: "Startup Idea Grant",
        summaryText: "Pre-launch applicants do not need to be operating to apply.",
      }),
      "BC",
    );
    expect(grant.screen?.requiresOperatingBusiness).toBeUndefined();
    expect(
      draftVerdict(grant, { lifecycle_stage: "Idea / Pre-Launch" }, saved, "hair salon").status,
    ).toBe("eligible");
  });

  it("blocks a program limited to another city", () => {
    const verdict = check({
      title: "Nashville storefront grant",
      geographicScope: { level: "local_county", allowedCities: ["Nashville"] },
    });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("Nashville");
  });

  it("re-reads the answers passed at the moment the draft starts", () => {
    const womenOnly = {
      demographicSetAsides: ["women_owned"] as UnifiedGrant["demographicSetAsides"],
    };
    const grant = grantFromPool(pool(womenOnly), "BC");
    expect(draftVerdict(grant, owner, { ...saved, ownerType: "woman" }, "hair salon").status).toBe(
      "eligible",
    );
    expect(draftVerdict(grant, owner, { ...saved, ownerType: "none" }, "hair salon").status).toBe(
      "blocked",
    );
  });

  it("keeps the SAM.gov UEI gate in the backend only", () => {
    const federal = pool({ poolTier: "federal", title: "Federal small business grant" });
    const grant = grantFromPool(federal, "BC");
    expect(draftVerdict(grant, owner, { ...saved, hasUei: false }, "hair salon").status).not.toBe(
      "blocked",
    );
    expect(
      draftVerdict(grant, owner, { ...saved, hasUei: false }, "hair salon", { includeSam: true })
        .status,
    ).toBe("blocked");
  });

  it("carries every published rule from the pool onto the grant", () => {
    const grant = grantFromPool(
      pool({
        poolTier: "federal",
        maxEmployees: 20,
        minEmployees: 2,
        minMonthsInBusiness: 24,
        eligibleEntityTypes: ["for_profit", "nonprofit_501c3"],
        demographicSetAsides: ["veteran_owned"],
        setAsides: ["WOSB"],
        geographicScope: { level: "state_specific", allowedStates: ["IA"] },
      }),
      "BC",
    );
    expect(grant.screen).toMatchObject({
      federal: true,
      requiresUei: true,
      maxEmployees: 20,
      minEmployees: 2,
      minMonthsInBusiness: 24,
      states: ["IA"],
    });
    expect(grant.screen?.allowsForProfit).toBeUndefined();
    expect(grant.screen?.setAsides).toEqual(["WOSB", "veteran_owned"]);
  });
});
