import { describe, expect, it } from "vitest";

import {
  isStaleListing,
  listingYear,
  rankByTopicalRelevance,
  relevanceBucket,
  relevanceKeywords,
  topicalRelevance,
} from "@/lib/grants-gov/relevance";

const SAAS = "software / SaaS. AI model credits, developer costs, and hosting";

describe("topicalRelevance", () => {
  it("scores an unrelated federal listing at zero", () => {
    expect(
      topicalRelevance(
        {
          title:
            "Regional Ecosystem Prediction Program: Improving Management of Mesophotic Coral Ecosystems in the U.S. Caribbean",
          description: "Coral reef science and management.",
        },
        SAAS,
      ),
    ).toBe(0);
  });

  it("scores a software listing in the title strongly", () => {
    const score = topicalRelevance(
      { title: "Software Development for Small Business Innovation" },
      SAAS,
    );
    expect(score).toBeGreaterThanOrEqual(0.34);
    expect(relevanceBucket(score)).toBe(2);
  });

  it("uses funder synonyms so technology counts as software", () => {
    expect(topicalRelevance({ title: "Small Business Technology Transfer" }, SAAS)).toBeGreaterThan(
      0,
    );
  });

  it("does not let a stray word in a long description carry a listing", () => {
    const score = topicalRelevance(
      {
        title: "Rehabilitation Engineering Research Centers",
        description:
          "Disability research. Applicants may use software for data collection and reporting.",
      },
      SAAS,
    );
    expect(relevanceBucket(score)).toBeLessThan(2);
  });

  it("is neutral when the profile says nothing", () => {
    expect(topicalRelevance({ title: "Any Program" }, "")).toBe(0);
    expect(relevanceKeywords("")).toEqual([]);
  });

  it("counts an SBIR or commercialization listing as a full match for software", () => {
    expect(
      relevanceBucket(
        topicalRelevance({ title: "SBIR Phase I Commercialization Assistance" }, SAAS),
      ),
    ).toBe(2);
  });

  it("does not treat a funder synonym as a full match", () => {
    const score = topicalRelevance(
      { title: "Technology and Media Services for Individuals with Disabilities" },
      SAAS,
    );
    expect(relevanceBucket(score)).toBe(1);
    expect(relevanceBucket(topicalRelevance({ title: "Software Platform" }, SAAS))).toBe(2);
  });
});

describe("stale listings", () => {
  it("reads the fiscal year out of a title", () => {
    expect(listingYear("Regional Ecosystem Prediction Program FY12")).toBe(2012);
    expect(listingYear("FY 2011 Research Design Project")).toBe(2011);
    expect(listingYear("Software Commercialization Program")).toBeNull();
  });

  it("treats cycles four or more years old as stale", () => {
    expect(isStaleListing("FY 2011 Research Design Project", new Date("2026-12-05"))).toBe(true);
    expect(isStaleListing("FY 2026 Solicitation", new Date("2026-12-05"))).toBe(false);
  });
});

describe("rankByTopicalRelevance", () => {
  const grants = [
    { id: "coral", title: "Mesophotic Coral Ecosystems", fit: 40, days: 10 },
    { id: "drug", title: "Orally Inhaled Drugs", fit: 45, days: 5 },
    { id: "saas", title: "Software Platform Commercialization", fit: 40, days: 40 },
  ];

  it("puts a relevant listing above a higher-scoring unrelated one", () => {
    const ranked = rankByTopicalRelevance(grants, {
      profileText: SAAS,
      target: (grant) => ({ title: grant.title }),
      fitScore: (grant) => grant.fit,
      daysLeft: (grant) => grant.days,
    });
    expect(ranked.map((grant) => grant.id)).toEqual(["saas", "drug", "coral"]);
  });

  it("pushes an old fiscal-year listing below every live one", () => {
    const ranked = rankByTopicalRelevance(
      [
        { id: "old", title: "Software Platform FY 2011", fit: 55, days: 1 },
        { id: "live", title: "Coral Reef Science", fit: 20, days: 90 },
      ],
      {
        profileText: SAAS,
        target: (grant) => ({ title: grant.title }),
        fitScore: (grant) => grant.fit,
        daysLeft: (grant) => grant.days,
      },
    );
    expect(ranked.map((grant) => grant.id)).toEqual(["live", "old"]);
  });

  it("falls back to fit then deadline when relevance ties", () => {
    const ranked = rankByTopicalRelevance(
      [
        { id: "slow", title: "Software Grants", fit: 40, days: 30 },
        { id: "fast", title: "Software Grants", fit: 40, days: 3 },
        { id: "better", title: "Software Grants", fit: 52, days: 60 },
      ],
      {
        profileText: SAAS,
        target: (grant) => ({ title: grant.title }),
        fitScore: (grant) => grant.fit,
        daysLeft: (grant) => grant.days,
      },
    );
    expect(ranked.map((grant) => grant.id)).toEqual(["better", "fast", "slow"]);
  });
});
