import { describe, expect, it } from "vitest";

import { dedupePreviewRows, type PreviewProgram } from "@/lib/grants/preview-ranking";
import { directoryPreviewPrograms } from "@/lib/grants/directory";
import {
  applicantAllowsForProfit,
  applyFilters,
  applyGuestFilters,
  businessFor,
  businessFromInput,
  OTHER_BUSINESS_KEY,
  checkedLabel,
  classify,
  classifyGuest,
  closeLabel,
  criteriaFor,
  criterionLabel,
  entityFit,
  eligibilityLine,
  regionFromText,
  regionFromScope,
  publishedAwardMaximum,
  regionLabel,
  restrictionLine,
  scoringCriteriaSummary,
  tradeFits,
  type PreviewFilters,
} from "@/lib/grants/preview-fit";

const row = (over: Partial<PreviewProgram> = {}): PreviewProgram => ({
  id: "test",
  title: "Small business equipment grant",
  funder_name: "Test funder",
  funder: "Test funder",
  amount_max: 5000,
  close_date: "2027-05-01",
  is_rolling: false,
  states: ["ALL"],
  summary_text: "For small businesses.",
  deadline_text: null,
  origin: "curated",
  eligibility_line: "Open to for-profit small businesses.",
  eligible_entity_types: ["for_profit"],
  region: { scope: "nationwide", states: [] },
  match_required: false,
  ...over,
});

const filters = (over: Partial<PreviewFilters> = {}): PreviewFilters => ({
  business: businessFor("salon"),
  state: "all",
  owner: "any",
  matchRequired: "any",
  closesThisMonth: false,
  fundingForm: "any",
  sort: "closing",
  today: "2026-12-10",
  ...over,
});

describe("region", () => {
  it("reads a place-limited federal description as that state, never national", () => {
    expect(regionFromText("Proposed projects must be conducted in Alaska.")).toEqual({
      scope: "state",
      states: ["AK"],
    });
    expect(regionFromScope(undefined, undefined)).toEqual({ scope: "unstated", states: [] });
    expect(regionLabel(row({ region: { scope: "state", states: ["AK"] } }))).toBe("AK only");
    expect(regionLabel(row({ region: { scope: "unstated", states: [] } }))).toBe(
      "Scope not stated",
    );
  });

  it("treats explicit nationwide wording as nationwide", () => {
    expect(regionFromText("Open to businesses nationwide.").scope).toBe("nationwide");
  });
});

describe("business picks", () => {
  it("keeps every original trade, in its original order", () => {
    const keys = [
      "salon",
      "bakery",
      "restaurant",
      "auto",
      "childcare",
      "landscaping",
      "retail",
      "construction",
      "any",
    ];
    for (const key of keys) expect(businessFor(key).key).toBe(key);
    expect(businessFor("salon").label).toBe("Salon, barber or spa");
  });

  it("reads a typed trade and keeps that trade's real exclusion rules", () => {
    const grooming = businessFromInput(OTHER_BUSINESS_KEY, "mobile dog grooming");
    expect(grooming.label).toBe("mobile dog grooming");
    expect(grooming.excluded).toBe(businessFor("pets").excluded);
    expect(tradeFits(row({ title: "Alaska marine education mini-grant" }), grooming)).toBe(false);
  });

  it("still applies the plain small-business rule to words no trade matches", () => {
    const odd = businessFromInput(OTHER_BUSINESS_KEY, "balloon sculpture studio");
    expect(odd.label).toBe("balloon sculpture studio");
    expect(tradeFits(row({ title: "SBIR matching grant" }), odd)).toBe(false);
    expect(tradeFits(row({ title: "Small business equipment grant" }), odd)).toBe(true);
  });
});

