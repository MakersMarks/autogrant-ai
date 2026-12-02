import { useMemo, useState } from "react";

import { deadlineCountdown, formatDeadline } from "@/lib/application-plan";
import type { ProposalDraft } from "@/lib/autopilot";
import { daysUntil, type DeadlineItem } from "@/lib/grants/deadlines";
import { buildDeadlineCalendar, googleCalendarUrl, icsFileName } from "@/lib/grants/ics";
import { useDeadlineOverview } from "@/hooks/useDeadlineOverview";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function urgencyClass(days: number | null): string {
  if (days === null) return "text-slate-400";
  if (days < 0) return "text-red-300";
  if (days <= 7) return "text-amber-300";
  if (days <= 30) return "text-sky-300";
  return "text-slate-400";
}

function downloadCalendar(items: readonly DeadlineItem[]) {
  const events = items.map((item) => ({
    uid: item.id,
    date: item.date,
    title: item.title,
    description: [
      item.detail,
      item.source === "application" ? "Application deadline" : "Saved opportunity deadline",
    ]
      .filter(Boolean)
      .join("\n"),
    ...(item.url ? { url: item.url } : {}),
  }));
  const blob = new Blob([buildDeadlineCalendar(events, { calendarName: "AutoGrant deadlines" })], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = icsFileName();
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  trackLovableEvent("deadline_calendar_exported", { count: events.length });
}

function CalendarItemRow({ item }: { item: DeadlineItem }) {
  const days = daysUntil(item.date);
  const googleUrl = googleCalendarUrl({
    date: item.date,
    title: item.title,
    ...(item.detail ? { description: item.detail } : {}),
    ...(item.url ? { url: item.url } : {}),
  });
  return (
    <li className="space-y-1 rounded border border-slate-800 bg-slate-950 p-2">
      <p className="text-xs font-semibold text-slate-100">{item.title}</p>
      <p className="text-[11px] text-slate-400">
        {formatDeadline(item.date)} ·{" "}
        <span className={urgencyClass(days)}>{deadlineCountdown(item.date)}</span>
        {item.detail ? ` · ${item.detail}` : ""}
      </p>
      <div className="flex flex-wrap gap-3 text-[11px]">
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="text-emerald-300 underline underline-offset-2"
          >
            Official listing
          </a>
        ) : null}
        {googleUrl ? (
          <a
            href={googleUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sky-300 underline underline-offset-2"
          >
            Add to Google Calendar
          </a>
        ) : null}
      </div>
    </li>
  );
}

/**
 * One calendar for deadlines the applicant added to tracker applications and
 * opportunities they saved, with a portable .ics export and display reminders.
 * Dates are never inferred from marketing copy or "rolling" wording.
 */
