import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { directoryPrograms } from "@/lib/grants/directory";
import { auditGrantFitForUser } from "@/lib/grants-gov/grants.functions";
import type { SiteGrantRow } from "@/lib/grants/site-grant-mapping";

type FakeResult = { data: unknown; error: { message: string } | null };

type FakeBuilder = PromiseLike<FakeResult> & {
  select: () => FakeBuilder;
  eq: () => FakeBuilder;
  maybeSingle: () => Promise<FakeResult>;
};

function fakeSupabase(input: {
  profile?: unknown;
  vault?: unknown[];
  siteGrant?: unknown;
  siteGrantError?: string;
}) {
  const from = vi.fn((table: string): FakeBuilder => {
    let result: FakeResult = { data: null, error: null };
    if (table === "profiles") {
      result = { data: input.profile ?? null, error: null };
    } else if (table === "vault_documents") {
      result = { data: input.vault ?? [], error: null };
    } else if (table === "site_grants") {
      result = input.siteGrantError
        ? { data: null, error: { message: input.siteGrantError } }
        : { data: input.siteGrant ?? null, error: null };
    }
    const builder: FakeBuilder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => result,
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
    };
    return builder;
  });
  return { client: { from } as unknown as SupabaseClient, from };
}

const establishedProfile = {
  project_name: "Sweet Carolina Bakery",
  entity_type: "LLC",
  sector_code: "BC",
  industry: "Bakery",
  lifecycle_stage: "Established business, 3 years",
  funding_purpose: "Open a second location",
  funding_goal: "25000",
  location: "12 Main St, Greenville, SC 29601",
  demographics: ["women_owned"],
  months_in_business: 36,
  annual_revenue: 120000,
  employee_count: 4,
  income_band: "above_lmi",
  naics_code: "",
};

const preLaunchProfile = {
  ...establishedProfile,
  lifecycle_stage: "Idea / Pre-Launch Founder",
  months_in_business: 0,
  annual_revenue: 0,
  employee_count: 0,
};

function siteGrant(overrides: Partial<SiteGrantRow> = {}): SiteGrantRow {
  return {
    id: "greenville-curated-growth-grant",
    source_system: "curated",
    funder: null,
    pool_tier: "state_territory",
    grant_tier: "Local",
    title: "Greenville Curated Growth Grant",
    funder_name: "Greenville Example Fund",
    funder_type: "government",
    amount_min: null,
    amount_max: null,
    award_floor: 5000,
    award_ceiling: 5000,
    min_months_in_business: 12,
    eligible_states: ["SC"],
    states: ["SC"],
    stage_tags: [],
    demographic_tags: [],
    required_documents: [],
    requires_strict_demographic: false,
    requires_all_demographics: false,
    status: "open",
    application_time_minutes: 30,
    deadline: "2027-06-30",
    open_date: "2026-01-15",
    close_date: "2027-06-30",
    is_rolling: false,
    cost_sharing_required: true,
    cost_sharing_percentage: 20,
    eligible_entity_types: ["for_profit"],
    demographic_set_asides: [],
    geographic_restriction: "state",
    geographic_scope: { level: "state_specific", allowedStates: ["SC"] },
    application_method: "online_portal",
    direct_apply_url: "https://example.org/greenville-grant",
    official_application_url: null,
    portal_url: null,
    source_solicitation_url: null,
    is_free_to_apply: true,
    directory_only: false,
    summary_text:
      "A 20% cost-share grant for established small businesses in Greenville, South Carolina.",
    prerequisites: ["Be a for-profit business."],
    requires_repayment: false,
    is_dilutive: false,
    ...overrides,
  };
}

