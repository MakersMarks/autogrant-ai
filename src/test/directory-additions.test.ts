import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { directoryPrograms } from "@/lib/grants/directory";
import { isActionableGrant, isFreeToEnter, isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import { isUnifiedGrantOpen } from "@/lib/grants";

// A fixed clock keeps these checks independent of the day the suite runs.
const TODAY = new Date("2026-12-24T12:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TODAY);
});

afterEach(() => {
  vi.useRealTimers();
});

const added = [
  "shophand-small-business-boost",
  "coach-k-legacy-christmas-grant",
  "skip-1000-instant-grants",
  "etsy-disaster-relief-fund",
  "la-county-vendor-formalization-grant",
  "defiance-county-homegrown-grant",
  "live-free-business-alliance-grant",
  "colorado-green-business-equipment-grant",
  "nebraska-child-care-quality-grant",
  "hiawassee-marketing-assistance-grant",
  "future-neenah-sign-awning-grant",
  "girlfuture-business-entrepreneurship-grant",
];

describe("newly added microgrants", () => {
  it("has each one in the checked directory with a source and a read date", () => {
    for (const id of added) {
      const grant = directoryPrograms.find((row) => row.id === id);
      expect(grant, id).toBeTruthy();
      expect(grant?.sourceUrl, id).toMatch(/^https:\/\//);
      expect(grant?.checkedOn, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(grant?.eligibilityLine, id).toBeTruthy();
      expect(grant?.awardCeiling ?? 0, id).toBeLessThanOrEqual(5000);
      expect(grant?.awardCeiling ?? 0, id).toBeGreaterThanOrEqual(0);
    }
  });

  it("keeps every new program free to enter and non-dilutive", () => {
    for (const id of added) {
      const grant = directoryPrograms.find((row) => row.id === id)!;
      expect(isFreeToEnter(grant), id).toBe(true);
      expect(isNonDilutiveGrant(grant), id).toBe(true);
      expect(grant.requiresRepayment, id).not.toBe(true);
      expect(grant.isDilutive, id).not.toBe(true);
    }
  });

  it("offers the open programs as actionable today", () => {
    const open = added.filter(
      (value) =>
        ![
          "etsy-disaster-relief-fund",
          "live-free-business-alliance-grant",
          "girlfuture-business-entrepreneurship-grant",
          // Its stated deadline is December 22, 2026, so the row is closed.
          "coach-k-legacy-christmas-grant",
        ].includes(value),
    );
    for (const id of open) {
      const grant = directoryPrograms.find((row) => row.id === id)!;
      if (id === "colorado-green-business-equipment-grant" && grant.reviewReason) {
        expect(isActionableGrant(grant, true), id).toBe(false);
        expect(grant.openRecursAnnually).toBe(true);
        expect(grant.closeDate).toBe("2027-05-01");
        const verified = {
          ...grant,
          reviewReason: undefined,
          directoryOnly: false,
          status: "open",
        };
        expect(isActionableGrant(verified, true), id).toBe(true);
      } else {
        expect(isActionableGrant(grant, true), id).toBe(true);
      }
    }
  });

  it("stores an expired program as closed and still enforces its stated deadline", () => {
    const grant = directoryPrograms.find((row) => row.id === "coach-k-legacy-christmas-grant")!;
    expect(grant.closeDate).toBe("2026-12-22");
    expect(grant.status).toBe("closed");
    expect(isActionableGrant(grant, true)).toBe(false);
    // The code's date rule agrees with the data: a copy still marked open is
    // actionable on its deadline day and closed on the next day.
    const stillOpen = { ...grant, status: "open" as const };
    expect(isUnifiedGrantOpen(stillOpen, new Date("2026-12-22T12:00:00Z"))).toBe(true);
    expect(isUnifiedGrantOpen(stillOpen, new Date("2026-12-23T12:00:00Z"))).toBe(false);
  });

  it("keeps a future window out until it opens", () => {
    for (const id of [
      "live-free-business-alliance-grant",
      "girlfuture-business-entrepreneurship-grant",
    ]) {
      const grant = directoryPrograms.find((row) => row.id === id)!;
      expect(grant.openDate, id).toBeTruthy();
      expect(isActionableGrant(grant, true), id).toBe(false);
      expect(isUnifiedGrantOpen(grant, new Date(`${grant.openDate}T12:00:00Z`)), id).toBe(true);
    }
  });
});
