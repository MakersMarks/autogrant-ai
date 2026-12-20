import { describe, expect, it } from "vitest";

import { detectProgramDomains } from "@/lib/grants/program-domain";

describe("program domains", () => {
  it("keeps domestic country-like words out of the international domain", () => {
    expect(
      detectProgramDomains({
        title: "Jordan Schnitzer Foundation Small Business Grant",
        funderName: "Jordan Schnitzer Foundation",
      }),
    ).not.toContain("international");
    expect(
      detectProgramDomains({
        title: "Latino Small Business Grant",
        summaryText: "Supports founders with roots in Latin America.",
      }),
    ).not.toContain("international");
    expect(
      detectProgramDomains({
        title: "Caribbean Restaurant Growth Grant",
        funderName: "Local Community Foundation",
      }),
    ).not.toContain("international");
  });

  it("still catches foreign-only programs by title, funder or summary", () => {
    expect(
      detectProgramDomains({
        title: "BLP Grants",
        funderName: "businesslinkpacific",
        summaryText: "Grants for businesses across the Pacific region.",
      }),
    ).toContain("international");
    expect(
      detectProgramDomains({
        title: "Entrepreneurship in the MENA region",
        funderName: "federalgrants",
      }),
    ).toContain("international");
    expect(
      detectProgramDomains({
        title: "Port of Colombo Digitalization Project",
        funderName: "Bureau of South and Central Asian Affairs",
      }),
    ).toContain("international");
    expect(detectProgramDomains({ title: "WIDU Grants", funderName: "WIDU" })).toContain(
      "international",
    );
  });

  it("does not mistake bridge or bar titles for construction or hospitality", () => {
    expect(detectProgramDomains({ title: "Small Business Bridge Grant" })).not.toContain(
      "construction",
    );
    expect(detectProgramDomains({ title: "Bar Association Conference Grant" })).not.toContain(
      "hospitality",
    );
    expect(detectProgramDomains({ title: "Residential Construction Grant" })).toContain(
      "construction",
    );
    expect(detectProgramDomains({ title: "Community Catalyst Building Remediation" })).toContain(
      "construction",
    );
    expect(detectProgramDomains({ title: "Wine Bar Expansion Grant" })).toContain("hospitality");
    expect(detectProgramDomains({ title: "Restaurant Equipment Grant" })).toContain("hospitality");
  });

  it("recognizes food systems, healthy child development and long COVID programs", () => {
    expect(
      detectProgramDomains({
        title: "CSFS: Industrial innovation in food systems - implementation",
      }),
    ).toContain("agriculture");
    expect(
      detectProgramDomains({
        title: "Community Solutions for Healthy Child Development",
        funderName: "Minnesota Department of Health",
      }),
    ).toContain("health");
    expect(
      detectProgramDomains({
        title:
          "Ruth L. Kirschstein National Research Service Award (NRSA) Individual Postdoctoral Fellowship (Parent F32)",
        agency: "National Institutes of Health",
      }),
    ).toContain("health");
    expect(
      detectProgramDomains({
        title: "Green Business Network Equipment Grant",
        funderName: "Colorado Department of Public Health and Environment",
      }),
    ).not.toContain("health");
    expect(
      detectProgramDomains({
        title: "The Long COVID and Related Conditions: Network and Capacity Building Grant",
      }),
    ).toContain("health");
  });

  it("gates energy work without hiding general energy-bill relief", () => {
    expect(detectProgramDomains({ title: "Small Business Energy Relief Grant" })).not.toContain(
      "energy",
    );
    expect(
      detectProgramDomains({ title: "Advanced Nuclear Energy Licensing Cost-Share Grant Program" }),
    ).toContain("energy");
    expect(
      detectProgramDomains({
        title: "Solid fuel Oxidation Leveraging Increased power and energy Density SBIR/STTR",
      }),
    ).toContain("energy");
    expect(
      detectProgramDomains({ title: "Community Energy Grant", categories: ["Energy"] }),
    ).toContain("energy");
  });
});
