import { describe, expect, it } from "vitest";
import {
  buildSimplerSearchBody,
  mapSimplerOpportunity,
  simplerSearchItems,
} from "@/lib/grants-gov/simpler-search";
import { daysUntil } from "@/lib/grants-gov/rules";

const postedItem = {
  opportunity_id: "11111111-2222-3333-4444-555555555555",
  opportunity_number: "ABC-2027-01",
  opportunity_title: "Small Business Software Grant",
  agency_name: "Department of Examples",
  opportunity_status: "posted",
  summary: {
    post_date: "2026-12-01",
    close_date: "2027-01-15",
    award_ceiling: 50000,
    award_floor: 10000,
    expected_number_of_awards: 4,
    summary_description: "<p>Help for <b>software</b> firms.</p>",
    applicant_eligibility_description: "Open to small businesses.",
    applicant_types: ["small_businesses", "unrestricted"],
    funding_categories: ["business_and_commerce"],
    is_cost_sharing: false,
  },
};

describe("mapSimplerOpportunity", () => {
  it("maps a posted opportunity with its applicant types and real close date", () => {
    const grant = mapSimplerOpportunity(postedItem, "software grants");

    expect(grant).not.toBeNull();
    expect(grant?.id).toBe(
      "simpler-11111111-2222-3333-4444-555555555555",
    );
    expect(grant?.number).toBe("ABC-2027-01");
    expect(grant?.agency).toBe("Department of Examples");
    expect(grant?.eligibility).toEqual(["Small businesses", "Unrestricted"]);
    expect(grant?.categories).toEqual(["Business and commerce"]);
    expect(grant?.awardCeiling).toBe(50000);
    expect(grant?.awardFloor).toBe(10000);
    expect(grant?.numberOfAwards).toBe(4);
    expect(grant?.description).toBe("Help for software firms.");
    expect(grant?.eligibilityNotes).toBe("Open to small businesses.");
    expect(grant?.closeDate).toBe("2027-01-15");
    expect(grant?.daysLeft).toBe(daysUntil("2027-01-15"));
    expect(grant?.costSharePercentage).toBe(0);
    expect(grant?.matchedKeyword).toBe("software grants");
    expect(grant?.url).toBe(
      "https://simpler.grants.gov/opportunity/11111111-2222-3333-4444-555555555555",
    );
  });

  it("drops forecasted and closed opportunities", () => {
    expect(
      mapSimplerOpportunity({ ...postedItem, opportunity_status: "forecasted" }),
    ).toBeNull();
    expect(
      mapSimplerOpportunity({ ...postedItem, opportunity_status: "closed" }),
    ).toBeNull();
  });

  it("never treats the post date as the close date", () => {
    const grant = mapSimplerOpportunity({
      ...postedItem,
      summary: { ...postedItem.summary, close_date: null },
    });

    expect(grant?.closeDate).toBe("");
    expect(grant?.daysLeft).toBeNull();
  });

  it("drops an item with no id or title", () => {
    expect(mapSimplerOpportunity({ opportunity_id: "", opportunity_title: "X" })).toBeNull();
    expect(
      mapSimplerOpportunity({ ...postedItem, opportunity_title: "" }),
    ).toBeNull();
  });
});

describe("buildSimplerSearchBody", () => {
  it("asks for posted small-business notices and omits an empty query", () => {
    const body = buildSimplerSearchBody("   ", "forprofit");

    expect(body["query"]).toBeUndefined();
    expect(body["query_operator"]).toBeUndefined();
    expect(body["filters"]).toEqual({
      opportunity_status: { one_of: ["posted"] },
      applicant_type: {
        one_of: [
          "small_businesses",
          "for_profit_organizations_other_than_small_businesses",
          "unrestricted",
        ],
      },
    });
    expect(body["pagination"]).toEqual({
      page_offset: 1,
      page_size: 50,
      sort_order: [{ order_by: "post_date", sort_direction: "descending" }],
    });
  });

  it("uses a nonprofit applicant filter and an OR query on keywords", () => {
    const body = buildSimplerSearchBody("  software jobs  ", "nonprofit");

    expect(body["query"]).toBe("software jobs");
    expect(body["query_operator"]).toBe("OR");
    expect(body["filters"]).toEqual({
      opportunity_status: { one_of: ["posted"] },
      applicant_type: {
        one_of: [
          "nonprofits_non_higher_education_with_501c3",
          "nonprofits_non_higher_education_without_501c3",
          "unrestricted",
        ],
      },
    });
    expect(body["pagination"]).toEqual({ page_offset: 1, page_size: 50 });
  });
});

describe("simplerSearchItems", () => {
  it("reads the data array and ignores an invalid response", () => {
    expect(simplerSearchItems({ data: [postedItem, "skip"] })).toHaveLength(1);
    expect(simplerSearchItems({ opportunities: [postedItem] })).toHaveLength(1);
    expect(simplerSearchItems(null)).toEqual([]);
    expect(simplerSearchItems({ data: "no" })).toEqual([]);
  });
});
