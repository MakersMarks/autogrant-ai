import { describe, expect, it } from "vitest";

import {
  buildSiteGrantRow,
  parseCandidate,
  pendingCandidates,
  readCandidates,
} from "@/lib/grants/foundation-candidates";

const base = {
  id: "fnd-426060414-small-business-grant",
  ein: "426060414",
  funder: "Example Community Foundation",
  title: "Small Business Grant",
  summary: "Grants for Iowa businesses that add jobs.",
  amountMin: 2_500,
  amountMax: 15_000,
  deadline: "2027-02-01",
  isRolling: false,
  applyUrl: "https://example.org/apply",
  sourceUrl: "https://example.org/grants",
  quote: "For-profit businesses in Iowa may apply for up to $15,000.",
  eligibility: "Open to for-profit businesses in IA, per the funder's page.",
  checkedOn: "2026-12-13",
  state: "IA",
};

describe("the foundation review list", () => {
  it("keeps a complete candidate", () => {
    const row = parseCandidate(base);
    expect(row).toMatchObject({ id: base.id, funder: base.funder, amountMax: 15_000, state: "IA" });
  });

  it("drops a candidate without a quote, a link, an amount or a state", () => {
    expect(parseCandidate({ ...base, quote: "" })).toBeNull();
    expect(parseCandidate({ ...base, applyUrl: "http://example.org/apply" })).toBeNull();
    expect(parseCandidate({ ...base, amountMax: 0 })).toBeNull();
    expect(parseCandidate({ ...base, state: "Iowa" })).toBeNull();
    expect(parseCandidate({ ...base, checkedOn: "yesterday" })).toBeNull();
  });

  it("reads one entry per id and drops junk", () => {
    const rows = readCandidates({ rows: [base, { ...base }, { nope: true }] });
    expect(rows).toHaveLength(1);
  });

  it("builds a row a for-profit business can use", () => {
    const row = buildSiteGrantRow(parseCandidate(base)!);
    expect(row).toMatchObject({
      id: base.id,
      funder_name: base.funder,
      pool_tier: "foundation",
      grant_tier: "Foundation",
      status: "open",
      eligible_entity_types: ["for_profit"],
      eligible_states: ["IA"],
      directory_only: false,
      close_date: "2027-02-01",
    });
    expect(row).not.toHaveProperty("checked_on");
  });

  it("keeps a rolling programme open with no close date", () => {
    const row = buildSiteGrantRow(
      parseCandidate({ ...base, isRolling: true, deadline: "Rolling" })!,
    );
    expect(row).toMatchObject({ deadline: "Rolling", close_date: null, is_rolling: true });
  });

  it("refuses to build a row without an https link", () => {
    const row = parseCandidate(base)!;
    expect(buildSiteGrantRow({ ...row, applyUrl: "not a link" })).toBeNull();
  });

  it("shows only undecided rows", () => {
    const rows = [base, { ...base, id: "second" }].map((value) => parseCandidate(value)!);
    expect(pendingCandidates(rows, { [base.id]: "skipped" }).map((row) => row.id)).toEqual([
      "second",
    ]);
  });
});
