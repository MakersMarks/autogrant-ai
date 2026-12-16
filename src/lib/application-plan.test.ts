import { beforeEach, describe, expect, it } from "vitest";
import {
  addTask,
  applicationPlanStorageKey,
  daysUntilDeadline,
  deadlineCountdown,
  emptyApplicationPlan,
  formatDeadline,
  MAX_APPLICATION_TASKS,
  nextOpenTask,
  parseApplicationPlan,
  readApplicationPlan,
  withOutcome,
  removeTask,
  saveApplicationPlan,
  toggleTask,
  withDeadline,
} from "./application-plan";

describe("application plan", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("adds, finds, toggles, and removes tasks in order", () => {
    let plan = emptyApplicationPlan();
    plan = addTask(plan, "  Request partner letter  ", "task-1");
    plan = addTask(plan, "Confirm budget", "task-2");

    expect(plan.tasks.map((task) => task.label)).toEqual([
      "Request partner letter",
      "Confirm budget",
    ]);
    expect(nextOpenTask(plan)?.id).toBe("task-1");

    plan = toggleTask(plan, "task-1");
    expect(nextOpenTask(plan)?.id).toBe("task-2");

    plan = removeTask(plan, "task-2");
    expect(nextOpenTask(plan)).toBeUndefined();
  });

  it("ignores blank labels and caps the list", () => {
    let plan = emptyApplicationPlan();
    plan = addTask(plan, "   ", "blank");
    expect(plan.tasks).toHaveLength(0);

    for (let index = 0; index < MAX_APPLICATION_TASKS + 2; index += 1) {
      plan = addTask(plan, `Task ${index}`, `task-${index}`);
    }
    expect(plan.tasks).toHaveLength(MAX_APPLICATION_TASKS);
  });

  it("sets and clears a real calendar deadline", () => {
    const withDate = withDeadline(emptyApplicationPlan(), "2026-12-15");
    expect(withDate.deadline).toBe("2026-12-15");
    expect(withDeadline(withDate, "2026-02-30").deadline).toBeUndefined();
    expect(withDeadline(withDate, "").deadline).toBeUndefined();
  });

  it("counts whole days until the deadline, including past dates", () => {
    const now = new Date(2026, 10, 30, 15, 45);
    expect(daysUntilDeadline("2026-12-01", now)).toBe(1);
    expect(daysUntilDeadline("2026-11-30", now)).toBe(0);
    expect(daysUntilDeadline("2026-11-25", now)).toBe(-5);
    expect(daysUntilDeadline("not-a-date", now)).toBeNull();
  });

  it("formats deadlines deterministically and names today correctly", () => {
    const now = new Date(2026, 10, 30, 15, 45);
    expect(formatDeadline("2026-12-15")).toBe("Dec 15, 2026");
    expect(deadlineCountdown("2026-11-30", now)).toBe("due today");
    expect(deadlineCountdown("2026-12-01", now)).toBe("1 day left");
    expect(deadlineCountdown("2026-12-15", now)).toBe("15 days left");
    expect(deadlineCountdown("2026-11-01", now)).toBe("past due");
  });

  it("persists per application and survives a reload", () => {
    let plan = withDeadline(emptyApplicationPlan(), "2027-01-10");
    plan = addTask(plan, "Send transcript", "task-1");
    saveApplicationPlan("application-a", plan);

    expect(window.localStorage.getItem(applicationPlanStorageKey("application-a"))).toContain(
      "Send transcript",
    );
    expect(readApplicationPlan("application-a")).toMatchObject({
      deadline: "2027-01-10",
      tasks: [{ id: "task-1", label: "Send transcript", done: false }],
    });
    expect(readApplicationPlan("application-b")).toEqual({ tasks: [] });
  });

  it("drops malformed stored values instead of throwing", () => {
    expect(parseApplicationPlan(null)).toEqual({ tasks: [] });
    expect(parseApplicationPlan({ deadline: "soon", tasks: [{ id: 1 }] })).toEqual({ tasks: [] });
    expect(
      parseApplicationPlan({
        deadline: "2026-13-01",
        tasks: [{ id: "a", label: "Keep me", done: true }, { nope: true }],
      }),
    ).toEqual({ tasks: [{ id: "a", label: "Keep me", done: true }] });

    window.localStorage.setItem(applicationPlanStorageKey("broken"), "{not json");
    expect(readApplicationPlan("broken")).toEqual({ tasks: [] });
  });
});

describe("post-submission record", () => {
  it("keeps a result, a debrief note and the next cycle date with the application", () => {
    const plan = withOutcome(
      { tasks: [] },
      {
        result: "lost",
        note: "Funder wanted two years of books; add them next time.",
        resubmitOn: "2027-03-01",
      },
    );
    saveApplicationPlan("app-outcome", plan);
    expect(readApplicationPlan("app-outcome").outcome).toEqual({
      result: "lost",
      note: "Funder wanted two years of books; add them next time.",
      decidedOn: expect.any(String) as unknown as string,
      resubmitOn: "2027-03-01",
    });
  });

  it("ignores a result the app does not write", () => {
    expect(readApplicationPlan("app-bad").outcome).toBeUndefined();
  });
});
