import { describe, expect, it } from "vitest";
import {
  loadSavedSiteGrantRubric,
  mergeCriterionLists,
  normalizeSavedRubric,
} from "@/lib/grants-gov/grants.functions";

describe("saved scan rubric", () => {
  it("cleans, deduplicates and caps weights from a saved portal scan", () => {
    expect(
      normalizeSavedRubric([
        {
          criterion: "  Business   need ",
          evidenceQuote: "Business need 30%",
          weightPercent: "30",
          sourceUrl: "https://example.org/rubric.pdf",
        },
        { criterion: "Impact", weightPercent: 250, sourceUrl: "javascript:alert(1)" },
        { criterion: "Business need", weightPercent: 50 },
        { criterion: "", weightPercent: 10 },
        "not an object",
        { criterion: "Team capacity", weightPercent: 0.256 },
      ]),
    ).toEqual([
      {
        criterion: "Business need",
        evidenceQuote: "Business need 30%",
        sourceUrl: "https://example.org/rubric.pdf",
        weightPercent: 30,
      },
      { criterion: "Impact", evidenceQuote: "Impact" },
      { criterion: "Team capacity", evidenceQuote: "Team capacity", weightPercent: 0.3 },
    ]);
  });

  it("fills an unweighted public criterion with the saved scan weight", () => {
    const merged = mergeCriterionLists(
      [
        { criterion: "Business need", evidenceQuote: "Business need" },
        { criterion: "Impact", evidenceQuote: "Impact", weightPercent: 40 },
      ],
      [
        { criterion: "business need", evidenceQuote: "Business need 30%", weightPercent: 30 },
        { criterion: "Impact", evidenceQuote: "Impact 35%", weightPercent: 35 },
        { criterion: "Use of funds", evidenceQuote: "Use of funds 30%", weightPercent: 30 },
      ],
    );
    expect(merged).toEqual([
      { criterion: "Business need", evidenceQuote: "Business need", weightPercent: 30 },
      { criterion: "Impact", evidenceQuote: "Impact", weightPercent: 40 },
      { criterion: "Use of funds", evidenceQuote: "Use of funds 30%", weightPercent: 30 },
    ]);
  });

  it("ignores a saved value that is not a rubric list", () => {
    expect(normalizeSavedRubric(null)).toEqual([]);
    expect(normalizeSavedRubric("Business need 30%")).toEqual([]);
  });

  it("loads a saved rubric by grant id first, then by official URL", async () => {
    const calls: string[] = [];
    const makeQuery = (table: string) => {
      let filter = "";
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filter = `${column}=${value}`;
          return query;
        },
        limit: () => query,
        maybeSingle: async () => {
          calls.push(`${table}.${filter}`);
          if (filter === "portal_url=https://fund.org/grant") {
            return {
              data: {
                rubric_criteria: [
                  { criterion: "Impact", weightPercent: 40, evidenceQuote: "Impact 40%" },
                ],
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return query;
    };
    const client = { from: (table: string) => makeQuery(table) } as never;
    const found = await loadSavedSiteGrantRubric(client, "grant-1", "https://fund.org/grant");
    expect(found).toEqual([
      { criterion: "Impact", evidenceQuote: "Impact 40%", weightPercent: 40 },
    ]);
    expect(calls).toEqual([
      "site_grants.id=grant-1",
      "site_grants.portal_url=https://fund.org/grant",
    ]);
  });

  it("returns nothing when no saved rubric matches the grant or URL", async () => {
    const makeQuery = () => {
      const query = {
        select: () => query,
        eq: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return query;
    };
    const client = { from: () => makeQuery() } as never;
    await expect(
      loadSavedSiteGrantRubric(client, "grant-1", "https://fund.org/grant"),
    ).resolves.toEqual([]);
  });
});
