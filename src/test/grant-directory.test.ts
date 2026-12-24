import { describe, expect, it } from "vitest";

import {
  directoryCoverage,
  directoryPrograms,
  directoryPreviewPrograms,
  directoryUpdatedAt,
} from "@/lib/grants/directory";
import { isConfirmedOpenOpportunity } from "@/lib/grants/opportunity-status";
import { isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import { isBusinessPreviewProgram, hasPreviewFacts } from "@/lib/grants/preview-ranking";

const TODAY = "2026-12-09";

describe("the checked grant directory", () => {
  it("has one checked row per program, each with a source and a plain eligibility line", () => {
    expect(directoryPrograms.length).toBeGreaterThan(80);
    for (const program of directoryPrograms) {
      expect(program.sourceUrl, program.id).toMatch(/^https:\/\//u);
      expect(program.checkedOn, program.id).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(program.eligibilityLine.trim().length, program.id).toBeGreaterThan(10);
      expect(program.title.trim().length, program.id).toBeGreaterThan(2);
      expect(directoryUpdatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    }
  });

  it("keeps closed, repaid, equity and lead-generation listings out of the live preview", () => {
    expect(directoryPrograms.filter((p) => p.status === "archived")).toEqual([]);
    // Expired rows stay in the file as closed history; the preview hides them.
    const previewIds = new Set(directoryPreviewPrograms(TODAY).map((row) => row.id));
    for (const program of directoryPrograms.filter((p) => p.status === "closed")) {
      expect(previewIds.has(program.id), program.id).toBe(false);
      expect(program.closeDate, program.id).toMatch(/^\d{4}-\d{2}-\d{2}/u);
    }
    expect(directoryPrograms.filter((p) => p.requiresRepayment === true)).toEqual([]);
    expect(directoryPrograms.filter((p) => p.isDilutive === true)).toEqual([]);
    for (const program of directoryPrograms.filter((p) => !p.directoryOnly)) {
      expect(isNonDilutiveGrant(program), program.id).toBe(true);
    }
    const ids = directoryPrograms.map((p) => p.id);
    for (const removed of [
      "cleveland-steelyard-small-business-grant",
      "redemption-ventures",
      "ia-ieda-pocr",
      "ia-ieda-demonstration-fund",
      "black-ambition-prize",
      "hello-alice-growth-fund",
    ]) {
      expect(ids, removed).not.toContain(removed);
    }
  });

  it("separates verified open programs from unknown records in the preview", () => {
    const rows = directoryPreviewPrograms(TODAY);
    const open = rows.filter(isConfirmedOpenOpportunity);
    const unknown = rows.filter((row) => row.opportunity_status === "unknown");
    expect(open.length).toBeGreaterThan(40);
    expect(unknown.length).toBeGreaterThan(0);
    for (const row of open) {
      expect(row.opportunity_verified, row.id).toBe(true);
      expect(row.opportunity_missing, row.id).toEqual([]);
    }
    for (const row of unknown) {
      expect(row.opportunity_verified, row.id).toBe(false);
      expect(row.opportunity_missing?.length, row.id).toBeGreaterThan(0);
    }
    const coverage = directoryCoverage(TODAY);
    expect(coverage.open).toBe(open.length);
    expect(coverage.checked).toBe(directoryPrograms.length);
    expect(coverage.states).toBeGreaterThan(0);
  });

  it("does not show a closed program or a non-grant in the preview", () => {
    const rows = directoryPreviewPrograms(TODAY);
    expect(rows.length).toBeGreaterThan(40);
    for (const row of rows) {
      expect(row.checked_on).toBeTruthy();
      expect(row.source_url).toMatch(/^https:\/\//u);
      expect(`${row.title} ${row.funder_name ?? ""}`.toLowerCase()).not.toContain(
        "american grant association",
      );
      expect(`${row.title} ${row.funder_name ?? ""}`.toLowerCase()).not.toContain(
        "redemption ventures",
      );
      if (row.close_date) expect(row.close_date >= TODAY).toBe(true);
    }
  });

  it("carries the checked state rows from the owner's file", () => {
    const byId = new Map(directoryPrograms.map((p) => [p.id, p]));
    expect(byId.get("ia-manufacturing-4-0")?.awardCeiling).toBe(75000);
    expect(byId.get("tn-arts-partnership-support")?.awardCeiling).toBe(100000);
    expect(byId.get("mn-job-creation-fund")?.awardCeiling).toBe(1_000_000);
    expect(byId.get("sc-step")?.minMonthsInBusiness).toBe(24);
    expect(byId.get("sc-scra-startup-grant")?.awardCeiling).toBe(50000);
  });

  it("says out loud when a program is not for one business", () => {
    const byId = new Map(directoryPrograms.map((p) => [p.id, p]));
    for (const id of [
      "tn-arts-partnership-support",
      "tn-arts-rural-arts-facilities",
      "sc-relentless-challenge",
      "mn-mjsp-partnership",
      "ia-ampd",
      "tn-taep",
    ]) {
      expect(byId.get(id)?.audienceNote?.trim().length, id).toBeGreaterThan(9);
    }
  });

  it("still has programs a normal owner can use in every covered state", () => {
    const rows = directoryPreviewPrograms(TODAY);
    const usable = (code: string) =>
      rows.filter(
        (row) =>
          (row.states ?? []).includes(code) &&
          isBusinessPreviewProgram(row) &&
          (hasPreviewFacts(row, TODAY) || row.amount_max === null),
      );
    for (const code of ["IA", "TN", "MN", "SC"]) {
      expect(usable(code).length, code).toBeGreaterThan(0);
    }
    // Nationwide prizes stand in when a state is thin.
    expect(
      rows.filter((row) => (row.states ?? []).filter((code) => code !== "ALL").length === 0).length,
    ).toBeGreaterThan(3);
  });
});

it("keeps source reviews visible as references without offering an application", () => {
  for (const program of directoryPrograms.filter((row) => row.reviewReason)) {
    expect(program.directoryOnly).toBe(true);
    expect(program.status).toBe("unknown");
    expect(program.isRolling).toBe(false);
    expect(program.deadline).toContain("Under review");
    const preview = directoryPreviewPrograms(TODAY).find((row) => row.id === program.id);
    if (preview) {
      expect(preview.is_rolling).toBe(false);
      expect(preview.close_date).toBeNull();
      expect(preview.apply_url).toBeNull();
      expect(preview.review_reason).toBe(program.reviewReason);
    }
  }
});
