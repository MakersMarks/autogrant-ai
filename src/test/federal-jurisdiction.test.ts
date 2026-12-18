import { describe, expect, it } from "vitest";
import {
  federalGeographicScope,
  mergeGeographicScopes,
} from "../../supabase/functions/_shared/federal-jurisdiction.mjs";
import { staleGrantIds } from "../../scripts/grants-gov-bulk.mjs";
import {
  scoringInputFromUnifiedGrant,
  scoreGrantOpportunity,
  type GrantScoringProfile,
} from "@/lib/grants-gov/scoring";
import { mapSiteGrantToUnified, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";

describe("federal notice jurisdiction", () => {
  it("reads Alaska from a notice whose summary says projects must be conducted there", () => {
    const scope = federalGeographicScope({
      title: "2026 Alaska Marine Education and Training Mini-Grant Program",
      summary:
        "Workforce training for marine education. Proposed projects must be conducted in Alaska.",
    });
    expect(scope).toMatchObject({
      level: "state_specific",
      allowedStates: ["AK"],
      restriction: "state",
    });
  });

  it("reads a county and state from a Head Start notice", () => {
    const scope = federalGeographicScope({
      title: "Head Start and/or Early Head Start Grantee -- Mahoning County, Ohio",
      summary: "Grants to serve children and families in Mahoning County, Ohio.",
    });
    expect(scope).toMatchObject({
      level: "local_county",
      allowedStates: ["OH"],
      allowedCounties: ["Mahoning County"],
      restriction: "county",
    });
  });

  it("does not treat a demographic group as a state restriction", () => {
    expect(
      federalGeographicScope({
        title: "Alaska Native Organization Co-Management Funding Program",
        summary: "Eligible applicants are Alaska Native organizations.",
      }),
    ).toBeNull();
    expect(
      federalGeographicScope({
        title: "Head Start Grantee -- Polk County, Texas",
        summary: "Services for American Indian and Alaska Native children in Polk County, Texas.",
      }),
    ).toMatchObject({ allowedStates: ["TX"], allowedCounties: ["Polk County"] });
  });

  it("leaves a national program national", () => {
    expect(
      federalGeographicScope({
        title: "California National Small Business Equipment Program",
        summary: "Equipment support for small businesses.",
      }),
    ).toBeNull();
    expect(
      federalGeographicScope({
        title: "Small Business Innovation Research (SBIR) Phase I",
        summary: "Open to small businesses in all 50 states.",
      }),
    ).toBeNull();
  });

  it("reads a county sentence and merges a derived fence over a stored national scope", () => {
    const scope = federalGeographicScope({
      title: "Small Business Grant",
      summary: "Grants are limited to businesses located in Linn County, Iowa.",
    });
    expect(scope).toMatchObject({ allowedStates: ["IA"], allowedCounties: ["Linn County"] });
    expect(mergeGeographicScopes({ level: "national", allowedStates: [] }, scope)).toMatchObject({
      level: "local_county",
      allowedStates: ["IA"],
      allowedCounties: ["Linn County"],
    });
  });

  it("blocks an Alaska notice and an out-of-county notice for an Iowa software profile", () => {
    const profile: GrantScoringProfile = {
      projectName: "AutoGrant.ai",
      entityType: "LLC",
      sectorCode: "ST",
      industry: "Software",
      lifecycleStage: "Pre-Launch",
      fundingPurpose: "Product development",
      fundingGoal: "$25,000",
      location: "Cedar Rapids, Iowa",
      demographics: [""],
    };
    const alaska = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(
        mapSiteGrantToUnified({
          id: "grantsgov-362034",
          grant_tier: "Federal",
          pool_tier: "federal",
          title: "2026 Alaska Marine Education and Training Mini-Grant Program",
          summary_text:
            "Marine education and workforce training. Proposed projects must be conducted in Alaska.",
          eligible_states: [],
          geographic_scope: { level: "national", allowedStates: [] },
          geographic_restriction: "national",
          eligible_entity_types: ["for_profit"],
          award_floor: 0,
          award_ceiling: 50000,
          status: "open",
          source_system: "grants.gov-bulk",
        } as unknown as SiteGrantRow),
      ),
      profile,
      evidence: [],
    });
    expect(alaska.eligible).toBe(false);
    expect(alaska.hardDisqualifiers.join(" ")).toMatch(/Alaska|AK|different state/);

    const county = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(
        mapSiteGrantToUnified({
          id: "grantsgov-county",
          grant_tier: "Federal",
          pool_tier: "federal",
          title: "Small Business Grant -- Linn and Johnson Counties, Iowa",
          summary_text: "Grants are limited to businesses in Linn County, Iowa.",
          eligible_states: [],
          geographic_scope: { level: "national", allowedStates: [] },
          geographic_restriction: "national",
          eligible_entity_types: ["for_profit"],
          award_floor: 0,
          award_ceiling: 10000,
          status: "open",
          source_system: "grants.gov-bulk",
        } as unknown as SiteGrantRow),
      ),
      profile: { ...profile, location: "Cedar Rapids, Iowa" },
      evidence: [],
    });
    expect(county.eligible).toBe(false);
  });

  it("lists stale ids that are no longer in the current extract", () => {
    expect(staleGrantIds(["a", "b", "c"], ["b", "d"])).toEqual(["a", "c"]);
  });
});
