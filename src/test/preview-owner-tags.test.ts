import { describe, expect, it } from "vitest";
import { ownerFits, restrictionLine } from "@/lib/grants/preview-fit";
import { directoryPrograms } from "@/lib/grants/directory";
import { guestMatchList, guestReadinessGroups, ownersFromTags } from "@/hooks/useSmartYesNoQuiz";

/** Only the set-aside line matters to these tests. */
type Row = Parameters<typeof ownerFits>[0];

function row(set_asides: string[], demographic_match: "all" | "any" = "any"): Row {
  return { set_asides, demographic_match } as unknown as Row;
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

  it("matches an immigrant founder to a program written for immigrants", () => {
    const program = row(["immigrant_owned"]);
    expect(ownerFits(program, "immigrant")).toBe(true);
    expect(ownerFits(program, "any")).toBe(false);
    expect(restrictionLine(program)).toBe("Immigrant or refugee founders only.");
  });

  it("matches an Indigenous founder to a program tagged indigenous_owned", () => {
    const program = row(["indigenous_owned"]);
    expect(ownerFits(program, "indigenous")).toBe(true);
    expect(ownerFits(program, "any")).toBe(false);
    expect(ownerFits(program, "minority")).toBe(false);
    expect(restrictionLine(program)).toBe("Native American or Indigenous founders only.");
  });

  it("matches a justice-impacted founder to a program tagged justice_impacted", () => {
    const program = row(["justice_impacted"]);
    expect(ownerFits(program, "justice_impacted")).toBe(true);
    expect(ownerFits(program, "any")).toBe(false);
    expect(restrictionLine(program)).toBe("Justice-impacted founders only.");
  });

  it("names a restriction for every set-aside the directory uses", () => {
    const used = new Set(
      directoryPrograms.flatMap((program) => program.demographicSetAsides ?? []),
    );
    expect(used.size).toBeGreaterThan(0);
    for (const tag of used) {
      expect(restrictionLine(row([tag])), tag).toBeTruthy();
      expect(ownerFits(row([tag]), "any"), tag).toBe(false);
    }
  });

  it("lets every quiz identity tag match a row with the same tag", () => {
    for (const tag of [
      "women_owned",
      "veteran_owned",
      "black_owned",
      "hispanic_owned",
      "asian_owned",
      "pacific_islander_owned",
      "indigenous_owned",
      "mena_owned",
      "immigrant_owned",
      "refugee_owned",
      "military_spouse_owned",
      "disability_owned",
      "hubzone_or_low_income",
      "justice_impacted",
      "student_founder",
      "rural_business",
      "lgbtq_owned",
    ]) {
      const rowTag = tag === "refugee_owned" ? "refugee_owned" : tag;
      const owners = ownersFromTags([tag]);
      expect(ownerFits(row([rowTag]), owners), tag).toBe(true);
    }
  });

  it("leaves a program with no set-aside open to everyone", () => {
    expect(ownerFits(row([]), "any")).toBe(true);
    expect(restrictionLine(row([]))).toBeNull();
  });

  it("connects the Black quiz tag to the open Black women's fund", () => {
    const dream = directoryPrograms.find((program) => program.id === "dream-forward-fund");
    expect(dream).toBeTruthy();
    if (!dream) return;
    const program = row(dream.demographicSetAsides ?? [], dream.demographicMatch);
    expect(dream.demographicMatch).toBe("all");
    // The quiz says black_owned; the row says african_diaspora. They now meet,
    // and a Black man or a non-Black woman is not treated as eligible.
    expect(ownerFits(program, ["minority", "black"])).toBe(false);
    expect(ownerFits(program, ["woman"])).toBe(false);
    expect(ownerFits(program, ["minority", "black", "woman"])).toBe(true);
    expect(restrictionLine(program)).toBe("Black women only.");
  });

  it("says either one when a program accepts a union of owners", () => {
    const program = row(["veteran_owned", "military_spouse_owned"], "any");
    expect(ownerFits(program, ["veteran"])).toBe(true);
    expect(ownerFits(program, ["military_spouse"])).toBe(true);
    expect(restrictionLine(program)).toBe("Veteran-owned businesses or Military spouses.");
  });

  it("does not call a general program Black-only", () => {
    // These funders state no Black-only rule. A tag here would hide a real
    // program from every other founder and offer it to Black founders as if it
    // were reserved for them.
    for (const id of [
      "hustlers-microgrant",
      "doordash-local-business-disaster-relief-fund",
      "nc-idea-seed",
      "small-business-readiness-for-resiliency",
      "comcast-rise",
      "halstead-grant",
    ]) {
      const program = directoryPrograms.find((entry) => entry.id === id);
      expect(program, id).toBeTruthy();
      expect(program?.demographicSetAsides ?? [], id).not.toContain("african_diaspora");
    }
  });

  it("keeps the fee rule for a general program with no set-aside", () => {
    const hustlers = directoryPrograms.find((program) => program.id === "hustlers-microgrant");
    expect(hustlers).toBeTruthy();
    if (!hustlers) return;
    expect(hustlers.demographicSetAsides ?? []).toEqual([]);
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
      const matches = guestMatchList("IA", "bakery", tags, "", Number.POSITIVE_INFINITY, "");
      expect(matches.map((match) => match.id)).toContain("shophand-small-business-boost-grant");
    }
  });

  it("reads the quiz tags into the owner types a row uses", () => {
    expect(ownersFromTags(["black_owned"])).toEqual(["minority", "black"]);
    expect(ownersFromTags(["lgbtq_owned"])).toEqual(["lgbtq"]);
    expect(ownersFromTags(["rural_business"])).toEqual(["rural"]);
    expect(ownersFromTags(["women_owned"])).toEqual(["woman"]);
    expect(ownersFromTags(["immigrant_owned"])).toEqual(["immigrant"]);
    expect(ownersFromTags(["refugee_owned"])).toEqual(["immigrant"]);
  });

  it("keeps an unregistered guest out of the fits list for a for-profit-only program", () => {
    const groups = guestReadinessGroups(
      "IA",
      "bakery",
      ["entity_not_registered", "under_one_year"],
      "",
      "",
      "not_registered",
    );
    expect(groups.fitsNow.map((match) => match.id)).not.toContain(
      "shophand-small-business-boost-grant",
    );
    const other = [...groups.fixFirst, ...groups.notEligible].map((match) => match.id);
    expect(other).toContain("shophand-small-business-boost-grant");
  });
});
