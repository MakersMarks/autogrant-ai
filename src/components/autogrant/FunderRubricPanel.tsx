import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { criterionSectionIndex } from "@/lib/ai/proposal-policy";

type Criteria = NonNullable<GrantRequirementBOM["rubricCriteria"]>;

/**
 * The funder's published scoring rubric, shown on the grant before any draft.
 *
 * The reader keeps a criterion only when it found the funder's exact words, so
 * an empty list is a fact about the notice, not a failure to look. Say that
 * instead of filling the space with a guessed rubric.
 */
export function FunderRubricPanel({
  read,
  criteria = [],
  extractionStatus,
  periodMonths,
  outline,
  sourceUrl,
  summary,
  fromSavedRead = false,
  canRead = true,
  onRead,
  readBusy = false,
  readError = "",
}: {
  read: boolean;
  criteria?: Criteria | undefined;
  extractionStatus?: GrantRequirementBOM["extractionStatus"] | undefined;
  /** The period of performance the notice states, in months. */
  periodMonths?: number | undefined;
  /** The planned section headings, so each criterion shows where it is answered. */
  outline?: readonly string[] | undefined;
  sourceUrl?: string | undefined;
  summary?: string | undefined;
  /** The read shown comes from the Vault, not from this session. */
  fromSavedRead?: boolean;
  /** False when no URL or pasted text can be read yet. */
  canRead?: boolean;
  onRead?: (() => void) | undefined;
  readBusy?: boolean;
  readError?: string;
}) {
  const weighted = criteria.filter((item) => typeof item.weightPercent === "number");
  const totalWeight =
    Math.round(weighted.reduce((sum, item) => sum + (item.weightPercent ?? 0), 0) * 10) / 10;

  return (
    <section className="space-y-2 rounded-xl border border-primary/30 bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">What you're judged on</h4>
        <span className="text-[11px] text-muted-foreground">
          {read
            ? criteria.length
              ? `${criteria.length} published ${criteria.length === 1 ? "criterion" : "criteria"}${fromSavedRead ? " · saved read" : ""}`
              : `No published rubric found${fromSavedRead ? " · saved read" : ""}`
            : "Not read yet"}
        </span>
      </div>

      {!read ? (
        <>
          <p className="text-xs text-muted-foreground">
            No rubric has been read for this grant yet. AutoGrant will not guess what the funder
            scores.
          </p>
          {canRead && onRead ? (
            <button
              type="button"
              onClick={onRead}
              disabled={readBusy}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              {readBusy ? "Reading the notice…" : "Read the notice and show the rubric"}
            </button>
          ) : (
            <p className="text-[11px] text-amber-700">
              Open Grant Requirements to paste the notice text or upload its PDF. The rubric is read
              from that source.
            </p>
          )}
          {readError && (
            <p role="alert" className="text-xs text-destructive">
              {readError}
            </p>
          )}
        </>
      ) : criteria.length ? (
        <>
          <ul className="space-y-1.5">
            {criteria.map((item, index) => {
              const owner = outline?.length ? criterionSectionIndex(outline, item.criterion) : -1;
              return (
                <li key={`${index}-${item.criterion}`} className="flex gap-2 text-xs">
                  <span className="w-4 shrink-0 text-right text-muted-foreground">
                    {index + 1}.
                  </span>
                  <span className="flex-1">
                    <span className="font-medium">{item.criterion}</span>
                    {outline?.length ? (
                      <span className="block text-[11px] text-muted-foreground">
                        {owner >= 0
                          ? `Answered in “${outline[owner]}”`
                          : "No planned section names this; answer it across the draft."}
                      </span>
                    ) : null}
                  </span>
                  {item.weightPercent === undefined ? null : (
                    <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                      {item.weightPercent}%
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            {weighted.length === 0
              ? "The notice lists these criteria without weights."
              : weighted.length === criteria.length
                ? `Weights total ${totalWeight}% across these criteria.`
                : `${weighted.length} of ${criteria.length} criteria publish a weight; they total ${totalWeight}%.`}{" "}
            These are the funder's own criteria; AutoGrant did not invent them.
          </p>
          {fromSavedRead && (
            <p className="text-[11px] text-muted-foreground">
              From your saved read of this grant. Read the notice again if the funder changed it.
            </p>
          )}
          {sourceUrl && (
            <a
              className="text-[11px] text-primary underline"
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Read the funder's own wording
            </a>
          )}
          {extractionStatus === "partial" && (
            <p className="text-[11px] text-amber-700">
              The read was partial, so part of the notice may hold more criteria. Check the funder's
              review section.
            </p>
          )}
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {extractionStatus === "portal_only"
              ? "AutoGrant could not read the public notice text. Open the funder's portal and check its review criteria; AutoGrant will not guess."
              : "The notice AutoGrant read published no list of scored criteria. Check the funder's review section or ask the program officer before you draft."}
          </p>
          {sourceUrl && (
            <a
              className="text-[11px] text-primary underline"
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Check the official notice
            </a>
          )}
        </>
      )}

      {read && periodMonths ? (
        <p className="text-[11px] text-muted-foreground">
          Period of performance: {periodMonths} months. Plan the work from the award date through
          that window.
        </p>
      ) : null}
      {read && fromSavedRead && canRead && onRead ? (
        <button
          type="button"
          onClick={onRead}
          disabled={readBusy}
          className="rounded-lg border border-border px-3 py-1.5 text-[11px] font-semibold disabled:opacity-40"
        >
          {readBusy ? "Reading the notice…" : "Read the notice again"}
        </button>
      ) : null}
      {read && readError ? (
        <p role="alert" className="text-xs text-destructive">
          {readError}
        </p>
      ) : null}

      {summary && (
        <details className="pt-1">
          <summary className="cursor-pointer text-[11px] text-muted-foreground">
            The funder's summary of this program
          </summary>
          <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{summary}</p>
        </details>
      )}
    </section>
  );
}
