import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { StarkMarkdown } from "@/components/autogrant/StarkMarkdown";
import { copilotChat, executeCopilotAction, type CopilotAction } from "@/lib/ai/ai.functions";
import { withTimeout } from "@/lib/async-timeout";
import {
  COPILOT_FALLBACK_MESSAGE,
  COPILOT_ACTION_TIMEOUT_MS,
  COPILOT_TIMEOUT_MESSAGE,
  COPILOT_TIMEOUT_MS,
  friendlyClientError,
} from "@/lib/ai/client-errors";
import { criterionSectionIndex, type FunderPrompt } from "@/lib/ai/proposal-policy";
import type { Grant } from "@/lib/grants";
import { documentHelp } from "@/lib/grants/document-advice";
import { einExplanation, einLabel, type EinNeed } from "@/lib/grants/grant-needs";
import type { ReadinessQuestion, ReadinessTrack } from "@/lib/drafting/readiness-interview";
import { challengeAnswer } from "@/lib/drafting/question-challenge";
import {
  starkCriterionKey,
  starkEligibilityGate,
  starkInterviewPlan,
  type StarkCriterion,
} from "@/lib/drafting/stark-interview";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  action?: CopilotAction;
  actionStatus?: string;
};

type StoredChat = {
  messages: ChatMessage[];
  handled: string[];
  /** Questions already answered in the chat but not done yet (missing files). */
  parked: string[];
};

type ChatTask = {
  id: string;
  kind: "fact" | "file";
  label: string;
  prompt: string;
  focus: { label: string; question: string };
  fileKey?: string;
  choices?: readonly string[];
  maxWords?: number;
  maxCharacters?: number;
  /** Published criteria this question answers, shown above the prompt. */
  criteria?: readonly string[];
};

const CHAT_STORAGE_PREFIX = "autogrant:stark-chat:";
const MAX_STORED_MESSAGES = 60;

/** Short, simple wording for each interview question, one at a time. */
const SIMPLE_QUESTION: Record<string, string> = {
  "need-evidence":
    "What numbers show your area needs this? Add the place and year if you know them.",
  "people-delivery": "How many people will you serve? Who will run the work each day?",
  "budget-capacity": "What is your yearly budget or revenue? What share would this grant cover?",
  "plan-risk": "What is the biggest risk? What will you do if it happens?",
  "confirmed-partners": "Which partners agreed in writing? What will each one do?",
  "legal-route":
    "How will you apply? Are you using your own group, a fiscal sponsor, or a partner?",
  "founder-proof": "What have you done that shows you can do this? Add dates and results.",
  "test-evidence": "What have you tested or sold so far? Add dates and numbers.",
  "first-year-plan": "What are your first-year costs and income? What are your main guesses?",
  "legal-status": "What is your legal status? When did you register? Do you have an EIN?",
  "trading-history": "When did you start selling? What has changed since then?",
  "customer-evidence": "What sales or customers can you show? Add the period and numbers.",
  "operating-history":
    "How many years have you run? What were sales and costs in each of the last three years?",
  outcomes:
    "What changed for the people you serve? Add the number, period, and how you measured it.",
  "financial-documents": "Which financial papers can you share today?",
  "indirect-match": "What indirect rate will you use? What match is confirmed in writing?",
};

