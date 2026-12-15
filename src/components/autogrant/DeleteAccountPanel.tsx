import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { deleteAccount } from "@/lib/account-delete.functions";
import { supabase } from "@/integrations/supabase/client";

const CONFIRMATION = "DELETE";

export function DeleteAccountPanel({ email }: { email?: string | undefined }) {
  const deleteAccountFn = useServerFn(deleteAccount);
  const [open, setOpen] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (busy) return;
    setOpen(false);
    setPhrase("");
    setError("");
  };

  const confirm = async () => {
    if (phrase.trim() !== CONFIRMATION || busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteAccountFn({ data: { confirmation: CONFIRMATION } });
      await supabase.auth.signOut().catch(() => undefined);
      window.location.assign("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The account could not be deleted.");
      setBusy(false);
    }
  };

  return (
    <section className="max-w-2xl space-y-3 rounded-lg border border-red-200 bg-red-50/70 p-4 text-slate-900">
      <div>
        <h3 className="font-display text-sm font-bold text-slate-900">Delete account</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          This deletes your sign-in{email ? ` (${email})` : ""} and your business profile. It also
          deletes your tracker and every file in your Vault. You cannot undo this.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
      >
        Delete account…
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            aria-describedby="delete-account-description"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl"
          >
            <h2 id="delete-account-title" className="font-display text-lg font-bold text-slate-900">
              Delete your account permanently?
            </h2>
            <p
              id="delete-account-description"
              className="mt-2 text-sm leading-relaxed text-slate-600"
            >
              This removes your profile, tracker, Vault files and sign-in account. It also deletes
              any award records and drafts. You cannot undo this.
            </p>
            <label className="mt-4 block space-y-1 text-xs font-semibold text-slate-700">
              <span>
                Type <span className="font-mono">{CONFIRMATION}</span> to confirm
              </span>
              <input
                value={phrase}
                onChange={(event) => setPhrase(event.target.value)}
                autoComplete="off"
                autoFocus
                disabled={busy}
                aria-label="Type DELETE to confirm account deletion"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-600/20"
              />
            </label>
            {error && (
              <p
                role="alert"
                className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Keep my account
              </button>
              <button
                type="button"
                onClick={() => void confirm()}
                disabled={busy || phrase.trim() !== CONFIRMATION}
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? "Deleting…" : "Delete account permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
