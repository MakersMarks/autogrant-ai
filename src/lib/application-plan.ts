export type ApplicationTask = { id: string; label: string; done: boolean };
export type ApplicationPlan = { deadline?: string; tasks: ApplicationTask[] };

const STORAGE_PREFIX = "autogrant.applicationPlan.v1";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TASK_ID = 120;
const MAX_TASK_LABEL = 200;
export const MAX_APPLICATION_TASKS = 50;

export function emptyApplicationPlan(): ApplicationPlan {
  return { tasks: [] };
}

export function applicationPlanStorageKey(applicationId: string) {
  return `${STORAGE_PREFIX}.${applicationId}`;
}

function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year!, month! - 1, day!);
  return date.getFullYear() === year && date.getMonth() === month! - 1 && date.getDate() === day;
}

function isApplicationTask(value: unknown): value is ApplicationTask {
  if (!value || typeof value !== "object") return false;
  const task = value as Record<string, unknown>;
  return (
    typeof task["id"] === "string" &&
    typeof task["label"] === "string" &&
    typeof task["done"] === "boolean"
  );
}

/** Reads only the shapes this app writes; damaged or foreign values become an empty plan. */
export function parseApplicationPlan(value: unknown): ApplicationPlan {
  if (!value || typeof value !== "object") return emptyApplicationPlan();
  const record = value as Record<string, unknown>;
  const tasks = Array.isArray(record["tasks"])
    ? record["tasks"]
        .filter(isApplicationTask)
        .slice(0, MAX_APPLICATION_TASKS)
        .map((task) => ({
          id: task.id.slice(0, MAX_TASK_ID),
          label: task.label.slice(0, MAX_TASK_LABEL),
          done: task.done,
        }))
    : [];
  const deadlineValue = record["deadline"];
  const deadline =
    typeof deadlineValue === "string" && isValidDate(deadlineValue) ? deadlineValue : undefined;
  return { ...(deadline ? { deadline } : {}), tasks };
}

export function readApplicationPlan(applicationId: string): ApplicationPlan {
  if (typeof window === "undefined") return emptyApplicationPlan();
  try {
    const raw = window.localStorage.getItem(applicationPlanStorageKey(applicationId));
    return raw ? parseApplicationPlan(JSON.parse(raw)) : emptyApplicationPlan();
  } catch {
    return emptyApplicationPlan();
  }
}

export function saveApplicationPlan(applicationId: string, plan: ApplicationPlan): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      applicationPlanStorageKey(applicationId),
      JSON.stringify({
        ...(plan.deadline ? { deadline: plan.deadline } : {}),
        tasks: plan.tasks.slice(0, MAX_APPLICATION_TASKS),
      }),
    );
  } catch {
    // A full or blocked storage area must not take the tracker down.
  }
}

export function withDeadline(plan: ApplicationPlan, value: string): ApplicationPlan {
  const deadline = value.trim();
  if (!isValidDate(deadline)) {
    const rest = { ...plan };
    delete rest.deadline;
    return rest;
  }
  return { ...plan, deadline };
}

export function addTask(plan: ApplicationPlan, label: string, id: string): ApplicationPlan {
  const trimmed = label.trim().slice(0, MAX_TASK_LABEL);
  if (!trimmed || plan.tasks.length >= MAX_APPLICATION_TASKS) return plan;
  return {
    ...plan,
    tasks: [...plan.tasks, { id: id.slice(0, MAX_TASK_ID), label: trimmed, done: false }],
  };
}

export function toggleTask(plan: ApplicationPlan, taskId: string): ApplicationPlan {
  return {
    ...plan,
    tasks: plan.tasks.map((task) => (task.id === taskId ? { ...task, done: !task.done } : task)),
  };
}

export function removeTask(plan: ApplicationPlan, taskId: string): ApplicationPlan {
  return { ...plan, tasks: plan.tasks.filter((task) => task.id !== taskId) };
}

export function nextOpenTask(plan: ApplicationPlan): ApplicationTask | undefined {
  return plan.tasks.find((task) => !task.done);
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Locale-independent so the server and every browser render the same date. */
export function formatDeadline(deadline: string): string {
  if (!isValidDate(deadline)) return deadline;
  const [year, month, day] = deadline.split("-").map(Number);
  return `${MONTH_NAMES[month! - 1]} ${day}, ${year}`;
}

export function deadlineCountdown(deadline: string, now = new Date()): string {
  const days = daysUntilDeadline(deadline, now);
  if (days === null) return "";
  if (days < 0) return "past due";
  if (days === 0) return "due today";
  if (days === 1) return "1 day left";
  return `${days} days left`;
}

/** Whole calendar days from today until the deadline; negative when it has passed. */
export function daysUntilDeadline(deadline: string, now = new Date()): number | null {
  if (!isValidDate(deadline)) return null;
  const [year, month, day] = deadline.split("-").map(Number);
  const due = new Date(year!, month! - 1, day!);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}