const NOW = new Date("2026-12-20T12:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("server Go / No-Go check for curated site_grants rows", () => {
  it("screens a curated site_grants row with cost share and profile alignment", async () => {
    const row = siteGrant();
    const { client, from } = fakeSupabase({ profile: establishedProfile, siteGrant: row });

    const result = await auditGrantFitForUser({
      supabase: client,
      userId: "user-1",
      grant: { id: row.id, title: row.title },
    });

    expect(from).toHaveBeenCalledWith("site_grants");
    expect(result.verdict).toBe("CAUTION");
    expect(result.label).toMatch(/cost share/i);
    expect(result.costSharing).toBe(true);
    expect(result.costShareLabel).toContain("20%");
    expect(result.costShareLabel).toContain("$1,000");
    expect(result.maxFitScore).toBe(55);
    expect(result.fitScore).toBeGreaterThan(0);
    expect(result.alignmentLabel).toContain("not odds of winning");
    expect(result.canStartDraft).toBe(true);
  });

  it("reads cost share from a site_grants row's words when its flag is empty", async () => {
    const row = siteGrant({
      id: "worded-match-site-grant",
      title: "Worded Match Site Grant",
      summary_text:
        "This program requires a 20% cost share for established small businesses in Greenville, South Carolina.",
      cost_sharing_required: null,
      cost_sharing_percentage: null,
    });

    const result = await auditGrantFitForUser({
      supabase: fakeSupabase({ profile: establishedProfile, siteGrant: row }).client,
      userId: "user-1",
      grant: { id: row.id, title: row.title },
    });

    expect(result.verdict).toBe("CAUTION");
    expect(result.costSharing).toBe(true);
    expect(result.costShareLabel).toContain("20%");
    expect(result.costShareLabel).toContain("$1,000");
  });

  it("screens a curated site_grants row against the saved profile", async () => {
    const row = siteGrant({
      id: "operating-only-site-grant",
      title: "Operating Business Grant",
      summary_text:
        "This grant is for actively operating businesses. Applicants must be actively operating and have 24 months in operation.",
      prerequisites: ["Applicants must be actively operating businesses."],
      min_months_in_business: 24,
      cost_sharing_required: false,
      cost_sharing_percentage: null,
      award_floor: 8000,
      award_ceiling: 8000,
    });

    const preLaunch = await auditGrantFitForUser({
      supabase: fakeSupabase({ profile: preLaunchProfile, siteGrant: row }).client,
      userId: "user-1",
      grant: { id: row.id, title: row.title },
    });
    expect(preLaunch.verdict).toBe("NO_GO");
    expect(preLaunch.canStartDraft).toBe(false);
    expect(preLaunch.blockers.length).toBeGreaterThan(0);
    expect(preLaunch.reasons.join(" ")).toMatch(/operating|launched|months/i);

    const established = await auditGrantFitForUser({
      supabase: fakeSupabase({ profile: establishedProfile, siteGrant: row }).client,
      userId: "user-1",
      grant: { id: row.id, title: row.title },
    });
    expect(established.verdict).not.toBe("NO_GO");
  });

  it("puts a future-cycle or resource-directory site_grants row on its proper list", async () => {
    const future = siteGrant({
      id: "sc-future-site-grant",
      title: "Future Site Grant",
      open_date: "2027-03-01",
      close_date: "2027-06-30",
      deadline: "2027-06-30",
      cost_sharing_required: false,
      cost_sharing_percentage: null,
    });
    const futureResult = await auditGrantFitForUser({
      supabase: fakeSupabase({ profile: establishedProfile, siteGrant: future }).client,
      userId: "user-1",
      grant: { id: future.id, title: future.title },
    });
    expect(futureResult.verdict).toBe("NO_GO");
    expect(futureResult.label).toBe("Watchlist — not open now");
    expect(futureResult.canStartDraft).toBe(false);

    const directory = siteGrant({
      id: "sc-business-help-desk",
      title: "South Carolina Small Business Help Desk",
      summary_text: "Links to programs and technical assistance for small businesses.",
      directory_only: true,
      status: "unknown",
      award_floor: 0,
      award_ceiling: 0,
      open_date: null,
      close_date: null,
      deadline: null,
      cost_sharing_required: false,
      cost_sharing_percentage: null,
    });
    const directoryResult = await auditGrantFitForUser({
      supabase: fakeSupabase({ profile: establishedProfile, siteGrant: directory }).client,
      userId: "user-1",
      grant: { id: directory.id, title: directory.title },
    });
    expect(directoryResult.verdict).toBe("NO_GO");
    expect(directoryResult.label).toBe("Resource directory — not a grant");
    expect(directoryResult.canStartDraft).toBe(false);
  });

  it("keeps bundled directory rows working without a site_grants lookup", async () => {
    const bundled = directoryPrograms[0]!;
    const { client, from } = fakeSupabase({
      profile: establishedProfile,
      siteGrant: siteGrant(),
    });

    const result = await auditGrantFitForUser({
      supabase: client,
      userId: "user-1",
      grant: { id: bundled.id, title: bundled.title },
    });

    expect(["GO", "CAUTION", "NO_GO"]).toContain(result.verdict);
    expect(result.maxFitScore).toBe(55);
    expect(result.alignmentLabel).toMatch(/Profile alignment/);
    expect(from.mock.calls.some(([table]) => table === "site_grants")).toBe(false);
  });

  it("refuses a missing row and a repayable row", async () => {
    await expect(
      auditGrantFitForUser({
        supabase: fakeSupabase({ profile: establishedProfile, siteGrant: null }).client,
        userId: "user-1",
        grant: { id: "not-a-real-grant", title: "Missing Grant" },
      }),
    ).rejects.toThrow(/not in the checked directory or the program table/i);

    const loan = siteGrant({
      id: "curated-loan-row",
      title: "Small Business Loan Program",
      summary_text: "A repayable loan for small businesses.",
      requires_repayment: true,
    });
    await expect(
      auditGrantFitForUser({
        supabase: fakeSupabase({ profile: establishedProfile, siteGrant: loan }).client,
        userId: "user-1",
        grant: { id: loan.id, title: loan.title },
      }),
    ).rejects.toThrow(/loan, guarantee, royalty, or equity/i);
  });

  it("reports a failed site_grants read instead of calling the grant missing", async () => {
    await expect(
      auditGrantFitForUser({
        supabase: fakeSupabase({
          profile: establishedProfile,
          siteGrantError: "database unavailable",
        }).client,
        userId: "user-1",
        grant: { id: "some-site-grant", title: "Some Site Grant" },
      }),
    ).rejects.toThrow(/could not read this program record/i);
  });
});
