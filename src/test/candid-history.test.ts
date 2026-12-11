import { describe, expect, it } from "vitest";

import { candidTransactionsUrl, parseCandidTransactions } from "@/lib/grants/candid-history";

const payload = {
  data: {
    total_hits: 3,
    rows: [
      {
        funder_name: "Example Foundation",
        recip_name: "Cedar Food Hub",
        amount_usd: 25_000,
        year_issued: "2023",
        grant_description: "Food access and small business growth",
      },
      {
        funder_name: "The Example Foundation",
        recip_name: "Iowa Makers LLC",
        amount_usd: "50000",
        year_issued: "2024",
        grant_description: "Equipment for a maker space",
      },
      {
        funder_name: "Other Fund",
        recip_name: "Example Foundation",
        amount_usd: 100_000,
        year_issued: "2024",
        grant_description: "A different funder's grant",
      },
    ],
  },
};

describe("Candid grant history", () => {
  it("keeps the funder's rows and drops a row that matched another field", () => {
    const parsed = parseCandidTransactions(payload, "Example Foundation");

    expect(parsed?.totalMatched).toBe(2);
    expect(parsed?.grants.map((grant) => grant.recipient)).toEqual([
      "Iowa Makers LLC",
      "Cedar Food Hub",
    ]);
    expect(parsed?.grants[0]?.amountUsd).toBe(50_000);
  });

  it("matches a legal suffix the same way the free source does", () => {
    const parsed = parseCandidTransactions(
      {
        data: {
          rows: [
            {
              funder_name: "Example Foundation, Inc.",
              recip_name: "Cedar Food Hub",
              amount_usd: 10_000,
              year_issued: "2024",
              grant_description: "Operating support",
            },
          ],
        },
      },
      "The Example Foundation",
    );

    expect(parsed?.totalMatched).toBe(1);
  });

  it("does not invent an amount when Candid does not state one", () => {
    const parsed = parseCandidTransactions(
      {
        data: {
          rows: [
            {
              funder_name: "Example Foundation",
              recip_name: "Cedar Food Hub",
              year_issued: "2024",
              grant_description: "Operating support",
            },
          ],
        },
      },
      "Example Foundation",
    );

    expect(parsed?.grants[0]?.amountUsd).toBeNull();
  });

  it("returns no rows for a different exact funder", () => {
    expect(parseCandidTransactions(payload, "Another Foundation")?.grants).toEqual([]);
  });

  it("rejects a payload without the Candid row list", () => {
    expect(parseCandidTransactions({}, "Example Foundation")).toBeNull();
    expect(parseCandidTransactions({ data: { rows: "no" } }, "Example Foundation")).toBeNull();
  });

  it("encodes the funder and turns government grantmakers off", () => {
    const url = candidTransactionsUrl("Example Foundation & Trust");
    expect(url).toContain("query=Example+Foundation+%26+Trust");
    expect(url).toContain("include_gov=no");
    expect(url.startsWith("https://api.candid.org/grants/v1/transactions?")).toBe(true);
  });
});
