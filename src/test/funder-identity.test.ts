import { describe, expect, it } from "vitest";

import {
  classifySponsorType,
  funderIdentityLines,
  funderIdentityText,
  hasFunderIdentity,
  normalizeFunderIdentity,
  resolveFunderIdentity,
  resolveGrantFunderIdentity,
  sponsorTypeLabel,
} from "@/lib/grants/funder-identity";
import { directoryPreviewPrograms, directoryPrograms } from "@/lib/grants/directory";
import { mapSiteGrantsForFeed, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";
import { livePublicDirectoryRows, type SiteGrantDbRow } from "@/lib/grants/live-public-directory";

describe("funder identity from wording", () => {
  it("reads the funder role and keeps an administrator and sponsor separate", () => {
    const identity = resolveFunderIdentity({
      name: "Example Community Foundation",
      funderType: "nonprofit",
      text: [
        "Offered by Example Community Foundation.",
        "Administered by Iowa Economic Development Authority.",
        "Sponsored by Acme Bank.",
        "In partnership with Cedar Rapids Chamber of Commerce.",
      ].join("\n"),
    });
    expect(identity).toMatchObject({
      name: "Example Community Foundation",
      role: "funder",
      sponsorType: "community_foundation",
      source: "page",
    });
    expect(identity?.organizations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Iowa Economic Development Authority",
          role: "administrator",
          sponsorType: "state_agency",
        }),
        expect.objectContaining({ name: "Acme Bank", role: "sponsor", sponsorType: "corporation" }),
        expect.objectContaining({
          name: "Cedar Rapids Chamber of Commerce",
          role: "partner",
          sponsorType: "industry_association",
        }),
      ]),
    );
    expect(funderIdentityText(identity)).toBe(
      "Example Community Foundation (community foundation); Administrator: Iowa Economic Development Authority (state agency); Sponsor: Acme Bank (company); Partner: Cedar Rapids Chamber of Commerce (business or industry association)",
    );
  });

  it("prefers an explicit funder over an earlier administrator and keeps the record name", () => {
    const identity = resolveFunderIdentity({
      name: "State Admin Office",
      text: "Administered by State Admin Office.\nFunded by Main Street Foundation.",
    });
    expect(identity).toMatchObject({
      name: "Main Street Foundation",
      role: "funder",
      sponsorType: "private_foundation",
    });
    expect(identity?.organizations).toEqual([
      expect.objectContaining({ name: "State Admin Office", role: "administrator" }),
    ]);

    const recordOnly = resolveFunderIdentity({
      name: "Example Foundation",
      funderType: "private_foundation",
      text: "Applications are open. Awards up to $5,000.",
    });
    expect(recordOnly).toMatchObject({
      name: "Example Foundation",
      role: "funder",
      sponsorType: "private_foundation",
      source: "record",
    });

    const adminOnly = resolveFunderIdentity({
      text: "This program is administered by City of Example.",
    });
    expect(adminOnly).toMatchObject({
      name: "City of Example",
      role: "administrator",
      sponsorType: "local_government",
    });
  });

  it("keeps capital role lines, long names, Inc., and drops unrelated offered-by phrases", () => {
    const adminOnly = resolveFunderIdentity({
      text: "Administered by Iowa Economic Development Authority",
    });
    expect(adminOnly).toMatchObject({
      name: "Iowa Economic Development Authority",
      role: "administrator",
      sponsorType: "state_agency",
    });
    const sponsorOnly = resolveFunderIdentity({ text: "Sponsored by Acme Bank" });
    expect(sponsorOnly).toMatchObject({
      name: "Acme Bank",
      role: "sponsor",
      sponsorType: "corporation",
    });
    const longName =
      "The Community Foundation of the Greater Cedar Rapids and East Central Iowa Region for Small Business Development and Growth";
    expect(resolveFunderIdentity({ text: `Offered by ${longName}` })).toMatchObject({
      name: longName,
      sponsorType: "community_foundation",
    });
    const longOver = `${longName} and More`;
    const trimmed = resolveFunderIdentity({ text: `Offered by ${longOver}` })?.name ?? "";
    expect(trimmed.length).toBeGreaterThan(60);
    expect(trimmed.length).toBeLessThanOrEqual(160);
    const inc = resolveFunderIdentity({ text: "Offered by Example Foundation, Inc." });
    expect(inc?.name).toBe("Example Foundation, Inc.");
    const score = resolveFunderIdentity({
      text: "Mentoring offered by SCORE. Main grant offered by Example Foundation.",
    });
    expect(score?.name).toBe("Example Foundation");
    expect(score?.organizations).toBeUndefined();
    const chamber = resolveFunderIdentity({
      name: "U.S. Chamber of Commerce Foundation (Hiring Our Heroes)",
      funderType: "nonprofit",
      text: "Small business grants funded by the FedEx Founder's Fund through the U.S. Chamber of Commerce Foundation.",
    });
    expect(chamber?.name).toBe("U.S. Chamber of Commerce Foundation (Hiring Our Heroes)");
    expect(chamber?.name).not.toMatch(/through/i);
    expect(chamber?.sponsorType).toBe("industry_association");
    expect(chamber?.source).toBe("record");
  });

  it("pairs a role label with the organization on the next line and ignores a placeholder record name", () => {
    expect(
      resolveFunderIdentity({ text: "Offered by\nIowa Department of Agriculture" }),
    ).toMatchObject({
      name: "Iowa Department of Agriculture",
      role: "funder",
      sponsorType: "state_agency",
    });
    expect(
      resolveFunderIdentity({ text: "Administered by\nIowa Economic Development Authority" }),
    ).toMatchObject({
      name: "Iowa Economic Development Authority",
      role: "administrator",
      sponsorType: "state_agency",
    });
    expect(resolveFunderIdentity({ text: "Funder:\nExample Foundation" })?.name).toBe(
      "Example Foundation",
    );
    expect(
      resolveFunderIdentity({ text: "Offered by\nFor-profit small businesses in Iowa may apply." }),
    ).toBeNull();
    const placeholderAdmin = resolveFunderIdentity({
      name: "Example Portal",
      text: "Administered by Iowa Economic Development Authority",
    });
    expect(placeholderAdmin).toMatchObject({
      name: "Iowa Economic Development Authority",
      role: "administrator",
    });
    expect(placeholderAdmin?.organizations).toBeUndefined();
    expect(
      resolveFunderIdentity({ name: "Example Portal", text: "Sponsored by Acme Bank" }),
    ).toMatchObject({ name: "Acme Bank", role: "sponsor", sponsorType: "corporation" });
    const helper = resolveGrantFunderIdentity({
      funder_name: "U.S. Chamber of Commerce Foundation (Hiring Our Heroes)",
      funder_identity: {
        name: "U.S. Chamber of Commerce Foundation (Hiring Our Heroes)",
        role: "funder",
        sponsorType: "industry_association",
        source: "record",
      },
    });
    expect(funderIdentityText(helper)).toBe(
      "U.S. Chamber of Commerce Foundation (Hiring Our Heroes) — business or industry association",
    );
    expect(
      resolveGrantFunderIdentity({
        funder_name: "City of Example",
        summary_text: "Offered by City of Example.",
      }),
    ).toMatchObject({ name: "City of Example", sponsorType: "local_government" });
  });

  it("stops a name at the next sentence or role phrase", () => {
    const identity = resolveFunderIdentity({
      text: "Offered by U.S. Small Business Administration. Administered by Example Office. Awards up to $10,000.",
    });
    expect(identity?.name).toBe("U.S. Small Business Administration");
    expect(identity?.sponsorType).toBe("federal_agency");
    expect(identity?.organizations?.[0]?.name).toBe("Example Office");
    expect(
      resolveFunderIdentity({
        text: "Funded by the Example Fund in partnership with City of Example.",
      })?.name,
    ).toBe("Example Fund");
    const combined = resolveFunderIdentity({
      text: "Funded by the U.S. Department of Agriculture and administered by the Iowa Department of Agriculture.",
    });
    expect(combined?.name).toBe("U.S. Department of Agriculture");
    expect(combined?.sponsorType).toBe("federal_agency");
    expect(combined?.organizations).toEqual([
      expect.objectContaining({
        name: "Iowa Department of Agriculture",
        role: "administrator",
        sponsorType: "state_agency",
      }),
    ]);
    expect(combined?.evidence).toBe(
      "Funded by the U.S. Department of Agriculture and administered by the Iowa Department of Agriculture.",
    );
  });
});

