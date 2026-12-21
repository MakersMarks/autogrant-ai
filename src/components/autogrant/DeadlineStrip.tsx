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
    <section className="space-y-3 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_12px_30px_-24px_rgba(10,46,35,0.45)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 font-headline text-base font-bold text-forest">
            Deadline watch
            {dueSoon > 0 ? (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                {dueSoon} due soon
              </span>
            ) : null}
          </h3>
          <p className="mt-1 max-w-prose text-xs leading-relaxed text-slate-600">
            Close dates from your tracker applications. Also close dates from grants you save in
            Matched Grants. The month calendar and .ics reminders are in the tracker.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenTracker}
          className="rounded-full border border-forest/15 px-3 py-1.5 text-xs font-semibold text-forest transition hover:border-brass hover:bg-brass-soft"
        >
          Open deadline calendar
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-[11px]">
        <span
          className={`rounded-full border px-2.5 py-1 ${
            outlook.overdue > 0
              ? "border-clay/40 bg-clay-soft text-clay"
              : "border-forest/10 bg-paper text-slate-600"
          }`}
        >
          Past due {outlook.overdue}
        </span>
        <span
          className={`rounded-full border px-2.5 py-1 ${
            outlook.thisWeek > 0
              ? "border-brass/50 bg-brass-soft text-brass-ink"
              : "border-forest/10 bg-paper text-slate-600"
          }`}
        >
          Next 7 days {outlook.thisWeek}
        </span>
        <span className="rounded-full border border-sage/30 bg-sage-soft px-2.5 py-1 text-sage">
          Next 30 days {outlook.next30}
        </span>
        <span className="rounded-full border border-forest/10 bg-paper px-2.5 py-1 text-slate-600">
          Saved opportunities {saved.length}
        </span>
      </div>

      {next ? (
        <p className="rounded-lg border border-brass/40 bg-brass-soft/70 p-2 text-xs text-forest">
          <span className="font-semibold text-forest">Next deadline:</span> {next.title} ·{" "}
          {formatDeadline(next.date)} ·{" "}
          <span
            className={
              (daysUntil(next.date, overview.today) ?? 99) <= 7
                ? "font-semibold text-clay"
                : "text-forest/80"
            }
          >
            {deadlineCountdown(next.date)}
          </span>
          {next.detail ? ` · ${next.detail}` : ""}
        </p>
      ) : (
        <p className="rounded-lg border border-dashed border-forest/20 bg-paper p-2 text-xs text-slate-600">
          No dated deadlines yet. Add a close date to a tracker application. Or save a match that
          lists a real close date.
        </p>
      )}
    </section>
  );
}
