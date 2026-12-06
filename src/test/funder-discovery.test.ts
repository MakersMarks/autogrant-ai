import { describe, expect, it } from "vitest";
import {
  SITUATIONS,
  buildDiscoveredRows,
  parseAwardLeads,
  usaspendingRequest,
} from "../../supabase/functions/_shared/funder-discovery.mjs";

const NOW = "2026-12-06T00:00:00.000Z";

const payload = {
  results: [
    {
      "Award ID": "15PBJA22GG04601SCAX",
      "Award Amount": 900000,
      "Recipient Name": "SIOUXLAND HUMAN INVESTMENT PARTNERSHIP",
      "Awarding Agency": "Department of Justice",
      "Start Date": "2022-10-01",
    },
    {
      "Award ID": "15PBJA23GG00001",
      "Award Amount": 100000,
      "Recipient Name": "IOWA DEPARTMENT OF CORRECTIONS",
      "Awarding Agency": "Department of Justice",
      "Start Date": "2023-07-01",
    },
    {
      "Award ID": "15PJDP22GG03256SCAX",
      "Award Amount": 750000,
      "Recipient Name": "SIOUXLAND HUMAN INVESTMENT PARTNERSHIP",
      "Awarding Agency": "Department of Labor",
      "Start Date": "2022-04-01",
    },
    { "Award ID": "BAD", "Award Amount": null, "Awarding Agency": "" },
  ],
};

function situation(key: string) {
  const found = SITUATIONS.find((entry) => entry.key === key);
  if (!found) throw new Error(`missing situation ${key}`);
  return found;
}

describe("funder discovery from public award records", () => {
  it("groups awards by awarding agency and sums only real amounts", () => {
    const leads = parseAwardLeads(payload, 5);
    expect(leads.map((lead) => lead.agency)).toEqual([
      "Department of Justice",
      "Department of Labor",
    ]);
    expect(leads[0]?.totalAwarded).toBe(1_000_000);
    expect(leads[0]?.awardCount).toBe(2);
    expect(leads[0]?.latestAwardDate).toBe("2023-07-01");
    expect(leads[0]?.sampleRecipients).toEqual([
      "SIOUXLAND HUMAN INVESTMENT PARTNERSHIP",
      "IOWA DEPARTMENT OF CORRECTIONS",
    ]);
  });

  it("caps the funders shown per situation", () => {
    expect(parseAwardLeads(payload, 1)).toHaveLength(1);
  });

  it("writes directory rows with no invented deadline or award size", () => {
    const rows = buildDiscoveredRows({ situation: situation("reentry"), payload, nowIso: NOW });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.directory_only).toBe(true);
      expect(row.status).toBe("unknown");
      expect(row.deadline).toBe("Check Current Cycle");
      expect(row.award_floor).toBe(0);
      expect(row.award_ceiling).toBe(0);
      expect(row.open_date).toBeNull();
      expect(row.close_date).toBeNull();
      expect(row.portal_url.startsWith("https://www.usaspending.gov/agency/")).toBe(true);
      expect(row.source_system).toBe("usaspending_discovery");
      expect(row.summary_text).toContain("not an open application");
      expect(row.summary_text).toContain("closed awards");
    }
  });

  it("labels the money as award history rather than a sum to apply for", () => {
    const [row] = buildDiscoveredRows({ situation: situation("reentry"), payload, nowIso: NOW });
    expect(row?.summary_text).toContain("$1,000,000");
    expect(row?.summary_text).toContain("2 federal awards");
    expect(row?.title).toBe("Reentry and second-chance work: Department of Justice award record");
  });

  it("gates situations that describe the applicant, and leaves work topics open", () => {
    const [justice] = buildDiscoveredRows({ situation: situation("reentry"), payload, nowIso: NOW });
    expect(justice?.demographic_set_asides).toEqual(["justice_impacted"]);
    expect(justice?.requires_strict_demographic).toBe(true);

    const [youth] = buildDiscoveredRows({ situation: situation("youth"), payload, nowIso: NOW });
    expect(youth?.demographic_set_asides).toEqual([]);
    expect(youth?.requires_strict_demographic).toBe(false);
  });

  it("produces stable, unique ids so the nightly upsert updates instead of duplicating", () => {
    const first = buildDiscoveredRows({ situation: situation("reentry"), payload, nowIso: NOW });
    const second = buildDiscoveredRows({
      situation: situation("reentry"),
      payload,
      nowIso: "2027-01-01T00:00:00.000Z",
    });
    expect(second.map((row) => row.id)).toEqual(first.map((row) => row.id));
    expect(new Set(first.map((row) => row.id)).size).toBe(first.length);
    expect(first[0]?.id).toBe("discovered-reentry-department-of-justice");
  });

  it("returns nothing for a malformed payload instead of inventing a funder", () => {
    expect(parseAwardLeads({ results: "nope" })).toEqual([]);
    expect(buildDiscoveredRows({ situation: situation("reentry"), payload: {}, nowIso: NOW })).toEqual(
      [],
    );
  });

  it("asks USAspending for grants, not contracts or loans", () => {
    const request = usaspendingRequest(situation("reentry"), {
      startDate: "2023-01-01",
      endDate: "2026-01-01",
    });
    const filters = request.body["filters"] as { award_type_codes: string[]; keywords: string[] };
    expect(filters.award_type_codes).toEqual(["02", "03", "04", "05"]);
    expect(filters.keywords).toEqual(["reentry"]);
  });

  it("covers every situation in the quiz vocabulary with one entry each", () => {
    const keys = SITUATIONS.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of SITUATIONS) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.keywords.length).toBeGreaterThan(0);
    }
  });
});
