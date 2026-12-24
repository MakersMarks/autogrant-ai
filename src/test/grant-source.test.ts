import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertPublicHttpsUrl,
  discoverGrantDocumentLinks,
  grantsGovAttachmentUrl,
  readableGrantDocumentUrl,
  grantsGovOpportunityIdFromUrl,
  parseGrantsGovOpportunity,
  readGrantDocumentFromUrl,
} from "@/lib/ai/grant-source.server";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("assertPublicHttpsUrl", () => {
  it("accepts public HTTPS URLs", () => {
    expect(assertPublicHttpsUrl("https://example.gov/grants/2026").hostname).toBe("example.gov");
  });

  it("rejects insecure, credentialed, and private destinations", () => {
    for (const value of [
      "http://example.gov/grants",
      "https://user:pass@example.gov/grants",
      "https://localhost/grants",
      "https://127.0.0.1/grants",
      "https://192.168.1.10/grants",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.4/grants",
      "https://0.0.0.0/grants",
      "https://[fd00::1]/grants",
      "https://[fe80::1]/grants",
      "https://[::]/grants",
      "https://[::1]/grants",
      "https://[::ffff:127.0.0.1]/grants",
      "https://[::ffff:169.254.169.254]/grants",
    ]) {
      expect(() => assertPublicHttpsUrl(value)).toThrow();
    }
  });

  it("does not mistake real .gov hosts that start with fc or fd for IPv6", () => {
    for (const value of ["https://fda.gov/grants", "https://fcc.gov/grants", "https://fdic.gov/"]) {
      expect(assertPublicHttpsUrl(value).hostname).toBe(new URL(value).hostname);
    }
  });
});

describe("readGrantDocumentFromUrl redirects", () => {
  it("follows a relative redirect using manual redirect handling", async () => {
    const calls: Array<{ url: string; redirect: RequestRedirect | undefined }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, redirect: init?.redirect });
      if (url === "https://example.gov/start") {
        return new Response(null, {
          status: 302,
          headers: { location: "/final" },
        });
      }
      if (url === "https://example.gov/final") {
        return new Response(
          "<html><body><h1>Final notice</h1><p>Applications close March 1, 2027.</p></body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      return new Response("unexpected URL", { status: 500 });
    });
    vi.stubGlobal("fetch", mockFetch);

    const result = await readGrantDocumentFromUrl("https://example.gov/start");

    expect(result.documents[0]?.url).toBe("https://example.gov/final");
    expect(result.text).toContain("Final notice");
    expect(result.text).toContain("March 1, 2027");
    expect(calls.every((call) => call.redirect === "manual")).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("reads a bot-check page through the public translation mirror and unwraps its links", async () => {
    const requested: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requested.push(url);
        if (url === "https://example.gov/jcf/") {
          return new Response(null, {
            status: 302,
            headers: { location: "http://validate.perfdrive.com/?token=abc" },
          });
        }
        if (url.startsWith("https://example-gov.translate.goog/jcf/")) {
          return new Response(
            '<html><head><base href="https://example.gov/jcf/"><title>Job Creation Fund</title></head><body><a href="https://example-gov.translate.goog/jcf/application-checklist.pdf?_x_tr_sl=auto&amp;_x_tr_tl=en&amp;_x_tr_hl=en">Application checklist</a><p>Invest at least $500,000 and create at least 10 new jobs.</p></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/jcf/");

    expect(result.documents[0]?.url).toBe("https://example.gov/jcf/");
    expect(result.text).toContain("Invest at least $500,000");
    expect(requested).toContain(
      "https://example-gov.translate.goog/jcf/?_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en",
    );
    expect(requested).toContain("https://example.gov/jcf/application-checklist.pdf");
    expect(requested.every((url) => !url.includes("translate.goog/jcf/application"))).toBe(true);
  });

  it("rejects a redirect to a private address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(null, { status: 302, headers: { location: "http://127.0.0.1/private" } }),
      ),
    );

    await expect(readGrantDocumentFromUrl("https://example.gov/start")).rejects.toThrow(
      /Only public HTTPS grant pages/u,
    );
  });

  it("falls back to the public reader when the funder page answers HTTP 403", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("https://r.jina.ai/")) {
          return new Response(
            "Title: Export grant\n\nApplications are open to small businesses. Submit a budget and a one-page plan.",
            { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
          );
        }
        return new Response("blocked", { status: 403 });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/export-grant");

    expect(result.text).toContain("Applications are open to small businesses");
    expect(result.notes.some((note) => /public read-only page reader/u.test(note))).toBe(true);
  });

  it("reads a linked PDF as text when the public reader returns plain text for it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://example.gov/grants") {
          return new Response(
            '<html><body><h1>Example grant</h1><a href="/guidelines.pdf">Program policy</a></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url.startsWith("https://r.jina.ai/https://example.gov/guidelines.pdf")) {
          return new Response("Guidelines text: the funder awards up to $25,000.", {
            status: 200,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
        return new Response("blocked", { status: 403 });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/grants");

    expect(result.text).toContain("the funder awards up to $25,000");
    expect(result.notes.some((note) => /Invalid PDF structure/u.test(note))).toBe(false);
  });

  it("does not return a reader bot-check page as grant content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("https://r.jina.ai/")) {
          return new Response("Title: Just a moment...\n\nEnable JavaScript and cookies to continue", {
            status: 200,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
        return new Response("blocked", { status: 403 });
      }),
    );

    await expect(readGrantDocumentFromUrl("https://example.gov/blocked")).rejects.toThrow(
      /HTTP 403/u,
    );
  });
});

