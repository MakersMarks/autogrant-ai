import { describe, expect, it } from "vitest";

import { identityTagsOnly } from "@/lib/grants-gov/scoring";

describe("identityTagsOnly", () => {
  it("keeps the tags that name who the owner is", () => {
    expect(identityTagsOnly(["women_owned", "black_owned", "immigrant_owned"])).toEqual([
      "women_owned",
      "black_owned",
      "immigrant_owned",
    ]);
  });

  it("drops stage, purpose, trade and federal answers", () => {
    const saved = identityTagsOnly([
      "early_stage",
      "under_one_year",
      "equipment_purchase",
      "research_development",
      "hiring_workers",
      "technology_business",
      "food_agriculture",
      "f_federal",
      "veteran_owned",
    ]);

    expect(saved).toEqual(["veteran_owned"]);
  });

  it("returns nothing when the sitting saved no identity answer", () => {
    expect(identityTagsOnly(["pre_launch", "c_use", "rural"])).toEqual(["rural_business"]);
    expect(identityTagsOnly([])).toEqual([]);
  });

  it("reads a saved label as the standard tag", () => {
    expect(identityTagsOnly(["Black or African American"])).toEqual(["black_owned"]);
  });
});
