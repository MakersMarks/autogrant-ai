import { describe, expect, it } from "vitest";

import { directoryPreviewPrograms, directoryPrograms } from "@/lib/grants/directory";
import { industryTagsMatchProfile } from "@/lib/grants-gov/scoring";

const rowText = (program: (typeof directoryPrograms)[number]) =>
  [
    program.title,
    program.funderName,
    program.summaryText,
    program.eligibilityLine,
    ...(program.prerequisites ?? []),
  ]
    .join(" ")
    .toLowerCase();

const SET_ASIDE_EVIDENCE: Record<string, RegExp> = {
  african_diaspora: /black|african/,
  women_owned: /wom[ae]n|female|mom-owned|mother/,
  veteran_owned: /veteran/,
  minority_owned: /minority/,
  military_spouse_owned: /military spouse/,
  rural: /rural/,
  hubzone_or_low_income: /low|moderate|hubzone/,
  student_founder: /student|high school/,
  justice_impacted: /incarcerated|justice/,
  disability_owned: /disabilit/,
};

describe("checked grant directory", () => {
  it("has one row per id and one row per name", () => {
    const ids = directoryPrograms.map((program) => program.id);
    const titles = directoryPrograms.map((program) => program.title.trim().toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("keeps every row on a valid pool tier, scope and source", () => {
    const pools = new Set([
      "federal",
      "federal_innovation",
      "state_territory",
      "corporate_diversity",
      "foundation",
    ]);
    const scopes = new Set(["national", "state_specific", "local_county", "international"]);
    for (const program of directoryPrograms) {
      expect(program.sourceUrl, program.id).toMatch(/^https:\/\//);
      expect(program.checkedOn, program.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(program.eligibilityLine.trim().length, program.id).toBeGreaterThan(0);
      expect(program.summaryText.trim().length, program.id).toBeGreaterThan(0);
      expect(program.awardFloor, program.id).toBeLessThanOrEqual(program.awardCeiling);
      expect(pools.has(program.poolTier), program.id).toBe(true);
      expect(scopes.has(program.geographicScope.level), program.id).toBe(true);
    }
  });

  it("keeps a zero-amount row out of live money", () => {
    for (const program of directoryPrograms.filter((row) => row.directoryOnly !== true)) {
      expect(program.awardCeiling, program.id).toBeGreaterThan(0);
    }
  });

  it("never marks a program open after its stated close date", () => {
    // Checked against the real UTC day: an expired row must be rewritten as
    // closed in the file, never left marked open.
    const reviewDay = new Date().toISOString().slice(0, 10);
    const stale = directoryPrograms
      .filter((program) => program.status === "open" && Boolean(program.closeDate))
      .filter((program) => String(program.closeDate).slice(0, 10) < reviewDay)
      .map((program) => `${program.id} (${program.closeDate})`);
    expect(stale).toEqual([]);
  });

  it("gives every public preview row an explicit status the lifecycle job can close", () => {
    const reviewDay = new Date().toISOString().slice(0, 10);
    const previewOpen = new Set(
      directoryPreviewPrograms(reviewDay)
        .filter((row) => row.origin === "curated" && row.opportunity_status === "open")
        .map((row) => row.id),
    );
    const withoutStatus = directoryPrograms
      .filter((program) => previewOpen.has(program.id) && program.status !== "open")
      .map((program) => `${program.id} (${program.status ?? "no status"})`);
    expect(withoutStatus).toEqual([]);
  });

  it("uses a set-aside only when the program's own words state it", () => {
    for (const program of directoryPrograms) {
      const text = rowText(program);
      for (const tag of program.demographicSetAsides ?? []) {
        const evidence = SET_ASIDE_EVIDENCE[tag];
        expect(evidence, `${program.id}: no evidence rule for ${tag}`).toBeTruthy();
        if (!evidence) continue;
        expect(text, `${program.id}: ${tag}`).toMatch(evidence);
      }
    }
  });

  it("does not tag a general program as Black-only", () => {
    const blackOnly = directoryPrograms
      .filter((program) => (program.demographicSetAsides ?? []).includes("african_diaspora"))
      .map((program) => program.id);
    expect(blackOnly).toEqual(["dream-forward-fund"]);
  });

  it("meets an industry tag with the words a founder uses", () => {
    const profile = (industry: string) => ({ industry, sectorCode: "BC" });
    const matches = [
      ["child day care", "childcare"],
      ["child care", "daycare"],
      ["food retail", "grocery store"],
      ["facilities", "commercial cleaning"],
      ["etsy sellers", "online craft shop"],
      ["sidewalk vendor", "food truck"],
      ["pet food", "pet grooming"],
      ["wholesale", "distributor"],
      ["export", "global market"],
      ["technology", "cybersecurity"],
    ] as const;
    for (const [tag, industry] of matches) {
      expect(industryTagsMatchProfile([tag], profile(industry)), `${tag} / ${industry}`).toBe(true);
    }
    expect(industryTagsMatchProfile(["child day care"], profile("hair salon"))).toBe(false);
  });

  it("matches industry aliases as whole words, not substrings", () => {
    expect(
      industryTagsMatchProfile(["ai"], { industry: "Hair braiding salon", sectorCode: "BC" }),
    ).toBe(false);
    expect(
      industryTagsMatchProfile(["technology"], {
        industry: "Artificial intelligence software",
        sectorCode: "ST",
      }),
    ).toBe(true);
  });

  it("tags the jewelry and farm programs and locks the veterans program", () => {
    const byId = new Map(directoryPrograms.map((program) => [program.id, program]));
    const tagsOf = (id: string) =>
      (byId.get(id) as { industryTags?: string[] } | undefined)?.industryTags ?? [];
    expect(tagsOf("halstead-grant")).toContain("jewelry");
    expect(tagsOf("fruitguys-community-fund")).toContain("farming");
    expect(byId.get("bob-woodruff-venture")?.requiresStrictDemographic).toBe(true);
  });
});