const HELP_PATTERN =
  /\b(?:i\s*)?(?:do(?:n't| not)\s+know|don'?t know|not sure|unsure|no idea|idk|no clue|dunno|can'?t find)\b/iu;
const NO_FILE_PATTERN = /^(?:no|nope|not yet|i don'?t have|i do not have|none|no i don'?t)\b/iu;
const LACK_PATTERN =
  /\b(?:do(?:n't| not)\s+have|haven'?t\s+got|have\s+no|without\s+(?:a|an|the)|not\s+yet)\b/iu;
const LINK_PATTERN =
  /\b(?:link|url|website|web\s?page|where\s+(?:can|do|to)|how\s+(?:do|to|can)|show\s+me|send\s+(?:it|me)|find\s+it|get\s+it)\b/iu;
const HAS_FILE_PATTERN =
  /^(?:yes|yeah|yep|i do|got it)\b|\bi\s+(?:have|got|already have|can get|can provide)\b|\bit(?:'s| is) in my vault\b|\bi\s+(?:added|uploaded)\s+it\b/iu;

/** Plain reply when a founder does not have a file: what to do, a real link, and what the grant needs. */
function fileHelpReply(
  task: ChatTask,
  uploads: readonly { name: string; mandatory: boolean; inVault: boolean }[],
  writes: readonly { name: string; drafted: boolean }[],
): string {
  const help = documentHelp(task.fileKey ?? task.label);
  const lines = [`That is OK. You do not have this file yet: ${task.label}.`];
  if (help) {
    lines.push(help.advice, help.alternative);
    for (const link of help.links) lines.push(`${link.label}: ${link.url}`);
  } else {
    lines.push("I do not know the best place to get this file from the listing.");
  }
  const neededFiles = [
    ...new Set(uploads.filter((item) => item.mandatory).map((item) => item.name)),
  ];
  if (neededFiles.length > 0) {
    lines.push(
      `To apply for this grant, you need these files from you: ${neededFiles.join(", ")}.`,
    );
  }
  if (writes.length > 0) {
    lines.push(
      `AutoGrant writes these documents for you: ${writes.map((item) => item.name).join(", ")}.`,
    );
  }
  lines.push(
    "I can help you get this file. If you have a place to get it, tell me where and I can check that page.",
  );
  lines.push(
    "Upload it to your Vault when you have it. I will not mark it done until it is in your Vault.",
  );
  return lines.join("\n\n");
}

/** Plain reply when the founder says they do not have an EIN. */
function missingEinReply(
  uploads: readonly { name: string; mandatory: boolean; inVault: boolean }[],
  writes: readonly { name: string; drafted: boolean }[],
): string {
  const help = documentHelp("ein");
  const lines = ["That is OK. You do not have an EIN yet.", "The IRS gives an EIN at no cost."];
  for (const link of help?.links ?? []) lines.push(`${link.label}: ${link.url}`);
  const neededFiles = [
    ...new Set(uploads.filter((item) => item.mandatory).map((item) => item.name)),
  ];
  if (neededFiles.length > 0) {
    lines.push(
      `To apply for this grant, you need these files from you: ${neededFiles.join(", ")}.`,
    );
  }
  if (writes.length > 0) {
    lines.push(
      `AutoGrant writes these documents for you: ${writes.map((item) => item.name).join(", ")}.`,
    );
  }
  lines.push(
    "I can help you get an EIN. If you have a place to get it, tell me where and I can check that page.",
  );
  return lines.join("\n\n");
}

function chatStorageKey(grantId: string): string {
  return `${CHAT_STORAGE_PREFIX}${grantId}`;
}

function loadStoredChat(key: string): StoredChat {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { messages: [], handled: [], parked: [] };
    const parsed = JSON.parse(raw) as { messages?: unknown; handled?: unknown; parked?: unknown };
    const messages: ChatMessage[] = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter(
            (item): item is ChatMessage =>
              Boolean(item) &&
              typeof item === "object" &&
              ((item as ChatMessage).role === "user" ||
                (item as ChatMessage).role === "assistant") &&
              typeof (item as ChatMessage).content === "string",
          )
          .slice(-MAX_STORED_MESSAGES)
          .map((item) => ({
            role: item.role,
            content: item.content.slice(0, 4000),
            ...(item.action ? { action: item.action } : {}),
            ...(item.actionStatus && !item.actionStatus.startsWith("Running")
              ? { actionStatus: item.actionStatus }
              : {}),
          }))
      : [];
    const handled = Array.isArray(parsed.handled)
      ? parsed.handled.filter((item): item is string => typeof item === "string").slice(-40)
      : [];
    const parked = Array.isArray(parsed.parked)
      ? parsed.parked.filter((item): item is string => typeof item === "string").slice(-40)
      : [];
    return { messages, handled, parked };
  } catch {
    return { messages: [], handled: [], parked: [] };
  }
}

function saveStoredChat(key: string, chat: StoredChat): void {
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        messages: chat.messages.slice(-MAX_STORED_MESSAGES),
        handled: chat.handled.slice(-40),
        parked: chat.parked.slice(-40),
      }),
    );
  } catch {
    // Keep the chat in memory if the browser blocks storage.
  }
}

