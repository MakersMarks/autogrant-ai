import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  REPAYABLE_PROGRAM_IDS,
  isRepayableGrant,
} from "../../supabase/functions/_shared/repayable-policy.mjs";

describe("nightly grant sync policy", () => {
  it("rejects every repayable row found in the live site_grants table", () => {
    const liveRows = [
      { id: "ia-ieda-demo", title: "Demonstration Fund" },
      { id: "ia-ieda-innovation-expansion", title: "Innovation Expansion Fund" },
      { id: "ia-ieda-demonstration-fund", title: "Iowa Demonstration Fund" },
      { id: "ia-ieda-pocr", title: "Proof of Commercial Relevance (POCR)" },
      { id: "ia-ieda-tsb", title: "Iowa Targeted Small Business (TSB) Program" },
      { id: "iowagrants-426239", title: "Energy Infrastructure Revolving Loan Program" },
      { id: "iowagrants-621079", title: "Iowa Energy Saving Loans" },
      { id: "gold-house-ventures", title: "Gold House Ventures" },
      { id: "native-cdfi-network", title: "Native CDFI Network Programs" },
    ];
    for (const row of liveRows) expect(isRepayableGrant(row), row.id).toBe(true);
  });

  it("rejects the other instrument titles the app blocks", () => {
    const titles = [
      "Forgivable Loan Program",
      "Interest-Free Loan Fund",
      "Small Business Guarantee Program",
      "Credit Guarantor Network",
      "Convertible Note Fund",
      "SAFE Note Program",
      "Warrant Coverage Facility",
      "Revenue-Based Financing Fund",
    ];
    for (const title of titles) expect(isRepayableGrant({ id: "row", title }), title).toBe(true);
    // Summary text is the app guard's job: filtering it at ingestion would
    // drop legitimate grants such as "no equity investment is required".
    expect(isRepayableGrant({ id: "neutral", title: "Heartland Growth Program" })).toBe(false);
  });

  it("uses the shared policy in the edge function instead of a copy", () => {
    const source = readFileSync("supabase/functions/sync-iowa-grants/index.ts", "utf8");
    expect(source).toContain('from "../_shared/repayable-policy.mjs"');
    expect(source).toContain("isRepayableGrant");
    expect(source).toContain("REPAYABLE_PROGRAM_IDS");
    expect(source).not.toContain("repayableProgramIds");
    expect(source).not.toContain("const repayableTitle");
  });

  it("uses the shared policy in the app instead of a copy", () => {
    const source = readFileSync("src/lib/grants/feed-policy.ts", "utf8");
    expect(source).toContain('from "../../../supabase/functions/_shared/repayable-policy.mjs"');
    expect(source).not.toContain("const REPAYABLE_PROGRAM_IDS");
    expect(source).not.toContain("const REPAYABLE_TEXT_PATTERN");
  });

  it("is actually used by both nightly scripts", () => {
    for (const file of [
      "scripts/sync-iowa-grants.mjs",
      "scripts/sync-minority-and-national-grants.mjs",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain('from "../supabase/functions/_shared/repayable-policy.mjs"');
      expect(source, file).toContain("isRepayableGrant");
      expect(source, file).toContain("REPAYABLE_PROGRAM_IDS");
    }
  });

  it("keeps ordinary grants and loan-repayment awards", () => {
    const grants = [
      { id: "ia-choose-iowa-value-added", title: "Choose Iowa Value-Added Agricultural Grant" },
      { id: "ia-ieda-manufacturing-4-0", title: "Manufacturing 4.0 Technology Investment Grant" },
      { id: "ia-ieda-sbir-sttr-match", title: "Iowa SBIR / STTR State Matching Grant" },
      { id: "mbda", title: "MBDA Grants" },
      { id: "black-girl-ventures", title: "Black Girl Ventures" },
      { id: "rural-vet", title: "Rural Veterinarian Loan Repayment Award" },
      { id: "student-debt", title: "Student Loan Forgiveness Program" },
    ];
    for (const grant of grants) expect(isRepayableGrant(grant), grant.id).toBe(false);
  });

  it("exposes the IDs the sync must delete from older runs", () => {
    expect(REPAYABLE_PROGRAM_IDS.has("ia-ieda-pocr")).toBe(true);
    expect(REPAYABLE_PROGRAM_IDS.has("gold-house-ventures")).toBe(true);
    // These two were still in the live table after the first cleanup because
    // they were blocked by title but missing from the delete set.
    expect(REPAYABLE_PROGRAM_IDS.has("iowagrants-426239")).toBe(true);
    expect(REPAYABLE_PROGRAM_IDS.has("iowagrants-621079")).toBe(true);
    expect(REPAYABLE_PROGRAM_IDS.has("ia-ieda-manufacturing-4-0")).toBe(false);
  });

  it("exposes the policy as a read-only view so one caller cannot mutate it", () => {
    expect(Object.isFrozen(REPAYABLE_PROGRAM_IDS)).toBe(true);
    const mutable = REPAYABLE_PROGRAM_IDS as unknown as {
      add: (id: string) => void;
      delete: (id: string) => void;
    };
    expect(mutable.add).toBeUndefined();
    expect(mutable.delete).toBeUndefined();
    expect(() => mutable.add("drift")).toThrow();
    expect(() => mutable.delete("ia-ieda-pocr")).toThrow();
    expect(REPAYABLE_PROGRAM_IDS.has("ia-ieda-pocr")).toBe(true);

    const seen: string[] = [];
    let source: ReadonlySet<string> | undefined;
    REPAYABLE_PROGRAM_IDS.forEach((id, _value, set) => {
      seen.push(id);
      source = set;
    });
    expect(seen).toHaveLength(11);
    expect(source).toBe(REPAYABLE_PROGRAM_IDS);
  });
});
