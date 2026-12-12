/**
 * The work between a finished draft and a filed application.
 *
 * A clean PDF does not win money. The founder still has to hold a SAM.gov
 * registration, sign the forms, collect the letters, keep inside the notice's
 * limits, prove the match, and file on the funder's portal. This module turns
 * the requirements AutoGrant already read from the notice into tasks with a due
 * date, so the last week is a list, not a surprise.
 *
 * Every task comes from the notice itself: a registration named in its text, a
 * document it requires, a limit it sets. Nothing is invented, and a task with no
 * stated parent gets no date.
 */

export type NoticeTaskKind =
  "registration" | "form" | "letter" | "evidence" | "limit" | "document" | "budget" | "submit";

export type NoticeTask = {
  /** Stable across reloads, so a ticked task stays ticked. */
  key: string;
  label: string;
  kind: NoticeTaskKind;
  /** One line on what "done" means. */
  hint: string;
  /** A real calendar day, only when the notice gives a deadline to work back from. */
  dueDate?: string | undefined;
  required: boolean;
};

export type NoticeTaskInput = {
  /** The funder's close date, ISO, when it posts one. */
  deadline?: string | null | undefined;
  /** Documents the notice says to draft. */
  documents?: readonly { label: string }[] | undefined;
  /** Evidence the notice says to attach. */
  evidence?: readonly { name: string; mandatory: boolean }[] | undefined;
  wordLimits?: Readonly<Record<string, number>> | undefined;
  pageLimits?: Readonly<Record<string, number>> | undefined;
  budgetRequired?: boolean | undefined;
  /** The funder's own text, already read. Used to spot registrations and forms. */
  noticeText?: string | undefined;
  costShare?: boolean | undefined;
  /** ISO day for the "is this date already past" test. */
  today?: string | undefined;
};

const DAY = 86_400_000;

export function isoToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function shift(deadline: string, days: number): string | undefined {
  const time = Date.parse(`${deadline}T12:00:00Z`);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time - days * DAY).toISOString().slice(0, 10);
}

/** A due date is only shown when it has not already passed. */
function due(deadline: string | null | undefined, days: number, today: string): string | undefined {
  if (!deadline) return undefined;
  const value = shift(deadline, days);
  if (!value) return undefined;
  return value >= today ? value : undefined;
}

const HAS = (text: string, pattern: RegExp) => pattern.test(text);

export function buildNoticeTasks(input: NoticeTaskInput): NoticeTask[] {
  const text = (input.noticeText ?? "").toLowerCase();
  const today = input.today ?? isoToday();
  const deadline = input.deadline?.slice(0, 10) ?? null;
  const tasks: NoticeTask[] = [];
  const seen = new Set<string>();
  const add = (task: NoticeTask) => {
    if (seen.has(task.key)) return;
    seen.add(task.key);
    tasks.push(task);
  };

  if (HAS(text, /\bsam\.gov\b|\bunique entity id\b|\buei\b/)) {
    add({
      key: "registration:sam",
      label: "Activate SAM.gov registration and keep the UEI handy",
      kind: "registration",
      hint: "Registration takes weeks. Start now; the portal will not accept a filing without it.",
      ...(due(deadline, 21, today) ? { dueDate: due(deadline, 21, today) } : {}),
      required: true,
    });
  }
  if (HAS(text, /grants\.gov|research\.gov|workspace/)) {
    add({
      key: "registration:portal",
      label: "Open the funder's portal account and start the form",
      kind: "registration",
      hint: "Some portals close a form early. Open it before you write the last document.",
      ...(due(deadline, 18, today) ? { dueDate: due(deadline, 18, today) } : {}),
      required: true,
    });
  }

  if (HAS(text, /\bsf[- ]?424a\b/)) {
    add({
      key: "form:sf424a",
      label: "Complete the budget form (SF-424A)",
      kind: "form",
      hint: "Fill the official form in the portal. The exported worksheet is not a substitute.",
      ...(due(deadline, 7, today) ? { dueDate: due(deadline, 7, today) } : {}),
      required: true,
    });
  }
  if (HAS(text, /\bsf[- ]?424\b/)) {
    add({
      key: "form:sf424",
      label: "Complete the application form (SF-424)",
      kind: "form",
      hint: "The portal asks for your legal name, address and UEI exactly as registered.",
      ...(due(deadline, 7, today) ? { dueDate: due(deadline, 7, today) } : {}),
      required: true,
    });
  }
  if (HAS(text, /\bw-?9\b/)) {
    add({
      key: "form:w9",
      label: "Sign and attach the W-9",
      kind: "form",
      hint: "The name and EIN must match the tax records.",
      ...(due(deadline, 5, today) ? { dueDate: due(deadline, 5, today) } : {}),
      required: true,
    });
  }
  if (HAS(text, /letters? of (support|commitment|recommendation)/)) {
    add({
      key: "letter:support",
      label: "Collect the signed letters of support",
      kind: "letter",
      hint: "Ask each partner in writing, give them the programme name and deadline, and keep the signed PDF.",
      ...(due(deadline, 10, today) ? { dueDate: due(deadline, 10, today) } : {}),
      required: true,
    });
  }
  if (input.costShare || HAS(text, /cost[- ]share|\bmatch\b/)) {
    add({
      key: "evidence:match",
      label: "Show where the match or cost share comes from",
      kind: "evidence",
      hint: "A bank statement, a board pledge or a signed commitment letter. Reviewers check this.",
      ...(due(deadline, 8, today) ? { dueDate: due(deadline, 8, today) } : {}),
      required: true,
    });
  }

  for (const item of input.evidence ?? []) {
    if (!item.mandatory) continue;
    add({
      key: `evidence:${item.name.toLowerCase().slice(0, 80)}`,
      label: `Attach ${item.name}`,
      kind: "evidence",
      hint: "Upload it to the Vault first, so the package and the portal carry the same file.",
      ...(due(deadline, 6, today) ? { dueDate: due(deadline, 6, today) } : {}),
      required: true,
    });
  }

  for (const document of input.documents ?? []) {
    add({
      key: `document:${document.label.toLowerCase().slice(0, 80)}`,
      label: `Finish and export ${document.label}`,
      kind: "document",
      hint: "Fill every bracket, then run the standards check before you export.",
      ...(due(deadline, 4, today) ? { dueDate: due(deadline, 4, today) } : {}),
      required: true,
    });
  }

  if (input.budgetRequired) {
    add({
      key: "budget:main",
      label: "Complete the budget and its justification",
      kind: "budget",
      hint: "Stay inside the funder's cap and show the match where one is required.",
      ...(due(deadline, 4, today) ? { dueDate: due(deadline, 4, today) } : {}),
      required: true,
    });
  }

  for (const [section, words] of Object.entries(input.wordLimits ?? {})) {
    if (!Number.isFinite(words) || words <= 0) continue;
    add({
      key: `limit:words:${section.toLowerCase()}`,
      label: `Keep “${section}” within ${words.toLocaleString("en-US")} words`,
      kind: "limit",
      hint: "The portal cuts the text at the limit. Check the count after the last edit.",
      ...(due(deadline, 2, today) ? { dueDate: due(deadline, 2, today) } : {}),
      required: false,
    });
  }
  for (const [section, pages] of Object.entries(input.pageLimits ?? {})) {
    if (!Number.isFinite(pages) || pages <= 0) continue;
    add({
      key: `limit:pages:${section.toLowerCase()}`,
      label: `Keep “${section}” within ${pages} page${pages === 1 ? "" : "s"}`,
      kind: "limit",
      hint: "Reviewers stop reading at the limit, so the last page must still matter.",
      ...(due(deadline, 2, today) ? { dueDate: due(deadline, 2, today) } : {}),
      required: false,
    });
  }

  add({
    key: "submit:portal",
    label: "File on the funder's portal and save the confirmation",
    kind: "submit",
    hint: "Only you can click Submit. Keep the receipt number in the tracker.",
    ...(due(deadline, 0, today) ? { dueDate: due(deadline, 0, today) } : {}),
    required: true,
  });

  return tasks.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
}

