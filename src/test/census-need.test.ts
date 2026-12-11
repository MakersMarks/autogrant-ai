import { describe, expect, it, vi } from "vitest";
import { lookupCensusNeed } from "@/lib/grants/census-need";

const COUNTY_FILE = [
  "IA,19,113,Linn County,H1",
  "IA,19,195,Worth County,H1",
  "IL,17,031,Cook County,H1",
].join("\n");

const STATE_GEO = "04000US19";
const LINN_GEO = "05000US19113";
const WORTH_GEO = "05000US19195";

function acsPayload(
  options: {
    county?: { geoId: string; universe: number; count: number; income: number; name: string };
    releaseName?: string;
    releaseYears?: string;
    stateIncome?: number;
  } = {},
) {
  const data: Record<string, unknown> = {
    [STATE_GEO]: {
      B17001: { estimate: { B17001001: 3_143_299, B17001002: 356_404 } },
      B19013: { estimate: { B19013001: options.stateIncome ?? 75_501 } },
    },
  };
  const geography: Record<string, unknown> = { [STATE_GEO]: { name: "Iowa" } };
  if (options.county) {
    data[options.county.geoId] = {
      B17001: {
        estimate: {
          B17001001: options.county.universe,
          B17001002: options.county.count,
        },
      },
      B19013: { estimate: { B19013001: options.county.income } },
    };
    geography[options.county.geoId] = { name: options.county.name };
  }
  return {
    data,
    geography,
    release: {
      name: options.releaseName ?? "ACS 2024 1-year",
      years: options.releaseYears ?? "2024",
    },
  };
}

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  } as Response;
}

function fetchMock(
  acs: () => Response,
  countyList: () => Response = () => response(200, COUNTY_FILE),
) {
  return vi.fn(async (url: string | URL | Request) => {
    const href = String(url);
    if (href.includes("national_county.txt")) return countyList();
    if (href.includes("api.censusreporter.org")) return acs();
    return response(404, {});
  });
}

const linn = {
  geoId: LINN_GEO,
  universe: 226_923,
  count: 20_968,
  income: 74_709,
  name: "Linn County, IA",
};

describe("Census local need lookup", () => {
  it("matches Linn County, Iowa and returns county and state figures", async () => {
    const fetchImpl = fetchMock(() => response(200, acsPayload({ county: linn })));
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Linn County",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.countyMatched).toBe(true);
    expect(result.place).toBe("Linn County, IA");
    expect(result.povertyRate).toBe(9.2);
    expect(result.povertyCount).toBe(20_968);
    expect(result.povertyUniverse).toBe(226_923);
    expect(result.medianHouseholdIncome).toBe(74_709);
    expect(result.statePovertyRate).toBe(11.3);
    expect(result.stateMedianHouseholdIncome).toBe(75_501);
    expect(result.releaseName).toBe("ACS 2024 1-year");
    expect(result.releaseYears).toBe("2024");
    expect(result.checkedOn).toBe("2026-12-11");

    const url = String(fetchImpl.mock.calls.at(-1)?.[0]);
    expect(url).toContain(LINN_GEO);
    expect(url).toContain(STATE_GEO);
  });

  it("reports the 5-year release for a small county", async () => {
    const fetchImpl = fetchMock(() =>
      response(
        200,
        acsPayload({
          county: {
            geoId: WORTH_GEO,
            universe: 7_260,
            count: 593,
            income: 78_008,
            name: "Worth County, IA",
          },
          releaseName: "ACS 2024 5-year",
          releaseYears: "2020-2024",
        }),
      ),
    );
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Worth",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.countyMatched).toBe(true);
    expect(result.releaseName).toBe("ACS 2024 5-year");
    expect(result.releaseYears).toBe("2020-2024");
    expect(result.povertyRate).toBe(8.2);
  });

  it("falls back to the state when the county name has no match", async () => {
    const fetchImpl = fetchMock(() =>
      response(
        200,
        acsPayload({
          county: { ...linn, name: "Cook County, IL" },
        }),
      ),
    );
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Example County",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.countyMatched).toBe(false);
    expect(result.place).toBe("Iowa");
    expect(result.povertyRate).toBe(11.3);
    expect(result.medianHouseholdIncome).toBe(75_501);

    const url = String(fetchImpl.mock.calls.at(-1)?.[0]);
    expect(url).not.toContain("05000US");
  });

  it("returns none instead of a negative income", async () => {
    const fetchImpl = fetchMock(() =>
      response(
        200,
        acsPayload({
          county: { ...linn, income: -666_666_666 },
        }),
      ),
    );
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Linn",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("none");
    if (result.status === "ok") {
      expect(result.medianHouseholdIncome).toBeGreaterThan(0);
    }
    expect(JSON.stringify(result)).not.toContain("-666666666");
  });

  it("returns none for an unknown state", async () => {
    const fetchImpl = fetchMock(() => response(200, acsPayload()));
    const result = await lookupCensusNeed({
      state: "ZZ",
      county: "Linn",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("none");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns unavailable when the Census service answers with an error", async () => {
    const fetchImpl = fetchMock(() => response(503, {}));
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Linn",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("unavailable");
  });

  it("returns unavailable when the Census service returns a body it cannot read", async () => {
    const fetchImpl = fetchMock(
      () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new Error("not json");
          },
        }) as unknown as Response,
    );
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Linn",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("unavailable");
  });

  it("still reads the state when the county list cannot be loaded", async () => {
    const fetchImpl = fetchMock(
      () => response(200, acsPayload()),
      () => response(500, {}),
    );
    const result = await lookupCensusNeed({
      state: "IA",
      county: "Linn",
      fetchImpl,
      today: "2026-12-11",
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.countyMatched).toBe(false);
    expect(result.place).toBe("Iowa");
    expect(result.statePovertyRate).toBe(11.3);
  });
});
