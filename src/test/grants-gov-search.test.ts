import { describe, expect, it } from "vitest";
import { parseGrantsGovSearchResponse } from "@/lib/grants-gov/search-response";

describe("parseGrantsGovSearchResponse", () => {
  it("reads the current Grants.gov data envelope", () => {
    const result = parseGrantsGovSearchResponse({
      errorcode: 0,
      msg: "Webservice Succeeds",
      token: "token",
      data: {
        hitCount: 93,
        oppHits: [
          { id: "359671", number: "PA-27-100", title: "Parent SBIR" },
          { id: "363985", title: "Business Plan Internship" },
          "not a record",
        ],
      },
    });

    expect(result.total).toBe(93);
    expect(result.hits.map((hit) => hit["id"])).toEqual(["359671", "363985"]);
  });

  it("still reads legacy top-level responses", () => {
    const result = parseGrantsGovSearchResponse({
      errorcode: 0,
      hitCount: 4,
      oppHits: [{ id: "1", title: "Build to Scale" }],
    });

    expect(result.total).toBe(4);
    expect(result.hits).toHaveLength(1);
  });

  it("surfaces an API error instead of reporting no grants", () => {
    expect(() =>
      parseGrantsGovSearchResponse({
        errorcode: 5,
        msg: "Rate limit exceeded",
        data: { hitCount: 0, oppHits: [] },
      }),
    ).toThrow("Grants.gov search failed: Rate limit exceeded");
  });

  it("rejects a non-object response", () => {
    expect(() => parseGrantsGovSearchResponse(null)).toThrow(
      "Grants.gov returned an invalid search response.",
    );
  });

  it("treats a missing result set as zero hits", () => {
    expect(parseGrantsGovSearchResponse({ errorcode: 0 })).toEqual({ hits: [], total: 0 });
  });
});
