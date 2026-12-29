import { completePackageDocument } from "@/lib/drafting/draft-integrity";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { withTimeout } from "@/lib/async-timeout";
import { saveBlobToDevice } from "@/lib/native/files";
import {
  buildApplicationPackage,
  createPdf,
  type PackageApplicant,
} from "@/lib/application-package";
import {
  analyzeGrantRequirements,
  checkDraftReadiness,
  draftDocumentStep,
  loadGrantNoticeText,
  loadGrantRequirements,
  saveProposalDraft,
  updateApplicationStatus,
} from "@/lib/ai/ai.functions";
import type { DraftReadinessWarning } from "@/lib/drafting/readiness";
import { loadQuizDisclosureNotes, loadQuizNotes } from "@/lib/quiz/storage";
import {
  documentSpecs,
  documentTypes,
  narrativeFunderPrompts,
  toCleanText,
  wordCount,
  type DocumentType,
} from "@/lib/ai/proposal-policy";
import { grantDeadlinePassed, type Grant, type UnifiedGrant } from "@/lib/grants";
import { draftVerdict } from "@/lib/grants/draft-fit";
import { hasEinEvidence } from "@/lib/grants/eligibility-screen";
import {
  einExplanation,
  einLabel,
  grantDocumentKey,
  grantNeeds,
} from "@/lib/grants/grant-needs";
import { evaluateProposalRedTeam } from "@/lib/ai/red-team";
import { trackEvent } from "@/lib/analytics/tracker";
import { draftSignal } from "@/lib/analytics/export-signal";
import { writerDraftText } from "@/lib/drafting/writer-text";
import { restoreSavedDraftDocuments } from "@/lib/drafting/saved-draft";
import { auditBudgetFor } from "@/lib/drafting/audit-budget";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { isScaffoldBody, standardTemplate } from "@/lib/ai/standard-template";
import { useFounderVoice } from "./use-founder-voice";
import {
  budgetGateStatus,
  budgetRequiredByFunder,
  buildBudgetJustification,
  calculateBudget,
  type BudgetInput,
  type BudgetCalculation,
} from "@/lib/budget";
import { loadBudget, loadRecentBudget, saveBudget } from "@/lib/budget-store";
import { loadBudgetRecord } from "@/lib/budget-record";
import { evaluateDossier, readerLimitNotes } from "@/lib/grants/dossier-state";
import {
  generateGateBlockers,
  packageGateBlockers,
  type GateFixTarget,
} from "@/lib/drafting/generate-gate";
import { StarkInterview } from "./StarkInterview";
import { checkDocument, checkPackage } from "@/lib/ai/document-standards";
import { buildGrantPlaybook } from "@/lib/grants/grant-playbook";
import { portalFileNaming, portalFileSegment } from "@/lib/grants/portal-file-names";
import type { ProposalDraft } from "@/lib/autopilot";
import {
  programGuidanceForProgram,
  winnerResearchForProgram,
} from "@/lib/grants/sources/winner-research";
import { BudgetBuilder, type BudgetLineDetails } from "./BudgetBuilder";
import { PortalAnswers } from "./PortalAnswers";
import { PortalQuestionsPaste } from "./PortalQuestionsPaste";
import { FinalSummaryPanel } from "./FinalSummaryPanel";
import { GrantSummaryPanel } from "./GrantSummaryPanel";
import { FunderHistoryPanel } from "./FunderHistoryPanel";
import { FunderRubricPanel } from "./FunderRubricPanel";
import { EligibilityScreenPanel } from "./EligibilityScreenPanel";
import { LocalNeedDataPanel } from "./LocalNeedDataPanel";
import { StarkStudioChat } from "./StarkStudioChat";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { loadDraftFacts, saveDraftFacts } from "@/lib/drafting/proof-notes";
import { findBracketPlaceholders } from "@/lib/drafting/submission-checklist";
import { SubmissionTasksPanel } from "./SubmissionTasksPanel";
import { SubmissionConfirmationDialog } from "./SubmissionConfirmationDialog";
import { EmptyState } from "./EmptyState";
import { ClipboardCheck, FileText } from "lucide-react";
import { factLine, factQuestionsFromText } from "@/lib/drafting/fact-questions";
import { readinessTrackFor } from "@/lib/drafting/readiness-interview";
import { studioNextStep } from "@/lib/drafting/studio-next-step";
import {
  loadApplicationFacts,
  saveApplicationFacts,
  seedApplicationDeadlineOnCreate,
  persistApplicationPlan,
} from "@/lib/application-plan-store";
import { readApplicationPlan, withSubmission } from "@/lib/application-plan";
import { playbookInterviewCriteria } from "@/lib/drafting/stark-interview";
import { mergePlanFacts } from "@/lib/plan-facts";
import {
  budgetEvidenceLines,
  evidenceLine,
  joinEvidenceLines,
} from "@/lib/drafting/evidence-context";

type Section = { title: string; body: string };

const ADMIN_CATEGORIES = [
  "deadline",
  "eligibility",
  "length",
  "format",
  "attachment",
  "budget",
  "registration",
  "narrative",
  "submission",
  "other",
] as const;
const ADMIN_CATEGORY_LABELS: Record<(typeof ADMIN_CATEGORIES)[number], string> = {
  deadline: "Deadlines",
  eligibility: "Eligibility",
  length: "Length limits",
  format: "Formatting and files",
  attachment: "Required attachments",
  budget: "Budget and match",
  registration: "Registrations and IDs",
  narrative: "Required narrative sections",
  submission: "Submission and signatures",
  other: "Other",
};

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}
const REQUIREMENT_DOCUMENT_LABELS: Record<
  GrantRequirementBOM["aiDraftableDocuments"][number]["documentType"],
  string
> = {
  executive_summary: "Executive Summary",
  institutional: "Institutional Proposal",
  portal_answers: "Portal Answers",
  project_narrative: "Project Narrative",
  letter_of_inquiry: "Letter of Inquiry",
  budget_justification: "Budget Justification",
  short_answers: "Short Answers",
  federal_biosketch: "Federal Biosketch",
  facilities_resources: "Facilities and Resources",
  letter_commitment_template: "Letter of Commitment",
  ai_use_disclosure: "AI Use Disclosure",
  data_management_plan: "Data Management Plan",
  commercialization_roadmap: "Commercialization Roadmap",
  financial_projections: "Financial Projections",
  video_pitch_script: "Video Pitch Script",
  cover_letter: "Cover Letter",
  project_abstract: "Project Abstract",
  statement_of_need: "Statement of Need",
  scope_of_work: "Scope of Work",
  logic_model: "Logic Model",
  evaluation_plan: "Evaluation Plan",
  sustainability_plan: "Sustainability Plan",
  risk_management_plan: "Risk Management Plan",
  timeline_workplan: "Timeline and Work Plan",
  key_personnel: "Key Personnel",
  organizational_capacity: "Organizational Capacity",
  letter_of_support_template: "Letter of Support Template",
  dissemination_plan: "Dissemination Plan",
  funder_requested: "Funder-Requested Document",
};
const GENERATED_NARRATIVE_FORMATS = new Set(["pdf", "docx", "txt"]);
const findRequirementsForType = (bom: GrantRequirementBOM, type: DocumentType) => {
  const parsedTypes: string[] = [type];
  if (type === "institutional") parsedTypes.push("project_narrative");
  if (type === "portal_answers") parsedTypes.push("short_answers");
  return bom.aiDraftableDocuments.find((item) => parsedTypes.includes(item.documentType));
};
const isDocumentType = (value: string): value is DocumentType =>
  (documentTypes as readonly string[]).includes(value);

function summaryLimitFromNotice(bom: GrantRequirementBOM | null) {
  const prompt = bom?.extractedPrompts?.find((item) =>
    /executive summary|project summary|\babstract\b/i.test(item.question),
  );
  if (!prompt || (!prompt.maxWords && !prompt.maxCharacters)) return null;
  return {
    ...(prompt.maxWords ? { maxWords: prompt.maxWords } : {}),
    ...(prompt.maxCharacters ? { maxCharacters: prompt.maxCharacters } : {}),
    source: prompt.question,
  };
}

function defaultDocumentType(grant: Grant): DocumentType {
  if (/\b(?:letter of inquiry|LOI)\b/i.test(`${grant.title} ${grant.eligibilityReason}`)) {
    return "letter_of_inquiry";
  }
  if (/\[Federal\]/i.test(grant.tier)) return "institutional";
  if (/\[Corporate\]/i.test(grant.tier)) return "portal_answers";
  return "executive_summary";
}

export type ProposalStudioView =
  | "overview"
  | "history"
  | "documents"
  | "budget"
  | "summary"
  | "audit"
  | "requirements"
  | "winners"
  | "submit";

type ProposalStudioProps = {
  grant: Grant & {
    funderType?: UnifiedGrant["funderType"];
    poolTier?: UnifiedGrant["poolTier"];
  };
  /** The signed-in owner, so their budget is remembered per grant. */
  ownerId?: string;
  voiceCalibrated: boolean;
  /** Saved business-interview answers, one fact per line. */
  businessFactsText?: string;
  availableEvidenceIds?: readonly string[];
  vaultAttachments?: readonly { fileName: string; storagePath: string }[];
  applicant?: PackageApplicant;
  /** A saved tracker draft for this grant, so reopening updates it in place. */
  savedDraft?: { applicationId: string; narrative: string } | undefined;
  /** Current tracker status for this application, when one exists. */
  applicationStatus?: ProposalDraft["status"] | undefined;
  applicationConfirmation?: string | undefined;
  initialView?: ProposalStudioView;
  onAskMissingDetails?: (context?: string, details?: BudgetLineDetails) => void;
  onClose: () => void;
  onSaved: () => void;
};

/** Each grant gets a fresh studio, so saved reads and drafts cannot cross grants. */
export function ProposalStudio(props: ProposalStudioProps) {
  return <ProposalStudioForGrant key={props.grant.id} {...props} />;
}