function safeUrl(url: string | undefined): string | undefined {
  return url && /^https?:\/\//iu.test(url) ? url : undefined;
}

function actionNote(action: CopilotAction): string {
  if (action.type === "draft_custom_document") return `Draft “${action.title}” in your Vault.`;
  if (action.type === "draft_summary") return "Draft a short summary for your Vault.";
  if (action.type === "analyze_guidelines")
    return `Read the official guidelines for ${action.grantTitle}.`;
  if (action.type === "edit_vault_file") return "Revise a Vault file.";
  if (action.type === "update_vault_document") return "Change a Vault file name or label.";
  if (action.type === "delete_vault_file") return "Delete a Vault file.";
  if (action.type === "save_application") return `Save ${action.title} to your tracker.`;
  if (action.type === "add_budget_line_item") return "Add a budget line item.";
  if (action.type === "search_grants") return "Open grant discovery.";
  return "Run Stark's suggestion.";
}

/**
 * Stark's small chat box in the bottom-right corner of the studio.
 * When the founder is not ready, a short hello bubble pops up. Clicking it opens
 * a compact chat. Stark introduces himself the first time, then asks simple
 * questions one at a time. If the founder does not know an answer, he says it is
 * okay and helps them find it. The grant needs sheet goes with each request so
 * he answers from this grant's own listing and the Vault, never from a guess.
 */
