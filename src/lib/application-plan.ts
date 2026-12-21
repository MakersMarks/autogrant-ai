import type { BudgetInput } from "@/lib/budget";
import { daysUntil, isIsoDate } from "@/lib/grants/deadlines";
import { parsePlanFacts } from "@/lib/plan-facts";

function isPlanBudget(value: unknown): value is BudgetInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as BudgetInput;
  return Array.isArray(input.equipment) && Array.isArray(input.institutional);
}

export type ApplicationTask = { id: string; label: string; done: boolean };

export type ApplicationResult = "won" | "lost" | "withdrawn";

/** What happened after filing, and when the next round opens. */
export type ApplicationOutcome = {
  result?: ApplicationResult;
  /** The owner's own debrief note: what the funder said, what to change next time. */
  note?: string;
  /** The day the result was recorded. */
  decidedOn?: string;
  /** The next cycle date to resubmit for, when the funder names one. */
  resubmitOn?: string;
};

export type ApplicationSubmission = {
  /** Portal reference or receipt number typed by the founder. */
  confirmation?: string;
  /** The day the founder recorded the submission. */
  submittedOn?: string;
};

export type ApplicationPlan = {
  deadline?: string;
  tasks: ApplicationTask[];
  outcome?: ApplicationOutcome;
  /** Submission confirmation recorded after the founder filed on the portal. */
  submission?: ApplicationSubmission;
  /** Saved here so tracker edits never erase the budget stored in plan JSON. */
  budget?: BudgetInput;
  /** Verified interview answers as structured `Label: answer` fact lines. */
  facts?: string[];
};

const RESULTS: readonly ApplicationResult[] = ["won", "lost", "withdrawn"];

const STORAGE_PREFIX = "autogrant.applicationPlan.v1";
const MAX_TASK_ID = 120;
const MAX_TASK_LABEL = 200;
export const MAX_APPLICATION_TASKS = 50;
export const APPLICATION_PLANS_CHANGED_EVENT = "autogrant:application-plans-changed";

export function emptyApplicationPlan(): ApplicationPlan {
  return { tasks: [] };
}

export function applicationPlanStorageKey(applicationId: string) {
  return `${STORAGE_PREFIX}.${applicationId}`;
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
    typeof deadlineValue === "string" && isIsoDate(deadlineValue) ? deadlineValue : undefined;
  const outcome = parseOutcome(record["outcome"]);
  const submission = parseSubmission(record["submission"]);
  const budget = isPlanBudget(record["budget"]) ? record["budget"] : undefined;
  const facts = parsePlanFacts(record["facts"]);
  return {
    ...(deadline ? { deadline } : {}),
    tasks,
    ...(outcome ? { outcome } : {}),
    ...(submission ? { submission } : {}),
    ...(budget ? { budget } : {}),
    ...(facts.length ? { facts } : {}),
  };
}

/** Reads the saved submission log; empty or damaged values are dropped. */
export function parseSubmission(value: unknown): ApplicationSubmission | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const confirmation =
    typeof record["confirmation"] === "string" && record["confirmation"].trim()
      ? record["confirmation"].trim().slice(0, 160)
      : undefined;
  const submittedOn =
    typeof record["submittedOn"] === "string" && isIsoDate(record["submittedOn"])
      ? record["submittedOn"]
      : undefined;
  if (!confirmation && !submittedOn) return undefined;
  return {
    ...(confirmation ? { confirmation } : {}),
    ...(submittedOn ? { submittedOn } : {}),
  };
}

/** Log a portal submission in the plan used by the tracker calendar. */
export function withSubmission(
  plan: ApplicationPlan,
  confirmation: string,
  submittedOn = localToday(),
): ApplicationPlan {
  const record = parseSubmission({ confirmation, submittedOn: isIsoDate(submittedOn) ? submittedOn : localToday() });
  return { ...plan, ...(record ? { submission: record } : {}) };
}

