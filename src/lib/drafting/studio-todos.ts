/**
 * The steps only the founder can finish, written as a list the studio can show
 * before drafting. Everything here comes from data the studio already holds: the
 * saved read of the notice, the drafted sections, the Vault index, the budget
 * worksheet and the facts box. Nothing is guessed and nothing is invented.
 *
 * A step is "done" only when the studio can see the artifact: a read notice, a
 * matched Vault file, a drafted document, a valid budget, a typed fact, or no
 * bracketed placeholder left in the text.
 */

export type StudioTodoKind =
  | "notice"
  | "evidence"
  | "document"
  | "budget"
  | "facts"
  | "placeholders";

export type StudioTodo = {
  kind: StudioTodoKind;
  id: string;
  label: string;
  /** What to do, in the founder's own terms. */
  detail: string;
  done: boolean;
};

export function studioTodos(input: {
  noticeRead: boolean;
  savedRead: boolean;
  documents: readonly { type: string; label: string; drafted: boolean }[];
  /** Mandatory evidence items named by the notice, matched against the Vault. */
  evidence: readonly { name: string; available: boolean }[];
  budgetRequired: boolean;
  budgetValid: boolean;
  factsCount: number;
  placeholderCount: number;
}): StudioTodo[] {
  const todos: StudioTodo[] = [];

  todos.push({
    kind: "notice",
    id: "notice",
    label: "Read the official notice",
    detail: input.noticeRead
      ? input.savedRead
        ? "Read from your saved copy. Read it again if the funder changed the notice."
        : "The studio has the funder's own prompts, limits and criteria."
      : "Without a read, the draft follows a standard outline, not the funder's questions.",
    done: input.noticeRead,
  });

  for (const item of input.evidence) {
    todos.push({
      kind: "evidence",
      id: `evidence:${item.name}`,
      label: item.name,
      detail: item.available
        ? "A matching file is in your Vault. Check that it is the version the funder asks for."
        : "No matching file found in your Vault. Upload it, or confirm the notice does not require it.",
      done: item.available,
    });
  }

  for (const document of input.documents) {
    todos.push({
      kind: "document",
      id: `document:${document.type}`,
      label: document.label,
      detail: document.drafted
        ? "Drafted. Read it and replace every bracketed placeholder."
        : "Not drafted yet. Use “Draft all required” or open this document.",
      done: document.drafted,
    });
  }

  if (input.budgetRequired) {
    todos.push({
      kind: "budget",
      id: "budget",
      label: "Budget with a vendor and a quote or estimate per line",
      detail: input.budgetValid
        ? "Every cost line has a vendor and a stated basis, and the request is within the ceiling."
        : "Fill the budget worksheet, or paste a store link so the price comes from the seller. Each nonzero cost needs a vendor, a quote or estimate, a purpose and a milestone.",
      done: input.budgetValid,
    });
  }

  todos.push({
    kind: "facts",
    id: "facts",
    label: "Type the facts this draft must state",
    detail: input.factsCount
      ? `${input.factsCount} fact${input.factsCount === 1 ? "" : "s"} saved for this grant. Add any figure the draft still lacks.`
      : "Numbers, dates, partners and quotes go in “Facts and proof to use in this draft”, so the writer uses them instead of brackets.",
    done: input.factsCount > 0,
  });

  if (input.placeholderCount > 0) {
    todos.push({
      kind: "placeholders",
      id: "placeholders",
      label: `${input.placeholderCount} bracketed placeholder${input.placeholderCount === 1 ? "" : "s"} left`,
      detail:
        "Open the document and replace each bracket with a real fact, or add the fact above and draft it again.",
      done: false,
    });
  }

  return todos;
}
