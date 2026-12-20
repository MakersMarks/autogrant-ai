import { useEffect, useRef, useState } from "react";
import { Bell, ChevronRight } from "lucide-react";

import { deadlineCountdown, formatDeadline } from "@/lib/application-plan";
import type { NeedNotice } from "@/lib/grants/notices";

const KIND_LABEL: Record<NeedNotice["kind"], string> = {
  application: "Application to finish",
  saved: "Saved grant",
  opening: "Programme opens",
};

function toneClass(notice: NeedNotice): string {
  if (notice.days !== null && notice.days < 0) return "text-red-600";
  if (notice.days !== null && notice.days <= 7) return "text-amber-600";
  return "text-teal-700";
}

/**
 * The notification button near the top of the workspace. It lists only dates
 * the founder owns or a checked directory row states: an application to finish,
 * a saved grant that closes soon, and a programme that opens soon. Nothing is
 * invented, and an empty list says so.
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
        className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-teal-300 hover:text-teal-800 sm:px-3"
      >
        <span className="flex items-center gap-1.5">
          <Bell className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Notifications</span>
        </span>
        {count > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 min-w-[1.1rem] rounded-full bg-amber-400 px-1 text-center text-[10px] font-bold leading-[1.1rem] text-[#062e2f]">
            {count}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute left-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:left-auto sm:right-0"
        >
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-bold text-slate-900">Needs you now</p>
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
                    className="w-full rounded-lg border border-slate-100 bg-slate-50/70 p-2 text-left transition hover:border-teal-300 hover:bg-white"
                  >
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                      {KIND_LABEL[notice.kind]}
                    </span>
                    <span className="mt-0.5 block text-xs font-semibold leading-snug text-slate-900">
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
                    <span className="mt-1 flex items-center gap-0.5 text-[10px] font-semibold text-teal-700">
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
            className="mt-2 w-full rounded-lg bg-[#062e2f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0b3d3a]"
          >
            Open the deadline calendar
          </button>
          <p className="mt-2 text-[10px] leading-snug text-slate-500">
            Dates come from your tracker, your saved grants and the checked directory. Check each
            date on the funder&apos;s official notice.
          </p>
        </div>
      ) : null}
    </div>
  );
}