describe("the two match tests", () => {
  it("requires a for-profit applicant type", () => {
    expect(applicantAllowsForProfit(row())).toBe(true);
    expect(
      applicantAllowsForProfit(
        row({
          eligible_entity_types: ["Others (see text field)"],
          eligibility_line: "Others (see text field)",
        }),
      ),
    ).toBe(false);
  });

  it("excludes a trade a salon cannot use", () => {
    expect(
      tradeFits(row({ title: "Alaska marine education mini-grant" }), businessFor("salon")),
    ).toBe(false);
    expect(tradeFits(row({ title: "SBIR matching grant" }), businessFor("salon"))).toBe(false);
    expect(tradeFits(row({ title: "Salon equipment grant" }), businessFor("salon"))).toBe(true);
  });

  it("never puts an Alaskan marine program in an Iowa salon's match list", () => {
    const alaska = row({
      id: "federal-362034",
      title: "2026 Alaska Marine Education and Training Mini-Grant Program",
      states: ["AK"],
      region: { scope: "state", states: ["AK"] },
      summary_text: "Projects must be conducted in Alaska.",
    });
    expect(classify(alaska, filters({ state: "IA" }))).toBe("no");
    expect(classify(alaska, filters({ state: "AK" }))).toBe("no");
  });

  it("keeps both sets of programs when the founder fits two set-asides", () => {
    const women = row({ title: "Amber Grant for Women", set_asides: ["women_owned"] });
    const minority = row({
      id: "minority",
      title: "Minority business fund",
      set_asides: ["minority_owned"],
    });
    expect(classify(women, filters({ owner: ["woman", "minority"] }))).toBe("match");
    expect(classify(minority, filters({ owner: ["woman", "minority"] }))).toBe("match");
    // One set-aside alone still does not open the other one.
    expect(classify(minority, filters({ owner: "woman" }))).toBe("hard");
  });

  it("separates an owner-restricted program instead of calling it a match", () => {
    const women = row({
      title: "Amber Grant for Women",
      set_asides: ["women_owned"],
      match_required: false,
    });
    expect(restrictionLine(women)).toBe("Women-owned businesses only.");
    expect(classify(women, filters())).toBe("hard");
    expect(classify(women, filters({ owner: "woman" }))).toBe("match");
  });
});

describe("plain words and dates", () => {
  it("replaces the raw federal eligibility string", () => {
    expect(
      eligibilityLine(
        row({
          eligibility_line:
            'Others (see text field entitled "Additional Information on Eligibility" for clarification)',
        }),
      ),
    ).toBe("Eligibility unclear — read the funder page");
  });

  it("shows a real date, and a day count only inside ninety days", () => {
    expect(closeLabel("2028-05-01", "2026-12-10")).toBe("Closes May 1, 2028");
    expect(closeLabel("2026-12-21", "2026-12-10")).toBe("Closes Dec 21, 2026 (11 days left)");
    expect(closeLabel("2026-12-10", "2026-12-10")).toBe("Closes today, Dec 10, 2026");
    expect(closeLabel(null, "2026-12-10")).toBe("Deadline not stated");
  });

  it("reads a checked date as a calendar date in the reader's own day", () => {
    expect(checkedLabel("2026-12-09")).toBe("Checked Dec 9, 2026");
    expect(checkedLabel("2026-12-09")).not.toContain("Dec 8");
  });
});

describe("published awards", () => {
  it("reports the largest single maximum and never adds awards together", () => {
    expect(
      publishedAwardMaximum([
        row({ amount_max: 10_000 }),
        row({ amount_max: 35_000 }),
        row({ amount_max: null }),
      ]),
    ).toEqual({ count: 2, largest: 35_000 });
    expect(publishedAwardMaximum([row({ amount_max: 0 })])).toEqual({ count: 0, largest: null });
    expect(publishedAwardMaximum([])).toEqual({ count: 0, largest: null });
  });
});

