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
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-900 bg-emerald-950/30 p-4"
    >
      <div className="min-w-0">
        <p id="continue-title" className="text-[11px] font-mono uppercase text-emerald-300">
          Continue where you left off
        </p>
        <p className="truncate text-sm font-bold" title={title}>
          {title}
        </p>
        <p className="text-xs text-slate-400">
          {STATUS_LABELS[status]} · your drafts and budget stay with this application.
        </p>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold hover:bg-emerald-500"
      >
        Open application tracker
      </button>
    </section>
  );
}
