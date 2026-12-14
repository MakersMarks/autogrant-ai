import { describe, expect, it } from "vitest";
import { ownerFits, restrictionLine } from "@/lib/grants/preview-fit";
import { directoryPrograms } from "@/lib/grants/directory";
import { guestMatchList, ownersFromTags } from "@/hooks/useSmartYesNoQuiz";

/** Only the set-aside line matters to these tests. */
type Row = Parameters<typeof ownerFits>[0];

function row(set_asides: string[]): Row {
  return { set_asides } as unknown as Row;
}

describe("owner tag matching", () => {
  it("matches a Black founder to a program tagged african_diaspora", () => {
    const program = row(["african_diaspora"]);
    expect(ownerFits(program, "black")).toBe(true);
    // A minority label alone does not open a Black-only program.
    expect(ownerFits(program, "minority")).toBe(false);
    expect(ownerFits(program, "any")).toBe(false);
    expect(restrictionLine(program)).toBe("Black-owned businesses only.");
  });

  it("matches an LGBTQ+ founder to a program tagged lgbtq", () => {
    const program = row(["lgbtq"]);
    expect(ownerFits(program, "lgbtq")).toBe(true);
    expect(ownerFits(program, "minority")).toBe(false);
  });

  it("keeps a rural-only program for a rural business", () => {
    const program = row(["rural"]);
    expect(ownerFits(program, "rural")).toBe(true);
    expect(ownerFits(program, "any")).toBe(false);
  });

  it("leaves a program with no set-aside open to everyone", () => {
    expect(ownerFits(row([]), "any")).toBe(true);
    expect(restrictionLine(row([]))).toBeNull();
  });

  it("connects the Black tag to a Black-only row but keeps the fee rule", () => {
    const hustlers = directoryPrograms.find((program) => program.id === "hustlers-microgrant");
    expect(hustlers).toBeTruthy();
    if (!hustlers) return;
    const program = row(hustlers.demographicSetAsides ?? []);
    // The quiz says black_owned; the row says african_diaspora. They now meet.
    expect(ownerFits(program, ["minority", "black"])).toBe(true);
    expect(ownerFits(program, ["minority"])).toBe(false);
    // It still does not reach the public list: the $15 application fee keeps a
    // fee-charging program out of a list of free money.
    const black = guestMatchList("IA", "bakery", ["black_owned"], "", Number.POSITIVE_INFINITY, "");
    expect(black.map((match) => match.id)).not.toContain("hustlers-microgrant");
  });

  it("shows a verified open grant to every founder, not one tag", () => {
    // The Shophand page says any U.S. for-profit under 50 employees may apply,
    // so the row no longer carries a Black-only set-aside.
    const program = directoryPrograms.find(
      (row) => row.id === "shophand-small-business-boost-grant",
    );
    expect(program?.status).toBe("open");
    expect(program?.demographicSetAsides ?? []).toEqual([]);
    for (const tags of [["black_owned"], ["hispanic_owned"], []]) {
      const matches = guestMatchList(
        "IA",
        "bakery",
        tags,
        "",
        Number.POSITIVE_INFINITY,
        "",
      );
      expect(matches.map((match) => match.id)).toContain(
        "shophand-small-business-boost-grant",
      );
    }
  });

  it("reads the quiz tags into the owner types a row uses", () => {
    expect(ownersFromTags(["black_owned"])).toEqual(["minority", "black"]);
    expect(ownersFromTags(["lgbtq_owned"])).toEqual(["lgbtq"]);
    expect(ownersFromTags(["rural_business"])).toEqual(["rural"]);
    expect(ownersFromTags(["women_owned"])).toEqual(["woman"]);
  });
});
