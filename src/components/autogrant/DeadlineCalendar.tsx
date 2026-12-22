import { useMemo, useState } from "react";

import { deadlineCountdown, formatDeadline } from "@/lib/application-plan";
import type { ProposalDraft } from "@/lib/autopilot";
import { daysUntil, type DeadlineItem } from "@/lib/grants/deadlines";
import { directoryPrograms, type DirectoryProgram } from "@/lib/grants/directory";
import { openingCheck, programOpenings } from "@/lib/grants/openings";
import {
  buildDeadlineCalendar,
  googleCalendarUrl,
  icsFileName,
  saveIcsFile,
} from "@/lib/grants/ics";
import { useDeadlineOverview } from "@/hooks/useDeadlineOverview";
import {
  deadlineRepeatText,
  deadlineTimeText,
  resolveDeadlineDetail,
} from "@/lib/grants/deadline-detail";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function urgencyClass(days: number | null): string {
  if (days === null) return "text-teal-200/70";
  if (days < 0) return "text-red-300";
  if (days <= 7) return "text-amber-300";
  if (days <= 30) return "text-sky-300";
  return "text-teal-200/70";
}

/**
 * The colour rule the founder asked for: green on the day a programme opens,
 * red on the day it closes, yellow while a close date is less than a week away.
 */
type Tone = { label: string; text: string; border: string; dot: string };

function toneFor(item: DeadlineItem, today: Date): Tone {
  if (item.kind === "opens") {
    if (item.expected) {
      return {
        label: "Expected open",
        text: "text-emerald-200",
        border: "border-emerald-800 border-dashed",
        dot: "bg-emerald-400",
      };
    }
    return {
      label: "Opens",
      text: "text-emerald-300",
      border: "border-emerald-700",
      dot: "bg-emerald-400",
    };
  }
  const days = daysUntil(item.date, today);
  if (days !== null && days < 0) {
    return { label: "Closed", text: "text-red-300", border: "border-red-800", dot: "bg-red-400" };
  }
  if (days === 0) {
    return {
      label: "Closes today",
      text: "text-red-300",
      border: "border-red-800",
      dot: "bg-red-400",
    };
  }
  if (days !== null && days <= 7) {
    return {
      label: "Closes this week",
      text: "text-amber-300",
      border: "border-amber-700",
      dot: "bg-amber-400",
    };
  }
  return { label: "Closes", text: "text-sky-300", border: "border-sky-800", dot: "bg-sky-400" };
}

function openingTitle(item: DeadlineItem): string {
  if (item.kind !== "opens") return `Closes: ${item.title}`;
  return `${item.expected ? "Expected open" : "Opens"}: ${item.title}`;
}

function downloadCalendar(items: readonly DeadlineItem[]) {
  const events = items.map((item) => ({
    uid: item.id,
    date: item.date,
    title: openingTitle(item),
    description: [
      item.detail,
      item.kind === "opens"
        ? item.expected
          ? "Expected first day to apply. Check the funder’s page before you apply."
          : "First day to apply"
        : item.source === "application"
          ? "Application deadline"
          : "Saved opportunity deadline",
    ]
      .filter(Boolean)
      .join("\n"),
    ...(item.url ? { url: item.url } : {}),
  }));
  const file = buildDeadlineCalendar(events, { calendarName: "AutoGrant deadlines" });
  void saveIcsFile(icsFileName(), file, { title: "AutoGrant deadlines" })
    .then((result) => {
      if (result !== "cancelled") {
        trackLovableEvent("deadline_calendar_exported", { count: events.length });
      }
    })
    .catch(() => undefined);
}

