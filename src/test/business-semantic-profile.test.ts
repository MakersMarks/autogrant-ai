import { describe, expect, it } from "vitest";
import {
  entityRequirementDisqualification,
  excludedTradeSummary,
  extractBusinessSemanticProfile,
  semanticProfileForBusiness,
  semanticScoutTerms,
  semanticTradeDisqualification,
  stageRequirementDisqualification,
} from "@/lib/grants/business-semantic-profile";

const AI_STORY =
  "We build AI software that helps small businesses automate grant paperwork. We serve other businesses, work fully online from home, and need funding for software R&D and technical hiring.";

const BAKERY_STORY =
  "I run a neighborhood bakery and cafe. We bake bread and pastries in our commercial kitchen for local families and sell them at our storefront. We need funding for a second oven and working capital.";

describe("business semantic profile extraction", () => {
  it("reads an AI software company as digital and excludes physical trades", () => {
    const profile = extractBusinessSemanticProfile(AI_STORY);

    expect(profile.productType).toBe("software_digital");
    expect(profile.operationalModel).toBe("purely_digital");
    expect(profile.primaryCustomer).toBe("b2b");
    expect(profile.coreCapabilities).toContain("artificial intelligence");
    expect(profile.coreCapabilities).toContain("workflow automation");
    expect(profile.intendedUseOfFunds).toContain("r_and_d");
    expect(profile.intendedUseOfFunds).toContain("hiring_payroll");
    expect(profile.excludedTrades).toEqual(
      expect.arrayContaining([
        "cosmetology_salon",
        "agriculture_farming",
        "food_service_restaurant",
        "automotive_diesel",
        "clinical_medical_trials",
        "maritime_fisheries",
        "construction_trade",
        "daycare_childcare",
      ]),
    );
    expect(profile.reflectionSummary).toContain("B2B AI software");
    expect(profile.reflectionSummary).toContain("fully online");
    expect(profile.reflectionSummary).toContain("software R&D and technical hiring");
    expect(profile.reflectionSummary).toContain("salon or cosmetology");
    expect(profile.reflectionSummary).toContain("restaurant or food service");
  });

  it("reads a bakery kitchen as food service and refuses software-only R&D grants", () => {
    const profile = semanticProfileForBusiness({
      businessStory: BAKERY_STORY,
      industry: "Food service",
    });

    expect(profile.productType).toBe("agriculture_food");
    expect(profile.operationalModel).toBe("brick_and_mortar");
    expect(profile.coreCapabilities).toEqual(expect.arrayContaining(["baking", "food service"]));
    expect(profile.intendedUseOfFunds).toEqual(
      expect.arrayContaining(["capital_equipment", "working_capital"]),
    );
    // Her own food trade stays eligible; unrelated physical trades stay out.
    expect(profile.excludedTrades).not.toContain("food_service_restaurant");
    expect(profile.excludedTrades).not.toContain("agriculture_farming");
    expect(profile.excludedTrades).toContain("automotive_diesel");
    expect(excludedTradeSummary(profile)).toContain("automotive or diesel repair");

    const softwareGrant =
      "NSF SBIR Phase I — software development and artificial intelligence research for small businesses.";
    const result = semanticTradeDisqualification(profile, softwareGrant);
    expect(result).toMatch(/^No-Go: Incompatible Trade/);
    expect(result).toContain("not funding for food or agriculture");
  });

  it("keeps a salon owner able to see salon programs but out of software R&D", () => {
    const profile = extractBusinessSemanticProfile(
      "I own a salon and rent booth suites to independent stylists. We serve local clients and need funding for a second styling chair and marketing.",
    );

    expect(profile.productType).toBe("local_service");
    expect(profile.excludedTrades).not.toContain("cosmetology_salon");
    expect(profile.excludedTrades).toContain("agriculture_farming");
    expect(
      semanticTradeDisqualification(
        profile,
        "SBIR software development grant for artificial intelligence tools",
      ),
    ).toMatch(/^No-Go: Incompatible Trade/);
  });

  it("blocks every incompatible physical trade for a digital software profile", () => {
    const profile = extractBusinessSemanticProfile(AI_STORY);
    const listings = [
      "Salon booth rental and cosmetology chair grant for small businesses",
      "Farm irrigation and livestock fencing cost-share for small businesses",
      "Restaurant commercial kitchen and grease trap equipment grant",
      "Diesel mechanic vehicle lift and engine emissions repair grant",
      "Clinical drug trial and patient clinic certification grant",
      "Commercial fishing vessel and maritime fisheries grant",
      "Construction contractor plumbing and roofing equipment grant",
      "Daycare childcare licensing and preschool classroom grant",
    ];

    for (const listing of listings) {
      expect(semanticTradeDisqualification(profile, listing), listing).toBe(
        "No-Go: Incompatible Trade (Requires physical trade infrastructure not matching your digital software profile)",
      );
    }
    expect(
      semanticTradeDisqualification(
        profile,
        "AI software R&D grant for small business workflow automation and SaaS products",
      ),
    ).toBeNull();
  });

  it("does not treat a software company serving restaurants as a restaurant", () => {
    const profile = extractBusinessSemanticProfile(
      "We build a SaaS platform and AI software for independent restaurants to manage food inventory and commercial kitchen orders. We work fully online for small business customers.",
    );
    expect(profile.productType).toBe("software_digital");
    expect(profile.excludedTrades).toContain("food_service_restaurant");
    expect(
      semanticTradeDisqualification(
        profile,
        "Restaurant equipment grant for commercial kitchen grease traps and catering permits",
      ),
    ).toMatch(/digital software profile/);
  });

  it("builds tiered scout terms from capabilities, use of funds, and set-asides", () => {
    const profile = extractBusinessSemanticProfile(AI_STORY);
    const terms = semanticScoutTerms(profile, { demographics: ["women_owned", "rural"] });

    expect(terms.tier1).toEqual(expect.arrayContaining(["artificial intelligence", "sbir"]));
    expect(terms.tier2).toEqual(expect.arrayContaining(["research and development", "workforce"]));
    expect(terms.tier3).toEqual(
      expect.arrayContaining(["women owned small business", "rural small business"]),
    );
    expect(terms.all).toEqual([...new Set([...terms.tier1, ...terms.tier2, ...terms.tier3])]);
  });

  it("enforces strict 501(c)(3)-only and pre-launch requirements", () => {
    const nonprofitOnly =
      "Applicants must be a registered 501(c)(3) nonprofit public charity. Only nonprofit organizations may apply.";
    expect(entityRequirementDisqualification("Sole Proprietor", nonprofitOnly)).toMatch(
      /501\(c\)\(3\)/,
    );
    expect(entityRequirementDisqualification("Single-Member LLC", nonprofitOnly)).toMatch(
      /for-profit/,
    );
    expect(entityRequirementDisqualification("501(c)(3) nonprofit", nonprofitOnly)).toBeNull();
    expect(
      entityRequirementDisqualification(
        "Sole Proprietor",
        "Small businesses and for-profit entities may apply alongside nonprofit organizations.",
      ),
    ).toBeNull();

    const auditedReturns =
      "Eligible businesses must provide 2 years of audited corporate tax returns.";
    expect(stageRequirementDisqualification("Idea / Pre-Launch", 0, auditedReturns)).toMatch(
      /two years of business history/,
    );
    expect(stageRequirementDisqualification("Established business", 36, auditedReturns)).toBeNull();

    const revenueRule = "Businesses must show a minimum $100,000 in annual revenue to apply.";
    expect(stageRequirementDisqualification("Pre-launch", null, revenueRule)).toMatch(
      /\$100,000 in revenue/,
    );
    expect(stageRequirementDisqualification("Established business", 24, revenueRule)).toBeNull();
  });
});
