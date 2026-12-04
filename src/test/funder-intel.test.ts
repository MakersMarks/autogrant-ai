import { afterEach, describe, expect, it, vi } from "vitest";
import {
  funderQueryVariants,
  funderUnavailableReason,
  parseFunderIntel,
  parseFunderPayload,
  pickBestFunderMatch,
} from "@/lib/grants/funder-intel";
import { fetchFunderIntelInBrowser } from "@/lib/grants/funder-intel.browser";

const fordDetail = {
  organization: {
    name: "Ford Foundation",
    ein: 131684331,
    city: "New York",
    state: "NY",
    subsection_code: 3,
    ntee_code: "T21",
  },
  filings_with_data: [
    {
      tax_prd: 202312,
      tax_prd_yr: 2023,
      formtype: 2,
      pdf_url: "https://projects.propublica.org/nonprofits/download-filing?path=old.pdf",
      totassetsend: 16_000_000_000,
      totfuncexpns: 900_000_000,
    },
    {
      tax_prd: 202412,
      tax_prd_yr: 2024,
      formtype: 2,
      pdf_url: "https://projects.propublica.org/nonprofits/download-filing?path=new.pdf",
      totassetsend: 17_484_692_219,
      totfuncexpns: 1_043_691_402,
    },
  ],
};

describe("parseFunderIntel", () => {
  it("summarizes the latest filing and keeps the newest year first", () => {
    const intel = parseFunderIntel(fordDetail);
    expect(intel).not.toBeNull();
    expect(intel?.name).toBe("Ford Foundation");
    expect(intel?.ein).toBe("131684331");
    expect(intel?.location).toBe("New York, NY");
    expect(intel?.latest?.year).toBe(2024);
    expect(intel?.latest?.assets).toBe(17_484_692_219);
    expect(intel?.latest?.expenses).toBe(1_043_691_402);
    expect(intel?.latest?.pdfUrl).toContain("new.pdf");
    expect(intel?.organizationType).toContain("990-PF");
    expect(intel?.filingsCount).toBe(2);
    expect(intel?.propublicaUrl).toBe(
      "https://projects.propublica.org/nonprofits/organizations/131684331",
    );
  });

  it("says a historical filing is not an open application", () => {
    const intel = parseFunderIntel(fordDetail);
    expect(intel?.note).toContain("historical");
    expect(intel?.note).toContain("recipients");
  });

  it("keeps a record with no indexed filing instead of inventing numbers", () => {
    const intel = parseFunderIntel({
      organization: {
        name: "Example Family Foundation",
        ein: "123456789",
        city: "Ames",
        state: "IA",
      },
      filings_with_data: [],
    });
    expect(intel?.latest).toBeNull();
    expect(intel?.filingsCount).toBe(0);
    expect(intel?.note).toContain("no financial filing");
  });

  it("rejects a payload without a usable organization", () => {
    expect(parseFunderIntel(null)).toBeNull();
    expect(parseFunderIntel({})).toBeNull();
    expect(parseFunderIntel({ organization: { name: "  " } })).toBeNull();
    expect(parseFunderIntel({ organization: { name: "No EIN Corp" } })).toBeNull();
  });

  it("ignores a filing URL that is not http(s)", () => {
    const intel = parseFunderIntel({
      organization: { name: "Odd Filing Trust", ein: "987654321" },
      filings_with_data: [{ tax_prd_yr: 2024, formtype: 2, pdf_url: "javascript:alert(1)" }],
    });
    expect(intel?.latest?.pdfUrl).toBeNull();
  });
});

describe("pickBestFunderMatch", () => {
  const search = {
    organizations: [
      { ein: 111111111, name: "Greater Iowa Community Foundation" },
      { ein: 222222222, name: "Iowa Community Foundation" },
      { ein: 333333333, name: "Community Foundation of Greater Des Moines" },
    ],
  };

  it("prefers an exact name over a longer organization containing it", () => {
    expect(pickBestFunderMatch(search, "Iowa Community Foundation")?.ein).toBe("222222222");
  });

  it("accepts a shorter query that names the organization", () => {
    expect(pickBestFunderMatch(search, "Community Foundation of Greater Des Moines")?.ein).toBe(
      "333333333",
    );
  });

  it("shrinks a long funder name until the search can find the organization", () => {
    const variants = funderQueryVariants("Community Foundation of Greater Des Moines");
    expect(variants[0]).toBe("Community Foundation of Greater Des Moines");
    expect(variants).toContain("Community Foundation Greater Des Moines");
    expect(variants).toContain("Community Foundation Greater");
    expect(variants.length).toBeLessThanOrEqual(4);
    expect(funderQueryVariants("Iowa Community Foundation")).toContain("Iowa Community");
  });

  it("drops a leading article, which the filing search does not match", () => {
    expect(funderQueryVariants("The Awesome Foundation")).toContain("Awesome Foundation");
    expect(funderQueryVariants("The Awesome Foundation")[0]).toBe("The Awesome Foundation");
  });

  it("reports the provider status so a block is not mistaken for busy", () => {
    expect(funderUnavailableReason(new Error("ProPublica answered 403"))).toContain("403");
    expect(funderUnavailableReason(new Error("Timeout"))).not.toContain("answered");
  });

  it("reads the same payload directly or through the reader relay's envelope", () => {
    const direct = JSON.stringify(fordDetail);
    expect(parseFunderPayload(direct)).toEqual(fordDetail);
    const relayed = `Title: \n\nURL Source: https://projects.propublica.org/nonprofits/api/v2/organizations/131684331.json\n\nMarkdown Content:\n${direct}\n`;
    expect(parseFunderPayload(relayed)).toEqual(fordDetail);
    expect(() => parseFunderPayload("Title: \n\nMarkdown Content:\nrate limited")).toThrow();
  });

  it("returns nothing when no organization resembles the funder", () => {
    expect(pickBestFunderMatch(search, "Acme Industrial Supply LLC")).toBeNull();
    expect(pickBestFunderMatch({ organizations: [] }, "Anything")).toBeNull();
    expect(pickBestFunderMatch(null, "Anything")).toBeNull();
  });
});

describe("fetchFunderIntelInBrowser", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the relayed search and detail into the same summary", async () => {
    const envelope = (payload: unknown) =>
      `Title: \n\nURL Source: https://projects.propublica.org/x\n\nMarkdown Content:\n${JSON.stringify(payload)}`;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.includes("search.json")
          ? envelope({ organizations: [{ ein: 131684331, name: "Ford Foundation" }] })
          : envelope(fordDetail);
        return new Response(body, { status: 200 });
      }),
    );

    const result = await fetchFunderIntelInBrowser("Ford Foundation");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.intel.ein).toBe("131684331");
    expect(result.intel.latest?.year).toBe(2024);
  });

  it("says the source refused when the relay does too", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("blocked", { status: 403 })),
    );
    const result = await fetchFunderIntelInBrowser("Cedar Valley Widget Fund");
    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") expect(result.reason).toContain("403");
  });
});