describe("the real directory", () => {
  const rows = directoryPreviewPrograms("2026-12-10");

  it("gives a salon and a daycare different lists", () => {
    const salonOnly = row({ id: "salon-only", title: "Salon equipment grant" });
    const daycareOnly = row({ id: "daycare-only", title: "Child care equipment grant" });
    const salon = applyFilters(
      [salonOnly, daycareOnly],
      filters({ state: "ALL", business: businessFor("salon") }),
    );
    const daycare = applyFilters(
      [salonOnly, daycareOnly],
      filters({ state: "ALL", business: businessFor("childcare") }),
    );
    expect(salon.matches.map((item) => item.id)).toEqual(["salon-only"]);
    expect(daycare.matches.map((item) => item.id)).toContain("daycare-only");
    expect(daycare.matches.map((item) => item.id)).not.toEqual(
      salon.matches.map((item) => item.id),
    );
  });

  it("keeps an Iowa salon's matches to Iowa or nationwide programs", () => {
    const result = applyFilters(rows, filters({ state: "IA" }));
    for (const item of result.matches) {
      const region = item.region;
      if (region && region.scope !== "nationwide") {
        expect(region.states).toContain("IA");
      }
      expect(item.title).not.toMatch(/marine|SBIR|STTR/iu);
    }
  });

  it("hides a town-only program when the founder's town is unknown or different", () => {
    const withoutTown = applyFilters(
      rows,
      filters({ state: "IA", business: businessFor("salon") }),
    );
    const davenport = applyFilters(
      rows,
      filters({ state: "IA", business: businessFor("salon"), location: "Davenport, IA" }),
    );
    const cedarRapids = applyFilters(
      rows,
      filters({ state: "IA", business: businessFor("salon"), location: "Cedar Rapids, IA" }),
    );
    const ids = (list: typeof rows) => list.map((item) => item.id);

    // A Davenport-only program is not for every Iowa founder. It appears only
    // when the founder names Davenport.
    expect(ids(withoutTown.matches)).not.toContain("ia-ddp-entrepreneur-grant");
    expect(ids(davenport.matches)).toContain("ia-ddp-entrepreneur-grant");
    expect(ids(cedarRapids.matches)).not.toContain("ia-ddp-entrepreneur-grant");
    expect(ids(cedarRapids.matches)).not.toContain("ia-invest-dsm-commercial-grant");
    // A county-only program stays out until the county is known.
    expect(ids(withoutTown.matches)).not.toContain("ia-greene-county-small-business-grant");
    const greene = applyFilters(
      rows,
      filters({
        state: "IA",
        business: businessFor("salon"),
        location: "Greene County, IA",
      }),
    ).matches.find((item) => item.id === "ia-greene-county-small-business-grant");
    if (greene) expect(regionLabel(greene)).toContain("Greene County");
    // Nationwide programs stay. An Iowa-wide program with no real date is not
    // offered as a match; it sits in the hard list with its "verify" line.
    expect(ids(cedarRapids.matches)).toContain("business-freedom-grant");
    expect(ids(cedarRapids.hard)).toContain("ia-main-street-open-4-business");
  });

  it("matches a county program from a full location and lets a local row without a state still reach place matching", () => {
    const countyOnly = row({
      counties: ["Linn County"],
      region: { scope: "state", states: ["IA"] },
    });
    expect(
      classify(countyOnly, filters({ state: "IA", location: "Cedar Rapids, Linn County, IA" })),
    ).toBe("match");
    expect(
      classify(countyOnly, filters({ state: "IA", location: "Davenport, Scott County, IA" })),
    ).toBe("no");
    expect(regionFromScope("local_county", undefined)).toEqual({
      scope: "nationwide",
      states: [],
    });
    expect(
      regionLabel(
        row({
          states: [],
          cities: ["Los Angeles"],
          region: { scope: "nationwide", states: [] },
        }),
      ),
    ).toBe("Los Angeles only");
  });

  it("keeps a city-only program out when no town is given", () => {
    const cityOnly = row({
      cities: ["Davenport"],
      region: { scope: "state", states: ["IA"] },
    });
    expect(classify(cityOnly, filters({ state: "IA" }))).toBe("no");
    expect(classify(cityOnly, filters({ state: "IA", location: "Davenport, IA" }))).toBe("match");
  });

  it("keeps a program with no date and no rolling window out of the matches", () => {
    const noDate = row({ close_date: null, is_rolling: false });
    expect(classify(noDate, filters())).toBe("hard");
    const rolling = row({ close_date: null, is_rolling: true });
    expect(classify(rolling, filters())).toBe("match");
  });

  it("keeps a training-partner program out of the match list", () => {
    const ampd = row({
      title: "AMP'D Iowa",
      audience_note: "Awards go to training and workforce partners, not to one small business.",
    });
    expect(classify(ampd, filters())).toBe("hard");
  });

  it("lists Shophand once and keeps AMP'D out of the match list", () => {
    const shophand = dedupePreviewRows(rows).filter((item) => /shophand/iu.test(item.title));
    expect(shophand).toHaveLength(1);
    const result = applyFilters(rows, filters({ state: "IA", business: businessFor("salon") }));
    expect(result.matches.map((item) => item.id)).not.toContain("ia-ampd");
    expect(result.hard.map((item) => item.id)).toContain("ia-ampd");
  });

  it("keeps a program that wants 12 months away from a newer business", () => {
    const gated = row({ minMonthsInBusiness: 12 });
    const check = (monthsInBusiness: number | null) =>
      classify(gated, filters({ state: "ALL", monthsInBusiness }));

    expect(check(6)).toBe("no");
    expect(check(18)).toBe("match");
    // An unstated age never hides a program the founder may still win.
    expect(check(null)).toBe("match");
  });

  it("keeps a program with a future window out of the matches", () => {
    const upcoming = row({ openDate: "2027-01-01", close_date: "2027-03-31" });
    expect(classify(upcoming, filters({ state: "ALL" }))).toBe("no");
    expect(classify(upcoming, filters({ state: "ALL", today: "2027-01-02" }))).toBe("match");
  });

  it("states the women-only rule on a free women's grant", () => {
    const women = rows.find((item) => /galaxy grant for women/i.test(item.title));
    expect(women).toBeTruthy();
    expect(restrictionLine(women!)).toContain("Women-owned");
  });
});