/* ------------------------------------------------------------------ */
/* Progress, kept per programme so a ticked task survives a reload.    */
/* ------------------------------------------------------------------ */

const STORAGE_PREFIX = "autogrant.noticeTasks.v1";

export function noticeTaskStorageKey(grantId: string): string {
  return `${STORAGE_PREFIX}.${grantId}`;
}

export type NoticeTaskProgress = Record<string, boolean>;

export function parseTaskProgress(value: unknown): NoticeTaskProgress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: NoticeTaskProgress = {};
  for (const [key, done] of Object.entries(value as Record<string, unknown>)) {
    if (key.length <= 160 && done === true) out[key] = true;
  }
  return out;
}

export function readTaskProgress(grantId: string): NoticeTaskProgress {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(noticeTaskStorageKey(grantId));
    return raw ? parseTaskProgress(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function writeTaskProgress(grantId: string, progress: NoticeTaskProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(noticeTaskStorageKey(grantId), JSON.stringify(progress));
  } catch {
    // Blocked storage must not stop the checklist.
  }
}

/*
 * A snapshot of the generated tasks, so the tracker can block "ready" without
 * re-reading the notice. Written when the studio builds the list.
 */
const SNAPSHOT_PREFIX = "autogrant.noticeTasks.snapshot.v1";

export function writeTaskSnapshot(grantId: string, tasks: readonly NoticeTask[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${SNAPSHOT_PREFIX}.${grantId}`, JSON.stringify(tasks));
  } catch {
    // Blocked storage leaves the tracker without a block; it never hides work.
  }
}

export function readTaskSnapshot(grantId: string): NoticeTask[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${SNAPSHOT_PREFIX}.${grantId}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const task = value as Record<string, unknown>;
      if (typeof task["key"] !== "string" || typeof task["label"] !== "string") return [];
      return [
        {
          key: task["key"],
          label: task["label"],
          kind:
            typeof task["kind"] === "string" ? (task["kind"] as NoticeTask["kind"]) : "document",
          hint: typeof task["hint"] === "string" ? task["hint"] : "",
          ...(typeof task["dueDate"] === "string" ? { dueDate: task["dueDate"] } : {}),
          required: task["required"] === true,
        },
      ];
    });
  } catch {
    return [];
  }
}

/** Required tasks still open. Limits are advisory, so they never block. */
export function openRequiredTasks(
  tasks: readonly NoticeTask[],
  progress: NoticeTaskProgress,
): NoticeTask[] {
  return tasks.filter((task) => task.required && !progress[task.key]);
}
