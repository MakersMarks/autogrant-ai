import { describe, expect, it } from "vitest";
// @ts-expect-error - the crawler normalizer is plain ESM with no type declarations.
import { normalizeGrantRecord, parseIowaGrantRow } from "../../scripts/iowa-grant-normalizer.mjs";

describe("Iowa crawler normalizer", () => {
  it("reads the opportunity title and agency, not the status or category columns", () => {
    const row = parseIowaGrantRow({
      headers: [
        "ID",
        "Status",
        "Categorical Area",
        "Agency",
        "Program Area",
        "Title",
        "Posted Date",
        "Final-Application Due Date",
      ],
      cells: [
        "228079",
        "Posted",
        "Community Development",
        "Economic Development Authority",
        "Downtown Resource Center",
        "Community Catalyst Building Remediation",
        "Oct 20, 2026 10:37 AM",
        "Apr 14, 2027 4:30 PM",
      ],
      href: "/viewStorefrontOpportunity.do?OIDString=1505139540371%7COpportunity",
      linkText: "Community Catalyst Building Remediation",
    });

    expect(row?.title).toBe("Community Catalyst Building Remediation");
    expect(row?.agency).toBe("Economic Development Authority");
    expect(row?.deadline).toBe("Apr 14, 2027 4:30 PM");
  });

  it("stores open and close dates as ISO timestamps or null, never page text", () => {
    const now = new Date("2026-11-26T00:00:00.000Z");
    const base = { id: "sample", title: "Sample Grant" };

    // The nightly sync upserts into timestamptz columns; a page cell reading
    // "Not Applicable" used to fail the whole Iowa batch.
    expect(
      normalizeGrantRecord(
        { ...base, deadline: "Not Applicable", close_date: "Not Applicable" },
        { now },
      ).close_date,
    ).toBeNull();
    expect(
      normalizeGrantRecord({ ...base, open_date: "Check Current Cycle" }, { now }).open_date,
    ).toBeNull();
    expect(normalizeGrantRecord({ ...base, close_date: null }, { now }).close_date).toBeNull();

    // Compare instants: page text is read in the machine's timezone, so the
    // stored ISO string differs by host while the moment stays the same.
    const stored = normalizeGrantRecord(
      { ...base, deadline: "Apr 14, 2027 4:30 PM", close_date: "Apr 14, 2027 4:30 PM" },
      { now },
    ).close_date;
    expect(typeof stored).toBe("string");
    expect(new Date(stored).getTime()).toBe(new Date("Apr 14, 2027 4:30 PM").getTime());
  });
});
