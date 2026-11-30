import { describe, expect, it } from "vitest";
import {
  businessStageFromLifecycle,
  isStageOptionValue,
  stageOptionForStage,
} from "@/lib/business-stage";

describe("business stage mapping", () => {
  it.each([
    ["Idea / Pre-Launch", "pre_launch"],
    ["New Startup / Creator (Under 1 Year)", "pre_launch"],
    ["Early-stage startup", "pre_launch"],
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

  it("recognizes only the two stage-selector labels", () => {
    expect(isStageOptionValue("Idea / Pre-Launch Founder")).toBe(true);
    expect(isStageOptionValue("Established Operating Business")).toBe(true);
    expect(isStageOptionValue("Sole Proprietor / Creator")).toBe(false);
    expect(isStageOptionValue("Idea / Pre-Launch")).toBe(false);
  });

  it("maps a stage to the selector option without using a legal entity", () => {
    expect(stageOptionForStage("pre_launch")).toBe("Idea / Pre-Launch Founder");
    expect(stageOptionForStage("established")).toBe("Established Operating Business");
    expect(stageOptionForStage(null)).toBe("Established Operating Business");
  });
});
