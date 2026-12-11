import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dataDawnGrantsUrl,
  dataDawnReturnsUrl,
  freeGrantAccessReason,
  lookupFreeFunderHistory,
  matchDataDawnOrganization,
  normalizeOrganizationName,
  parseDataDawnGrants,
  parseDataDawnOrganizations,
} from "@/lib/grants/funder-990";

const returnsColumns = [
  "object_id",
  "ein",
  "org_name",
  "state",
  "tax_year",
  "tax_period_end",
  "return_type",
];

const returnsRows = [
  ["a", "382638239", "THE MURDOCK FOUNDATION", "TX", 2024, "2024-11-30", "990PF"],
  ["b", "382638239", "THE MURDOCK FOUNDATION", "TX", 2023, "2023-11-30", "990PF"],
  ["c", "271792148", "CORTEZ A MURDOCK FOUNDATION", "CA", 2025, "2025-06-30", "990PF"],
  ["d", "123456789", "MURDOCK FOUNDATION OF OHIO", "OH", 2024, "2024-12-31", "990PF"],
  ["e", "999999999", "MURDOCK FOUNDATION", "OH", 2024, "2024-12-31", "990"],
];

const returnsPayload = {
  columns: returnsColumns,
  rows: returnsRows,
  filtered_table_rows_count: 5,
};

const grantColumns = [
  "id",
  "object_id",
  "ein",
  "grant_type",
  "recipient_name",
  "recipient_city",
  "recipient_state",
  "recipient_country",
  "recipient_zip",
  "relationship",
  "foundation_status",
  "purpose",
  "amount",
  "grant_date",
  "expended_amount",
  "tax_year",
  "repeats_earlier_line",
];

