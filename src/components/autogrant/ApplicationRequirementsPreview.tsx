import { useState } from "react";
import { previewGrantRequirements } from "@/lib/grants-gov/grants.functions";
import type { GrantApplicationPreview } from "@/lib/grants/step2-verdict";
import { PortalQuestionsPaste } from "./PortalQuestionsPaste";

function limitLabel(
  prompt: GrantApplicationPreview["prompts"][number],
  characterMode?: "including_spaces" | "excluding_spaces" | "not_stated" | undefined,
): string {
  const parts: string[] = [];
  if (prompt.maxWords) parts.push(`${prompt.maxWords.toLocaleString("en-US")} words`);
  if (prompt.maxCharacters) {
    const countNote =
      characterMode === "excluding_spaces"
        ? " (spaces not counted)"
        : characterMode === "including_spaces"
          ? " (counts spaces)"
          : "";
    parts.push(`${prompt.maxCharacters.toLocaleString("en-US")} characters${countNote}`);
  }
  if (prompt.maxPages) parts.push(`${prompt.maxPages} page${prompt.maxPages === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

/**
 * Step 2 preview of the funder's application questions, limits, rubric, and
 * attachments. It reads the public notice only. It does not create a draft or
 * save anything to the Vault.
 */
export function ApplicationRequirementsPreview({
  grantId,
  title,
  officialUrl,
  applyUrl,
  grantsGovId,
  deadline,
  tone = "light",
}: {
  grantId: string;
  title: string;
  officialUrl?: string | undefined;
  /** The funder's own application form, when it is a different page. */
  applyUrl?: string | undefined;
  grantsGovId?: string | undefined;
  deadline?: string | undefined;
  tone?: "light" | "dark" | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<GrantApplicationPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dark = tone === "dark";
  const url = /^https?:\/\//iu.test(officialUrl ?? "") ? officialUrl : undefined;
  const apply =
    /^https?:\/\//iu.test(applyUrl ?? "") && applyUrl !== url ? applyUrl : undefined;

  const load = async () => {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const result = await previewGrantRequirements({
        data: {
          id: grantId,
          title,
          ...(url ? { officialUrl: url } : {}),
          ...(apply ? { applyUrl: apply } : {}),
          ...(grantsGovId && /^\d{3,}$/u.test(grantsGovId) ? { grantsGovId } : {}),
          ...(deadline && deadline.trim() ? { deadline: deadline.trim() } : {}),
        },
      });
      setPreview(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not read the public notice. Open the funder's page.",
      );
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !preview && !loading) void load();
  };

  return (
    <div className={dark ? "space-y-2 text-teal-100" : "space-y-2 text-foreground"}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={
          dark
            ? "h-8 rounded-lg border border-teal-700 px-2.5 text-xs font-semibold text-teal-50 hover:border-amber-300"
            : "rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:border-primary/60"
        }
      >
        {open ? "Hide application requirements" : "Inspect application requirements"}
      </button>
      {open && (
        <section
          aria-label="Application requirements preview"
          className={
            dark
              ? "space-y-2 rounded-lg border border-teal-800 bg-[#0b3d3a]/70 p-3 text-[11px]"
              : "space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs"
          }
        >
          <p className="font-semibold">What the application asks</p>
          {loading && <p className="opacity-80">Reading the public notice…</p>}
          {error && (
            <p role="alert" className={dark ? "text-amber-300" : "text-destructive"}>
              {error}
            </p>
          )}
          {preview && (
            <>
              {preview.notes.length > 0 && (
                <ul className={dark ? "list-disc space-y-1 pl-4 text-teal-200/80" : "list-disc space-y-1 pl-4 text-muted-foreground"}>
                  {preview.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
              {preview.playbook &&
                (() => {
                  const c = preview.playbook.constraints;
                  const lines: string[] = [];
                  if (c.eligibleActivities?.activities.length) {
                    lines.push(`Eligible activities: ${c.eligibleActivities.activities.join(", ")}.`);
                  }
                  if (c.minInvestment) {
                    lines.push(`Minimum investment: $${c.minInvestment.amount.toLocaleString("en-US")}.`);
                  }
                  if (c.minJobs) {
                    lines.push(
                      `New jobs: at least ${c.minJobs.jobs} new job${c.minJobs.jobs === 1 ? "" : "s"}.`,
                    );
                  }
                  if (c.maxRevenue) {
                    lines.push(`Revenue cap: $${c.maxRevenue.amount.toLocaleString("en-US")} or less.`);
                  }
                  if (c.requiresExistingBusiness) lines.push("Existing operating business required.");
                  if (c.requiresPriorFederalAward) lines.push("Prior federal award required.");
                  if (c.requiresEin) lines.push("EIN required.");
                  if (c.requiresUei) lines.push("Active UEI required.");
                  if (c.minAge) lines.push(`Applicant must be age ${c.minAge.age} or older.`);
                  if (c.costShare?.required) {
                    lines.push(
                      c.costShare.percentage
                        ? `Cost share: ${c.costShare.percentage}% match.`
                        : "Cost share required.",
                    );
                  }
                  if (c.requiresCheckingAccount) {
                    lines.push("Verified business checking account named.");
                  }
                  if (!lines.length) return null;
                  return (
                    <div className="space-y-1.5">
                      <p className="font-semibold">Rules stated by this grant</p>
                      <ul className="list-disc space-y-1 pl-4">
                        {lines.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
              {preview.playbook?.constraints.unallowableCosts && (
                <div className="space-y-1">
                  <p className="font-semibold">What the money cannot pay for</p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {preview.playbook.constraints.unallowableCosts.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <p className={dark ? "text-teal-200/70" : "text-muted-foreground"}>
                    Source: “{preview.playbook.constraints.unallowableCosts.evidenceQuote}”
                  </p>
                </div>
              )}
              {preview.playbook?.spaceBudget && (
                <div className="space-y-1.5">
                  <p className="font-semibold">
                    Word budget: {preview.playbook.spaceBudget.totalWords.toLocaleString("en-US")}{" "}
                    words in total
                  </p>
                  <p className={dark ? "text-teal-200/70" : "text-muted-foreground"}>
                    {preview.playbook.spaceBudget.basis === "estimated_from_pages"
                      ? `The notice states a ${preview.playbook.spaceBudget.pageLimit}-page limit and no word cap. The words are an estimate at ${preview.playbook.spaceBudget.wordsPerPage} words per page. `
                      : "The notice states a word limit. "}
                    {preview.playbook.spaceBudget.weightBasis === "rubric"
                      ? "Each share follows the rubric weights the notice publishes."
                      : preview.playbook.spaceBudget.weightBasis === "rubric_partial"
                        ? `The notice publishes weights for ${preview.playbook.spaceBudget.publishedWeightPercent}% of the score. Shares follow those weights in proportion.`
                        : "The notice publishes no rubric weights for these questions, so the words are split equally. Check the notice for scoring priorities."}
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {preview.playbook.spaceBudget.sections.map((section, index) => (
                      <li key={`${index}-${section.title.slice(0, 40)}`}>
                        {section.title.length > 140
                          ? `${section.title.slice(0, 137)}…`
                          : section.title}{" "}
                        — about {section.targetWords.toLocaleString("en-US")} words ({section.sharePercent}%)
                        {section.matchedCriteria.length
                          ? `. Scored for: ${section.matchedCriteria.join("; ")}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.playbook?.unmatchedCriteria?.length ? (
                <p className={dark ? "text-amber-300" : "text-amber-800"}>
                  Rubric items with no matching question:{" "}
                  {preview.playbook.unmatchedCriteria.join("; ")}. Check these against the notice.
                </p>
              ) : null}
              {preview.playbook?.constraints.fileNaming && (
                <div className="space-y-1">
                  <p className="font-semibold">File naming rule</p>
                  <p>“{preview.playbook.constraints.fileNaming.rule}”</p>
                  <p className={dark ? "text-teal-200/70" : "text-muted-foreground"}>
                    {preview.playbook.constraints.fileNaming.allowed}
                  </p>
                </div>
              )}
              {preview.playbook && preview.playbook.documents.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">What you will write for this grant</p>
                  <ul className="list-disc space-y-1.5 pl-4">
                    {preview.playbook.documents.map((document, index) => (
                      <li key={`${document.type}-${index}`}>
                        <span className="font-medium">{document.noticeTitle || document.label}</span>
                        {document.headings.length > 0 && (
                          <ul className="mt-0.5 list-disc space-y-0.5 pl-4 opacity-80">
                            {document.headings.map((heading) => {
                              const maxWords = document.wordLimits[heading];
                              const maxCharacters = document.characterLimits[heading];
                              const maxPages = document.pageLimits[heading];
                              const parts: string[] = [];
                              if (maxWords) parts.push(`${maxWords} words`);
                              if (maxCharacters) parts.push(`${maxCharacters} characters`);
                              if (maxPages) {
                                parts.push(`${maxPages} page${maxPages === 1 ? "" : "s"}`);
                              }
                              return (
                                <li key={heading}>
                                  {heading}
                                  {parts.length > 0 ? ` — ${parts.join(" · ")}` : ""}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.playbook && preview.playbook.uploads.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Files to collect or upload</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {preview.playbook.uploads.map((upload) => (
                      <li key={upload.name}>
                        <span className="font-medium">{upload.name}</span>
                        {upload.mandatory ? "" : " (optional)"}
                        {upload.leadTime === "long_lead" ? " — start now (long lead)" : ""}
                        <span className="block opacity-80">
                          {upload.leadTimeNote} Safe file name: {upload.safeFileName}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.playbook && preview.playbook.steps.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Steps for this grant</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {preview.playbook.steps.map((step) => (
                      <li key={step.key}>
                        <span className="font-medium">{step.label}</span>
                        {step.hint ? <span className="opacity-80"> — {step.hint}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.playbook &&
                preview.playbook.rules.some((rule) =>
                  ["eligibility", "registration", "narrative", "other"].includes(rule.category),
                ) && (
                  <div className="space-y-1.5">
                    <p className="font-semibold">Other rules for this grant</p>
                    <ul className="list-disc space-y-1 pl-4">
                      {preview.playbook.rules
                        .filter((rule) =>
                          ["eligibility", "registration", "narrative", "other"].includes(
                            rule.category,
                          ),
                        )
                        .map((rule) => (
                          <li key={rule.id}>
                            <span className="font-medium">{rule.label}:</span> {rule.requirement}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              {preview.prompts.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Questions ({preview.prompts.length})</p>
                  <ol className="list-decimal space-y-2 pl-4">
                    {preview.prompts.map((prompt, index) => {
                      const limits = limitLabel(
                        prompt,
                        preview.playbook?.constraints.characterCountMode,
                      );
                      return (
                        <li key={`${index}-${prompt.question.slice(0, 60)}`}>
                          <p>{prompt.question}</p>
                          {limits && (
                            <p className={dark ? "mt-1 font-semibold text-amber-200" : "mt-1 font-semibold text-primary"}>
                              Limit: {limits}
                            </p>
                          )}
                          {prompt.targetWords !== undefined && (
                            <p className="opacity-80">
                              Target: about {prompt.targetWords.toLocaleString("en-US")} words
                              {prompt.targetSharePercent !== undefined
                                ? ` (${prompt.targetSharePercent}% of the total)`
                                : ""}
                            </p>
                          )}
                          {prompt.matchedCriteria?.length ? (
                            <p className="opacity-80">
                              Reviewer scores:{" "}
                              {prompt.matchedCriteria
                                .map(
                                  (criterion) =>
                                    `${criterion.criterion}${criterion.weightPercent !== undefined ? ` (${criterion.weightPercent}%)` : ""}`,
                                )
                                .join("; ")}
                            </p>
                          ) : null}
                          {prompt.userProvided && (
                            <p className={dark ? "text-amber-300" : "text-amber-800"}>
                              Added from the funder portal. Confirm the wording and limits in the
                              form before you submit.
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
              {preview.criteria.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">How reviewers score it ({preview.criteria.length})</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {preview.criteria.map((item, index) => (
                      <li key={`${index}-${item.criterion.slice(0, 60)}`}>
                        {item.criterion}
                        {item.weightPercent !== undefined
                          ? ` — ${item.weightPercent}%`
                          : " — weight not stated"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.periodOfPerformance?.months && (
                <p>
                  <span className="font-semibold">Project period:</span>{" "}
                  {preview.periodOfPerformance.months} months
                </p>
              )}
              {preview.administrativeItems.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Limits and format rules</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {preview.administrativeItems.map((item) => (
                      <li key={item.id}>
                        <span className="font-medium">{item.label}:</span> {item.requirement}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.readStatus === "unreadable" && preview.notes.length === 0 && (
                <p className="opacity-80">
                  AutoGrant could not read the public notice. Open the funder&apos;s page.
                </p>
              )}
              <PortalQuestionsPaste
                grantId={grantId}
                title={title}
                portalUrl={url}
                tone={tone}
                onImported={() => void load()}
              />
              <p className={dark ? "text-teal-200/70" : "text-muted-foreground"}>
                Preview only. The official notice controls.
              </p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
