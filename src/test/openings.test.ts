import { describe, expect, it } from "vitest";

import type { DirectoryProgram } from "@/lib/grants/directory";
import {
  OPENING_LOOKAHEAD_DAYS,
  nextAnnualOpen,
  openingCheck,
  programOpenings,
} from "@/lib/grants/openings";

const NOW = new Date(2026, 11, 13, 12, 0); // Dec 13, 2026, local time

function program(overrides: Partial<DirectoryProgram> = {}): DirectoryProgram {
  return {
    id: "p-1",
    title: "Main Street Grant",
    funderName: "Example Fund",
    status: "open",
    openDate: "2027-01-04",
    eligibleEntityTypes: ["for_profit"],
    geographicScope: { level: "state_specific", allowedStates: ["MN"] },
    awardCeiling: 25000,
    sourceUrl: "https://example.org/grant",
    checkedOn: "2026-12-01",
    ...overrides,
  } as unknown as DirectoryProgram;
}

describe("programOpenings", () => {
  it("keeps a state opening a for-profit may use inside the window", () => {
    const items = programOpenings([program()], { now: NOW, state: "MN" });

    expect(items).toHaveLength(1);
    expect(items[0]!.id).toBe("opening:p-1");
    expect(items[0]!.kind).toBe("opens");
    expect(items[0]!.date).toBe("2027-01-04");
    expect(items[0]!.title).toBe("Main Street Grant");
    expect(items[0]!.detail).toContain("up to $25,000");
    expect(items[0]!.url).toBe("https://example.org/grant");
  });

  it("shows a national opening to any state", () => {
    const items = programOpenings([program({ geographicScope: { level: "national" } })], {
      now: NOW,
      state: "TN",
    });

    expect(items).toHaveLength(1);
  });

  it("drops another state's programme when the founder has no matching state", () => {
    expect(programOpenings([program()], { now: NOW, state: "IA" })).toHaveLength(0);
    expect(programOpenings([program()], { now: NOW })).toHaveLength(0);
  });

  it("drops closed, nonprofit-only and out-of-window programmes", () => {
    const items = programOpenings(
      [
        program({ id: "closed", status: "closed" }),
        program({ id: "nonprofit", eligibleEntityTypes: ["nonprofit_501c3"] }),
        program({ id: "far", openDate: "2027-03-01" }),
        program({ id: "past", openDate: "2026-12-01" }),
      ],
      { now: NOW, state: "MN" },
    );

    expect(items).toHaveLength(0);
  });

  it("shows last year's day again when the funder opens on that day each year", () => {
    const items = programOpenings([program({ openDate: "2026-01-05", openRecursAnnually: true })], {
      now: NOW,
      state: "MN",
    });

    expect(items).toHaveLength(1);
    expect(items[0]!.date).toBe("2027-01-05");
    expect(items[0]!.expected).toBe(true);
    expect(items[0]!.detail).toContain("each year");
  });

  it("drops a passed day when the funder never said it repeats", () => {
    const items = programOpenings([program({ openDate: "2026-01-05" })], {
      now: NOW,
      state: "MN",
    });

    expect(items).toHaveLength(0);
  });

  it("keeps an expected day out of the calendar when it is not asked for", () => {
    const items = programOpenings([program({ openDate: "2026-01-05", openRecursAnnually: true })], {
      now: NOW,
      state: "MN",
      includeExpected: false,
    });

    expect(items).toHaveLength(0);
  });

  it("moves a yearly day to the next real calendar day", () => {
    expect(nextAnnualOpen("2026-01-05", NOW)).toBe("2027-01-05");
    expect(nextAnnualOpen("2026-02-28", NOW)).toBe("2027-02-28");
    expect(nextAnnualOpen("2027-01-05", NOW)).toBeNull();
    expect(nextAnnualOpen("not a date", NOW)).toBeNull();
  });

  it("looks two months ahead so a January opening is on the December calendar", () => {
    expect(OPENING_LOOKAHEAD_DAYS).toBe(60);
    const items = programOpenings(
      [
        program({ id: "jan", openDate: "2027-01-04" }),
        program({ id: "feb", openDate: "2027-02-05" }),
        program({ id: "mar", openDate: "2027-03-01" }),
      ],
      { now: NOW, state: "MN" },
    );

    expect(items.map((item) => item.id)).toEqual(["opening:jan", "opening:feb"]);
  });

  it("reports when the opening rows were last read and when the check is due", () => {
    const fresh = openingCheck(
      [program({ checkedOn: "2026-12-01" }), program({ id: "p-2", checkedOn: "2026-11-20" })],
      { now: NOW, state: "MN" },
    );
    expect(fresh.openings).toBe(2);
    expect(fresh.oldestCheckedOn).toBe("2026-11-20");
    expect(fresh.dueForCheck).toBe(false);
    expect(fresh.nextCheckOn).toBe("2026-12-21");

    const stale = openingCheck([program({ checkedOn: "2026-10-01" })], { now: NOW, state: "MN" });
    expect(stale.dueForCheck).toBe(true);
  });

  it("never reads a date out of wording", () => {
    const items = programOpenings(
      [program({ openDate: "Opens January 2027" }), program({ id: "none", openDate: "" })],
      { now: NOW, state: "MN" },
    );

    expect(items).toHaveLength(0);
  });
});

it("labels one-time federal estimates and respects the opt-out and 60-day boundary", () => {
  const forecast = program({ forecastOpening: true, openDate: "2027-02-11" });
  const options = { now: NOW, state: forecast.geographicScope?.allowedStates?.[0] ?? "" };
  expect(programOpenings([forecast], options)[0]?.expected).toBe(true);
  expect(programOpenings([forecast], { ...options, includeExpected: false })).toHaveLength(0);
  expect(programOpenings([{ ...forecast, openDate: "2027-02-12" }], options)).toHaveLength(0);
});