const grantRows = [
  [
    1,
    "a",
    "382638239",
    "paid",
    "Hillsdale College",
    "Hillsdale",
    "MI",
    null,
    "49242",
    null,
    "PC",
    "General operating support",
    30000,
    null,
    null,
    2024,
    0,
  ],
  [
    2,
    "a",
    "382638239",
    "paid",
    "Hudson Museum",
    "Hudson",
    "MI",
    null,
    "49247",
    null,
    "PC",
    "General operating support",
    10000,
    null,
    null,
    2024,
    0,
  ],
  [
    3,
    "a",
    "382638239",
    "paid",
    "Hillsdale College",
    "Hillsdale",
    "MI",
    null,
    "49242",
    null,
    "PC",
    "General operating support",
    30000,
    null,
    null,
    2024,
    0,
  ],
  [
    4,
    "b",
    "382638239",
    "future",
    "Future Partner",
    "Detroit",
    "MI",
    null,
    "48201",
    null,
    "PC",
    "Future work",
    5000,
    null,
    null,
    2025,
    0,
  ],
  [
    5,
    "c",
    "382638239",
    "paid",
    "",
    "Lansing",
    "MI",
    null,
    "48901",
    null,
    "PC",
    "No recipient",
    2000,
    null,
    null,
    2024,
    0,
  ],
  [
    6,
    "d",
    "382638239",
    "paid",
    "Earlier Partner",
    "Jackson",
    "MI",
    null,
    "49201",
    null,
    "PC",
    "Earlier support",
    25000,
    null,
    null,
    2023,
    0,
  ],
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("free IRS 990-PF funder history", () => {
  it("normalizes a leading article, punctuation and a legal suffix", () => {
    expect(normalizeOrganizationName("The Murdock Foundation, Inc.")).toBe("murdock foundation");
  });

  it("matches only an exact 990-PF organization name", () => {
    const match = matchDataDawnOrganization(returnsPayload, "The Murdock Foundation");
    expect("organization" in match! && match.organization.ein).toBe("382638239");
    expect(matchDataDawnOrganization(returnsPayload, "Murdock")).toBeNull();
    // A 990 filer with the exact name is not a 990-PF grant list.
    const publicCharity = {
      columns: returnsColumns,
      rows: [["z", "999999999", "THE MURDOCK FOUNDATION", "OH", 2024, "2024-12-31", "990"]],
    };
    expect(matchDataDawnOrganization(publicCharity, "The Murdock Foundation")).toBeNull();
  });

  it("rejects a short EIN instead of padding it into another organization", () => {
    const short = {
      columns: returnsColumns,
      rows: [["x", "1", "SHORT NAME FOUNDATION", "IA", 2024, "2024-12-31", "990PF"]],
    };
    expect(parseDataDawnOrganizations(short)).toEqual([]);
  });

  it("stops when more than one organization has the exact name", () => {
    const duplicate = {
      columns: returnsColumns,
      rows: [
        ["a", "111111111", "SAME NAME FOUNDATION", "IA", 2024, "2024-12-31", "990PF"],
        ["b", "222222222", "SAME NAME FOUNDATION", "IL", 2024, "2024-12-31", "990PF"],
      ],
    };
    expect(matchDataDawnOrganization(duplicate, "Same Name Foundation")).toEqual({
      ambiguous: true,
    });
  });

  it("keeps paid rows with a recipient and removes duplicates", () => {
    const parsed = parseDataDawnGrants(
      {
        columns: grantColumns,
        rows: grantRows,
        filtered_table_rows_count: 6,
      },
      "382638239",
    );

    expect(parsed?.grants.map((grant) => grant.recipient)).toEqual([
      "Hillsdale College",
      "Hudson Museum",
      "Earlier Partner",
    ]);
    expect(parsed?.grants[0]).toMatchObject({
      amountUsd: 30000,
      year: "2024",
      recipientLocation: "Hillsdale, MI",
    });
    expect(parsed?.grants.some((grant) => grant.recipient === "Future Partner")).toBe(false);
  });

  it("rejects a payload without the Datasette columns or rows", () => {
    expect(parseDataDawnGrants({})).toBeNull();
    expect(parseDataDawnGrants({ columns: [], rows: "no" })).toBeNull();
  });

  it("drops a row with no paid type or a different EIN", () => {
    const row = grantRows[0]!;
    const noType = [...row];
    noType[3] = null;
    const otherEin = [...row];
    otherEin[2] = "111111111";
    otherEin[4] = "Other Funder Recipient";
    const parsed = parseDataDawnGrants(
      { columns: grantColumns, rows: [noType, otherEin] },
      "382638239",
    );
    expect(parsed?.grants).toEqual([]);
  });

  it("says when the exact name files a form other than 990-PF", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        columns: returnsColumns,
        rows: [returnsRows[4]],
        filtered_table_rows_count: 1,
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await lookupFreeFunderHistory({ funderName: "The Murdock Foundation" });

    expect(result).toMatchObject({ status: "none", source: "irs_990pf" });
    expect(result.status === "none" ? result.reason : "").toContain("different IRS form");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("builds a keyless exact-name search and a paid-grant query", () => {
    expect(
      new URL(dataDawnReturnsUrl("The Murdock Foundation, Inc.")).searchParams.get(
        "org_name__contains",
      ),
    ).toBe("Murdock Foundation");
    const url = new URL(dataDawnGrantsUrl("382638239"));
    expect(url.searchParams.get("ein")).toBe("382638239");
    expect(url.searchParams.get("grant_type")).toBe("paid");
    expect(url.searchParams.get("_size")).toBe("100");
  });

  it("names a busy free service instead of a generic failure", () => {
    expect(freeGrantAccessReason(new Error("service answered 429"))).toContain("busy");
    expect(freeGrantAccessReason(new Error("network down"))).toContain("unavailable");
  });

  it("returns the matched free filing without a Candid key", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => returnsPayload,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          columns: grantColumns,
          rows: grantRows,
          filtered_table_rows_count: 4,
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const result = await lookupFreeFunderHistory({ funderName: "The Murdock Foundation" });

    expect(result).toMatchObject({
      status: "ok",
      source: "irs_990pf",
      funderName: "THE MURDOCK FOUNDATION",
      totalMatched: 3,
    });
    if (result.status === "ok") {
      expect(result.grants[0]?.recipient).toBe("Hillsdale College");
      expect(result.grants[0]?.funder).toBe("THE MURDOCK FOUNDATION");
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
