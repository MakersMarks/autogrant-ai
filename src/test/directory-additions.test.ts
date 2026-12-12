import { describe, expect, it } from "vitest";
import { directoryPrograms } from "@/lib/grants/directory";
import { isActionableGrant, isFreeToEnter, isNonDilutiveGrant } from "@/lib/grants/feed-policy";

const added = [
  "shophand-small-business-boost",
  "coach-k-legacy-christmas-grant",
  "skip-1000-instant-grants",
  "etsy-disaster-relief-fund",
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

  it("offers the three open programs as actionable today", () => {
    for (const id of added.filter((value) => value !== "etsy-disaster-relief-fund")) {
      const grant = directoryPrograms.find((row) => row.id === id)!;
      expect(isActionableGrant(grant, true), id).toBe(true);
    }
  });
});