describe("discoverGrantDocumentLinks", () => {
  const html = `
    <a href="/grants/2026-nofo.pdf">Download the NOFO (PDF)</a>
    <a href="https://example.gov/application-guidelines">Application guidelines</a>
    <a href="/about">About us</a>
    <a href="/news">News</a>
    <a href="/grants/2026-nofo.pdf">Same NOFO again</a>
    <a href="http://example.gov/insecure.pdf">Insecure PDF</a>
    <a href="https://other.gov/solicitation">Solicitation</a>
  `;

  it("keeps guideline and notice documents, resolves relative links, and removes duplicates", () => {
    const links = discoverGrantDocumentLinks(html, "https://example.gov/grants");
    expect(links.map((link) => link.url)).toEqual([
      "https://example.gov/grants/2026-nofo.pdf",
      "https://example.gov/application-guidelines",
      "https://other.gov/solicitation",
    ]);
    expect(links[0]?.label).toContain("NOFO");
  });

  it("honors the document limit and reports the links past it", () => {
    let omitted = 0;
    const links = discoverGrantDocumentLinks(html, "https://example.gov/grants", 1, (count) => {
      omitted = count;
    });
    expect(links).toHaveLength(1);
    expect(omitted).toBe(2);
  });

  it("never returns the page it was called with", () => {
    const links = discoverGrantDocumentLinks(
      '<a href="https://example.gov/grants">Guidelines</a>',
      "https://example.gov/grants",
    );
    expect(links).toEqual([]);
  });

  it("finds an Official Rules link hosted in Google Docs and keeps one copy", () => {
    const links = discoverGrantDocumentLinks(
      `
        <a href="https://docs.google.com/document/d/1AbC_d-123/edit?usp=drivesdk">Official Rules</a>
        <a href="https://docs.google.com/document/d/1AbC_d-123/edit?usp=sharing">Official Rules</a>
      `,
      "https://example.org/grant",
    );
    expect(links).toEqual([
      {
        url: "https://docs.google.com/document/d/1AbC_d-123/edit?usp=drivesdk",
        label: "Official Rules",
      },
    ]);
  });

  it("turns a Google Doc or Sheet into its plain-text export link", () => {
    expect(
      readableGrantDocumentUrl(
        "https://docs.google.com/document/d/1AbC_d-123/edit?usp=sharing",
      ).toString(),
    ).toBe("https://docs.google.com/document/d/1AbC_d-123/export?format=txt");
    expect(
      readableGrantDocumentUrl("https://docs.google.com/spreadsheets/d/Sheet_9/edit#gid=0").toString(),
    ).toBe("https://docs.google.com/spreadsheets/d/Sheet_9/export?format=csv");
    expect(readableGrantDocumentUrl("https://example.org/rules").toString()).toBe(
      "https://example.org/rules",
    );
  });

  it("finds eligibility, FAQ, scoring, rules and how-to-apply pages but not privacy pages", () => {
    const links = discoverGrantDocumentLinks(
      `
        <a href="/eligibility">Eligibility</a>
        <a href="/faq">FAQ</a>
        <a href="/scoring-rubric">Scoring rubric</a>
        <a href="/how-to-apply">How to apply</a>
        <a href="/requirements">Requirements</a>
        <a href="/privacy">Privacy policy</a>
      `,
      "https://example.gov/grants",
    );
    expect(links.map((link) => link.url)).toEqual([
      "https://example.gov/eligibility",
      "https://example.gov/faq",
      "https://example.gov/scoring-rubric",
      "https://example.gov/how-to-apply",
      "https://example.gov/requirements",
    ]);
  });
});

