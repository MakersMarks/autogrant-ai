import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { withTimeout } from "@/lib/async-timeout";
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
} from "@/lib/ai/ai.functions";
import type { DraftReadinessWarning } from "@/lib/drafting/readiness";
import { loadQuizDisclosureNotes, loadQuizNotes } from "@/lib/quiz/storage";
import {
  documentSpecs,
  documentTypes,
  toCleanText,
  wordCount,
  type DocumentType,
} from "@/lib/ai/proposal-policy";
import { grantDeadlinePassed, type Grant, type UnifiedGrant } from "@/lib/grants";
import { draftVerdict } from "@/lib/grants/draft-fit";
import { hasEinEvidence } from "@/lib/grants/eligibility-screen";
import { evaluateProposalRedTeam, redTeamFindingIsProblem } from "@/lib/ai/red-team";
import { trackEvent } from "@/lib/analytics/tracker";
import { draftSignal } from "@/lib/analytics/export-signal";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { isScaffoldBody, standardTemplate } from "@/lib/ai/standard-template";
import { useFounderVoice } from "./use-founder-voice";
import { buildBudgetJustification, type BudgetInput, BudgetCalculation } from "@/lib/budget";
import { loadBudget, loadRecentBudget, saveBudget } from "@/lib/budget-store";
import {
  checkDocument,
  checkPackage,
  requiredDocumentsFromNotice,
} from "@/lib/ai/document-standards";
import {
  programGuidanceForProgram,
  winnerResearchForProgram,
} from "@/lib/grants/sources/winner-research";
import { BudgetBuilder } from "./BudgetBuilder";
import { PortalAnswers } from "./PortalAnswers";
import { FinalSummaryPanel } from "./FinalSummaryPanel";
import { GrantSummaryPanel } from "./GrantSummaryPanel";
import { FunderHistoryPanel } from "./FunderHistoryPanel";
import { FunderRubricPanel } from "./FunderRubricPanel";
import { EligibilityScreenPanel } from "./EligibilityScreenPanel";
import { ReadinessInterview } from "./ReadinessInterview";
import { StarkInterview } from "./StarkInterview";
import { LocalNeedDataPanel } from "./LocalNeedDataPanel";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { loadDraftFacts, saveDraftFacts } from "@/lib/drafting/proof-notes";
import { findBracketPlaceholders } from "@/lib/drafting/submission-checklist";
import { SubmissionTasksPanel } from "./SubmissionTasksPanel";
import { EmptyState } from "./EmptyState";
import { JourneyStepper } from "./JourneyStepper";
import { ClipboardCheck, FileText } from "lucide-react";
import { studioTodos, type StudioTodo } from "@/lib/drafting/studio-todos";
import { factLine, factQuestionsFromText } from "@/lib/drafting/fact-questions";
import { readinessTrackFor } from "@/lib/drafting/readiness-interview";
import { starkEligibilityGate } from "@/lib/drafting/stark-interview";
import { seedApplicationDeadlineOnCreate } from "@/lib/application-plan-store";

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