/** Only the fields this app writes survive; a note is capped so the row stays small. */
export function parseOutcome(value: unknown): ApplicationOutcome | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const result = RESULTS.includes(record["result"] as ApplicationResult)
    ? (record["result"] as ApplicationResult)
    : undefined;
  const note =
    typeof record["note"] === "string" && record["note"].trim()
      ? record["note"].trim().slice(0, 1000)
      : undefined;
  const decidedOn =
    typeof record["decidedOn"] === "string" && isIsoDate(record["decidedOn"])
      ? record["decidedOn"]
      : undefined;
  const resubmitOn =
    typeof record["resubmitOn"] === "string" && isIsoDate(record["resubmitOn"])
      ? record["resubmitOn"]
      : undefined;
  if (!result && !note && !resubmitOn) return undefined;
  return {
    ...(result ? { result } : {}),
    ...(note ? { note } : {}),
    ...(decidedOn ? { decidedOn } : {}),
    ...(resubmitOn ? { resubmitOn } : {}),
  };
}

function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Save a result, a debrief note or the next cycle date without touching tasks. */
export function withOutcome(plan: ApplicationPlan, patch: ApplicationOutcome): ApplicationPlan {
  const raw = { ...plan.outcome, ...patch };
  // The day a result is first recorded is part of the record; a later edit
  // keeps the original day.
  const dated = raw.result && !raw.decidedOn ? { ...raw, decidedOn: localToday() } : raw;
  const merged = parseOutcome(dated);
  return { ...plan, ...(merged ? { outcome: merged } : {}) };
}

/** True when a plan carries a deadline, a task or a saved fact. */
export function hasApplicationPlan(plan: ApplicationPlan | null | undefined): boolean {
  return Boolean(
    plan && (plan.deadline || plan.tasks.length > 0 || (plan.facts?.length ?? 0) > 0),
  );
}

/** Drops the browser copy when the application row is deleted. */
export function clearApplicationPlan(applicationId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(applicationPlanStorageKey(applicationId));
  } catch {
    // Blocked storage leaves nothing to clean up.
  }
  window.dispatchEvent(new Event(APPLICATION_PLANS_CHANGED_EVENT));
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
        ...(plan.outcome ? { outcome: parseOutcome(plan.outcome) } : {}),
        ...(plan.submission ? { submission: parseSubmission(plan.submission) } : {}),
        ...(plan.budget ? { budget: plan.budget } : {}),
        ...((plan.facts?.length ?? 0) > 0 ? { facts: plan.facts } : {}),
      }),
    );
    window.dispatchEvent(new Event(APPLICATION_PLANS_CHANGED_EVENT));
  } catch {
    // A full or blocked storage area must not take the tracker down.
  }
}

/**
 * Saves the funder's stated close date onto a new application when the tracker
 * has no deadline yet. Descriptive deadlines such as "Rolling" are ignored
 * rather than guessed at.
 */
export function seedApplicationDeadline(
  applicationId: string,
  rawDeadline: string | null | undefined,
): boolean {
  const deadline = rawDeadline?.trim() ?? "";
  if (!isIsoDate(deadline)) return false;
  const plan = readApplicationPlan(applicationId);
  if (plan.deadline) return false;
  saveApplicationPlan(applicationId, { ...plan, deadline });
  return true;
}

/**
 * Seeds only when the server just created the application. Re-saving an
 * existing application never restores a deadline the applicant cleared.
 */
export function seedDeadlineOnCreate(
  previousApplicationId: string | null | undefined,
  newApplicationId: string | null | undefined,
  rawDeadline: string | null | undefined,
): boolean {
  if (previousApplicationId || !newApplicationId) return false;
  return seedApplicationDeadline(newApplicationId, rawDeadline);
}

export function withDeadline(plan: ApplicationPlan, value: string): ApplicationPlan {
  const deadline = value.trim();
  if (!isIsoDate(deadline)) {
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
  if (!isIsoDate(deadline)) return deadline;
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
export const daysUntilDeadline = daysUntil;
