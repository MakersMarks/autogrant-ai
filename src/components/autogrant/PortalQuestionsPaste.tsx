import { useState } from "react";
import { importPortalQuestions } from "@/lib/ai/ai.functions";

/**
 * A login-gated portal hides its exact application questions from any public
 * reader. The founder can copy them and paste them here. AutoGrant reads one
 * question per line or paragraph, with any word, character or page limit beside
 * it, and saves them to this grant's checklist. The questions stay marked as
 * pasted, so the app never calls them publicly verified.
 */
export function PortalQuestionsPaste({
  grantId,
  title,
  tone = "light",
  onImported,
}: {
  grantId: string;
  title: string;
  tone?: "light" | "dark" | undefined;
  onImported?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const dark = tone === "dark";

  const submit = async () => {
    if (busy || text.trim().length < 10) return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      const saved = await importPortalQuestions({
        data: { grantId, grantTitle: title, text },
      });
      if (saved.addedPrompts === 0 && saved.addedCriteria === 0) {
        setResult("Those items are already saved for this grant.");
      } else {
        const parts = [
          saved.addedPrompts > 0
            ? `${saved.addedPrompts} question${saved.addedPrompts === 1 ? "" : "s"}`
            : "",
          saved.addedCriteria > 0
            ? `${saved.addedCriteria} scoring item${saved.addedCriteria === 1 ? "" : "s"}`
            : "",
        ].filter(Boolean);
        setResult(`Added ${parts.join(" and ")}. Confirm the wording in the portal before you submit.`);
        setText("");
      }
      onImported?.();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not save those questions. Check the text and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={dark ? "space-y-2 text-teal-100" : "space-y-2 text-foreground"}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={
          dark
            ? "min-h-11 rounded-lg border border-teal-700 px-2.5 text-xs font-semibold text-teal-50 hover:border-amber-300 sm:min-h-0"
            : "min-h-11 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:border-primary/60 sm:min-h-0"
        }
      >
        {open ? "Hide portal questions box" : "Paste questions from the funder portal"}
      </button>
      {open && (
        <div
          className={
            dark
              ? "space-y-2 rounded-lg border border-teal-800 bg-[#0b3d3a]/70 p-3 text-xs"
              : "space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs"
          }
        >
          <p className={dark ? "text-teal-200/80" : "text-muted-foreground"}>
            Does the application form need a sign-in? Copy its questions and paste them here. Put one
            question on each line, or paste each question and its help text in its own paragraph.
            Add a limit such as &ldquo;500 characters&rdquo; or &ldquo;250 words&rdquo; beside a
            question so AutoGrant keeps it.
          </p>
          <label className="block space-y-1">
            <span className="font-semibold">Questions from the portal</span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={5}
              maxLength={60_000}
              placeholder={
                "1. Describe your business. (500 characters)\n2. How will you use the grant? (250 words)"
              }
              className="w-full rounded-lg border border-border bg-background p-3 text-base sm:text-sm"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={dark ? "text-teal-200/70" : "text-muted-foreground"}>
              {text.length.toLocaleString("en-US")} characters
            </span>
            <button
              type="button"
              disabled={busy || text.trim().length < 10}
              onClick={() => void submit()}
              className="min-h-11 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40 sm:min-h-0"
            >
              {busy ? "Saving…" : "Add these questions"}
            </button>
          </div>
          {error && (
            <p role="alert" className={dark ? "text-amber-300" : "text-destructive"}>
              {error}
            </p>
          )}
          {result && (
            <p role="status" className={dark ? "text-teal-100" : "font-medium text-foreground"}>
              {result}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
