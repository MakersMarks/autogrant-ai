import { describe, expect, it } from "vitest";

import { funderResearchLinks } from "@/lib/grants/funder-research";

describe("funderResearchLinks", () => {
  it("returns nothing for a blank funder name", () => {
    expect(funderResearchLinks({ funderName: "   " })).toEqual([]);
    expect(funderResearchLinks({ funderName: "" })).toEqual([]);
  });

  it("links to 990 filings for a foundation and encodes the name", () => {
    const links = funderResearchLinks({
      funderName: "Cedar Rapids & Iowa Foundation",
      funderType: "private_foundation",
    });
    const filings = links.find((link) => link.label === "990 filings & finances");
    expect(filings?.href).toBe(
      "https://projects.propublica.org/nonprofits/search?q=Cedar%20Rapids%20%26%20Iowa%20Foundation",
    );
    expect(links.some((link) => link.label === "Federal award history")).toBe(false);
    expect(links.some((link) => link.label === "Search past grantees")).toBe(true);
  });

  it("links to federal award history for a government agency", () => {
    const links = funderResearchLinks({
      funderName: "Department of Energy",
      funderType: "government",
    });
    const awards = links.find((link) => link.label === "Federal award history");
    expect(awards?.href).toBe("https://www.usaspending.gov/keyword_search");
    expect(awards?.note).toContain("Department of Energy");
    expect(links.some((link) => link.label === "990 filings & finances")).toBe(false);
  });

  it("includes the official page only when it is an http(s) URL", () => {
    const withOfficial = funderResearchLinks({
      funderName: "Example Fund",
      funderType: "nonprofit",
      officialUrl: "https://example.org/grants",
    });
    expect(withOfficial[0]).toMatchObject({
      label: "Official listing",
      href: "https://example.org/grants",
    });

    const unsafe = funderResearchLinks({
      funderName: "Example Fund",
      funderType: "nonprofit",
      officialUrl: "javascript:alert(1)",
    });
    expect(unsafe.some((link) => link.label === "Official listing")).toBe(false);
  });

  it("always explains what a source cannot prove", () => {
    const links = funderResearchLinks({
      funderName: "Example Fund",
      funderType: "nonprofit",
    });
    for (const link of links) {
      expect(link.note.length).toBeGreaterThan(20);
      expect(link.href.startsWith("https://")).toBe(true);
    }
  });
});
