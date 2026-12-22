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

  it("drops an unknown status row even when it has a future close date", () => {
    const rows = livePublicDirectoryRows(
      [
        siteRow({ id: "unknown-date", status: "unknown", close_date: "2027-03-01" }),
        siteRow({ id: "missing-link", direct_apply_url: null, official_application_url: null }),
      ],
      TODAY,
    ).rows;
    expect(rows).toEqual([]);
  });

  it("drops an open row that states no deadline and is not rolling", () => {
    const rows = livePublicDirectoryRows(
      [siteRow({ id: "no-date", close_date: null, is_rolling: false })],
      TODAY,
    ).rows;
    expect(rows).toEqual([]);
  });

  it("carries saved scoring criteria with weights into the public card", () => {
    const { rows } = livePublicDirectoryRows(
      [
        siteRow({
          rubric_criteria: [
            { criterion: "Business need", weightPercent: 30, evidenceQuote: "30 points" },
            { criterion: " business need ", weightPercent: 99 },
            { criterion: "Impact", weightPercent: "40" },
            { criterion: "Bad weight", weightPercent: 500 },
            { criterion: "" },
          ],
        }),
      ],
      TODAY,
    );
    expect(rows[0]?.rubric_criteria).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Impact", weightPercent: 40 },
      { criterion: "Bad weight" },
    ]);
  });

  it("carries exact deadline time and repeat dates into the public card", () => {
    const { rows } = livePublicDirectoryRows(
      [
        siteRow({
          summary_text:
            "Small businesses may apply. Applications close March 1, 2027 at 5 p.m. Central and repeat annually.",
        }),
      ],
      TODAY,
    );
    expect(rows[0]?.deadline_detail).toMatchObject({
      time: "5 p.m.",
      timeZone: "Central",
      cadence: "annual",
    });
    expect(rows[0]?.deadline_detail?.nextExpectedDate).toBe("2028-03-01");
  });

  it("keeps a recurring monthly row with no single close date", () => {
    const { rows } = livePublicDirectoryRows(
      [
        siteRow({
          close_date: null,
          is_rolling: false,
          deadline: "Monthly; applications are due on the 15th of each month at 5 p.m. Central.",
        }),
      ],
      TODAY,
    );
    expect(rows[0]?.deadline_detail).toMatchObject({
      time: "5 p.m.",
      timeZone: "Central",
      cadence: "monthly",
      repeatDayOfMonth: 15,
    });
    expect(rows[0]?.deadline_detail?.nextExpectedDate).toBe("2027-01-15");
  });

  it("drops a row after its stated time and advances a recurring row past its time", () => {
    const closing = siteRow({
      close_date: "2027-03-15",
      deadline: "Applications close March 15, 2027 at 5 p.m. Eastern.",
      summary_text: "Small business owners can apply for storefront repairs and signs.",
    });
    expect(
      livePublicDirectoryRows([closing], "2027-03-15", new Date("2027-03-15T21:05:00Z")).rows,
    ).toEqual([]);
    expect(
      livePublicDirectoryRows([closing], "2027-03-15", new Date("2027-03-15T20:00:00Z")).rows,
    ).toHaveLength(1);
    const recurring = livePublicDirectoryRows(
      [
        siteRow({
          close_date: null,
          is_rolling: false,
          deadline: "Monthly; applications are due on the 15th of each month at 5 p.m. Central.",
        }),
      ],
      "2027-01-15",
      new Date("2027-01-15T23:30:00Z"),
    ).rows;
    expect(recurring[0]?.deadline_detail?.nextExpectedDate).toBe("2027-02-15");
    const pacific = livePublicDirectoryRows(
      [
        siteRow({
          close_date: null,
          is_rolling: false,
          deadline: "Monthly; applications are due on the 15th of each month at 5 p.m. Pacific.",
        }),
      ],
      "2027-01-16",
      new Date("2027-01-16T00:30:00Z"),
    ).rows;
    expect(pacific[0]?.deadline_detail?.nextExpectedDate).toBe("2027-01-15");
    const openPacific = livePublicDirectoryRows(
      [
        siteRow({
          close_date: "2027-01-15",
          deadline: "Applications are due January 15, 2027 at 5 p.m. Pacific.",
        }),
      ],
      "2027-01-16",
      new Date("2027-01-16T00:30:00Z"),
    ).rows;
    expect(openPacific).toHaveLength(1);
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
