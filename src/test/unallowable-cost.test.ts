import { describe, expect, it } from "vitest";

import { unallowableCostFindings, unallowableSummary } from "@/lib/budget/unallowable";

describe("unallowable cost check", () => {
  it("finds alcohol, lobbying and fines on a real budget line", () => {
    const findings = unallowableCostFindings([
      { label: "Opening reception with beer and wine", amount: 800 },
      { label: "Lobbying the state legislature", amount: 1_500 },
      { label: "Parking fine", amount: 60 },
      { label: "Styling chair", amount: 469 },
    ]);
    expect(findings.map((finding) => finding.rule)).toEqual([
      "Alcohol",
      "Lobbying",
      "Fines and penalties",
    ]);
    expect(findings.every((finding) => finding.detail.length > 20)).toBe(true);
  });

  it("finds entertainment, donations and personal costs, but not a gift shop", () => {
    const findings = unallowableCostFindings([
      { label: "Concert tickets for the launch party", amount: 400 },
      { label: "Charitable donation to the food bank", amount: 250 },
      { label: "Personal vehicle payment", amount: 600 },
      { label: "Gift shop inventory", amount: 900 },
    ]);
    expect(findings.map((finding) => finding.rule)).toEqual([
      "Entertainment",
      "Contributions and gifts",
      "Personal expenses",
    ]);
  });

  it("ignores a blank or zero line, because nothing is being charged", () => {
    expect(
      unallowableCostFindings([
        { label: "Alcohol", amount: 0 },
        { label: "", amount: 500 },
      ]),
    ).toEqual([]);
  });

  it("applies an exclusion the funder's own rules name", () => {
    const findings = unallowableCostFindings(
      [{ label: "Furniture for the waiting room", amount: 1_200 }],
      ["furniture"],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe("Funder rule");
    expect(findings[0]?.detail).toContain("furniture");
  });

  it("matches a funder exclusion by its meaningful words, not only the full phrase", () => {
    const findings = unallowableCostFindings(
      [
        { label: "Debt refinancing Bank loan", amount: 5_000 },
        { label: "Staff salaries Payroll", amount: 12_000 },
      ],
      ["general operating salaries", "debt refinancing"],
    );
    const funder = findings.filter((finding) => finding.rule === "Funder rule");
    expect(funder).toHaveLength(2);
    expect(funder.map((finding) => finding.label)).toEqual([
      "Debt refinancing Bank loan",
      "Staff salaries Payroll",
    ]);
  });

  it("does not repeat the same finding twice", () => {
    const findings = unallowableCostFindings([
      { label: "Beer", amount: 100 },
      { label: "Beer", amount: 200 },
    ]);
    expect(findings).toHaveLength(1);
  });

  it("writes one sentence for the top of the budget", () => {
    expect(unallowableSummary([])).toBe("");
    const summary = unallowableSummary(unallowableCostFindings([{ label: "Wine", amount: 50 }]));
    expect(summary).toContain("1 budget line");
    expect(summary).toContain("Alcohol");
  });
});