export function StarkStudioChat({
  open,
  onOpen,
  onClose,
  needsAttention,
  grant,
  track,
  factsText,
  evidenceText,
  onSaveFact,
  criteria,
  sourceQuestions,
  prompts,
  ein,
  info,
  uploads,
  writes,
  vaultFiles,
  onSaved,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  needsAttention: boolean;
  grant: Grant;
  track: ReadinessTrack;
  factsText: string;
  /** Profile, budget and Vault evidence, checked before Stark asks again. */
  evidenceText?: string | undefined;
  onSaveFact: (label: string, answer: string) => void;
  criteria?: readonly StarkCriterion[] | undefined;
  sourceQuestions?: readonly string[] | undefined;
  prompts?: readonly FunderPrompt[] | undefined;
  ein: EinNeed;
  info: readonly { label: string; detail: string }[];
  uploads: readonly {
    key: string;
    name: string;
    mandatory: boolean;
    inVault: boolean;
  }[];
  writes: readonly { name: string; drafted: boolean }[];
  vaultFiles: readonly string[];
  onSaved?: (() => void) | undefined;
}) {
  const askCopilot = useServerFn(copilotChat);
  const runAction = useServerFn(executeCopilotAction);
  const storageKey = chatStorageKey(grant.id);
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => loadStoredChat(storageKey).messages,
  );
  const [handled, setHandled] = useState<string[]>(() => loadStoredChat(storageKey).handled);
  const [parked, setParked] = useState<string[]>(() => loadStoredChat(storageKey).parked);
  const [hiddenPromptId, setHiddenPromptId] = useState<string | null>(null);
  /** An answer Stark challenged once; a repeat or "save anyway" keeps it. */
  const [pendingChallenge, setPendingChallenge] = useState<{
    taskId: string;
    text: string;
  } | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const missingUploads = useMemo(
    () => uploads.filter((item) => item.mandatory && !item.inVault),
    [uploads],
  );
  const gate = useMemo(() => starkEligibilityGate({ track, factsText }), [track, factsText]);
  const plan = useMemo(
    () =>
      starkInterviewPlan({
        track,
        factsText,
        ...(criteria ? { criteria } : {}),
        ...(evidenceText ? { evidenceText } : {}),
      }),
    [track, factsText, criteria, evidenceText],
  );

  const orderedTasks = useMemo<ChatTask[]>(() => {
    const factTasks: ChatTask[] = [];
    const seen = new Set<string>();
    const addQuestion = (
      question: ReadinessQuestion & {
        maxWords?: number;
        maxCharacters?: number;
        matchedCriteria?: readonly StarkCriterion[];
      },
      matchedCriteria?: readonly StarkCriterion[],
    ) => {
      if (seen.has(question.id)) return;
      seen.add(question.id);
      const matched = matchedCriteria ?? question.matchedCriteria ?? [];
      factTasks.push({
        id: `fact:${question.id}`,
        kind: "fact",
        label: question.label,
        prompt: SIMPLE_QUESTION[question.id] ?? question.question,
        focus: { label: question.label, question: question.question },
        ...(matched.length ? { criteria: matched.map((item) => item.criterion) } : {}),
        ...(question.kind === "choice" && question.choices?.length
          ? { choices: question.choices }
          : {}),
        ...(question.maxWords === undefined ? {} : { maxWords: question.maxWords }),
        ...(question.maxCharacters === undefined ? {} : { maxCharacters: question.maxCharacters }),
      });
    };
    const sources = sourceQuestions ?? [];
    const coveredCriteria = new Set<string>();
    if (sources.length > 0) {
      const sourceTexts = sources.map((question) => question.trim());
      const matchedBySource = new Map<number, StarkCriterion[]>();
      for (const criterion of criteria ?? []) {
        const owner = criterionSectionIndex(sourceTexts, criterion.criterion);
        if (owner < 0) continue;
        matchedBySource.set(owner, [...(matchedBySource.get(owner) ?? []), criterion]);
        coveredCriteria.add(starkCriterionKey(criterion.criterion));
      }
      sources.forEach((question, index) => {
        const sourcePrompt = (prompts ?? []).find(
          (item) => item.question.trim() === question.trim(),
        );
        addQuestion(
          {
            id: `notice:${question}`,
            label: question,
            question,
            help: "The funder asks for this response.",
            placeholder: "Your answer",
            kind: "text",
            ...(sourcePrompt?.maxWords === undefined ? {} : { maxWords: sourcePrompt.maxWords }),
            ...(sourcePrompt?.maxCharacters === undefined
              ? {}
              : { maxCharacters: sourcePrompt.maxCharacters }),
          },
          matchedBySource.get(index),
        );
      });
    }
    const hasCriteria = (criteria?.length ?? 0) > 0;
    for (const question of plan.questions) {
      if (sources.length === 0) {
        // Before a notice is read there are no criteria to ask about, so the
        // chat does not start a generic legal interview on its own.
        if (hasCriteria) addQuestion(question);
        continue;
      }
      // With funder questions already in the queue, add only the plan's
      // criterion questions that no source question covers.
      if (
        question.matchedCriteria.length > 0 &&
        question.matchedCriteria.some(
          (criterion) => !coveredCriteria.has(starkCriterionKey(criterion.criterion)),
        )
      ) {
        addQuestion(question);
      }
    }
    const fileTasks: ChatTask[] = missingUploads.map((item) => ({
      id: `file:${item.name}`,
      kind: "file",
      label: item.name,
      prompt: `This grant asks for a ${item.name}. Do you have one you can add to your Vault?`,
      focus: {
        label: item.name,
        question: `The grant asks for ${item.name}. The founder may not have it yet.`,
      },
      fileKey: item.key,
    }));
    return [...fileTasks, ...factTasks];
  }, [plan.questions, missingUploads, sourceQuestions, prompts, criteria]);

  const pendingTasks = orderedTasks.filter(
    (task) => !handled.includes(task.id) && !parked.includes(task.id),
  );
  const activeTask = pendingTasks[0] ?? null;
  const showTaskPrompt = Boolean(activeTask && hiddenPromptId !== activeTask.id);
  const tasksTotal = orderedTasks.length;
  const inputWords = input.trim() ? input.trim().split(/\s+/u).length : 0;
  const inputOverLimit = Boolean(
    activeTask?.kind === "fact" &&
    ((activeTask.maxWords !== undefined && inputWords > activeTask.maxWords) ||
      (activeTask.maxCharacters !== undefined && input.length > activeTask.maxCharacters)),
  );

  useEffect(() => {
    saveStoredChat(storageKey, { messages, handled, parked });
  }, [storageKey, messages, handled, parked]);

  // A file task is done only when the file is actually in the Vault. Old
  // browser history that marked a file done without an upload is cleared here.
  useEffect(() => {
    const inVaultIds = new Set(
      uploads.filter((item) => item.mandatory && item.inVault).map((item) => `file:${item.name}`),
    );
    setHandled((current) => {
      const kept = current.filter((id) => !id.startsWith("file:") || inVaultIds.has(id));
      const next = [...kept];
      for (const id of inVaultIds) if (!next.includes(id)) next.push(id);
      return next.length === current.length && next.every((id, index) => id === current[index])
        ? current
        : next;
    });
  }, [uploads]);

  useEffect(() => {
    setHiddenPromptId(null);
    setPendingChallenge(null);
  }, [activeTask?.id]);

  useEffect(() => {
    if (!open) return;
    setMessages((current) => {
      if (current.length > 0) return current;
      const lines = [
        `Hey, I am Stark. I am your grant helper. You picked ${grant.title}. I can help you apply.`,
      ];
      if (missingUploads.length > 0) {
        lines.push("I checked your Vault. This grant asks for some files that are not there yet.");
      } else if (tasksTotal > 0) {
        lines.push(
          "I checked your Vault. I need a few facts from you before I write. They help us give you the best chance.",
        );
      } else {
        lines.push("I checked your Vault. Things look good so far.");
      }
      lines.push(
        "Let's go one question at a time. If you do not know an answer, that is okay. I will help you find it.",
      );
      return lines.map((content) => ({ role: "assistant" as const, content }));
    });
  }, [open, grant.id, grant.title, missingUploads.length, tasksTotal]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo?.({ top: scrollRef.current.scrollHeight });
  }, [open, messages.length, activeTask?.id, busy]);

  const activeGrant = {
    id: grant.id,
    title: grant.title,
    funder: grant.funder,
    amount: grant.amount,
    deadline: grant.deadline,
    ...(grant.summaryText ? { summaryText: grant.summaryText } : {}),
    ...(grant.prerequisites ? { prerequisites: grant.prerequisites } : {}),
    ...(safeUrl(grant.portalUrl) ? { portalUrl: safeUrl(grant.portalUrl) } : {}),
    ...(safeUrl(grant.guidelinesUrl) ? { guidelinesUrl: safeUrl(grant.guidelinesUrl) } : {}),
    ...(safeUrl(grant.officialUrl) ? { officialUrl: safeUrl(grant.officialUrl) } : {}),
  };

  const studioContext = (focus?: { label: string; question: string }) => ({
    einStatus: ein.status,
    einLabel: einLabel(ein.status),
    einExplanation: einExplanation(ein),
    ...(info.length
      ? { info: info.map((item) => ({ label: item.label, detail: item.detail })) }
      : {}),
    ...(writes.length
      ? {
          autoGrantWrites: writes.map((item) => ({
            name: item.name,
            drafted: item.drafted,
          })),
        }
      : {}),
    filesToUpload: uploads.map((item) => ({
      name: item.name,
      mandatory: item.mandatory,
      inVault: item.inVault,
    })),
    ...(vaultFiles.length ? { vaultFiles: vaultFiles.slice(0, 200) } : {}),
    ...(sourceQuestions?.length ? { funderQuestions: sourceQuestions.slice(0, 40) } : {}),
    ...(criteria?.length
      ? {
          criteria: criteria.slice(0, 60).map((item) => ({
            criterion: item.criterion,
            ...(item.weightPercent === undefined ? {} : { weightPercent: item.weightPercent }),
          })),
        }
      : {}),
    ...(focus ? { focusQuestion: focus.question.slice(0, 1000) } : {}),
  });

  const askStark = async (
    clean: string,
    displayMessages: ChatMessage[],
    historyMessages: ChatMessage[],
    focus?: { label: string; question: string },
  ) => {
    if (busy) return;
    setBusy(true);
    setMessages(displayMessages);
    try {
      const reply = await withTimeout(
        askCopilot({
          data: {
            message: clean,
            messages: historyMessages.map(({ role, content }) => ({ role, content })),
            activePage: "Proposal studio",
            activeGrant,
            studio: studioContext(focus),
          },
        }),
        COPILOT_TIMEOUT_MS,
        COPILOT_TIMEOUT_MESSAGE,
      );
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: reply.reply,
          ...(reply.action && reply.action.type !== "none" ? { action: reply.action } : {}),
        },
      ]);
    } catch (error) {
      const note = friendlyClientError(error, COPILOT_FALLBACK_MESSAGE);
      setMessages((current) => [...current, { role: "assistant", content: note }]);
    } finally {
      setBusy(false);
    }
  };

  const park = (id: string) => {
    setParked((current) => (current.includes(id) ? current : [...current, id]));
  };

  const send = (raw: string) => {
    const clean = raw.replace(/\s+/gu, " ").trim();
    if (!clean || busy) return;
    const task = activeTask;
    const dontKnow = HELP_PATTERN.test(clean);
    const saysLack = LACK_PATTERN.test(clean);
    const asking = /\?/u.test(clean);
    if (
      task?.kind === "fact" &&
      !dontKnow &&
      !saysLack &&
      !asking &&
      ((task.maxWords !== undefined && raw.trim().split(/\s+/u).length > task.maxWords) ||
        (task.maxCharacters !== undefined && raw.length > task.maxCharacters))
    )
      return;
    setInput("");
    const prior = messages;
    const userMessage: ChatMessage = { role: "user", content: clean };
    const base = [...prior, userMessage];
    if (!task) {
      void askStark(clean, base, base);
      return;
    }
    if (task.kind === "file") {
      if (dontKnow || saysLack || NO_FILE_PATTERN.test(clean) || LINK_PATTERN.test(clean)) {
        park(task.id);
        setMessages([
          ...base,
          { role: "assistant", content: fileHelpReply(task, uploads, writes) },
        ]);
        return;
      }
      if (HAS_FILE_PATTERN.test(clean)) {
        park(task.id);
        setMessages([
          ...base,
          {
            role: "assistant",
            content:
              "Great. Upload it to your Vault. I will mark it done only when I see it there.",
          },
        ]);
        return;
      }
      setHiddenPromptId(task.id);
      void askStark(clean, base, base, task.focus);
      return;
    }
    if (saysLack && /\b(?:ein|employer identification number)\b/iu.test(clean)) {
      setHiddenPromptId(task.id);
      setMessages([...base, { role: "assistant", content: missingEinReply(uploads, writes) }]);
      return;
    }
    if (dontKnow || saysLack) {
      setHiddenPromptId(task.id);
      const display = [
        ...base,
        { role: "assistant" as const, content: "That is OK. Let me help you find it." },
      ];
      void askStark(clean, display, base, task.focus);
      return;
    }
    if (!asking) {
      const pending = pendingChallenge?.taskId === task.id ? pendingChallenge : null;
      const confirms = pending !== null && /^(?:save anyway|save it|keep it)\b/iu.test(clean);
      const repeats = pending !== null && clean.toLowerCase() === pending.text.toLowerCase();
      const answerText = confirms ? pending.text : clean;
      const wordCount = answerText.split(/\s+/u).filter(Boolean).length;
      const challenged =
        confirms || repeats
          ? null
          : (challengeAnswer(answerText) ??
            (!task.choices?.length && wordCount < 3
              ? {
                  ask: "Add the real detail. A number, date or named partner is stronger than a word.",
                }
              : null));
      if (challenged) {
        setPendingChallenge({ taskId: task.id, text: answerText });
        setHiddenPromptId(null);
        setMessages([
          ...base,
          {
            role: "assistant",
            content: `Stark asks: ${challenged.ask} Answer again with the detail, or type “save anyway” to keep this answer.`,
          },
        ]);
        return;
      }
      setPendingChallenge(null);
      // Prompt labels can be long; keep the label in one fact line and keep
      // room for the answer under the shared 2,000-character line cap.
      const rawLabel = task.label.replace(/:/gu, " — ");
      const savedLabel = rawLabel.length > 180 ? `${rawLabel.slice(0, 177).trimEnd()}...` : rawLabel;
      onSaveFact(savedLabel, answerText.slice(0, Math.max(200, 2000 - savedLabel.length - 2)));
      setHandled((current) => (current.includes(task.id) ? current : [...current, task.id]));
      setHiddenPromptId(null);
      setMessages([...base, { role: "assistant", content: "Thanks. I saved that." }]);
      return;
    }
    setHiddenPromptId(task.id);
    void askStark(clean, base, base, task.focus);
  };

  const confirmAction = async (action: CopilotAction, index: number) => {
    if (action.type === "none") return;
    const status = messages[index]?.actionStatus ?? "";
    if (status.startsWith("Running") || status.startsWith("Done:")) return;
    setMessages((current) =>
      current.map((message, itemIndex) =>
        itemIndex === index ? { ...message, actionStatus: "Running…" } : message,
      ),
    );
    try {
      const result = await withTimeout(
        runAction({ data: action }),
        COPILOT_ACTION_TIMEOUT_MS,
        "That action took too long. Refresh the page to check it.",
      );
      setMessages((current) =>
        current.map((message, itemIndex) =>
          itemIndex === index ? { ...message, actionStatus: `Done: ${result.message}` } : message,
        ),
      );
      toast.success("Stark finished that change.");
      onSaved?.();
    } catch (error) {
      setMessages((current) =>
        current.map((message, itemIndex) =>
          itemIndex === index
            ? {
                ...message,
                actionStatus: `Could not run: ${
                  error instanceof Error ? error.message : "Unknown error."
                }`,
              }
            : message,
        ),
      );
    }
  };

  return (
    <div
      className={
        open
          ? "pointer-events-none absolute bottom-3 right-3 z-30 flex w-[min(380px,calc(100vw-1.5rem))] flex-col items-end gap-2"
          : "pointer-events-none absolute bottom-3 right-3 z-30 flex w-[min(380px,calc(100vw-1.5rem))] flex-col items-end gap-2 max-sm:static max-sm:z-auto max-sm:w-full max-sm:max-w-none max-sm:border-t max-sm:border-border max-sm:bg-card max-sm:px-3 max-sm:py-2"
      }
    >
      {open ? (
        <section
          role="dialog"
          aria-label="Chat with Stark"
          className="pointer-events-auto flex h-[min(72vh,560px)] w-full flex-col overflow-hidden rounded-2xl border border-primary/40 bg-card shadow-2xl"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary font-display text-sm font-bold text-primary-foreground">
              S
            </span>
            <div className="min-w-0 flex-1">
              <h4 className="font-display text-sm font-bold">Stark</h4>
              <p className="text-[11px] text-muted-foreground">Grant helper</p>
            </div>
            <button
              type="button"
              aria-label="Close Stark"
              onClick={onClose}
              className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3"
            aria-live="polite"
          >
            {messages.map((message, index) =>
              message.role === "user" ? (
                <div key={`${index}-user`} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-xs text-primary-foreground">
                    {message.content}
                  </p>
                </div>
              ) : (
                <div key={`${index}-assistant`} className="space-y-1.5">
                  <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-border bg-secondary/40 px-3 py-2 text-xs leading-relaxed">
                    <StarkMarkdown text={message.content} />
                  </div>
                  {message.action && message.action.type !== "none" && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                      <p className="font-semibold">Stark can do this for you</p>
                      <p className="mt-0.5">{actionNote(message.action)}</p>
                      <button
                        type="button"
                        disabled={
                          message.actionStatus?.startsWith("Running") ||
                          message.actionStatus?.startsWith("Done:")
                        }
                        onClick={() => void confirmAction(message.action!, index)}
                        className="mt-2 rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        Yes, do that
                      </button>
                      {message.actionStatus && (
                        <p className="mt-1" role="status">
                          {message.actionStatus}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ),
            )}
            {busy && (
              <p role="status" className="text-[11px] text-muted-foreground">
                Stark is typing…
              </p>
            )}
            {activeTask && showTaskPrompt && (
              <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-primary/30 bg-primary/5 px-3 py-2 text-xs leading-relaxed">
                <StarkMarkdown text={activeTask.prompt} />
                {activeTask.criteria?.length ? (
                  <p className="mt-1 text-[11px] font-medium text-primary">
                    Funder criterion: {activeTask.criteria.join(" / ")}
                  </p>
                ) : null}
              </div>
            )}
            {!activeTask && messages.length > 0 && !busy && (
              <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-border bg-secondary/40 px-3 py-2 text-xs leading-relaxed">
                {missingUploads.length > 0
                  ? `I still need these files in your Vault: ${missingUploads.map((item) => item.name).join(", ")}. I will not mark them done until I see them there.`
                  : !sourceQuestions?.length && !gate.open
                    ? "I still need a confirmed answer before I can help you draft. You can tell me when you know it."
                    : "That is all I need for now. Thank you. You can keep going in your studio."}
              </div>
            )}
          </div>
          <form
            className="shrink-0 border-t border-border bg-card p-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              send(input);
            }}
          >
            {activeTask && showTaskPrompt && activeTask.choices?.length ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {activeTask.choices.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    disabled={busy}
                    onClick={() => send(choice)}
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-secondary disabled:opacity-40"
                  >
                    {choice}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="flex items-end gap-2">
              <textarea
                aria-label="Message Stark"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    if (!inputOverLimit) send(input);
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder={activeTask ? "Type your answer" : "Ask Stark a question"}
                className="min-h-[38px] min-w-0 flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busy || !input.trim() || inputOverLimit}
                className="rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
              >
                Send
              </button>
            </div>
            {activeTask &&
              showTaskPrompt &&
              activeTask.kind === "fact" &&
              (activeTask.maxWords !== undefined || activeTask.maxCharacters !== undefined) && (
                <p
                  role="status"
                  className={`mt-1.5 text-[11px] ${
                    inputOverLimit ? "font-semibold text-destructive" : "text-muted-foreground"
                  }`}
                >
                  {inputWords}
                  {activeTask.maxWords === undefined ? "" : ` / ${activeTask.maxWords}`} words ·{" "}
                  {input.length}
                  {activeTask.maxCharacters === undefined
                    ? ""
                    : ` / ${activeTask.maxCharacters}`}{" "}
                  characters{inputOverLimit ? " · over the funder's limit" : ""}
                </p>
              )}
            {activeTask && showTaskPrompt && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  send(activeTask.kind === "file" ? "I do not have it" : "I do not know")
                }
                className="mt-2 rounded-full border border-primary/40 bg-primary/5 px-3 py-1 text-[11px] font-semibold text-primary disabled:opacity-40"
              >
                {activeTask.kind === "file" ? "I don't have it" : "I don't know"}
              </button>
            )}
          </form>
        </section>
      ) : (
        <div className="pointer-events-auto flex flex-col items-end gap-2 max-sm:w-full max-sm:flex-row max-sm:items-center max-sm:justify-between">
          {needsAttention && (
            <button
              type="button"
              onClick={onOpen}
              className="max-w-full rounded-2xl rounded-br-sm border border-primary/40 bg-card px-3.5 py-2.5 text-left text-xs font-semibold shadow-lg max-sm:flex-1 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none"
            >
              Hey, let's talk. I need some information.
            </button>
          )}
          <button
            type="button"
            onClick={onOpen}
            className="flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-xl max-sm:shrink-0 max-sm:shadow-md"
          >
            <Sparkles className="h-4 w-4" />
            Chat with Stark
          </button>
        </div>
      )}
    </div>
  );
}
