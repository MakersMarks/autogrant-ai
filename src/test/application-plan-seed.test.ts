import { beforeEach, describe, expect, it } from "vitest";

import {
  APPLICATION_PLANS_CHANGED_EVENT,
  readApplicationPlan,
  saveApplicationPlan,
  seedApplicationDeadline,
  seedDeadlineOnCreate,
} from "@/lib/application-plan";

beforeEach(() => {
  window.localStorage.clear();
});

describe("seedApplicationDeadline", () => {
  it("saves a real funder close date on a new application", () => {
    expect(seedApplicationDeadline("app-1", "2030-01-15")).toBe(true);
    expect(readApplicationPlan("app-1").deadline).toBe("2030-01-15");
  });

  it("never overwrites a deadline the applicant already set", () => {
    saveApplicationPlan("app-1", { deadline: "2029-12-01", tasks: [] });

    expect(seedApplicationDeadline("app-1", "2030-01-15")).toBe(false);
    expect(readApplicationPlan("app-1").deadline).toBe("2029-12-01");
  });

  it("ignores rolling, descriptive and impossible dates", () => {
    for (const value of ["Rolling", "Check current cycle", "2030-02-30", "", null, undefined]) {
      expect(seedApplicationDeadline("app-2", value), String(value)).toBe(false);
    }
    expect(readApplicationPlan("app-2").deadline).toBeUndefined();
  });

  it("seeds only when the server created the application in this save", () => {
    expect(seedDeadlineOnCreate(undefined, "app-4", "2030-04-01")).toBe(true);
    expect(readApplicationPlan("app-4").deadline).toBe("2030-04-01");

    expect(seedDeadlineOnCreate("app-4", "app-4", "2030-05-01")).toBe(false);
    expect(readApplicationPlan("app-4").deadline).toBe("2030-04-01");

    expect(seedDeadlineOnCreate(undefined, undefined, "2030-04-01")).toBe(false);
  });

  it("does not restore a deadline the applicant cleared on an existing application", () => {
    saveApplicationPlan("app-5", { tasks: [] });

    expect(seedDeadlineOnCreate("app-5", "app-5", "2030-05-01")).toBe(false);
    expect(readApplicationPlan("app-5").deadline).toBeUndefined();
  });

  it("announces the change so the dashboard and calendar refresh", () => {
    let events = 0;
    const listener = () => {
      events += 1;
    };
    window.addEventListener(APPLICATION_PLANS_CHANGED_EVENT, listener);

    expect(seedApplicationDeadline("app-3", "2030-03-01")).toBe(true);

    window.removeEventListener(APPLICATION_PLANS_CHANGED_EVENT, listener);
    expect(events).toBe(1);
  });
});
