import { deadlineCountdown, formatDeadline } from "@/lib/application-plan";
import { daysUntil } from "@/lib/grants/deadlines";
import type { DeadlineOverview } from "@/hooks/useDeadlineOverview";

/**
 * The dashboard's "you will not miss a close date" strip. Competitors put the
 * next few deadlines on the landing screen; this does the same without email.
 */
export function DeadlineStrip({
  overview,
  onOpenTracker,
}: {
  overview: DeadlineOverview;
  onOpenTracker: () => void;
}) {
  const { outlook, next, saved } = overview;
  const dueSoon = outlook.overdue + outlook.thisWeek;

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 font-display text-base font-bold text-slate-900">
            Deadline watch
            {dueSoon > 0 ? (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                {dueSoon} due soon
              </span>
            ) : null}
          </h3>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-teal-200/60">
            Close dates you add to tracker applications and real close dates from opportunities you
            save from Matched Grants. The month calendar and .ics reminders live in the tracker.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenTracker}
          className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-teal-200/60 transition hover:border-teal-400 hover:text-teal-800"
        >
          Open deadline calendar
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-[11px]">
        <span
          className={`rounded-full border px-2.5 py-1 ${
            outlook.overdue > 0
              ? "border-red-800 bg-red-950/50 text-red-200"
              : "border-teal-800 bg-[#062e2f] text-teal-200/70"
          }`}
        >
          Past due {outlook.overdue}
        </span>
        <span
          className={`rounded-full border px-2.5 py-1 ${
            outlook.thisWeek > 0
              ? "border-amber-700 bg-amber-950/40 text-amber-200"
              : "border-teal-800 bg-[#062e2f] text-teal-200/70"
          }`}
        >
          Next 7 days {outlook.thisWeek}
        </span>
        <span className="rounded-full border border-sky-800 bg-sky-950/40 px-2.5 py-1 text-sky-200">
          Next 30 days {outlook.next30}
        </span>
        <span className="rounded-full border border-teal-800 bg-[#062e2f] px-2.5 py-1 text-teal-100/80">
          Saved opportunities {saved.length}
        </span>
      </div>

      {next ? (
        <p className="rounded border border-teal-800 bg-[#062e2f] p-2 text-xs text-teal-100/80">
          <span className="font-semibold text-teal-50">Next deadline:</span> {next.title} ·{" "}
          {formatDeadline(next.date)} ·{" "}
          <span
            className={
              (daysUntil(next.date, overview.today) ?? 99) <= 7
                ? "font-semibold text-amber-300"
                : "text-teal-100/80"
            }
          >
            {deadlineCountdown(next.date)}
          </span>
          {next.detail ? ` · ${next.detail}` : ""}
        </p>
      ) : (
        <p className="rounded border border-dashed border-teal-800 bg-[#062e2f] p-2 text-xs text-teal-200/70">
          No dated deadlines yet. Add a close date to a tracker application, or save a match that
          lists a real close date to put that date here.
        </p>
      )}
    </section>
  );
}
