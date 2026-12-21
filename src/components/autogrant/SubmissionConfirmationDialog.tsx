import { useEffect, useId, useRef, useState } from "react";

/**
 * The final sign-off after the founder files on the funder's own portal.
 *
 * AutoGrant never submits for the applicant. This dialog only asks the founder
 * to confirm they filed, saves the portal reference number, and marks the
 * tracker row as submitted.
 */
export function SubmissionConfirmationDialog({
  title,
  busy = false,
  error = "",
  initialConfirmation = "",
  portalUrl,
  onCancel,
  onConfirm,
}: {
  title: string;
  busy?: boolean;
  error?: string;
  initialConfirmation?: string;
  portalUrl?: string | undefined;
  onCancel: () => void;
  onConfirm: (confirmation: string) => void | Promise<void>;
}) {
  const headingId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [confirmation, setConfirmation] = useState(initialConfirmation);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const working = busy || saving;
  let safePortalUrl: string | undefined;
  if (portalUrl?.trim()) {
    try {
      const url = new URL(portalUrl.trim());
      if (url.protocol === "https:" || url.protocol === "http:") safePortalUrl = url.toString();
    } catch {
      safePortalUrl = undefined;
    }
  }

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !working) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [working, onCancel]);

  const submit = async () => {
    if (!confirmed || working) return;
    setSaving(true);
    try {
      await onConfirm(confirmation.trim());
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-forest/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !working) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="w-full max-w-lg overflow-hidden rounded-t-2xl border border-brass/35 bg-white shadow-2xl overscroll-contain sm:rounded-2xl"
      >
        <div className="ag-hero-glow border-b border-brass/30 bg-forest px-5 py-4 text-paper">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brass-pale">
            Final step
          </p>
          <h3 id={headingId} className="mt-1 font-headline text-lg font-bold text-paper">
            Record your submission
          </h3>
          <p className="mt-1 break-words text-xs text-paper/75">{title}</p>
        </div>
        <form
          className="space-y-4 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="text-xs leading-relaxed text-slate-600">
            Confirm this only after you file on the funder&apos;s portal. AutoGrant does not submit
            for you.
          </p>
          {safePortalUrl ? (
            <a
              href={safePortalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-xs font-semibold text-brass-ink underline underline-offset-2 hover:text-forest"
            >
              Open the funder&apos;s portal
            </a>
          ) : null}
          <div className="space-y-1.5">
            <label htmlFor={inputId} className="block text-xs font-semibold text-forest">
              Portal reference number (optional)
            </label>
            <input
              ref={inputRef}
              id={inputId}
              aria-label="Submission confirmation number"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              maxLength={160}
              placeholder="Example: APP-12345 or receipt number"
              className="min-h-11 w-full rounded-lg border border-forest/20 bg-white px-3 py-2 text-base text-forest focus:outline-none focus:ring-2 focus:ring-brass/60 sm:text-sm"
            />
            <p className="text-[11px] text-muted-foreground">
              Find this on the receipt page or email from the portal. You can add it later.
            </p>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-forest/10 bg-paper p-3 text-xs text-forest">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#0A2E23]"
            />
            <span>I submitted this application through the official portal.</span>
          </label>
          {error ? (
            <p role="alert" className="rounded-lg border border-clay/40 bg-clay-soft px-3 py-2 text-xs text-clay">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={working}
              onClick={onCancel}
              className="min-h-11 rounded-lg border border-forest/20 bg-white px-4 text-xs font-semibold text-forest transition hover:bg-brass-soft disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!confirmed || working}
              className="min-h-11 rounded-lg bg-forest px-4 text-xs font-bold text-paper transition hover:bg-forest-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {working ? "Saving…" : "Confirm Submission"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
