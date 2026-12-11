/**
 * Real local need figures from the U.S. Census ACS.
 *
 * The Census data API now requires a key, so this reads the same ACS tables
 * through Census Reporter's keyless API. County names are resolved through the
 * Census Bureau's official county FIPS file. A missing figure is reported as
 * missing; it is never filled with a guess.
 */

const COUNTY_LIST_URL =
  "https://www2.census.gov/geo/docs/reference/codes/files/national_county.txt";
const ACS_URL = "https://api.censusreporter.org/1.0/data/show/latest";
const TIMEOUT_MS = 12_000;
const CACHE_MS = 30 * 24 * 60 * 60 * 1000;
/** Census Reporter refuses a request with no user agent. */
const REQUEST_HEADERS = {
  accept: "application/json",
  "user-agent": "AutoGrant/1.0 (grant application preparation)",
};

const STATE_FIPS: Record<string, string> = {
  AL: "01",
  AK: "02",
  AZ: "04",
  AR: "05",
  CA: "06",
  CO: "08",
  CT: "09",
  DE: "10",
  DC: "11",
  FL: "12",
  GA: "13",
  HI: "15",
  ID: "16",
  IL: "17",
  IN: "18",
  IA: "19",
  KS: "20",
  KY: "21",
  LA: "22",
  ME: "23",
  MD: "24",
  MA: "25",
  MI: "26",
  MN: "27",
  MS: "28",
  MO: "29",
  MT: "30",
  NE: "31",
  NV: "32",
  NH: "33",
  NJ: "34",
  NM: "35",
  NY: "36",
  NC: "37",
  ND: "38",
  OH: "39",
  OK: "40",
  OR: "41",
  PA: "42",
  RI: "44",
  SC: "45",
  SD: "46",
  TN: "47",
  TX: "48",
  UT: "49",
  VT: "50",
  VA: "51",
  WA: "53",
  WV: "54",
  WI: "55",
  WY: "56",
  AS: "60",
  GU: "66",
  MP: "69",
  PR: "72",
  VI: "78",
};

export type CensusNeedResult =
  | {
      status: "ok";
      /** County name when the county matched, otherwise the state name. */
      place: string;
      countyMatched: boolean;
      releaseName: string;
      releaseYears: string;
      povertyRate: number;
      povertyCount: number;
      povertyUniverse: number;
      medianHouseholdIncome: number;
      statePovertyRate: number | null;
      stateMedianHouseholdIncome: number | null;
      sourceUrl: string;
      checkedOn: string;
    }
  | { status: "none"; reason: string }
  | { status: "unavailable"; reason: string };

type CountyRow = {
  state: string;
  stateFips: string;
  countyFips: string;
  name: string;
  key: string;
};

/** A cache per fetch implementation keeps production fast and tests isolated. */
const countyCache = new WeakMap<typeof fetch, { at: number; rows: CountyRow[] }>();

function normalizeCounty(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/\b(?:county|parish|borough|census area|municipio|city and borough)\b/gu, " ")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function parseCountyList(text: string): CountyRow[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [state, stateFips, countyFips, name] = line.split(",");
      if (!state || !stateFips || !countyFips || !name) return null;
      return {
        state: state.trim().toUpperCase(),
        stateFips: stateFips.trim(),
        countyFips: countyFips.trim().padStart(3, "0"),
        name: name.trim(),
        key: normalizeCounty(name),
      };
    })
    .filter((row): row is CountyRow => row !== null);
}

