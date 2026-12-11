import { describe, expect, it } from "vitest";

import {
  buildApplicationPath,
  summarySavedForGrant,
  type ApplicationStepKey,
} from "@/lib/application-path";

const empty = {
  hasProfile: false,
  hasGrant: false,
  hasResearch: false,
  hasApplication: false,
  hasSummary: false,
  hasSubmitted: false,
  hasOutcome: false,
};

const statusOf = (steps: ReturnType<typeof buildApplicationPath>, key: ApplicationStepKey) =>
  steps.find((step) => step.key === key)?.status;

describe("buildApplicationPath", () => {
  it("starts at the profile and makes every later step wait", () => {
    const steps = buildApplicationPath(empty);

    expect(statusOf(steps, "profile")).toBe("current");
    expect(statusOf(steps, "grant")).toBe("next");
    expect(statusOf(steps, "research")).toBe("next");
    expect(statusOf(steps, "track")).toBe("next");
    expect(steps.filter((step) => step.status === "done")).toHaveLength(0);
  });

  it("moves to the grant after the profile is complete", () => {
    const steps = buildApplicationPath({ ...empty, hasProfile: true });

    expect(statusOf(steps, "profile")).toBe("done");
    expect(statusOf(steps, "grant")).toBe("current");
    expect(statusOf(steps, "research")).toBe("next");
    expect(statusOf(steps, "build")).toBe("next");
    expect(steps.filter((step) => step.status === "current")).toHaveLength(1);
  });

  it("puts funder research before the build", () => {
    const steps = buildApplicationPath({
      ...empty,
      hasProfile: true,
      hasGrant: true,
    });

    expect(statusOf(steps, "grant")).toBe("done");
    expect(statusOf(steps, "research")).toBe("current");
    expect(statusOf(steps, "build")).toBe("next");
    expect(statusOf(steps, "summary")).toBe("next");
  });

  it("puts the summary after the application is started", () => {
    const steps = buildApplicationPath({
      ...empty,
      hasProfile: true,
      hasGrant: true,
      hasResearch: true,
      hasApplication: true,
    });

    expect(statusOf(steps, "research")).toBe("done");
    expect(statusOf(steps, "build")).toBe("done");
    expect(statusOf(steps, "summary")).toBe("current");
    expect(statusOf(steps, "submit")).toBe("next");
    expect(steps.filter((step) => step.status === "done")).toHaveLength(4);
  });

  it("moves to submission after the summary is saved", () => {
    const steps = buildApplicationPath({
      ...empty,
      hasProfile: true,
      hasGrant: true,
      hasResearch: true,
      hasApplication: true,
      hasSummary: true,
    });

    expect(statusOf(steps, "summary")).toBe("done");
    expect(statusOf(steps, "submit")).toBe("current");
    expect(statusOf(steps, "track")).toBe("next");
  });

  it("moves to tracking after the application is marked submitted", () => {
    const steps = buildApplicationPath({
      ...empty,
      hasProfile: true,
      hasGrant: true,
      hasResearch: true,
      hasApplication: true,
      hasSummary: true,
      hasSubmitted: true,
    });

    expect(statusOf(steps, "submit")).toBe("done");
    expect(statusOf(steps, "track")).toBe("current");
    expect(steps.filter((step) => step.status === "current")).toHaveLength(1);
  });

  it("keeps a summary with its own grant when two applications exist", () => {
    const documents = [
      { grantId: "grant-a", slotKey: "summary-grant-a" },
      { grantId: "grant-a", slotKey: "budget-grant-a" },
      { grantId: "grant-b", slotKey: "budget-grant-b" },
    ];
    const base = {
      hasProfile: true,
      hasGrant: true,
      hasResearch: true,
      hasApplication: true,
      hasSummary: false,
      hasSubmitted: false,
      hasOutcome: false,
    };
    const grantA = buildApplicationPath({
      ...base,
      hasSummary: summarySavedForGrant(documents, "grant-a"),
    });
    const grantB = buildApplicationPath({
      ...base,
      hasSummary: summarySavedForGrant(documents, "grant-b"),
    });

    expect(statusOf(grantA, "summary")).toBe("done");
    expect(statusOf(grantA, "submit")).toBe("current");
    expect(statusOf(grantB, "summary")).toBe("current");
    expect(statusOf(grantB, "submit")).toBe("next");
  });

  it("does not count a summary that has no grant link", () => {
    expect(summarySavedForGrant([{ slotKey: "summary-legacy" }], "grant-a")).toBe(false);
  });

  it("marks every step done when an outcome is recorded", () => {
    const steps = buildApplicationPath({
      hasProfile: true,
      hasGrant: true,
      hasResearch: true,
      hasApplication: true,
      hasSummary: true,
      hasSubmitted: true,
      hasOutcome: true,
    });

    expect(steps.every((step) => step.status === "done")).toBe(true);
    expect(steps.filter((step) => step.status === "current")).toHaveLength(0);
  });

  it("does not show tracking as current while the summary is still missing", () => {
    const steps = buildApplicationPath({
      ...empty,
      hasProfile: true,
      hasGrant: true,
      hasResearch: true,
      hasApplication: true,
      hasSubmitted: true,
    });

    expect(statusOf(steps, "summary")).toBe("current");
    expect(statusOf(steps, "submit")).toBe("next");
    expect(statusOf(steps, "track")).toBe("next");
  });
});