describe("guest legal setup and readiness groups", () => {
  it("uses the program's own entity list for legal setup", () => {
    const llcOnly = row({ eligible_entity_types: ["llc"] });
    expect(entityFit(llcOnly, "llc").status).toBe("yes");
    expect(entityFit(llcOnly, "not_registered").status).toBe("no");
    expect(entityFit(llcOnly, "sole_proprietor").status).toBe("no");

    const forProfit = row({ eligible_entity_types: ["for_profit"] });
    expect(entityFit(forProfit, "sole_proprietor").status).toBe("yes");
    expect(entityFit(forProfit, "not_registered").status).toBe("fix");

    const nonprofit = row({ eligible_entity_types: ["nonprofit_501c3"] });
    expect(entityFit(nonprofit, "nonprofit").status).toBe("yes");
    expect(entityFit(nonprofit, "llc").status).toBe("no");
  });

  it("keeps a not-registered guest out of fits for for-profit and LLC programs", () => {
    const rows = [
      row({ id: "for-profit", eligible_entity_types: ["for_profit"] }),
      row({ id: "llc-only", eligible_entity_types: ["llc"] }),
      row({ id: "nonprofit-only", eligible_entity_types: ["nonprofit_501c3"] }),
    ];
    const groups = applyGuestFilters(
      rows,
      filters({ state: "ALL", entityType: "not_registered", monthsInBusiness: 24 }),
    );
    expect(groups.fitsNow).toHaveLength(0);
    expect(groups.fixFirst.map((item) => item.id)).toEqual(["for-profit"]);
    expect(groups.notEligible).toHaveLength(0);
    expect(groups.details["llc-only"]).toBeUndefined();
    expect(groups.details["nonprofit-only"]).toBeUndefined();
  });

  it("lets a sole proprietor and a nonprofit meet their own lists", () => {
    const sole = applyGuestFilters(
      [row({ eligible_entity_types: ["for_profit"] })],
      filters({ state: "ALL", entityType: "sole_proprietor", monthsInBusiness: 24 }),
    );
    expect(sole.fitsNow).toHaveLength(1);
    const nonprofit = applyGuestFilters(
      [row({ eligible_entity_types: ["nonprofit_501c3"] })],
      filters({ state: "ALL", entityType: "nonprofit", monthsInBusiness: 24 }),
    );
    expect(nonprofit.fitsNow).toHaveLength(1);
  });

  it("makes a missing legal answer a fix, never a false no", () => {
    const groups = applyGuestFilters(
      [row({ eligible_entity_types: ["for_profit"] })],
      filters({ state: "ALL", entityType: null, monthsInBusiness: 24 }),
    );
    expect(groups.fixFirst).toHaveLength(1);
    expect(groups.fixFirst[0]?.id).toBe("test");
    expect(groups.details["test"]?.missing).toBe("legal setup");
  });

  it("separates missing age, owner, and file facts from a real no", () => {
    const base = filters({ state: "ALL", entityType: "llc", monthsInBusiness: 24 });
    const age = row({ minMonthsInBusiness: 12 });
    expect(classifyGuest(age, { ...base, monthsInBusiness: 6 })?.readiness).toBe("not_eligible");
    expect(classifyGuest(age, { ...base, monthsInBusiness: null })?.readiness).toBe("fix");

    const women = row({ set_asides: ["women_owned"] });
    expect(classifyGuest(women, { ...base, owner: "any" })?.readiness).toBe("fix");
    expect(classifyGuest(women, { ...base, owner: "woman" })?.readiness).toBe("fit");
    expect(classifyGuest(women, { ...base, owner: "veteran" })?.readiness).toBe("not_eligible");

    const papers = row({ documents: ["Business plan"] });
    const fileCheck = classifyGuest(papers, base);
    expect(fileCheck?.readiness).toBe("fix");
    expect(fileCheck?.missing).toBe("Business plan");
    expect(fileCheck?.missingDocuments).toEqual(["Business plan"]);
    expect(fileCheck?.reason).toBe("Missing 1 document: Business plan.");

    const twoPapers = row({ documents: ["W-9", "Business plan"] });
    const twoCheck = classifyGuest(twoPapers, base);
    expect(twoCheck?.missingDocuments).toEqual(["W-9", "Business plan"]);
    expect(twoCheck?.reason).toBe("Missing 2 documents: W-9 and Business plan.");

    const requiredMatch = row({ match_required: true });
    expect(classifyGuest(requiredMatch, base)).toBeNull();
    expect(classifyGuest(requiredMatch, { ...base, matchRequired: "required" })?.readiness).toBe(
      "fit",
    );
    const requiredEin = row({ ein_status: "required" });
    expect(classifyGuest(requiredEin, base)?.missing).toBe("EIN");
  });

  it("keeps a pre-launch guest out of a program with a minimum age", () => {
    const age = row({ minMonthsInBusiness: 12 });
    expect(
      classifyGuest(age, filters({ state: "ALL", entityType: "llc", monthsInBusiness: 0 }))
        ?.readiness,
    ).toBe("not_eligible");
  });

  it("asks for a town or county before hiding a place-fenced program", () => {
    const cityOnly = row({
      cities: ["Davenport"],
      region: { scope: "state", states: ["IA"] },
    });
    const base = filters({ state: "IA", entityType: "llc", monthsInBusiness: 24 });
    expect(classifyGuest(cityOnly, base)?.readiness).toBe("fix");
    expect(classifyGuest(cityOnly, base)?.missing).toBe("city or county");
    expect(classifyGuest(cityOnly, { ...base, location: "Davenport, IA" })?.readiness).toBe("fit");
    expect(classifyGuest(cityOnly, { ...base, location: "Cedar Rapids, IA" })).toBeNull();
  });
});

describe("preview scoring criteria", () => {
  it("shows published weights and drops a duplicate or invented weight", () => {
    const criteria = criteriaFor(
      row({
        rubric_criteria: [
          { criterion: "Business need", weightPercent: 30 },
          { criterion: "Impact" },
          { criterion: "Business need", weightPercent: 50 },
        ],
      }),
    );
    expect(criteria).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Impact" },
    ]);
    expect(criteria.map(criterionLabel)).toEqual(["Business need (30%)", "Impact"]);
  });

  it("summarizes public card criteria with truncation and a plain fallback", () => {
    expect(scoringCriteriaSummary(row())).toBe("Not listed — check the funder page");
    expect(
      scoringCriteriaSummary(
        row({
          rubric_criteria: [
            { criterion: "Business need", weightPercent: 30 },
            { criterion: "Impact", weightPercent: 40 },
            { criterion: "Team", weightPercent: 30 },
          ],
        }),
        2,
      ),
    ).toBe("Business need (30%) · Impact (40%) +1 more");
  });
});
