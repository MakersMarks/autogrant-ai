import { describe, expect, it } from "vitest";

import { hasIndustryTopics, industryTopicTerms } from "@/lib/grants/topic-search";
import { buildSiteGrantPlan, topicOrFilter } from "@/lib/grants/site-grants-query";

describe("industryTopicTerms", () => {
  it("turns a software profile into the words and NAICS codes funders print", () => {
    const terms = industryTopicTerms("Software / SaaS");
    expect(terms.topics).toEqual(expect.arrayContaining(["software", "technology"]));
    expect(terms.naicsCodes).toEqual(expect.arrayContaining(["5415"]));
    expect(hasIndustryTopics(terms)).toBe(true);
  });

  it("keeps the applicant's own industry words as topics", () => {
    expect(industryTopicTerms("Aquaponics").topics).toContain("aquaponics");
  });

  it("returns nothing for a profile that never said what it does", () => {
    const terms = industryTopicTerms("", null, undefined);
    expect(terms).toEqual({ topics: [], naicsCodes: [] });
    expect(hasIndustryTopics(terms)).toBe(false);
  });
});

describe("topic prefilter", () => {
  it("asks for the applicant's topic in both the title and the summary", () => {
    expect(topicOrFilter(["software"], ["5415"])).toBe(
      "title.ilike.*software*,summary_text.ilike.*software*,title.ilike.*5415*,summary_text.ilike.*5415*",
    );
  });

  it("never lets a stray comma, quote or bracket split the filter", () => {
    const filter = topicOrFilter(['soft ware",or=(id.eq.1)'], undefined) ?? "";
    expect(filter).not.toMatch(/["()=]/u);
    // Exactly the two predicates one term is allowed to add, never a split one.
    expect(filter.split(",")).toHaveLength(2);
    // A space is kept so an industry phrase stays one term; the injection syntax
    // inside the applicant's text is stripped instead of splitting the filter.
    expect(filter).toBe(
      "title.ilike.*soft ware or id eq 1*,summary_text.ilike.*soft ware or id eq 1*",
    );
  });

  it("keeps an industry phrase together so it can match a program title", () => {
    expect(topicOrFilter(["car wash"], undefined)).toBe(
      "title.ilike.*car wash*,summary_text.ilike.*car wash*",
    );
  });

  it("has no filter without topics", () => {
    expect(topicOrFilter([], [])).toBeNull();
    expect(topicOrFilter(undefined, undefined)).toBeNull();
  });

  it("narrows by topic before the row range is applied", () => {
    const plan = buildSiteGrantPlan({
      state: "IA",
      today: "2026-12-05",
      topics: ["software"],
      naicsCodes: ["5415"],
    });
    const topicIndex = plan.predicates.findIndex(
      (predicate) => predicate.op === "or" && predicate.value.includes("title.ilike"),
    );
    const rangeIndex = plan.predicates.findIndex((predicate) => predicate.op === "range");
    expect(topicIndex).toBeGreaterThanOrEqual(0);
    expect(topicIndex).toBeLessThan(rangeIndex);
  });
});