async function countyRows(fetchImpl: typeof fetch): Promise<CountyRow[] | null> {
  const cached = countyCache.get(fetchImpl);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.rows;
  try {
    const response = await fetchImpl(COUNTY_LIST_URL, {
      headers: { accept: "text/plain", "user-agent": REQUEST_HEADERS["user-agent"] },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const rows = parseCountyList(await response.text());
    if (!rows.length) return null;
    countyCache.set(fetchImpl, { at: Date.now(), rows });
    return rows;
  } catch {
    return null;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function estimate(
  payload: unknown,
  geoId: string,
  table: "B17001" | "B19013",
  column: string,
): number | null {
  const root = record(payload);
  const data = root ? record(root["data"]) : null;
  const geo = data ? record(data[geoId]) : null;
  const tableValue = geo ? record(geo[table]) : null;
  const estimates = tableValue ? record(tableValue["estimate"]) : null;
  const value = estimates ? estimates[column] : null;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function geoName(payload: unknown, geoId: string): string | null {
  const root = record(payload);
  const geography = root ? record(root["geography"]) : null;
  const entry = geography ? record(geography[geoId]) : null;
  const name = entry ? entry["name"] : null;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

function release(payload: unknown): { name: string; years: string } {
  const root = record(payload);
  const value = root ? record(root["release"]) : null;
  const name = value ? value["name"] : null;
  const years = value ? value["years"] : null;
  return {
    name: typeof name === "string" && name.trim() ? name.trim() : "ACS release not stated",
    years: typeof years === "string" && years.trim() ? years.trim() : "Year not stated",
  };
}

function positive(value: number | null): number | null {
  return value !== null && value > 0 ? value : null;
}

function nonNegative(value: number | null): number | null {
  return value !== null && value >= 0 ? value : null;
}

function rate(part: number | null, whole: number | null): number | null {
  const count = nonNegative(part);
  const universe = positive(whole);
  if (count === null || universe === null) return null;
  return Math.round((count / universe) * 1000) / 10;
}

/**
 * Read one state and, when the name matches, one county. The county name is
 * matched exactly after removing the legal suffix. A county that does not match
 * falls back to the state; it never becomes a similar county.
 */
export async function lookupCensusNeed(input: {
  state: string;
  county?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  today?: string | undefined;
}): Promise<CensusNeedResult> {
  const state = input.state.trim().toUpperCase();
  const stateFips = STATE_FIPS[state];
  if (!stateFips) {
    return { status: "none", reason: "AutoGrant does not recognize that state code." };
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const countyName = (input.county ?? "").trim();
  const rows = countyName ? await countyRows(fetchImpl) : null;
  const match =
    countyName && rows
      ? (rows.find((row) => row.state === state && row.key === normalizeCounty(countyName)) ?? null)
      : null;

  const stateGeoId = `04000US${stateFips}`;
  const countyGeoId = match ? `05000US${stateFips}${match.countyFips.padStart(3, "0")}` : null;
  const geoIds = countyGeoId ? `${countyGeoId},${stateGeoId}` : stateGeoId;

  let payload: unknown;
  try {
    const response = await fetchImpl(
      `${ACS_URL}?table_ids=B17001,B19013&geo_ids=${encodeURIComponent(geoIds)}`,
      { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (!response.ok) {
      return {
        status: "unavailable",
        reason: "The Census data service is not answering right now.",
      };
    }
    payload = await response.json();
  } catch {
    return {
      status: "unavailable",
      reason: "The Census data service returned a response AutoGrant could not read.",
    };
  }

  if (countyGeoId) {
    const countyUniverse = estimate(payload, countyGeoId, "B17001", "B17001001");
    const countyCount = estimate(payload, countyGeoId, "B17001", "B17001002");
    const countyIncome = estimate(payload, countyGeoId, "B19013", "B19013001");
    if (
      positive(countyUniverse) === null ||
      nonNegative(countyCount) === null ||
      positive(countyIncome) === null
    ) {
      return {
        status: "none",
        reason: "The Census data for this county does not state the figures AutoGrant needs.",
      };
    }
  }

  const useCounty = countyGeoId !== null;
  const geoId = countyGeoId ?? stateGeoId;
  const povertyUniverse = positive(estimate(payload, geoId, "B17001", "B17001001"));
  const povertyCount = nonNegative(estimate(payload, geoId, "B17001", "B17001002"));
  const medianHouseholdIncome = positive(estimate(payload, geoId, "B19013", "B19013001"));
  const povertyRate = rate(povertyCount, povertyUniverse);

  if (
    povertyUniverse === null ||
    povertyCount === null ||
    medianHouseholdIncome === null ||
    povertyRate === null
  ) {
    return {
      status: "none",
      reason: "The Census data for this place does not state the figures AutoGrant needs.",
    };
  }

  const stateUniverse = positive(estimate(payload, stateGeoId, "B17001", "B17001001"));
  const stateCount = nonNegative(estimate(payload, stateGeoId, "B17001", "B17001002"));
  const statePovertyRate = rate(stateCount, stateUniverse);
  const stateMedianHouseholdIncome = positive(estimate(payload, stateGeoId, "B19013", "B19013001"));
  const details = release(payload);
  const place =
    (useCounty ? (geoName(payload, geoId) ?? match?.name) : geoName(payload, stateGeoId)) ?? state;

  return {
    status: "ok",
    place,
    countyMatched: useCounty,
    releaseName: details.name,
    releaseYears: details.years,
    povertyRate,
    povertyCount,
    povertyUniverse,
    medianHouseholdIncome,
    statePovertyRate,
    stateMedianHouseholdIncome,
    sourceUrl: "https://data.census.gov/",
    checkedOn: input.today?.trim() || new Date().toISOString().slice(0, 10),
  };
}
