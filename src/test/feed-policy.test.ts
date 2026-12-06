import { describe, expect, it } from "vitest";

import {
  defaultSearchAwardCeiling,
  isActionableGrant,
  isCurrentOrDirectoryGrant,
  isNonDilutiveGrant,
  isNonDilutiveListing,
  isNonDilutiveText,
  isNonDilutiveTitle,
  isProgramDirectoryGrant,
} from "@/lib/grants/feed-policy";
import { localRegistry } from "@/lib/grants/sources/local-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";

function stateGrant(id: string) {
  const grant = stateRegistry.find((entry) => entry.id === id);
  if (!grant) throw new Error(`Missing state grant fixture: ${id}`);
  return grant;
}

function localGrant(id: string) {
  const grant = localRegistry.find((entry) => entry.id === id);
  if (!grant) throw new Error(`Missing local grant fixture: ${id}`);
  return grant;
}

describe("curated grant feed policy", () => {
  it("keeps closed South Carolina programs visible as directories, not live matches", () => {
    const acreCurriculum = stateGrant("sc-acre-curriculum");
    const acreAdvanced = stateGrant("sc-acre-advanced");
    const localRoots = localGrant("sc-greenville-local-roots");
    const opportunity = localGrant("sc-greenville-opportunity-microenterprise");

    for (const grant of [acreCurriculum, acreAdvanced, localRoots]) {
      expect(isProgramDirectoryGrant(grant), grant.id).toBe(true);
      expect(isActionableGrant(grant, true), grant.id).toBe(false);
      expect(isCurrentOrDirectoryGrant(grant), grant.id).toBe(true);
    }

    expect(isProgramDirectoryGrant(opportunity)).toBe(false);
    expect(isActionableGrant(opportunity, true)).toBe(true);
    expect(isCurrentOrDirectoryGrant(opportunity)).toBe(true);
  });

  it("never treats an unscoreable grant as actionable", () => {
    const opportunity = localGrant("sc-greenville-opportunity-microenterprise");

    expect(isActionableGrant(opportunity, false)).toBe(false);
  });

  it("treats an explicitly open grant without a machine close date as current", () => {
    const grant = { directoryOnly: false, status: "open", isRolling: false };

    expect(isActionableGrant(grant, true)).toBe(true);
    expect(isCurrentOrDirectoryGrant(grant)).toBe(true);
  });

  it("searches up to the applicant's funding goal, never below the small-grant tier", () => {
    expect(defaultSearchAwardCeiling("$50,000")).toBe(50_000);
    expect(defaultSearchAwardCeiling("50000")).toBe(50_000);
    expect(defaultSearchAwardCeiling("$10,000")).toBe(25_000);
    expect(defaultSearchAwardCeiling("")).toBe(25_000);
    expect(defaultSearchAwardCeiling(null)).toBe(25_000);
    expect(defaultSearchAwardCeiling(undefined)).toBe(25_000);
  });

  it("never treats a repayable or dilutive program as a grant", () => {
    expect(isNonDilutiveGrant(stateGrant("ia-ieda-pocr"))).toBe(false);
    expect(isNonDilutiveGrant(stateGrant("ia-ieda-demonstration-fund"))).toBe(false);

    const opportunity = localGrant("sc-greenville-opportunity-microenterprise");
    expect(isNonDilutiveGrant(opportunity)).toBe(true);
    expect(
      isNonDilutiveGrant({ ...opportunity, title: "Revolving loan fund for small businesses" }),
    ).toBe(false);
    expect(isNonDilutiveGrant({ ...opportunity, isDilutive: true })).toBe(false);

    expect(isNonDilutiveTitle("Loan repayment award for rural veterinarians")).toBe(true);
    expect(isNonDilutiveTitle("Loan guarantee program")).toBe(false);
    expect(isNonDilutiveTitle("Small Business Guarantee Program")).toBe(false);
    expect(isNonDilutiveTitle("SBA 7(a) Guarantee")).toBe(false);
    expect(isNonDilutiveTitle("Guaranteed Income Grant")).toBe(true);
    expect(isNonDilutiveTitle("Equity investment for founders")).toBe(false);
    // A state page can call a repayable instrument an "award" rather than a loan.
    expect(isNonDilutiveTitle("Agricultural Overtime Repayable Award Program")).toBe(false);
    expect(isNonDilutiveTitle("Repayable Program for Rural Manufacturers")).toBe(false);
    expect(isNonDilutiveTitle("Innovation Acceleration Fund")).toBe(false);
    expect(isNonDilutiveTitle("Iowa Demonstration Fund")).toBe(false);
    expect(isNonDilutiveTitle("Proof of Commercial Relevance (POCR)")).toBe(false);
    expect(isNonDilutiveTitle("Targeted Small Business Sole Source & Financing Program")).toBe(
      false,
    );
    expect(
      isNonDilutiveGrant({
        id: "iowagrants-iowa-demonstration-fund",
        title: "Iowa Demonstration Fund",
      }),
    ).toBe(false);
  });

  it("does not let an allowed loan-repayment phrase hide another debt instrument", () => {
    expect(isNonDilutiveTitle("Loan Repayment and Loan Guarantee Program")).toBe(false);
    expect(isNonDilutiveTitle("Loan Repayment and Revolving Loan Fund")).toBe(false);
    expect(isNonDilutiveTitle("Rural Veterinarian Loan Repayment Award")).toBe(true);
    expect(isNonDilutiveTitle("Student Loan Forgiveness Program")).toBe(true);
    expect(isNonDilutiveTitle("Equity for Founders")).toBe(false);
    expect(isNonDilutiveTitle("Warrant Coverage Program")).toBe(false);
  });

  it("reads debt or equity language in a neutral-titled summary", () => {
    expect(isNonDilutiveText("Up to $50,000 in low-interest loans, not a grant.")).toBe(false);
    expect(isNonDilutiveText("Primarily as loans or royalty arrangements.")).toBe(false);
    expect(isNonDilutiveText("A royalty arrangement for market-ready innovations.")).toBe(false);
    expect(isNonDilutiveText("Equity investment for qualified Iowa companies.")).toBe(false);
    expect(isNonDilutiveText("The program provides loans to rural microentrepreneurs.")).toBe(
      false,
    );
    expect(isNonDilutiveText("The program provides guarantees to participating lenders.")).toBe(
      false,
    );
    expect(isNonDilutiveText("A credit guarantee for equipment.")).toBe(false);
    expect(isNonDilutiveText("The funder acts as guarantor.")).toBe(false);
    expect(isNonDilutiveText("A guaranty of the loan.")).toBe(false);
    expect(isNonDilutiveText("Guaranteed loan program.")).toBe(false);
    expect(isNonDilutiveText("The program guarantees repayment.")).toBe(false);
    expect(isNonDilutiveText("Awards are not guaranteed.")).toBe(true);
    expect(isNonDilutiveText("This is not a loan guarantee.")).toBe(true);
    expect(isNonDilutiveText("It offers a 0% interest loan for equipment.")).toBe(false);
    expect(isNonDilutiveText("A forgivable loan of up to $50,000.")).toBe(false);
    expect(isNonDilutiveText("The award is in exchange for equity.")).toBe(false);
    expect(isNonDilutiveText("A 3% royalty on revenue.")).toBe(false);
    expect(isNonDilutiveText("The award includes a royalty.")).toBe(false);
    expect(isNonDilutiveText("The award is equity.")).toBe(false);
    expect(isNonDilutiveText("A $50,000 loan for equipment.")).toBe(false);
    expect(isNonDilutiveText("An offtake prepayment.")).toBe(false);
    expect(isNonDilutiveText("The award is a loan.")).toBe(false);
    expect(isNonDilutiveText("This is a loan.")).toBe(false);
    expect(isNonDilutiveText("This program is a loan.")).toBe(false);
    expect(isNonDilutiveText("This program is equity.")).toBe(false);
    expect(isNonDilutiveText("This program is a guarantee.")).toBe(false);
    expect(isNonDilutiveText("The fund is a loan.")).toBe(false);
    expect(isNonDilutiveText("Repayment is required.")).toBe(false);
    expect(isNonDilutiveText("The award includes a loan.")).toBe(false);
    expect(isNonDilutiveText("The award includes a guarantee.")).toBe(false);
    expect(isNonDilutiveText("The award includes an offtake.")).toBe(false);
    expect(isNonDilutiveText("The program includes equity.")).toBe(false);
    expect(isNonDilutiveText("The award involves equity.")).toBe(false);
    expect(isNonDilutiveText("The award carries a royalty.")).toBe(false);
    expect(isNonDilutiveText("The award comes with an offtake.")).toBe(false);
    expect(isNonDilutiveText("The program has an equity component.")).toBe(false);
    expect(isNonDilutiveText("The program is primarily loans.")).toBe(false);
    expect(isNonDilutiveText("The award is debt.")).toBe(false);
    expect(isNonDilutiveText("The award is a SAFE.")).toBe(false);
    expect(isNonDilutiveText("This is a SAFE.")).toBe(false);
    expect(isNonDilutiveText("The award is a warrant.")).toBe(false);
    expect(isNonDilutiveText("The award includes a 2% net smelter royalty.")).toBe(false);
    expect(isNonDilutiveText("The award includes a 2% NSR.")).toBe(false);
    expect(isNonDilutiveText("The award includes a 2% GORR.")).toBe(false);
    expect(isNonDilutiveText("The award includes a 2% NPI.")).toBe(false);
    expect(isNonDilutiveText("The award includes a net profits interest.")).toBe(false);
    expect(isNonDilutiveText("The award includes a carried interest.")).toBe(false);
    expect(isNonDilutiveText("The award includes a production payment.")).toBe(false);
    expect(isNonDilutiveText("The award includes a gold stream.")).toBe(false);
    expect(isNonDilutiveText("The award includes a metal stream.")).toBe(false);
    expect(isNonDilutiveText("The award includes a silver stream.")).toBe(false);
    expect(isNonDilutiveText("The award includes a gold offtake.")).toBe(false);
    expect(isNonDilutiveText("The award will be repaid.")).toBe(false);
    expect(isNonDilutiveText("The award is to be repaid.")).toBe(false);
    expect(isNonDilutiveText("The award may be repaid.")).toBe(false);
    expect(isNonDilutiveText("The award is partially repayable.")).toBe(false);
    expect(isNonDilutiveText("The award is backed by a guarantee.")).toBe(false);
    expect(isNonDilutiveText("This is a guarantee.")).toBe(false);
    expect(isNonDilutiveText("This is equity.")).toBe(false);
    expect(isNonDilutiveText("This is a royalty.")).toBe(false);
    expect(isNonDilutiveText("This is an offtake.")).toBe(false);
    expect(isNonDilutiveText("The program offers a loan.")).toBe(false);
    expect(isNonDilutiveText("The program offers equity.")).toBe(false);
    expect(isNonDilutiveText("The program must be repaid.")).toBe(false);
    expect(isNonDilutiveText("The grant requires repayment.")).toBe(false);
    expect(isNonDilutiveText("This is repayable.")).toBe(false);
    expect(isNonDilutiveText("This is dilutive.")).toBe(false);
    expect(isNonDilutiveText("The award includes warrants.")).toBe(false);
    expect(isNonDilutiveText("The award includes stock options.")).toBe(false);
    expect(isNonDilutiveText("The funder takes equity.")).toBe(false);
    expect(isNonDilutiveText("The funder receives a 2% revenue share.")).toBe(false);
    expect(isNonDilutiveText("A 2% net smelter return royalty.")).toBe(false);
    expect(isNonDilutiveText("This award is repayable.")).toBe(false);
    expect(isNonDilutiveText("The award is dilutive.")).toBe(false);
    expect(isNonDilutiveText("The award includes a SAFE.")).toBe(false);
    expect(isNonDilutiveText("The award includes a SAFE note.")).toBe(false);
    expect(isNonDilutiveText("Convertible preferred stock is included.")).toBe(false);

    // Ordinary grants can discuss debt without being a debt instrument.
    expect(isNonDilutiveText("Funds cannot repay existing debt or pay rent.")).toBe(true);
    expect(isNonDilutiveText("A grant that repays qualifying student loans.")).toBe(true);
    expect(isNonDilutiveText("The award is a loan repayment grant.")).toBe(true);
    expect(isNonDilutiveText("This is a loan repayment grant.")).toBe(true);
    expect(isNonDilutiveText("The program includes loan repayment counseling.")).toBe(true);
    expect(isNonDilutiveText("No repayment is required.")).toBe(true);
    expect(isNonDilutiveText("The award is debt-free.")).toBe(true);
    expect(isNonDilutiveText("The award is loan-free.")).toBe(true);
    expect(isNonDilutiveText("The award is equity-free.")).toBe(true);
    expect(isNonDilutiveText("The award includes a royalty-free license.")).toBe(true);
    expect(isNonDilutiveText("The program includes equity training.")).toBe(true);
    expect(isNonDilutiveText("The program provides debt counseling.")).toBe(true);
    expect(isNonDilutiveText("This is not a loan.")).toBe(true);
    expect(isNonDilutiveText("This is not a loan and requires no repayment.")).toBe(true);
    expect(isNonDilutiveText("This grant is non-dilutive and not debt financing.")).toBe(true);
    expect(isNonDilutiveText("No equity investment or repayment is required.")).toBe(true);
    expect(isNonDilutiveText("No royalty agreements are required.")).toBe(true);
    expect(isNonDilutiveText("Equity investment is not required.")).toBe(true);
    expect(isNonDilutiveText("Equity investment isn't required.")).toBe(true);
    expect(isNonDilutiveText("Equity investment will not be required.")).toBe(true);
    expect(isNonDilutiveText("Equity investment is not needed.")).toBe(true);
    expect(isNonDilutiveText("Zero-interest financing is not available.")).toBe(true);
    expect(isNonDilutiveText("Royalty agreements are not required.")).toBe(true);
    expect(isNonDilutiveText("Long-term financing is an eligible use of funds.")).toBe(true);
    // NPI is also a healthcare provider identifier; only its mining-finance
    // meaning (net profits interest) is a dilution signal.
    expect(isNonDilutiveText("Applicants must have an NPI.")).toBe(true);
    expect(isNonDilutiveText("A 2% NSR royalty.")).toBe(false);
    // A prohibition against using grant funds for debt is not an offer of debt.
    expect(isNonDilutiveText("Funds may not be used for long-term debt.")).toBe(true);
    expect(isNonDilutiveText("Debt financing is not an allowed use.")).toBe(true);
    expect(isNonDilutiveText("Term loans are available.")).toBe(false);
    expect(isNonDilutiveText("An NSR of 3% applies.")).toBe(false);
    expect(isNonDilutiveText("Applicants with short-term debt are eligible.")).toBe(true);
    expect(isNonDilutiveText("Short-term loans are not eligible.")).toBe(true);
    expect(isNonDilutiveText("A non-dilutive grant; no equity investment is required.")).toBe(true);
    expect(isNonDilutiveText("Low-interest loans are not available under this grant.")).toBe(true);
    expect(isNonDilutiveText("A safe working environment is required.")).toBe(true);
    expect(isNonDilutiveText("The award includes options for training.")).toBe(true);
    expect(isNonDilutiveText("The prize is not a grant, but it is non-dilutive.")).toBe(true);
    expect(isNonDilutiveText("This is not a grant, but the program provides loans.")).toBe(false);
    expect(isNonDilutiveText("")).toBe(true);

    expect(
      isNonDilutiveListing(
        "Rural Microentrepreneur Assistance Program",
        "The program provides loans and loan guarantees to rural microenterprises.",
      ),
    ).toBe(false);
    expect(
      isNonDilutiveListing(
        "Main Street Improvement Grant",
        "A non-dilutive grant; no equity investment is required.",
      ),
    ).toBe(true);

    expect(
      isNonDilutiveGrant({
        id: "iowagrants-heartland-growth",
        title: "Heartland Growth Program",
        summaryText: "Primarily as loans or royalty arrangements.",
      }),
    ).toBe(false);
    expect(
      isNonDilutiveGrant({
        id: "iowagrants-heartland-growth",
        title: "Heartland Growth Program",
        summaryText: "A non-dilutive grant for Iowa companies.",
      }),
    ).toBe(true);
  });

  it("hides every repayable program the live Iowa sync actually stores", () => {
    // These rows exist in the production site_grants table. Two of them have a
    // neutral title and a sanitized summary, so an ID/title guard is the only
    // thing that keeps a loan out of the directory.
    const liveRows = [
      {
        id: "ia-ieda-demo",
        title: "Demonstration Fund",
        summaryText:
          "Provides up to $175,000 in financing to high-growth Iowa startups in targeted industries.",
      },
      {
        id: "ia-ieda-innovation-expansion",
        title: "Innovation Expansion Fund",
        summaryText: "Provides expansion financing up to $500,000 to growth-stage companies.",
      },
      {
        id: "ia-ieda-tsb",
        title: "Iowa Targeted Small Business (TSB) Program",
        summaryText:
          "The previous official program page is unavailable. Verify current program availability with IEDA.",
      },
      {
        id: "iowagrants-426239",
        title: "Energy Infrastructure Revolving Loan Program",
        summaryText:
          "State of Iowa opportunity listed on IowaGrants.gov under Economic Development Authority.",
      },
      {
        id: "iowagrants-621079",
        title: "Iowa Energy Saving Loans",
        summaryText:
          "State of Iowa opportunity listed on IowaGrants.gov under Economic Development Authority.",
      },
    ];

    for (const row of liveRows) expect(isNonDilutiveGrant(row), row.id).toBe(false);

    expect(isNonDilutiveTitle("Demonstration Fund")).toBe(false);
    expect(isNonDilutiveTitle("Innovation Expansion Fund")).toBe(false);
    expect(isNonDilutiveTitle("Iowa Targeted Small Business (TSB) Program")).toBe(false);
    // A grant aimed at certified TSBs is not itself a loan program.
    expect(isNonDilutiveTitle("Targeted Small Business Growth Grant")).toBe(true);

    expect(
      isNonDilutiveGrant({
        id: "ia-ieda-manufacturing-4-0",
        title: "Manufacturing 4.0 Technology Investment Grant",
        summaryText: "Iowa manufacturers may apply for up to $75,000 toward smart manufacturing.",
      }),
    ).toBe(true);
    expect(
      isNonDilutiveGrant({
        id: "ia-choose-iowa-value-added",
        title: "Choose Iowa Value-Added Agricultural Grant",
        summaryText: "Cost-share grants for Iowa farmers, food processors, and small businesses.",
      }),
    ).toBe(true);

    // Directory funders are part of the claim too: an equity fund or a network
    // of loan funds is not a non-dilutive grant opportunity.
    expect(isNonDilutiveGrant({ id: "gold-house-ventures", title: "Gold House Ventures" })).toBe(
      false,
    );
    expect(
      isNonDilutiveGrant({ id: "native-cdfi-network", title: "Native CDFI Network Programs" }),
    ).toBe(false);
    expect(isNonDilutiveGrant({ id: "black-girl-ventures", title: "Black Girl Ventures" })).toBe(
      true,
    );
    expect(isNonDilutiveGrant({ id: "mbda", title: "MBDA Financial Resources" })).toBe(true);
  });

  it("keeps closed status ahead of a future close date", () => {
    const grant = {
      directoryOnly: false,
      status: "closed",
      isRolling: false,
      closeDate: "2099-01-01",
    };

    expect(isActionableGrant(grant, true)).toBe(false);
    expect(isCurrentOrDirectoryGrant(grant)).toBe(false);
  });
});
