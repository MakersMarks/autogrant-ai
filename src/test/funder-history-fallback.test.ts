import { describe, expect, it, vi } from "vitest";

import type { FunderHistoryLookup } from "@/lib/grants/funder-history";
import { lookupFunderHistoryWithFallback } from "@/lib/grants/funder-history-lookup";

const input = {
  funderName: "Example Foundation",
  funderType: "private_foundation",
};

function freeResult(): FunderHistoryLookup {
  return {
    status: "ok",
    grants: [
      {
        funder: "Example Foundation",
        recipient: "Iowa Makers LLC",
        amountUsd: 50_000,
        year: "2024",
        purpose: "Equipment",
      },
    ],
    totalMatched: 1,
    checkedOn: "2026-12-11",
    source: "irs_990pf",
    funderName: "Example Foundation",
  };
}

function response(status: number, body: unknown = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("funder-history Candid fallback", () => {
  it.each([401, 403, 429, 500, 503])(
    "uses the free source when Candid answers %s",
    async (status) => {
      const freeLookup = vi.fn(async () => freeResult());
      const fetchImpl = vi.fn(async () => response(status)) as unknown as typeof fetch;

      const result = await lookupFunderHistoryWithFallback(input, {
        candidKey: "owner-key",
        fetchImpl,
        freeLookup,
      });

      expect(result).toEqual(freeResult());
      expect(freeLookup).toHaveBeenCalledWith(input);
    },
  );

  it("uses the free source after a network or timeout error", async () => {
    const freeLookup = vi.fn(async () => freeResult());
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;

    const result = await lookupFunderHistoryWithFallback(input, {
      candidKey: "owner-key",
      fetchImpl,
      freeLookup,
    });

    expect(result).toEqual(freeResult());
    expect(freeLookup).toHaveBeenCalledWith(input);
  });

  it("uses the free source when Candid has no matching rows", async () => {
    const freeLookup = vi.fn(async () => freeResult());
    const fetchImpl = vi.fn(async () =>
      response(200, { data: { rows: [] } }),
    ) as unknown as typeof fetch;

    const result = await lookupFunderHistoryWithFallback(input, {
      candidKey: "owner-key",
      fetchImpl,
      freeLookup,
    });

    expect(result).toEqual(freeResult());
    expect(freeLookup).toHaveBeenCalledWith(input);
  });

  it("does not call Candid without a key", async () => {
    const freeLookup = vi.fn(async () => freeResult());
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    const result = await lookupFunderHistoryWithFallback(input, {
      fetchImpl,
      freeLookup,
    });

    expect(result).toEqual(freeResult());
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(freeLookup).toHaveBeenCalledWith(input);
  });

  it("uses Candid when it returns this funder's rows", async () => {
    const freeLookup = vi.fn(async () => freeResult());
    const fetchImpl = vi.fn(async () =>
      response(200, {
        data: {
          rows: [
            {
              funder_name: "Example Foundation",
              recip_name: "Cedar Food Hub",
              amount_usd: 25_000,
              year_issued: "2025",
              grant_description: "Operating support",
            },
          ],
        },
      }),
    ) as unknown as typeof fetch;

    const result = await lookupFunderHistoryWithFallback(input, {
      candidKey: "owner-key",
      fetchImpl,
      freeLookup,
    });

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.source).toBe("candid");
      expect(result.grants[0]?.recipient).toBe("Cedar Food Hub");
      expect(result.totalMatched).toBe(1);
    }
    expect(freeLookup).not.toHaveBeenCalled();
  });

  it("explains a corporate program instead of searching for a 990-PF", async () => {
    const freeLookup = vi.fn(async () => freeResult());
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    const result = await lookupFunderHistoryWithFallback(
      { funderName: "Example Company", funderType: "corporate" },
      { candidKey: "owner-key", fetchImpl, freeLookup },
    );

    expect(result.status).toBe("not_applicable");
    if (result.status === "not_applicable") {
      expect(result.reason).toMatch(/corporate program/i);
      expect(result.reason).toMatch(/990-PF/);
      expect(result.reason).toMatch(/not a failed search/i);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(freeLookup).not.toHaveBeenCalled();
  });

  it("does not call either source for a government grant", async () => {
    const freeLookup = vi.fn(async () => freeResult());
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    const result = await lookupFunderHistoryWithFallback(
      { funderName: "Example Agency", funderType: "government" },
      { candidKey: "owner-key", fetchImpl, freeLookup },
    );

    expect(result.status).toBe("not_applicable");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(freeLookup).not.toHaveBeenCalled();
  });
});