export function DeadlineCalendar({
  proposals,
  savedScope,
}: {
  proposals: ProposalDraft[];
  /** Signed-in user id so the watchlist matches the Matched Grants feed. */
  savedScope?: string | undefined;
}) {
  const {
    today,
    items,
    outlook,
    saved,
    remove: removeSaved,
    storageBlocked,
  } = useDeadlineOverview(proposals, savedScope);
  const todayIso = isoDate(today.getFullYear(), today.getMonth() + 1, today.getDate());
  const [monthCursor, setMonthCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [selectedDate, setSelectedDate] = useState(todayIso);

  const byDate = useMemo(() => {
    const map = new Map<string, DeadlineItem[]>();
    for (const item of items) {
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    }
    return map;
  }, [items]);

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadingBlanks = new Date(year, month, 1).getDay();
  const cells: Array<{ day: number; date: string } | null> = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => ({
      day: index + 1,
      date: isoDate(year, month + 1, index + 1),
    })),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const monthLabel = monthCursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const selectedItems = byDate.get(selectedDate) ?? [];
  const undatedCount = saved.filter((grant) => !grant.deadline).length;

  /** Moves the grid and keeps the selected day inside the month now shown. */
  const moveMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    const nextDays = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    const day = Math.min(Number(selectedDate.slice(8, 10)) || 1, nextDays);
    setMonthCursor(next);
    setSelectedDate(isoDate(next.getFullYear(), next.getMonth() + 1, day));
  };

  return (
    <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900 p-4 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold">Deadline calendar</h3>
          <p className="mt-1 max-w-2xl text-xs text-slate-400">
            Close dates you add to tracker applications and real close dates from opportunities you
            save from Matched Grants. The .ics file adds display reminders 7, 3 and 1 day before
            each date and imports into Google, Apple or Outlook Calendar; calendar apps that match
            UIDs update the event on re-import, while some may add a second copy.
          </p>
        </div>
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => downloadCalendar(items)}
          className="rounded border border-emerald-700 bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Download .ics calendar ({items.length})
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-[11px]">
        <span className="rounded-full border border-red-800 bg-red-950/50 px-2.5 py-1 text-red-200">
          Past due {outlook.overdue}
        </span>
        <span className="rounded-full border border-amber-700 bg-amber-950/40 px-2.5 py-1 text-amber-200">
          Next 7 days {outlook.thisWeek}
        </span>
        <span className="rounded-full border border-sky-800 bg-sky-950/40 px-2.5 py-1 text-sky-200">
          Next 30 days {outlook.next30}
        </span>
        <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300">
          Tracked {outlook.total}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => moveMonth(-1)}
              className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-slate-500"
            >
              ←
            </button>
            <p className="text-sm font-semibold">{monthLabel}</p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => {
                  setMonthCursor(new Date(today.getFullYear(), today.getMonth(), 1));
                  setSelectedDate(todayIso);
                }}
                className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-500"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => moveMonth(1)}
                className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-slate-500"
              >
                →
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[10px] uppercase text-slate-500">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((cell, index) => {
              if (!cell) return <span key={`blank-${index}`} />;
              const count = byDate.get(cell.date)?.length ?? 0;
              const isToday = cell.date === todayIso;
              const isSelected = cell.date === selectedDate;
              return (
                <button
                  key={cell.date}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${formatDeadline(cell.date)}, ${count} deadline${count === 1 ? "" : "s"}`}
                  onClick={() => setSelectedDate(cell.date)}
                  className={`flex h-12 flex-col items-center justify-center rounded border text-[11px] transition ${
                    isSelected
                      ? "border-emerald-500 bg-emerald-950/60 text-white"
                      : isToday
                        ? "border-sky-600 bg-slate-900 text-white"
                        : "border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <span>{cell.day}</span>
                  {count > 0 ? (
                    <span
                      aria-hidden="true"
                      className="mt-0.5 h-1.5 w-1.5 rounded-full bg-amber-400"
                    />
                  ) : (
                    <span className="mt-0.5 h-1.5 w-1.5" />
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] text-slate-500">
            Dots mark days with a deadline. Dates come from what you entered or saved; confirm every
            one on the funder&apos;s official notice.
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3">
          <p className="text-xs font-semibold text-slate-200">
            {selectedDate === todayIso ? "Today" : formatDeadline(selectedDate)} ·{" "}
            {selectedItems.length} deadline{selectedItems.length === 1 ? "" : "s"}
          </p>
          {selectedItems.length > 0 ? (
            <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {selectedItems.map((item) => (
                <CalendarItemRow key={item.id} item={item} />
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-slate-500">
              Nothing due this day. Pick a dotted day, or add a deadline to an application below.
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-800 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Saved opportunities ({saved.length})
          </h4>
          <p className="text-[11px] text-slate-500">
            Use Save on a Matched Grants card. This list stays in this browser.
          </p>
        </div>
        {storageBlocked ? (
          <p role="status" className="text-[11px] text-amber-300">
            This browser is blocking site storage, so saved-list changes apply to this session only
            and will not survive a reload.
          </p>
        ) : null}
        {saved.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Nothing saved yet. Saving a grant with a real close date adds that date to this calendar
            and keeps the program on one shortlist while you compare options.
          </p>
        ) : (
          <ul className="space-y-2">
            {saved.map((grant) => {
              const googleUrl = grant.deadline
                ? googleCalendarUrl({
                    date: grant.deadline,
                    title: grant.title,
                    ...(grant.funder ? { description: grant.funder } : {}),
                    ...(grant.url ? { url: grant.url } : {}),
                  })
                : null;
              return (
                <li
                  key={grant.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded border border-slate-800 bg-slate-950 p-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-100">{grant.title}</p>
                    <p className="text-[11px] text-slate-400">
                      {[grant.funder, grant.amount].filter(Boolean).join(" · ") ||
                        "Saved opportunity"}
                      {grant.deadline
                        ? ` · Due ${formatDeadline(grant.deadline)} (${deadlineCountdown(grant.deadline)})`
                        : " · No dated deadline; confirm the current cycle"}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-3 text-[11px]">
                      {grant.url ? (
                        <a
                          href={grant.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-300 underline underline-offset-2"
                        >
                          Official listing
                        </a>
                      ) : null}
                      {googleUrl ? (
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-300 underline underline-offset-2"
                        >
                          Add to Google Calendar
                        </a>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${grant.title} from saved opportunities`}
                    onClick={() => removeSaved(grant.id)}
                    className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-red-700 hover:text-red-200"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {undatedCount > 0 ? (
          <p className="text-[10px] text-slate-500">
            {undatedCount} saved opportunit{undatedCount === 1 ? "y has" : "ies have"} no machine
            date (rolling or “check current cycle”), so it stays in this list but not on the
            calendar.
          </p>
        ) : null}
      </div>
    </section>
  );
}
