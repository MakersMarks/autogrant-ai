import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUp, Mic, Paperclip, Sparkles, X } from "lucide-react";
import { StarkMarkdown } from "@/components/autogrant/StarkMarkdown";
import { cn } from "@/lib/utils";
import {
  copilotChat,
  executeCopilotAction,
  reportCopilotDiagnostic,
  type CopilotAction,
} from "@/lib/ai/ai.functions";
import { VAULT_FILE_ACCEPT, type Grant } from "@/lib/grants";
import type { VaultUploadResult } from "@/lib/vault-intake";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { withTimeout } from "@/lib/async-timeout";
import {
  COPILOT_MISSING_REPLY_MESSAGE,
  COPILOT_ACTION_TIMEOUT_MS,
  COPILOT_TIMEOUT_MS,
  COPILOT_TIMEOUT_MESSAGE,
  friendlyClientError,
} from "@/lib/ai/client-errors";
import { DEFAULT_WORKSPACE_VIEW, viewLabel } from "@/lib/workspace-views";
import {
  createDictationRecognition,
  dictationErrorMessage,
  dictationIsSupported,
  transcriptsFromEvent,
  type DictationRecognition,
} from "@/lib/speech-dictation";

type Message = {
  role: "user" | "assistant";
  content: string;
  action?: CopilotAction;
  actionStatus?: string;
};

const COPILOT_STORAGE_KEY = "autogrant.copilot.messages.v1";
type CopilotReply = Awaited<ReturnType<typeof copilotChat>>;

/**
 * A dropped or cut-off server-function response resolves without a body, and
 * reading `.reply` on it threw a raw TypeError at the applicant. Treat any
 * value without usable reply text as a missing answer so it can be retried.
 */
function readCopilotReply(value: unknown): CopilotReply | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record["reply"] !== "string" || !record["reply"].trim()) return null;
  return value as CopilotReply;
}

/** What the transport actually returned, kept so an empty reply can be explained. */
type CopilotResponseFacts = {
  status: number | null;
  contentType: string | null;
  serialized: boolean | null;
  bytes: number | null;
  preview: string;
};

async function describeCopilotResponse(response: Response): Promise<CopilotResponseFacts> {
  let bytes: number | null = null;
  let preview = "";
  try {
    const body = await response.clone().text();
    bytes = body.length;
    // A non-JSON body is a proxy or error page, not a copilot answer; keep its
    // opening words as the clue. JSON payloads may hold chat text, so they are
    // never copied into a log.
    if (!body.trimStart().startsWith("{")) preview = body.replace(/\s+/gu, " ").slice(0, 160);
  } catch {
    // A consumed or locked body still leaves the status and headers to log.
  }
  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    serialized: response.headers.get("x-tss-serialized") === "true",
    bytes,
    preview,
  };
}

function loadStoredMessages(): Message[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(COPILOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Message => {
      if (typeof item !== "object" || item === null) return false;
      const record = item as Record<string, unknown>;
      return (
        (record["role"] === "user" || record["role"] === "assistant") &&
        typeof record["content"] === "string"
      );
    });
  } catch {
    return [];
  }
}

