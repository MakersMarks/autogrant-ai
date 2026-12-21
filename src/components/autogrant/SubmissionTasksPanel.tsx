import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Check } from "lucide-react";
import {
  buildFilingGuide,
  buildNoticeTasks,
  isoToday,
  openRequiredTasks,
  readTaskProgress,
  writeTaskProgress,
  writeTaskSnapshot,
  type NoticeTask,
  type NoticeTaskInput,
  type NoticeTaskProgress,
} from "@/lib/drafting/submission-tasks";
import { buildDeadlineCalendar, saveIcsFile } from "@/lib/grants/ics";

/**
 * Every form, letter, registration and limit the notice names, as a list with
 * a date. The founder ticks the work off; nothing here is marked done for them.
 */
export function SubmissionTasksPanel({
  grantId,
  title,
  deadline,
  documents,
  evidence,
  wordLimits,
  pageLimits,
  budgetRequired,
  noticeText,
  costShare,
  portalUrl,
  prebuiltTasks,
}: NoticeTaskInput & {
  grantId: string;
  title: string;
  portalUrl?: string | undefined;
  prebuiltTasks?: readonly NoticeTask[] | undefined;
}) {
  const [progress, setProgress] = useState<NoticeTaskProgress>({});
  useEffect(() => {
    setProgress(readTaskProgress(grantId));
  }, [grantId]);

  const tasks = useMemo(
    () =>
      prebuiltTasks
        ? [...prebuiltTasks]
        : buildNoticeTasks({
            deadline,
            documents,
            evidence,
            wordLimits,
            pageLimits,
            budgetRequired,
            noticeText,
            costShare,
          }),
    [
      prebuiltTasks,
      deadline,
      documents,
      evidence,
      wordLimits,
      pageLimits,
      budgetRequired,
      noticeText,
      costShare,
    ],
  );
  // The tracker blocks "ready" from this snapshot, so the notice is not read twice.
  const signature = useMemo(() => JSON.stringify(tasks), [tasks]);
  useEffect(() => {
    writeTaskSnapshot(grantId, tasks);
    // The signature is the content of the list; the array is new each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- content is the dependency
  }, [grantId, signature]);
  // General filing steps. The portal name comes only from the notice's words.
  const guide = useMemo(
    () => buildFilingGuide({ noticeText, deadline, portalUrl }),
    [noticeText, deadline, portalUrl],
  );
  const open = openRequiredTasks(tasks, progress);
  const done = tasks.filter((task) => progress[task.key]).length;
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  const immediateUploads = tasks.filter((task) => task.leadTime === "immediate");
  const longLeadUploads = tasks.filter((task) => task.leadTime === "long_lead");
  const otherTasks = tasks.filter((task) => !task.leadTime);

  const toggle = (task: NoticeTask) => {
    const next = { ...progress };
    if (next[task.key]) delete next[task.key];
    else next[task.key] = true;
    setProgress(next);
    writeTaskProgress(grantId, next);
  };

  const addDates = () => {
    const events = tasks.flatMap((task) =>
      task.dueDate
        ? [
            {
              uid: `task:${grantId}:${task.key}`,
              date: task.dueDate,
              title: `${title}: ${task.label}`,
              description: task.hint,
            },
          ]
        : [],
    );
    if (!events.length) return;
    const file = buildDeadlineCalendar(events, { calendarName: `AutoGrant: ${title}` });
    // The share sheet works on a phone, where a blob download can fail with no message.
    void saveIcsFile("autogrant-submission-dates.ics", file, { title: `${title} dates` }).catch(
      () => undefined,
    );
  };

  const renderTask = (task: NoticeTask) => {
    const isDone = Boolean(progress[task.key]);
    const days = task.dueDate ? daysBetween(task.dueDate) : null;
    return (
      <li key={task.key}>
        <label className="flex cursor-pointer items-start gap-2.5 py-1">
          <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
            <input
              type="checkbox"
              checked={isDone}
              onChange={() => toggle(task)}
              aria-label={`Sign off ${task.label}`}
              className="peer h-5 w-5 cursor-pointer appearance-none rounded border border-forest/30 bg-white checked:border-forest checked:bg-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass/60"
            />
            {isDone ? (
              <Check className="pointer-events-none absolute h-3.5 w-3.5 text-paper" aria-hidden />
            ) : null}
          </span>
          <span className="min-w-0">
            <span
              className={`block text-xs font-semibold ${
                isDone ? "text-muted-foreground line-through" : "text-forest"
              }`}
            >
              {task.label}
              {task.required ? null : (
                <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                  (check it; it does not block)
                </span>
              )}
            </span>
            <span className="block text-[11px] text-muted-foreground">{task.hint}</span>
            {task.leadTime === "long_lead" ? (
              <span className="mt-0.5 block text-[11px] font-semibold text-clay">
                Start now. Someone else must prepare this file.
              </span>
            ) : null}
            {task.dueDate ? (
              <span className="block text-[11px] font-medium text-sage">
                Due {formatDay(task.dueDate)}
                {days !== null
                  ? days < 0
                    ? " · past due"
                    : days === 0
                      ? " · today"
                      : ` · ${days} day${days === 1 ? "" : "s"} left`
                  : ""}
              </span>
            ) : null}
            {task.key === "submit:portal" && guide.portalUrl ? (
              <a
                href={guide.portalUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-0.5 inline-block text-[11px] font-semibold text-brass-ink underline underline-offset-2"
              >
                Open the funder page
              </a>
            ) : null}
          </span>
        </label>
      </li>
    );
  };

  return (
    <section className="space-y-3 rounded-xl border border-forest/10 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-forest">Submission tasks</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            {open.length
              ? `${open.length} required task${open.length === 1 ? "" : "s"} still open.`
              : "Every required task is done. Submit on the funder's portal and save the receipt."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground">
            {done}/{tasks.length}
          </span>
          <button
            type="button"
            onClick={addDates}
            disabled={!tasks.some((task) => task.dueDate)}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-forest/15 px-2.5 py-1 text-[11px] font-semibold text-forest disabled:opacity-50"
          >
            <CalendarPlus className="h-3.5 w-3.5" aria-hidden />
            Add dates
          </button>
        </div>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-forest/10">
        <div className="h-full rounded-full bg-forest" style={{ width: `${percent}%` }} />
      </div>

      {tasks.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Read the notice first. The tasks come from the funder&apos;s own words.
        </p>
      ) : (
        <div className="space-y-4">
          {longLeadUploads.length > 0 ? (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-clay">
                Long-lead third-party attachments
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                These wait on another person or company. Ask them now and sign off when the file is
                in your Vault.
              </p>
              <ul className="mt-1.5 space-y-1">{longLeadUploads.map(renderTask)}</ul>
            </div>
          ) : null}
          {immediateUploads.length > 0 ? (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-sage">
                Immediate self-service uploads
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                You can get these files yourself. Upload each one and sign off here.
              </p>
              <ul className="mt-1.5 space-y-1">{immediateUploads.map(renderTask)}</ul>
            </div>
          ) : null}
          {otherTasks.length > 0 ? (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-forest">
                Other submission steps
              </p>
              <ul className="mt-1.5 space-y-1">{otherTasks.map(renderTask)}</ul>
            </div>
          ) : null}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        Dates count back from the funder&apos;s close date. If the notice gives no date, the task
        has none. AutoGrant does not make one up.
      </p>

      <div className="rounded-lg border border-brass/35 bg-brass-soft/50 p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <p className="text-xs font-bold text-forest">How to file</p>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-brass-ink">
            {guide.namedInNotice ? `The notice names ${guide.portal}` : "General steps"}
          </span>
        </div>
        {guide.closeDate ? (
          <p className="mt-1 text-[11px] text-muted-foreground">
            Close date on the notice: {formatDay(guide.closeDate)}.
          </p>
        ) : null}
        <ol className="mt-2 space-y-2">
          {guide.steps.map((step, index) => (
            <li key={step.title} className="flex gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-forest text-[10px] font-bold text-paper">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-forest">{step.title}</p>
                <p className="text-[11px] text-muted-foreground">{step.detail}</p>
                {index === 0 && guide.portalUrl ? (
                  <a
                    href={guide.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-brass-ink underline underline-offset-2"
                  >
                    Open the official page
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-[11px] text-muted-foreground">
          These are general filing steps. The funder&apos;s notice sets the real portal, forms, fees
          and deadline.
        </p>
      </div>
    </section>
  );
}

function daysBetween(iso: string): number | null {
  const target = Date.parse(`${iso}T12:00:00Z`);
  if (!Number.isFinite(target)) return null;
  const now = Date.parse(`${isoToday()}T12:00:00Z`);
  return Math.round((target - now) / 86_400_000);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDay(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}
