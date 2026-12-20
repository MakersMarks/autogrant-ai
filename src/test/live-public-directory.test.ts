import { describe, expect, it } from "vitest";
import { livePublicDirectoryRows, mergePublicDirectory } from "@/lib/grants/live-public-directory";
import type { SiteGrantDbRow } from "@/lib/grants/live-public-directory";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";

const TODAY = "2026-12-20";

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
    summary_text: "Small business owners can apply for storefront repairs and signs.",
    prerequisites: [],
    last_synced_at: "2026-12-19T08:00:00Z",
    ...overrides,
  } as unknown as SiteGrantDbRow;
}

describe("live public directory", () => {
  it("keeps an open, free local program for a business", () => {
    const { rows, newestSync } = livePublicDirectoryRows([siteRow({})], TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("row-1");
    expect(rows[0]?.amount_max).toBe(20000);
    expect(rows[0]?.region).toEqual({ scope: "state", states: ["IA"] });
    expect(newestSync).toBe("2026-12-19");
  });

  it("drops a closed deadline, a loan, an entry fee and a nonprofit-only call", () => {
    const rows = livePublicDirectoryRows(
      [
        siteRow({ id: "closed", close_date: "2026-01-01" }),
        siteRow({ id: "loan", requires_repayment: true }),
        siteRow({ id: "fee", is_free_to_apply: false }),
        siteRow({ id: "nonprofit", eligible_entity_types: ["nonprofit"] }),
      ],
      TODAY,
    ).rows;
    expect(rows.map((row) => row.id)).toEqual([]);
  });

  it("keeps a federal business notice and drops a research call", () => {
    const rows = livePublicDirectoryRows(
      [
        siteRow({
          id: "sbir",
          grant_tier: "Federal",
          pool_tier: "federal",
          title: "Small Business Innovation Research (SBIR) Phase I",
          funder_name: "National Science Foundation",
          summary_text: "Small business startups may apply for research and development funds.",
          eligible_states: [],
          geographic_scope: { level: "national" },
        }),
        siteRow({
          id: "research",
          grant_tier: "Federal",
          pool_tier: "federal",
          title: "Clinical Trial Research Center (R01)",
          funder_name: "National Institutes of Health",
          summary_text: "Funds a university research center.",
        }),
      ],
      TODAY,
    ).rows;
    expect(rows.map((row) => row.id)).toEqual(["sbir"]);
    expect(rows[0]?.region?.scope).toBe("nationwide");
  });

  it("drops an open row that states no deadline and is not rolling", () => {
    const rows = livePublicDirectoryRows(
      [siteRow({ id: "no-date", close_date: null, is_rolling: false })],
      TODAY,
    ).rows;
    expect(rows).toEqual([]);
  });

  it("prefers a live row over a checked directory duplicate", () => {
    const live = {
      id: "live-1",
      title: "Main Street Storefront Improvement Grant",
      origin: "live",
      states: ["IA"],
    } as unknown as PreviewProgram;
    const curated = {
      id: "curated-1",
      title: "Main Street Storefront Improvement Grant",
      origin: "curated",
      states: ["IA"],
    } as unknown as PreviewProgram;
    const merged = mergePublicDirectory([live], [curated]);
    expect(merged.map((row) => row.id)).toEqual(["live-1"]);
  });
});
