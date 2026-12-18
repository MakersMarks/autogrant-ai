import { describe, expect, it } from "vitest";

import { mapSiteGrantsForFeed, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";

describe("site grant mapping", () => {
  it("marks a state SBIR/STTR matching grant and Direct to Phase II as needing a prior federal award", () => {
    const mapped = mapSiteGrantsForFeed([
      row({ id: "sbir-match", title: "Iowa SBIR / STTR State Matching Grant" }),
      row({ id: "plain", title: "Iowa Business Grant" }),
      row({ id: "direct-phase-two", title: "DoD Direct to Phase II Open Topic" }),
      row({ id: "sbir-solicitation", title: "SBIR Phase I Solicitation" }),
    ]);

    expect(mapped.find((grant) => grant.id === "sbir-match")?.requiresPriorFederalAward).toBe(true);
    expect(mapped.find((grant) => grant.id === "plain")?.requiresPriorFederalAward).toBeUndefined();
    expect(mapped.find((grant) => grant.id === "direct-phase-two")?.requiresPriorFederalAward).toBe(
      true,
    );
    expect(
      mapped.find((grant) => grant.id === "sbir-solicitation")?.requiresPriorFederalAward,
    ).toBeUndefined();
  });

  it("drops privacy, sign-in, help and article pages before they can reach the feed", () => {
    const mapped = mapSiteGrantsForFeed([
      row({
        id: "privacy-page",
        title: "Arts Council Santa Cruz County Privacy Policy",
        portal_url: "https://arts.org/privacy-policy",
      }),
      row({
        id: "sign-in-page",
        title: "HUBZone Program By SBA (Grantaura LLC v3.5 Sign In Privacy Policy Help)",
      }),
      row({
        id: "listicle",
        title: "15 Federal and State Programs for Immigrant Business Owners",
      }),
      row({
        id: "privacy-clean-title",
        title: "Arts Council Santa Cruz County",
        portal_url: "https://arts.org/privacy-policy",
      }),
      row({ id: "hubzone", title: "HUBZone Program By SBA" }),
      row({ id: "home-repair", title: "Home Repair Grant Program" }),
      row({ id: "real-grant", title: "Small Business Equipment Grant" }),
    ]);

    expect(mapped.map((grant) => grant.id)).toEqual(["home-repair", "real-grant"]);
  });

  it("keeps an all-tags rule on a Black women's program in the database copy", () => {
    const mapped = mapSiteGrantsForFeed([
      row({
        id: "dream-forward-fund",
        title: "Dream Forward Fund",
        summary_text: "A grant for Black women who own an existing business.",
        demographic_set_asides: ["african_diaspora", "women_owned"],
        requires_strict_demographic: true,
      }),
    ]);

    expect(mapped[0]?.demographicMatch).toBe("all");
  });
});

function row(overrides: Partial<SiteGrantRow>): SiteGrantRow {
  return {
    id: "test-site-grant",
    pool_tier: "state_territory",
    grant_tier: "State",
    title: "Test Site Grant",
    funder_name: "Test Funder",
    funder_type: "government",
    award_floor: 1_000,
    award_ceiling: 10_000,
    min_months_in_business: 0,
    eligible_states: ["IA"],
    status: "open",
    application_time_minutes: 30,
    deadline: "Rolling",
    open_date: null,
    close_date: null,
    is_rolling: true,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: ["for_profit"],
    demographic_set_asides: [],
    geographic_restriction: "state",
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    application_method: "online_portal",
    direct_apply_url: "https://example.org/apply",
    official_application_url: "https://example.org/apply",
    portal_url: "https://example.org/apply",
    source_solicitation_url: null,
    is_free_to_apply: true,
    directory_only: false,
    summary_text: "A test grant.",
    prerequisites: [],
    ...overrides,
  };
}

describe("site_grants ingestion", () => {
  it("drops repayable rows before the feed can score, rank, or draft them", () => {
    const mapped = mapSiteGrantsForFeed([
      row({
        id: "ia-ieda-targeted-small-business",
        title: "Iowa Targeted Small Business (TSB) Sole Source & Financing Program",
        summary_text: "Loans and loan guarantees for women- and minority-owned businesses.",
        demographic_set_asides: ["woman_owned", "minority_owned"],
      }),
      row({
        id: "ia-ieda-pocr",
        title: "Proof of Commercial Relevance (POCR)",
        summary_text: "Low-interest loans, not a grant.",
      }),
      row({
        id: "ia-ieda-innovation-acceleration",
        title: "Innovation Acceleration Fund",
        summary_text: "Secured loans or royalty arrangements.",
      }),
      row({
        id: "iowagrants-iowa-energy-saving-loans",
        title: "Iowa Energy Saving Loans",
        summary_text: "Low-interest loans for energy efficiency projects.",
      }),
      row({
        id: "iowagrants-energy-infrastructure-revolving-loan-program",
        title: "Energy Infrastructure Revolving Loan Program",
        summary_text: "Revolving loans for energy infrastructure.",
      }),
      row({
        id: "iowagrants-iowa-demonstration-fund",
        title: "Iowa Demonstration Fund",
        summary_text: "A royalty arrangement for market-ready innovations.",
      }),
      row({
        id: "iowagrants-innovation-acceleration",
        title: "Innovation Acceleration Fund",
        summary_text: "Secured loans for Iowa companies.",
      }),
      row({
        id: "iowagrants-pocr",
        title: "Proof of Commercial Relevance (POCR)",
        summary_text: "Low-interest loans, not a grant.",
      }),
      row({
        id: "iowagrants-loan-repayment-award",
        title: "Rural Veterinarian Loan Repayment Award",
        summary_text: "A grant that repays qualifying student loans.",
      }),
      row({
        id: "iowagrants-heartland-growth",
        title: "Heartland Growth Program",
        summary_text: "Primarily as loans or royalty arrangements.",
      }),
      row({
        id: "iowagrants-debt-rule-grant",
        title: "Main Street Improvement Grant",
        summary_text: "Funds cannot repay existing debt or pay rent.",
      }),
      row({
        id: "cedar-rapids-founder-grant",
        title: "Cedar Rapids Founder Microgrant",
        summary_text: "A non-dilutive microgrant for a Cedar Rapids founder.",
      }),
    ]);

    expect(mapped.map((grant) => grant.id)).toEqual([
      "iowagrants-loan-repayment-award",
      "iowagrants-debt-rule-grant",
      "cedar-rapids-founder-grant",
    ]);
  });

  it("honors explicit repayment or dilution columns when the table has them", () => {
    const mapped = mapSiteGrantsForFeed([
      row({ id: "custom-debt", title: "Custom Program", requires_repayment: true }),
      row({ id: "custom-equity", title: "Custom Program", is_dilutive: true }),
      row({ id: "custom-grant", title: "Custom Program" }),
    ]);

    expect(mapped.map((grant) => grant.id)).toEqual(["custom-grant"]);
  });
});

it("never infers rolling intake from missing timing data", () => {
  const [grant] = mapSiteGrantsForFeed([
    row({ is_rolling: null, deadline: null, close_date: null }),
  ]);
  expect(grant?.isRolling).toBe(false);
  expect(grant?.deadline).toBe("Check with funder");
});

it("links a forecast to its exact funder notice instead of the generic portal", () => {
  const url = "https://www.grants.gov/search-results-detail/123";
  const [grant] = mapSiteGrantsForFeed([
    row({
      direct_apply_url: url,
      official_application_url: url,
      portal_url: "https://www.grants.gov",
      directory_only: true,
      is_rolling: false,
    }),
  ]);
  expect(grant?.directApplyUrl).toBe(url);
  expect(grant?.directoryOnly).toBe(true);
});
