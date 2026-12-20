import { useState } from "react";
import { previewGrantRequirements } from "@/lib/grants-gov/grants.functions";
import type { GrantApplicationPreview } from "@/lib/grants/step2-verdict";

function limitLabel(prompt: GrantApplicationPreview["prompts"][number]): string {
  const parts: string[] = [];
  if (prompt.maxWords) parts.push(`${prompt.maxWords.toLocaleString("en-US")} words`);
  if (prompt.maxCharacters) {
    parts.push(`${prompt.maxCharacters.toLocaleString("en-US")} characters`);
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
  grantsGovId,
  tone = "light",
}: {
  grantId: string;
  title: string;
  officialUrl?: string | undefined;
  grantsGovId?: string | undefined;
  tone?: "light" | "dark" | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<GrantApplicationPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dark = tone === "dark";
  const url = /^https?:\/\//iu.test(officialUrl ?? "") ? officialUrl : undefined;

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
          ...(grantsGovId && /^\d{3,}$/u.test(grantsGovId) ? { grantsGovId } : {}),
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
              {preview.prompts.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Questions ({preview.prompts.length})</p>
                  <ol className="list-decimal space-y-2 pl-4">
                    {preview.prompts.map((prompt, index) => {
                      const limits = limitLabel(prompt);
                      return (
                        <li key={`${index}-${prompt.question.slice(0, 60)}`}>
                          <p>{prompt.question}</p>
                          {limits && (
                            <p className={dark ? "mt-1 font-semibold text-amber-200" : "mt-1 font-semibold text-primary"}>
                              Limit: {limits}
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
                  <p className="font-semibold">Files, limits, and format rules</p>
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
