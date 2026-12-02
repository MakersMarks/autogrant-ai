import { describe, expect, it } from "vitest";

import { buildNonDilutivePlan, type NonDilutiveProfile } from "@/lib/non-dilutive-funding";

const BASE = {
  location: "Cedar Rapids, IA",
  lifecycleStage: "Established Business (1+ Years)",
  fundingPurpose: "Equipment & Machinery",
} satisfies Partial<NonDilutiveProfile>;

describe("non-dilutive funding plans", () => {
  it("plans a bakery with grants and prizes only", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      industry: "Bakery",
      fundingGoal: "$60,000",
      entityType: "LLC / Corp registered",
    });
    expect(plan.archetype).toBe("main_street");
    expect(
      plan.instruments.every((item) => item.repayable === false && item.dilutive === false),
    ).toBe(true);
    const ids = plan.instruments.map((instrument) => instrument.id);
    expect(ids).toContain("matched-grants");
    expect(ids).toContain("sbdc");
    expect(ids).not.toContain("sba-7a");
    expect(ids).not.toContain("ustda");
    expect(plan.excluded.map((item) => item.name).join(" ")).toMatch(/SBA 7\(a\)/);
    expect(plan.uses.find((use) => use.purpose === "The whole project")?.fit).toMatch(
      /Not available/i,
    );
  });

  it("puts SBIR/STTR first for a software company and never offers equity", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      industry: "Software",
      fundingGoal: "$500,000",
      entityType: "LLC / Corp registered",
    });
    expect(plan.archetype).toBe("innovation");
    expect(plan.instruments[0]?.id).toBe("sbir");
    expect(plan.instruments[0]?.priority).toBe("primary");
    expect(
      plan.instruments.every((item) => item.repayable === false && item.dilutive === false),
    ).toBe(true);
    expect(plan.excluded.map((item) => item.name).join(" ")).toMatch(/Strategic equity/);
  });

  it("treats a nonprofit as grant-funded and does not offer a loan", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      industry: "Youth mentoring",
      fundingGoal: "$150,000",
      entityType: "501(c)(3) Nonprofit",
    });
    expect(plan.archetype).toBe("nonprofit");
    expect(plan.instruments.map((instrument) => instrument.id)).toContain("foundation-grants");
    expect(plan.instruments.map((instrument) => instrument.id)).not.toContain("sbir");
    expect(
      plan.instruments.every((item) => item.repayable === false && item.dilutive === false),
    ).toBe(true);
    expect(plan.excluded.map((item) => item.name).join(" ")).toMatch(/SBA 7\(a\)/);
  });

  it("does not claim a country for a domestic-only project", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      industry: "Auto repair",
      fundingGoal: "$80,000",
      entityType: "LLC / Corp registered",
    });
    expect(plan.archetype).toBe("services");
    expect(plan.overseasProject).toBeNull();
    expect(plan.instruments.map((instrument) => instrument.id)).not.toContain("ustda");
  });

  it("does not offer the overseas study grant to a domestic mine", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      location: "Elko, NV",
      industry: "Gold mining",
      fundingGoal: "$2,000,000",
      entityType: "LLC / Corp registered",
    });
    expect(plan.archetype).toBe("capital_intensive");
    expect(plan.overseasProject).toBeNull();
    expect(plan.instruments.map((instrument) => instrument.id)).not.toContain("ustda");
    expect(plan.uses[0]?.fit).toMatch(/Not available/i);
    expect(plan.excluded.map((item) => item.name).join(" ")).not.toMatch(/Iowa SSBCI/);
    expect(
      plan.instruments.every((item) => item.repayable === false && item.dilutive === false),
    ).toBe(true);
  });

  it("sends a Davenport business to the statewide SBDC, not the Cedar Rapids center", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      location: "Davenport, IA",
      industry: "Bakery",
      fundingGoal: "$60,000",
      entityType: "LLC / Corp registered",
    });
    expect(plan.localHelp?.url).toBe("https://iowasbdc.org/locations/");
  });

  it("keeps the plan useful when the funding goal is blank", () => {
    const plan = buildNonDilutivePlan({
      ...BASE,
      industry: "Bakery",
      fundingGoal: "",
      entityType: "LLC / Corp registered",
    });
    expect(plan.targetAmount).toBeNull();
    expect(plan.uses).toHaveLength(4);
    expect(plan.instruments.length).toBeGreaterThan(0);
  });
});
