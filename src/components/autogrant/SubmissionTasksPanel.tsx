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

  return (
    <section className="rounded-xl border border-border bg-background p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">Submission tasks</h4>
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
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
          >
            <CalendarPlus className="h-3.5 w-3.5" aria-hidden />
            Add dates
          </button>
        </div>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${percent}%` }} />
      </div>

      {tasks.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Read the notice first. The tasks come from the funder&apos;s own words.
        </p>
      ) : (
        <ul className="space-y-2">
          {tasks.map((task) => {
            const isDone = Boolean(progress[task.key]);
            const days = task.dueDate ? daysBetween(task.dueDate) : null;
            return (
              <li key={task.key} className="flex gap-2">
                <button
                  type="button"
                  onClick={() => toggle(task)}
                  aria-label={`Mark ${task.label} ${isDone ? "not done" : "done"}`}
                  aria-pressed={isDone}
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                    isDone ? "border-teal-700 bg-teal-700 text-white" : "border-slate-400"
                  }`}
                >
                  {isDone ? <Check className="h-3 w-3" aria-hidden /> : null}
                </button>
                <div className="min-w-0">
                  <p
                    className={`text-xs font-semibold ${isDone ? "text-muted-foreground line-through" : ""}`}
                  >
                    {task.label}
                    {task.required ? null : (
                      <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                        (check it; it does not block)
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{task.hint}</p>
                  {task.dueDate ? (
                    <p className="text-[11px] font-medium text-teal-800">
                      Due {formatDay(task.dueDate)}
                      {days !== null
                        ? days < 0
                          ? " · past due"
                          : days === 0
                            ? " · today"
                            : ` · ${days} day${days === 1 ? "" : "s"} left`
                        : ""}
                    </p>
                  ) : null}
                  {task.key === "submit:portal" && guide.portalUrl ? (
                    <a
                      href={guide.portalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-semibold text-teal-800 underline underline-offset-2"
                    >
                      Open the funder page
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">
        Dates count back from the funder&apos;s close date. If the notice gives no date, the task
        has none. AutoGrant does not make one up.
      </p>

      <div className="rounded-lg border border-teal-800/15 bg-teal-50/40 p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <p className="text-xs font-bold text-teal-900">How to file</p>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-800/70">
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
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#062e2f] text-[10px] font-bold text-white">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold">{step.title}</p>
                <p className="text-[11px] text-muted-foreground">{step.detail}</p>
                {index === 0 && guide.portalUrl ? (
                  <a
                    href={guide.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-teal-800 underline underline-offset-2"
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