describe("readGrantDocumentFromUrl linked pages", () => {
  it("follows guideline pages one hop to eligibility and requirement pages", async () => {
    const requested: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requested.push(url);
        if (url === "https://example.gov/grants") {
          return new Response(
            '<html><body><h1>Example grant</h1><a href="/guidelines">Application guidelines</a></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://example.gov/guidelines") {
          return new Response(
            '<html><body><h1>Guidelines</h1><a href="/eligibility">Eligibility</a><a href="/requirements">Requirements</a></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://example.gov/eligibility") {
          return new Response(
            "<html><body><h1>Eligibility</h1><p>Eligible applicants must be a registered nonprofit.</p></body></html>",
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://example.gov/requirements") {
          return new Response(
            "<html><body><h1>Requirements</h1><p>Submit one 5-page narrative and a budget.</p></body></html>",
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/grants");

    expect(result.documents).toHaveLength(4);
    expect(result.text).toContain("Eligible applicants must be a registered nonprofit.");
    expect(result.text).toContain("Submit one 5-page narrative and a budget.");
    expect(result.truncated).toBe(false);
    expect(requested).toEqual([
      "https://example.gov/grants",
      "https://example.gov/guidelines",
      "https://example.gov/eligibility",
      "https://example.gov/requirements",
    ]);
  });

  it("reads every relevant guideline page past the old six-page cap", async () => {
    const pages = [
      "eligibility",
      "requirements",
      "checklist",
      "scoring-rubric",
      "how-to-apply",
      "application-guidelines",
      "program-rules",
      "budget-worksheet",
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://example.gov/grants") {
          return new Response(
            `<html><body><h1>Example grant</h1>${pages
              .map((slug) => `<a href="/${slug}">${slug.replaceAll("-", " ")}</a>`)
              .join("")}</body></html>`,
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        const slug = url.split("/").pop() ?? "";
        return new Response(`<html><body><h1>${slug}</h1><p>Rule text for ${slug}.</p></body></html>`, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/grants");

    expect(result.documents).toHaveLength(pages.length + 1);
    expect(result.notes.some((note) => /first \d+ guideline documents/iu.test(note))).toBe(false);
  });

  it("renders a JavaScript app shell through the public page reader", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("https://r.jina.ai/")) {
          return new Response(
            "Title: Friends and Family Fund\n\nA $2,500 grant is awarded every month to early-stage founders. Complete a funding pitch with a line-item budget and a short video, then collect community boosts to reach the live pitch round. The page lists each month's closing time.",
            { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
          );
        }
        return new Response(
          '<html><body><div id="root"></div><script src="/static/js/main.abc123.js"></script></body></html>',
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/fund");

    expect(result.text).toContain("A $2,500 grant is awarded every month");
    expect(result.notes.some((note) => /loads its text with JavaScript/u.test(note))).toBe(true);
  });

  it("reads an Official Rules Google Doc through its plain-text export link", async () => {
    const requested: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requested.push(url);
        if (url === "https://example.org/grant") {
          return new Response(
            '<html><body><h1>Example grant</h1><a href="https://docs.google.com/document/d/1AbC_d-123/edit?usp=sharing">Official Rules</a></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://docs.google.com/document/d/1AbC_d-123/export?format=txt") {
          return new Response("OFFICIAL RULES\nMaximum score of 12 points.", {
            status: 200,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://example.org/grant");

    expect(result.documents).toHaveLength(2);
    expect(result.documents[1]?.label).toBe("Official Rules");
    expect(result.text).toContain("Maximum score of 12 points.");
    expect(requested).toEqual([
      "https://example.org/grant",
      "https://docs.google.com/document/d/1AbC_d-123/export?format=txt",
    ]);
  });
});

describe("reader limits", () => {
  it("returns every reader limit with a read and reports no false limit hit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<html><body><h1>Simple notice</h1><p>Describe your project.</p></body></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      ),
    );

    const result = await readGrantDocumentFromUrl("https://example.gov/simple");

    expect(result.limits.maxLinkedDocuments).toBe(25);
    expect(result.limits.maxDiscoveredLinks).toBe(40);
    expect(result.limits.maxSourceCharacters).toBe(3_000_000);
    expect(result.limits.maxSourceBytes).toBe(25_000_000);
    expect(result.limits.maxHtmlBytes).toBe(6_000_000);
    expect(result.limits.maxPrompts).toBe(250);
    expect(result.limits.maxCriteria).toBe(150);
    expect(result.limits.maxNarrativePrompts).toBe(40);
    expect(result.limits.limitHits).toBeUndefined();
  });
});

const opportunityPayload = {
  errorcode: 0,
  data: {
    id: 363992,
    opportunityTitle: "F26AS00023 Marine Mammal Rescue",
    opportunityNumber: "F26AS00023",
    synopsis: {
      agencyName: "Fish and Wildlife Service",
      synopsisDesc: "<p>Funds rescue and response activities for stranded marine mammals.</p>",
      applicantEligibilityDesc:
        "Eligible applicants must be a marine mammal stranding network collaborator.",
      responseDate: "Nov 30, 2026 12:00:00 AM EST",
      responseDateDesc: "Submit through Grants.gov no later than 11:59 PM ET.",
      awardCeiling: 150000,
      awardFloor: 0,
      estimatedFunding: 2350000,
      numberOfAwards: 21,
      applicantTypes: [{ description: "Nonprofits" }],
    },
    synopsisAttachmentFolders: [
      {
        folderType: "Full Announcement",
        synopsisAttachments: [{ id: 111, fileName: "original.pdf", mimeType: "application/pdf" }],
      },
      {
        folderType: "Revised Full Announcement",
        synopsisAttachments: [
          { id: 222, fileName: "revised-nofo.pdf", mimeType: "application/pdf" },
        ],
      },
      {
        folderType: "Other Supporting Documents",
        synopsisAttachments: [
          { id: 333, fileName: "application-checklist.pdf", mimeType: "application/pdf" },
        ],
      },
    ],
  },
};

describe("parseGrantsGovOpportunity", () => {
  const parsed = parseGrantsGovOpportunity(opportunityPayload);

  it("builds readable synopsis text from the nested data envelope", () => {
    expect(parsed.title).toBe("F26AS00023 Marine Mammal Rescue");
    expect(parsed.synopsisText).toContain("Funds rescue and response activities");
    expect(parsed.synopsisText).toContain("Eligible applicants must be");
    expect(parsed.synopsisText).toContain("Award ceiling: $150,000");
    expect(parsed.synopsisText).toContain("Closing date: Nov 30, 2026");
    expect(parsed.synopsisText).not.toContain("<p>");
  });

  it("prefers the revised announcement and still keeps supporting documents", () => {
    expect(parsed.attachments).toEqual([
      { id: "222", name: "revised-nofo.pdf", mimeType: "application/pdf" },
      { id: "333", name: "application-checklist.pdf", mimeType: "application/pdf" },
    ]);
  });

  it("returns an empty package for the broken error envelope instead of inventing text", () => {
    const broken = parseGrantsGovOpportunity({
      errorcode: 0,
      data: { serverURI: "x", message: "backend unavailable" },
    });
    expect(broken.synopsisText).toBe("Notice of Funding Opportunity");
    expect(broken.attachments).toEqual([]);
  });
});

describe("Grants.gov identifiers", () => {
  it("reads the opportunity id from the stored listing URL", () => {
    expect(
      grantsGovOpportunityIdFromUrl("https://www.grants.gov/search-results-detail/363992"),
    ).toBe("363992");
    expect(grantsGovOpportunityIdFromUrl("https://example.gov/grants")).toBeNull();
  });

  it("builds the attachment download URL used by Grants.gov", () => {
    expect(grantsGovAttachmentUrl("355108")).toBe(
      "https://apply07.grants.gov/grantsws/rest/opportunity/att/download/355108",
    );
  });
});
