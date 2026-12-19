import { describe, expect, it } from "vitest";

import {
  profileSectorCodes,
  sectorLockForListing,
  sectorLockMatchesProfile,
  sectorMismatchReason,
  situationKeyForListing,
} from "@/lib/grants/sector-gate";

const salonProfile = { industry: "Hair braiding salon", sectorCode: "BC" };
const softwareProfile = { industry: "Software startup", sectorCode: "ST" };
const constructionProfile = { industry: "Residential construction contractor", sectorCode: "BC" };

describe("title-to-sector extraction", () => {
  it("locks a discovery row from its situation id", () => {
    const lock = sectorLockForListing({
      id: "web-construction-example-org",
      title: "Construction and trades: Department of Labor award record",
    });
    expect(lock?.codes).toEqual(["23"]);
    expect(lock?.situationKey).toBe("construction");
  });

  it("locks a row from its title prefix when the id has no situation", () => {
    const construction = sectorLockForListing({
      id: "discovered-unknown",
      title: "Construction and trades: Department of Labor award record",
    });
    expect(construction?.codes).toEqual(["23"]);

    const restaurants = sectorLockForListing({
      title: "Restaurants, hotels and tourism: Department of Commerce award record",
    });
    expect(restaurants?.codes).toEqual(["72"]);

    const admin = sectorLockForListing({
      title: "Administrative, staffing and cleaning services: Department of the Interior",
    });
    expect(admin?.codes).toEqual(["56"]);
  });

  it("locks a trade named at the front of a normal program title", () => {
    expect(
      sectorLockForListing({ title: "Community Catalyst Building Remediation" })?.codes,
    ).toContain("23");
    expect(sectorLockForListing({ title: "RISE Local Development Round" })?.codes).toEqual([
      "23",
      "48-49",
    ]);
    expect(
      sectorLockForListing({ title: "Building Energy Efficiency (BEE) Grant" })?.codes,
    ).toContain("22");
    expect(sectorLockForListing({ title: "IOWAccess Program FY27" })?.codes).toEqual(["92"]);
  });

  it("does not lock ambiguous business words that only look like a trade", () => {
    for (const title of [
      "Small Business Bridge Grant",
      "Housing Authority Small Business Grant",
      "Bar Association Conference Grant",
      "Vocational Rehabilitation Grant",
      "Digital Infrastructure Grant",
      "Small Business Energy Relief Grant",
    ]) {
      expect(sectorLockForListing({ title }), title).toBeNull();
    }
    expect(sectorLockForListing({ title: "Commercial Kitchen Equipment Grant" })?.codes).toContain(
      "72",
    );
  });

  it("leaves a general small business grant open to every sector", () => {
    expect(
      sectorLockForListing({ id: "awesome", title: "The Awesome Foundation Grant" }),
    ).toBeNull();
    expect(
      sectorLockForListing({ id: "galaxy", title: "Galaxy Grant for Women and Minority Founders" }),
    ).toBeNull();
  });

  it("reads a situation key from a source external id", () => {
    expect(
      situationKeyForListing({
        id: "custom",
        title: "Anything",
        source_external_id: "hospitality:usaspending:123",
      }),
    ).toBe("hospitality");
  });
});

describe("profile sector matching", () => {
  it("maps a hair salon to personal services and a software firm to technology", () => {
    expect(profileSectorCodes(salonProfile)).toContain("81");
    expect(profileSectorCodes(softwareProfile)).toContain("51");
    expect(profileSectorCodes(constructionProfile)).toContain("23");
  });

  it("reads the founder's trade from Business basics when the industry label is vague", () => {
    const vague = { industry: "Local services", sectorCode: "BC" };
    const withStory = {
      ...vague,
      story: "I am a mechanic in Minnesota. I fix cars and trucks and want to open my own garage.",
    };
    expect(profileSectorCodes(vague)).not.toContain("81");
    expect(profileSectorCodes(withStory)).toContain("81");
    const lock = sectorLockForListing({ title: "Automotive Repair Shop Equipment Grant" });
    expect(lock?.codes).toContain("81");
    expect(sectorLockMatchesProfile(lock, vague)).toBe(false);
    expect(sectorLockMatchesProfile(lock, withStory)).toBe(true);
  });

  it("hides construction, restaurant and cleaning listings from a salon", () => {
    const locks = [
      sectorLockForListing({ title: "Construction and trades: Department of Labor award record" }),
      sectorLockForListing({ title: "Restaurants, hotels and tourism: Department of Commerce" }),
      sectorLockForListing({
        title: "Administrative, staffing and cleaning services: Department of the Interior",
      }),
    ];
    for (const lock of locks) {
      expect(lock).not.toBeNull();
      expect(sectorLockMatchesProfile(lock, salonProfile)).toBe(false);
      expect(sectorLockMatchesProfile(lock, softwareProfile)).toBe(false);
    }
    expect(sectorMismatchReason(locks[0]!)).toMatch(/^This program is for /u);
  });

  it("keeps a salon program for a salon and construction for a builder", () => {
    expect(
      sectorLockMatchesProfile(
        sectorLockForListing({ title: "Hair Braiding Salon Grant" }),
        salonProfile,
      ),
    ).toBe(true);
    expect(
      sectorLockMatchesProfile(
        sectorLockForListing({ title: "Residential Construction Grant" }),
        salonProfile,
      ),
    ).toBe(false);
    expect(
      sectorLockMatchesProfile(
        sectorLockForListing({ title: "Residential Construction Grant" }),
        constructionProfile,
      ),
    ).toBe(true);
  });

  it("keeps a federal technology program for software and hides it from a salon", () => {
    const lock = sectorLockForListing({
      id: "web-technology-sbir-gov",
      title: "SBIR/STTR - America's Seed Fund",
    });
    expect(lock?.situationKey).toBe("technology");
    expect(sectorLockMatchesProfile(lock, softwareProfile)).toBe(true);
    expect(sectorLockMatchesProfile(lock, salonProfile)).toBe(false);
  });
});
