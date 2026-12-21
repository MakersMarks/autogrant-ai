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
  /** Evidence tasks: immediate self-service upload vs long-lead third party. */
  leadTime?: "immediate" | "long_lead" | undefined;
};

export type NoticeTaskInput = {
  /** The funder's close date, ISO, when it posts one. */
  deadline?: string | null | undefined;
  /** Documents the notice says to draft. */
  documents?: readonly { label: string }[] | undefined;
  /** Evidence the notice says to attach. */
  evidence?:
    | readonly {
        name: string;
        mandatory: boolean;
        /** Long-lead items need someone else, so they start earlier. */
        leadTime?: "immediate" | "long_lead" | undefined;
      }[]
    | undefined;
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

import { SAM_REGISTRATION_UI_VISIBLE } from "@/lib/grants/sam-registration";

export function buildNoticeTasks(
  input: NoticeTaskInput,
  options: { includeSam?: boolean } = {},
): NoticeTask[] {
  const includeSam = options.includeSam ?? SAM_REGISTRATION_UI_VISIBLE;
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

  if (includeSam && HAS(text, /\bsam\.gov\b|\bunique entity id\b|\buei\b/)) {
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
      hint: includeSam
        ? "The portal asks for your legal name, address and UEI exactly as registered."
        : "The portal asks for your legal name and address exactly as registered.",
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
      leadTime: "long_lead",
    });
  }
  const matchNotRequired =
    /\bno\s+(?:cash\s+)?(?:cost[- ]?share|matching(?:\s+funds)?|match)\b|\b(?:cost[- ]?share|matching funds|match)\b[^.]{0,25}\b(?:is|are)?\s*(?:not|isn't|aren't)\s+(?:required|needed)\b/iu.test(
      text,
    );
  const matchRequired =
    input.costShare === true ||
    (input.costShare !== false && !matchNotRequired && HAS(text, /cost[- ]share|\bmatch\b/));
  if (matchRequired) {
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
    // A letter from a partner or a vendor quote waits on another person. It
    // gets an earlier due date so a founder never leaves it for the last week.
    const longLead = item.leadTime === "long_lead";
    const dueDate = longLead ? due(deadline, 14, today) : due(deadline, 6, today);
    add({
      key: `evidence:${item.name.toLowerCase().slice(0, 80)}`,
      label: longLead ? `Request ${item.name} now` : `Attach ${item.name}`,
      kind: "evidence",
      hint: longLead
        ? "Another person or company must prepare this. Ask them now, then upload the signed file to the Vault."
        : "Upload it to the Vault first, so the package and the portal carry the same file.",
      ...(dueDate ? { dueDate } : {}),
      required: true,
      leadTime: longLead ? "long_lead" : "immediate",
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
/* How to file, in general terms.                                      */
/* ------------------------------------------------------------------ */

export type FilingStep = { title: string; detail: string };

export type FilingGuide = {
  /** The portal the notice names, or a plain phrase when it names none. */
  portal: string;
  /** True only when the notice's own text names the portal. */
  namedInNotice: boolean;
  /** The funder's own page for this program, when the record carries one. */
  portalUrl?: string;
  steps: FilingStep[];
  /** The funder's close date, when the funder posted one. */
  closeDate?: string;
};

/**
 * The steps between a finished package and a filed application.
 *
 * The steps are general on purpose. Only the portal name comes from the data:
 * the notice's own words. A notice that names no portal gets no portal name,
 * because a wrong portal is worse than a plain instruction.
 */
/** Only an http(s) address is ever linked. */
function safeHttpUrl(value: string | null | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function buildFilingGuide(input: {
  noticeText?: string | null | undefined;
  deadline?: string | null | undefined;
  /** The funder's page from the directory row, so the founder does not search for it. */
  portalUrl?: string | null | undefined;
}): FilingGuide {
  const text = (input.noticeText ?? "").toLowerCase();
  const named = /grants\.gov/.test(text)
    ? "Grants.gov"
    : /research\.gov/.test(text)
      ? "Research.gov"
      : null;
  const portal = named ?? "the funder's portal";
  const closeDate = input.deadline?.slice(0, 10);
  const portalUrl = safeHttpUrl(input.portalUrl);

  const steps: FilingStep[] = [
    {
      title: `Open ${portal}`,
      detail: named
        ? "Sign in with the account the notice names. Keep the same browser open until you submit."
        : "Open the page the funder gives for applications. If you cannot find it, ask the funder's contact before the close date.",
    },
    {
      title: named === "Grants.gov" ? "Create or open a Workspace" : "Start the application",
      detail:
        named === "Grants.gov"
          ? "A Workspace holds one application. Add the forms the notice lists, and nothing the notice does not ask for."
          : "Start a new application for this program. Add the forms the notice lists.",
    },
    {
      title: "Attach the finished files",
      detail:
        "Upload the documents and evidence from this package, in the file type the notice asks for. Open each file after upload and check the pages.",
    },
    {
      title: "Fill the portal's own fields",
      detail:
        "Enter the legal name, address, budget and identifiers the form asks for. Copy them from your profile, so they match your documents.",
    },
    {
      title: "Run the portal's check",
      detail:
        "Fix every error the portal reports. Read the notice again for limits, signatures and required attachments.",
    },
    {
      title: "Submit and save the confirmation",
      detail:
        "Only you can submit. Save the confirmation page or number, then mark this task done in the tracker.",
    },
  ];

  return {
    portal,
    namedInNotice: named !== null,
    steps,
    ...(portalUrl ? { portalUrl } : {}),
    ...(closeDate ? { closeDate } : {}),
  };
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
          ...(task["leadTime"] === "immediate" || task["leadTime"] === "long_lead"
            ? { leadTime: task["leadTime"] }
            : {}),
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
