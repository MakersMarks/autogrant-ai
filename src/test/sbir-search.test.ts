import { describe, expect, it, vi } from "vitest";
import { fetchSbirSolicitations } from "@/lib/grants-gov/sbir-search.server";

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const input = { keyword: "mining", openOnly: true, includeFederal: true };

const topicHtml =
  '<h3 class="margin-top-2 line-height-sans-5"><a href="/topics/13073">Cloud analytics</a></h3>' +
  '<p><span class="bg-green">Open</span> <b>Close Date:</b> January 6, 2027</p>';

describe("SBIR.gov Topics/API fallback", () => {
  it("reports the index outage and the API maintenance response, not an empty result", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(
        new Response(
          "<html><body>Index not found, pardon our dust while we regenerate this data.</body></html>",
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 403 }));

    await expect(fetchSbirSolicitations(input, fetchMock)).rejects.toThrow(
      /topic search index is temporarily unavailable[\s\S]*HTTP 403[\s\S]*not a no-results response/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toContain("https://www.sbir.gov/topics?status=Open");
    expect(urls[1]).toContain("https://api.www.sbir.gov/public/api/solicitations");
  });

  it("returns parsed Topics rows without calling the API when the page is healthy", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(new Response(topicHtml, { status: 200 }));

    const result = await fetchSbirSolicitations(input, fetchMock);

    expect(result.solicitations).toHaveLength(1);
    expect(result.solicitations[0]).toMatchObject({
      topicId: "13073",
      title: "Cloud analytics",
      status: "Open",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the API for an unexpected page and applies the DOW-to-DOD agency filter", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(new Response("<p>Maintenance</p>", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { solicitation_title: "Navy topic", agency: "DOD", program: "SBIR" },
            { solicitation_title: "Science topic", agency: "NSF", program: "SBIR" },
          ]),
          { status: 200 },
        ),
      );

    const result = await fetchSbirSolicitations({ ...input, agency: "DOW" }, fetchMock);

    expect(result.solicitations.map((item) => item.title)).toEqual(["Navy topic"]);
    expect(fetchMock.mock.calls.map(([url]) => String(url))[1]).toContain("agency=DOW");
  });

  it("does not treat an unparseable topic shell as an empty result", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(
        new Response(
          '<h3 class="margin-top-2 line-height-sans-5"><a href="/not-a-topic">Broken</a></h3>',
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 403 }));

    await expect(fetchSbirSolicitations(input, fetchMock)).rejects.toThrow(
      /unexpected Topics page[\s\S]*HTTP 403/,
    );
  });

  it("returns an empty result for an explicit no-results page without calling the API", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(new Response("<p>No matching topics found.</p>", { status: 200 }));

    await expect(fetchSbirSolicitations(input, fetchMock)).resolves.toEqual({ solicitations: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does no network work when federal results are excluded", async () => {
    const fetchMock = vi.fn<FetchLike>();

    await expect(
      fetchSbirSolicitations({ ...input, includeFederal: false }, fetchMock),
    ).resolves.toEqual({ solicitations: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
