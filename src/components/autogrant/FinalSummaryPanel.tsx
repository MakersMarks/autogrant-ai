import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { generateExecutiveSummary } from "@/lib/ai/ai.functions";
import { grantDeadlinePassed, type Grant } from "@/lib/grants";
import { trackEvent } from "@/lib/analytics/tracker";

export type FinalSummaryLimit = {
  maxWords?: number;
  maxCharacters?: number;
  source?: string;
};

export type FinalSummaryBudget = {
  total: number;
  grantRequest: number;
  match: number;
  lines: {
    label: string;
    amount: number;
    purpose?: string;
    milestone?: string;
  }[];
};

const money = (value: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);

/**
 * The executive summary is the last step. It needs the completed budget and a
 * drafted narrative, because it compresses both plus the profile and Vault.
 */
export function FinalSummaryPanel({
  grant,
  budget,
  draft,
  limit = null,
  legalBlockedReason = "",
  onOpenBudget,
  onOpenDocuments,
  onSummarySaved,
}: {
  grant: Pick<Grant, "id" | "title" | "funder"> & { deadline?: string };
  budget: FinalSummaryBudget | null;
  draft: string;
  limit?: FinalSummaryLimit | null;
  legalBlockedReason?: string;
  onOpenBudget: () => void;
  onOpenDocuments: () => void;
  onSummarySaved?: () => void;
}) {
  const summarize = useServerFn(generateExecutiveSummary);
  const [narrative, setNarrative] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const hasDraft = Boolean(draft.trim());
  const limitText =
    limit?.maxWords && limit?.maxCharacters
      ? `${limit.maxWords} words or ${limit.maxCharacters} characters`
      : limit?.maxWords
        ? `${limit.maxWords} words or fewer`
        : limit?.maxCharacters
          ? `${limit.maxCharacters} characters or fewer`
          : "500 words or fewer";
  const missing = [
    !budget ? "Build a complete budget." : "",
    !hasDraft ? "Draft the narrative." : "",
  ]
    .filter(Boolean)
    .join(" ");
  const closed = grant.deadline ? grantDeadlinePassed({ deadline: grant.deadline }) : false;

  if (missing) {
    return (
      <section className="space-y-3 rounded-xl border border-border bg-background p-4">
        <div>
          <h4 className="text-sm font-bold">Executive summary comes last</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            It uses your profile, Vault evidence, grant, draft and budget. Finish these first:
          </p>
        </div>
        <ul className="space-y-1.5 text-xs text-muted-foreground">
          {!budget && (
            <li className="flex items-center justify-between gap-3 rounded-md border border-border p-2">
              <span>Budget is not complete yet.</span>
              <Button variant="outline" size="sm" onClick={onOpenBudget}>
                Open budget
              </Button>
            </li>
          )}
          {!hasDraft && (
            <li className="flex items-center justify-between gap-3 rounded-md border border-border p-2">
              <span>The proposal narrative is not drafted yet.</span>
              <Button variant="outline" size="sm" onClick={onOpenDocuments}>
                Open documents
              </Button>
            </li>
          )}
        </ul>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-4">
      <div>
        <h4 className="text-sm font-bold">Executive summary</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Write this last. Keep it to one page unless the funder allows more. It uses your profile,
          Vault evidence, grant, budget and draft. Write in full sentences. Use headings only if the
          funder&apos;s prompt asks for them. Use plain text, not Markdown.{" "}
          {limit
            ? `Limit from the notice: ${limitText}. AutoGrant follows it.`
            : `AutoGrant limit: ${limitText}. The notice gave no summary limit. Check the funder's portal.`}
        </p>
      </div>

      <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">{grant.title}</p>
        <p>{grant.funder}</p>
        <p className="mt-1">
          Request {money(budget!.grantRequest)} of {money(budget!.total)} total project cost
          {budget!.match > 0 ? `, with ${money(budget!.match)} cost share` : ", with no cost share"}
          .
        </p>
      </div>

      {closed && (
        <p role="alert" className="text-xs text-amber-700">
          The stated deadline ({grant.deadline}) has passed. Check the funder page for a new cycle
          before you write the summary.
        </p>
      )}

      {legalBlockedReason && (
        <p role="alert" className="text-xs text-amber-700">
          {legalBlockedReason}
        </p>
      )}

      {!narrative && (
        <Button
          disabled={busy || closed || Boolean(legalBlockedReason)}
          onClick={async () => {
            if (closed || legalBlockedReason) return;
            setBusy(true);
            setError("");
            try {
              const result = await summarize({
                data: {
                  grantId: grant.id,
                  grantTitle: grant.title,
                  funder: grant.funder,
                  requestedAmount: money(budget!.grantRequest),
                  narrative: draft,
                  ...(limit?.maxWords ? { maxWords: limit.maxWords } : {}),
                  ...(limit?.maxCharacters ? { maxCharacters: limit.maxCharacters } : {}),
                  ...(limit?.source ? { summaryPrompt: limit.source } : {}),
                  budget: budget!,
                },
              });
              setNarrative(result.narrative);
              trackEvent("proposal_summary_generated", {
                properties: {
                  grant_id: grant.id,
                  words: result.narrative.trim().split(/\s+/u).filter(Boolean).length,
                },
              });
              onSummarySaved?.();
            } catch (e) {
              setError(e instanceof Error ? e.message : "The summary could not be written.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Writing…" : "Write executive summary"}
        </Button>
      )}

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {narrative && (
        <div className="space-y-2">
          <pre className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-foreground">
            {narrative}
          </pre>
          <p className="text-[11px] text-muted-foreground">
            Saved in your Vault as a PDF in Times New Roman 11 pt. Check every number and name
            before you send it.
          </p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setNarrative("")}>
            Write it again
          </Button>
        </div>
      )}
    </section>
  );
}
