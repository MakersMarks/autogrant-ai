import { describe, expect, it } from "vitest";
import {
  matchesGrantQuery,
  matchesPoolEligibility,
  matchesPoolFilters,
  matchesPoolSector,
} from "@/lib/grants/feed-filters";
import type { UnifiedGrant } from "@/lib/grants";

function grant(overrides: Partial<UnifiedGrant> = {}): UnifiedGrant {
  return {
    id: "test-grant",
    grantTier: "Foundation",
    poolTier: "foundation",
    title: "Main Street Business Grant",
    funderName: "Example Funder",
    funderType: "private_foundation",
    awardFloor: 1000,
    awardCeiling: 25000,
    deadline: "Rolling",
    isRolling: true,
    costSharingRequired: false,
    eligibleEntityTypes: ["for_profit"],
    demographicSetAsides: [],
    geographicScope: { level: "national" },
    applicationMethod: "online_portal",
    directApplyUrl: "https://example.org/apply",
    isFreeToApply: true,
    summaryText: "A general small business grant.",
    ...overrides,
  };
}

describe("pool feed filters", () => {
  it("matches every typed search word in the card fields", () => {
    expect(matchesGrantQuery(grant(), "main street")).toBe(true);
    expect(matchesGrantQuery(grant(), "fixed microgrant")).toBe(false);
    expect(
      matchesGrantQuery(grant({ summaryText: "Covers equipment and tools." }), "equipment"),
    ).toBe(true);
    expect(matchesGrantQuery(grant(), "   ")).toBe(true);
  });

  it("maps general, health, technology and agriculture programs to sectors", () => {
    expect(matchesPoolSector(grant(), "BC")).toBe(true);
    expect(matchesPoolSector(grant(), "HL")).toBe(false);
    expect(matchesPoolSector(grant(), "all")).toBe(false);
    expect(matchesPoolSector(grant(), "")).toBe(true);
    const health = grant({ title: "Community Health Clinic Grant" });
    expect(matchesPoolSector(health, "HL")).toBe(true);
    expect(matchesPoolSector(health, "BC")).toBe(false);
    const tech = grant({ title: "Software Innovation Grant" });
    expect(matchesPoolSector(tech, "ST")).toBe(true);
    expect(matchesPoolSector(tech, "HL")).toBe(false);
  });

  it("translates Grants.gov eligibility groups to pool applicant types", () => {
    expect(matchesPoolEligibility(grant(), "23|22|99|25")).toBe(true);
    expect(matchesPoolEligibility(grant(), "12|13|99|25")).toBe(false);
    const nonprofit = grant({ eligibleEntityTypes: ["nonprofit_501c3"] });
    expect(matchesPoolEligibility(nonprofit, "12|13|99|25")).toBe(true);
    expect(matchesPoolEligibility(nonprofit, "23|22|99|25")).toBe(false);
    expect(matchesPoolEligibility(grant(), "")).toBe(true);
  });

  it("applies keyword, sector, eligibility, amount and deadline together", () => {
    const base = {
      category: "BC",
      eligibility: "23|22|99|25",
      todayIso: "2026-12-19",
    };
    expect(matchesPoolFilters(grant(), { ...base, keyword: "street" })).toBe(true);
    expect(matchesPoolFilters(grant(), { ...base, keyword: "health" })).toBe(false);
    expect(matchesPoolFilters(grant(), { ...base, maxAmt: 25000 })).toBe(true);
    // An unknown or varying amount cannot be confirmed inside a cap.
    expect(matchesPoolFilters(grant({ awardCeiling: 0 }), { ...base, maxAmt: 25000 })).toBe(false);
    expect(matchesPoolFilters(grant(), { ...base, deadline: "30" })).toBe(false);
    const closingSoon = grant({
      isRolling: false,
      closeDate: "2026-12-24",
      deadline: "Closes December 24, 2026",
    });
    expect(matchesPoolFilters(closingSoon, { ...base, deadline: "30" })).toBe(true);
    expect(matchesPoolFilters(closingSoon, { ...base, deadline: "last" })).toBe(true);
  });
});