function CalendarItemRow({
  item,
  today,
  onRemove,
}: {
  item: DeadlineItem;
  today: Date;
  onRemove?: (() => void) | undefined;
}) {
  const days = daysUntil(item.date);
  const tone = toneFor(item, today);
  const googleUrl = googleCalendarUrl({
    date: item.date,
    title: openingTitle(item),
    ...(item.detail ? { description: item.detail } : {}),
    ...(item.url ? { url: item.url } : {}),
  });
  return (
    <li className={`space-y-1 rounded border bg-[#062e2f] p-2 ${tone.border}`}>
      <p className="text-xs font-semibold text-teal-50">{item.title}</p>
      <p className="text-[11px] text-teal-200/70">
        <span className={tone.text}>{tone.label}</span> · {formatDeadline(item.date)} ·{" "}
        <span className={urgencyClass(days)}>{deadlineCountdown(item.date)}</span>
        {item.detail ? ` · ${item.detail}` : ""}
      </p>
      <div className="flex flex-wrap gap-3 text-[11px]">
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="text-teal-200 underline underline-offset-2"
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
        {onRemove ? (
          <button
            type="button"
            aria-label={`Remove ${item.title} from calendar`}
            onClick={onRemove}
            className="text-teal-200/70 underline underline-offset-2 hover:text-red-200"
          >
            Remove from calendar
          </button>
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
  programs = [],
  state,
}: {
  proposals: ProposalDraft[];
  /** Signed-in user id so the watchlist matches the Matched Grants feed. */
  savedScope?: string | undefined;
  /** The checked directory. Empty by default so a test controls its own rows. */
  programs?: readonly DirectoryProgram[];
  /** The founder's two-letter state, so another state's programme is not shown. */
  state?: string | undefined;
}) {
  const openings = useMemo(() => programOpenings(programs, { state }), [programs, state]);
  const check = useMemo(() => openingCheck(programs, { state }), [programs, state]);
  const {
    today,
    items,
    outlook,
    saved,
    remove: removeSaved,
    hiddenOpenings,
    removeOpening,
    restoreHiddenOpenings,
    storageBlocked,
  } = useDeadlineOverview(proposals, savedScope, openings);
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
    <section className="space-y-4 rounded-lg border border-teal-800 bg-[#0b3d3a] p-4 text-teal-50">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold">Deadline calendar</h3>
          <p className="mt-1 max-w-2xl text-xs text-teal-200/70">
            This calendar shows three things. It shows close dates you add to tracker applications.
            It shows close dates from grants you save in Matched Grants. It shows the first day to
            apply for a checked program in your state in the next two months. A program that opens
            in January is on the January grid now. This list is not the same as Find grants. A
            program appears here on its opening day. It appears in Find grants only when the funder
            takes applications. The .ics file adds reminders 7, 3 and 1 day before each close date.
            It works with most calendar apps.
          </p>
        </div>
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => downloadCalendar(items)}
          className="rounded border border-teal-700 bg-teal-950/60 px-3 py-1.5 text-xs font-semibold text-teal-100 hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Download .ics calendar ({items.length})
        </button>
      </div>

      <p className="text-[11px] leading-relaxed text-teal-200/70" data-testid="opening-check">
        {check.openings === 0
          ? "No checked program opens in your state in the next two months."
          : `${check.openings} checked program${check.openings === 1 ? " opens" : "s open"} in your state in the next two months.`}
        {check.oldestCheckedOn
          ? ` The oldest row was last read on ${formatDeadline(check.oldestCheckedOn)}. We re-read the list every month. The next check is due ${check.nextCheckOn ? formatDeadline(check.nextCheckOn) : "soon"}${check.dueForCheck ? ". This check is due now." : "."}`
          : " Each row shows the date we last read the funder's own page."}
      </p>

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
        <span className="rounded-full border border-teal-800 bg-[#062e2f] px-2.5 py-1 text-teal-100/80">
          Tracked {outlook.total}
        </span>
      </div>

      <div className="flex flex-wrap gap-3 text-[11px]">
        <span className="flex items-center gap-1 text-emerald-300">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400" /> A checked
          programme opens that day
        </span>
        <span className="flex items-center gap-1 text-emerald-200">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full border border-emerald-400 bg-emerald-400/30"
          />{" "}
          Expected open (the date may change)
        </span>
        <span className="flex items-center gap-1 text-red-300">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-400" /> A close date is
          that day (yours or a saved grant)
        </span>
        <span className="flex items-center gap-1 text-amber-300">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-400" /> Closes within a
          week
        </span>
        <span className="flex items-center gap-1 text-sky-300">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sky-400" /> Later close date
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="rounded-lg border border-teal-800 bg-[#062e2f] p-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => moveMonth(-1)}
              className="rounded border border-teal-800 px-2 py-1 text-xs text-teal-100/80 hover:border-teal-600"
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
                className="rounded border border-teal-800 px-2 py-1 text-[11px] text-teal-100/80 hover:border-teal-600"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => moveMonth(1)}
                className="rounded border border-teal-800 px-2 py-1 text-xs text-teal-100/80 hover:border-teal-600"
              >
                →
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[10px] uppercase text-teal-200/60">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((cell, index) => {
              if (!cell) return <span key={`blank-${index}`} />;
              const dayItems = byDate.get(cell.date) ?? [];
              const count = dayItems.length;
              const dots = new Set(dayItems.map((item) => toneFor(item, today).dot));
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
                      ? "border-teal-500 bg-teal-950/60 text-white"
                      : isToday
                        ? "border-sky-600 bg-[#0b3d3a] text-white"
                        : "border-teal-800 bg-[#0b3d3a]/60 text-teal-100/80 hover:border-teal-700"
                  }`}
                >
                  <span>{cell.day}</span>
                  <span className="mt-0.5 flex h-1.5 items-center gap-0.5" aria-hidden="true">
                    {["bg-emerald-400", "bg-red-400", "bg-amber-400", "bg-sky-400"]
                      .filter((dot) => dots.has(dot))
                      .map((dot) => (
                        <span key={dot} className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                      ))}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] text-teal-200/60">
            Dots mark days with an opening or a close date. Dates come from what you typed, the
            checked directory, or a saved grant. Check each date on the funder&apos;s official
            notice.
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-teal-800 bg-[#062e2f] p-3">
          <p className="text-xs font-semibold text-teal-100">
            {selectedDate === todayIso ? "Today" : formatDeadline(selectedDate)} ·{" "}
            {selectedItems.length} deadline{selectedItems.length === 1 ? "" : "s"}
          </p>
          {selectedItems.length > 0 ? (
            <ul className="space-y-2">
              {selectedItems.map((item) => (
                <CalendarItemRow
                  key={item.id}
                  item={item}
                  today={today}
                  onRemove={item.kind === "opens" ? () => removeOpening(item.id) : undefined}
                />
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-teal-200/60">
              Nothing opens or closes this day. Pick a dotted day, or add a deadline to an
              application below.
            </p>
          )}
        </div>
      </div>

      {hiddenOpenings.length > 0 ? (
        <p className="text-[11px] text-teal-200/70">
          {hiddenOpenings.length} opening{hiddenOpenings.length === 1 ? "" : "s"} removed from this
          calendar.{" "}
          <button
            type="button"
            onClick={() => restoreHiddenOpenings()}
            className="text-teal-200 underline underline-offset-2"
          >
            Add them back
          </button>
        </p>
      ) : null}

      <div className="space-y-2 border-t border-teal-800 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-teal-200/70">
            Saved opportunities ({saved.length})
          </h4>
          <p className="text-[11px] text-teal-200/60">
            Use Add to calendar on a Matched Grants card. This list stays in this browser.
          </p>
        </div>
        {storageBlocked ? (
          <p role="status" className="text-[11px] text-amber-300">
            This browser blocks site storage. Changes to your saved list last for this visit only.
            They will be gone after a reload.
          </p>
        ) : null}
        {saved.length === 0 ? (
          <p className="text-[11px] text-teal-200/60">
            Nothing saved yet. When you save a grant with a real close date, that date joins this
            calendar. The grant also stays on one shortlist for you to compare.
          </p>
        ) : (
          <ul className="space-y-2">
            {saved.map((grant) => {
              const savedDetail = resolveDeadlineDetail({
                closeDate: grant.deadline,
                stored: grant.deadlineDetail,
                today,
              });
              const savedDeadlineNote = [
                deadlineTimeText(savedDetail),
                deadlineRepeatText(savedDetail),
              ]
                .filter(Boolean)
                .join(" · ");
              const googleUrl = grant.deadline
                ? googleCalendarUrl({
                    date: grant.deadline,
                    title: grant.title,
                    ...(grant.funder || savedDeadlineNote
                      ? {
                          description: [grant.funder, savedDeadlineNote]
                            .filter(Boolean)
                            .join(" · "),
                        }
                      : {}),
                    ...(grant.url ? { url: grant.url } : {}),
                  })
                : null;
              return (
                <li
                  key={grant.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded border border-teal-800 bg-[#062e2f] p-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-teal-50">{grant.title}</p>
                    <p className="text-[11px] text-teal-200/70">
                      {[grant.funder, grant.amount].filter(Boolean).join(" · ") ||
                        "Saved opportunity"}
                      {grant.deadline
                        ? ` · Due ${formatDeadline(grant.deadline)} (${deadlineCountdown(grant.deadline)})`
                        : " · No dated deadline; confirm the current cycle"}
                      {savedDeadlineNote ? ` · ${savedDeadlineNote}` : ""}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-3 text-[11px]">
                      {grant.url ? (
                        <a
                          href={grant.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-teal-200 underline underline-offset-2"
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
                    className="rounded border border-teal-800 px-2 py-1 text-[11px] text-teal-100/80 hover:border-red-700 hover:text-red-200"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {undatedCount > 0 ? (
          <p className="text-[10px] text-teal-200/60">
            {undatedCount} saved opportunit{undatedCount === 1 ? "y has" : "ies have"} no machine
            date (rolling or “check current cycle”). It stays in this list, but not on the calendar.
          </p>
        ) : null}
      </div>
    </section>
  );
}
