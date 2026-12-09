import { describe, expect, it } from "vitest";
import { studioTodos } from "@/lib/drafting/studio-todos";

const base = {
  noticeRead: true,
  savedRead: false,
  documents: [{ type: "institutional", label: "Project Narrative", drafted: false }],
  evidence: [],
  budgetRequired: false,
  budgetValid: false,
  factsCount: 0,
  placeholderCount: 0,
};

describe("studio todos", () => {
  it("names the unread notice as the first step", () => {
    const todos = studioTodos({ ...base, noticeRead: false });
    expect(todos[0]?.kind).toBe("notice");
    expect(todos[0]?.done).toBe(false);
    expect(todos[0]?.detail).toMatch(/standard outline/);
  });

  it("says a saved read is already done and that a re-read is only needed if the notice changed", () => {
    const todos = studioTodos({ ...base, savedRead: true });
    expect(todos[0]?.done).toBe(true);
    expect(todos[0]?.detail).toMatch(/saved copy/);
  });

  it("shows each required file with its Vault status", () => {
    const todos = studioTodos({
      ...base,
      evidence: [
        { name: "W-9", available: true },
        { name: "Certificate of Good Standing", available: false },
      ],
    });
    const evidence = todos.filter((todo) => todo.kind === "evidence");
    expect(evidence).toHaveLength(2);
    expect(evidence[0]?.done).toBe(true);
    expect(evidence[1]?.done).toBe(false);
    expect(evidence[1]?.detail).toMatch(/No matching file/);
  });

  it("lists each required document as drafted or not", () => {
    const todos = studioTodos({
      ...base,
      documents: [
        { type: "institutional", label: "Project Narrative", drafted: true },
        { type: "logic_model", label: "Logic Model", drafted: false },
      ],
    });
    const documents = todos.filter((todo) => todo.kind === "document");
    expect(documents.map((todo) => todo.done)).toEqual([true, false]);
    expect(documents[1]?.detail).toMatch(/Draft all required/);
  });

  it("asks for a budget only when the notice requires one, and says what each line needs", () => {
    expect(studioTodos(base).some((todo) => todo.kind === "budget")).toBe(false);
    const todos = studioTodos({ ...base, budgetRequired: true });
    const budget = todos.find((todo) => todo.kind === "budget");
    expect(budget?.done).toBe(false);
    expect(budget?.detail).toMatch(/vendor/);
    expect(budget?.detail).toMatch(/quote or estimate/);

    const valid = studioTodos({ ...base, budgetRequired: true, budgetValid: true });
    expect(valid.find((todo) => todo.kind === "budget")?.done).toBe(true);
  });

  it("points the founder at the facts box until a fact is typed", () => {
    expect(studioTodos(base).find((todo) => todo.kind === "facts")?.done).toBe(false);
    expect(studioTodos({ ...base, factsCount: 3 }).find((todo) => todo.kind === "facts")?.done).toBe(
      true,
    );
  });

  it("counts the placeholders still left and never marks them done", () => {
    const todos = studioTodos({ ...base, placeholderCount: 2 });
    const left = todos.find((todo) => todo.kind === "placeholders");
    expect(left?.label).toBe("2 bracketed placeholders left");
    expect(left?.done).toBe(false);
  });
});
