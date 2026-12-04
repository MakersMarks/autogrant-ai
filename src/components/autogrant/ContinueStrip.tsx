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
      className="relative overflow-hidden rounded-2xl bg-[#062e2f] p-5 text-[#f2fbf8] shadow-[0_10px_30px_-18px_rgba(6,46,47,0.8)] sm:p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-teal-400/15 blur-2xl"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <p
            id="continue-title"
            className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-200/90"
          >
            Continue where you left off
          </p>
          <p className="truncate font-display text-lg font-bold tracking-tight" title={title}>
            {title}
          </p>
          <p className="text-xs text-[#a9c8c1]">
            <span className="font-semibold text-[#fcd34d]">{STATUS_LABELS[status]}</span>{" · "}
            your drafts and budget stay with this application.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-5 py-2.5 text-xs font-bold text-[#062e2f] transition hover:bg-amber-200"
        >
          Open application tracker
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    </section>
  );
}
