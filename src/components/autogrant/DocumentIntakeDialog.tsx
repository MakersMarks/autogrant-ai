import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { analyzeVaultIntake, saveVaultIntake } from "@/lib/vault-intake.functions";
import {
  discardVaultIntakeFile,
  stageVaultIntakeFile,
  type StagedVaultIntake,
  type VaultUploadResult,
} from "@/lib/vault-intake";
import type { IntakeAnalysis, VaultCategoryTag } from "@/lib/ai/intake-classification";
import { resolveVaultCategory, vaultCategoryLabel } from "@/lib/grants";
import { withTimeout } from "@/lib/async-timeout";
import { friendlyClientError } from "@/lib/ai/client-errors";
import { vaultCategoryMetadata } from "@/lib/vault";

export type DocumentIntakeRequest = {
  file: File;
  source?: "spark" | "vault" | "autopilot" | "other";
  preferredSlotKey?: string;
  preferredSlotName?: string;
  preferredCategoryTag?: VaultCategoryTag;
  lockSlot?: boolean;
  grantId?: string;
};

const VAULT_INTAKE_SAVE_TIMEOUT_MESSAGE =
  "Saving is taking longer than expected. It may still finish. Check your Vault before you add this file again.";

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentIntakeDialog({
  request,
  onClose,
}: {
  request: DocumentIntakeRequest;
  onClose: (result: VaultUploadResult) => void;
}) {
  const analyze = useServerFn(analyzeVaultIntake);
  const save = useServerFn(saveVaultIntake);
  const [description, setDescription] = useState("");
  const [phase, setPhase] = useState<"describe" | "reading" | "review" | "saving">("describe");
  const [staged, setStaged] = useState<StagedVaultIntake | null>(null);
  const [analysis, setAnalysis] = useState<IntakeAnalysis | null>(null);
  const [error, setError] = useState("");
  const [saveTimedOut, setSaveTimedOut] = useState(false);

  const busy = phase === "reading" || phase === "saving";
  const destinationKey =
    request.lockSlot && request.preferredSlotKey ? request.preferredSlotKey : analysis?.slotKey;
  const destinationLabel =
    request.lockSlot && request.preferredSlotName
      ? request.preferredSlotName
      : analysis?.destinationLabel;
  const effectiveCategory = destinationKey
    ? resolveVaultCategory(
        destinationKey,
        request.preferredCategoryTag ?? analysis?.categoryTag ?? null,
      )
    : null;

  const cleanupStaged = (storagePath: string) => {
    // Cleanup must never keep the dialog in a busy phase. A stalled storage
    // request is bounded and allowed to fail silently; the server also removes
    // the review copy after a successful save or rejection.
    void withTimeout(
      discardVaultIntakeFile(storagePath),
      5_000,
      "Vault staging cleanup took too long.",
    ).catch(() => {});
  };

  const close = (result: VaultUploadResult, keepStaging = false) => {
    if (staged && !keepStaging) cleanupStaged(staged.storagePath);
    onClose(result);
  };

  const check = async () => {
    setError("");
    const text = description.trim();
    if (text.length < 3) {
      setError("Tell me what the document is before I read it.");
      return;
    }
    setPhase("reading");
    let nextStaged: StagedVaultIntake | null = null;
    let stageRequest: Promise<StagedVaultIntake> | null = null;
    try {
      stageRequest = stageVaultIntakeFile(request.file);
      nextStaged = await withTimeout(
        stageRequest,
        30_000,
        "Uploading the document took too long. Check your connection and try again.",
      );
      setStaged(nextStaged);
      const result = await withTimeout(
        analyze({
          data: {
            storagePath: nextStaged.storagePath,
            fileName: nextStaged.fileName,
            description: text,
            ...(request.preferredSlotKey ? { preferredSlotKey: request.preferredSlotKey } : {}),
          },
        }),
        90_000,
        "Reading the document took too long. Try again or use a smaller file.",
      );
      // A gateway error can leave the response empty. Never read `.analysis`
      // from nothing: that raw TypeError is what founders saw during the
      // Cloudflare 1102 outage.
      const checked = (result as { analysis?: IntakeAnalysis } | null | undefined)?.analysis;
      if (!checked || typeof checked !== "object") {
        throw new Error(
          "Stark could not read that document right now. Nothing was saved. Try again in a moment.",
        );
      }
      setAnalysis(checked);
      setPhase("review");
      if (!checked.relevant) {
        // The server removes a rejected staging object; do not try to delete it
        // again on close.
        setStaged(null);
      }
    } catch (cause) {
      if (nextStaged) cleanupStaged(nextStaged.storagePath);
      else if (stageRequest) {
        // The upload may finish after the timeout; clean up the late result so
        // a timed-out attempt does not leave a private staging object behind.
        void stageRequest.then(
          (late) => cleanupStaged(late.storagePath),
          () => {},
        );
      }
      setStaged(null);
      setError(friendlyClientError(cause, "The document could not be read. Try again in a moment."));
      setPhase("describe");
    }
  };

  const saveDocument = async () => {
    if (!staged || !analysis?.relevant || !destinationKey || saveTimedOut) return;
    setError("");
    setSaveTimedOut(false);
    setPhase("saving");
    const saveRequest = save({
      data: {
        storagePath: staged.storagePath,
        fileName: staged.fileName,
        description: description.trim(),
        slotKey: destinationKey,
        ...(effectiveCategory ? { categoryTag: effectiveCategory } : {}),
        ...(request.grantId ? { grantId: request.grantId } : {}),
      },
    });
    try {
      const doc = await withTimeout(saveRequest, 60_000, VAULT_INTAKE_SAVE_TIMEOUT_MESSAGE);
      setStaged(null);
      const { categoryTag, appliedFacts, ...savedDoc } = doc;
      onClose({
        ok: true,
        doc: { ...savedDoc, ...vaultCategoryMetadata(categoryTag ?? effectiveCategory) },
        analysis,
        ...(appliedFacts?.length ? { appliedFacts } : {}),
      });
    } catch (cause) {
      const rawMessage = cause instanceof Error ? cause.message : "";
      if (cause instanceof Error && rawMessage === VAULT_INTAKE_SAVE_TIMEOUT_MESSAGE) {
        // Do not delete the staging copy or report a definitive failure: the
        // server may still be finishing the insert. Blocking a retry avoids a
        // duplicate Vault row if it already succeeded. Clean up once the
        // underlying request actually settles.
        setSaveTimedOut(true);
        setError(rawMessage);
        setPhase("review");
        void saveRequest.then(
          () => cleanupStaged(staged.storagePath),
          () => cleanupStaged(staged.storagePath),
        );
        return;
      }
      // The server deletes a staging file it refuses to save, so this review
      // cannot be retried in place. Show a terminal result instead of a Save
      // button that would always fail, and clean up any staging copy left by a
      // network/storage failure.
      const message = friendlyClientError(
        cause,
        "The document could not be saved. Try again in a moment.",
      );
      cleanupStaged(staged.storagePath);
      setStaged(null);
      setAnalysis((current) =>
        current
          ? {
              ...current,
              relevant: false,
              rejectionReason: message,
              summary: message,
            }
          : current,
      );
      setError("");
      setPhase("review");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
      role="presentation"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-intake-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="document-intake-title"
              className="font-display text-base font-bold text-slate-900"
            >
              Add a document
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              I read the document and check that it fits your business. Then I suggest where it
              should go. Nothing is saved to your Vault until you say so.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              close(
                {
                  ok: false,
                  error: saveTimedOut ? VAULT_INTAKE_SAVE_TIMEOUT_MESSAGE : "Upload cancelled.",
                  reason: saveTimedOut ? "save_timeout" : "cancelled",
                },
                saveTimedOut,
              )
            }
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="truncate text-sm font-semibold text-slate-900">{request.file.name}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {fileSize(request.file.size)} · PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, TXT, MD, CSV,
            HTML, RTF, JPG, or PNG
          </p>
        </div>

        {phase === "describe" && (
          <div className="mt-4 space-y-3">
            <label className="block text-xs text-slate-700">
              What is this document, and what should it be used for?
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="Example: This is our IRS EIN confirmation letter. It proves our tax ID for grant applications."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </label>
            <p className="text-[11px] text-slate-500">
              Be specific. The file itself must match what you say it is. A label alone does not
              make an unrelated file relevant.
            </p>
            {request.preferredSlotName && (
              <p className="text-[11px] text-slate-600">
                Vault type you picked:{" "}
                <span className="font-semibold text-slate-900">{request.preferredSlotName}</span>
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700"
              >
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void check()}
              className="w-full rounded-lg bg-amber-300 px-3 py-2 text-sm font-bold text-slate-900 hover:bg-amber-200"
            >
              Read &amp; check document
            </button>
          </div>
        )}

        {phase === "reading" && (
          <div className="mt-6 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
            Reading every page and checking if this document fits your Vault…
          </div>
        )}

        {(phase === "review" || phase === "saving") && analysis && (
          <div className="mt-4 space-y-3">
            <div
              className={`rounded-lg border p-3 ${
                analysis.relevant ? "border-teal-200 bg-teal-50" : "border-red-200 bg-red-50"
              }`}
            >
              <p
                className={`text-sm font-bold ${analysis.relevant ? "text-teal-800" : "text-red-700"}`}
              >
                {analysis.unreadable
                  ? "I couldn't read this document"
                  : analysis.relevant
                    ? "This document aligns with your business or grant work"
                    : "This document does not fit your business or grant work"}
              </p>
              <p className="mt-1 text-xs text-slate-600">{analysis.summary}</p>
              {!analysis.relevant && analysis.rejectionReason && (
                <p className="mt-2 text-xs font-semibold text-red-700">
                  {analysis.rejectionReason}
                </p>
              )}
            </div>

            <dl className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="grid grid-cols-[7rem_1fr] gap-2">
                <dt className="text-slate-500">Identified as</dt>
                <dd className="text-slate-900">{analysis.documentType}</dd>
              </div>
              {analysis.relevant ? (
                <>
                  <div className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="text-slate-500">Goes to</dt>
                    <dd className="text-slate-900">
                      {destinationLabel ?? "Other business/grant document"}
                    </dd>
                  </div>
                  {effectiveCategory && (
                    <div className="grid grid-cols-[7rem_1fr] gap-2">
                      <dt className="text-slate-500">Category</dt>
                      <dd className="text-slate-900">{vaultCategoryLabel(effectiveCategory)}</dd>
                    </div>
                  )}
                  <div className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="text-slate-500">Use it for</dt>
                    <dd className="text-slate-900">{analysis.purpose}</dd>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <dt className="text-slate-500">Vault</dt>
                  <dd className="font-semibold text-red-700">Not saved</dd>
                </div>
              )}
              <div className="grid grid-cols-[7rem_1fr] gap-2">
                <dt className="text-slate-500">Read</dt>
                <dd className="text-slate-900">
                  {analysis.charactersRead.toLocaleString("en-US")} characters
                  {analysis.textTruncated
                    ? analysis.method === "ai"
                      ? " (full text saved; the AI read a short start and end because the file is very long)"
                      : " (full text saved; simple rules scanned a long excerpt)"
                    : ""}
                </dd>
              </div>
              {request.lockSlot &&
                request.preferredSlotKey &&
                analysis.slotKey !== request.preferredSlotKey && (
                  <div className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="text-slate-500">Suggestion</dt>
                    <dd className="text-amber-700">
                      We suggest {analysis.destinationLabel}. We will save it under the Vault type
                      you picked instead.
                    </dd>
                  </div>
                )}
            </dl>

            {analysis.facts && analysis.facts.length > 0 && (
              <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
                <p className="text-xs font-bold text-teal-900">
                  Details found in this document
                </p>
                <ul className="mt-2 space-y-2">
                  {analysis.facts.map((fact) => (
                    <li key={fact.key} className="text-xs text-slate-900">
                      <span className="text-slate-600">{fact.label}: </span>
                      <span className="font-semibold">{fact.value}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        From: “{fact.evidence}”
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-slate-600">
                  When you save, I add these to your profile only if the field is empty. I never
                  replace an answer you already gave.
                </p>
              </div>
            )}

            {analysis.note && <p className="text-[11px] text-slate-500">{analysis.note}</p>}
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {analysis.relevant ? (
                <button
                  type="button"
                  disabled={phase === "saving" || saveTimedOut}
                  onClick={() => void saveDocument()}
                  className="flex-1 rounded-lg bg-amber-300 px-3 py-2 text-sm font-bold text-slate-900 hover:bg-amber-200 disabled:opacity-50"
                >
                  {phase === "saving"
                    ? "Saving to Vault…"
                    : saveTimedOut
                      ? "Save status unknown"
                      : "Save to Vault"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    close({
                      ok: false,
                      error: analysis.rejectionReason ?? "This document was not added.",
                      analysis,
                    })
                  }
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              )}
              {analysis.relevant && (
                <button
                  type="button"
                  disabled={phase === "saving"}
                  onClick={() =>
                    close(
                      {
                        ok: false,
                        error: saveTimedOut
                          ? VAULT_INTAKE_SAVE_TIMEOUT_MESSAGE
                          : "Upload cancelled.",
                        reason: saveTimedOut ? "save_timeout" : "cancelled",
                      },
                      saveTimedOut,
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  {saveTimedOut ? "Close" : "Don't save"}
                </button>
              )}
            </div>
            <p className="text-[10px] text-slate-500">
              {analysis.relevant
                ? "Nothing is saved until you click Save to Vault. The file stays in a private holding area during this review."
                : "This file was rejected and is not in your Vault."}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
