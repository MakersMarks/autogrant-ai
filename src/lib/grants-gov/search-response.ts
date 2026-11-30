type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type GrantsGovSearchResults = {
  hits: JsonRecord[];
  total: number;
};

/**
 * Grants.gov search2 returns results inside a `data` envelope:
 * `{ errorcode, msg, data: { hitCount, oppHits } }`.
 * Older responses place the same fields at the top level, so accept both
 * shapes instead of silently reporting zero results.
 */
export function parseGrantsGovSearchResponse(response: unknown): GrantsGovSearchResults {
  if (!isRecord(response)) {
    throw new Error("Grants.gov returned an invalid search response.");
  }

  const code = Number(response["errorcode"] ?? 0);
  if (Number.isFinite(code) && code !== 0) {
    const message =
      typeof response["msg"] === "string" && response["msg"].trim()
        ? `: ${response["msg"].trim()}`
        : ".";
    throw new Error(`Grants.gov search failed${message}`);
  }

  const payload = isRecord(response["data"]) ? response["data"] : response;
  const hits = (Array.isArray(payload["oppHits"]) ? payload["oppHits"] : []).filter(isRecord);
  const total = Number(payload["hitCount"] ?? 0) || 0;
  return { hits, total };
}
