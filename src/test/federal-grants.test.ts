import { describe, expect, it } from "vitest";
import { directoryPrograms } from "@/lib/grants/directory";
import { isFreeToEnter } from "@/lib/grants/feed-policy";
import { isUnifiedGrantOpen } from "@/lib/grants";

const byId = (id: string) => directoryPrograms.find((row) => row.id === id);

describe("federal research grants", () => {
  it("carries the three open agency programmes with their own caps", () => {
    const nsf = byId("nsf-sbir-phase-1")!;
    const doe = byId("doe-sbir-phase-1")!;
    const nasa = byId("nasa-sbir-phase-1")!;
    expect(nsf.awardCeiling).toBe(305000);
    expect(doe.awardCeiling).toBe(300000);
    expect(nasa.awardCeiling).toBe(231500);
    for (const row of [nsf, doe, nasa]) {
      expect(row.funderType).toBe("government");
      expect(row.isFreeToApply).toBe(true);
      expect(isFreeToEnter(row)).toBe(true);
      expect(row.geographicScope?.level).toBe("national");
      expect(row.sourceUrl).toMatch(/^https:\/\//);
      expect(row.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("dates the two windows that close first", () => {
    // DOE SBIR Phase 1 ended on December 17, 2026, so its stored row is now
    // closed. Check the date rule on a copy that is still marked open.
    const doe = byId("doe-sbir-phase-1")!;
    expect(doe.status).toBe("closed");
    const openDoe = { ...doe, status: "open" as const };
    expect(isUnifiedGrantOpen(openDoe, new Date("2026-12-16T12:00:00Z"))).toBe(true);
    expect(isUnifiedGrantOpen(openDoe, new Date("2026-12-17T12:00:00Z"))).toBe(false);
    expect(isUnifiedGrantOpen(doe, new Date("2026-12-16T12:00:00Z"))).toBe(false);
    expect(isUnifiedGrantOpen(byId("nasa-sbir-phase-1")!, new Date("2027-01-20T12:00:00Z"))).toBe(
      true,
    );
  });

  it("holds the Iowa competition until March 2027", () => {
    const iowa = byId("ia-pappajohn-venture-competition")!;
    expect(iowa.awardCeiling).toBe(60000);
    expect(isUnifiedGrantOpen(iowa, new Date("2026-12-12T12:00:00Z"))).toBe(false);
    expect(isUnifiedGrantOpen(iowa, new Date("2027-03-13T12:00:00Z"))).toBe(true);
  });

  it("does not list corporate programmes that closed or have no page", () => {
    for (const id of [
      "amazon-small-business-grant",
      "venmo-small-business-grant",
      "fedex-small-business-grant",
      "legalzoom-fast-break",
      "ups-store-small-biz-challenge",
      "amex-backing-small-businesses",
    ]) {
      expect(byId(id), id).toBeUndefined();
    }
  });
});
