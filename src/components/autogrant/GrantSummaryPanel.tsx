import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import type { Grant } from "@/lib/grants";
import {
  deadlineRepeatText,
  deadlineTimeText,
  resolveDeadlineDetail,
} from "@/lib/grants/deadline-detail";
import {
  funderIdentityText,
  hasFunderIdentity,
  resolveGrantFunderIdentity,
} from "@/lib/grants/funder-identity";
import { summarizeGrantListing } from "@/lib/grants-gov/grants.functions";
import { grantNeeds } from "@/lib/grants/grant-needs";
import { visibleSamTextLines } from "@/lib/grants/sam-registration";
import { GrantNeedsPanel } from "./GrantNeedsPanel";
import { ApplicationRequirementsPreview } from "./ApplicationRequirementsPreview";
import { costShareObligation, effortTier, step2ListingFromGrant } from "@/lib/grants/step2-verdict";

type SummaryGrant = Grant & {
  eligibleEntityTypes?: readonly string[];
};

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 break-words text-xs text-foreground">{value || "Not stated"}</p>
    </div>
  );
}

/**
 * The grant itself, before any writing starts.
 *
 * Every grant opens here, including a checked directory row. The saved facts are
 * shown first, so there is always something to read even when the AI is busy or
 * unavailable. The model summary is an extra, never the only source.
 */
export function GrantSummaryPanel({ grant }: { grant: SummaryGrant }) {
  const summarize = useServerFn(summarizeGrantListing);
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const officialNotice = grant as typeof grant & {
    sourceSolicitationUrl?: string;
    sourceUrl?: string;
  };
  const officialUrl =
    [
      grant.officialUrl,
      grant.guidelinesUrl,
      officialNotice.sourceSolicitationUrl,
      officialNotice.sourceUrl,
      grant.portalUrl,
    ].find((url) => /^https?:\/\//iu.test(url ?? "")) ?? "";
  // Preview and the Go / No-Go check read the notice page first. The apply
  // portal is a second read only when the notice states no question or rubric.
  const noticeUrl =
    [
      grant.guidelinesUrl,
      officialNotice.sourceSolicitationUrl,
      officialNotice.sourceUrl,
      grant.officialUrl,
      grant.portalUrl,
    ].find((url) => /^https?:\/\//iu.test(url ?? "")) ?? officialUrl;
  const applyGrant = grant as typeof grant & {
    directApplyUrl?: string;
    officialApplicationUrl?: string;
  };
  const applyUrl =
    [
      applyGrant.directApplyUrl,
      applyGrant.officialApplicationUrl,
      grant.portalUrl,
      grant.officialUrl,
    ].find((url) => /^https?:\/\//iu.test(url ?? "") && url !== noticeUrl) ?? "";
  const eligibility =
    grant.eligibilityReason ||
    (grant.eligibleEntityTypes?.length
      ? grant.eligibleEntityTypes.map((value) => value.replaceAll("_", " ")).join(", ")
      : "Not stated in the saved listing.");
  const requirements = visibleSamTextLines(grant.prerequisites);
  const summaryText = grant.summaryText?.trim() ?? "";
  const deadlineDetail = resolveDeadlineDetail({
    text: grant.deadline,
    closeDate: grant.closeDate ?? null,
    stored: grant.deadlineDetail,
  });
  const deadlineTime = deadlineTimeText(deadlineDetail);
  const deadlineRepeat = deadlineRepeatText(deadlineDetail);
  const funderIdentity = resolveGrantFunderIdentity(grant, {
    pageUrl: officialUrl || grant.officialUrl || grant.portalUrl,
  });
  const listing = step2ListingFromGrant(grant);
  const costShare = costShareObligation(listing);
  const effort = effortTier(listing);
  const needs = grantNeeds({
    title: grant.title,
    summaryText: grant.summaryText,
    eligibilityReason: grant.eligibilityReason,
    prerequisites: grant.prerequisites,
    requiredDocuments: grant.requiredDocuments,
    screen: grant.screen,
  });

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await summarize({
        data: {
          title: grant.title,
          funder: grant.funder,
          summaryText,
          eligibility,
          amount: grant.amount ?? "",
          deadline: [grant.deadline ?? "", deadlineTime ?? "", deadlineRepeat ?? ""]
            .filter(Boolean)
            .join(" · "),
          requirements,
          ...(officialUrl ? { officialUrl } : {}),
        },
      });
      setSummary(result.summary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The summary could not be written.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="break-words text-sm font-bold">Grant summary</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            What the saved listing says. Confirm every amount and date on the funder&apos;s page.
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run()}>
          {busy ? "Summarizing…" : "Summarize this grant"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Fact label="Award" value={grant.amount ?? ""} />
        <Fact label="Deadline" value={grant.deadline ?? ""} />
        {deadlineTime && <Fact label="Deadline time" value={deadlineTime} />}
        {deadlineRepeat && <Fact label="Repeat dates" value={deadlineRepeat} />}
        <Fact
          label="Funder"
          value={
            (hasFunderIdentity(funderIdentity) ? funderIdentityText(funderIdentity) : null) ??
            grant.funder ??
            ""
          }
        />
        <Fact label="Who can apply" value={eligibility} />
      </div>

      {costShare.required && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          {costShare.label} {costShare.detail}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">Estimated effort:</span> {effort.label}
      </p>
      <ApplicationRequirementsPreview
        grantId={grant.id}
        title={grant.title}
        officialUrl={noticeUrl}
        applyUrl={applyUrl || undefined}
        grantsGovId={/^\d{3,}$/u.test(grant.id) ? grant.id : undefined}
        deadline={grant.deadline ?? undefined}
      />

      <GrantNeedsPanel needs={needs} />

      <div>
        <p className="text-xs font-semibold">What the listing says</p>
        <p
          className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground"
          style={{
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 4,
            overflow: "hidden",
          }}
        >
          {summaryText ||
            "The saved listing has no description. Open the funder's page to read the full notice."}
        </p>
        {summaryText.length > 420 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-[11px] font-semibold text-primary">
              Read the full saved listing
            </summary>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
              {summaryText}
            </p>
          </details>
        )}
      </div>

      {requirements.length > 0 && (
        <div>
          <p className="text-xs font-semibold">What the funder requires</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            {requirements.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {officialUrl ? (
        <a
          href={officialUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex text-xs font-semibold text-primary underline underline-offset-2"
        >
          Open the funder&apos;s official page
        </a>
      ) : (
        <p className="text-xs text-amber-700">
          No official page is saved for this grant. Search the funder&apos;s site before you apply.
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {summary && (
        <div className="rounded-lg border border-primary/30 bg-muted/30 p-3">
          <p className="text-xs font-semibold">Summary</p>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed">{summary}</p>
          <p className="mt-2 text-[10px] text-muted-foreground">
            Summary of the saved listing, not a new source. Check the funder&apos;s page before you
            apply.
          </p>
        </div>
      )}
    </section>
  );
}
