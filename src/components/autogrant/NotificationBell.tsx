import { useEffect, useRef, useState } from "react";
import { Bell, ChevronRight } from "lucide-react";

import { deadlineCountdown, formatDeadline } from "@/lib/application-plan";
import type { NeedNotice } from "@/lib/grants/notices";

const KIND_LABEL: Record<NeedNotice["kind"], string> = {
  application: "Application to finish",
  saved: "Saved grant",
};

function toneClass(notice: NeedNotice): string {
  if (notice.days !== null && notice.days < 0) return "text-clay";
  if (notice.days !== null && notice.days <= 7) return "text-brass-ink";
  return "text-sage";
}

/**
 * The notification button near the top of the workspace. It lists only dates
 * the founder owns: an application to finish and a saved grant that closes
 * soon. Nothing is invented, and an empty list says so. Opening days stay on
 * the deadline calendar.
 */
export function NotificationBell({
  notices,
  onOpenTracker,
  onOpenNotice,
}: {
  notices: readonly NeedNotice[];
  onOpenTracker: () => void;
  /** Opens the grant, or the application in the tracker, behind this line. */
  onOpenNotice: (notice: NeedNotice) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const count = notices.length;

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          count === 0 ? "Notifications: nothing needs you now" : `Notifications: ${count} to check`
        }
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-paper transition hover:border-brass hover:bg-brass-soft hover:text-forest sm:px-3"
      >
        <span className="flex items-center gap-1.5">
          <Bell className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Notifications</span>
        </span>
        {count > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 min-w-[1.1rem] rounded-full bg-brass px-1 text-center text-[10px] font-bold leading-[1.1rem] text-forest">
            {count}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute left-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-forest/12 bg-white p-3 text-forest shadow-xl sm:left-auto sm:right-0"
        >
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-headline text-xs font-bold text-forest">Needs you now</p>
            <p className="text-[10px] text-slate-500">
              {count === 0 ? "Nothing" : `${count} item${count === 1 ? "" : "s"}`}
            </p>
          </div>

          {count === 0 ? (
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              No application is waiting for you. No saved grant closes in the next two weeks. No
              checked program opens in the next 30 days.
            </p>
          ) : (
            <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
              {notices.map((notice) => (
                <li key={notice.id}>
                  <button
                    type="button"
                    aria-label={`Open ${notice.title}`}
                    onClick={() => {
                      setOpen(false);
                      onOpenNotice(notice);
                    }}
                    className="w-full rounded-lg border border-forest/10 bg-paper p-2 text-left transition hover:border-brass hover:bg-brass-soft/40"
                  >
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                      {KIND_LABEL[notice.kind]}
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold leading-snug text-forest">
                      {notice.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-600">
                      {notice.detail}
                      {notice.date ? (
                        <>
                          {" · "}
                          <span className={toneClass(notice)}>
                            {formatDeadline(notice.date)} ({deadlineCountdown(notice.date)})
                          </span>
                        </>
                      ) : null}
                    </span>
                    <span className="mt-1 flex items-center gap-0.5 text-[10px] font-semibold text-brass-ink">
                      {notice.kind === "application" ? "Open application" : "Open grant"}
                      <ChevronRight className="h-3 w-3" aria-hidden />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenTracker();
            }}
            className="mt-2 w-full rounded-lg bg-forest px-3 py-1.5 text-xs font-semibold text-paper hover:bg-forest-hover"
          >
            Open the deadline calendar
          </button>
          <p className="mt-2 text-[10px] leading-snug text-slate-500">
            Dates come from your tracker and your saved grants. Opening days are on the deadline
            calendar. Check each date on the funder&apos;s official notice.
          </p>
        </div>
      ) : null}
    </div>
  );
}
