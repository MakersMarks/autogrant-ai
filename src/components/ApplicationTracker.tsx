import { useEffect, useState } from "react";
import { CheckCircle2, Compass } from "lucide-react";
import {
  addTask,
  deadlineCountdown,
  emptyApplicationPlan,
  formatDeadline,
  MAX_APPLICATION_TASKS,
  nextOpenTask,
  readApplicationPlan,
  removeTask,
  saveApplicationPlan,
  toggleTask,
  withDeadline,
  withOutcome,
  type ApplicationPlan,
} from "../lib/application-plan";
import {
  applicationNextStep,
  createPostAwardChecklist,
  type ProposalDraft,
} from "../lib/autopilot";
import { persistApplicationPlan } from "../lib/application-plan-store";
import { trackLovableEvent } from "../lib/lovable-error-reporting";
import { saveBlobToDevice } from "@/lib/native/files";
import { pipelineCsv, pipelineCsvFileName } from "@/lib/grants/pipeline-csv";
import {
  blockingSubmissionItems,
  checklistNoteKey,
  submissionBlockers,
} from "@/lib/drafting/submission-checklist";
import {
  clearChecklistNote,
  loadChecklistNotes,
  saveChecklistNote,
} from "@/lib/drafting/checklist-notes";
import {
  openRequiredTasks,
  readTaskProgress,
  readTaskSnapshot,
} from "@/lib/drafting/submission-tasks";
import {
  joinDraftSections,
  splitDraftSections,
  type DraftSectionEdit,
} from "@/lib/drafting/draft-sections";
import { DeadlineCalendar } from "./autogrant/DeadlineCalendar";
import { directoryPrograms } from "@/lib/grants/directory";
import { burstConfetti } from "@/lib/celebrate";
import { EmptyState } from "./autogrant/EmptyState";

const STATUS_LABELS: Record<ProposalDraft["status"], string> = {
  draft: "Draft",
  submission_ready: "Submission-ready",
  submitted: "Submitted",
  under_review: "Under review",
  awarded: "Awarded",
  not_selected: "Not selected",
};

const STAGE_ORDER: Array<ProposalDraft["status"]> = [
  "draft",
  "submission_ready",
  "submitted",
  "under_review",
  "awarded",
  "not_selected",
];

function statusBadgeClass(status: ProposalDraft["status"]) {
  if (status === "awarded") return "bg-teal-700";
  if (status === "submitted" || status === "under_review") return "bg-blue-600";
  if (status === "not_selected") return "bg-slate-600";
  return "bg-indigo-700";
}

type StatusDetails = {
  confirmation?: string;
  attestations?: {
    accuracy: boolean;
    funderRules: boolean;
    requirements: boolean;
    auditReviewed: boolean;
    freshEyes: boolean;
  };
  externalSubmissionConfirmed?: boolean;
};

/** The saved read of a grant: its published criteria, summary and notice text. */
type GrantDetails = {
  criteria: { criterion: string; weightPercent?: number | undefined }[];
  summary: string | null;
  text: string | null;
};

interface ApplicationTrackerProps {
  openingPrograms?: typeof directoryPrograms;
  proposals: ProposalDraft[];
  /** Reads the saved rubric and notice text for one grant, when available. */
  readGrantDetails?: ((grantId: string) => Promise<GrantDetails>) | undefined;
  onStatusChange?: (
    id: string,
    newStatus: ProposalDraft["status"],
    details?: StatusDetails,
  ) => Promise<void>;
  onDeleteProposal?: (id: string) => Promise<void>;
  /** Saves an edited draft text to the application record. */
  onEditProposal?: ((id: string, narrative: string) => Promise<void>) | undefined;
  /** Reopens this saved application in the proposal studio. */
  onOpenStudio?: ((proposal: ProposalDraft) => void) | undefined;
  /** Signed-in user id so the saved-opportunity list matches the grants feed. */
  savedScope?: string | undefined;
  /** The founder's two-letter state, so the calendar shows only their openings. */
  state?: string | undefined;
  /** Opens the matched-grants view from the first-run empty state. */
  onFindGrants?: (() => void) | undefined;
}

