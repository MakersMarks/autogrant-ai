import { describe, expect, it } from "vitest";

import {
  PREVIEW_MICROGRANT_CEILING,
  curatedPreviewRows,
  dedupePreviewRows,
  hasPreviewFacts,
  isBetweenCyclesProgram,
  isMicrograntAmount,
  previewScopeLabel,
  sortPreviewRows,
  type PreviewProgram,
} from "@/lib/grants/preview-ranking";
import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";

const national = {
  id: "national",
  amount_max: 25_000,
  close_date: "2026-12-15",
  states: null,
};
const tennessee = {
  id: "tn",
  amount_max: 100_000,
  close_date: "2026-12-18",
  states: ["TN"],
};

describe("public preview ranking", () => {
  it("leads with a national program over a bigger state-only one", () => {
    expect(sortPreviewRows([tennessee, national], "all").map((row) => row.id)).toEqual([
      "national",
      "tn",
    ]);
  });

  it("raises the visitor's own state above national once they pick it", () => {
    expect(sortPreviewRows([national, tennessee], "TN").map((row) => row.id)).toEqual([
      "tn",
      "national",
    ]);
    expect(sortPreviewRows([national, tennessee], "IA").map((row) => row.id)).toEqual([
      "national",
      "tn",
    ]);
  });

  it("keeps a stated amount ahead of a row with neither amount nor date", () => {
    const bare = { id: "bare", amount_max: 0, close_date: null, states: null };
    expect(sortPreviewRows([bare, tennessee], "all").map((row) => row.id)).toEqual(["tn", "bare"]);
  });

  it("labels the scope so a visitor knows who it applies to", () => {
    expect(previewScopeLabel(null)).toBe("National");
    expect(previewScopeLabel(["ALL"])).toBe("National");
    expect(previewScopeLabel(["TN"])).toBe("TN only");
    // A city program with no scope field must never be sold as national.
    expect(previewScopeLabel(null, false)).toBe("Scope not stated");
  });

  it("never ranks an unstated scope as if it applied to everyone", () => {
    const cityProgram = {
      id: "city-facade",
      title: "Facade Improvement Grant",
      funder_name: "Baltimore Development Corporation",
      funder: "Baltimore Development Corporation",
      amount_max: 50_000,
      close_date: null,
      is_rolling: true,
      states: [],
      summary_text: "",
      deadline_text: null,
      scope_stated: false,
    };
    const [first] = sortPreviewRows([cityProgram, tennessee], "all");
    expect(first?.id).toBe("tn");
  });

  it("counts the small-grant tier up to the ceiling only", () => {
    expect(isMicrograntAmount(1_000)).toBe(true);
    expect(isMicrograntAmount(PREVIEW_MICROGRANT_CEILING)).toBe(true);
    expect(isMicrograntAmount(PREVIEW_MICROGRANT_CEILING + 1)).toBe(false);
    expect(isMicrograntAmount(null)).toBe(false);
  });

  it("supplies national programs, microgrants included, instead of only one state", () => {
    const rows = curatedPreviewRows(corporateRegistry, "2026-12-06");
    const nationalRows = rows.filter((row) => (row.states ?? []).length === 0);
    expect(nationalRows.length).toBeGreaterThan(0);
    expect(nationalRows.every((row) => (row.amount_max ?? 0) > 0)).toBe(true);
    expect(nationalRows.some((row) => isMicrograntAmount(row.amount_max))).toBe(true);

    const ordered = sortPreviewRows(
      [
        ...rows,
        {
          id: "tn-arts-partnership-support",
          title: "Partnership Support",
          funder_name: "Tennessee Arts Commission",
          funder: "Tennessee Arts Commission",
          amount_max: 100_000,
          close_date: "2026-12-18",
          is_rolling: false,
          states: ["TN"],
          summary_text: "",
          deadline_text: null,
        },
      ],
      "all",
    );
    expect((ordered[0]?.states ?? []).length).toBe(0);
  });

  it("keeps pay-to-apply programs out of the public directory", () => {
    const rows = curatedPreviewRows(corporateRegistry, "2026-12-06");
    const ids = new Set(rows.map((row) => row.id));
    const feeOnly = corporateRegistry.filter(
      (grant) => grant.isFreeToApply === false && grant.feeWaivedOnRequest !== true,
    );
    expect(feeOnly.length).toBeGreaterThan(0);
    // Amber charges $15; the waiver is no longer accepted, so it stays out.
    expect(feeOnly.map((grant) => grant.id)).toContain("amber-grant-for-women");
    for (const grant of feeOnly) expect(ids.has(grant.id)).toBe(false);
  });

  it("adds hand-checked state programs so the preview is not four states wide", () => {
    const rows = curatedPreviewRows([...corporateRegistry, ...stateRegistry], "2026-12-06", {
      includeStateDirectories: true,
    });
    const states = new Set<string>();
    for (const row of rows) {
      for (const code of row.states ?? []) if (code !== "ALL") states.add(code);
    }
    expect(states.size).toBeGreaterThanOrEqual(10);
    for (const required of ["IA", "TN", "MN"]) expect(states.has(required)).toBe(true);
  });

  it("lists one program once when the crawl and the registry both carry it", () => {
    const live = {
      id: "ia-ieda-manufacturing-4-0",
      title: "Manufacturing 4.0 Technology Investment",
      funder_name: "Iowa Economic Development Authority",
      funder: "Iowa Economic Development Authority",
      amount_max: 75_000,
      close_date: "2027-01-29",
      is_rolling: false,
      states: ["IA"],
      summary_text: "",
      deadline_text: null,
      origin: "live" as const,
    };
    const curated = {
      ...live,
      id: "ia-manufacturing-4-0",
      title: "Iowa Manufacturing 4.0 Technology Investment",
      close_date: null,
      origin: "curated" as const,
    };
    expect(dedupePreviewRows([live, curated]).map((row) => row.id)).toEqual([live.id]);
    // A different state's program with the same words is not a duplicate.
    const minnesota = { ...curated, id: "mn-manufacturing-4-0", states: ["MN"] };
    expect(dedupePreviewRows([live, minnesota])).toHaveLength(2);
  });

  it("dedupes the same funder page under two host spellings", () => {
    const first = {
      id: "shophand-a",
      title: "Shophand Small Business Boost Grant",
      funder_name: "Shophand",
      funder: "Shophand",
      amount_max: 5_000,
      close_date: "2027-05-31",
      is_rolling: false,
      states: [],
      summary_text: "",
      deadline_text: null,
      source_url: "https://www.shophand.com/small-business-boost-grant",
    };
    const second = {
      ...first,
      id: "shophand-b",
      title: "Shophand $5K Small Business Boost Grant",
      source_url: "https://shophand.com/small-business-boost-grant/?utm=email",
    };
    expect(dedupePreviewRows([first, second]).map((row) => row.id)).toEqual(["shophand-a"]);
  });

  it("lets a trade word find Iowa's child care programs while they are between rounds", () => {
    const rows = curatedPreviewRows([...stateRegistry], "2026-12-06", {
      includeStateDirectories: true,
    });
    const daycare = rows.filter((row) => (row.keywords ?? []).includes("daycare"));
    expect(daycare.map((row) => row.id).sort()).toEqual([
      "ia-child-care-business-incentive",
      "ia-early-childhood-continuum-of-care",
    ]);
    // Neither can be listed as open money; both are watch records instead.
    for (const row of daycare) {
      expect(hasPreviewFacts(row)).toBe(false);
      expect(isBetweenCyclesProgram(row)).toBe(true);
    }
    const open: PreviewProgram = {
      id: "open",
      title: "Open program",
      funder_name: null,
      funder: null,
      summary_text: null,
      deadline_text: null,
      amount_max: 50_000,
      close_date: "2027-12-20",
      is_rolling: false,
      states: ["IA"],
      scope_stated: true,
      origin: "curated",
      keywords: ["child care"],
    };
    expect(isBetweenCyclesProgram(open)).toBe(false);
  });

  it("keeps a program with a future open date out of the public preview until it opens", () => {
    const before = curatedPreviewRows(corporateRegistry, "2026-12-31").map((row) => row.id);
    expect(before).not.toContain("girlfuture-business-entrepreneurship-grant");
    const openingDay = curatedPreviewRows(corporateRegistry, "2027-01-01").map((row) => row.id);
    expect(openingDay).toContain("girlfuture-business-entrepreneurship-grant");
  });

  it("does not let a between-cycle program claim a deadline it was not given", () => {
    const rows = curatedPreviewRows([...stateRegistry], "2026-12-06", {
      includeStateDirectories: true,
    });
    const mn = rows.find((row) => row.id === "mn-step");
    expect(mn).toBeDefined();
    expect(mn?.close_date).toBeNull();
    expect(mn?.deadline_text).toBeTruthy();
  });
});
