import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

const NOTICE_KEY = "autogrant.storageNotice.v1";

/**
 * A one-time notice that the public site uses browser storage for sign-in and
 * visit counts, and sets no ad cookies. The choice is saved in the browser.
 */
export function StorageNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(NOTICE_KEY) !== "accepted") setVisible(true);
    } catch {
      // Storage is blocked, so there is nothing to consent to.
    }
  }, []);

  if (!visible) return null;

  const accept = () => {
    try {
      window.localStorage.setItem(NOTICE_KEY, "accepted");
    } catch {
      // A blocked store still closes the notice for this visit.
    }
    setVisible(false);
  };

  return (
    <div
      role="region"
      aria-label="Browser storage notice"
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border border-brass/50 bg-white p-4 text-xs text-slate-700 shadow-xl sm:flex-row sm:items-center sm:justify-between"
    >
      <p>
        AutoGrant saves a few items in your browser. They keep you signed in and count visits. The
        site sets no ad cookies. Read the{" "}
        <Link to="/privacy" className="font-semibold text-forest underline decoration-brass decoration-2 underline-offset-2">
          privacy page
        </Link>
        .
      </p>
      <button
        type="button"
        onClick={accept}
        className="min-h-11 shrink-0 rounded-lg bg-forest px-5 py-2 text-xs font-semibold text-white transition hover:bg-forest-hover sm:min-h-10"
      >
        OK
      </button>
    </div>
  );
}
