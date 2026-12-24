import { useEffect, useState } from "react";
import { grantSeasonNotice } from "@/lib/grants/grant-season-notice";

/**
 * Shows the grant-calendar notice for the visitor's current month. It renders
 * with the current month on the server, then checks the local month again in
 * the browser so a cached page still changes when the month changes.
 */
export function GrantSeasonNotice({
  compact = false,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  const [notice, setNotice] = useState(() => grantSeasonNotice());
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    setNotice(grantSeasonNotice());
    setUpdated(true);
  }, []);

  return (
    <aside
      aria-label={`Grant timing for ${notice.label}`}
      suppressHydrationWarning
      className={
        compact
          ? `rounded-xl border border-brass/30 bg-brass-soft/60 px-3 py-2 text-xs text-slate-700 ${className}`
          : `rounded-2xl border border-brass/30 bg-brass-soft/60 p-5 ${className}`
      }
      data-season-updated={updated ? "true" : "false"}
    >
      <p
        suppressHydrationWarning
        className={
          compact
            ? "font-headline text-[10px] font-semibold uppercase tracking-[0.16em] text-brass-ink"
            : "font-headline text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-ink"
        }
      >
        {notice.label} grant cycle
      </p>
      <h2
        suppressHydrationWarning
        className={
          compact
            ? "mt-1 font-headline text-sm font-semibold leading-snug text-forest"
            : "mt-2 font-headline text-xl font-semibold leading-snug text-forest"
        }
      >
        {notice.title}
      </h2>
      <p
        suppressHydrationWarning
        className={
          compact
            ? "mt-1 leading-relaxed"
            : "mt-2 max-w-3xl text-sm leading-relaxed text-slate-700"
        }
      >
        {notice.body}
      </p>
      <p
        suppressHydrationWarning
        className={compact ? "mt-1 leading-relaxed" : "mt-2 text-sm leading-relaxed text-slate-700"}
      >
        <span className="font-semibold text-forest">Tip: </span>
        {notice.tip}
      </p>
    </aside>
  );
}
