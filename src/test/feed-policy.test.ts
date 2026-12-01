import { describe, expect, it } from "vitest";

import {
  defaultSearchAwardCeiling,
  isActionableGrant,
  isCurrentOrDirectoryGrant,
  isProgramDirectoryGrant,
} from "@/lib/grants/feed-policy";
import { localRegistry } from "@/lib/grants/sources/local-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";

function stateGrant(id: string) {
  const grant = stateRegistry.find((entry) => entry.id === id);
  if (!grant) throw new Error(`Missing state grant fixture: ${id}`);
  return grant;
}

function localGrant(id: string) {
  const grant = localRegistry.find((entry) => entry.id === id);
  if (!grant) throw new Error(`Missing local grant fixture: ${id}`);
  return grant;
}

describe("curated grant feed policy", () => {
  it("keeps closed South Carolina programs visible as directories, not live matches", () => {
    const acreCurriculum = stateGrant("sc-acre-curriculum");
    const acreAdvanced = stateGrant("sc-acre-advanced");
    const localRoots = localGrant("sc-greenville-local-roots");
    const opportunity = localGrant("sc-greenville-opportunity-microenterprise");

    for (const grant of [acreCurriculum, acreAdvanced, localRoots]) {
      expect(isProgramDirectoryGrant(grant), grant.id).toBe(true);
      expect(isActionableGrant(grant, true), grant.id).toBe(false);
      expect(isCurrentOrDirectoryGrant(grant), grant.id).toBe(true);
    }

    expect(isProgramDirectoryGrant(opportunity)).toBe(false);
    expect(isActionableGrant(opportunity, true)).toBe(true);
    expect(isCurrentOrDirectoryGrant(opportunity)).toBe(true);
  });

  it("never treats an unscoreable grant as actionable", () => {
    const opportunity = localGrant("sc-greenville-opportunity-microenterprise");

    expect(isActionableGrant(opportunity, false)).toBe(false);
  });

  it("treats an explicitly open grant without a machine close date as current", () => {
    const grant = { directoryOnly: false, status: "open", isRolling: false };

    expect(isActionableGrant(grant, true)).toBe(true);
    expect(isCurrentOrDirectoryGrant(grant)).toBe(true);
  });

  it("searches up to the applicant's funding goal, never below the small-grant tier", () => {
    expect(defaultSearchAwardCeiling("$50,000")).toBe(50_000);
    expect(defaultSearchAwardCeiling("50000")).toBe(50_000);
    expect(defaultSearchAwardCeiling("$10,000")).toBe(25_000);
    expect(defaultSearchAwardCeiling("")).toBe(25_000);
    expect(defaultSearchAwardCeiling(null)).toBe(25_000);
    expect(defaultSearchAwardCeiling(undefined)).toBe(25_000);
  });

  it("keeps closed status ahead of a future close date", () => {
    const grant = {
      directoryOnly: false,
      status: "closed",
      isRolling: false,
      closeDate: "2099-01-01",
    };

    expect(isActionableGrant(grant, true)).toBe(false);
    expect(isCurrentOrDirectoryGrant(grant)).toBe(false);
  });
});