export function CopilotDrawer({
  isAuthenticated,
  onSignIn,
  activePage = viewLabel(DEFAULT_WORKSPACE_VIEW),
  onUploadFile,
  onActionComplete,
  onReplyComplete,
  initialQuestion,
  activeGrant,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  isAuthenticated: boolean;
  onSignIn: () => void;
  activePage?: string;
  onUploadFile: (file: File) => Promise<VaultUploadResult>;
  onActionComplete: (action: Exclude<CopilotAction, { type: "none" }>) => void;
  onReplyComplete?: () => void;
  initialQuestion?: { id: number; text: string } | undefined;
  activeGrant?: Grant | undefined;
  /** When set, the workspace header controls the panel. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The workspace header has its own Ask Stark button. */
  hideTrigger?: boolean;
}) {
  const askCopilot = useServerFn(copilotChat);
  const runAction = useServerFn(executeCopilotAction);
  const reportDiagnostic = useServerFn(reportCopilotDiagnostic);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [messages, setMessages] = useState<Message[]>(() => loadStoredMessages());
  const messagesRef = useRef<Message[]>(messages);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const actionLocks = useRef(new Set<number>());
  const [dictationSupported] = useState(() => dictationIsSupported());
  const [listening, setListening] = useState(false);
  const recognition = useRef<DictationRecognition | null>(null);
  const dictationBase = useRef("");
  const dictationFinal = useRef("");
  const lastResponse = useRef<CopilotResponseFacts | null>(null);
  const authWasConfirmed = useRef(false);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    const focus = window.requestAnimationFrame(() => messageInput.current?.focus());
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.cancelAnimationFrame(focus);
    };
  }, [open]);

  useEffect(() => {
    if (!initialQuestion) return;
    setOpen(true);
    setDraft(initialQuestion.text);
    window.requestAnimationFrame(() => messageInput.current?.focus());
  }, [initialQuestion]);

  // Closing the drawer must release the microphone, and so must unmounting.
  useEffect(() => {
    if (open) return;
    recognition.current?.abort();
    recognition.current = null;
    setListening(false);
  }, [open]);

  useEffect(() => () => recognition.current?.abort(), []);

  useEffect(() => {
    if (!isAuthenticated) {
      // The workspace can render for a moment before the saved session
      // resolves. Do not erase chat history during that gap. Only clear after
      // this drawer has seen a signed-in user and then signs out.
      if (!authWasConfirmed.current) return;
      authWasConfirmed.current = false;
      messagesRef.current = [];
      setMessages((current) => (current.length ? [] : current));
      setDraft("");
      setError("");
      actionLocks.current.clear();
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(COPILOT_STORAGE_KEY);
      }
      return;
    }
    authWasConfirmed.current = true;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(COPILOT_STORAGE_KEY, JSON.stringify(messages));
      } catch {
        // Ignore storage quota or private-mode errors.
      }
    }
  }, [isAuthenticated, messages]);

  const stopDictation = () => {
    recognition.current?.stop();
    recognition.current = null;
    setListening(false);
  };

  const toggleDictation = () => {
    if (recognition.current) {
      stopDictation();
      return;
    }
    const next = createDictationRecognition();
    if (!next) {
      setError("This browser cannot take dictation. Type your message instead.");
      return;
    }
    setError("");
    // Keep whatever was already typed and append the spoken words to it.
    dictationBase.current = draft.trim() ? `${draft.trimEnd()} ` : "";
    dictationFinal.current = "";
    next.continuous = true;
    next.interimResults = true;
    next.lang = navigator.language || "en-US";
    next.onresult = (event) => {
      const { final, interim } = transcriptsFromEvent(event);
      dictationFinal.current += final;
      setDraft(`${dictationBase.current}${dictationFinal.current}${interim}`.slice(0, 4000));
    };
    next.onerror = (event) => {
      if (event.error === "aborted") return;
      setError(dictationErrorMessage(event.error));
    };
    next.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = next;
    try {
      next.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setError("Dictation could not start. Type your message instead.");
    }
  };

  const send = async (message: string, fromUpload = false) => {
    const text = message.trim();
    if (!text || (busy && !fromUpload)) return;
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    if (recognition.current) stopDictation();
    setError("");
    setBusy(true);
    // Read from the ref so a batch of Spark attachments sends each review with
    // the earlier replies in context instead of a stale render snapshot.
    const previousMessages = messagesRef.current;
    const nextMessages: Message[] = [...previousMessages, { role: "user", content: text }];
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
    setDraft("");
    const requestReply = async () => {
      const controller = new AbortController();
      try {
        const value = await withTimeout(
          askCopilot({
            data: {
              message: text,
              messages: nextMessages.map(({ role, content }) => ({ role, content })),
              activePage,
              ...(activeGrant
                ? {
                    activeGrant: {
                      id: activeGrant.id,
                      title: activeGrant.title,
                      funder: activeGrant.funder,
                      amount: activeGrant.amount,
                      deadline: activeGrant.deadline,
                      ...(activeGrant.summaryText ? { summaryText: activeGrant.summaryText } : {}),
                      ...(activeGrant.prerequisites
                        ? { prerequisites: activeGrant.prerequisites }
                        : {}),
                      ...(activeGrant.portalUrl ? { portalUrl: activeGrant.portalUrl } : {}),
                      ...(activeGrant.guidelinesUrl
                        ? { guidelinesUrl: activeGrant.guidelinesUrl }
                        : {}),
                      ...(activeGrant.officialUrl ? { officialUrl: activeGrant.officialUrl } : {}),
                    },
                  }
                : {}),
            },
            signal: controller.signal,
            // Record the real HTTP response so an empty answer can be explained
            // instead of guessed at.
            fetch: async (input, init) => {
              const response = await fetch(input, init);
              lastResponse.current = await describeCopilotResponse(response);
              return response;
            },
          }),
          COPILOT_TIMEOUT_MS,
          COPILOT_TIMEOUT_MESSAGE,
        );
        return { value, controller };
      } catch (cause) {
        // A timed-out or failed request must not keep working in the background.
        controller.abort();
        throw cause;
      }
    };

    const logEmptyReply = (stage: "first" | "retry", value: unknown) => {
      const facts = lastResponse.current;
      const record = {
        stage,
        valueKind: value === null ? "null" : typeof value,
        keys: typeof value === "object" && value !== null ? Object.keys(value).slice(0, 20) : [],
        status: facts?.status ?? null,
        contentType: facts?.contentType ?? null,
        serialized: facts?.serialized ?? null,
        bytes: facts?.bytes ?? null,
        preview: facts?.preview ?? "",
        userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent.slice(0, 250),
      };
      // The browser copy is immediate; the server copy lands in the Worker's
      // logs so the transport cause can be found without the applicant's console.
      console.error("[stark] empty copilot reply", record);
      void reportDiagnostic({ data: record }).catch(() => undefined);
    };

    try {
      // One clean retry recovers a response that was cut off in transit instead
      // of showing the applicant a transport error for a request Stark can answer.
      const first = await requestReply();
      let reply = readCopilotReply(first.value);
      if (!reply) {
        logEmptyReply("first", first.value);
        // Cancel the abandoned attempt before asking again, so nothing is left
        // running (or streaming) behind the retry.
        first.controller.abort();
        const retry = await requestReply();
        reply = readCopilotReply(retry.value);
        if (!reply) logEmptyReply("retry", retry.value);
      }
      if (!reply) throw new Error(COPILOT_MISSING_REPLY_MESSAGE);
      const withReply: Message[] = [
        ...nextMessages,
        { role: "assistant", content: reply.reply, action: reply.action },
      ];
      messagesRef.current = withReply;
      setMessages(withReply);
      trackLovableEvent("copilot_reply_generated");
      onReplyComplete?.();
    } catch (cause) {
      setError(friendlyClientError(cause));
      // Take the failed bubble back out of the thread and put the words in the
      // box. Sending again then adds one message, not a duplicate.
      messagesRef.current = previousMessages;
      setMessages(previousMessages);
      if (!fromUpload) setDraft((current) => (current.trim() ? current : text));
    } finally {
      setBusy(false);
    }
  };

  const confirmAction = async (action: Exclude<CopilotAction, { type: "none" }>, index: number) => {
    // The action card is already the confirmation step. Native confirm() is
    // silently ignored in sandboxed preview iframes, which made the button look
    // broken, so destructive actions rely on this explicit in-app confirmation.
    if (actionLocks.current.has(index) || messages[index]?.actionStatus?.startsWith("Completed:"))
      return;
    actionLocks.current.add(index);
    setError("");
    setMessages((current) =>
      current.map((message, itemIndex) =>
        itemIndex === index ? { ...message, actionStatus: "Running…" } : message,
      ),
    );
    if (action.type === "add_budget_equipment_item") {
      setMessages((current) =>
        current.map((message, itemIndex) =>
          itemIndex === index
            ? {
                ...message,
                actionStatus: `Completed: Added ${action.itemName} to your budget worksheet.`,
              }
            : message,
        ),
      );
      onActionComplete(action);
      return;
    }
    try {
      const result = await withTimeout(
        runAction({ data: action }),
        COPILOT_ACTION_TIMEOUT_MS,
        "Stark's action timed out. Refresh the page to check whether it completed.",
      );
      setMessages((current) =>
        current.map((message, itemIndex) =>
          itemIndex === index
            ? { ...message, actionStatus: `Completed: ${result.message}` }
            : message,
        ),
      );
      onActionComplete(action);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Action failed.";
      actionLocks.current.delete(index);
      setMessages((current) =>
        current.map((message, itemIndex) =>
          itemIndex === index ? { ...message, actionStatus: `Failed: ${reason}` } : message,
        ),
      );
    }
  };

  const uploadAndReview = async (file: File): Promise<boolean> => {
    if (!isAuthenticated) {
      onSignIn();
      return false;
    }
    setError("");
    setBusy(true);
    try {
      const result = await onUploadFile(file);
      if (!result.ok) {
        if (result.reason === "cancelled") return false;
        setError(result.error ?? "The document was not added to your Vault.");
        return true;
      }
      const savedName = result.doc?.name ?? file.name;
      const identification = result.analysis
        ? ` It was identified as ${result.analysis.documentType} and saved for ${result.analysis.purpose}`
        : "";
      const request = `I added "${savedName}" to my Vault.${identification} Please review the Vault file now: summarize only facts supported by its full contents, tell me what it can be used for in a grant application, and identify any unreadable or uncertain information.`;
      setBusy(false);
      await send(request, true);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The file could not be uploaded.");
      return true;
    } finally {
      setBusy(false);
    }
  };

  const uploadAndReviewMany = async (files: File[]) => {
    for (const file of files) {
      const keepGoing = await uploadAndReview(file);
      if (!keepGoing) break;
    }
  };

  const acceptAction = (action: CopilotAction, index: number) => {
    if (action.type === "none") return null;
    const status = messages[index]?.actionStatus ?? "";
    const completed = status.startsWith("Completed:");
    const running = status === "Running…";
    let label = "Run requested action";
    if (action.type === "analyze_guidelines")
      label = "Read guidelines and save the verified checklist";
    if (action.type === "draft_summary") label = "Draft a short summary for Vault";
    if (action.type === "draft_custom_document") label = "Create document in Vault";
    if (action.type === "update_intake") label = `Update ${action.field.replaceAll("_", " ")}`;
    if (action.type === "update_business_story") label = "Update business story";
    if (action.type === "start_grant_playbook") label = "Add to tracker and open playbook";
    if (action.type === "update_location") label = "Save location";
    if (action.type === "save_application") label = "Save grant to tracker";
    if (action.type === "update_application_status") label = "Update tracker status";
    if (action.type === "remove_application") label = "Remove application from tracker";
    if (action.type === "add_budget_line_item") label = "Add budget line item";
    if (action.type === "add_budget_equipment_item") label = "Add equipment line";
    if (action.type === "edit_vault_file") label = "Revise Vault document";
    if (action.type === "update_vault_document") label = "Change Vault file name or labels";
    if (action.type === "update_settings") label = `Update ${action.field.replaceAll("_", " ")}`;
    if (action.type === "delete_vault_file") label = "Delete Vault file";
    if (action.type === "search_grants") label = "Open grant discovery";
    return (
      <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
        <p className="font-semibold">Suggested action · we need your OK</p>
        {action.type === "update_intake" && (
          <p>
            {action.field}: {action.value}
          </p>
        )}
        {action.type === "update_business_story" && (
          <p className="whitespace-pre-wrap break-words">{action.story}</p>
        )}
        {action.type === "start_grant_playbook" && (
          <div>
            <p>
              {action.title} · {action.funder}
            </p>
            <p>{action.amount}</p>
          </div>
        )}
        {action.type === "update_location" && (
          <div>
            <p>
              {[action.street, action.city, action.county, action.stateCode, action.postalCode]
                .filter(Boolean)
                .join(", ") || "Clear the selected location fields"}
            </p>
            {action.stateCode && action.county === undefined && (
              <p className="mt-1 text-warning">
                A state change clears a saved county unless you include a new one.
              </p>
            )}
          </div>
        )}
        {action.type === "save_application" && (
          <div>
            <p>
              {action.title} · {action.funder}
            </p>
            <p>{action.amount}</p>
          </div>
        )}
        {action.type === "update_application_status" && (
          <p>
            {action.applicationTitle ? `${action.applicationTitle}: ` : "Application status: "}
            {action.newStatus}
            {action.confirmationReceipt ? ` · receipt: ${action.confirmationReceipt}` : ""}
          </p>
        )}
        {action.type === "remove_application" && (
          <p>
            {action.applicationTitle ?? "Application"} · {action.applicationId}
          </p>
        )}
        {action.type === "add_budget_line_item" && (
          <div>
            <p>
              {action.category}: {action.description}
            </p>
            <p>${action.amount.toLocaleString()}</p>
          </div>
        )}
        {action.type === "add_budget_equipment_item" && (
          <div>
            <p>{action.itemName}</p>
            <p>
              {action.vendor} · quantity {action.quantity} · $
              {action.unitCost.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
            <p className="break-words">{action.priceSource}</p>
            <p className="break-all">{action.priceLink}</p>
          </div>
        )}
        {action.type === "analyze_guidelines" && (
          <p>
            {action.grantTitle} · {action.guidelinesUrl}
          </p>
        )}
        {action.type === "edit_vault_file" && <p>Instruction: {action.instruction}</p>}
        {action.type === "update_vault_document" && (
          <div className="break-words">
            <p>{action.documentName ?? "Selected Vault file"}</p>
            {action.fileName && <p>New name: {action.fileName}</p>}
            {action.slotKey && <p>New file type: {action.slotKey}</p>}
            {action.categoryTag && <p>New category: {action.categoryTag}</p>}
          </div>
        )}
        {action.type === "delete_vault_file" && (
          <p className="break-words">
            {action.documentName ?? "Selected Vault file"}{" "}
            <span className="text-slate-500">(permanent)</span>
          </p>
        )}
        {action.type === "draft_custom_document" && (
          <div>
            <p>Document: {action.title}</p>
            <p>Request: {action.request}</p>
            <p className="mt-1 text-warning">
              This is an editable draft for you to review. It is not a legal or certified filing.
            </p>
          </div>
        )}
        {action.type === "update_settings" && (
          <p>
            {action.field}: {String(action.value)}
          </p>
        )}
        <button
          type="button"
          disabled={running || completed}
          onClick={() => void confirmAction(action, index)}
          className="mt-2 rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50"
        >
          {completed
            ? "Action confirmed"
            : status.startsWith("Failed:")
              ? `Retry · ${label}`
              : `Confirm & ${label}`}
        </button>
        {status && (
          <p className="mt-1" role="status">
            {status}
          </p>
        )}
      </div>
    );
  };

  return (
    <>
      {open && (
        <section
          className="fixed bottom-3 left-3 right-3 z-50 flex h-[min(82dvh,740px)] max-h-[calc(100dvh-1.5rem)] animate-in flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.35)] backdrop-blur-xl sm:bottom-4 sm:left-auto sm:right-4 sm:h-[min(78dvh,740px)] sm:w-[min(440px,calc(100vw-2rem))]"
          aria-label="Stark AI assistant"
        >
          <header className="relative flex items-center gap-3 border-b border-border px-4 py-3.5">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-primary/15 to-transparent" />
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary font-display text-lg font-bold text-primary-foreground shadow-[0_0_24px_-4px_oklch(0.8_0.14_210/0.65)]">
              S
            </div>
            <div className="relative min-w-0 flex-1">
              <h2 className="font-display text-base font-bold leading-tight text-foreground">
                Stark
              </h2>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                Grant helper · your workspace
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Stark"
              onClick={() => setOpen(false)}
              className="relative rounded-lg border border-border p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-live="polite">
            {messages.length === 0 && (
              <div className="flex h-full flex-col justify-center gap-5 px-1">
                <div>
                  <p className="font-display text-xl font-bold text-foreground">
                    Let’s get you funded.
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    Ask me about grants, strategy or your Vault. I can also draft a document you
                    need. You will get a straight answer, not a sales pitch.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    "Find grants I actually qualify for",
                    "What’s my biggest application gap?",
                    "Review my Vault",
                    "Draft my project summary",
                    "Am I eligible for this grant?",
                    "What do I need before I apply?",
                    "How do I sound human, not like AI?",
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => {
                        if (!isAuthenticated) {
                          onSignIn();
                          return;
                        }
                        void send(suggestion);
                      }}
                      className="rounded-full border border-border bg-secondary/50 px-3 py-1.5 text-left text-[11px] text-secondary-foreground transition hover:border-primary/50 hover:bg-primary/10 hover:text-foreground"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  We ask before we change your profile, tracker or Vault.
                </p>
              </div>
            )}
            {messages.map((message, index) =>
              message.role === "user" ? (
                <div key={`${index}-user`} className="flex justify-end">
                  <article className="max-w-[85%] rounded-2xl rounded-tr-sm border border-primary/30 bg-primary/15 px-3 py-2 text-xs leading-relaxed text-foreground">
                    <p className="whitespace-pre-wrap">{message.content}</p>
                  </article>
                </div>
              ) : (
                <div key={`${index}-assistant`} className="flex gap-2">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary/15 font-display text-[11px] font-bold text-primary">
                    S
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <article className="rounded-2xl rounded-tl-sm border border-border bg-secondary/50 px-3 py-2 text-xs leading-relaxed text-secondary-foreground">
                      <StarkMarkdown text={message.content} />
                    </article>
                    {message.action && acceptAction(message.action, index)}
                  </div>
                </div>
              ),
            )}
            {busy && (
              <div className="flex items-center gap-2" role="status" aria-label="Stark is working">
                <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 font-display text-[11px] font-bold text-primary">
                  S
                </div>
                <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm border border-border bg-secondary/50 px-3 py-3">
                  {[0, 1, 2].map((dot) => (
                    <span
                      key={dot}
                      className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary"
                      style={{ animationDelay: `${dot * 140}ms` }}
                    />
                  ))}
                </div>
              </div>
            )}
            {error && (
              <p
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
              >
                {error}
              </p>
            )}
          </div>
          <div
            className="border-t border-slate-200 bg-slate-50 p-3"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (!isAuthenticated) {
                onSignIn();
                return;
              }
              const files = Array.from(event.dataTransfer.files);
              if (files.length) void uploadAndReviewMany(files);
            }}
          >
            <div className="rounded-2xl border border-slate-300 bg-white p-1.5 transition focus-within:border-teal-600 focus-within:shadow-[0_0_0_3px_rgba(15,118,110,0.15)]">
              {isAuthenticated ? (
                <form
                  className="flex items-end gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send(draft);
                  }}
                >
                  <button
                    type="button"
                    aria-label="Attach a document"
                    onClick={() => fileInput.current?.click()}
                    className="rounded-xl p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    className="sr-only"
                    accept={VAULT_FILE_ACCEPT}
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      if (files.length) void uploadAndReviewMany(files);
                      event.target.value = "";
                    }}
                  />
                  {dictationSupported && (
                    <button
                      type="button"
                      aria-label={listening ? "Stop dictation" : "Speak to Stark"}
                      aria-pressed={listening}
                      onClick={toggleDictation}
                      className={cn(
                        "rounded-xl p-2 transition",
                        listening
                          ? "bg-destructive/15 text-destructive"
                          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                      )}
                    >
                      <Mic className="h-4 w-4" />
                    </button>
                  )}
                  <textarea
                    ref={messageInput}
                    aria-label="Message Stark"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void send(draft);
                      }
                    }}
                    rows={1}
                    maxLength={4000}
                    className="max-h-28 min-w-0 flex-1 resize-none bg-transparent py-2 text-xs leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
                    placeholder="Ask Stark anything…"
                  />
                  <button
                    type="submit"
                    aria-label="Send"
                    disabled={busy || !draft.trim()}
                    className="rounded-xl bg-primary p-2 text-primary-foreground transition hover:brightness-110 disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="w-full rounded-xl bg-primary px-3 py-2.5 text-xs font-semibold text-primary-foreground"
                >
                  Sign in to chat or upload
                </button>
              )}
            </div>
            <p className="mt-2 px-1 text-[10px] leading-relaxed text-muted-foreground">
              {isAuthenticated
                ? "Press Enter to send. Press Shift+Enter for a new line. Drop a file and Stark reviews it before it goes in your Vault."
                : "Sign in to chat with Stark or upload documents to your private Vault."}
            </p>
          </div>
        </section>
      )}
      {!hideTrigger && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full bg-primary px-4 py-3 font-display text-sm font-bold text-primary-foreground shadow-[0_12px_40px_-10px_oklch(0.8_0.14_210/0.8)] transition hover:brightness-110"
        >
          {open ? <X className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
          {open ? "Close Stark" : "Chat with Stark"}
        </button>
      )}
    </>
  );
}
