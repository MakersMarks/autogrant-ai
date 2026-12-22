import { describe, expect, it } from "vitest";
import {
  classifyPreviewOpportunity,
  isConfirmedOpenOpportunity,
  type OpportunityFields,
} from "@/lib/grants/opportunity-status";

const TODAY = "2026-12-22";

function openRow(overrides: OpportunityFields = {}): OpportunityFields {
  return {
    close_date: "2027-03-01",
    is_rolling: false,
    amount_max: 25000,
    source_url: "https://example.org/grant",
    eligibility_line: "Open to for-profit small businesses in Iowa.",
    checked_on: "2026-12-20",
    ...overrides,
  };
}

describe("public opportunity status", () => {
  it("marks a complete, current row as a verified open opportunity", () => {
    const audit = classifyPreviewOpportunity(openRow(), TODAY, "open");
    expect(audit).toEqual({ status: "open", verified: true, missing: [] });
  });

  it("never marks an unknown record or a row with missing facts as open", () => {
    const unknown = classifyPreviewOpportunity(openRow(), TODAY, "unknown");
    expect(unknown.status).toBe("unknown");
    expect(unknown.verified).toBe(false);
    expect(unknown.missing).toContain("confirmed status");

    for (const [field, label] of [
      ["close_date", "deadline"],
      ["amount_max", "award amount"],
      ["eligibility_line", "eligibility"],
      ["source_url", "official link"],
      ["checked_on", "checked date"],
    ] as const) {
      const row = openRow({
        [field]:
          field === "amount_max"
            ? 0
            : field === "eligibility_line"
              ? "Check the funder page."
              : null,
      });
      const audit = classifyPreviewOpportunity(row, TODAY, "open");
      expect(audit.status, field).toBe("unknown");
      expect(audit.verified, field).toBe(false);
      expect(audit.missing, field).toContain(label);
    }
  });

  it("separates closed deadlines from upcoming opening dates", () => {
    expect(
      classifyPreviewOpportunity(openRow({ close_date: "2026-12-01" }), TODAY, "open").status,
    ).toBe("closed");
    expect(
      classifyPreviewOpportunity(openRow({ close_date: null, is_rolling: true }), TODAY, "closed")
        .status,
    ).toBe("closed");
    expect(
      classifyPreviewOpportunity(
        openRow({ close_date: "2027-03-01", openDate: "2027-01-04" }),
        TODAY,
        "unknown",
      ).status,
    ).toBe("upcoming");
  });

  it("keeps a stated rolling deadline open when the other facts are verified", () => {
    const audit = classifyPreviewOpportunity(
      openRow({ close_date: null, is_rolling: true }),
      TODAY,
      "open",
    );
    expect(audit.status).toBe("open");
    expect(audit.verified).toBe(true);
  });

  it("only confirms a row with both the open status and the verified flag", () => {
    expect(
      isConfirmedOpenOpportunity({ opportunity_status: "open", opportunity_verified: true }),
    ).toBe(true);
    expect(
      isConfirmedOpenOpportunity({ opportunity_status: "open", opportunity_verified: false }),
    ).toBe(false);
    expect(
      isConfirmedOpenOpportunity({ opportunity_status: "unknown", opportunity_verified: false }),
    ).toBe(false);
  });
});
