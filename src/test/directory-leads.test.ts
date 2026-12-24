import { describe, expect, it } from "vitest";
import { directoryPrograms } from "@/lib/grants/directory";
import { isFreeToEnter } from "@/lib/grants/feed-policy";
import { isUnifiedGrantOpen } from "@/lib/grants";

const byId = (id: string) => directoryPrograms.find((row) => row.id === id);

describe("programs taken from the LivePlan and U.S. Chamber lead lists", () => {
  it("keeps the veteran Hiring Our Heroes award free and dated", () => {
    const grant = byId("hiring-our-heroes-small-business-grant");
    expect(grant).toBeDefined();
    expect(grant!.awardCeiling).toBe(25000);
    expect(grant!.awardFloor).toBe(10000);
    expect(grant!.isFreeToApply).toBe(true);
    expect(isFreeToEnter(grant!)).toBe(true);
    expect(grant!.closeDate).toBe("2026-12-15");
    expect(grant!.sourceUrl).toBe("https://www.hiringourheroes.org/small-business-grant/");
    expect(grant!.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(grant!.maxEmployees).toBe(20);
    expect(grant!.minEmployees).toBe(3);
  });

  it("holds the mom-owned Kitty Fund until its window opens", () => {
    const grant = byId("kitty-fund-mompreneur-business-grant");
    expect(grant).toBeDefined();
    expect(grant!.isFreeToApply).toBe(true);
    expect(grant!.openDate).toBe("2027-03-09");
    // The funder page now says "Grant Closed" and offers a next-cycle notice,
    // so the stored row is closed. The date rule itself still opens on its day.
    expect(grant!.status).toBe("closed");
    const reopened = { ...grant!, status: "open" as const };
    expect(isUnifiedGrantOpen(reopened, new Date("2026-12-12T12:00:00Z"))).toBe(false);
    expect(isUnifiedGrantOpen(reopened, new Date("2027-03-10T12:00:00Z"))).toBe(true);
    expect(isUnifiedGrantOpen(reopened, new Date("2027-04-14T12:00:00Z"))).toBe(false);
  });

  it("keeps fee programs from those lists out of the free feed", () => {
    for (const id of [
      "freed-fellowship-grant",
      "secretsos-small-business-grant",
      "hey-helen-grant",
      "herrise-microgrant",
      "big-idea-grant",
      "seated-together-microgrant",
    ]) {
      const grant = byId(id);
      if (!grant) continue;
      expect(grant.isFreeToApply, id).toBe(false);
      expect(isFreeToEnter(grant), id).toBe(false);
    }
  });

  it("never holds the same program twice", () => {
    const ids = directoryPrograms.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