describe("sponsor type", () => {
  it("tells federal, state, local, university and association funders apart", () => {
    expect(classifySponsorType("U.S. Department of Agriculture")).toBe("federal_agency");
    expect(classifySponsorType("National Science Foundation")).toBe("federal_agency");
    expect(classifySponsorType("Iowa Department of Agriculture and Land Stewardship")).toBe(
      "state_agency",
    );
    expect(classifySponsorType("Iowa Economic Development Authority")).toBe("state_agency");
    expect(classifySponsorType("LaunchTN / Tennessee ECD")).toBe("state_agency");
    expect(classifySponsorType("Business Oregon")).toBe("state_agency");
    expect(classifySponsorType("City of Detroit / Detroit Economic Growth Corporation")).toBe(
      "local_government",
    );
    expect(classifySponsorType("Linn County Board of Supervisors")).toBe("local_government");
    expect(classifySponsorType("University of Alaska Anchorage Center for Human Development")).toBe(
      "university",
    );
    expect(classifySponsorType("U.S. Chamber of Commerce Foundation (Hiring Our Heroes)")).toBe(
      "industry_association",
    );
    expect(classifySponsorType("Cherokee Nation Tribal Development")).toBe("tribal_government");
    expect(classifySponsorType("City of Example Public-Private Partnership")).toBe(
      "public_private_partnership",
    );
  });

  it("reads foundations, companies, nonprofits and unknown without guessing", () => {
    expect(
      classifySponsorType("Pink Pewter Foundation", { funderType: "private_foundation" }),
    ).toBe("private_foundation");
    expect(classifySponsorType("Example Community Foundation")).toBe("community_foundation");
    expect(classifySponsorType("Acme Bank Foundation", { funderType: "corporate" })).toBe(
      "corporate_foundation",
    );
    expect(classifySponsorType("Skip", { funderType: "corporate" })).toBe("corporation");
    expect(classifySponsorType("County Line Brewing Company")).toBe("corporation");
    expect(classifySponsorType("Downtown Davenport Partnership", { funderType: "nonprofit" })).toBe(
      "nonprofit",
    );
    expect(classifySponsorType("Mystery Entity")).toBe("unknown");
    expect(classifySponsorType("Mystery Entity", { funderType: "government" })).toBe(
      "government_agency",
    );
    expect(sponsorTypeLabel("unknown")).toBe("Type not stated");
  });
});

