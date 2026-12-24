import { useRef } from "react";
import { ExternalLink, X } from "lucide-react";

import { useDialogFocus } from "@/hooks/useDialogFocus";
import type { Grant } from "@/lib/grants";
import { deadlineCountdown, formatDeadline } from "@/lib/application-plan";
import type { NeedNotice } from "@/lib/grants/notices";
import { einExplanation, einLabel, grantNeeds } from "@/lib/grants/grant-needs";
import { costShareObligation, effortTier, step2ListingFromGrant } from "@/lib/grants/step2-verdict";
import { ApplicationRequirementsPreview } from "./ApplicationRequirementsPreview";

export type NoticeTarget =
  { kind: "grant"; notice: NeedNotice; grant: Grant } | { kind: "application"; notice: NeedNotice };

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 break-words text-xs font-semibold text-slate-900">
        {value || "Not stated"}
      </p>
    </div>
  );
}

/**
 * The grant behind a notification. It opens from the line the founder clicked,
 * so the next choice is explicit: start a proposal, open the grant list, or open
 * the application that is already in the tracker.
 */
export function GrantNoticeDialog({
  target,
  onClose,
  onStartProposal,
  onOpenGrants,
  onOpenTracker,
}: {
  target: NoticeTarget;
  onClose: () => void;
  onStartProposal: (grant: Grant) => void;
  onOpenGrants: () => void;
  onOpenTracker: () => void;
}) {
  const dialog = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialog, true, onClose);

  const notice = target.notice;
  const isApplication = target.kind === "application";
  const grant = target.kind === "grant" ? target.grant : null;
  const noticeGrant = grant as
    | (NonNullable<typeof grant> & {
        sourceSolicitationUrl?: string;
        sourceUrl?: string;
      })
    | null;
  const officialUrl = noticeGrant
    ? [
        noticeGrant.officialUrl,
        noticeGrant.guidelinesUrl,
        noticeGrant.sourceSolicitationUrl,
        noticeGrant.sourceUrl,
        noticeGrant.portalUrl,
        notice.url,
      ].find((url) => /^https?:\/\//iu.test(url ?? ""))
    : "";
  const noticeUrl = noticeGrant
    ? [
        noticeGrant.guidelinesUrl,
        noticeGrant.sourceSolicitationUrl,
        noticeGrant.sourceUrl,
        noticeGrant.officialUrl,
        noticeGrant.portalUrl,
        notice.url,
      ].find((url) => /^https?:\/\//iu.test(url ?? "")) || officialUrl
    : "";
  const noticeGrantApply = grant as
    | (NonNullable<typeof grant> & {
        directApplyUrl?: string;
        officialApplicationUrl?: string;
      })
    | null;
  const applyUrl =
    [
      noticeGrantApply?.directApplyUrl,
      noticeGrantApply?.officialApplicationUrl,
      noticeGrantApply?.portalUrl,
      noticeGrantApply?.officialUrl,
    ].find((url) => /^https?:\/\//iu.test(url ?? "") && url !== noticeUrl) ?? "";
  const listing = grant ? step2ListingFromGrant(grant) : null;
  const costShare = listing ? costShareObligation(listing) : null;
  const effort = listing ? effortTier(listing) : null;
  const needs = grant
    ? grantNeeds({
        title: grant.title,
        summaryText: grant.summaryText,
        eligibilityReason: grant.eligibilityReason,
        prerequisites: grant.prerequisites,
        requiredDocuments: grant.requiredDocuments,
        screen: grant.screen,
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="grant-notice-title"
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-700">
              {isApplication ? "Application to finish" : "Grant from your notification"}
            </p>
            <h2
              id="grant-notice-title"
              className="mt-1 break-words font-display text-lg font-bold leading-tight text-slate-900"
            >
              {notice.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close grant details"
            className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-slate-300 hover:text-slate-800"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        {isApplication ? (
          <>
            <p className="mt-3 text-xs leading-relaxed text-slate-600">{notice.detail}</p>
            {notice.date ? (
              <p className="mt-1 text-xs font-semibold text-slate-700">
                {formatDeadline(notice.date)} ({deadlineCountdown(notice.date)})
              </p>
            ) : null}
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              This grant is already in your tracker. Open it there to continue the draft or update
              its status.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenTracker}
                className="rounded-lg bg-[#062e2f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0b3d3a]"
              >
                Open application in tracker
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300"
              >
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              {notice.detail}
              {notice.date ? (
                <>
                  {" · "}
                  <span className="font-semibold text-slate-800">
                    {formatDeadline(notice.date)} ({deadlineCountdown(notice.date)})
                  </span>
                </>
              ) : null}
            </p>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Fact label="Funder" value={grant?.funder ?? ""} />
              <Fact label="Award" value={grant?.amount ?? ""} />
              <Fact
                label="Deadline"
                value={notice.date ? formatDeadline(notice.date) : notice.detail}
              />
              <Fact label="Listing" value="Saved grant" />
              {costShare && (
                <Fact
                  label="Cost share"
                  value={costShare.label.replace(/^Cost share:\s*/u, "")}
                />
              )}
              {effort && <Fact label="Estimated effort" value={effort.label} />}
              {needs && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 sm:col-span-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    EIN
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-900">
                    {einLabel(needs.ein.status)}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                    {einExplanation(needs.ein)}
                  </p>
                </div>
              )}
            </div>

            {costShare?.required ? (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                {costShare.label} {costShare.detail}
              </p>
            ) : null}

            {grant?.summaryText ? (
              <p className="mt-3 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
                {grant.summaryText}
              </p>
            ) : null}

            {grant ? (
              <div className="mt-3">
                <ApplicationRequirementsPreview
                  grantId={grant.id}
                  title={grant.title}
                  officialUrl={noticeUrl}
                  applyUrl={applyUrl || undefined}
                  grantsGovId={/^\d{3,}$/u.test(grant.id) ? grant.id : undefined}
                  deadline={grant.deadline ?? undefined}
                />
              </div>
            ) : null}

            {officialUrl ? (
              <a
                href={officialUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 underline underline-offset-2"
              >
                Open the funder&apos;s official page
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            ) : (
              <p className="mt-3 text-[11px] text-slate-500">
                No official page is saved for this grant. Search the funder&apos;s site before you
                apply.
              </p>
            )}

            <p className="mt-3 text-[10px] leading-snug text-slate-500">
              Check the amount, deadline and rules on the funder&apos;s page. AutoGrant shows only
              the facts in the saved row.
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  if (grant) onStartProposal(grant);
                }}
                className="rounded-lg bg-[#062e2f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0b3d3a]"
              >
                Start proposal
              </button>
              <button
                type="button"
                onClick={onOpenGrants}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300"
              >
                See it in Matched Grants
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-transparent px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
