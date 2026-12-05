import { describe, expect, it } from "vitest";
import {
  directoryTier,
  filterProgramDirectories,
  partitionDirectoriesByFit,
} from "@/lib/grants/directory-filter";

const entries = [
  {
    title: "Hello Alice Grants",
    funder: "Hello Alice",
    poolTier: "corporate_diversity",
  },
  {
    title: "Iowa SBIR / STTR State Matching Grant",
    funder: "Iowa Economic Development Authority (IEDA)",
    poolTier: "state_territory",
    prerequisites: ["Must already hold a federal SBIR or STTR Phase I award"],
  },
  {
    title: "NAACP Grants",
    funder: "NAACP",
    poolTier: "foundation",
  },
];

describe("program directory filter", () => {
  it("narrows the list to the words typed in the search box", () => {
    expect(filterProgramDirectories(entries, { query: "hello alice" }).map((e) => e.title)).toEqual(
      ["Hello Alice Grants"],
    );
    expect(filterProgramDirectories(entries, { query: "SBIR" }).map((e) => e.title)).toEqual([
      "Iowa SBIR / STTR State Matching Grant",
    ]);
  });

  it("matches the funder and the stated requirements, not just the title", () => {
    expect(
      filterProgramDirectories(entries, { query: "economic development" }).map((e) => e.title),
    ).toEqual(["Iowa SBIR / STTR State Matching Grant"]);
    expect(filterProgramDirectories(entries, { query: "phase i" }).map((e) => e.title)).toEqual([
      "Iowa SBIR / STTR State Matching Grant",
    ]);
  });

  it("keeps every entry when the search box is empty", () => {
    expect(filterProgramDirectories(entries, {})).toHaveLength(3);
    expect(filterProgramDirectories(entries, { query: "   " })).toHaveLength(3);
  });

  it("returns nothing when no program matches", () => {
    expect(filterProgramDirectories(entries, { query: "underwater basket weaving" })).toEqual([]);
  });

  it("honors the tier tabs", () => {
    expect(filterProgramDirectories(entries, { tier: "State" }).map((e) => e.title)).toEqual([
      "Iowa SBIR / STTR State Matching Grant",
    ]);
    expect(filterProgramDirectories(entries, { tier: "Corporate" }).map((e) => e.title)).toEqual([
      "Hello Alice Grants",
    ]);
    expect(filterProgramDirectories(entries, { tier: "All" })).toHaveLength(3);
  });

  it("moves programs the profile cannot qualify for into a separate group with the reason", () => {
    const scores = new Map([
      [
        "iowa-sbir",
        {
          eligible: false,
          hardDisqualifiers: [
            "This program pays only after a federal SBIR/STTR Phase I award; add the federal award letter to the Vault to confirm eligibility.",
          ],
        },
      ],
      [
        "women-only",
        { eligible: false, hardDisqualifiers: ["Restricted to founders matching: women_owned."] },
      ],
      ["hello-alice", { eligible: true, hardDisqualifiers: [] }],
    ]);
    const { fitting, excluded } = partitionDirectoriesByFit(
      [{ id: "hello-alice" }, { id: "iowa-sbir" }, { id: "women-only" }],
      (id) => scores.get(id),
    );

    expect(fitting.map((entry) => entry.id)).toEqual(["hello-alice"]);
    expect(excluded.map((entry) => entry.grant.id)).toEqual(["iowa-sbir", "women-only"]);
    expect(excluded[0]?.reasons[0]).toMatch(/SBIR\/STTR Phase I/i);
    expect(excluded[1]?.reasons[0]).toMatch(/women_owned/i);
  });

  it("does not hide an entry the scorer has not seen", () => {
    const { fitting, excluded } = partitionDirectoriesByFit([{ id: "unscored" }], () => undefined);
    expect(fitting.map((entry) => entry.id)).toEqual(["unscored"]);
    expect(excluded).toEqual([]);
  });

  it("labels a directory entry by its pool tier when it has no explicit tier", () => {
    expect(directoryTier({ title: "x", poolTier: "state_territory" })).toBe("State");
    expect(directoryTier({ title: "x", poolTier: "corporate_diversity" })).toBe("Corporate");
    expect(directoryTier({ title: "x" })).toBe("Foundation");
  });
});