export function ProposalStudio({
  grant,
  voiceCalibrated,
  businessFactsText = "",
  availableEvidenceIds = [],
  vaultAttachments = [],
  applicant,
  ownerId,
  initialView,
  onAskMissingDetails,
  onClose,
  onSaved,
}: {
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
  initialView?: ProposalStudioView;
  onAskMissingDetails?: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<DocumentType>(() => defaultDocumentType(grant));
  const [view, setView] = useState<ProposalStudioView>(initialView ?? "documents");
  useEffect(() => {
    if (initialView) setView(initialView);
  }, [initialView]);
  const [docs, setDocs] = useState<
    Partial<Record<DocumentType, { sections: Section[]; fileName: string }>>
  >({});
  const [appId, setAppId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [budgetInput, setBudgetInput] = useState<BudgetInput | null>(null);
  // This grant keeps its own budget. A new grant starts from the last one, so
  // applying to several funders does not mean typing the same lines again.
  const [seedBudget] = useState<{ input: BudgetInput | null; reused: boolean }>(() => {
    const saved = ownerId ? loadBudget(ownerId, grant.id) : null;
    if (saved) return { input: saved, reused: false };
    const recent = ownerId ? loadRecentBudget(ownerId, grant.id) : null;
    return { input: recent?.input ?? null, reused: Boolean(recent) };
  });
  useEffect(() => {
    if (!ownerId || !budgetInput) return;
    saveBudget(ownerId, grant.id, budgetInput);
  }, [ownerId, grant.id, budgetInput]);
  const [budgetCalculation, setBudgetCalculation] = useState<BudgetCalculation | null>(null);
  const [solicitationText, setSolicitationText] = useState("");
  const [guidelinesUrl, setGuidelinesUrl] = useState(
    grant.guidelinesUrl ?? grant.officialUrl ?? grant.portalUrl ?? "",
  );
  const [parsedBOM, setParsedBOM] = useState<GrantRequirementBOM | null>(null);
  /** True when the checklist came back from the Vault, not this session's read. */
  const [savedRead, setSavedRead] = useState(false);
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
  const [proofFacts, setProofFacts] = useState("");
  /** Answers to the brackets the draft left, before they become saved facts. */
  const [factAnswers, setFactAnswers] = useState<Record<string, string>>({});
  useEffect(() => {
    setProofFacts(loadDraftFacts(grant.id).join("\n"));
  }, [grant.id]);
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
    saveDraftFacts(grant.id, [...existing, ...additions].slice(-40));
    setProofFacts(loadDraftFacts(grant.id).join("\n"));
  }, [grant.id, businessFactsText]);
  const [packageBusy, setPackageBusy] = useState(false);
  const genStep = useServerFn(draftDocumentStep);
  const readinessStep = useServerFn(checkDraftReadiness);
  const parseRequirements = useServerFn(analyzeGrantRequirements);
  const loadRequirements = useServerFn(loadGrantRequirements);
  const loadNoticeText = useServerFn(loadGrantNoticeText);
  const saveDraft = useServerFn(saveProposalDraft);
  const [dirty, setDirty] = useState(false);
  /** Private audit of the applicant's inputs. Shown here, never written into a draft. */
  const [preflight, setPreflight] = useState<{
    ready: boolean;
    warnings: DraftReadinessWarning[];
    outline?: {
      source: "notice-headings" | "notice-prompts" | "notice-criteria" | "default";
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
        if (!active || !saved) return;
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
        // No saved read is normal: the panel then offers to read the notice.
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one load per program
  }, [grant.id]);
  const current = docs[type];
  const requiredDocuments = useMemo(
    () => requiredDocumentsFromNotice(parsedBOM, defaultDocumentType(grant)),
    [parsedBOM, grant],
  );
  const noticeTaskDocuments = useMemo(
    () => requiredDocuments.map((document) => ({ label: document.label })),
    [requiredDocuments],
  );
  const noticeWordLimits = useMemo(
    () => Object.assign({}, ...requiredDocuments.map((document) => document.wordLimits ?? {})),
    [requiredDocuments],
  );
  const noticePageLimits = useMemo(
    () => Object.assign({}, ...requiredDocuments.map((document) => document.pageLimits ?? {})),
    [requiredDocuments],
  );
  /** Word and character limits the notice states, by section title. */
  const noticeSectionLimits = useMemo(() => {
    const merged: Record<string, { maxWords?: number; maxCharacters?: number }> = {};
    for (const document of requiredDocuments) {
      for (const [heading, maxWords] of Object.entries(document.wordLimits)) {
        merged[heading] = { ...merged[heading], maxWords };
      }
      for (const [heading, maxCharacters] of Object.entries(document.characterLimits)) {
        merged[heading] = { ...merged[heading], maxCharacters };
      }
    }
    return merged;
  }, [requiredDocuments]);
  /** The funder's own question for a section, when the notice states one. */
  const noticeSectionPrompts = useMemo(
    () => Object.assign({}, ...requiredDocuments.map((document) => document.prompts ?? {})),
    [requiredDocuments],
  );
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
  /** The steps only the founder can finish, shown before any drafting starts. */
  const studioTodoList = useMemo(() => {
    return studioTodos({
      noticeRead: Boolean(parsedBOM),
      savedRead,
      documents: requiredDocuments.map((document) => ({
        type: document.type,
        label: document.label,
        drafted:
          Boolean(docs[document.type]) ||
          (document.type === "budget_justification" && Boolean(budgetCalculation?.valid)),
      })),
      evidence: (parsedBOM?.userRequiredEvidence ?? [])
        .filter((item) => item.isMandatory)
        .map((item) => ({
          name: item.name,
          available:
            availableEvidenceIds.includes(item.evidenceId) ||
            availableEvidenceIds.includes(item.autoMatchVaultTag),
        })),
      budgetRequired: requiredDocuments.some(
        (document) => document.type === "budget_justification",
      ),
      budgetValid: Boolean(budgetCalculation?.valid),
      factsCount: proofFacts.split("\n").filter((line) => line.trim()).length,
      placeholderCount: openPlaceholders.length + scaffoldSections.length,
    });
  }, [
    docs,
    requiredDocuments,
    parsedBOM,
    availableEvidenceIds,
    budgetCalculation,
    proofFacts,
    savedRead,
    openPlaceholders,
    scaffoldSections,
  ]);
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
    saveDraftFacts(grant.id, [...existing, ...lines]);
    setProofFacts(loadDraftFacts(grant.id).join("\n"));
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
      .slice(0, Math.max(40, 300 - label.length - 2));
    if (clean) next.push(`${label}: ${clean}`);
    saveDraftFacts(grant.id, next.slice(-40));
    setProofFacts(loadDraftFacts(grant.id).join("\n"));
  };
  const todoDone = studioTodoList.filter((todo) => todo.done).length;
  const openTodo = (todo: StudioTodo) => {
    if (todo.kind === "notice") {
      setView("requirements");
      return;
    }
    if (todo.kind === "budget") {
      setView("budget");
      return;
    }
    if (todo.kind === "document") {
      const documentType = todo.id.slice("document:".length);
      if (isDocumentType(documentType)) {
        setType(documentType);
        setView("documents");
      }
    }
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
  const solicitationWordLimits = parsedBOM
    ? findRequirementsForType(parsedBOM, type)?.wordLimitsPerSection
    : undefined;

  const parseSolicitation = async (file?: File) => {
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
      setParsedBOM(result);
      setSavedRead(false);
      void loadNoticeText({ data: { grantId: grant.id } })
        .then((reading) => setNoticeText(reading?.text ?? null))
        .catch(() => setNoticeText(null));
      const identified = requiredDocumentsFromNotice(result, defaultDocumentType(grant));
      if (identified[0]) {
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

  const sectionsFor = (docType: DocumentType) => {
    const required = requiredDocuments.find((document) => document.type === docType);
    if (!required?.headings.length) return undefined;
    return required.headings.map((title) => ({
      title,
      ...(required.wordLimits[title] === undefined ? {} : { maxWords: required.wordLimits[title] }),
      ...(required.pageLimits[title] === undefined ? {} : { maxPages: required.pageLimits[title] }),
    }));
  };

  /**
   * The package has to stay finishable when the model is unavailable: a free
   * daily limit or a provider outage used to leave the ZIP export disabled. This
   * fills every required document with a scaffold the applicant answers in their
   * own words. The standards check blocks the scaffold, and the export stays
   * locked until the founder replaces it, so a prompt is never filed as an answer.
   */
  const insertStandardTemplates = () => {
    const targets = requiredDocuments.length
      ? requiredDocuments
      : [{ type, label: documentSpecs[type].label, headings: [] as string[] }];
    const missing = targets.filter((target) => !docs[target.type]);
    if (!missing.length) {
      toast.success("Every required document already has content.");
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
        founderVoice.recordGenerated(target.type, sections);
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

  /** Intake answers plus what the founder typed in the studio, newest last. */
  const factsForDraft = () => [...loadQuizNotes(), ...loadDraftFacts(grant.id)].slice(0, 40);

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
        location: applicant?.location ?? "",
        demographics: applicant?.demographics ?? [],
      },
      saved,
      applicant?.industry ?? "",
    );
    return verdict.status === "blocked" ? verdict.reason : null;
  };

  /** The pass/fail interview answer Stark needs before any document is written. */
  const draftGate = useMemo(
    () =>
      starkEligibilityGate({
        track: readinessTrackFor(applicant?.lifecycleStage, applicant?.entityType),
        factsText: proofFacts,
      }),
    [applicant?.lifecycleStage, applicant?.entityType, proofFacts],
  );
  const draftGateMessage = draftGate.question
    ? `Answer “${draftGate.question.label}” in Stark's questions before drafting. Stark cannot write an eligibility claim you have not confirmed.`
    : "Confirm the legal route before drafting.";
  const deadlinePassed = grantDeadlinePassed(grant);
  const deadlineMessage = `The stated deadline (${grant.deadline}) has passed. Check the funder page for a new cycle before you draft.`;

  const run = async () => {
    if (deadlinePassed) {
      const message = `${grant.title}: ${deadlineMessage}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    if (!draftGate.open) {
      const message = `${grant.title}: ${draftGateMessage}`;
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
        if (r.figureReplacements.length) {
          toast.warning(
            `${r.figureReplacements.length} number${r.figureReplacements.length === 1 ? "" : "s"} had no source in your intake, budget or Vault files. ${r.figureReplacements.length === 1 ? "It is" : "They are"} now ${r.figureReplacements.length === 1 ? "a placeholder" : "placeholders"} such as [$X,XXX] — fill ${r.figureReplacements.length === 1 ? "it" : "them"} in before you submit.`,
          );
        }
        if (r.inflatedRemovals.length) {
          toast.warning(
            `Rewrote inflated wording in plain words: ${r.inflatedRemovals.join(", ")}. Read each sentence again and check it still says what you mean.`,
          );
        }
        if (r.inflatedFlags.length) {
          toast.warning(
            `Write these in your own words: ${r.inflatedFlags.join(", ")}. A synonym would change what the sentence means.`,
          );
        }
        if (r.claimChecks.length) {
          toast.warning(
            `${r.claimChecks.length} claim${r.claimChecks.length === 1 ? "" : "s"} need${r.claimChecks.length === 1 ? "s" : ""} proof: ${r.claimChecks
              .map((item) => `“${item.claim}”`)
              .join(
                ", ",
              )}. Add a Vault document that proves ${r.claimChecks.length === 1 ? "it" : "each one"}, or rewrite the sentence.`,
          );
        }
        if (r.applicationId) setAppId(r.applicationId);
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
      toast.success("Every required document is already drafted.");
      return;
    }
    if (deadlinePassed) {
      const message = `${grant.title}: ${deadlineMessage}`;
      setDraftError(message);
      toast.error(message);
      return;
    }
    if (!draftGate.open) {
      const message = `${grant.title}: ${draftGateMessage}`;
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
        for (let step = 0; step < 12; step += 1) {
          const r = await withTimeout(
            genStep(generateInput(document.type, applicationId)),
            180_000,
            "That section took too long to write. Nothing was lost — run it again to continue.",
          );
          if (!r.done) continue;
          drafts[document.type] = {
            sections: r.drafted,
            fileName: r.fileName ?? documentSpecs[document.type].fileLabel,
          };
          applicationId = r.applicationId ?? applicationId;
          break;
        }
        if (!drafts[document.type]) throw new Error("it stopped before the last section");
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
      void seedApplicationDeadlineOnCreate(appId, applicationId, grant.deadline);
    }
    setDirty(false);
    setBusy(false);
    onSaved();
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
  const copy = async () => {
    if (!current || placeholdersLeft() || scaffoldLeft(current.sections)) return;
    await navigator.clipboard.writeText(plain(current.sections));
    toast.success("Clean text copied");
  };
  const copySection = async (section: Section) => {
    try {
      await navigator.clipboard.writeText(`${section.title}\n\n${toCleanText(section.body)}`);
      toast.success(`${section.title} copied`);
    } catch {
      toast.error(`Could not copy ${section.title}`);
    }
  };
  const download = () => {
    if (!current || placeholdersLeft() || scaffoldLeft(current.sections)) return;
    const url = URL.createObjectURL(new Blob([plain(current.sections)], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = current.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };
  const downloadPdf = () => {
    if (!current || placeholdersLeft() || scaffoldLeft(current.sections)) return;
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
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = current.fileName.replace(/\.[^.]+$/u, "") + ".pdf";
      a.click();
      URL.revokeObjectURL(url);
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
    const documents = Object.values(docs).flatMap((doc) => (doc ? [doc] : []));
    const budget =
      budgetInput && budgetCalculation?.valid
        ? { input: budgetInput, calculation: budgetCalculation }
        : undefined;
    if (!documents.length && !budget) {
      trackEvent("package_export_refused", { properties: { reason: "nothing_to_export" } });
      toast.error("Generate a proposal document or a valid budget before exporting.");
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
      });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${
        grant.title
          .replace(/[^a-z0-9-]+/gi, "-")
          .replace(/^-|-$/gu, "")
          .slice(0, 60) || "grant"
      }-application-package.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      trackLovableEvent("application_package_exported");
      // Counts only: how much work the package still needed, never its text.
      // The click runs after render, so the ref holds the counts from the latest
      // render. No draft text is in it.
      trackEvent("application_package_exported", { properties: exportedSignal.current });
      toast.success("Application package downloaded. Review all drafts before submission.");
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
        "Generate a proposal document or enter a complete budget with a stated basis for every line before saving.",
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
  const budgetJustificationForAudit =
    budgetInput && budgetCalculation?.valid
      ? buildBudgetJustification(budgetInput, budgetCalculation)
      : "";
  const auditProposalText = [proposalText, budgetJustificationForAudit]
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
  const audit = auditProposalText
    ? evaluateProposalRedTeam({
        proposalText: auditProposalText,
        bom,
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
        budget: {
          matchRequired: budgetInput?.costSharingPercentage != null,
          ...(budgetCalculation?.valid
            ? {
                requestedAmount: budgetCalculation.grantRequest,
                requiredMatchAmount: budgetCalculation.requiredMatch,
              }
            : {}),
          ...(budgetInput?.awardCeiling != null ? { ceiling: budgetInput.awardCeiling } : {}),
          ...(budgetInput?.costSharingPercentage != null
            ? { matchRate: budgetInput.costSharingPercentage / 100 }
            : {}),
          ...(budgetLineItems.length ? { lineItems: budgetLineItems } : {}),
        },
      })
    : null;
  exportedSignal.current = draftSignal({
    documents: Object.keys(docs).length,
    text: auditProposalText,
    audit,
  });
  const moduleLabels: Record<string, string> = {
    structure: "Format, Prompts & Rubric",
    evidence: "Vault Evidence",
    writing: "Anti-AI Diction",
    budgetCeiling: "Budget & Narrative Consistency",
    matchConsistency: "Match Funding Consistency",
  };
  const fiveCStatus: Record<string, { label: string; className: string }> = {
    pass: { label: "Pass", className: "text-success" },
    review: { label: "Review", className: "text-amber-700" },
    fail: { label: "Fix", className: "text-destructive" },
  };
  const studioStage =
    view === "overview" || view === "history" || view === "requirements"
      ? 0
      : view === "documents"
        ? draftGate.open
          ? 2
          : 1
        : 3;
  const studioOfficialUrl =
    [grant.portalUrl, grant.officialUrl, grant.guidelinesUrl].find((url) =>
      /^https?:\/\//iu.test(url ?? ""),
    ) ?? "";
  const studioSteps = [
    {
      label: "Readiness",
      done: Boolean(parsedBOM || savedRead),
      onClick: () => setView("requirements"),
    },
    { label: "Stark interview", done: draftGate.open, onClick: () => setView("documents") },
    {
      label: "Section drafts",
      done: Object.keys(docs).length > 0,
      onClick: () => setView("documents"),
    },
    { label: "Pre-flight", done: readiness.ready, onClick: () => setView("audit") },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-0 backdrop-blur-sm sm:p-4">
      <div className="flex h-[100dvh] w-full max-w-4xl flex-col rounded-none border border-border bg-card shadow-2xl sm:h-auto sm:max-h-[92vh] sm:rounded-2xl">
        <div className="flex shrink-0 justify-between items-start gap-4 border-b border-border p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="text-lg font-display font-bold">Proposal studio</h3>
            <p className="break-words text-xs text-muted-foreground">
              {grant.title} · {grant.funder}
            </p>
            {studioOfficialUrl && (
              <a
                href={studioOfficialUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-[11px] font-semibold text-primary underline underline-offset-2"
              >
                Open the funder&apos;s official page
              </a>
            )}
            <span
              className={`inline-block mt-2 text-[11px] px-2 py-0.5 rounded-full border ${voiceCalibrated ? "border-success/40 text-success" : "border-primary/40 text-primary"}`}
            >
              {voiceCalibrated
                ? "Voice: calibrated from your writing sample"
                : "Voice: from your intake answers"}
            </span>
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
                  }),
                });
              }
              onClose();
            }}
            className="text-muted-foreground"
          >
            ✕
          </button>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
          <button
            onClick={() => setView("overview")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "overview" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Grant summary
          </button>
          <button
            onClick={() => setView("history")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "history" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Funder History
          </button>
          <button
            onClick={() => setView("requirements")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "requirements" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Grant Requirements
          </button>
          <button
            onClick={() => setView("documents")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "documents" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Proposal documents
          </button>
          <button
            onClick={() => setView("budget")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "budget" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Budget
          </button>
          <button
            onClick={() => setView("summary")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "summary" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Executive summary (last)
          </button>
          <button
            onClick={() => setView("audit")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "audit" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Audit &amp; readiness
          </button>
          <button
            onClick={() => setView("submit")}
            className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "submit" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            Prepare to Submit
          </button>
          {grant.publicWinnerHistoryUrl && (
            <button
              onClick={() => setView("winners")}
              className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${view === "winners" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
            >
              Winner Research
            </button>
          )}
        </div>
        <JourneyStepper
          steps={studioSteps}
          active={studioStage}
          label="Proposal studio steps"
          className="shrink-0 px-4 pb-1 pt-2 sm:px-5"
        />
        {/* min-h-0 lets this pane shrink inside the max-height modal, so the
            Generate / Continue footer below it stays on screen and clickable. */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
          {view === "overview" && <GrantSummaryPanel grant={grant} />}
          {view === "documents" && <GrantSummaryPanel grant={grant} />}
          {view === "documents" && !draftGate.open && (
            <div
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <span className="font-semibold">Before you draft:</span> {draftGateMessage}
            </div>
          )}
          {view === "documents" && deadlinePassed && (
            <div
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              {deadlineMessage}
            </div>
          )}
          {view === "documents" && (
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">
                Add a document the notice did not require
              </summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {documentTypes
                  .filter((t) => !requiredDocuments.some((document) => document.type === t))
                  .map((t) => (
                    <button
                      key={t}
                      onClick={() => setType(t)}
                      className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold border ${t === type ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
                    >
                      {documentSpecs[t].label}
                      {docs[t] ? " ✓" : ""}
                    </button>
                  ))}
              </div>
            </details>
          )}
          {view === "documents" && (
            <StarkInterview
              track={readinessTrackFor(applicant?.lifecycleStage, applicant?.entityType)}
              factsText={proofFacts}
              criteria={parsedBOM?.rubricCriteria}
              storageKey={grant.id}
              onSaveFact={saveReadinessFact}
              onDraft={() => void run()}
              draftBusy={busy}
            />
          )}
          {view === "documents" && (
            <LocalNeedDataPanel
              state={applicant?.state ?? ""}
              county={applicant?.county ?? ""}
              onSaveFact={saveReadinessFact}
            />
          )}
          {view === "documents" && (
            <section className="space-y-2 rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-bold">What this grant needs from you</h4>
                <span className="text-[11px] text-muted-foreground">
                  {todoDone} of {studioTodoList.length} ready
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                AutoGrant writes the documents. These steps are yours, and every draft uses what you
                put here.
              </p>
              <ul className="space-y-1.5">
                {studioTodoList.map((todo) => {
                  const canOpen =
                    todo.kind === "notice" || todo.kind === "budget" || todo.kind === "document";
                  return (
                    <li key={todo.id} className="text-xs">
                      <span className={todo.done ? "text-success" : "text-amber-600"}>
                        {todo.done ? "✓" : "•"}
                      </span>{" "}
                      {!todo.done && canOpen ? (
                        <button
                          type="button"
                          onClick={() => openTodo(todo)}
                          className="font-semibold text-primary underline-offset-2 hover:underline"
                        >
                          {todo.label}
                        </button>
                      ) : (
                        <span className="font-semibold">{todo.label}</span>
                      )}{" "}
                      <span className="text-muted-foreground">{todo.detail}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="text-[11px] text-muted-foreground">
                A bracket in a draft is a fact AutoGrant does not have. It never fills one with a
                guess.
              </p>
            </section>
          )}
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
          {(view === "documents" || view === "requirements") && (
            <EligibilityScreenPanel
              grant={grant}
              applicant={applicant}
              hasEinDocument={hasEinEvidence(availableEvidenceIds)}
            />
          )}
          {(view === "documents" || view === "requirements") && (
            <FunderRubricPanel
              read={parsedBOM !== null}
              criteria={parsedBOM?.rubricCriteria}
              extractionStatus={parsedBOM?.extractionStatus}
              periodMonths={parsedBOM?.periodOfPerformance?.months}
              outline={preflight?.outline?.sections}
              sourceUrl={parsedBOM?.guidelinesUrl ?? (guidelinesUrl.trim() || undefined)}
              summary={grant.summaryText}
              fromSavedRead={savedRead && Boolean(parsedBOM)}
              canRead={guidelinesUrl.trim().length > 0 || solicitationText.trim().length >= 100}
              onRead={() => void parseSolicitation()}
              readBusy={parseBusy}
              readError={parseError}
            />
          )}
          {(view === "documents" || view === "requirements") && noticeText && (
            <section className="space-y-2 rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-bold">The notice AutoGrant read</h4>
                <span className="text-[11px] text-muted-foreground">
                  {noticeText.length.toLocaleString()} characters · saved in your Vault
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                This is the funder's own text, not a summary, after a short header AutoGrant added.
                Every prompt, limit and criterion above was copied from it.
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
          )}
          {view === "documents" && preflight && (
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
                        : "Outline: standard six-part proposal (the notice lists no headings)"}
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
                Drafts are written in first person as your business, with bracketed placeholders
                where a fact is still missing. Fill every bracket with your own number or date
                before you paste a section into the funder&apos;s portal, and read the funder&apos;s
                word or character limit first.
              </p>
            </section>
          )}
          <div className={view === "budget" ? "" : "hidden"}>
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
              onAskMissingDetails={onAskMissingDetails}
              onChange={(input, calculation) => {
                setBudgetInput(input);
                setBudgetCalculation(calculation);
              }}
            />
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
              legalBlockedReason={draftGate.open ? "" : draftGateMessage}
              onOpenBudget={() => setView("budget")}
              onOpenDocuments={() => setView("documents")}
              onSummarySaved={onSaved}
            />
          )}
          {view === "documents" && (
            <section className="rounded-xl border border-primary/30 bg-background p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm">Required documents</h4>
                  <p className="text-xs text-muted-foreground">
                    {parsedBOM
                      ? "Set by the notice AutoGrant read. You do not pick the document set."
                      : "No notice read yet, so this is the usual document for this program type. Read the notice and AutoGrant replaces it with what the funder actually requires."}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  {requiredDocuments.filter((document) => docs[document.type]).length} of{" "}
                  {requiredDocuments.length} drafted
                </span>
              </div>
              <ul className="space-y-2">
                {requiredDocuments.map((document) => {
                  const drafted = docs[document.type];
                  const check = readiness.documents.find((item) => item.type === document.type);
                  const blocking =
                    check?.issues.filter((issue) => issue.severity === "blocking") ?? [];
                  return (
                    <li
                      key={document.type}
                      className="rounded-lg border border-border p-3 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">
                          {document.noticeTitle ?? document.label}
                        </p>
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full border ${drafted ? (blocking.length ? "border-amber-600 text-amber-700" : "border-success/40 text-success") : "border-border text-muted-foreground"}`}
                        >
                          {drafted
                            ? blocking.length
                              ? `${blocking.length} fix${blocking.length === 1 ? "" : "es"} needed`
                              : "Passes check"
                            : "Not drafted"}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {document.headings.slice(0, 6).join(" · ")}
                        {document.headings.length > 6 ? ` · +${document.headings.length - 6}` : ""}
                      </p>
                      {document.fileFormats.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Funder file format: {document.fileFormats.join(", ")}
                        </p>
                      )}
                      {(check?.issues ?? []).slice(0, 3).map((issue) => (
                        <p
                          key={issue.code + issue.message}
                          className={
                            issue.severity === "blocking"
                              ? "text-xs text-amber-700"
                              : "text-xs text-muted-foreground"
                          }
                        >
                          {issue.severity === "blocking" ? "Blocks export: " : "Note: "}
                          {issue.message}
                        </p>
                      ))}
                      <p className="text-[11px] text-muted-foreground">
                        {document.assumed
                          ? "Assumed from the program type until the notice is read."
                          : "Required by the notice."}
                      </p>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap gap-2">
                {!parsedBOM && (
                  <button
                    type="button"
                    disabled={parseBusy}
                    onClick={() => {
                      setView("requirements");
                      void parseSolicitation();
                    }}
                    className="px-3 py-2 rounded-lg border border-primary/50 text-primary text-xs font-semibold disabled:opacity-40"
                  >
                    {parseBusy ? "Reading the notice…" : "Read the official notice"}
                  </button>
                )}
                <button
                  disabled={busy || !draftGate.open || deadlinePassed}
                  onClick={() => void draftRequired()}
                  className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-40"
                >
                  {busy
                    ? "Drafting…"
                    : `Draft all required (${requiredDocuments.filter((document) => !docs[document.type]).length} left)`}
                </button>
                {requiredDocuments.map((document) => (
                  <button
                    key={document.type}
                    type="button"
                    onClick={() => {
                      setType(document.type);
                      setView("documents");
                    }}
                    className="px-3 py-2 rounded-lg border border-border text-xs font-semibold"
                  >
                    Open {document.label}
                  </button>
                ))}
              </div>
              {deadlinePassed && <p className="text-[11px] text-amber-700">{deadlineMessage}</p>}
              {!draftGate.open && draftGate.question && (
                <p className="text-[11px] text-amber-700">
                  Before drafting, answer “{draftGate.question.label}” in Stark's questions. A Not
                  sure does not unlock the draft.
                </p>
              )}
              {bom.userRequiredEvidence.some((item) => item.isMandatory) && (
                <p className="text-[11px] text-muted-foreground">
                  {bom.userRequiredEvidence.filter((item) => item.isMandatory).length} file(s) from
                  you are listed above and on the Requirements tab; upload each one to the Vault.
                </p>
              )}
            </section>
          )}
          {view === "requirements" ? (
            <div className="space-y-5">
              <section className="space-y-3">
                <h4 className="font-bold text-sm">Extract prompts, rubric, and requirements</h4>
                <p className="text-xs text-muted-foreground">
                  AutoGrant reads the whole notice: every page of the official page or PDF, plus up
                  to 25 linked guideline documents. Every character is scanned for prompts, required
                  headings, page and word limits, review criteria, fonts, file formats, required
                  attachments, registrations, and cost-share rules. That full-text scan runs on its
                  own, so it does not depend on the AI being available; the strongest sections are
                  also sent to the AI for interpretation. You can also upload the notice or paste
                  any amount of text. Items are kept only when an exact supporting quote is found.
                  Verify everything in the current official instructions.
                </p>
                <label className="block space-y-1 text-xs">
                  <span>Upload the grant notice (PDF, DOCX, TXT, or photo)</span>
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
                  <span>Official guidelines / NOFO URL</span>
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
                  placeholder="Optional: paste the official solicitation text here — any length is accepted…"
                  className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {solicitationText.length.toLocaleString()} characters pasted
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
                      ? "Analyzing…"
                      : parsedBOM
                        ? "Re-analyze guidelines"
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
              {(parsedBOM?.administrativeRequirements?.length ?? 0) > 0 && (
                <section className="space-y-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h4 className="font-bold text-sm">Administrative requirements</h4>
                    <span className="text-xs text-muted-foreground">
                      Scanned from the entire document
                    </span>
                  </div>
                  {ADMIN_CATEGORIES.map((category) => {
                    const items =
                      parsedBOM?.administrativeRequirements?.filter(
                        (item) => item.category === category,
                      ) ?? [];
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
                          {(item.maxWords || item.maxCharacters || item.maxPages) && (
                            <p className="text-xs text-muted-foreground">
                              Limits: {item.maxWords ? `${item.maxWords} words` : ""}
                              {(item.maxWords && (item.maxCharacters || item.maxPages)) ||
                              (item.maxCharacters && item.maxPages)
                                ? " · "
                                : ""}
                              {item.maxCharacters ? `${item.maxCharacters} characters` : ""}
                              {item.maxCharacters && item.maxPages ? " · " : ""}
                              {item.maxPages ? `${item.maxPages} pages` : ""}
                            </p>
                          )}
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
                        No exact application prompt was verified.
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
                        Verify exact prompt wording and rubric weights directly in the funder’s
                        official guidelines before submitting. AutoGrant will not invent missing
                        instructions.
                      </p>
                    )}
                  </div>
                )}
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
                {bom.userRequiredEvidence.length ? (
                  bom.userRequiredEvidence.map((item) => {
                    const available =
                      availableEvidenceIds.includes(item.evidenceId) ||
                      availableEvidenceIds.includes(item.autoMatchVaultTag);
                    return (
                      <div
                        key={item.evidenceId}
                        className="p-3 rounded-lg border border-border bg-background"
                      >
                        <p className="text-sm font-semibold">
                          <span className={available ? "text-success" : "text-amber-600"}>
                            {available ? "✓" : "!"}
                          </span>{" "}
                          {item.name} {item.isMandatory ? "(mandatory)" : "(requested)"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {item.reason} · {item.category.replaceAll("_", " ")}
                        </p>
                        {item.evidenceQuote && (
                          <p className="text-xs text-muted-foreground mt-1">
                            Verified source quote: “{item.evidenceQuote}”
                          </p>
                        )}
                        {item.sourceUrl && (
                          <a
                            className="text-xs text-primary underline"
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open evidence requirement source
                          </a>
                        )}
                        <p className="text-xs mt-1">
                          Required file format: {item.fileFormats?.join(", ") || "Not stated"}
                        </p>
                        <p className="text-xs mt-1">
                          {available
                            ? "Matching Vault slot or category tag found; confirm the file is the requested evidence."
                            : "Not found in the matching Vault slot or category; upload or confirm the required evidence."}
                        </p>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {parsedBOM
                      ? "The parser found no explicit evidence attachments. Check the original notice."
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
                    AI-extracted text is not an authoritative compliance determination. Confirm
                    every requirement, eligibility rule, and deadline in the current official
                    notice.
                  </p>
                )}
                {!parsedBOM && (
                  <p role="alert" className="text-[11px] text-amber-700">
                    No funder-specific prompts or rubric have been verified. Any draft is a baseline
                    only; verify exact prompt wording and rubric weights directly in the funder’s
                    official guidelines before submitting.
                  </p>
                )}
              </section>
            </div>
          ) : view === "submit" ? (
            <section className="space-y-4">
              <div className="rounded-xl border border-primary/30 bg-background p-5 space-y-3">
                <h4 className="font-bold text-sm">Submission handoff</h4>
                <p className="text-xs text-muted-foreground">
                  AutoGrant prepares the application, but you complete the funder portal and click
                  Submit. This keeps your legal identity, account, signatures, fees, and final
                  attestations under your control.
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
                    Every required document is drafted and within the notice's limits. Confirm the
                    portal's own fields, signatures and fees.
                  </p>
                )}
              </div>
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
                budgetRequired={requiredDocuments.some(
                  (document) => document.type === "budget_justification",
                )}
                noticeText={solicitationText || noticeText || ""}
                costShare={grant.costSharingRequired === true}
                portalUrl={grant.portalUrl ?? grant.officialUrl}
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
                  Submit Application on Official Portal
                </a>
              ) : (
                <p className="text-xs text-amber-700">
                  No official application URL was supplied for this draft. Confirm the source on the
                  grant listing before proceeding.
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">
                AutoGrant does not transmit applications, accept attestations, or confirm a portal
                submission. “Submit” remains the applicant’s action.
              </p>
            </section>
          ) : view === "history" ? (
            <FunderHistoryPanel grant={grant} />
          ) : view === "winners" ? (
            <section className="space-y-4">
              <div>
                <h4 className="font-bold text-sm">Public winner research</h4>
                <p className="text-xs text-muted-foreground mt-1">
                  These public stories show what the funder chose to publish, not why a winner was
                  selected. AutoGrant uses documented examples only as structural inspiration; it
                  does not treat them as a success formula.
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
            audit ? (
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
                      AutoGrant readiness check
                    </p>
                    <p className="text-4xl font-display font-bold text-primary">
                      {audit.score}
                      <span className="text-lg text-muted-foreground">/{audit.maxScore}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{audit.assessment}</p>
                  </div>
                </div>
                <div className="p-4 bg-background border border-border rounded-xl">
                  <p className="text-xs text-muted-foreground">
                    Method: the funder's published rubric is the primary score. The 5 Cs are a rapid
                    reviewer checklist. The AutoGrant modules are a secondary readiness check. This
                    is a near-final compliance and consistency review; it does not rewrite the
                    draft, score win themes, or replace an independent human reviewer. For NIH/SBIR,
                    use the funder's 1–9 criteria.
                  </p>
                </div>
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
                          {titles.map((title) => `“${title}”`).join(", ")}. Start each one with the
                          criterion and a number, so a reviewer finds it in the first minute.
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
                      Scored by the funder's published wording only. This check counts rubric terms,
                      figures and the section that answers each criterion; it can miss an answer a
                      reviewer would accept.
                    </p>
                  </div>
                ) : (
                  <div className="p-5 bg-background border border-border rounded-xl">
                    <h4 className="text-sm font-bold mb-1">The funder's own rubric</h4>
                    <p className="text-xs text-muted-foreground">
                      No published criteria were verified for this program, so each criterion cannot
                      be scored. Confirm the rubric in the funder's official guidelines.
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
                      No published rubric was verified. The funder-specific check is unavailable;
                      confirm the rubric in the official guidelines before submitting.
                    </p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {audit.fiveCs.map((item) => (
                      <div key={item.id} className="rounded-lg border border-border p-3 space-y-1">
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
                          <p className="text-[11px] text-success">No issue found by this check.</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="p-5 bg-background border border-border rounded-xl">
                  <h4 className="text-sm font-bold mb-3">Fixes Needed Before Submitting</h4>
                  <ul className="space-y-2">
                    {audit.modules
                      .flatMap((module) =>
                        module.findings.filter((finding) => redTeamFindingIsProblem(finding.code)),
                      )
                      .map((finding) => (
                        <li key={finding.code} className="text-xs text-destructive">
                          • {finding.message}
                        </li>
                      ))}
                  </ul>
                  {!audit.modules.some((module) =>
                    module.findings.some((finding) => redTeamFindingIsProblem(finding.code)),
                  ) && (
                    <p className="text-xs text-success">
                      No critical fixes detected by the deterministic audit.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <EmptyState
                icon={ClipboardCheck}
                title="No draft to audit yet"
                description="Generate or edit proposal documents to run the audit. The audit checks the funder's published rubric, the five Cs and your own facts."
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
            )
          ) : view === "documents" && busy ? (
            <div className="h-60 flex items-center justify-center gap-2 text-sm text-primary">
              <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Writing your {documentSpecs[type].label} in your voice…
            </div>
          ) : view === "documents" && current ? (
            <>
              <p className="text-xs text-muted-foreground">
                Saved to Vault as{" "}
                <span className="text-foreground font-medium">{current.fileName}</span>
              </p>
              {current.sections.map((s, i) => {
                const max =
                  solicitationWordLimits?.[s.title] ??
                  documentSpecs[type].sections.find((section) => section.title === s.title)
                    ?.maxWords;
                const wc = wordCount(s.body);
                return (
                  <details
                    key={s.title}
                    open
                    className="bg-background border border-border rounded-xl"
                  >
                    <summary className="cursor-pointer px-4 py-3 text-sm font-semibold flex justify-between">
                      <span>
                        {i + 1}. {s.title}
                      </span>
                      <span
                        className={`text-xs ${max && wc > max ? "text-destructive" : "text-muted-foreground"}`}
                      >
                        {wc}
                        {max ? ` / ${max}` : ""} words · {s.body.length} chars
                      </span>
                    </summary>
                    <div className="flex justify-end border-t border-border px-4 pt-2">
                      <button
                        type="button"
                        onClick={() => void copySection(s)}
                        className="text-xs text-primary underline"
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
                limits={noticeSectionLimits}
                prompts={noticeSectionPrompts}
                onChange={updateBody}
              />
            </>
          ) : view === "documents" ? (
            <EmptyState
              icon={FileText}
              title={`No ${documentSpecs[type].label.toLowerCase()} draft yet`}
              description={`This document has ${documentSpecs[type].sections.length} sections: ${documentSpecs[type].sections.map((s) => s.title).join(" · ")}. Generate it from your intake and Vault documents, or insert the standard template and write your own answers.`}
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
          ) : null}
        </div>
        {view === "documents" && progress?.type === type && (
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
        {view === "documents" && (
          <div className="border-t border-border px-5 py-4">
            <details>
              <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
                Full readiness interview, documents and data sources
              </summary>
              <div className="mt-3">
                <ReadinessInterview
                  stage={applicant?.lifecycleStage}
                  entityType={applicant?.entityType}
                  factsText={proofFacts}
                  onSaveFact={saveReadinessFact}
                />
              </div>
            </details>
          </div>
        )}
        {view === "documents" && (
          <div className="flex gap-3 border-t border-border p-5 flex-wrap">
            <label className="w-full space-y-1 text-xs">
              <span className="font-semibold">
                Facts and proof to use in this draft (one per line)
              </span>
              <span className="block text-muted-foreground">
                Numbers, dates, quotes and partners go to the writer as your own facts, so the draft
                states them instead of leaving a bracket. Saved on this device for this grant.
              </span>
              <textarea
                aria-label="Facts and proof to use in this draft"
                value={proofFacts}
                onChange={(event) => {
                  setProofFacts(event.target.value);
                  saveDraftFacts(grant.id, event.target.value.split("\n"));
                }}
                rows={3}
                placeholder={
                  "e.g. 2 full-time staff; $18,400 equipment quote, valid to March 2027; partner letter dated 2/2027"
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs leading-relaxed"
              />
            </label>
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
            <button
              disabled={busy || !draftGate.open || deadlinePassed}
              onClick={() => {
                if (current) {
                  trackEvent("proposal_section_regenerated", {
                    properties: draftSignal({
                      documents: Object.keys(docs).length,
                      text: draftBodies(),
                    }),
                  });
                }
                run();
              }}
              title={documentSpecs[type].label}
              className="w-full py-2.5 bg-primary text-primary-foreground font-bold rounded-lg text-sm disabled:opacity-40 sm:w-auto sm:flex-1"
            >
              {progress?.type === type && !current
                ? `Continue — section ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
                : `${current ? "Regenerate" : "Generate"} ${documentSpecs[type].label.split(" (")[0]}`}
            </button>
            <button
              disabled={busy}
              onClick={insertStandardTemplates}
              title="Fill every required section with prompts you answer yourself, so the package can be exported without the AI."
              className="w-full px-4 py-2.5 border border-border rounded-lg text-sm font-semibold disabled:opacity-40 sm:w-auto"
            >
              Insert standard templates
            </button>
            <details className="w-full">
              <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
                Save, copy or download
              </summary>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  disabled={!current || busy}
                  onClick={saveEdits}
                  className="px-4 py-2 border border-primary/50 text-primary rounded-lg text-xs font-semibold disabled:opacity-40"
                >
                  {dirty ? "Save Edits" : "Save"}
                </button>
                <button
                  disabled={!current || busy}
                  onClick={copy}
                  className="px-4 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40"
                >
                  Copy Clean Text
                </button>
                <button
                  disabled={!current || busy}
                  onClick={download}
                  className="px-4 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40"
                >
                  Download
                </button>
                <button
                  disabled={!current || busy}
                  onClick={downloadPdf}
                  className="px-4 py-2 border border-border rounded-lg text-xs font-semibold disabled:opacity-40"
                >
                  Download PDF
                </button>
              </div>
            </details>
            <label className="w-full flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={includeVaultEvidence}
                onChange={(event) => setIncludeVaultEvidence(event.target.checked)}
              />
              Include all Vault files in the ZIP (may include sensitive tax/financial records)
            </label>
            <button
              disabled={packageBusy || busy}
              onClick={exportPackage}
              className="w-full px-4 py-2.5 border border-primary/50 text-primary rounded-lg text-sm font-semibold disabled:opacity-40"
            >
              {packageBusy ? "Preparing package…" : "Export Application Package (.zip)"}
            </button>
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
            {!readiness.ready && (
              <p className="w-full text-[11px] text-amber-700">
                Export is blocked until: {readiness.blocking[0]}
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
      </div>
    </div>
  );
}
