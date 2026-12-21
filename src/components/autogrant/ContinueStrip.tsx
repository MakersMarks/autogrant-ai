import { ArrowRight } from "lucide-react";
import type { ProposalDraft } from "@/lib/autopilot";

const STATUS_LABELS: Record<ProposalDraft["status"], string> = {
  draft: "Draft",
  submission_ready: "Submission-ready",
  submitted: "Submitted",
  under_review: "Under review",
  awarded: "Awarded",
  not_selected: "Not selected",
};

type ContinueStripProps = {
  title: string;
  status: ProposalDraft["status"];
  onOpen: () => void;
};

/**
 * The way back into the opportunity the applicant was last working on, so the
 * workspace resumes one record instead of making them find it again.
 */
export function ContinueStrip({ title, status, onOpen }: ContinueStripProps) {
  return (
    <section
      aria-labelledby="continue-title"
      className="relative overflow-hidden rounded-2xl border border-forest/10 bg-white p-4 pl-5 shadow-[0_12px_30px_-24px_rgba(10,46,35,0.45)] sm:p-5 sm:pl-6"
    >
      <div aria-hidden className="absolute inset-y-0 left-0 w-1 bg-brass" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p
            id="continue-title"
            className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brass-ink"
          >
            Continue where you left off
          </p>
          <p className="truncate font-headline text-base font-bold tracking-tight text-forest sm:text-lg" title={title}>
            {title}
          </p>
          <p className="text-xs text-slate-600">
            {STATUS_LABELS[status]} · your drafts and budget stay with this application.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-forest px-4 py-2.5 text-xs font-bold text-paper transition hover:bg-forest-hover"
        >
          Open application tracker
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </section>
  );
}
