import { describe, expect, it } from "vitest";

import type { DirectoryProgram } from "@/lib/grants/directory";
import { programOpenings } from "@/lib/grants/openings";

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

  it("never reads a date out of wording", () => {
    const items = programOpenings(
      [program({ openDate: "Opens January 2027" }), program({ id: "none", openDate: "" })],
      { now: NOW, state: "MN" },
    );

    expect(items).toHaveLength(0);
  });
});