export const ApplicationTracker = ({
  openingPrograms = directoryPrograms,
  proposals,
  onStatusChange,
  onDeleteProposal,
  onEditProposal,
  onOpenStudio,
  savedScope,
  state,
  readGrantDetails,
  onFindGrants,
}: ApplicationTrackerProps) => {
  const [selectedProposal, setSelectedProposal] = useState<ProposalDraft | null>(null);
  const [confirmSubmission, setConfirmSubmission] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [confirmReady, setConfirmReady] = useState(false);
  const [accuracyConfirmed, setAccuracyConfirmed] = useState(false);
  const [funderRulesConfirmed, setFunderRulesConfirmed] = useState(false);
  const [requirementsConfirmed, setRequirementsConfirmed] = useState(false);
  const [auditReviewed, setAuditReviewed] = useState(false);
  const [freshEyesConfirmed, setFreshEyesConfirmed] = useState(false);
  const [externalSubmissionConfirmed, setExternalSubmissionConfirmed] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  /** True right after this sitting saved a submission, so the check is shown. */
  const [submissionSaved, setSubmissionSaved] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState("");
  const [plans, setPlans] = useState<Record<string, ApplicationPlan>>({});
  const [taskDraft, setTaskDraft] = useState("");
  const [grantDetails, setGrantDetails] = useState<({ proposalId: string } & GrantDetails) | null>(
    null,
  );
  const [detailsBusyId, setDetailsBusyId] = useState<string | null>(null);
  /** Published criteria per saved draft, so the checklist can judge it at rest. */
  const [criteriaByProposal, setCriteriaByProposal] = useState<Record<string, string[]>>({});
  /** Edited draft text while the founder corrects a fact. */
  const [draftEdit, setDraftEdit] = useState<string | null>(null);
  /** One editable box per saved heading; null uses the full-text editor. */
  const [draftSections, setDraftSections] = useState<DraftSectionEdit[] | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  /** Saved reasons for accepting a checklist warning, per application. */
  const [confirmedNotes, setConfirmedNotes] = useState<Record<string, string>>({});
  const [noteTarget, setNoteTarget] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");

  const rememberCriteria = (proposalId: string, details: GrantDetails) => {
    setCriteriaByProposal((current) => ({
      ...current,
      [proposalId]: details.criteria.map((item) => item.criterion),
    }));
  };

  /** Load the saved read quietly, so the checklist knows the criteria on select. */
  const loadCriteria = async (proposal: ProposalDraft) => {
    if (!readGrantDetails || criteriaByProposal[proposal.id]) return;
    try {
      const details = await readGrantDetails(proposal.grantId);
      rememberCriteria(proposal.id, details);
    } catch {
      // The checklist then says it cannot judge the criteria yet.
    }
  };

  useEffect(() => {
    const next: Record<string, ApplicationPlan> = {};
    for (const proposal of proposals) next[proposal.id] = readApplicationPlan(proposal.id);
    setPlans(next);
  }, [proposals]);

  const chooseProposal = (proposal: ProposalDraft) => {
    if (selectedProposal?.id === proposal.id) return;
    if (
      (draftEdit !== null || draftSections !== null) &&
      !window.confirm("Discard your unsaved draft edits?")
    ) {
      return;
    }
    setSelectedProposal(proposal);
    setStatusError("");
    setSubmissionSaved(false);
    setConfirmReady(false);
    setConfirmSubmission(false);
    setTaskDraft("");
    setDraftEdit(null);
    setDraftSections(null);
    setConfirmedNotes(loadChecklistNotes(proposal.id));
    setNoteTarget(null);
    setNoteText("");
    void loadCriteria(proposal);
  };

  const stageCounts = STAGE_ORDER.map((status) => ({
    status,
    count: proposals.filter((proposal) => proposal.status === status).length,
  }));

  const exportPipelineCsv = () => {
    const rows = proposals.map((proposal) => {
      const plan = plans[proposal.id];
      return {
        title: proposal.grantTitle,
        funder: proposal.funder,
        amount: proposal.amount,
        status: STATUS_LABELS[proposal.status],
        deadline: plan?.deadline,
        nextTask: plan ? (nextOpenTask(plan)?.label ?? "") : "",
        confirmation: proposal.confirmation ?? "",
      };
    });
    const blob = new Blob([pipelineCsv(rows)], { type: "text/csv;charset=utf-8" });
    void saveBlobToDevice(pipelineCsvFileName(), blob, { title: "AutoGrant pipeline" }).catch(() =>
      setStatusError("Could not save the file. Try again."),
    );
    trackLovableEvent("pipeline_csv_exported", { count: rows.length });
  };

  const handleExportMarkdown = (proposal: ProposalDraft) => {
    const blob = new Blob([proposal.generatedContent], { type: "text/markdown;charset=utf-8;" });
    const fileName = `${proposal.grantTitle.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_proposal.md`;
    void saveBlobToDevice(fileName, blob, { title: `${proposal.grantTitle} proposal` }).catch(() =>
      setStatusError("Could not save the file. Try again."),
    );
  };

  const changeStatus = async (
    proposal: ProposalDraft,
    status: ProposalDraft["status"],
    details?: StatusDetails,
  ) => {
    if (!onStatusChange) {
      setStatusError("You cannot change the status right now.");
      return;
    }
    setSavingStatus(true);
    setStatusError("");
    try {
      await onStatusChange(proposal.id, status, details);
      setSelectedProposal({
        ...proposal,
        status,
        ...(details?.confirmation ? { confirmation: details.confirmation } : {}),
      });
      trackLovableEvent("application_status_updated", { status });
      setConfirmReady(false);
      setConfirmSubmission(false);
      // A real filing is the one moment that earns a burst. A later move to
      // another status clears the check.
      if (status === "submitted") {
        setSubmissionSaved(true);
        burstConfetti();
      } else {
        setSubmissionSaved(false);
      }
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : "We could not save the status.");
    } finally {
      setSavingStatus(false);
    }
  };

  const selectedPlan = selectedProposal
    ? (plans[selectedProposal.id] ?? emptyApplicationPlan())
    : emptyApplicationPlan();
  const checklist = selectedProposal
    ? submissionBlockers({
        text: selectedProposal.generatedContent,
        criteria: criteriaByProposal[selectedProposal.id],
      })
    : [];
  const warnings = checklist.filter((item) => item.severity === "warn");
  /** What still stops submission-ready; a confirmed warning does not. */
  const blocking = blockingSubmissionItems(checklist, confirmedNotes);
  /** Forms, letters and registrations the studio listed for this programme. */
  const noticeOpen = selectedProposal
    ? openRequiredTasks(
        readTaskSnapshot(selectedProposal.grantId),
        readTaskProgress(selectedProposal.grantId),
      )
    : [];
  const readyBlocked =
    !selectedProposal?.generatedContent.trim() ||
    savingDraft ||
    draftEdit !== null ||
    draftSections !== null ||
    blocking.length > 0 ||
    noticeOpen.length > 0;
  const criteriaKnown = selectedProposal ? Boolean(criteriaByProposal[selectedProposal.id]) : false;
  const atTaskLimit = selectedPlan.tasks.length >= MAX_APPLICATION_TASKS;
  const updateSelectedPlan = (next: ApplicationPlan) => {
    if (!selectedProposal) return;
    const applicationId = selectedProposal.id;
    const previous = plans[applicationId] ?? emptyApplicationPlan();
    setPlans((current) => ({ ...current, [applicationId]: next }));
    setStatusError("");
    void persistApplicationPlan(applicationId, next).catch((error: unknown) => {
      // The account write is the source of truth: do not leave a task on screen
      // that the next load will not have.
      saveApplicationPlan(applicationId, previous);
      setPlans((current) => ({ ...current, [applicationId]: previous }));
      setStatusError(
        error instanceof Error
          ? error.message
          : "We could not save the deadline and tasks to your account.",
      );
    });
  };
  const addSelectedTask = () => {
    if (!selectedProposal || !taskDraft.trim()) return;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `task-${Date.now()}`;
    updateSelectedPlan(addTask(selectedPlan, taskDraft, id));
    setTaskDraft("");
  };

  const confirmChecklistWarning = (noteKey: string) => {
    if (!selectedProposal) return;
    const note = noteText.trim();
    if (!note) return;
    saveChecklistNote(selectedProposal.id, noteKey, note);
    setConfirmedNotes(loadChecklistNotes(selectedProposal.id));
    setNoteTarget(null);
    setNoteText("");
  };

  const removeChecklistNote = (noteKey: string) => {
    if (!selectedProposal) return;
    clearChecklistNote(selectedProposal.id, noteKey);
    setConfirmedNotes(loadChecklistNotes(selectedProposal.id));
  };

  const saveDraftEdit = async () => {
    if (!selectedProposal || !onEditProposal || (draftEdit === null && draftSections === null)) {
      return;
    }
    const text = (draftSections ? joinDraftSections(draftSections) : (draftEdit ?? "")).trim();
    if (!text) {
      setStatusError("Add text before you save the draft.");
      return;
    }
    if (text.length > 500_000) {
      setStatusError("The draft must be 500,000 characters or fewer.");
      return;
    }
    setSavingDraft(true);
    setStatusError("");
    try {
      await onEditProposal(selectedProposal.id, text);
      setSelectedProposal({ ...selectedProposal, generatedContent: text });
      setConfirmReady(false);
      setDraftEdit(null);
      setDraftSections(null);
      trackLovableEvent("application_draft_edited");
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : "We could not save your edit.");
    } finally {
      setSavingDraft(false);
    }
  };

  const showGrantDetails = async (proposal: ProposalDraft) => {
    if (!readGrantDetails) return;
    if (grantDetails?.proposalId === proposal.id) {
      setGrantDetails(null);
      return;
    }
    setDetailsBusyId(proposal.id);
    setStatusError("");
    try {
      const details = await readGrantDetails(proposal.grantId);
      setGrantDetails({ proposalId: proposal.id, ...details });
      rememberCriteria(proposal.id, details);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : "We could not load the saved grant.");
    } finally {
      setDetailsBusyId(null);
    }
  };

  const handleDelete = async (proposal: ProposalDraft) => {
    if (!onDeleteProposal) {
      setStatusError("You cannot delete an application right now.");
      return;
    }
    if (!window.confirm(`Delete "${proposal.grantTitle}" from your application tracker?`)) {
      return;
    }
    setDeletingId(proposal.id);
    setStatusError("");
    try {
      await onDeleteProposal(proposal.id);
      if (selectedProposal?.id === proposal.id) {
        setSelectedProposal(null);
      }
    } catch (error) {
      setStatusError(
        error instanceof Error ? error.message : "We could not delete the application.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  const downloadPostAwardChecklist = (proposal: ProposalDraft) => {
    const blob = new Blob([createPostAwardChecklist(proposal)], {
      type: "text/markdown;charset=utf-8",
    });
    const fileName = `${proposal.grantTitle.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_post_award_checklist.md`;
    void saveBlobToDevice(fileName, blob, { title: `${proposal.grantTitle} checklist` }).catch(() =>
      setStatusError("Could not save the file. Try again."),
    );
  };

  return (
    <div className="p-4 bg-[#0b3d3a] text-white rounded-lg border border-teal-800 font-sans shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-teal-200/70">
            We save deadlines and task lists to your account. Saved opportunities stay in this
            browser. Confirm dates in the funder&apos;s official notice. We record status changes
            and confirmation numbers here.
          </p>
        </div>
        <button
          type="button"
          onClick={exportPipelineCsv}
          disabled={proposals.length === 0}
          className="rounded border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-100 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Export pipeline (.csv)
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {stageCounts.map(({ status, count }) => (
          <span
            key={status}
            className={`rounded-full border px-2.5 py-1 text-[11px] ${
              count > 0
                ? "border-teal-700 bg-teal-950 text-teal-50"
                : "border-teal-800 bg-[#062e2f] text-teal-200/60"
            }`}
          >
            {STATUS_LABELS[status]} <strong className="font-mono">{count}</strong>
          </span>
        ))}
      </div>

      <div className="mt-4">
        <DeadlineCalendar
          proposals={proposals}
          savedScope={savedScope}
          programs={openingPrograms}
          state={state}
        />
      </div>
      {proposals.length === 0 ? (
        <EmptyState
          tone="dark"
          icon={Compass}
          title="No applications yet"
          description="You have no drafts or saved applications yet. Pick an open grant that fits your business. Then start a proposal. Ten short quiz questions can narrow the list first."
          action={
            <>
              {onFindGrants ? (
                <button
                  type="button"
                  onClick={onFindGrants}
                  className="rounded-lg bg-amber-300 px-4 py-2 text-xs font-bold text-slate-900"
                >
                  Find a grant
                </button>
              ) : null}
              <a
                href="/discover-profile"
                className="rounded-lg border border-teal-700 px-4 py-2 text-xs font-semibold text-teal-100"
              >
                Take the match quiz
              </a>
            </>
          }
          className="mt-4"
        />
      ) : (
        <div className="space-y-2">
          {proposals.map((proposal) => {
            const plan = plans[proposal.id];
            const openTask = plan ? nextOpenTask(plan) : undefined;
            return (
              <div
                key={proposal.id}
                className="flex flex-col gap-3 rounded bg-teal-950 p-3 transition hover:bg-teal-900 sm:flex-row sm:items-center sm:justify-between"
              >
                <button
                  type="button"
                  onClick={() => chooseProposal(proposal)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <p className="break-words text-sm font-semibold sm:truncate">
                    {proposal.grantTitle}
                  </p>
                  <p className="text-xs text-teal-200/70">
                    {[proposal.funder, proposal.amount].filter(Boolean).join(" · ")}
                    {proposal.funder || proposal.amount ? " · " : ""}
                    Drafted: {new Date(proposal.createdAt).toLocaleDateString()}
                  </p>
                  {proposal.confirmation && (
                    <p className="truncate font-mono text-[10px] text-teal-300">
                      Confirmation: {proposal.confirmation}
                    </p>
                  )}
                  {plan?.deadline && (
                    <p className="truncate text-[10px] text-amber-300/90">
                      Due {formatDeadline(plan.deadline)}
                      {" · "}
                      {deadlineCountdown(plan.deadline)}
                    </p>
                  )}
                  {openTask && (
                    <p className="truncate text-[10px] text-teal-200/70">Next: {openTask.label}</p>
                  )}
                </button>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {readGrantDetails && (
                    <button
                      type="button"
                      aria-label={`Read the full grant for ${proposal.grantTitle}`}
                      disabled={detailsBusyId === proposal.id}
                      onClick={() => void showGrantDetails(proposal)}
                      className="px-2 py-1 text-xs rounded border border-teal-700 text-teal-100 hover:border-slate-400 disabled:opacity-50"
                    >
                      {detailsBusyId === proposal.id ? "Reading…" : "Read grant"}
                    </button>
                  )}
                  <span
                    className={`px-2 py-1 text-xs rounded uppercase font-medium ${statusBadgeClass(proposal.status)}`}
                  >
                    {STATUS_LABELS[proposal.status]}
                  </span>
                  {onDeleteProposal && (
                    <button
                      type="button"
                      aria-label={`Delete ${proposal.grantTitle}`}
                      disabled={deletingId === proposal.id || savingStatus}
                      onClick={() => void handleDelete(proposal)}
                      className="px-2 py-1 text-xs rounded border border-red-800 text-red-300 hover:bg-red-950 disabled:opacity-50"
                    >
                      {deletingId === proposal.id ? "Deleting…" : "Delete"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {grantDetails &&
        (() => {
          const proposal = proposals.find((item) => item.id === grantDetails.proposalId);
          if (!proposal) return null;
          return (
            <section className="mt-4 rounded-lg border border-teal-800 bg-[#062e2f] p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-bold text-blue-400">{proposal.grantTitle}</h3>
                <button
                  type="button"
                  onClick={() => setGrantDetails(null)}
                  className="text-xs text-teal-200/70 hover:text-teal-100"
                >
                  Hide
                </button>
              </div>
              {!grantDetails.text && grantDetails.criteria.length === 0 ? (
                <p className="text-xs text-teal-200/70">
                  AutoGrant has not read this notice yet. Open the proposal studio and choose “Read
                  the notice and show the rubric”. Then this button has the funder's own words to
                  show.
                </p>
              ) : (
                <>
                  <div>
                    <h4 className="text-xs font-semibold text-teal-100">
                      What you're judged on ({grantDetails.criteria.length})
                    </h4>
                    {grantDetails.criteria.length ? (
                      <ul className="mt-1 space-y-1">
                        {grantDetails.criteria.map((item, index) => (
                          <li
                            key={`${index}-${item.criterion}`}
                            className="text-xs text-teal-100/80"
                          >
                            {item.criterion}
                            {item.weightPercent === undefined ? "" : ` — ${item.weightPercent}%`}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-xs text-teal-200/70">
                        The saved read found no public list of criteria for this grant.
                      </p>
                    )}
                  </div>
                  {grantDetails.summary && (
                    <div>
                      <h4 className="text-xs font-semibold text-teal-100">The funder's summary</h4>
                      <p className="mt-1 whitespace-pre-wrap text-xs text-teal-200/70">
                        {grantDetails.summary}
                      </p>
                    </div>
                  )}
                  {grantDetails.text && (
                    <details>
                      <summary className="cursor-pointer text-xs font-semibold text-blue-300">
                        Read the full grant text ({grantDetails.text.length.toLocaleString()}{" "}
                        characters)
                      </summary>
                      <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded border border-teal-800 bg-[#0b3d3a] p-3 text-[11px] leading-relaxed text-teal-100/80">
                        {grantDetails.text}
                      </pre>
                    </details>
                  )}
                </>
              )}
            </section>
          );
        })()}

      {selectedProposal && (
        <div className="mt-6 p-4 bg-[#062e2f] border border-teal-800 rounded-lg space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-base text-blue-400">{selectedProposal.grantTitle}</h3>
            <button
              onClick={() => setSelectedProposal(null)}
              className="text-xs px-2 py-1 bg-red-600 rounded hover:bg-red-500 font-medium"
            >
              Close
            </button>
          </div>
          {(selectedProposal.funder || selectedProposal.amount) && (
            <p className="text-xs text-teal-200/70">
              {[selectedProposal.funder, selectedProposal.amount].filter(Boolean).join(" · ")}
            </p>
          )}
          {selectedProposal.confirmation && (
            <p className="text-xs text-teal-300">
              Submission confirmation:{" "}
              <span className="font-mono">{selectedProposal.confirmation}</span>
            </p>
          )}
          <section className="space-y-2 rounded border border-teal-800 p-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold">After you hear back</h4>
              <span className="text-[10px] text-teal-200/60">Your account</span>
            </div>
            <p className="text-[11px] text-teal-200/70">
              Record the result, one note on what you learned, and the date to apply again. It stays
              with this application for the next cycle.
            </p>
            <label className="flex flex-wrap items-center gap-2 text-xs">
              Result
              <select
                aria-label="Application result"
                value={selectedPlan.outcome?.result ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  updateSelectedPlan(
                    withOutcome(selectedPlan, {
                      ...(value
                        ? {
                            result: value as "won" | "lost" | "withdrawn",
                            decidedOn: new Date().toISOString().slice(0, 10),
                          }
                        : {}),
                    }),
                  );
                }}
                className="rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1 text-xs text-teal-100"
              >
                <option value="">No result yet</option>
                <option value="won">Won</option>
                <option value="lost">Not funded</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              Debrief note
              <textarea
                aria-label="Debrief note"
                rows={2}
                maxLength={1000}
                value={selectedPlan.outcome?.note ?? ""}
                onChange={(event) =>
                  updateSelectedPlan(withOutcome(selectedPlan, { note: event.target.value }))
                }
                placeholder="What the funder said, and what to change next time."
                className="w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1 text-xs text-teal-100"
              />
            </label>
            <label className="flex flex-wrap items-center gap-2 text-xs">
              Resubmit for the next cycle
              <input
                type="date"
                aria-label="Resubmit date"
                value={selectedPlan.outcome?.resubmitOn ?? ""}
                onChange={(event) =>
                  updateSelectedPlan(withOutcome(selectedPlan, { resubmitOn: event.target.value }))
                }
                className="rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1 text-xs text-teal-100"
              />
            </label>
            {selectedPlan.outcome?.resubmitOn && (
              <p className="text-[11px] text-amber-300/90">
                Note: get the new application ready for{" "}
                {formatDeadline(selectedPlan.outcome.resubmitOn)}.
              </p>
            )}
          </section>
          <p className="rounded border border-teal-800 bg-[#0b3d3a] p-2 text-xs text-teal-100/80">
            <strong className="text-teal-50">Next step:</strong>{" "}
            {applicationNextStep(selectedProposal.status)}
          </p>
          <section className="space-y-2 rounded border border-teal-800 p-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold">Deadline & tasks</h4>
              <span className="text-[10px] text-teal-200/60">Your account</span>
            </div>
            <label className="flex flex-wrap items-center gap-2 text-xs">
              Deadline
              <input
                type="date"
                aria-label="Application deadline"
                value={selectedPlan.deadline ?? ""}
                onChange={(event) =>
                  updateSelectedPlan(withDeadline(selectedPlan, event.target.value))
                }
                className="rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1 text-xs text-teal-100"
              />
              {deadlineCountdown(selectedPlan.deadline ?? "") && (
                <span className="text-[10px] text-amber-300/90">
                  {deadlineCountdown(selectedPlan.deadline ?? "")}
                </span>
              )}
            </label>
            {selectedPlan.tasks.length > 0 ? (
              <ul className="space-y-1">
                {selectedPlan.tasks.map((task) => (
                  <li key={task.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      aria-label={`Mark ${task.label} ${task.done ? "not done" : "done"}`}
                      checked={task.done}
                      onChange={() => updateSelectedPlan(toggleTask(selectedPlan, task.id))}
                    />
                    <span
                      className={
                        task.done
                          ? "flex-1 text-teal-200/60 line-through"
                          : "flex-1 text-teal-100/80"
                      }
                    >
                      {task.label}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${task.label}`}
                      onClick={() => updateSelectedPlan(removeTask(selectedPlan, task.id))}
                      className="text-[10px] text-teal-200/60 hover:text-red-300"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-teal-200/60">No tasks yet.</p>
            )}
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                addSelectedTask();
              }}
            >
              <input
                aria-label="New task"
                value={taskDraft}
                onChange={(event) => setTaskDraft(event.target.value)}
                placeholder="Add a task, e.g. request partner letter"
                maxLength={200}
                className="min-w-0 flex-1 rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1.5 text-xs text-teal-100"
              />
              <button
                type="submit"
                disabled={!taskDraft.trim() || atTaskLimit}
                className="rounded border border-teal-700 px-3 py-1.5 text-xs text-teal-100 disabled:opacity-40"
              >
                Add
              </button>
            </form>
            {atTaskLimit && (
              <p className="text-[10px] text-amber-300/90">
                Task limit reached ({MAX_APPLICATION_TASKS}). Remove one to add another.
              </p>
            )}
          </section>
          {draftEdit === null ? (
            <div className="space-y-1">
              <pre className="text-sm whitespace-pre-wrap text-teal-100/80 font-sans max-h-60 overflow-y-auto p-2 bg-[#0b3d3a] rounded border border-teal-800">
                {selectedProposal.generatedContent}
              </pre>
              {(onEditProposal || onOpenStudio) && (
                <div className="flex flex-wrap justify-end gap-2">
                  {onOpenStudio && (
                    <button
                      type="button"
                      onClick={() => onOpenStudio(selectedProposal)}
                      className="rounded border border-teal-500 bg-teal-800/60 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      Open in Proposal Studio
                    </button>
                  )}
                  {onEditProposal && (
                    <button
                      type="button"
                      onClick={() => {
                        const sections = splitDraftSections(selectedProposal.generatedContent);
                        setDraftSections(sections.length > 1 ? sections : null);
                        setDraftEdit(selectedProposal.generatedContent);
                        setStatusError("");
                      }}
                      className="rounded border border-teal-700 px-3 py-1.5 text-xs text-teal-100 hover:border-slate-400"
                    >
                      Edit draft text
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {draftSections && draftSections.length > 1 ? (
                <>
                  <p className="text-xs text-teal-100/80">
                    Edit one section at a time. Saving keeps the whole draft in order.
                  </p>
                  {draftSections.map((section, index) => (
                    <label
                      key={`${section.title}-${index}`}
                      className="block space-y-1 text-xs text-teal-100/80"
                    >
                      <span>
                        Section {index + 1} of {draftSections.length} ·{" "}
                        {section.title || "Opening text"}
                      </span>
                      <textarea
                        aria-label={`Edit section ${index + 1}: ${section.title || "opening text"}`}
                        value={section.body}
                        onChange={(event) => {
                          const body = event.target.value;
                          setDraftSections((current) =>
                            current
                              ? current.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, body } : item,
                                )
                              : current,
                          );
                        }}
                        rows={6}
                        maxLength={200000}
                        className="w-full rounded border border-teal-800 bg-[#0b3d3a] p-2 font-sans text-xs text-teal-100"
                      />
                    </label>
                  ))}
                </>
              ) : (
                <label className="block space-y-1 text-xs text-teal-100/80">
                  <span>
                    Edit this draft. The checklist reads the saved text again when you save.
                  </span>
                  <textarea
                    aria-label="Edit draft text"
                    value={draftEdit ?? ""}
                    onChange={(event) => setDraftEdit(event.target.value)}
                    rows={12}
                    maxLength={200000}
                    className="w-full rounded border border-teal-800 bg-[#0b3d3a] p-2 font-sans text-xs text-teal-100"
                  />
                </label>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={() => {
                    setDraftEdit(null);
                    setDraftSections(null);
                  }}
                  className="rounded border border-teal-800 px-3 py-1.5 text-xs text-teal-100/80 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    savingDraft ||
                    !(draftSections ? joinDraftSections(draftSections) : (draftEdit ?? "")).trim()
                  }
                  onClick={() => void saveDraftEdit()}
                  className="rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {savingDraft ? "Saving…" : "Save draft text"}
                </button>
              </div>
            </div>
          )}
          {selectedProposal.status === "draft" && (
            <section className="space-y-1 rounded border border-teal-800 bg-[#0b3d3a] p-3">
              <h4 className="text-xs font-semibold">Before you mark it ready to submit</h4>
              {checklist.length === 0 ? (
                <p className="text-xs text-teal-200">
                  {criteriaKnown
                    ? "There are no bracketed placeholders. Each published criterion has a number in its section."
                    : "There are no bracketed placeholders. Read the grant once to check the funder's criteria too."}
                </p>
              ) : (
                <>
                  {blocking.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-amber-200">
                      {blocking.slice(0, 12).map((item, index) => (
                        <li key={`${item.kind}-${index}`}>{item.detail}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-teal-200">
                      No hard blockers left. The warnings below are cleared by your own notes.
                    </p>
                  )}
                  {blocking.length > 12 && (
                    <p className="text-[10px] text-teal-200/70">And {blocking.length - 12} more.</p>
                  )}
                  {warnings.length > 0 && (
                    <div className="mt-2 space-y-2 rounded border border-amber-900/60 bg-amber-950/20 p-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-300/80">
                        Warnings: add a note to pass each one
                      </p>
                      {warnings.slice(0, 12).map((item, index) => {
                        const noteKey = checklistNoteKey(item);
                        const savedNote = confirmedNotes[noteKey];
                        return (
                          <div key={`${noteKey}-${index}`} className="text-xs">
                            <p className="text-amber-200">{item.detail}</p>
                            {savedNote ? (
                              <div className="mt-1 flex flex-wrap items-center gap-2">
                                <p className="flex-1 text-[11px] text-teal-100/80">
                                  Your note: {savedNote}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => removeChecklistNote(noteKey)}
                                  className="text-[10px] text-teal-200/70 hover:text-red-300"
                                >
                                  Remove note
                                </button>
                              </div>
                            ) : noteTarget === noteKey ? (
                              <div className="mt-1 space-y-1">
                                <textarea
                                  aria-label={`Note for ${item.criterion ?? "this warning"}`}
                                  rows={2}
                                  maxLength={300}
                                  value={noteText}
                                  onChange={(event) => setNoteText(event.target.value)}
                                  placeholder="Why you are submitting without this answer."
                                  className="w-full rounded border border-teal-800 bg-[#0b3d3a] p-2 text-xs text-teal-100"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNoteTarget(null);
                                      setNoteText("");
                                    }}
                                    className="rounded border border-teal-800 px-2 py-1 text-[10px] text-teal-100/80"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!noteText.trim()}
                                    onClick={() => confirmChecklistWarning(noteKey)}
                                    className="rounded bg-amber-600 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-50"
                                  >
                                    Save note and continue
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setNoteTarget(noteKey);
                                  setNoteText("");
                                }}
                                className="mt-1 text-[10px] text-blue-300 hover:underline"
                              >
                                Confirm past this with a note
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {!criteriaKnown && (
                    <p className="text-[10px] text-teal-200/70">
                      Read the grant once to check the funder's criteria as well.
                    </p>
                  )}
                </>
              )}
            </section>
          )}
          {statusError && (
            <p role="alert" className="text-xs text-red-300">
              {statusError}
            </p>
          )}
          {submissionSaved && selectedProposal.status === "submitted" && (
            <div
              role="status"
              data-testid="submission-success"
              className="ag-dissolve flex items-start gap-2 rounded-lg border border-teal-600/60 bg-teal-900/40 p-3"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" aria-hidden />
              <div>
                <p className="text-xs font-semibold text-teal-100">Application marked submitted.</p>
                <p className="mt-0.5 text-[11px] leading-snug text-teal-100/80">
                  Keep the confirmation number and the receipt. AutoGrant does not confirm the
                  funder received it.
                </p>
              </div>
            </div>
          )}
          {noticeOpen.length > 0 && (
            <div className="rounded-lg border border-amber-700 bg-amber-950/30 p-3 space-y-1">
              <p className="text-xs font-semibold text-amber-200">
                {noticeOpen.length} submission task{noticeOpen.length === 1 ? "" : "s"} still open
              </p>
              {noticeOpen.slice(0, 5).map((task) => (
                <p key={task.key} className="text-[11px] text-amber-100/80">
                  • {task.label}
                  {task.dueDate ? ` · due ${task.dueDate}` : ""}
                </p>
              ))}
              <p className="text-[11px] text-amber-100/60">
                Open the proposal studio, then Prepare to Submit, to mark them done.
              </p>
            </div>
          )}
          <div className="flex justify-between items-center pt-2 border-t border-teal-800">
            <button
              onClick={() => handleExportMarkdown(selectedProposal)}
              className="text-xs bg-teal-950 hover:bg-teal-900 text-white px-3 py-1.5 rounded border border-teal-800 font-medium transition"
            >
              Export as Markdown (.md)
            </button>
            {selectedProposal.status === "draft" ? (
              <button
                disabled={savingStatus || readyBlocked}
                onClick={() => {
                  setStatusError("");
                  setConfirmReady(true);
                  setAccuracyConfirmed(false);
                  setFunderRulesConfirmed(false);
                  setRequirementsConfirmed(false);
                  setAuditReviewed(false);
                  setFreshEyesConfirmed(false);
                }}
                className="text-xs bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded font-medium transition disabled:opacity-50"
              >
                Mark Submission-Ready
              </button>
            ) : selectedProposal.status === "submission_ready" ? (
              <button
                disabled={savingStatus}
                onClick={() => {
                  setStatusError("");
                  setConfirmSubmission(true);
                  setExternalSubmissionConfirmed(false);
                  setConfirmation("");
                }}
                className="text-xs bg-teal-600 hover:bg-teal-500 text-white px-3 py-1.5 rounded font-medium transition disabled:opacity-50"
              >
                Confirm External Submission
              </button>
            ) : selectedProposal.status === "submitted" ? (
              <button
                disabled={savingStatus}
                onClick={() => void changeStatus(selectedProposal, "draft")}
                className="text-xs bg-teal-900 hover:bg-slate-600 text-white px-3 py-1.5 rounded font-medium transition disabled:opacity-50"
              >
                Move to Draft
              </button>
            ) : null}
          </div>
          {(selectedProposal.status === "submitted" ||
            selectedProposal.status === "under_review") && (
            <section className="space-y-2 border-t border-teal-800 pt-3">
              <p className="text-xs text-teal-100/80">
                Update this record when you get a decision or a review notice. AutoGrant does not
                confirm what the funder decides.
              </p>
              <div className="flex flex-wrap gap-2">
                {selectedProposal.status === "submitted" && (
                  <button
                    disabled={savingStatus}
                    onClick={() => void changeStatus(selectedProposal, "under_review")}
                    className="rounded border border-blue-700 px-3 py-1.5 text-xs text-blue-200 disabled:opacity-50"
                  >
                    Mark Under Review
                  </button>
                )}
                <button
                  disabled={savingStatus}
                  onClick={() => void changeStatus(selectedProposal, "awarded")}
                  className="rounded border border-teal-700 px-3 py-1.5 text-xs text-teal-100 disabled:opacity-50"
                >
                  Record Award
                </button>
                <button
                  disabled={savingStatus}
                  onClick={() => void changeStatus(selectedProposal, "not_selected")}
                  className="rounded border border-teal-700 px-3 py-1.5 text-xs text-teal-100/80 disabled:opacity-50"
                >
                  Record Not Selected
                </button>
              </div>
            </section>
          )}
          {selectedProposal.status === "awarded" && (
            <section className="space-y-3 border-t border-teal-800 pt-3">
              <div>
                <h4 className="text-sm font-semibold text-teal-200">After you win the grant</h4>
                <p className="mt-1 text-xs text-teal-100/80">
                  Read the award terms. Set your report dates. Track results. Tell the funder about
                  any approved project change.
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadPostAwardChecklist(selectedProposal)}
                className="rounded border border-teal-800 px-3 py-1.5 text-xs text-teal-100 hover:bg-teal-950"
              >
                Download Post-award Checklist
              </button>
            </section>
          )}
          {confirmReady && (
            <div className="p-3 border border-amber-700 bg-amber-950/30 rounded-lg space-y-3">
              <p className="text-xs text-amber-200">
                This saves your review. It is not legal advice. It is not a funder approval.
              </p>
              <label className="flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={accuracyConfirmed}
                  onChange={(event) => setAccuracyConfirmed(event.target.checked)}
                />
                I checked every fact, number, source, partner and budget item against my own
                records.
              </label>
              <label className="flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={funderRulesConfirmed}
                  onChange={(event) => setFunderRulesConfirmed(event.target.checked)}
                />
                I checked the funder's AI rules and made any note they ask for.
              </label>
              <label className="flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={requirementsConfirmed}
                  onChange={(event) => setRequirementsConfirmed(event.target.checked)}
                />
                I checked the current rules, forms, attachments, signatures and portal steps.
              </label>
              <label className="flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={auditReviewed}
                  onChange={(event) => setAuditReviewed(event.target.checked)}
                />
                I did the studio self-check and fixed every critical finding.
              </label>
              <label className="flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={freshEyesConfirmed}
                  onChange={(event) => setFreshEyesConfirmed(event.target.checked)}
                />
                I read the full application again with fresh eyes.
              </label>
              <div className="flex justify-end gap-2">
                <button
                  disabled={savingStatus}
                  onClick={() => setConfirmReady(false)}
                  className="text-xs px-3 py-1.5 rounded border border-teal-800"
                >
                  Cancel
                </button>
                <button
                  disabled={
                    savingStatus ||
                    readyBlocked ||
                    !accuracyConfirmed ||
                    !funderRulesConfirmed ||
                    !requirementsConfirmed ||
                    !auditReviewed ||
                    !freshEyesConfirmed
                  }
                  onClick={() =>
                    void changeStatus(selectedProposal, "submission_ready", {
                      attestations: {
                        accuracy: accuracyConfirmed,
                        funderRules: funderRulesConfirmed,
                        requirements: requirementsConfirmed,
                        auditReviewed,
                        freshEyes: freshEyesConfirmed,
                      },
                    })
                  }
                  className="text-xs px-3 py-1.5 rounded bg-blue-600 font-semibold disabled:opacity-50"
                >
                  {savingStatus ? "Saving…" : "Confirm Review & Save"}
                </button>
              </div>
            </div>
          )}
          {confirmSubmission && (
            <div className="p-3 border border-amber-700 bg-amber-950/30 rounded-lg space-y-3">
              <p className="text-xs text-amber-200">
                Confirm this only after you file it yourself on the funder's site.
              </p>
              <label className="flex gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={externalSubmissionConfirmed}
                  onChange={(event) => setExternalSubmissionConfirmed(event.target.checked)}
                />
                I submitted this application through the official portal.
              </label>
              <input
                aria-label="Submission confirmation number"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                maxLength={160}
                placeholder="Confirmation / receipt number (optional)"
                className="w-full bg-[#062e2f] border border-teal-800 rounded px-3 py-2 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  disabled={savingStatus}
                  onClick={() => setConfirmSubmission(false)}
                  className="text-xs px-3 py-1.5 rounded border border-teal-800"
                >
                  Cancel
                </button>
                <button
                  disabled={savingStatus || !externalSubmissionConfirmed}
                  onClick={() =>
                    void changeStatus(selectedProposal, "submitted", {
                      ...(confirmation.trim() ? { confirmation: confirmation.trim() } : {}),
                      externalSubmissionConfirmed: true,
                    })
                  }
                  className="text-xs px-3 py-1.5 rounded bg-teal-600 font-semibold disabled:opacity-50"
                >
                  {savingStatus ? "Saving…" : "Confirm Submission"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
