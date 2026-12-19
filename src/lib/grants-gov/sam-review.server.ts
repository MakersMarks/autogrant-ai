import {
  SAM_CAGE_PATTERN,
  SAM_UEI_PATTERN,
  parseSamEntityResponse,
  samBackendReview,
  type SamBackendReview,
  type SamLookupResult,
} from "@/lib/grants/sam-registration";

/**
 * Read one entity record from SAM.gov. The server key never leaves the Worker.
 * A missing key reports "not_configured" so callers can skip the optional check.
 */
export async function fetchSamLookup(query: {
  uei?: string | undefined;
  cageCode?: string | undefined;
}): Promise<SamLookupResult> {
  const apiKey = process.env["SAM_GOV_API_KEY"]?.trim();
  if (!apiKey) return { status: "not_configured" };

  const url = new URL("https://api.sam.gov/entity-information/v3/entities");
  url.searchParams.set("api_key", apiKey);
  if (query.uei) url.searchParams.set("ueiSAM", query.uei.toUpperCase());
  if (!query.uei && query.cageCode) {
    url.searchParams.set("cageCode", query.cageCode.toUpperCase());
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return { status: "not_found" };
  if (response.status === 401 || response.status === 403) {
    throw new Error("SAM.gov rejected the server API key. Check its permissions and rate limit.");
  }
  if (!response.ok) {
    throw new Error(`SAM.gov status check failed (${response.status}). Try again later.`);
  }
  const payload: unknown = await response.json();
  return parseSamEntityResponse(payload, query);
}

/**
 * Backend-only review for a federal draft or submission. It returns null when
 * no valid identifier is saved or the lookup cannot run, so a missing key or a
 * network fault never blocks the applicant or invents a warning.
 */
export async function reviewFederalRegistration(input: {
  uei?: string | null | undefined;
  cageCode?: string | null | undefined;
  deadline?: string | null | undefined;
  legalName?: string | null | undefined;
  state?: string | null | undefined;
}): Promise<SamBackendReview | null> {
  const uei = input.uei?.trim().toUpperCase() ?? "";
  const cageCode = input.cageCode?.trim().toUpperCase() ?? "";
  if (!uei && !cageCode) return null;
  if (uei && !SAM_UEI_PATTERN.test(uei)) return null;
  if (!uei && cageCode && !SAM_CAGE_PATTERN.test(cageCode)) return null;

  let result: SamLookupResult;
  try {
    result = await fetchSamLookup({
      ...(uei ? { uei } : {}),
      ...(cageCode ? { cageCode } : {}),
    });
  } catch (error) {
    console.warn(
      `Federal registration review skipped: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
  if (result.status === "not_configured") return null;
  return samBackendReview(result, {
    ...(input.deadline ? { deadline: input.deadline } : {}),
    profile: {
      ...(input.legalName ? { legalName: input.legalName } : {}),
      ...(input.state ? { state: input.state } : {}),
    },
  });
}