describe("funder identity storage and checked rows", () => {
  it("normalizes stored values and lets stored facts win", () => {
    expect(normalizeFunderIdentity({ name: "", sponsorType: "state_agency" })).toBeNull();
    const stored = normalizeFunderIdentity({
      name: " Stored  Sponsor ",
      role: "sponsor",
      sponsorType: "corporation",
      source: "stored",
      organizations: [{ name: "Stored Sponsor", role: "partner" }],
    });
    expect(stored).toEqual({
      name: "Stored Sponsor",
      role: "sponsor",
      sponsorType: "corporation",
      source: "stored",
    });
    const resolved = resolveFunderIdentity({
      name: "Page Funder",
      text: "Offered by Page Funder",
      stored: { name: "Stored Sponsor", role: "sponsor", sponsorType: "corporation" },
    });
    expect(resolved?.name).toBe("Stored Sponsor");
    expect(resolved?.source).toBe("stored");
    expect(hasFunderIdentity(resolved)).toBe(true);
    expect(funderIdentityLines(null)).toEqual([]);
  });

  it("carries sponsor types on checked directory rows", () => {
    const rows = directoryPreviewPrograms("2026-12-22");
    const chamberProgram = directoryPrograms.find((row) =>
      /U\.S\. Chamber of Commerce Foundation/i.test(row.funderName),
    );
    expect(
      resolveFunderIdentity({
        name: chamberProgram?.funderName,
        funderType: chamberProgram?.funderType,
      }),
    ).toMatchObject({
      name: expect.stringMatching(/U\.S\. Chamber/i),
      sponsorType: "industry_association",
    });
    const alaska = rows.find((row) =>
      /University of Alaska Anchorage/i.test(row.funder_name ?? ""),
    );
    expect(alaska?.funder_identity?.sponsorType).toBe("university");
    const local = rows.find((row) => /^City of /i.test(row.funder_name ?? ""));
    expect(local?.funder_identity?.sponsorType).toBe("local_government");
    expect(rows.some((row) => row.funder_identity?.sponsorType === "state_agency")).toBe(true);
  });

  it("re-derives an older database row from its summary and keeps the stored identity", () => {
    const mapped = mapSiteGrantsForFeed([
      siteRow({
        id: "older-identity",
        title: "Main Street Growth Grant",
        funder: "Example Community Foundation",
        funder_name: "Example Community Foundation",
        funder_type: "nonprofit",
        summary_text:
          "Offered by Example Community Foundation. Administered by Iowa Economic Development Authority. Small business owners may apply.",
      }),
      siteRow({
        id: "stored-identity",
        title: "Stored Sponsor Grant",
        funder_name: "Page Funder",
        direct_apply_url: "https://example.org/stored-sponsor",
        portal_url: "https://example.org/stored-sponsor",
        official_application_url: "https://example.org/stored-sponsor",
        geographic_scope: {
          level: "state_specific",
          allowedStates: ["IA"],
          funderIdentity: {
            name: "Stored Corporate Sponsor",
            role: "sponsor",
            sponsorType: "corporation",
            source: "stored",
          },
        },
      }),
    ]);
    const older = mapped.find((grant) => grant.id === "older-identity");
    expect(older?.funderIdentity).toMatchObject({
      name: "Example Community Foundation",
      role: "funder",
      sponsorType: "community_foundation",
    });
    expect(older?.funderIdentity?.organizations?.[0]).toMatchObject({
      name: "Iowa Economic Development Authority",
      role: "administrator",
      sponsorType: "state_agency",
    });
    const stored = mapped.find((grant) => grant.id === "stored-identity");
    expect(stored?.funderIdentity).toEqual({
      name: "Stored Corporate Sponsor",
      role: "sponsor",
      sponsorType: "corporation",
      source: "stored",
    });
  });

  it("shows the sponsor type on a live public row", () => {
    const { rows } = livePublicDirectoryRows(
      [siteRow({ funder_name: "City of Example", funder: "City of Example" })],
      "2026-12-20",
    );
    expect(rows[0]?.funder_identity).toMatchObject({
      name: "City of Example",
      role: "funder",
      sponsorType: "local_government",
    });
  });
});

function siteRow(overrides: Record<string, unknown>): SiteGrantDbRow {
  return {
    id: "row-1",
    title: "Main Street Storefront Improvement Grant",
    funder: "City of Example",
    funder_name: "City of Example",
    funder_type: "government",
    pool_tier: "state_territory",
    grant_tier: "Local",
    amount_max: 20000,
    close_date: "2027-03-01",
    is_rolling: false,
    status: "open",
    is_free_to_apply: true,
    directory_only: false,
    eligible_entity_types: ["for_profit"],
    eligible_states: ["IA"],
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    direct_apply_url: "https://example.org/apply",
    official_application_url: "https://example.org/apply",
    portal_url: "https://example.org/apply",
    summary_text: "Small business owners can apply for storefront repairs and signs.",
    prerequisites: [],
    last_synced_at: "2026-12-19T08:00:00Z",
    ...overrides,
  } as unknown as SiteGrantDbRow & SiteGrantRow;
}
