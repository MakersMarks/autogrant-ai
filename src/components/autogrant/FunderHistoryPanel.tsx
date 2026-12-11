import { useEffect, useState } from "react";

import type { Grant } from "@/lib/grants";
import { funderResearchLinks } from "@/lib/grants/funder-research";
import {
  loadFunderHistory,
  saveFunderHistory,
  type FunderHistoryRecord,
} from "@/lib/grants/funder-history";

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function recordFor(grant: Pick<Grant, "id" | "funder">, userId?: string): FunderHistoryRecord {
  return (
    loadFunderHistory(grant.id, userId) ?? {
      grantId: grant.id,
      funderName: grant.funder,
      checkedOn: "",
      pastAwards: "",
      averageAward: "",
      priorities: "",
      relationships: "",
      notes: "",
      complete: false,
    }
  );
}

/**
 * The funder-history step a professional grant writer runs before drafting:
 * read the funder's own record, look for past awards to similar applicants,
 * note the language and any relationship, then decide whether the program fits.
 *
 * Candid has no free public API. This panel links to Candid and the public
 * filings and records what the applicant finds. It never copies or invents a
 * Candid award.
 */
export function FunderHistoryPanel({
  grant,
  userId,
  onSaved,
}: {
  grant: Grant;
  userId?: string;
  onSaved?: () => void;
}) {
  const [draft, setDraft] = useState<FunderHistoryRecord>(() => recordFor(grant, userId));
  const [status, setStatus] = useState("");
  const grantId = grant.id;
  const funder = grant.funder;

  useEffect(() => {
    setDraft(recordFor({ id: grantId, funder }, userId));
    setStatus("");
  }, [grantId, funder, userId]);

  const isGovernment = /\[(?:federal|state|local)\]|government/i.test(
    `${grant.tier} ${grant.funder}`,
  );
  const links = funderResearchLinks({
    funderName: grant.funder,
    funderType: isGovernment ? "government" : "private_foundation",
    ...(grant.officialUrl ? { officialUrl: grant.officialUrl } : {}),
  });
  const hasFinding = [
    draft.pastAwards,
    draft.averageAward,
    draft.priorities,
    draft.relationships,
    draft.notes,
  ].some((value) => value.trim().length > 0);

  const update = <K extends keyof FunderHistoryRecord>(key: K, value: FunderHistoryRecord[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setStatus("");
  };

  const save = () => {
    if (draft.complete && !hasFinding) {
      setStatus(
        "Write what you found, or write “No public awards found,” before you mark the check.",
      );
      return;
    }
    const record: FunderHistoryRecord = {
      ...draft,
      funderName: grant.funder,
      checkedOn: today(),
      complete: draft.complete && hasFinding,
    };
    saveFunderHistory(record, userId);
    setDraft(record);
    setStatus(
      record.complete
        ? "Funder history saved. The research step is marked done."
        : "Draft saved. Mark the check when you finish the research.",
    );
    onSaved?.();
  };

  return (
    <section className="space-y-4">
      <div>
        <h4 className="text-sm font-bold">Funder history (Candid + public records)</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Professional grant writers check what the funder actually paid before they write. Candid
          is a paid database. AutoGrant has no Candid API key, so it cannot pull Candid records for
          you. Use your Candid login below, then record only what you find. AutoGrant never invents
          a past award.
        </p>
      </div>

      <ol className="space-y-1 text-xs text-muted-foreground">
        <li>1. Open the funder&apos;s Candid record and public filings.</li>
        <li>2. Look for past awards to businesses like yours.</li>
        <li>3. Record the award sizes, priorities, language and any relationship.</li>
        <li>4. Mark the check complete. The grant-writer path then moves to the build.</li>
      </ol>

      <div className="rounded-xl border border-border bg-background p-4">
        <p className="text-xs font-semibold">Research links</p>
        <ul className="mt-2 grid gap-3 sm:grid-cols-2">
          {links.map((link) => (
            <li key={link.label}>
              <a
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-primary underline underline-offset-2"
              >
                {link.label}
              </a>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{link.note}</p>
            </li>
          ))}
        </ul>
        {isGovernment && (
          <p className="mt-3 text-[11px] text-amber-700">
            Candid covers foundations and nonprofits, not government agencies. For this funder, use
            USAspending and the agency&apos;s own award history.
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-background p-4">
        <label className="block space-y-1 text-xs">
          <span className="font-semibold">Past awards to businesses like yours</span>
          <textarea
            value={draft.pastAwards}
            onChange={(event) => update("pastAwards", event.target.value)}
            rows={3}
            maxLength={4000}
            placeholder="Example: 2024 — $25,000 to a Cedar Rapids food business. Source: Candid grant record."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
          />
        </label>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold">Typical award size</span>
          <input
            value={draft.averageAward}
            onChange={(event) => update("averageAward", event.target.value)}
            maxLength={500}
            placeholder="$10,000–$50,000. State the source and year."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
          />
        </label>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold">Funder priorities and language</span>
          <textarea
            value={draft.priorities}
            onChange={(event) => update("priorities", event.target.value)}
            rows={3}
            maxLength={4000}
            placeholder="What the funder says it funds, in its own words."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
          />
        </label>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold">Relationship and contact history</span>
          <textarea
            value={draft.relationships}
            onChange={(event) => update("relationships", event.target.value)}
            rows={2}
            maxLength={4000}
            placeholder="Past meetings, program officers, invitations, LOI feedback."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
          />
        </label>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold">Other findings and sources</span>
          <textarea
            value={draft.notes}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            maxLength={4000}
            placeholder="Candid profile URL, 990 page, annual report page, date checked."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
          />
        </label>

        <label className="flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            checked={draft.complete}
            onChange={(event) => update("complete", event.target.checked)}
            className="mt-0.5"
          />
          <span>
            I checked Candid and the public records for this funder.
            <span className="block text-[11px] text-muted-foreground">
              If the record is empty, write “No public awards found.”
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
          >
            Save funder history
          </button>
          {draft.checkedOn && (
            <span className="text-[11px] text-muted-foreground">Last saved {draft.checkedOn}</span>
          )}
        </div>
        {status && (
          <p role="status" className="text-[11px] text-muted-foreground">
            {status}
          </p>
        )}
      </div>
    </section>
  );
}
