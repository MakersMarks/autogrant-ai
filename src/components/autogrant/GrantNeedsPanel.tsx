import { einExplanation, einLabel, type GrantNeeds } from "@/lib/grants/grant-needs";

const EIN_MARK: Record<GrantNeeds["ein"]["status"], string> = {
  required: "bg-amber-500",
  not_required: "bg-teal-600",
  not_stated: "bg-slate-400",
};

const EIN_TEXT: Record<GrantNeeds["ein"]["status"], string> = {
  required: "text-amber-800",
  not_required: "text-teal-800",
  not_stated: "text-muted-foreground",
};

/**
 * What one grant needs from the founder: its EIN rule, the base facts it
 * names, the documents AutoGrant writes, and the files only the founder can
 * upload. Every line comes from that grant's own checked words, so two grants
 * never share a made-up list.
 *
 * Shape: the grant's ask sheet. One ruled verdict for the EIN, then two ruled
 * columns, "Documents AutoGrant writes" and "Files you upload", because the
 * first question a founder asks is which pile each item belongs to.
 */
export function GrantNeedsPanel({
  needs,
  showHeading = true,
  className = "",
}: {
  needs: GrantNeeds;
  showHeading?: boolean;
  className?: string;
}) {
  const written = needs.documents.filter((document) => document.kind === "write");
  const uploads = needs.documents.filter((document) => document.kind === "upload");

  return (
    <section
      aria-label="What this grant needs"
      data-testid="grant-needs"
      className={`rounded-xl border border-border bg-background ${className}`}
    >
      {showHeading && (
        <div className="border-b border-border px-4 py-3">
          <h4 className="text-sm font-bold">What this grant needs</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Read from this grant&apos;s own listing. Check the funder&apos;s page before you apply.
          </p>
        </div>
      )}

      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${EIN_MARK[needs.ein.status]}`}
          />
          <p className={`text-sm font-bold ${EIN_TEXT[needs.ein.status]}`}>
            {einLabel(needs.ein.status)}
          </p>
          <p className="text-xs leading-snug text-muted-foreground">
            {einExplanation(needs.ein)}
          </p>
        </div>
        {needs.ein.evidence && (
          <p className="mt-1 pl-4 text-[11px] leading-snug text-muted-foreground">
            The listing says: &ldquo;{needs.ein.evidence}&rdquo;
          </p>
        )}
      </div>

      {needs.info.length > 0 && (
        <div className="border-b border-border px-4 py-3">
          <p className="text-xs font-semibold">Info you give</p>
          <ul className="mt-1.5 space-y-1.5">
            {needs.info.map((item) => (
              <li key={item.key} className="text-xs leading-snug">
                <span className="font-medium">{item.label}:</span>{" "}
                <span className="text-muted-foreground">{item.detail}</span>
                {item.evidence && (
                  <span className="mt-0.5 line-clamp-2 block text-[11px] text-muted-foreground">
                    From the listing: &ldquo;{item.evidence}&rdquo;
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div
        className={`grid gap-y-4 px-4 py-3 ${written.length > 0 ? "sm:grid-cols-2" : ""}`}
      >
        {written.length > 0 && (
          <div>
            <p className="text-xs font-semibold">Documents AutoGrant writes</p>
            <ul className="mt-1.5 space-y-1">
              {written.map((document) => (
                <li key={document.key} className="text-xs leading-snug">
                  <span className="font-medium">{document.name}</span>
                  <span className="text-muted-foreground">
                    {" — "}
                    {document.source === "standard"
                      ? "a standard document until the notice is read"
                      : "named in the notice"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div
          className={
            written.length > 0 ? "sm:border-l sm:border-border sm:pl-4" : ""
          }
        >
          <p className="text-xs font-semibold">Files you upload</p>
          {uploads.length > 0 ? (
            <ul className="mt-1.5 space-y-1.5">
              {uploads.map((document) => (
                <li key={document.key} className="text-xs leading-snug">
                  <span className="font-medium">{document.name}</span>
                  {!document.mandatory && (
                    <span className="text-muted-foreground"> (requested, not required)</span>
                  )}
                  <span className="text-muted-foreground">
                    {" — "}
                    {document.source === "notice"
                      ? "asked for in the notice"
                      : "named in the listing"}
                  </span>
                  {document.evidence && (
                    <span className="mt-0.5 line-clamp-2 block text-[11px] text-muted-foreground">
                      From the listing: &ldquo;{document.evidence}&rdquo;
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-xs text-muted-foreground">
              This listing does not name any files to upload. Read the official notice to confirm.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
