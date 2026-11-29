import { describe, expect, it } from "vitest";
import {
  assertPublicHttpsUrl,
  discoverGrantDocumentLinks,
  grantsGovAttachmentUrl,
  grantsGovOpportunityIdFromUrl,
  parseGrantsGovOpportunity,
} from "@/lib/ai/grant-source.server";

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

  it("honors the document limit", () => {
    expect(discoverGrantDocumentLinks(html, "https://example.gov/grants", 1)).toHaveLength(1);
  });

  it("never returns the page it was called with", () => {
    const links = discoverGrantDocumentLinks(
      '<a href="https://example.gov/grants">Guidelines</a>',
      "https://example.gov/grants",
    );
    expect(links).toEqual([]);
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
