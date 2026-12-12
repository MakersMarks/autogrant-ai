import { describe, expect, it } from "vitest";
import { mergeGrantSources } from "@/lib/grants/merge-sources";
import { isUnifiedGrantOpen } from "@/lib/grants";

type Row = { id: string; source: string };

const row = (id: string, source: string): Row => ({ id, source });

describe("mergeGrantSources", () => {
  it("keeps the database copy when the file holds the same program", () => {
    const merged = mergeGrantSources([
      [row("a", "database")],
      [row("a", "file"), row("b", "file")],
    ]);

    expect(merged).toEqual([
      { id: "a", source: "database" },
      { id: "b", source: "file" },
    ]);
  });

  it("never brings back a program removed from the database", () => {
    const merged = mergeGrantSources(
      [[row("kept", "database")], [row("kept", "file"), row("deleted", "file")]],
      new Set(["deleted"]),
    );

    expect(merged.map((item) => item.id)).toEqual(["kept"]);
  });

  it("drops rows without an id and repeats", () => {
    const merged = mergeGrantSources<Row>([
      [row("a", "database"), row("a", "database")],
      [{ id: "", source: "file" } as Row],
    ]);

    expect(merged).toHaveLength(1);
  });
});

describe("isUnifiedGrantOpen", () => {
  const now = new Date("2026-12-12T12:00:00Z");

  it("hides a program that opens in the future", () => {
    expect(
      isUnifiedGrantOpen(
        { isRolling: false, closeDate: "2027-03-31", openDate: "2027-01-01" },
        now,
      ),
    ).toBe(false);
  });

  it("shows the same program once its window opens", () => {
    expect(
      isUnifiedGrantOpen(
        { isRolling: false, closeDate: "2027-03-31", openDate: "2027-01-01" },
        new Date("2027-01-02T12:00:00Z"),
      ),
    ).toBe(true);
  });

  it("hides a program that closed", () => {
    expect(isUnifiedGrantOpen({ isRolling: false, closeDate: "2026-12-01" }, now)).toBe(false);
  });

  it("keeps a rolling program open", () => {
    expect(isUnifiedGrantOpen({ isRolling: true, closeDate: "" }, now)).toBe(true);
  });
});
