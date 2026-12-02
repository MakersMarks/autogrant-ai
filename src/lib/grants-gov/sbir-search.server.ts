import {
  isSbirTopicsIndexDown,
  isSbirTopicsNoResults,
  parseSbirSolicitations,
  parseSbirTopicsHtml,
  type SbirSolicitation,
} from "./sbir";

export type SbirSearchInput = {
  keyword: string;
  agency?: string | undefined;
  openOnly: boolean;
  includeFederal: boolean;
};

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * SBIR.gov's public JSON API has been in maintenance since late 2026 and
 * answers 403. Its official Topics page is server-rendered and lists the same
 * open solicitations, so read that page first and keep the API as a fallback
 * for when maintenance ends.
 */
export async function fetchSbirSolicitations(
  data: SbirSearchInput,
  fetchImpl: FetchLike = fetch,
): Promise<{ solicitations: SbirSolicitation[] }> {
  if (!data.includeFederal) {
    return { solicitations: [] };
  }

  const byAgency = (solicitations: SbirSolicitation[]) => {
    if (!data.agency) return solicitations;
    const wanted = data.agency === "DOW" ? "DOD" : data.agency;
    return solicitations.filter((item) => !item.agency || item.agency.toUpperCase() === wanted);
  };

  const topicsUrl = new URL("https://www.sbir.gov/topics");
  if (data.openOnly) topicsUrl.searchParams.set("status", "Open");
  if (data.keyword) topicsUrl.searchParams.set("keywords", data.keyword.slice(0, 50));

  let pageError = "";
  try {
    const page = await fetchImpl(topicsUrl, {
      headers: {
        accept: "text/html",
        "user-agent": "AutoGrant/1.0 (+https://github.com/MakersMarks/autogrant-ai)",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (page.ok) {
      const html = await page.text();
      if (isSbirTopicsIndexDown(html)) {
        pageError = "SBIR.gov is reachable, but its topic search index is temporarily unavailable.";
      } else {
        // Parse before accepting an empty list: a shell with no topics can be a
        // markup change, not a genuine no-results search.
        const parsed = html.includes('<h3 class="margin-top-2 line-height-sans-5">')
          ? parseSbirTopicsHtml(html)
          : [];
        if (parsed.length > 0) return { solicitations: byAgency(parsed) };
        if (isSbirTopicsNoResults(html)) return { solicitations: [] };
        pageError = "SBIR.gov returned an unexpected Topics page.";
      }
    } else {
      pageError = `SBIR.gov's Topics page returned HTTP ${page.status}.`;
    }
  } catch (error) {
    pageError =
      error instanceof Error && error.name === "TimeoutError"
        ? "SBIR.gov took too long to respond."
        : "Could not connect to SBIR.gov.";
  }

  const url = new URL("https://api.www.sbir.gov/public/api/solicitations");
  url.searchParams.set("rows", "25");
  if (data.keyword) url.searchParams.set("keyword", data.keyword);
  if (data.agency) url.searchParams.set("agency", data.agency);
  if (data.openOnly) url.searchParams.set("open", "1");

  let response: Response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new Error(
      `${pageError} The public SBIR.gov API is also unreachable. Use the official Topics search.`,
    );
  }
  if (!response.ok) {
    if (response.status === 403 || response.status === 503) {
      throw new Error(
        `${pageError} The public SBIR.gov API is in maintenance (HTTP ${response.status}). This is not a no-results response; use the official Topics search.`,
      );
    }
    throw new Error(`${pageError} SBIR.gov solicitation search failed (${response.status}).`);
  }
  return { solicitations: byAgency(parseSbirSolicitations(await response.json())) };
}
