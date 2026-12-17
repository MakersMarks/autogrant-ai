import { describe, expect, it } from "vitest";
import {
  businessStageFromLifecycle,
  isStageOptionValue,
  stageOptionForStage,
} from "@/lib/business-stage";

describe("business stage mapping", () => {
  it.each([
    ["Idea / Pre-Launch", "pre_launch"],
    ["New Startup / Creator (Under 1 Year)", "early_business"],
    ["Early-stage startup", "early_business"],
    ["Operating for 1 year or less", "early_business"],
    ["Operating for more than 1 year", "established"],
    ["Operating business", "established"],
    ["Growth / Expansion", "established"],
    ["Established Operating Business", "established"],
  ] as const)("maps %s to %s", (lifecycle, expected) => {
    expect(businessStageFromLifecycle(lifecycle)).toBe(expected);
  });

  it("does not guess when no lifecycle is saved", () => {
    expect(businessStageFromLifecycle("")).toBeNull();
    expect(businessStageFromLifecycle(null)).toBeNull();
    expect(businessStageFromLifecycle(undefined)).toBeNull();
  });

  it("does not treat a legal entity as a lifecycle stage", () => {
    expect(businessStageFromLifecycle("Sole Proprietor / Creator")).toBeNull();
    expect(businessStageFromLifecycle("LLC / Corp registered")).toBeNull();
  });

  it("recognizes only the stage-selector labels", () => {
    expect(isStageOptionValue("Idea / Pre-Launch Founder")).toBe(true);
    expect(isStageOptionValue("Early Business")).toBe(true);
    expect(isStageOptionValue("Established Operating Business")).toBe(true);
    expect(isStageOptionValue("Sole Proprietor / Creator")).toBe(false);
    expect(isStageOptionValue("Idea / Pre-Launch")).toBe(false);
  });

  it("maps a stage to the selector option without using a legal entity", () => {
    expect(stageOptionForStage("pre_launch")).toBe("Idea / Pre-Launch Founder");
    expect(stageOptionForStage("early_business")).toBe("Early Business");
    expect(stageOptionForStage("established")).toBe("Established Operating Business");
    expect(stageOptionForStage(null)).toBe("Established Operating Business");
  });
});
