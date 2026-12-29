import { beforeEach, describe, expect, it } from "vitest";

import { readApplicationPlan, seedApplicationDeadline } from "@/lib/application-plan";
import { grantFromPool, grantFromSaved, grantFromSavedProposal } from "@/lib/grants/draft-grant";
import type { UnifiedGrant } from "@/lib/grants";
import type { SavedGrant } from "@/lib/grants/watchlist";

const pooledGrant: UnifiedGrant = {
  id: "verizon-small-business-digital-ready",
  title: "Verizon Small Business Digital Ready Grant",
  funderName: "Verizon",
  funderType: "corporate",
  awardFloor: 10_000,
  awardCeiling: 10_000,
  deadline: "Current round closes December 31, 2026",
  closeDate: "2026-12-31",
  isRolling: false,
  costSharingRequired: false,
  eligibleEntityTypes: ["for_profit"],
  demographicSetAsides: [],
  geographicScope: { level: "national" },
  applicationMethod: "online_portal",
  directApplyUrl: "https://example.org/apply",
  isFreeToApply: true,
  summaryText: "A small-business grant for digital tools.",
  poolTier: "corporate_diversity",
  directoryOnly: false,
  status: "open",
};

beforeEach(() => {
  window.localStorage.clear();
});

describe("grantFromPool", () => {
  it("prefers a machine close date over descriptive deadline text", () => {
    const grant = grantFromPool(pooledGrant, "BC");

    expect(grant.deadline).toBe("2026-12-31");
    expect(grant.tier).toBe("[Corporate]");
    expect(grant.amount).toBe("$10,000 - $10,000");
  });

  it("seeds that close date onto the new tracker application", () => {
    seedApplicationDeadline("app-1", grantFromPool(pooledGrant, "BC").deadline);

    expect(readApplicationPlan("app-1").deadline).toBe("2026-12-31");
  });

  it("keeps rolling and directory-only programs honest instead of inventing a date", () => {
    const rollingBase: UnifiedGrant = { ...pooledGrant };
    delete rollingBase.closeDate;
    const rolling = grantFromPool({ ...rollingBase, isRolling: true }, "BC");
    expect(rolling.deadline).toBe("Rolling");

    const directory = grantFromPool(
      { ...pooledGrant, directoryOnly: true, isRolling: false },
      "BC",
    );
    expect(directory.deadline).toBe("Check current cycle");
    expect(directory.amount).toBe("Check the official program for current award details");
  });

  it("prefers a real close date even when the record also says rolling", () => {
    const grant = grantFromPool({ ...pooledGrant, isRolling: true }, "BC");
    expect(grant.deadline).toBe("2026-12-31");
  });

  it("treats a blank close date as absent", () => {
    const grant = grantFromPool({ ...pooledGrant, closeDate: "  " }, "BC");
    expect(grant.deadline).toBe("Current round closes December 31, 2026");
  });

  it("carries source links through for the studio", () => {
    const grant = grantFromPool(
      {
        ...pooledGrant,
        sourceSolicitationUrl: "https://example.org/nofo",
        publicWinnerHistoryUrl: "https://example.org/winners",
      },
      "BC",
    );

    expect(grant.guidelinesUrl).toBe("https://example.org/nofo");
    expect(grant.publicWinnerHistoryUrl).toBe("https://example.org/winners");
    expect(grant.officialUrl).toBe("https://example.org/apply");
  });

  it("reads the checked funder page when no separate solicitation URL exists", () => {
    const grant = grantFromPool(
      {
        ...pooledGrant,
        sourceUrl: "https://example.org/program-guidelines",
      },
      "BC",
    );

    expect(grant.guidelinesUrl).toBe("https://example.org/program-guidelines");
    expect(grant.officialUrl).toBe("https://example.org/apply");
  });
});

describe("grantFromSavedProposal", () => {
  it("uses the checked directory row when the saved grant is in the directory", () => {
    const grant = grantFromSavedProposal(
      {
        grantId: pooledGrant.id,
        grantTitle: "Old saved title",
        funder: "Old funder",
        amount: "$1",
      },
      [pooledGrant],
      "BC",
    );
    expect(grant.title).toBe(pooledGrant.title);
    expect(grant.funder).toBe("Verizon");
    expect(grant.officialUrl).toBe("https://example.org/apply");
    expect(grant.deadline).toBe("2026-12-31");
  });

  it("falls back to the saved title, funder and amount for a grant outside the directory", () => {
    const grant = grantFromSavedProposal(
      {
        grantId: "federal-123",
        grantTitle: "Saved Federal Grant",
        funder: "Example Agency",
        amount: "$50,000",
      },
      [],
      "BC",
    );
    expect(grant).toMatchObject({
      id: "federal-123",
      title: "Saved Federal Grant",
      funder: "Example Agency",
      amount: "$50,000",
      tier: "[Saved]",
    });
  });

  it("keeps the grant page's documents on a reopened draft and on a saved grant", () => {
    const saved: SavedGrant = {
      id: "saved-1",
      title: "Saved Facade Grant",
      funder: "City of Example",
      savedAt: "2026-12-29T00:00:00.000Z",
      requiredDocuments: ["Business plan", "Copy of the lease"],
    };
    const reopened = grantFromSavedProposal(
      {
        grantId: "saved-1",
        grantTitle: "Old title",
        funder: "Old funder",
        amount: "$5,000",
      },
      [],
      "BC",
      [saved],
    );
    expect(reopened.requiredDocuments).toEqual(["Business plan", "Copy of the lease"]);
    expect(grantFromSaved(saved, "BC").requiredDocuments).toEqual([
      "Business plan",
      "Copy of the lease",
    ]);
  });
});