function ProposalStudioForGrant({
  grant,
  voiceCalibrated,
  businessFactsText = "",
  availableEvidenceIds = [],
  vaultAttachments = [],
  applicant,
  savedDraft,
  applicationStatus,
  applicationConfirmation,
  ownerId,
  initialView,
  onAskMissingDetails,
  onClose,
  onSaved,
}: ProposalStudioProps) {
  const [type, setType] = useState<DocumentType>(() => defaultDocumentType(grant));
  const [view, setView] = useState<ProposalStudioView>(initialView ?? "documents");
  useEffect(() => {
    if (initialView) setView(initialView);
  }, [initialView]);
  const [docs, setDocs] = useState<
    Partial<Record<DocumentType, { sections: Section[]; fileName: string }>>
  >({});
  const [appId, setAppId] = useState<string | undefined>();
  const [sessionDraftId] = useState(() => `local-${Math.random().toString(36).slice(2, 12)}`);
  const draftId = appId ?? sessionDraftId;
  const [busy, setBusy] = useState(false);
  const [budgetInput, setBudgetInput] = useState<BudgetInput | null>(null);
  // This grant keeps its own budget. A new grant starts from the last one, so
  // applying to several funders does not mean typing the same lines again.
  const [seedBudget, setSeedBudget] = useState<{ input: BudgetInput | null; reused: boolean }>(() => {
    const saved = ownerId ? loadBudget(ownerId, grant.id) : null;
    if (saved) return { input: saved, reused: false };
    const recent = ownerId ? loadRecentBudget(ownerId, grant.id) : null;
    return { input: recent?.input ?? null, reused: Boolean(recent) };
  });
  const [budgetHydrated, setBudgetHydrated] = useState(false);
  const [applicantApproved, setApplicantApproved] = useState(false);
  const [showSubmissionDialog, setShowSubmissionDialog] = useState(false);
  const [submissionSaved, setSubmissionSaved] = useState(false);
  const [submissionBusy, setSubmissionBusy] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [savedEligibility, setSavedEligibility] = useState<unknown>(null);
  useEffect(() => {
    if (!ownerId || !budgetInput) return;
    saveBudget(ownerId, grant.id, budgetInput);
  }, [ownerId, grant.id, budgetInput]);
  // The tracker copy is the source of truth across devices. Load it once on
  // open; the browser cache still paints the first frame when the account is
  // offline or the grant is new.
  useEffect(() => {
    let active = true;
    void loadBudgetRecord(grant.id)
      .then((record) => {
        if (!active || !record) return;
        setAppId((previous) => previous ?? record.applicationId);
        setSeedBudget({ input: record.input, reused: false });
        setBudgetInput(record.input);
        setBudgetCalculation(calculateBudget(record.input));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setBudgetHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [grant.id]);
  useEffect(() => {
    let active = true;
    void supabase.auth
      ?.getSession?.()
      .then((session) => {
        if (active)
          setSavedEligibility(
            session?.data?.session?.user?.user_metadata?.["grant_eligibility"] ?? null,
          );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const [budgetCalculation, setBudgetCalculation] = useState<BudgetCalculation | null>(null);
  const [solicitationText, setSolicitationText] = useState("");
  const [guidelinesUrl, setGuidelinesUrl] = useState(
    grant.guidelinesUrl ?? grant.officialUrl ?? grant.portalUrl ?? "",
  );
  const [parsedBOM, setParsedBOM] = useState<GrantRequirementBOM | null>(null);
  /** True when the checklist came back from the Vault, not this session's read. */
  const [savedRead, setSavedRead] = useState(false);
  /** True after the saved-read check has finished, so auto-read starts once. */
  const [readChecked, setReadChecked] = useState(false);
  /** The funder's own text AutoGrant read, so the founder can read it too. */
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [parseBusy, setParseBusy] = useState(false);
  const [parseError, setParseError] = useState("");
  const [draftError, setDraftError] = useState("");
  /** Progress of a document being written one section at a time. */
  const [progress, setProgress] = useState<{
    type: DocumentType;
    done: number;
    total: number;
    sections: Section[];
  } | null>(null);
  const [includeVaultEvidence, setIncludeVaultEvidence] = useState(false);
  /** Facts and proof the founder types just before drafting this grant. */
  const [proofFacts, setProofFacts] = useState(() => loadDraftFacts(grant.id).join("\n"));
  /** Grant id whose account facts were loaded; blocks a stale pre-load upload. */
  const [factsHydratedFor, setFactsHydratedFor] = useState<string | null>(null);
  /** New answers saved while account facts load; uploaded after the merge. */
  const pendingFactLines = useRef<string[]>([]);
  /** Saved interview answers travel with the tracker row and the writer prompt. */
  const persistProofFacts = (lines: readonly string[], applicationId?: string | undefined) => {
    const existingLocal = loadDraftFacts(grant.id);
    const clean = mergePlanFacts([], lines);
    const changed = clean.filter((line) => !existingLocal.includes(line));
    saveDraftFacts(grant.id, clean);
    setProofFacts(clean.join("\n"));
    if (factsHydratedFor !== grant.id) {
      pendingFactLines.current = mergePlanFacts(pendingFactLines.current, changed);
      return;
    }
    void saveApplicationFacts({
      grantId: grant.id,
      facts: clean,
      ...(applicationId ?? appId ? { applicationId: applicationId ?? appId } : {}),
    }).catch(() => undefined);
  };
  /** The document open in the editor, or null when the list is showing. */
  const [openDoc, setOpenDoc] = useState<DocumentType | null>(null);
  /** Stark's bottom-right chat. The panel opens when the founder clicks it or the warning button. */
  const [starkOpen, setStarkOpen] = useState(false);
  /** Answers to the brackets the draft left, before they become saved facts. */
  const [factAnswers, setFactAnswers] = useState<Record<string, string>>({});
  useEffect(() => {
    setProofFacts(loadDraftFacts(grant.id).join("\n"));
  }, [grant.id]);
  // The account copy is the source of truth across devices. Load saved plan
  // facts once on open and merge any answer this browser does not have yet.
  useEffect(() => {
    let active = true;
    void loadApplicationFacts(grant.id)
      .then((record) => {
        if (!active || !record) return;
        const existing = loadDraftFacts(grant.id);
        const serverMerged = mergePlanFacts(existing, record.facts);
        const pending = pendingFactLines.current;
        pendingFactLines.current = [];
        const merged = pending.length ? mergePlanFacts(serverMerged, pending) : serverMerged;
        if (merged.join("\n") === existing.join("\n")) return;
        saveDraftFacts(grant.id, merged);
        setProofFacts(merged.join("\n"));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setFactsHydratedFor(grant.id);
      });
    return () => {
      active = false;
    };
  }, [grant.id]);
  // Once the account facts are loaded and a tracker row exists, upload any
  // answer this browser kept while offline. Never upload before the load, so
  // an old browser copy cannot overwrite a newer answer from another device.
  useEffect(() => {
    if (!appId || factsHydratedFor !== grant.id) return;
    void saveApplicationFacts({
      grantId: grant.id,
      applicationId: appId,
      facts: loadDraftFacts(grant.id),
    }).catch(() => undefined);
  }, [appId, grant.id, factsHydratedFor]);
  // The onboarding interview already knows some facts. Seed them once so the
  // pre-draft interview does not ask the same question again.
  useEffect(() => {
    if (!businessFactsText.trim()) return;
    const existing = loadDraftFacts(grant.id);
    const labels = new Set(
      existing
        .map((line) => /^([^:]{1,80}):/u.exec(line.trim())?.[1]?.trim().toLowerCase())
        .filter((label): label is string => Boolean(label)),
    );
    const additions: string[] = [];
    for (const raw of businessFactsText.split("\n")) {
      const line = raw.trim();
      const label = /^([^:]{1,80}):/u.exec(line)?.[1]?.trim().toLowerCase() ?? "";
      if (!line || !label || labels.has(label)) continue;
      labels.add(label);
      additions.push(line);
    }
    if (!additions.length) return;
    const clean = mergePlanFacts(existing, additions);
    saveDraftFacts(grant.id, clean);
    setProofFacts(clean.join("\n"));
    if (factsHydratedFor === grant.id) {
      void saveApplicationFacts({ grantId: grant.id, facts: clean }).catch(() => undefined);
    } else {
      pendingFactLines.current = mergePlanFacts(pendingFactLines.current, additions);
    }
  }, [grant.id, businessFactsText, factsHydratedFor]);
  const [packageBusy, setPackageBusy] = useState(false);
  const genStep = useServerFn(draftDocumentStep);
  const readinessStep = useServerFn(checkDraftReadiness);
  const parseRequirements = useServerFn(analyzeGrantRequirements);
  const loadRequirements = useServerFn(loadGrantRequirements);
  const loadNoticeText = useServerFn(loadGrantNoticeText);
  const saveDraft = useServerFn(saveProposalDraft);
  const recordSubmissionStatus = useServerFn(updateApplicationStatus);
  const [dirty, setDirty] = useState(false);
  /** Private audit of the applicant's inputs. Shown here, never written into a draft. */
  const [preflight, setPreflight] = useState<{
    ready: boolean;
    warnings: DraftReadinessWarning[];
    outline?: {
      source: "notice-headings" | "notice-prompts" | "notice-criteria" | "open-proposal" | "none";
      sections: string[];
    };
  } | null>(null);
  const founderVoice = useFounderVoice();
  // The export counts are built after the audit is derived, so the click handler
  // reads this ref instead of a value declared further down the component.
  const exportedSignal = useRef<Record<string, number | string>>({});
  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() =>
        readinessStep({
          data: {
            title: grant.title,
            funder: grant.funder,
            amount: grant.amount,
            eligibilityReason: grant.eligibilityReason,
            grantId: grant.id,
            summaryText: grant.summaryText ?? "",
            prerequisites: grant.prerequisites ?? [],
            tier: grant.tier,
            ...(grant.closeDate
              ? { closeDate: grant.closeDate }
              : /^\d{4}-\d{2}-\d{2}$/u.test(grant.deadline)
                ? { closeDate: grant.deadline }
                : {}),
            ...(parsedBOM ? { requirements: parsedBOM } : {}),
          },
        }),
      )
      .then((result) => {
        if (active) setPreflight(result);
      })
      .catch(() => {
        // The check is advice, never a gate: a failed read must not stop drafting.
        if (active) setPreflight(null);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one check per program and per extraction
  }, [grant.id, parsedBOM]);
  // A read already saved in the Vault comes back on open, so the funder's
  // rubric is there before drafting instead of after a second paid read.
  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => loadRequirements({ data: { grantId: grant.id } }))
      .then((saved) => {
        if (!active || !saved || saved.grantId !== grant.id) return;
        setParsedBOM((current) => current ?? saved);
        setSavedRead(true);
        void loadNoticeText({ data: { grantId: grant.id } })
          .then((reading) => {
            if (active) setNoticeText(reading?.text ?? null);
          })
          .catch(() => {
            if (active) setNoticeText(null);
          });
      })
      .catch(() => {
        // No saved read is normal: AutoGrant then reads the notice below.
      })
      .finally(() => {
        if (active) setReadChecked(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one load per program
  }, [grant.id]);
  const current = docs[type];
  const playbook = useMemo(
    () =>
      buildGrantPlaybook({
        grantId: grant.id,
        title: grant.title,
        deadline: grant.closeDate ?? grant.deadline ?? undefined,
        noticeText: noticeText || solicitationText || "",
        bom: parsedBOM,
        requiredDocuments: grant.requiredDocuments,
      }),
    [
      grant.id,
      grant.title,
      grant.closeDate,
      grant.deadline,
      noticeText,
      solicitationText,
      parsedBOM,
      grant.requiredDocuments,
    ],
  );
  /** The Grant Playbook's high-weight rubric criteria drive Stark's interview. */
  const interviewCriteria = useMemo(() => playbookInterviewCriteria(playbook), [playbook]);
  /** Profile, budget and Vault evidence already on file, checked before asking. */
  const interviewEvidenceText = joinEvidenceLines([
    evidenceLine("Profile", [
      applicant?.name,
      applicant?.projectName,
      applicant?.industry,
      applicant?.entityType,
      applicant?.lifecycleStage,
      applicant?.location,
      applicant?.county,
      applicant?.state,
      applicant?.fundingGoal,
      applicant?.fundingPurpose,
      applicant?.demographics?.join(", "),
    ]),
    ...budgetEvidenceLines(budgetInput),
    ...(budgetCalculation?.valid
      ? [
          evidenceLine("Budget", [
            `total $${budgetCalculation.totalProjectCost}`,
            `request $${budgetCalculation.grantRequest}`,
            `match $${budgetCalculation.requiredMatch}`,
          ]),
        ]
      : []),
    evidenceLine("Vault", [
      ...[...new Set(vaultAttachments.map((item) => item.fileName))],
      ...[...new Set(availableEvidenceIds)],
    ]),
  ]);
  const requiredDocuments = playbook.documents;
  const currentRequired = requiredDocuments.find((document) => document.type === type);
  const noticeTaskDocuments = useMemo(
    () =>
      requiredDocuments.map((document) => ({
        label: document.noticeTitle ?? document.label,
      })),
    [requiredDocuments],
  );
  /** This grant's own EIN rule, base facts, written documents and upload files. */
  const needs = useMemo(
    () =>
      grantNeeds(
        {
          title: grant.title,
          summaryText: grant.summaryText,
          eligibilityReason: grant.eligibilityReason,
          prerequisites: grant.prerequisites,
          requiredDocuments: grant.requiredDocuments,
          costSharingRequired: grant.costSharingRequired,
          screen: grant.screen,
        },
        { requiredDocuments, bom: parsedBOM },
      ),
    [grant, requiredDocuments, parsedBOM],
  );
  const noticeWordLimits = useMemo(
    () => Object.assign({}, ...requiredDocuments.map((document) => document.wordLimits ?? {})),
    [requiredDocuments],
  );
  const noticePageLimits = useMemo(
    () => Object.assign({}, ...requiredDocuments.map((document) => document.pageLimits ?? {})),
    [requiredDocuments],
  );
  /** Limits and wording for the open document only, keyed by its section title. */
  const currentLimits = useMemo(() => {
    const limits: Record<string, { maxWords?: number; maxCharacters?: number; maxPages?: number }> =
      {};
    if (!currentRequired) return limits;
    for (const [heading, maxWords] of Object.entries(currentRequired.wordLimits)) {
      limits[heading] = { ...limits[heading], maxWords };
    }
    for (const [heading, maxCharacters] of Object.entries(currentRequired.characterLimits)) {
      limits[heading] = { ...limits[heading], maxCharacters };
    }
    for (const [heading, maxPages] of Object.entries(currentRequired.pageLimits)) {
      limits[heading] = { ...limits[heading], maxPages };
    }
    return limits;
  }, [currentRequired]);
  const readiness = useMemo(
    () =>
      checkPackage({
        documents: docs,
        required: requiredDocuments,
        bom: parsedBOM,
        hasValidBudget: Boolean(budgetInput && budgetCalculation?.valid),
      }),
    [docs, requiredDocuments, parsedBOM, budgetInput, budgetCalculation],
  );
  // A bracket is a fact only the founder can supply. Export stays locked while
  // any bracket remains, so a submission cannot carry "[Needs evidence]" out.
  const openPlaceholders = useMemo(
    () => [
      ...new Set(
        Object.values(docs).flatMap((doc) =>
          (doc?.sections ?? []).flatMap((section) => findBracketPlaceholders(section.body)),
        ),
      ),
    ],
    [docs],
  );
  // A scaffold is a prompt, not an answer. Export stays locked until the founder
  // replaces it, so a filed package cannot read "Scaffold: replace this paragraph".
  const scaffoldSections = useMemo(
    () => [
      ...new Set(
        Object.values(docs).flatMap((doc) =>
          (doc?.sections ?? [])
            .filter((section) => isScaffoldBody(section.body))
            .map((section) => section.title),
        ),
      ),
    ],
    [docs],
  );
  /** A template prompt is not an answer, so no copy may leave the studio with it. */
  const scaffoldLeft = (sections: ReadonlyArray<{ body: string }>) => {
    const count = sections.filter((section) => isScaffoldBody(section.body)).length;
    if (count === 0) return false;
    toast.error(
      `Replace the template prompt in ${count} ${
        count === 1 ? "section" : "sections"
      } before download or export.`,
    );
    return true;
  };
  const placeholdersLeft = () => {
    if (openPlaceholders.length === 0) return false;
    toast.error(
      `Fill ${openPlaceholders.length} bracketed ${
        openPlaceholders.length === 1 ? "placeholder" : "placeholders"
      } before export: ${openPlaceholders.slice(0, 3).join(", ")}${
        openPlaceholders.length > 3 ? " and more" : ""
      }.`,
    );
    return true;
  };
  const draftText = useMemo(
    () =>
      Object.values(docs)
        .flatMap((doc) =>
          (doc?.sections ?? []).map((section) => `## ${section.title}\n${section.body}`),
        )
        .join("\n\n"),
    [docs],
  );
  /** One question per bracket the draft left, minus the facts already saved. */
  const factQuestions = useMemo(
    () => factQuestionsFromText(draftText, proofFacts.split("\n")),
    [draftText, proofFacts],
  );
  const saveFactAnswers = () => {
    const entries = factQuestions
      .map((question) => ({ question, answer: (factAnswers[question.id] ?? "").trim() }))
      .filter((entry) => entry.answer);
    if (!entries.length) return;
    const existing = loadDraftFacts(grant.id);
    const labels = new Set(
      existing
        .map((line) => /^([^:]{1,80}):/u.exec(line.trim())?.[1]?.trim().toLowerCase())
        .filter((label): label is string => Boolean(label)),
    );
    const lines = entries
      .filter((entry) => !labels.has(entry.question.label.toLowerCase()))
      .map((entry) => factLine(entry.question, entry.answer));
    persistProofFacts([...existing, ...lines]);
    setFactAnswers({});
    toast.success(
      `${entries.length} fact${entries.length === 1 ? "" : "s"} saved. Draft the document again to use ${entries.length === 1 ? "it" : "them"}.`,
    );
  };
  /** Replace one interview fact by its label, keeping the newest line. */
  const saveReadinessFact = (label: string, answer: string) => {
    const existing = loadDraftFacts(grant.id);
    const prefix = `${label}:`.toLowerCase();
    const next = existing.filter((line) => !line.trim().toLowerCase().startsWith(prefix));
    const clean = answer
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, Math.max(40, 2000 - label.length - 2));
    if (clean) next.push(`${label}: ${clean}`);
    persistProofFacts(next.slice(-40));
  };
  const winnerResearch = winnerResearchForProgram(grant.id);
  const publicProgramGuidance = programGuidanceForProgram(grant.id);
  const chooseRequirementDocument = (documentType: string) => {
    const mappedType =
      documentType === "project_narrative"
        ? "institutional"
        : documentType === "short_answers"
          ? "portal_answers"
          : documentType;
    if (!isDocumentType(mappedType)) return;
    setOpenDoc(mappedType);
    setType(mappedType);
    setView("documents");
  };
  const defaultBOM: GrantRequirementBOM = {
    grantId: grant.id,
    grantTitle: grant.title,
    formatting: { submissionMedium: "not_stated" },
    aiDraftableDocuments: [
      {
        documentType: type,
        requiredHeadings: documentSpecs[type].sections.map((section) => section.title),
      },
    ],
    userRequiredEvidence: [],
  };
  const bom = parsedBOM ?? defaultBOM;
  const canReadNotice = guidelinesUrl.trim().length > 0 || solicitationText.trim().length >= 100;
  const solicitationWordLimits = parsedBOM
    ? findRequirementsForType(parsedBOM, type)?.wordLimitsPerSection
    : undefined;

  const parseSolicitation = async (file?: File, background = false) => {
    setParseBusy(true);
    setParseError("");
    try {
      let documentPayload: { fileName: string; mimeType: string; base64: string } | undefined;
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        documentPayload = {
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          base64: bytesToBase64(bytes),
        };
      }
      const result = await parseRequirements({
        data: {
          grantId: grant.id,
          grantTitle: grant.title,
          // A federal listing can join its description, eligibility notes and
          // links into one summary. The read input caps it, so trim here instead
          // of failing the whole read on a long listing.
          ...(grant.summaryText ? { summaryText: grant.summaryText.slice(0, 8000) } : {}),
          ...(/^\d+$/u.test(grant.id) ? { grantsGovOpportunityId: grant.id } : {}),
          ...(documentPayload ? { document: documentPayload } : {}),
          ...(solicitationText.trim().length >= 100 ? { solicitationText } : {}),
          ...(guidelinesUrl.trim() ? { guidelinesUrl: guidelinesUrl.trim() } : {}),
        },
      });
      if (result.grantId !== grant.id) {
        throw new Error(
          "The read came back for a different grant. Nothing was saved to this grant.",
        );
      }
      setParsedBOM(result);
      setSavedRead(false);
      void loadNoticeText({ data: { grantId: grant.id } })
        .then((reading) => setNoticeText(reading?.text ?? null))
        .catch(() => setNoticeText(null));
      const identified = buildGrantPlaybook({
        grantId: grant.id,
        title: grant.title,
        deadline: grant.closeDate ?? grant.deadline ?? undefined,
        noticeText: noticeText || solicitationText || "",
        bom: result,
        requiredDocuments: grant.requiredDocuments,
      }).documents;
      // A background read never moves the applicant away from the tab they
      // opened. A manual read goes to the document list so they see the result.
      if (identified[0] && !background) {
        setType(identified[0].type);
        setView("documents");
      }
      toast.success(
        result.extractionStatus === "portal_only"
          ? "Public instructions were unavailable; verify the exact prompts and rubric in the funder portal."
          : `Read ${(result.coverage?.characters ?? 0).toLocaleString()} characters. ${identified.length} required document${identified.length === 1 ? "" : "s"} identified. Review every extracted item and its source quote against the official notice.`,
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not analyze the solicitation.";
      setParseError(message);
      toast.error(message);
    } finally {
      setParseBusy(false);
    }
  };

  const restoredApplication = useRef(false);
  // A saved application opened again keeps its tracker row and its text. Wait
  // for the notice read so the saved text lands under the document the notice
  // asks for, then never overwrite the founder's current edits.
  useEffect(() => {
    if (restoredApplication.current || !savedDraft) return;
    if (!readChecked) return;
    if (appId || Object.keys(docs).length > 0) {
      restoredApplication.current = true;
      return;
    }
    if (!parsedBOM && canReadNotice && !parseError) return;
    const restored = restoreSavedDraftDocuments(
      savedDraft.narrative,
      requiredDocuments,
      defaultDocumentType(grant),
    );
    const restoredTypes = Object.keys(restored) as DocumentType[];
    if (!restoredTypes.length) {
      restoredApplication.current = true;
      return;
    }
    setDocs(restored);
    setAppId(savedDraft.applicationId);
    setType(restoredTypes[0]!);
    restoredApplication.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per saved application
  }, [savedDraft, readChecked, parsedBOM, parseError, canReadNotice, requiredDocuments]);

  const autoReadAttempted = useRef(false);
  // A new grant with a public link is read as soon as the studio opens. The
  // applicant sees the funder's questions before choosing a document, not after
  // clicking Open and drafting from a default template.
  useEffect(() => {
    if (!readChecked || parsedBOM || parseBusy || autoReadAttempted.current) return;
    if (!canReadNotice) return;
    autoReadAttempted.current = true;
    void parseSolicitation(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one automatic read per grant
  }, [readChecked, parsedBOM, parseBusy, canReadNotice]);

  const playbookSectionGuidance = (title: string) => {
    const wanted = title.trim().toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
    if (!wanted) return { matchedCriteria: [] };
    const matchesTitle = (text: string) => {
      const clean = text.trim().toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
      return Boolean(clean) && (clean === wanted || clean.includes(wanted) || wanted.includes(clean));
    };
    const question = playbook.questions.find((item) => matchesTitle(item.question));
    const budget = playbook.spaceBudget?.sections.find((item) => matchesTitle(item.title));
    const targetWords = budget?.targetWords ?? question?.targetWords;
    const sharePercent = budget?.sharePercent ?? question?.targetSharePercent;
    const matchedCriteria = question?.matchedCriteria?.length
      ? question.matchedCriteria
      : (budget?.matchedCriteria ?? []).map((criterion) => {
          const weightPercent = playbook.criteria.find(
            (item) => item.criterion === criterion,
          )?.weightPercent;
          return {
            criterion,
            ...(weightPercent === undefined ? {} : { weightPercent }),
          };
        });
    return {
      ...(targetWords === undefined ? {} : { targetWords }),
      ...(sharePercent === undefined ? {} : { sharePercent }),
      matchedCriteria,
    };
  };
  const playbookTargetWords = (title: string): number | undefined =>
    playbookSectionGuidance(title).targetWords;
  const sectionsFor = (docType: DocumentType) => {
    const required = requiredDocuments.find((document) => document.type === docType);
    if (!required?.headings.length) return undefined;
    return required.headings.map((title) => {
      const guidance = playbookSectionGuidance(title);
      const maxWords = required.wordLimits[title] ?? guidance.targetWords;
      return {
        title,
        ...(maxWords === undefined ? {} : { maxWords }),
        ...(guidance.targetWords === undefined ? {} : { targetWords: guidance.targetWords }),
        ...(guidance.sharePercent === undefined ? {} : { sharePercent: guidance.sharePercent }),
        ...(guidance.matchedCriteria.length
          ? { matchedCriteria: guidance.matchedCriteria }
          : {}),
        ...(required.characterLimits[title] === undefined
          ? {}
          : { maxCharacters: required.characterLimits[title] }),
        ...(required.pageLimits[title] === undefined
          ? {}
          : { maxPages: required.pageLimits[title] }),
      };
    });
  };

  /**
   * The package has to stay finishable when the model is unavailable: a free
   * daily limit or a provider outage used to leave the ZIP export disabled. This
   * fills every required document with a scaffold the applicant answers in their
   * own words. The standards check blocks the scaffold, and the export stays
   * locked until the founder replaces it, so a prompt is never filed as an answer.
   */
  const insertStandardTemplates = () => {
    const targets = requiredDocuments;
    const missing = targets.filter((target) => !docs[target.type]);
    if (!missing.length) {
      toast.success("All required documents have a draft.");
      return;
    }
    setDocs((previous) => {
      const next = { ...previous };
      for (const target of missing) {
        const sections = standardTemplate({
          type: target.type,
          ...(target.headings.length ? { headings: target.headings } : {}),
          grantTitle: grant.title,
          funder: grant.funder,
        });
        // A scaffold is template prose. It is the original, so an edit of it
        // cannot be mistaken for the founder's own writing.
        founderVoice.recordGenerated(target.type, sections, "template");
        next[target.type] = {
          sections,
          fileName: documentSpecs[target.type].fileLabel,
        };
      }
      return next;
    });
    setProgress(null);
    setDirty(true);
    toast.success(
      `Standard template${missing.length === 1 ? "" : "s"} inserted for ${missing
        .map((target) => target.label)
        .join(", ")}. Replace each scaffold paragraph with your own answers, then export.`,
    );
  };

  /** Intake answers plus what the founder typed in the studio; newest answer wins, cap 40. */
  const factsForDraft = () => mergePlanFacts(loadQuizNotes(), loadDraftFacts(grant.id));

  /**
   * Only text the founder changed in this session becomes a tone sample, so the
   * writer never learns from its own untouched output.
   */
  const draftBodies = () =>
    Object.values(docs)
      .flatMap((doc) => doc?.sections ?? [])
      .map((section) => section.body)
      .join("\n\n");

  const generateInput = (docType: DocumentType, applicationId?: string) => {
    const toneSample = founderVoice.toneSample(docType);
    return {
      data: {
        type: docType,
        ...(sectionsFor(docType) ? { requiredSections: sectionsFor(docType) } : {}),
        title: grant.title,
        funder: grant.funder,
        amount: grant.amount,
        eligibilityReason: grant.eligibilityReason,
        grantId: grant.id,
        ...(grant.funderType ? { funderType: grant.funderType } : {}),
        ...(grant.poolTier ? { poolTier: grant.poolTier } : {}),
        summaryText: grant.summaryText ?? "",
        prerequisites: grant.prerequisites ?? [],
        ...((grant.portalUrl ?? grant.officialUrl)
          ? { portalUrl: grant.portalUrl ?? grant.officialUrl }
          : {}),
        ...(guidelinesUrl.trim() ? { guidelinesUrl: guidelinesUrl.trim() } : {}),
        ...(applicationId ? { applicationId } : {}),
        requirements: parsedBOM ?? undefined,
        // Self-reported answers from the adaptive intake quiz, so a draft can
        // state the same facts the applicant gave instead of leaving them blank.
        ...(factsForDraft().length ? { selfReportedFacts: factsForDraft() } : {}),
        // A record, a lien or a tax balance is sent, but the server drops it
        // unless this notice's own questions ask about that topic.
        ...(loadQuizDisclosureNotes().length ? { disclosureNotes: loadQuizDisclosureNotes() } : {}),
        ...(budgetInput && budgetCalculation?.valid
          ? { budgetJustificationText: buildBudgetJustification(budgetInput, budgetCalculation) }
          : {}),
        ...(toneSample ? { toneSample } : {}),
      },
    };
  };

  /**
   * One click, one section. Each call writes a single section and returns the
   * ones already finished, so a slow model or a lost connection costs one
   * section rather than the whole document, and the click never has to outlive
   * a five-minute request. The last section saves the document to the Vault.
   */
  /**
   * A draft can start long after the studio opened, and a saved answer can
   * change in between. Read the answers again at the moment of writing and
   * refuse a program the owner can no longer win. Mutates nothing.
   */
  const eligibilityAtDraft = async (): Promise<string | null> => {
    let saved: unknown = null;
    try {
      const session = await supabase.auth?.getSession?.();
      saved = session?.data?.session?.user?.user_metadata?.["grant_eligibility"];
    } catch {
      // No session or no client: the published rules still decide.
    }
    const verdict = draftVerdict(
      grant,
      {
        entity_type: applicant?.entityType ?? "",
        lifecycle_stage: applicant?.lifecycleStage ?? "",
        location: applicant?.location ?? "",
        demographics: applicant?.demographics ?? [],
      },
      saved,
      applicant?.industry ?? "",
    );
    return verdict.status === "blocked" ? verdict.reason : null;
  };

  const deadlinePassed = grantDeadlinePassed(grant);
  const deadlineMessage = `The stated deadline (${grant.deadline}) has passed. Check the funder page for a new cycle before you draft.`;
  const starkTrack = readinessTrackFor(applicant?.lifecycleStage, applicant?.entityType);
  const grantMatch = (grant as { costSharingPercentage?: number }).costSharingPercentage ?? null;
  const budgetRequired =
    budgetRequiredByFunder({
      requiredDocuments: parsedBOM?.aiDraftableDocuments ?? [],
      administrativeRequirements: parsedBOM?.administrativeRequirements ?? [],
      costSharingPercentage: grantMatch ?? (grant.costSharingRequired ? 1 : null),
      matchRequired: grant.costSharingRequired ?? null,
    }) || playbook.budgetRequired;
  const budgetStatus = budgetGateStatus({
    budget: budgetInput,
    required: budgetRequired,
    rules: {
      matchRequired: grant.costSharingRequired ?? null,
      matchPercentage: grantMatch,
      unallowableCosts: playbook.constraints.unallowableCosts?.items ?? [],
    },
  });
  const dossier = useMemo(() => {
    if (!parsedBOM) return null;
    if (parsedBOM.dossierState) {
      return { state: parsedBOM.dossierState, missing: parsedBOM.dossierMissing ?? [] };
    }
    const evaluated = evaluateDossier(parsedBOM);
    return { state: evaluated.state, missing: evaluated.missing };
  }, [parsedBOM]);
  const eligibilityBlocked = useMemo(() => {
    const verdict = draftVerdict(
      grant,
      {
        entity_type: applicant?.entityType ?? "",
        lifecycle_stage: applicant?.lifecycleStage ?? "",
        location: applicant?.location ?? "",
        demographics: applicant?.demographics ?? [],
      },
      savedEligibility,
      applicant?.industry ?? "",
    );
    return verdict.status === "blocked" ? verdict.reason : null;
  }, [grant, applicant, savedEligibility]);
  const generateBlockers = generateGateBlockers({
    dossierState: dossier?.state ?? null,
    dossierMissing: dossier?.missing ?? [],
    requirements: parsedBOM,
    deadlinePassed,
    readChecked,
    eligibilityReason: eligibilityBlocked,
    track: starkTrack,
    factsText: proofFacts,
    evidenceText: interviewEvidenceText,
    playbook,
    budgetRequired,
    budgetStatus,
    preflightWarnings: preflight?.warnings ?? [],
  });
  const generateReady = generateBlockers.length === 0;
  const sourceQuestions = useMemo(
    () =>
      (parsedBOM?.extractedPrompts ?? [])
        .filter((prompt) =>
          requiredDocuments.some(
            (document) =>
              document.headings.includes(prompt.question.trim()) ||
              Object.values(document.prompts ?? {}).includes(prompt.question),
          ),
        )
        .map((prompt) => prompt.question.trim()),
    [requiredDocuments, parsedBOM],
  );
  const currentDocumentVerified = requiredDocuments.some((document) => document.type === type);
  const missingNoticeMessage =
    "Read or add the funder's application instructions before writing this document.";
  const uploadRows = useMemo(
    () =>
      playbook.uploads.map((upload, index) => {
        const normalized = upload.name.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
        const uploadKey = grantDocumentKey(upload.name);
        const match = needs.documents.find((document) => {
          if (document.kind !== "upload") return false;
          if (grantDocumentKey(document.name) === uploadKey) return true;
          const name = document.name.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
          return name.includes(normalized) || normalized.includes(name);
        });
        const words = normalized.split(" ").filter((word) => word.length >= 3);
        const inVault =
          (match?.vaultTags ?? []).some((tag) => availableEvidenceIds.includes(tag)) ||
          availableEvidenceIds.some((id) => {
            const haystack = id.toLowerCase().replace(/[^a-z0-9]+/gu, " ");
            return words.length > 0 && words.every((word) => haystack.includes(word));
          });
        return {
          key: match?.key ?? `playbook-upload-${index}`,
          name: match?.name ?? upload.name,
          mandatory: upload.mandatory,
          inVault,
          leadTime: upload.leadTime,
          leadTimeNote: upload.leadTimeNote,
          safeFileName: upload.safeFileName,
        };
      }),
    [playbook.uploads, needs, availableEvidenceIds],
  );
  const uploadGaps = uploadRows.filter((row) => row.mandatory && !row.inVault);
  const notReady = uploadGaps.length > 0;
  const openDocument = (documentType: DocumentType) => {
    setType(documentType);
    setOpenDoc(documentType);
    setView("documents");
  };

  const run = async () => {
    if (!currentDocumentVerified) {
      setDraftError(missingNoticeMessage);
      return;
    }
    if (deadlinePassed) {
      const message = `${grant.title}: ${deadlineMessage}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    const blocked = await eligibilityAtDraft();
    if (blocked) {
      const message = `${grant.title}: ${blocked}`;
      setDraftError(message);
      toast.error(message);
      trackLovableEvent("draft_blocked", { grantName: grant.title, reason: blocked });
      // A short code only: the owner sees the cause, not the founder's words.
      trackEvent("draft_blocked", {
        properties: { grantId: grant.id, reason_code: "studio_eligibility" },
      });
      return;
    }
    if (!generateReady) {
      const message = `Not ready to draft yet. ${generateBlockers[0]!.message}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    setBusy(true);
    setDraftError("");
    try {
      const r = await withTimeout(
        genStep(generateInput(type, appId)),
        180_000,
        "That section took too long to write. Nothing was lost — click again to continue.",
      );
      if (!r.done) {
        setProgress({ type, done: r.drafted.length, total: r.total, sections: r.drafted });
        toast.success(
          `${r.drafted.length} of ${r.total} sections drafted · ${r.total - r.drafted.length} left`,
        );
      } else {
        setProgress(null);
        const sections = r.drafted;
        const fileName = r.fileName ?? documentSpecs[type].fileLabel;
        // New model text replaces whatever the founder had edited here.
        founderVoice.recordGenerated(type, sections);
        setDocs((d) => ({ ...d, [type]: { sections, fileName } }));
        trackEvent("proposal_document_generated", {
          properties: draftSignal({
            documents: Object.keys(docs).length + (current ? 0 : 1),
            text: sections
              .map((section) => `## ${section.title}\n${section.body}`)
              .join("\n\n"),
            audit: writerAudit,
            draftId: r.applicationId ?? draftId,
          }),
        });
        if (r.inflatedRemovals?.length) {
          toast.warning(
            `Rewrote inflated wording in plain words: ${r.inflatedRemovals.join(", ")}. Read each sentence again and check it still says what you mean.`,
          );
        }
        if (r.inflatedFlags?.length) {
          toast.warning(
            `Write these in your own words: ${r.inflatedFlags.join(", ")}. A synonym would change what the sentence means.`,
          );
        }
        if (r.claimChecks?.length) {
          toast.warning(
            `${r.claimChecks.length} claim${r.claimChecks.length === 1 ? "" : "s"} need${r.claimChecks.length === 1 ? "s" : ""} proof: ${r.claimChecks
              .map((item) => `“${item.claim}”`)
              .join(
                ", ",
              )}. Add a Vault document that proves ${r.claimChecks.length === 1 ? "it" : "each one"}, or rewrite the sentence.`,
          );
        }
        if (r.applicationId) {
          setAppId(r.applicationId);
          void saveApplicationFacts({
            grantId: grant.id,
            applicationId: r.applicationId,
            facts: loadDraftFacts(grant.id),
          }).catch(() => undefined);
        }
        void seedApplicationDeadlineOnCreate(appId, r.applicationId ?? undefined, grant.deadline);
        setDirty(false);
        trackLovableEvent("proposal_document_generated");
        onSaved();
        const check = checkDocument({
          type,
          sections,
          required: requiredDocuments.find((document) => document.type === type),
          bom: parsedBOM,
        });
        const blocking = check.issues.filter((issue) => issue.severity === "blocking");
        if (blocking.length) {
          toast.error(
            `Saved to Vault: ${fileName}. Standards check found ${blocking.length} fix${blocking.length === 1 ? "" : "es"}: ${blocking[0]?.message}${blocking.length > 1 ? ` (+${blocking.length - 1} more)` : ""}`,
          );
        } else {
          toast.success(`Saved to Vault: ${fileName} · standards check passed`);
        }
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Generation failed";
      setDraftError(message);
      toast.error(message);
    }
    setBusy(false);
  };

  /** Drafts every document the notice requires. The applicant never picks the set. */
  const draftRequired = async () => {
    const pending = requiredDocuments.filter((document) => !docs[document.type]);
    if (!pending.length) {
      toast.success("All required documents are drafted.");
      return;
    }
    if (deadlinePassed) {
      const message = `${grant.title}: ${deadlineMessage}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    const blocked = await eligibilityAtDraft();
    if (blocked) {
      const message = `${grant.title}: ${blocked}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    if (!generateReady) {
      const message = `Not ready to draft yet. ${generateBlockers[0]!.message}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    setBusy(true);
    setDraftError("");
    const drafts = { ...docs };
    const failures: string[] = [];
    let applicationId = appId;
    setType(pending[0]!.type);
    for (const document of pending) {
      try {
        // Same one-section-per-call path as a manual click, so a package draft
        // can never sit behind a single request that outlives the function.
        const input = generateInput(document.type, applicationId);
        const r = await completePackageDocument(() =>
          withTimeout(
            genStep(input),
            180_000,
            "That section took too long to write. Run it again to continue.",
          ),
        );
        if (!r.done) throw new Error("Drafting paused. Continue from the saved sections.");
        drafts[document.type] = {
          sections: r.drafted,
          fileName: r.fileName ?? documentSpecs[document.type].fileLabel,
        };
        applicationId = r.applicationId ?? applicationId;
      } catch (e) {
        failures.push(`${document.label}: ${e instanceof Error ? e.message : "generation failed"}`);
      }
    }
    // Only the documents this run rewrote have new model text. An untouched
    // document keeps its own original, so a founder's edit there still counts
    // as the founder's words on the next draft.
    for (const [draftType, draft] of Object.entries(drafts)) {
      if (!pending.some((document) => document.type === draftType)) continue;
      founderVoice.recordGenerated(draftType, draft.sections);
    }
    setDocs(drafts);
    if (applicationId) {
      setAppId(applicationId);
      void saveApplicationFacts({
        grantId: grant.id,
        applicationId,
        facts: loadDraftFacts(grant.id),
      }).catch(() => undefined);
      void seedApplicationDeadlineOnCreate(appId, applicationId, grant.deadline);
    }
    setDirty(false);
    setBusy(false);
    onSaved();
    trackEvent("proposal_document_generated", {
      properties: {
        documents: pending.length,
        draft_id: applicationId ?? draftId,
        grant_id: grant.id,
      },
    });
    const check = checkPackage({
      documents: drafts,
      required: requiredDocuments,
      bom: parsedBOM,
      hasValidBudget: Boolean(budgetInput && budgetCalculation?.valid),
    });
    if (failures.length) {
      setDraftError(
        `${failures.length} document${failures.length === 1 ? "" : "s"} could not be drafted. ${failures[0]}`,
      );
      toast.error(
        `${failures.length} document${failures.length === 1 ? "" : "s"} could not be drafted. ${failures[0]}`,
      );
    } else if (!check.ready) {
      toast.error(
        `Drafted ${pending.length} document${pending.length === 1 ? "" : "s"}. Standards check still blocks the package: ${check.blocking[0]}`,
      );
    } else {
      toast.success(
        `Drafted ${pending.length} required document${pending.length === 1 ? "" : "s"}; standards check passed.`,
      );
    }
  };

  const plain = (s: Section[]) => s.map((x) => `${x.title}\n\n${toCleanText(x.body)}`).join("\n\n");
  const sectionLimitsFor = (title: string) => {
    if (currentRequired) {
      return {
        maxWords:
          currentRequired.wordLimits[title] ??
          solicitationWordLimits?.[title] ??
          playbookTargetWords(title) ??
          documentSpecs[type].sections.find((section) => section.title === title)?.maxWords,
        maxCharacters: currentRequired.characterLimits[title],
        maxPages: currentRequired.pageLimits[title],
      };
    }
    return {
      maxWords:
        solicitationWordLimits?.[title] ??
        playbookTargetWords(title) ??
        documentSpecs[type].sections.find((section) => section.title === title)?.maxWords,
      maxCharacters: undefined,
      maxPages: undefined,
    };
  };
  const sectionOverLimit = (section: Section) => {
    const { maxWords, maxCharacters } = sectionLimitsFor(section.title);
    const chars = section.body.trim().length;
    return (
      (maxWords !== undefined && wordCount(section.body) > maxWords) ||
      (maxCharacters !== undefined && chars > maxCharacters)
    );
  };
  const overLimitSections = current ? current.sections.filter(sectionOverLimit) : [];
  const criticalAuditLeft = () => {
    if (!audit?.reviewerReadiness.fixes.some((fix) => fix.severity === "critical")) return false;
    toast.error("Fix Audit problems before export.");
    return true;
  };
  const copy = async () => {
    if (!current || placeholdersLeft() || scaffoldLeft(current.sections)) return;
    if (overLimitSections.length > 0) {
      toast.error("Shorten the sections that are too long before you copy.");
      return;
    }
    if (criticalAuditLeft()) return;
    await navigator.clipboard.writeText(plain(current.sections));
    toast.success("Clean text copied");
  };
  const copySection = async (section: Section) => {
    if (sectionOverLimit(section)) {
      toast.error("Shorten this section before you copy it.");
      return;
    }
    try {
      await navigator.clipboard.writeText(`${section.title}\n\n${toCleanText(section.body)}`);
      toast.success(`${section.title} copied`);
    } catch {
      toast.error(`Could not copy ${section.title}`);
    }
  };
  const portalDownloadName = (fileName: string) => {
    const { separator } = portalFileNaming(playbook.constraints.fileNaming);
    const ext = /\.([a-z0-9]{1,6})$/iu.exec(fileName)?.[1]?.toLowerCase() ?? "txt";
    const stem = portalFileSegment(fileName.replace(/\.[^.]+$/u, ""), separator) || "Document";
    return `${stem}.${ext}`;
  };
  const download = () => {
    if (!current || placeholdersLeft() || scaffoldLeft(current.sections)) return;
    if (overLimitSections.length > 0) {
      toast.error("Shorten the sections that are too long before you download.");
      return;
    }
    if (criticalAuditLeft()) return;
    const fileName = portalDownloadName(current.fileName);
    void saveBlobToDevice(fileName, plain(current.sections), {
      mimeType: "text/plain;charset=utf-8",
      title: fileName,
    }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "Could not save the document.");
    });
  };
  const downloadPdf = () => {
    if (!current || placeholdersLeft() || scaffoldLeft(current.sections)) return;
    if (overLimitSections.length > 0) {
      toast.error("Shorten the sections that are too long before you download.");
      return;
    }
    if (criticalAuditLeft()) return;
    try {
      const requiredFont = parsedBOM?.formatting.fontFamilyRequired ?? "";
      const bytes = createPdf(
        {
          fileName: current.fileName,
          sections: current.sections.map((section) => ({
            ...section,
            body: toCleanText(section.body),
          })),
        },
        requiredFont || parsedBOM?.formatting.fontSizePoints
          ? {
              ...(requiredFont
                ? {
                    fontFamily: /courier|mono/i.test(requiredFont)
                      ? ("courier" as const)
                      : /arial|helvetica|sans/i.test(requiredFont)
                        ? ("helvetica" as const)
                        : ("times" as const),
                  }
                : {}),
              ...(parsedBOM?.formatting.fontSizePoints
                ? { fontSize: parsedBOM.formatting.fontSizePoints }
                : {}),
            }
          : {},
      );
      const fileName = portalDownloadName(current.fileName.replace(/\.[^.]+$/u, "") + ".pdf");
      void saveBlobToDevice(fileName, new Blob([bytes], { type: "application/pdf" }), {
        title: fileName,
      }).catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "Could not save the PDF.");
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the PDF.");
    }
  };
  const exportPackage = async () => {
    if (placeholdersLeft()) {
      trackEvent("package_export_refused", { properties: { reason: "placeholders_left" } });
      return;
    }
    if (scaffoldLeft(Object.values(docs).flatMap((doc) => doc?.sections ?? []))) {
      trackEvent("package_export_refused", { properties: { reason: "scaffold_text" } });
      return;
    }
    if (packageBlockers.length > 0) {
      trackEvent("package_export_refused", { properties: { reason: "gate_blocked" } });
      toast.error(`Not ready yet: ${packageBlockers[0]!.message}`);
      return;
    }
    const documents = Object.values(docs).flatMap((doc) => (doc ? [doc] : []));
    const budget =
      budgetInput && budgetCalculation?.valid
        ? { input: budgetInput, calculation: budgetCalculation }
        : undefined;
    if (!documents.length && !budget) {
      trackEvent("package_export_refused", { properties: { reason: "nothing_to_export" } });
      toast.error("Draft a section or a valid budget before you export.");
      return;
    }
    if (!readiness.ready) {
      trackEvent("package_export_refused", { properties: { reason: "standards_blocked" } });
      toast.error(
        `Package blocked: ${readiness.blocking.slice(0, 3).join(" ")}${readiness.blocking.length > 3 ? ` (+${readiness.blocking.length - 3} more)` : ""}`,
      );
      setView("documents");
      return;
    }

    setPackageBusy(true);
    try {
      const attachments: { fileName: string; bytes: Uint8Array }[] = [];
      if (includeVaultEvidence) {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError || !user)
          throw new Error("Sign in again before exporting private Vault evidence.");
        let totalBytes = 0;
        if (vaultAttachments.length > 50)
          throw new Error(
            "The Vault has too many files for one export. Select fewer evidence files first.",
          );
        for (const attachment of vaultAttachments) {
          if (!attachment.storagePath.startsWith(`${user.id}/`))
            throw new Error("A Vault file did not pass the ownership check; export stopped.");
          const { data, error } = await supabase.storage
            .from("vault")
            .download(attachment.storagePath);
          if (error || !data)
            throw new Error(`Could not download Vault evidence: ${attachment.fileName}`);
          const bytes = new Uint8Array(await data.arrayBuffer());
          totalBytes += bytes.byteLength;
          if (totalBytes > 50 * 1024 * 1024)
            throw new Error(
              "Vault evidence exceeds the 50MB package limit. Uncheck evidence or select fewer files.",
            );
          attachments.push({ fileName: attachment.fileName, bytes });
        }
      }

      const bytes = buildApplicationPackage({
        grantTitle: grant.title,
        funder: grant.funder,
        amount: grant.amount,
        documents,
        ...((grant.portalUrl ?? grant.officialUrl)
          ? { portalUrl: grant.portalUrl ?? grant.officialUrl }
          : {}),
        ...(guidelinesUrl.trim() ? { guidelinesUrl: guidelinesUrl.trim() } : {}),
        ...(parsedBOM ? { requirements: parsedBOM } : {}),
        ...(grant.requiredDocuments?.length ? { requiredDocuments: grant.requiredDocuments } : {}),
        ...(budget ? { budget } : {}),
        ...(applicant ? { applicant } : {}),
        ...(parsedBOM?.formatting.fontFamilyRequired || parsedBOM?.formatting.fontSizePoints
          ? {
              formatting: {
                ...(parsedBOM?.formatting.fontFamilyRequired
                  ? {
                      fontFamily: /courier|mono/i.test(parsedBOM.formatting.fontFamilyRequired)
                        ? ("courier" as const)
                        : /arial|helvetica|sans/i.test(parsedBOM.formatting.fontFamilyRequired)
                          ? ("helvetica" as const)
                          : ("times" as const),
                    }
                  : {}),
                ...(parsedBOM?.formatting.fontSizePoints
                  ? { fontSize: parsedBOM.formatting.fontSizePoints }
                  : {}),
              },
            }
          : {}),
        attachments,
        ...(playbook.constraints.fileNaming
          ? { fileNaming: playbook.constraints.fileNaming }
          : {}),
      });
      const fileName = `${
        grant.title
          .replace(/[^a-z0-9-]+/gi, "-")
          .replace(/^-|-$/gu, "")
          .slice(0, 60) || "grant"
      }-application-package.zip`;
      const outcome = await saveBlobToDevice(
        fileName,
        new Blob([bytes], { type: "application/zip" }),
        { title: "AutoGrant application package" },
      );
      if (outcome === "cancelled") {
        toast.info("Export cancelled.");
        return;
      }
      trackLovableEvent("application_package_exported");
      // Counts only: how much work the package still needed, never its text.
      // The click runs after render, so the ref holds the counts from the latest
      // render. No draft text is in it.
      trackEvent("application_package_exported", { properties: exportedSignal.current });
      toast.success(
        outcome === "shared"
          ? "Application package shared. Review all drafts before submission."
          : "Application package downloaded. Review all drafts before submission.",
      );
    } catch (e) {
      trackEvent("package_export_refused", { properties: { reason: "build_failed" } });
      toast.error(e instanceof Error ? e.message : "Could not export the application package.");
    } finally {
      setPackageBusy(false);
    }
  };
  const updateBody = (i: number, body: string) => {
    if (!current) return;
    setDirty(true);
    founderVoice.recordEdit(type, i, body);
    setDocs((d) => ({
      ...d,
      [type]: {
        ...current,
        sections: current.sections.map((s, j) => (j === i ? { ...s, body } : s)),
      },
    }));
  };
  const saveEdits = async () => {
    const proposalText = Object.values(docs)
      .flatMap((doc) => doc?.sections ?? [])
      .map((section) => `## ${section.title}\n\n${toCleanText(section.body)}`)
      .join("\n\n");
    const budgetJustification =
      budgetInput && budgetCalculation?.valid
        ? buildBudgetJustification(budgetInput, budgetCalculation)
        : undefined;
    const text = [
      proposalText,
      budgetJustification ? `## Budget Justification\n\n${budgetJustification}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (!text.trim()) {
      toast.error(
        "Draft a section first. Or fill in the budget with a price source for each line.",
      );
      return;
    }
    setBusy(true);
    try {
      const r = await saveDraft({
        data: {
          applicationId: appId,
          grantId: grant.id,
          title: grant.title,
          funder: grant.funder,
          amount: grant.amount,
          narrative: text,
          budgetJustification,
        },
      });
      setAppId(r.applicationId);
      void seedApplicationDeadlineOnCreate(appId, r.applicationId, grant.deadline);
      setDirty(false);
      if (founderVoice.editedCount() > 0) {
        trackLovableEvent("proposal_sections_saved", {
          editedSectionCount: founderVoice.editedCount(),
        });
        // Counts only: how many sections the founder changed, never their text.
        trackEvent("proposal_sections_saved", {
          properties: draftSignal({
            documents: Object.keys(docs).length,
            text,
            editedSections: founderVoice.editedCount(),
            audit: writerAudit,
            draftId: r.applicationId ?? draftId,
          }),
        });
        founderVoice.clearEditedCount();
      }
      toast.success("Proposal edits saved");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save edits");
    }
    setBusy(false);
  };
  const proposalText = Object.values(docs)
    .flatMap((doc) => doc?.sections ?? [])
    .map((section) => `## ${section.title}\n${section.body}`)
    .join("\n\n");
  const writerProposalText = writerDraftText(docs, (docType, index) =>
    founderVoice.writerBody(docType, index),
  );
  const budgetJustificationForAudit =
    budgetInput && budgetCalculation?.valid
      ? buildBudgetJustification(budgetInput, budgetCalculation)
      : "";
  const auditProposalText = [proposalText, budgetJustificationForAudit]
    .filter(Boolean)
    .join("\n\n");
  const writerAuditText = [writerProposalText, budgetJustificationForAudit]
    .filter(Boolean)
    .join("\n\n");
  const budgetLineItems = budgetInput
    ? budgetInput.track === "federal" && budgetInput.federalCosts
      ? Object.entries(budgetInput.federalCosts)
          .filter(([, amount]) => amount > 0)
          .map(([label, amount]) => ({ label, amount }))
      : [
          ...budgetInput.equipment
            .map((item) => ({
              label: `${item.vendor}: ${item.quantity} unit(s)`,
              amount:
                Math.round(
                  (item.quantity * item.unitCost + item.freight + item.tax + Number.EPSILON) * 100,
                ) / 100,
              ...(item.purpose ? { purpose: item.purpose } : {}),
              ...(item.milestone ? { milestone: item.milestone } : {}),
            }))
            .filter((item) => item.amount > 0),
          ...budgetInput.institutional
            .filter((item) => item.amount > 0)
            .map((item) => ({
              label: item.category,
              amount: item.amount,
              ...(item.purpose ? { purpose: item.purpose } : {}),
              ...(item.milestone ? { milestone: item.milestone } : {}),
            })),
        ]
    : [];
  const auditFor = (proposalText: string) => {
    if (!proposalText) return null;
    return evaluateProposalRedTeam({
      proposalText,
      bom,
      ...(playbook.spaceBudget ? { spaceBudget: playbook.spaceBudget } : {}),
      availableEvidenceIds,
      // The facts this screen can see. The copilot audit adds the full Vault
      // text; here the notice quotes and the budget give the same check.
      sourceFacts: [
        ...(applicant ? [JSON.stringify(applicant)] : []),
        ...(bom.extractedPrompts ?? []).map((item) => item.evidenceQuote),
        ...(bom.rubricCriteria ?? []).map((item) => item.evidenceQuote),
        ...(bom.formatting.evidenceQuote ? [bom.formatting.evidenceQuote] : []),
        ...budgetLineItems.map((item) => `${item.label}: ${item.amount}`),
        ...(budgetCalculation?.valid
          ? [String(budgetCalculation.grantRequest), String(budgetCalculation.requiredMatch)]
          : []),
        ...(budgetInput?.awardCeiling != null ? [String(budgetInput.awardCeiling)] : []),
      ],
      budget: auditBudgetFor({
        budgetInput,
        budgetCalculation,
        lineItems: budgetLineItems,
      }),
    });
  };
  const audit = auditFor(auditProposalText);
  // Findings sent to the learning loop come from the writer's unedited draft.
  const writerAudit = auditFor(writerAuditText);
  const packageBlockers = packageGateBlockers({
    readiness,
    dossierState: dossier?.state ?? null,
    requirements: parsedBOM,
    audit,
    budgetRequired,
    budgetStatus,
    openPlaceholders,
    scaffoldSections,
    applicantApproved,
  });
  useEffect(() => {
    setApplicantApproved(false);
  }, [draftText, budgetInput]);
  const fixBlocker = (fix: GateFixTarget) => {
    if (fix === "budget") setView("budget");
    else if (fix === "audit") setView("audit");
    else if (fix === "interview" || fix === "documents") {
      setOpenDoc(null);
      setView("documents");
    } else setView("requirements");
  };
  const fixLabel = (fix: GateFixTarget) =>
    fix === "budget"
      ? "Open budget"
      : fix === "audit"
        ? "Open audit"
        : fix === "interview"
          ? "Answer questions"
          : fix === "eligibility"
            ? "Check eligibility"
            : fix === "profile"
              ? "Review profile"
              : fix === "documents"
                ? "Open documents"
                : "Open notice";
  const dossierLimitNotes = parsedBOM
    ? [
        ...new Set([
          ...(parsedBOM.readerLimits?.limitHits ?? []),
          ...readerLimitNotes(parsedBOM.coverage?.notes),
        ]),
      ]
    : [];
  const dossierPanel = parsedBOM ? (
    <section className="rounded-xl border border-border bg-background p-4 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">Funder dossier</h4>
        <span
          className={`text-xs font-semibold ${
            dossier?.state === "verified"
              ? "text-success"
              : dossier?.state === "blocked"
                ? "text-destructive"
                : "text-amber-700"
          }`}
        >
          {dossier?.state === "verified"
            ? "Verified"
            : dossier?.state === "blocked"
              ? "Blocked"
              : "Partial"}
        </span>
      </div>
      {dossier?.state === "verified" ? (
        <p className="text-xs text-muted-foreground">
          The notice gave a usable structure, limits and rules. Missing facts are asked in Stark&apos;s
          interview or stop the draft; AutoGrant does not fill them with guesses.
        </p>
      ) : (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-amber-800">Still missing</p>
          <ul className="list-disc pl-5 space-y-0.5">
            {(dossier?.missing ?? []).slice(0, 8).map((item) => (
              <li key={item} className="text-xs text-amber-800">
                {item}
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            Read or upload the full notice, or open the Funder portal, before drafting.
          </p>
        </div>
      )}
      {parsedBOM.openProposalAllowed && (
        <p className="text-xs text-muted-foreground">
          Open proposal: this notice permits your own format. AutoGrant uses its standard sections.
          The notice allows this.
        </p>
      )}
      {parsedBOM.rubricPublished === false ||
      (parsedBOM.rubricCriteria?.length ?? 0) === 0 ? (
        <p className="text-xs text-amber-800">
          The notice did not publish a scoring rubric. AutoGrant will not invent criteria or weights.
        </p>
      ) : null}
      {dossierLimitNotes.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold">Reader limits</p>
          <ul className="list-disc pl-5 space-y-0.5">
            {dossierLimitNotes.map((note) => (
              <li key={note} className="text-[11px] text-amber-800">
                {note}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  ) : null;
  const generateGatePanel = generateBlockers.length > 0 ? (
    <section
      role="alert"
      className="w-full rounded-xl border border-amber-600/40 bg-amber-50 p-4 space-y-2"
    >
      <h4 className="text-sm font-bold text-amber-900">Not ready yet</h4>
      <ul className="space-y-1.5">
        {generateBlockers.map((blocker) => (
          <li
            key={`${blocker.id}-${blocker.message}`}
            className="flex flex-col gap-2 text-xs text-amber-900 sm:flex-row sm:items-start sm:justify-between"
          >
            <span className="min-w-0 flex-1">{blocker.message}</span>
            <button
              type="button"
              onClick={() => fixBlocker(blocker.fix)}
              className="self-start rounded-lg border border-amber-700/40 px-2 py-1 text-[11px] font-semibold sm:shrink-0"
            >
              {fixLabel(blocker.fix)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
  const packageGatePanel = packageBlockers.length > 0 ? (
    <section
      role="alert"
      className="w-full rounded-xl border border-amber-600/40 bg-amber-50 p-4 space-y-2"
    >
      <h4 className="text-sm font-bold text-amber-900">Export is locked until these are fixed</h4>
      <ul className="space-y-1.5">
        {packageBlockers.map((blocker) => (
          <li
            key={`${blocker.id}-${blocker.message}`}
            className="flex flex-col gap-2 text-xs text-amber-900 sm:flex-row sm:items-start sm:justify-between"
          >
            <span className="min-w-0 flex-1">{blocker.message}</span>
            <button
              type="button"
              onClick={() => fixBlocker(blocker.fix)}
              className="self-start rounded-lg border border-amber-700/40 px-2 py-1 text-[11px] font-semibold sm:shrink-0"
            >
              {fixLabel(blocker.fix)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
  exportedSignal.current = draftSignal({
    documents: Object.keys(docs).length,
    text: auditProposalText,
    audit: writerAudit,
    draftId,
  });
  const canRecordSubmission = Boolean(appId) && applicationStatus === "submission_ready";
  const criticalFixes =
    audit?.reviewerReadiness.fixes.filter((fix) => fix.severity === "critical") ?? [];
  const lowDensityFixes =
    audit?.reviewerReadiness.fixes.filter((fix) => fix.code === "paragraphs_without_detail") ?? [];
  const reviewFixes =
    audit?.reviewerReadiness.fixes.filter(
      (fix) => fix.severity === "review" && fix.code !== "paragraphs_without_detail",
    ) ?? [];
  const moduleLabels: Record<string, string> = {
    structure: "Format, Prompts & Rubric",
    evidence: "Vault Evidence",
    writing: "Human Writing",
    budgetCeiling: "Budget & Narrative Consistency",
    matchConsistency: "Match Funding Consistency",
  };
  const fiveCStatus: Record<string, { label: string; className: string }> = {
    pass: { label: "Pass", className: "text-success" },
    review: { label: "Review", className: "text-amber-700" },
    fail: { label: "Fix", className: "text-destructive" },
  };
  const readinessFixesPanel = audit ? (
    <div className="rounded-xl border border-border bg-background p-5 space-y-4">
      <div>
        <h4 className="text-sm font-bold">Fixes before export</h4>
        {criticalFixes.length ? (
          <ul className="mt-2 space-y-2">
            {criticalFixes.map((fix) => (
              <li
                key={fix.id}
                className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-1"
              >
                <p className="text-xs font-semibold text-destructive">{fix.message}</p>
                {fix.excerpt && (
                  <p className="text-[11px] italic text-muted-foreground">“{fix.excerpt}”</p>
                )}
                <p className="text-[11px] text-muted-foreground">Fix: {fix.suggestion}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-success">No critical fixes found.</p>
        )}
      </div>
      {lowDensityFixes.length > 0 && (
        <div>
          <h5 className="text-sm font-bold">Low-density paragraphs</h5>
          <p className="text-xs text-muted-foreground">
            These paragraphs have no metric and no named partner.
          </p>
          <ul className="mt-2 space-y-2">
            {lowDensityFixes.map((fix) => (
              <li
                key={fix.id}
                className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-1"
              >
                <p className="text-xs font-semibold text-amber-900">{fix.message}</p>
                {fix.excerpt && (
                  <blockquote className="border-l-2 border-amber-500 pl-2 text-[11px] italic text-amber-950">
                    “{fix.excerpt}”
                  </blockquote>
                )}
                <p className="text-[11px] text-amber-900">Fix: {fix.suggestion}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {reviewFixes.length > 0 && (
        <div>
          <h5 className="text-sm font-bold">Review suggestions</h5>
          <ul className="mt-2 space-y-2">
            {reviewFixes.map((fix) => (
              <li key={fix.id} className="rounded-lg border border-border p-3 space-y-1">
                <p className="text-xs font-semibold">{fix.message}</p>
                {fix.excerpt && (
                  <p className="text-[11px] italic text-muted-foreground">“{fix.excerpt}”</p>
                )}
                <p className="text-[11px] text-muted-foreground">Fix: {fix.suggestion}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  ) : null;
  const studioStage =
    view === "overview" || view === "history" || view === "requirements"
      ? 0
      : view === "documents"
        ? 2
        : 3;
  const studioOfficialUrl =
    [grant.portalUrl, grant.officialUrl, grant.guidelinesUrl].find((url) =>
      /^https?:\/\//iu.test(url ?? ""),
    ) ?? "";
  const eligibilityPanel = (
    <EligibilityScreenPanel
      grant={grant}
      applicant={applicant}
      hasEinDocument={hasEinEvidence(availableEvidenceIds)}
    />
  );
  const rubricPanel = (
    <FunderRubricPanel
      read={parsedBOM !== null}
      criteria={parsedBOM?.rubricCriteria}
      extractionStatus={parsedBOM?.extractionStatus}
      periodMonths={parsedBOM?.periodOfPerformance?.months}
      outline={preflight?.outline?.sections}
      sourceUrl={parsedBOM?.guidelinesUrl ?? (guidelinesUrl.trim() || undefined)}
      summary={grant.summaryText}
      fromSavedRead={savedRead && Boolean(parsedBOM)}
      canRead={canReadNotice}
      onRead={() => void parseSolicitation()}
      readBusy={parseBusy}
      readError={parseError}
    />
  );
  const funderQuestions = narrativeFunderPrompts(parsedBOM?.extractedPrompts);
  const funderQuestionsPanel = parsedBOM ? (
    <section className="space-y-2 rounded-xl border border-primary/30 bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">What this funder asks</h4>
        <span className="text-[11px] text-muted-foreground">
          {funderQuestions.length
            ? `${funderQuestions.length} question${funderQuestions.length === 1 ? "" : "s"} from the notice`
            : savedRead
              ? "Saved read of the notice"
              : "Read from the notice"}
        </span>
      </div>
      {funderQuestions.length ? (
        <>
          <p className="text-xs text-muted-foreground">
            These are the funder&apos;s own written-response questions. Each one is answered in the
            document listed below. Open Grant Requirements to check every source quote.
          </p>
          <ol className="space-y-1.5">
            {funderQuestions.map((prompt, index) => {
              const limits = [
                prompt.maxWords === undefined ? "" : `${prompt.maxWords} words`,
                prompt.maxCharacters === undefined ? "" : `${prompt.maxCharacters} characters`,
                prompt.maxPages === undefined ? "" : `${prompt.maxPages} pages`,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <li key={`${prompt.index}-${prompt.question}`} className="flex gap-2 text-xs">
                  <span className="w-5 shrink-0 text-right text-muted-foreground">
                    {index + 1}.
                  </span>
                  <span className="flex-1">
                    <span className="font-medium">{prompt.question}</span>
                    {limits && (
                      <span className="block text-[11px] text-muted-foreground">
                        Limit: {limits}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          {parsedBOM.extractionStatus === "portal_only"
            ? "AutoGrant could not read a public notice. Open the funder's portal to see the exact questions."
            : "The notice lists no separate written questions. The required headings and limits are in the checklist on Grant Requirements."}
        </p>
      )}
      {parsedBOM.extractionStatus === "partial" && (
        <p className="text-[11px] text-amber-700">
          The read was partial. Check the funder&apos;s notice for more questions.
        </p>
      )}
    </section>
  ) : null;
  const noticePanel = noticeText ? (
    <section className="space-y-2 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">The notice AutoGrant read</h4>
        <span className="text-[11px] text-muted-foreground">
          {noticeText.length.toLocaleString()} characters · saved in your Vault
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        This is the funder&apos;s own text. AutoGrant added a short header. It copied every prompt,
        limit and criterion from this text.
      </p>
      <details>
        <summary className="cursor-pointer text-xs font-semibold text-primary">
          Read the notice text
        </summary>
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-3 text-[11px] leading-relaxed">
          {noticeText}
        </pre>
      </details>
    </section>
  ) : null;
  const draftedCount = requiredDocuments.filter((document) => docs[document.type]).length;
  const pendingRequired = requiredDocuments.filter((document) => !docs[document.type]);

  const nextStep = studioNextStep({
    parsedBOM: Boolean(parsedBOM),
    parseBusy: Boolean(parseBusy),
    readChecked: Boolean(readChecked),
    parseError: Boolean(parseError),
    canReadNotice: Boolean(canReadNotice),
    pendingRequired: pendingRequired.map((document) => document.noticeTitle ?? document.label),
    requiredCount: requiredDocuments.length,
    draftedCount,
  });
  const nextStepPanel = deadlinePassed ? (
    <div
      role="status"
      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
    >
      {deadlineMessage}
    </div>
  ) : !parsedBOM ? (
    <section
      role="status"
      className="flex flex-col items-start gap-3 rounded-xl border border-primary/30 bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">{nextStep.title}</p>
        <p className="text-xs text-muted-foreground">{nextStep.body}</p>
      </div>
      <button
        type="button"
        disabled={nextStep.actionDisabled}
        onClick={() => {
          setView("requirements");
          if (canReadNotice) void parseSolicitation();
        }}
        className="w-full rounded-lg border border-primary/50 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-40 sm:w-auto"
      >
        {nextStep.action}
      </button>
    </section>
  ) : pendingRequired.length > 0 ? (
    <section
      role="status"
      className="flex flex-col items-start gap-3 rounded-xl border border-primary/30 bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">{nextStep.title}</p>
        <p className="text-xs text-muted-foreground">{nextStep.body}</p>
      </div>
      <button
        type="button"
        disabled={busy || !requiredDocuments.length || deadlinePassed || parseBusy || !generateReady}
        onClick={() => void draftRequired()}
        className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40 sm:w-auto"
      >
        {busy ? "Drafting…" : nextStep.action}
      </button>
    </section>
  ) : (
    <section
      role="status"
      className="flex flex-col items-start gap-3 rounded-xl border border-primary/30 bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-semibold">{nextStep.title}</p>
        <p className="text-xs text-muted-foreground">{nextStep.body}</p>
        {packageGatePanel}
        <label className="flex items-start gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={applicantApproved}
            onChange={(event) => setApplicantApproved(event.target.checked)}
          />
          I reviewed every document and budget line, and I approve this draft for export.
        </label>
        <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={includeVaultEvidence}
            onChange={(event) => setIncludeVaultEvidence(event.target.checked)}
          />
          Include all Vault files in the ZIP (may include sensitive tax/financial records)
        </label>
      </div>
      <button
        type="button"
        disabled={packageBusy || busy}
        onClick={() => void exportPackage()}
        className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40 sm:w-auto"
      >
        {packageBusy ? "Preparing package…" : nextStep.action}
      </button>
    </section>
  );

  const documentsPacket = (
    <section className="rounded-xl border border-primary/30 bg-background">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
        <div>
          <h4 className="text-sm font-bold">Required documents</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {parsedBOM
              ? "The notice sets this list. You do not pick the documents."
              : "Read or upload the funder’s application instructions to see what it asks you to write."}
          </p>
        </div>
        <span className="text-xs text-muted-foreground">
          {draftedCount} of {requiredDocuments.length} drafted
        </span>
      </div>
      <div className="mt-4 border-t border-border px-4 py-3">
        <p className="text-xs font-semibold">AutoGrant writes these documents</p>
        <ul className="mt-1 divide-y divide-border">
          {requiredDocuments.map((document) => {
            const drafted = Boolean(docs[document.type]);
            const check = readiness.documents.find((item) => item.type === document.type);
            const blocking = check?.issues.filter((issue) => issue.severity === "blocking") ?? [];
            return (
              <li
                key={document.type}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{document.noticeTitle ?? document.label}</p>
                  <p
                    className={
                      drafted
                        ? blocking.length
                          ? "text-[11px] font-semibold text-amber-700"
                          : "text-[11px] font-semibold text-success"
                        : "text-[11px] text-muted-foreground"
                    }
                  >
                    {drafted
                      ? blocking.length
                        ? `${blocking.length} fix${blocking.length === 1 ? "" : "es"} needed`
                        : "Passes check"
                      : "Not drafted"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openDocument(document.type)}
                  className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
                >
                  Open {document.label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="border-t border-border px-4 py-3">
        <p className="text-xs font-semibold">Files you upload</p>
        {uploadRows.length > 0 ? (
          <ul className="mt-1 divide-y divide-border">
            {uploadRows.map((upload) => (
              <li
                key={upload.key}
                className="flex flex-wrap items-center justify-between gap-2 py-2 last:pb-0"
              >
                <p className="min-w-0 flex-1 text-xs font-medium">
                  {upload.name}
                  {!upload.mandatory && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      (requested, not required)
                    </span>
                  )}
                </p>
                <span
                  className={`text-[11px] font-semibold ${
                    upload.inVault ? "text-success" : "text-amber-700"
                  }`}
                >
                  {upload.inVault ? "In your Vault" : "Not in your Vault yet"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            This grant does not list any files for you to upload. Check the funder page to confirm.
          </p>
        )}
      </div>
      <div className="border-t border-border px-4 py-3">
        <p className="text-xs font-semibold">EIN</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
              needs.ein.status === "required"
                ? "bg-amber-500"
                : needs.ein.status === "not_required"
                  ? "bg-teal-600"
                  : "bg-slate-400"
            }`}
          />
          <p
            className={`text-sm font-bold ${
              needs.ein.status === "required"
                ? "text-amber-800"
                : needs.ein.status === "not_required"
                  ? "text-teal-800"
                  : "text-muted-foreground"
            }`}
          >
            {einLabel(needs.ein.status)}
          </p>
          <p className="text-xs leading-snug text-muted-foreground">{einExplanation(needs.ein)}</p>
        </div>
      </div>
    </section>
  );

  const preflightPanel = preflight ? (
    <section className="rounded-xl border border-amber-600/40 bg-background p-4 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">Before you draft</h4>
        <span className="text-[11px] text-muted-foreground">
          Private to you · never included in the document
        </span>
      </div>
      {preflight.outline && (
        <p className="text-[11px] text-muted-foreground">
          {preflight.outline.source === "notice-headings"
            ? "Outline: the notice's required headings"
            : preflight.outline.source === "notice-prompts"
              ? "Outline: the notice's own questions"
              : preflight.outline.source === "notice-criteria"
                ? "Outline: one section per criterion the funder scores"
                : preflight.outline.source === "open-proposal"
                  ? "Outline: open proposal (the notice permits your own format)"
                  : "Outline: waiting for a verified notice structure"}
          {" — "}
          {preflight.outline.sections.join(" · ")}
        </p>
      )}
      {preflight.warnings.length > 0 && (
        <ul className="space-y-1.5">
          {preflight.warnings.map((warning) => (
            <li key={warning.id} className="text-xs">
              <span
                className={
                  warning.severity === "blocker"
                    ? "font-semibold text-destructive"
                    : "font-semibold text-amber-800"
                }
              >
                {warning.title}:
              </span>{" "}
              <span className="text-muted-foreground">{warning.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">
        AutoGrant writes in your business&apos;s voice. It does not use bracketed placeholders.
        A missing fact stops the draft or appears as a question for you to answer with a real
        number, date or place. Check the funder&apos;s word limit first.
      </p>
    </section>
  ) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest/50 p-0 backdrop-blur-sm sm:p-2">
      <div className="relative flex h-[100dvh] w-full max-w-4xl flex-col overflow-hidden rounded-none border border-brass/30 bg-card shadow-2xl sm:h-full sm:rounded-2xl">
        <div className="ag-hero-glow flex shrink-0 justify-between items-start gap-4 border-b border-brass/30 bg-forest p-4 text-paper sm:p-5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brass-pale">
              Grant Proposal Studio
            </p>
            <h3 className="mt-0.5 text-lg font-headline font-bold text-paper">Proposal studio</h3>
            <p className="break-words text-xs text-paper/70">
              {grant.title} · {grant.funder}
            </p>
            {studioOfficialUrl && (
              <a
                href={studioOfficialUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-[11px] font-semibold text-brass-pale underline underline-offset-2 hover:text-brass"
              >
                Open the funder&apos;s official page
              </a>
            )}
          </div>
          <button
            aria-label="Close"
            onClick={() => {
              if (dirty && !window.confirm("Discard unsaved proposal edits?")) return;
              if (dirty) {
                trackLovableEvent("proposal_edits_discarded");
                trackEvent("proposal_edits_discarded", {
                  properties: draftSignal({
                    documents: Object.keys(docs).length,
                    text: draftBodies(),
                    editedSections: founderVoice.editedCount(),
                    audit: writerAudit,
                    draftId,
                  }),
                });
              }
              onClose();
            }}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/20 bg-white/10 text-paper transition hover:border-brass hover:bg-brass-soft hover:text-forest"
          >
            ✕
          </button>
        </div>
        <div className="shrink-0 space-y-2 px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
          <div
            role="group"
            aria-label="Main proposal steps"
            className="flex gap-1.5 overflow-x-auto pb-0.5"
          >
            {(
              [
                ["overview", "Grant summary"],
                ["requirements", "Grant Requirements"],
                ["documents", "Proposal documents"],
                ["budget", "Budget"],
                ["summary", "Executive summary (last)"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => setView(key)}
                className={`shrink-0 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-semibold ${view === key ? "border-forest bg-forest text-paper" : "border-forest/15 bg-white text-slate-600 hover:border-brass hover:bg-brass-soft hover:text-forest"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="More studio tools">
            {(
              [
                ["audit", "Audit & readiness"],
                ["submit", "Prepare to Submit"],
                ["history", "Funder History"],
                ...(grant.publicWinnerHistoryUrl ? [["winners", "Winner Research"] as const] : []),
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => setView(key)}
                className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${view === key ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {/* min-h-0 lets this pane shrink inside the max-height modal, so the
            Generate / Continue footer below it stays on screen and clickable. */}{" "}
        {/* min-h-0 lets this pane shrink inside the max-height modal, so the
            Generate / Continue footer below it stays on screen and clickable. */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
          {view === "overview" && (
            <>
              <GrantSummaryPanel grant={grant} />
              {rubricPanel}
            </>
          )}
          {view === "documents" && nextStepPanel}
          {view === "documents" && !openDoc && generateGatePanel}
          {view === "documents" && !openDoc && parsedBOM && (
            <>
              <StarkInterview
                track={starkTrack}
                factsText={proofFacts}
                criteria={interviewCriteria}
                prompts={parsedBOM.extractedPrompts}
                evidenceText={interviewEvidenceText}
                storageKey={grant.id}
                onSaveFact={saveReadinessFact}
                onDraft={() => void draftRequired()}
                draftBusy={busy}
                onAskHelp={() => setStarkOpen(true)}
              />
              {funderQuestionsPanel}
              {rubricPanel}
            </>
          )}
          {view === "documents" && !openDoc && draftError && (
            <p
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              {draftError}
            </p>
          )}
          {view === "documents" && documentsPacket}
          {view === "documents" && factQuestions.length > 0 && (
            <section className="space-y-2 rounded-xl border border-primary/40 bg-background p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-bold">Questions this draft still needs</h4>
                <span className="text-[11px] text-muted-foreground">
                  {factQuestions.length} fact{factQuestions.length === 1 ? "" : "s"} missing
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                AutoGrant left a bracket instead of a guess. Answer here; each answer is saved as a
                fact for this grant, and the next draft uses it.
              </p>
              {factQuestions.map((question) => (
                <label key={question.id} className="block space-y-1 text-xs">
                  <span className="font-semibold">{question.question}</span>
                  <input
                    aria-label={question.question}
                    value={factAnswers[question.id] ?? ""}
                    onChange={(event) =>
                      setFactAnswers((current) => ({
                        ...current,
                        [question.id]: event.target.value,
                      }))
                    }
                    maxLength={300}
                    placeholder={`Fact for ${question.placeholder}`}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  />
                </label>
              ))}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!Object.values(factAnswers).some((value) => value.trim())}
                  onClick={saveFactAnswers}
                  className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
                >
                  Save answers to facts
                </button>
              </div>
            </section>
          )}
          {view === "requirements" && (
            <>
              {eligibilityPanel}
              {dossierPanel}
              {rubricPanel}
              {noticePanel}
              <details className="rounded-xl border border-border bg-background px-4 py-3">
                <summary className="cursor-pointer text-xs font-semibold text-primary">
                  Local Census data for your answer
                </summary>
                <div className="mt-2">
                  <LocalNeedDataPanel
                    state={applicant?.state ?? ""}
                    county={applicant?.county ?? ""}
                    onSaveFact={saveReadinessFact}
                  />
                </div>
              </details>
            </>
          )}
          <div className={view === "budget" ? "" : "hidden"}>
            {budgetHydrated ? (
              <BudgetBuilder
                key={grant.id}
                awardCeiling={grant.awardCeiling ?? null}
                exactAward={
                  grant.awardFloor && grant.awardCeiling && grant.awardFloor === grant.awardCeiling
                    ? grant.awardCeiling
                    : null
                }
                initialInput={seedBudget.input}
                initialFromOtherGrant={seedBudget.reused}
                funderExclusions={playbook.constraints.unallowableCosts?.items ?? []}
                industry={applicant?.industry ?? null}
                applicationId={appId}
                grantRecord={{
                  id: grant.id,
                  title: grant.title,
                  funder: grant.funder,
                  amount: grant.amount,
                }}
                onApplicationId={(id) => setAppId((previous) => previous ?? id)}
                onAskMissingDetails={onAskMissingDetails}
                onChange={(input, calculation) => {
                  setBudgetInput(input);
                  setBudgetCalculation(calculation);
                }}
              />
            ) : (
              <p className="text-xs text-muted-foreground">Loading your saved budget…</p>
            )}
          </div>
          {view === "summary" && (
            <FinalSummaryPanel
              grant={grant}
              budget={
                budgetCalculation?.valid
                  ? {
                      total: budgetCalculation.totalProjectCost,
                      grantRequest: budgetCalculation.grantRequest,
                      match: budgetCalculation.requiredMatch,
                      lines: budgetLineItems,
                    }
                  : null
              }
              draft={toCleanText(draftText)}
              limit={summaryLimitFromNotice(parsedBOM)}
              legalBlockedReason={
                requiredDocuments.some((document) => document.type === "executive_summary")
                  ? ""
                  : missingNoticeMessage
              }
              onOpenBudget={() => setView("budget")}
              onOpenDocuments={() => setView("documents")}
              onSummarySaved={onSaved}
            />
          )}
          {view === "requirements" ? (
            <div className="space-y-5">
              <section className="space-y-3">
                <h4 className="font-bold text-sm">Read the notice</h4>
                <p className="text-xs text-muted-foreground">
                  AutoGrant reads the whole notice. That means every page of the official page or
                  PDF, and up to 25 linked guideline documents. It reads every letter. It looks for
                  prompts, headings, limits and criteria. It finds fonts and file types. It lists
                  the files to attach, the IDs you need and the cost-share rules. This scan runs
                  alone, so it does not need the AI. The best parts also go to the AI. You can
                  upload the notice or paste any amount of text. AutoGrant keeps an item only when
                  it finds an exact quote. Check each item in the official instructions.
                </p>
                <label className="block space-y-1 text-xs">
                  <span>Upload the grant notice (PDF, DOCX, TXT or photo)</span>
                  <input
                    aria-label="Upload the grant notice"
                    type="file"
                    accept=".pdf,.docx,.txt,.md,.jpg,.jpeg,.png"
                    disabled={parseBusy}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void parseSolicitation(file);
                    }}
                    className="w-full rounded-xl border border-border bg-background p-2 text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-1 file:text-primary-foreground"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span>Link to the official guidelines or notice</span>
                  <input
                    aria-label="Official guidelines URL"
                    type="url"
                    value={guidelinesUrl}
                    onChange={(event) => setGuidelinesUrl(event.target.value)}
                    maxLength={2048}
                    placeholder="https://funder.gov/current-guidelines"
                    className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                  />
                </label>
                <textarea
                  aria-label="Grant solicitation text"
                  value={solicitationText}
                  onChange={(event) => setSolicitationText(event.target.value)}
                  rows={9}
                  maxLength={2_000_000}
                  placeholder="Optional: paste the official notice text here. Any length is fine."
                  className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {solicitationText.length.toLocaleString()} characters
                  </span>
                  <button
                    type="button"
                    disabled={
                      parseBusy || (solicitationText.trim().length < 100 && !guidelinesUrl.trim())
                    }
                    onClick={() => void parseSolicitation()}
                    className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-40"
                  >
                    {parseBusy
                      ? "Reading…"
                      : parsedBOM
                        ? "Read the notice again"
                        : "Fetch and extract"}
                  </button>
                </div>
                {parseError && (
                  <p role="alert" className="text-xs text-destructive">
                    {parseError}
                  </p>
                )}
              </section>
              {parsedBOM?.coverage && (
                <section className="space-y-2 rounded-xl border border-border bg-background p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="font-bold text-sm">Document coverage</h4>
                    <span
                      className={`text-xs font-semibold ${parsedBOM.coverage.fullyRead ? "text-success" : "text-amber-700"}`}
                    >
                      {parsedBOM.coverage.fullyRead ? "Read in full" : "Partial read — see notes"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {parsedBOM.coverage.characters.toLocaleString()} characters · read{" "}
                    {parsedBOM.coverage.documents}
                    {(parsedBOM.sourceDocuments?.length ?? 0) > parsedBOM.coverage.documents
                      ? ` of ${parsedBOM.sourceDocuments?.length}`
                      : ""}{" "}
                    document{parsedBOM.coverage.documents === 1 ? "" : "s"} ·{" "}
                    {parsedBOM.coverage.sections} sections · AI reviewed{" "}
                    {parsedBOM.coverage.aiChunks} of {parsedBOM.coverage.chunks} sections
                    {parsedBOM.coverage.truncatedCharacters > 0
                      ? ` · ${parsedBOM.coverage.truncatedCharacters.toLocaleString()} characters past the reading cap`
                      : ""}
                  </p>
                  {parsedBOM.sourceDocuments?.map((document) => (
                    <p
                      key={`${document.label}-${document.characters}`}
                      className="text-xs text-muted-foreground"
                    >
                      {document.url ? (
                        <a
                          className="text-primary underline"
                          href={document.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {document.label}
                        </a>
                      ) : (
                        document.label
                      )}{" "}
                      · {document.kind.toUpperCase()} · {document.characters.toLocaleString()}{" "}
                      characters
                    </p>
                  ))}
                  {parsedBOM.coverage.notes.map((note) => (
                    <p key={note} className="text-xs text-amber-700">
                      {note}
                    </p>
                  ))}
                </section>
              )}
              {playbook.rules.length > 0 && (
                <section className="space-y-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h4 className="font-bold text-sm">Administrative requirements</h4>
                    <span className="text-xs text-muted-foreground">
                      This grant&apos;s playbook
                    </span>
                  </div>
                  {ADMIN_CATEGORIES.map((category) => {
                    const items = playbook.rules.filter((item) => item.category === category);
                    if (!items.length) return null;
                    return (
                      <div key={category} className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {ADMIN_CATEGORY_LABELS[category]}
                        </p>
                        {items.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-border bg-background p-3"
                          >
                            <p className="text-xs font-semibold">{item.label}</p>
                            <p className="mt-1 text-xs">{item.requirement}</p>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              Source: “{item.evidenceQuote}”
                            </p>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </section>
              )}
              <section className="space-y-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <h4 className="font-bold text-sm">Requirement checklist</h4>
                  <span className="text-xs text-muted-foreground">
                    Submission format: {bom.formatting.submissionMedium.replaceAll("_", " ")}
                  </span>
                </div>
                {parsedBOM && (
                  <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                    <p className="text-xs font-semibold">
                      Guidelines extraction: {parsedBOM.extractionStatus ?? "partial"}
                    </p>
                    {parsedBOM.guidelinesUrl && (
                      <a
                        className="text-xs text-primary underline"
                        href={parsedBOM.guidelinesUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open extracted source
                      </a>
                    )}
                    {parsedBOM.extractionNotes?.map((note) => (
                      <p key={note} className="text-xs text-amber-700">
                        {note}
                      </p>
                    ))}
                    {(parsedBOM.extractedPrompts?.length ?? 0) > 0 ? (
                      parsedBOM.extractedPrompts?.map((item, index) => (
                        <article
                          key={`${index}-${item.question}`}
                          className="border-t border-border pt-2"
                        >
                          <p className="text-xs font-semibold">
                            Prompt {index + 1}: {item.question}
                          </p>
                          {item.userProvided && (
                            <p className="text-xs text-amber-700">
                              Added from the funder portal. Confirm the wording and limits in the
                              form.
                            </p>
                          )}
                          {(item.maxWords || item.maxCharacters || item.maxPages) && (
                            <p className="text-xs text-muted-foreground">
                              Limits: {item.maxWords ? `${item.maxWords} words` : ""}
                              {(item.maxWords && (item.maxCharacters || item.maxPages)) ||
                              (item.maxCharacters && item.maxPages)
                                ? " · "
                                : ""}
                              {item.maxCharacters
                                ? `${item.maxCharacters} characters${
                                    playbook.constraints.characterCountMode === "excluding_spaces"
                                      ? " (spaces not counted)"
                                      : playbook.constraints.characterCountMode === "including_spaces"
                                        ? " (counts spaces)"
                                        : ""
                                  }`
                                : ""}
                              {item.maxCharacters && item.maxPages ? " · " : ""}
                              {item.maxPages ? `${item.maxPages} pages` : ""}
                            </p>
                          )}
                          {(() => {
                            const matched = playbook.questions.find(
                              (entry) => entry.question === item.question.trim(),
                            )?.matchedCriteria;
                            return matched?.length ? (
                              <p className="text-xs text-muted-foreground">
                                Reviewer scores:{" "}
                                {matched
                                  .map(
                                    (criterion) =>
                                      `${criterion.criterion}${criterion.weightPercent !== undefined ? ` (${criterion.weightPercent}%)` : ""}`,
                                  )
                                  .join("; ")}
                              </p>
                            ) : null;
                          })()}
                          <p className="text-xs text-muted-foreground">
                            Verified source quote: “{item.evidenceQuote}”
                          </p>
                          {item.sourceUrl && (
                            <a
                              className="text-xs text-primary underline"
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open prompt source
                            </a>
                          )}
                        </article>
                      ))
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No exact prompt was found in the notice.
                      </p>
                    )}
                    {(parsedBOM.rubricCriteria?.length ?? 0) > 0 ? (
                      parsedBOM.rubricCriteria?.map((item, index) => (
                        <article
                          key={`${index}-${item.criterion}`}
                          className="border-t border-border pt-2"
                        >
                          <p className="text-xs font-semibold">
                            {item.criterion}
                            {item.weightPercent === undefined ? "" : ` · ${item.weightPercent}%`}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Verified source quote: “{item.evidenceQuote}”
                          </p>
                          {item.sourceUrl && (
                            <a
                              className="text-xs text-primary underline"
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open criterion source
                            </a>
                          )}
                        </article>
                      ))
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No exact scoring criterion or weight was verified.
                      </p>
                    )}
                    {parsedBOM.extractionStatus !== "full" && (
                      <p role="alert" className="text-xs text-amber-700">
                        Check the exact prompts and rubric weights in the funder&apos;s own
                        guidelines before you submit. AutoGrant will not make up missing rules.
                      </p>
                    )}
                  </div>
                )}
                {playbook.constraints.unallowableCosts && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-1">
                    <p className="text-xs font-semibold">What the money cannot pay for</p>
                    <ul className="list-disc pl-4 text-xs">
                      {playbook.constraints.unallowableCosts.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-muted-foreground">
                      Source: “{playbook.constraints.unallowableCosts.evidenceQuote}”
                    </p>
                  </div>
                )}
                {playbook.constraints.fileNaming && (
                  <p className="text-xs">
                    <span className="font-semibold">File naming:</span>{" "}
                    {playbook.constraints.fileNaming.rule}{" "}
                    {playbook.constraints.fileNaming.allowed}
                  </p>
                )}
                <PortalQuestionsPaste
                  grantId={grant.id}
                  title={grant.title}
                  portalUrl={grant.portalUrl ?? grant.officialUrl}
                  onImported={() => {
                    void loadRequirements({ data: { grantId: grant.id } })
                      .then((saved) => {
                        if (saved) setParsedBOM(saved);
                      })
                      .catch(() => undefined);
                  }}
                />
                {bom.formatting.pageLimit && (
                  <p className="text-xs">Page limit: {bom.formatting.pageLimit}</p>
                )}
                {bom.formatting.wordCountLimit && (
                  <p className="text-xs">Word limit: {bom.formatting.wordCountLimit}</p>
                )}
                {(bom.formatting.fontFamilyRequired || bom.formatting.fontSizePoints) && (
                  <p className="text-xs">
                    Required font: {bom.formatting.fontFamilyRequired || "Any"}
                    {bom.formatting.fontSizePoints ? ` at ${bom.formatting.fontSizePoints} pt` : ""}
                  </p>
                )}
                {bom.aiDraftableDocuments.map((item) => (
                  <div key={item.documentType}>
                    <p className="text-xs">
                      {REQUIREMENT_DOCUMENT_LABELS[item.documentType]} file format:{" "}
                      {item.fileFormats?.join(", ") || "Not stated"}
                    </p>
                    {item.fileFormats?.some(
                      (format) =>
                        !GENERATED_NARRATIVE_FORMATS.has(format.toLowerCase().replace(/^\./u, "")),
                    ) && (
                      <p role="alert" className="text-xs text-amber-700">
                        AutoGrant exports PDF, DOCX, and TXT narratives only. Create the required
                        format in the funder’s official system or with an approved tool.
                      </p>
                    )}
                  </div>
                ))}
                {playbook.uploads.length ? (
                  playbook.uploads.map((upload, index) => {
                    const available = uploadRows.find((row) => row.name === upload.name)?.inVault ?? false;
                    return (
                      <div
                        key={`${upload.name}-${index}`}
                        className="p-3 rounded-lg border border-border bg-background"
                      >
                        <p className="text-sm font-semibold">
                          <span className={available ? "text-success" : "text-amber-600"}>
                            {available ? "✓" : "!"}
                          </span>{" "}
                          {upload.name} {upload.mandatory ? "(mandatory)" : "(requested)"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {upload.leadTime === "long_lead" ? "Long lead: " : ""}
                          {upload.leadTimeNote} Safe file name: {upload.safeFileName}
                        </p>
                        {upload.evidenceQuote && (
                          <p className="text-xs text-muted-foreground mt-1">
                            Verified source quote: “{upload.evidenceQuote}”
                          </p>
                        )}
                        <p className="text-xs mt-1">
                          {available
                            ? "Matching Vault file found; confirm the file is the requested evidence."
                            : "Not found in your Vault; upload or confirm the required evidence."}
                        </p>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {parsedBOM
                      ? "This grant's playbook names no upload files. Check the original notice."
                      : "Paste the solicitation above to extract required forms, attachments, and evidence."}
                  </p>
                )}
                <div className="space-y-2">
                  {bom.aiDraftableDocuments.map((item) => {
                    const documentType = item.documentType;
                    return (
                      <div
                        key={`${documentType}-${item.documentTitle ?? ""}-${item.requiredHeadings.join("|")}`}
                        className="p-3 rounded-lg border border-border bg-background"
                      >
                        <div className="flex flex-wrap justify-between gap-2">
                          <p className="text-sm font-semibold">
                            {item.documentTitle ?? documentType.replaceAll("_", " ")}
                          </p>
                          {(isDocumentType(documentType) ||
                            documentType === "project_narrative" ||
                            documentType === "short_answers" ||
                            documentType === "budget_justification") && (
                            <button
                              type="button"
                              onClick={() => chooseRequirementDocument(documentType)}
                              className="text-xs text-primary underline"
                            >
                              Draft this document
                            </button>
                          )}
                        </div>
                        {item.requiredHeadings.length > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Required headings: {item.requiredHeadings.join(" · ")}
                          </p>
                        )}
                        {item.requiredHeadings.some(
                          (heading) =>
                            item.wordLimitsPerSection?.[heading] !== undefined ||
                            item.pageLimitsPerSection?.[heading] !== undefined,
                        ) && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Section limits:{" "}
                            {item.requiredHeadings
                              .map((heading) => {
                                const limit = [
                                  item.wordLimitsPerSection?.[heading] === undefined
                                    ? ""
                                    : `${item.wordLimitsPerSection[heading]} words`,
                                  item.pageLimitsPerSection?.[heading] === undefined
                                    ? ""
                                    : `${item.pageLimitsPerSection[heading]} pages`,
                                ]
                                  .filter(Boolean)
                                  .join(", ");
                                return limit ? `${heading} (${limit})` : "";
                              })
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
                {parsedBOM && (
                  <p className="text-[11px] text-amber-700">
                    AI can miss a rule. It is not a final compliance check. Check each rule in the
                    current notice. Also check each deadline.
                  </p>
                )}
                {!parsedBOM && (
                  <p role="alert" className="text-[11px] text-amber-700">
                    No funder prompts or rubric have been checked yet. A draft is only a starting
                    point. Check the exact prompts and weights in the funder&apos;s own guidelines
                    before you submit.
                  </p>
                )}
              </section>
            </div>
          ) : view === "submit" ? (
            <section className="space-y-4">
              <div className="rounded-xl border border-primary/30 bg-background p-5 space-y-3">
                <h4 className="font-bold text-sm">Submission handoff</h4>
                <p className="text-xs text-muted-foreground">
                  AutoGrant gets your draft ready. You fill in the funder&apos;s portal and click
                  Submit. You stay in control of your account, signatures, fees and final sign-off.
                </p>
              </div>
              <div
                className={`rounded-xl border bg-background p-4 space-y-2 ${readiness.ready ? "border-success/40" : "border-amber-600/40"}`}
              >
                <p className="text-sm font-bold">
                  {readiness.ready
                    ? "Standards check passed"
                    : `${readiness.blocking.length} item${readiness.blocking.length === 1 ? "" : "s"} block the package`}
                </p>
                {readiness.blocking.slice(0, 6).map((item) => (
                  <p key={item} className="text-xs text-amber-700">
                    • {item}
                  </p>
                ))}
                {readiness.ready && (
                  <p className="text-xs text-muted-foreground">
                    All required documents are drafted and fit the notice limits. Check the portal's
                    own fields, signatures and fees.
                  </p>
                )}
              </div>
              {packageGatePanel}
              <label className="flex items-start gap-2 rounded-xl border border-border bg-background p-4 text-xs">
                <input
                  type="checkbox"
                  checked={applicantApproved}
                  onChange={(event) => setApplicantApproved(event.target.checked)}
                />
                <span>
                  I reviewed every document and budget line, and I approve this draft for export.
                </span>
              </label>
              <SubmissionTasksPanel
                grantId={grant.id}
                title={grant.title}
                deadline={grant.closeDate ?? null}
                documents={noticeTaskDocuments}
                evidence={(parsedBOM?.userRequiredEvidence ?? []).map((item) => ({
                  name: item.name,
                  mandatory: item.isMandatory,
                }))}
                wordLimits={noticeWordLimits}
                pageLimits={noticePageLimits}
                budgetRequired={budgetRequired}
                noticeText={solicitationText || noticeText || ""}
                costShare={playbook.constraints.costShare?.required ?? grant.costSharingRequired === true}
                portalUrl={grant.portalUrl ?? grant.officialUrl}
                prebuiltTasks={playbook.steps}
              />
              <ol className="space-y-3">
                {[
                  [
                    "Review the official notice",
                    "Verify the deadline, eligibility, required forms, page limits, file formats, and cost-share terms.",
                  ],
                  [
                    "Finish every draft",
                    "Generate and edit the required documents, complete the budget, and resolve critical Audit findings.",
                  ],
                  [
                    "Export or copy the package",
                    "Use the Proposal documents tab to download PDFs or the complete application ZIP, then recheck file names.",
                  ],
                  [
                    "Open the official portal",
                    grant.officialUrl
                      ? "Create or sign in to the funder account, upload the package, complete portal fields, and review the final screen."
                      : "Open the official funder site or Grants.gov opportunity, locate the application workspace, and follow the current instructions.",
                  ],
                  [
                    "Submit and save proof",
                    "Only you should click Submit. Save the confirmation number and receipt, then mark the application submitted in the tracker.",
                  ],
                ].map(([title, detail], index) => (
                  <li
                    key={title}
                    className="flex gap-3 rounded-xl border border-border bg-background p-4"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      {index + 1}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
              {grant.officialUrl ? (
                <a
                  href={grant.officialUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-full rounded-lg bg-primary px-4 py-3 text-center text-sm font-bold text-primary-foreground"
                >
                  Go to the official portal to submit
                </a>
              ) : (
                <p className="text-xs text-amber-700">
                  No official application URL was supplied for this draft. Confirm the source on the
                  grant listing before proceeding.
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">
                AutoGrant does not send your application. It does not sign for you or confirm a
                portal submission. You are the one who clicks Submit.
              </p>
              <section className="space-y-2 rounded-xl border border-brass/35 bg-brass-soft/50 p-4">
                <h4 className="text-sm font-bold text-forest">Record the portal confirmation</h4>
                <p className="text-xs text-slate-600">
                  File on the funder&apos;s portal first. Then save the reference number here. The
                  tracker will show Submitted.
                </p>
                {submissionSaved ? (
                  <p
                    role="status"
                    className="rounded-lg border border-sage/30 bg-sage-soft px-3 py-2 text-xs font-semibold text-forest"
                  >
                    Submission recorded. The tracker now shows Submitted.
                  </p>
                ) : null}
                {applicationStatus === "submitted" ? (
                  <p className="rounded-lg border border-sage/30 bg-sage-soft px-3 py-2 text-xs font-semibold text-forest">
                    You already marked this submitted.
                    {applicationConfirmation ? ` Reference: ${applicationConfirmation}` : ""}
                  </p>
                ) : null}
                {!canRecordSubmission && !submissionSaved && applicationStatus !== "submitted" ? (
                  <p className="text-xs text-muted-foreground">
                    {!appId
                      ? "Save your application first. Then mark it submission-ready in the tracker."
                      : applicationStatus === "submission_ready"
                        ? ""
                        : "Mark this application submission-ready in the tracker first. Then record the confirmation here."}
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={!canRecordSubmission || submissionBusy || submissionSaved}
                  onClick={() => {
                    setSubmissionError("");
                    setShowSubmissionDialog(true);
                  }}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-forest px-4 py-2 text-xs font-bold text-paper transition hover:bg-forest-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Record submission confirmation
                </button>
              </section>
            </section>
          ) : view === "history" ? (
            <FunderHistoryPanel grant={grant} />
          ) : view === "winners" ? (
            <section className="space-y-4">
              <div>
                <h4 className="font-bold text-sm">Public winner research</h4>
                <p className="text-xs text-muted-foreground mt-1">
                  These public stories show what the funder chose to publish. They do not say why a
                  winner was picked. AutoGrant uses them for layout ideas only. They are not a
                  formula for success.
                </p>
                <a
                  className="mt-2 inline-block text-xs text-primary underline"
                  href={grant.publicWinnerHistoryUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the funder’s winner archive
                </a>
              </div>
              {publicProgramGuidance.map((guidance) => (
                <article
                  key={guidance.sourceUrl}
                  className="p-4 rounded-xl border border-primary/30 bg-background space-y-2"
                >
                  <h5 className="text-sm font-semibold">Published application guidance</h5>
                  {guidance.publishedGuidance.map((item) => (
                    <p key={item} className="text-xs">
                      {item}
                    </p>
                  ))}
                  <p className="text-xs text-amber-700">{guidance.interpretationLimit}</p>
                  <a
                    className="text-xs text-primary underline"
                    href={guidance.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read original guidance · {guidance.sourceName}
                  </a>
                </article>
              ))}
              {winnerResearch.length ? (
                winnerResearch.map((caseStudy) => (
                  <article
                    key={caseStudy.sourceUrl}
                    className="p-4 rounded-xl border border-border bg-background space-y-2"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <h5 className="text-sm font-semibold">{caseStudy.winner}</h5>
                      <span className="text-xs text-muted-foreground">
                        {caseStudy.awardDate} · {caseStudy.awardAmount}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{caseStudy.sourceName}</p>
                    <ul className="list-disc pl-5 space-y-1">
                      {caseStudy.publishedFacts.map((fact) => (
                        <li key={fact} className="text-xs">
                          {fact}
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-amber-700">{caseStudy.interpretationLimit}</p>
                    <a
                      className="text-xs text-primary underline"
                      href={caseStudy.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Read original winner interview
                    </a>
                  </article>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">
                  No case studies have been verified for this program yet. The archive is linked
                  above; no winner insights will be invented.
                </p>
              )}
            </section>
          ) : view === "audit" ? (
            <div className="space-y-3">
              {preflightPanel}
              {packageGatePanel}
              {audit ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-5 bg-background border border-border rounded-xl">
                      <p className="text-xs font-bold uppercase text-muted-foreground">
                        Funder rubric score
                      </p>
                      {typeof audit.funderRubric?.weightedScore === "number" ? (
                        <>
                          <p className="text-4xl font-display font-bold text-primary">
                            {audit.funderRubric.weightedScore}
                            <span className="text-lg text-muted-foreground">/{audit.maxScore}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Across the {audit.funderRubric.publishedWeight}% of the score the funder
                            published. The full criterion table is below.
                          </p>
                        </>
                      ) : audit.funderRubric ? (
                        <p className="mt-2 text-sm text-muted-foreground">
                          The notice published criteria but no weights. The full criterion table is
                          below.
                        </p>
                      ) : (
                        <p className="mt-2 text-sm text-muted-foreground">
                          No published rubric was verified. Confirm it in the official guidelines.
                        </p>
                      )}
                    </div>
                    <div className="p-5 bg-background border border-border rounded-xl">
                      <p className="text-xs font-bold uppercase text-muted-foreground">
                        Reviewer Readiness Score
                      </p>
                      <p className="text-4xl font-display font-bold text-primary">
                        {audit.reviewerReadiness.score}
                        <span className="text-lg text-muted-foreground">/{audit.maxScore}</span>
                      </p>
                      <p className="text-xs font-semibold">{audit.reviewerReadiness.label}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {audit.reviewerReadiness.criticalCount} critical{" "}
                        {audit.reviewerReadiness.criticalCount === 1 ? "fix" : "fixes"} block export.{" "}
                        {audit.reviewerReadiness.reviewCount}{" "}
                        {audit.reviewerReadiness.reviewCount === 1 ? "suggestion" : "suggestions"} to
                        review.
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        AutoGrant checks rules, money, word limits and clear writing. It does not
                        replace a human reviewer.
                      </p>
                    </div>
                  </div>
                  {readinessFixesPanel}
                  <div>
                    <h4 className="text-sm font-bold">AutoGrant readiness modules</h4>
                    <p className="text-xs text-muted-foreground">
                      Secondary check. These modules do not replace the funder's rubric.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {audit.modules.map((module) => (
                      <div
                        key={module.id}
                        className="p-4 bg-background border border-border rounded-xl space-y-2"
                      >
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold">
                            {moduleLabels[module.id] ?? module.id}
                          </span>
                          <span className="text-muted-foreground">
                            {module.score}/{module.weight}
                          </span>
                        </div>
                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{
                              width: `${module.weight ? (module.score / module.weight) * 100 : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  {audit.funderRubric ? (
                    <div className="p-5 bg-background border border-border rounded-xl space-y-3">
                      <div className="flex flex-wrap justify-between gap-2 items-baseline">
                        <h4 className="text-sm font-bold">The funder's own rubric</h4>
                        {audit.funderRubric.weightedScore !== null ? (
                          <span className="text-xs text-muted-foreground">
                            Weighted score: {audit.funderRubric.weightedScore}/100 across the{" "}
                            {audit.funderRubric.publishedWeight}% the funder published
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            The notice published criteria but no weights
                          </span>
                        )}
                      </div>
                      {(() => {
                        const weak = [...audit.funderRubric.criteria]
                          .filter((criterion) => criterion.score < 60)
                          .sort((a, b) => a.score - b.score)
                          .slice(0, 3);
                        if (!weak.length) return null;
                        return (
                          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                            <span className="font-semibold">Weak criteria: </span>
                            {weak
                              .map((criterion) => `${criterion.criterion} (${criterion.score}/100)`)
                              .join(", ")}
                            . These lose the most points.
                          </p>
                        );
                      })()}
                      {(() => {
                        const buried = audit.funderRubric.criteria
                          .filter(
                            (criterion) => criterion.sectionTitle && !criterion.opensWithEvidence,
                          )
                          .map((criterion) => criterion.sectionTitle as string);
                        const titles = [...new Set(buried)];
                        if (!titles.length) return null;
                        return (
                          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                            <span className="font-semibold">The answer comes late: </span>
                            {titles.map((title) => `“${title}”`).join(", ")}. Start each one with
                            the criterion and a number, so a reviewer finds it in the first minute.
                          </p>
                        );
                      })()}
                      <ul className="space-y-2">
                        {audit.funderRubric.criteria.map((criterion) => (
                          <li key={criterion.criterion} className="space-y-1">
                            <div className="flex justify-between gap-3 text-xs">
                              <span className="font-semibold">
                                {criterion.criterion}
                                {criterion.weightPercent === undefined
                                  ? ""
                                  : ` · ${criterion.weightPercent}%`}
                              </span>
                              <span className="text-muted-foreground">{criterion.score}/100</span>
                            </div>
                            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary rounded-full"
                                style={{ width: `${criterion.score}%` }}
                              />
                            </div>
                            <p className="text-xs text-muted-foreground">{criterion.note}</p>
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted-foreground">
                        This score uses only the funder&apos;s own words. The check counts rubric
                        terms, numbers and the section that answers each point. It can miss an
                        answer a reviewer would accept.
                      </p>
                    </div>
                  ) : (
                    <div className="p-5 bg-background border border-border rounded-xl">
                      <h4 className="text-sm font-bold mb-1">The funder's own rubric</h4>
                      <p className="text-xs text-muted-foreground">
                        AutoGrant found no published criteria for this program. It cannot score any
                        point. Check the rubric in the funder&apos;s own guidelines.
                      </p>
                    </div>
                  )}
                  <div className="p-5 bg-background border border-border rounded-xl space-y-3">
                    <div>
                      <h4 className="text-sm font-bold">5 Cs rapid review</h4>
                      <p className="text-xs text-muted-foreground">
                        Compliance, completeness, coherence, consistency, and correctness. This is a
                        reviewer checklist, not a funder score.
                      </p>
                    </div>
                    {!audit.funderRubric && (
                      <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        No published rubric was found. The funder-specific check is unavailable, so
                        this grant has no score yet. Check the rubric in the official guidelines
                        before you submit.
                      </p>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {audit.fiveCs.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-border p-3 space-y-1"
                        >
                          <div className="flex justify-between gap-2 text-xs">
                            <span className="font-semibold">{item.label}</span>
                            <span className={fiveCStatus[item.status]?.className ?? ""}>
                              {fiveCStatus[item.status]?.label ?? item.status}
                            </span>
                          </div>
                          {item.findings.length ? (
                            <ul className="space-y-1">
                              {item.findings.slice(0, 4).map((finding, index) => (
                                <li
                                  key={`${finding.code}-${index}`}
                                  className="text-[11px] text-muted-foreground"
                                >
                                  • {finding.message}
                                </li>
                              ))}
                              {item.findings.length > 4 ? (
                                <li className="text-[11px] text-muted-foreground">
                                  • +{item.findings.length - 4} more
                                </li>
                              ) : null}
                            </ul>
                          ) : (
                            <p className="text-[11px] text-success">
                              No issue found by this check.
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyState
                  icon={ClipboardCheck}
                  title="No draft to audit yet"
                  description="Draft or edit a section to run the audit. The audit checks the funder's rubric, the five Cs and your own facts."
                  action={
                    <button
                      type="button"
                      onClick={() => setView("documents")}
                      className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                    >
                      Open proposal documents
                    </button>
                  }
                  className="mx-auto max-w-xl"
                />
              )}
            </div>
          ) : view === "documents" && openDoc && busy ? (
            <div className="h-60 flex items-center justify-center gap-2 text-sm text-primary">
              <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Writing your {documentSpecs[type].label} in your voice…
            </div>
          ) : view === "documents" && openDoc && current ? (
            <>
              <p className="text-xs text-muted-foreground">
                Saved to Vault as{" "}
                <span className="text-foreground font-medium">{current.fileName}</span>
              </p>
              {current.sections.map((s, i) => {
                const { maxWords: max, maxCharacters, maxPages } = sectionLimitsFor(s.title);
                const wc = wordCount(s.body);
                const chars = s.body.trim().length;
                const over =
                  (max !== undefined && wc > max) ||
                  (maxCharacters !== undefined && chars > maxCharacters);
                return (
                  <details
                    key={s.title}
                    open
                    className={`bg-background border rounded-xl ${over ? "border-destructive" : "border-border"}`}
                  >
                    <summary className="cursor-pointer px-4 py-3 text-sm font-semibold flex justify-between gap-3">
                      <span>
                        {i + 1}. {s.title}
                      </span>
                      <span
                        className={`shrink-0 text-xs ${over ? "font-semibold text-destructive" : "text-muted-foreground"}`}
                      >
                        {wc}
                        {max !== undefined ? ` / ${max}` : ""} words · {chars}
                        {maxCharacters !== undefined ? ` / ${maxCharacters}` : ""} chars
                        {maxPages !== undefined
                          ? ` · limit: ${maxPages} ${maxPages === 1 ? "page" : "pages"}`
                          : ""}
                      </span>
                    </summary>
                    {over && (
                      <p
                        role="alert"
                        className="border-t border-border px-4 py-2 text-[11px] font-semibold text-destructive"
                      >
                        Over the funder's limit. Shorten this section before you copy or export.
                      </p>
                    )}
                    <div className="flex justify-end border-t border-border px-4 pt-2">
                      <button
                        type="button"
                        onClick={() => void copySection(s)}
                        disabled={over}
                        className="text-xs text-primary underline disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Copy section
                      </button>
                    </div>
                    <textarea
                      value={s.body}
                      onChange={(e) => updateBody(i, e.target.value)}
                      className="w-full min-h-40 bg-transparent border-t border-border p-4 text-sm leading-relaxed focus:outline-none"
                    />
                  </details>
                );
              })}
              <PortalAnswers
                sections={current.sections}
                limits={currentLimits}
                prompts={currentRequired?.prompts ?? {}}
                characterCountMode={playbook.constraints.characterCountMode}
                onChange={updateBody}
              />
            </>
          ) : view === "documents" && openDoc ? (
            <>
              {parsedBOM && (
                <StarkInterview
                  track={starkTrack}
                  factsText={proofFacts}
                  criteria={interviewCriteria}
                  prompts={parsedBOM.extractedPrompts}
                  evidenceText={interviewEvidenceText}
                  storageKey={grant.id}
                  onSaveFact={saveReadinessFact}
                  onDraft={() => void run()}
                  draftBusy={busy}
                  onAskHelp={() => setStarkOpen(true)}
                />
              )}
              <EmptyState
                icon={FileText}
                title={`No ${documentSpecs[type].label.toLowerCase()} draft yet`}
                description={`This document has ${
                  requiredDocuments.find((document) => document.type === type)?.headings.length ??
                  documentSpecs[type].sections.length
                } sections: ${(
                  requiredDocuments.find((document) => document.type === type)?.headings ??
                  documentSpecs[type].sections.map((s) => s.title)
                ).join(
                  " · ",
                )}. Generate it from your intake and Vault documents, or insert the standard template and write your own answers.`}
                action={
                  <button
                    type="button"
                    onClick={() => setView("requirements")}
                    className="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
                  >
                    Read the grant requirements
                  </button>
                }
                className="mx-auto max-w-2xl"
              />
            </>
          ) : null}
        </div>
        {view === "documents" && openDoc && progress?.type === type && (
          <div className="border-t border-border px-5 py-3 space-y-1">
            <p className="text-xs font-semibold">
              {progress.done} of {progress.total} sections drafted. Click below to write the next
              one; everything already written is saved.
            </p>
            <p className="text-[11px] text-muted-foreground">
              {progress.sections.map((section) => section.title).join(" · ")}
            </p>
          </div>
        )}
        {view === "documents" && openDoc && (
          <div className="flex gap-2 border-t border-border p-3 flex-wrap">
            {overLimitSections.length > 0 && (
              <div className="w-full rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900">
                <p className="font-semibold">
                  Shorten each section that is too long before you copy, download or export.
                </p>
                <p className="mt-1 text-[11px]">
                  Over the limit: {overLimitSections.map((section) => section.title).join(" · ")}
                </p>
              </div>
            )}
            {openPlaceholders.length > 0 && (
              <div className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="font-semibold">
                  {openPlaceholders.length} bracketed{" "}
                  {openPlaceholders.length === 1 ? "placeholder is" : "placeholders are"} not
                  filled. Download and package export are locked until you fill them.
                </p>
                <p className="mt-1 break-words">
                  {openPlaceholders.slice(0, 6).join("  ")}
                  {openPlaceholders.length > 6 ? ` and ${openPlaceholders.length - 6} more` : ""}
                </p>
              </div>
            )}
            {scaffoldSections.length > 0 && (
              <div className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="font-semibold">
                  {scaffoldSections.length}{" "}
                  {scaffoldSections.length === 1 ? "section still holds" : "sections still hold"}{" "}
                  the template prompt. Export is locked until you replace it with your own words.
                </p>
                <p className="mt-1 break-words">
                  {scaffoldSections.slice(0, 4).join(" · ")}
                  {scaffoldSections.length > 4 ? ` and ${scaffoldSections.length - 4} more` : ""}
                </p>
              </div>
            )}
            {generateGatePanel}
            <button
              disabled={
                busy ||
                !currentDocumentVerified ||
                deadlinePassed ||
                parseBusy ||
                !readChecked ||
                !generateReady
              }
              onClick={() => {
                if (current) {
                  trackEvent("proposal_section_regenerated", {
                    properties: draftSignal({
                      documents: Object.keys(docs).length,
                      text: draftBodies(),
                      audit: writerAudit,
                      draftId,
                    }),
                  });
                }
                run();
              }}
              title={documentSpecs[type].label}
              className="w-full py-2 bg-primary text-primary-foreground font-bold rounded-lg text-xs disabled:opacity-40 sm:w-auto sm:flex-1"
            >
              {progress?.type === type && !current
                ? `Continue — section ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
                : `${current ? "Regenerate" : "Generate"} ${documentSpecs[type].label.split(" (")[0]}`}
            </button>
            <button
              disabled={busy}
              onClick={insertStandardTemplates}
              title="Add prompt questions you answer yourself. Then you can export without the AI."
              className="w-full px-3 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40 sm:w-auto"
            >
              Insert standard templates
            </button>
            <details className="w-full text-xs">
              <summary className="cursor-pointer font-semibold text-muted-foreground">
                Save, copy or download this document
              </summary>
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={!current || busy}
                    onClick={saveEdits}
                    className="px-4 py-2 border border-primary/50 text-primary rounded-lg text-xs font-semibold disabled:opacity-40"
                  >
                    {dirty ? "Save Edits" : "Save"}
                  </button>
                  <button
                    disabled={!current || busy || overLimitSections.length > 0}
                    onClick={copy}
                    className="px-4 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40"
                  >
                    Copy Clean Text
                  </button>
                  <button
                    disabled={!current || busy || overLimitSections.length > 0}
                    onClick={download}
                    className="px-4 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40"
                  >
                    Download
                  </button>
                  <button
                    disabled={!current || busy || overLimitSections.length > 0}
                    onClick={downloadPdf}
                    className="px-4 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40"
                  >
                    Download PDF
                  </button>
                </div>
              </div>
            </details>
            {draftError && (
              <p
                role="alert"
                className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
              >
                {draftError}
                {/nothing was saved|sections|continue from them/i.test(draftError) ? null : (
                  <span className="mt-1 block">
                    Your selection and edits are still here — run it again to continue.
                  </span>
                )}
              </p>
            )}
            {packageBlockers.length > 0 && (
              <p className="w-full text-[11px] text-amber-700">
                Export is blocked until: {packageBlockers[0]!.message}
              </p>
            )}
          </div>
        )}
        {view === "budget" && (
          <div className="flex justify-end border-t border-border p-5">
            <button
              disabled={busy || !budgetCalculation?.valid}
              onClick={saveEdits}
              className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save budget to the application tracker"}
            </button>
          </div>
        )}
        <StarkStudioChat
          key={grant.id}
          open={starkOpen}
          onOpen={() => setStarkOpen(true)}
          onClose={() => setStarkOpen(false)}
          needsAttention={notReady}
          grant={grant}
          track={starkTrack}
          factsText={proofFacts}
          evidenceText={interviewEvidenceText}
          onSaveFact={saveReadinessFact}
          sourceQuestions={sourceQuestions}
          criteria={interviewCriteria}
          prompts={parsedBOM?.extractedPrompts}
          ein={needs.ein}
          info={needs.info}
          uploads={uploadRows}
          writes={requiredDocuments.map((document) => ({
            name: document.noticeTitle ?? document.label,
            drafted: Boolean(docs[document.type]),
          }))}
          vaultFiles={vaultAttachments.map((attachment) => attachment.fileName)}
          onSaved={onSaved}
        />
      </div>
      {showSubmissionDialog && appId ? (
        <SubmissionConfirmationDialog
          title={grant.title}
          busy={submissionBusy}
          error={submissionError}
          initialConfirmation={applicationConfirmation ?? ""}
          portalUrl={grant.portalUrl ?? grant.officialUrl}
          onCancel={() => {
            if (!submissionBusy) setShowSubmissionDialog(false);
          }}
          onConfirm={async (reference) => {
            if (!appId) return;
            setSubmissionBusy(true);
            setSubmissionError("");
            try {
              await recordSubmissionStatus({
                data: {
                  applicationId: appId,
                  status: "submitted",
                  ...(reference.trim() ? { confirmation: reference.trim() } : {}),
                  externalSubmissionConfirmed: true,
                },
              });
              try {
                await persistApplicationPlan(
                  appId,
                  withSubmission(readApplicationPlan(appId), reference.trim()),
                );
              } catch {
                // The status is saved; the plan log can retry on the next tracker edit.
              }
              setSubmissionSaved(true);
              setShowSubmissionDialog(false);
              onSaved();
            } catch (error) {
              setSubmissionError(
                error instanceof Error ? error.message : "Could not save the submission.",
              );
            } finally {
              setSubmissionBusy(false);
            }
          }}
        />
      ) : null}
    </div>
  );
}
