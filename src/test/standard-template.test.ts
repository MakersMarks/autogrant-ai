import { describe, expect, it } from "vitest";
import {
  SCAFFOLD_MARKER,
  SCAFFOLD_OPENING,
  isScaffoldBody,
  standardTemplate,
} from "@/lib/ai/standard-template";
import { checkPackage, requiredDocumentsFromNotice } from "@/lib/ai/document-standards";
import type { DocumentType } from "@/lib/ai/proposal-policy";

/**
 * The offline path exists so an applicant can always finish. These checks hold
 * it to the same standard as a drafted document: the scaffold is a prompt, so
 * the readiness check blocks it until the founder writes their own answer.
 */
describe("standard template fallback", () => {
  const types: DocumentType[] = [
    "executive_summary",
    "institutional",
    "letter_of_inquiry",
    "portal_answers",
  ];

  it("blocks a package that still holds the template prompt", () => {
    for (const type of types) {
      const required = requiredDocumentsFromNotice(null, type);
      const sections = standardTemplate({
        type,
        grantTitle: "Main Street Facade Improvement Grant",
        funder: "City of Madison",
      });
      const readiness = checkPackage({
        documents: { [type]: { sections } },
        required,
        hasValidBudget: false,
      });
      // The structure is complete, but a prompt is not an answer.
      expect(readiness.blocking, type).toHaveLength(sections.length);
      for (const message of readiness.blocking) {
        expect(message, type).toMatch(/unresolved placeholder/u);
      }
      expect(readiness.ready, type).toBe(false);
    }
  });

  it("still blocks after only the first sentence is deleted", () => {
    const required = requiredDocumentsFromNotice(null, "executive_summary");
    // The scaffold itself says to delete its first sentence. Doing only that
    // must not turn the rest of the prompt into an answer.
    const sections = standardTemplate({ type: "executive_summary" }).map((section) => ({
      ...section,
      body: section.body.replace(`${SCAFFOLD_OPENING} `, ""),
    }));
    const readiness = checkPackage({
      documents: { executive_summary: { sections } },
      required,
      hasValidBudget: false,
    });
    // The opening line is gone, but the prompt is still there.
    expect(readiness.ready).toBe(false);
    expect(readiness.blocking.length).toBeGreaterThan(0);
  });

  it("exports once the founder replaces the template prompt", () => {
    const required = requiredDocumentsFromNotice(null, "executive_summary");
    const sections = standardTemplate({ type: "executive_summary" }).map((section) => ({
      ...section,
      body: section.body
        .replace(
          SCAFFOLD_OPENING,
          "We serve 96 families in Cedar Rapids, Iowa, from one licensed room.",
        )
        .replace(` ${SCAFFOLD_MARKER}`, ""),
    }));
    const readiness = checkPackage({
      documents: { executive_summary: { sections } },
      required,
      hasValidBudget: false,
    });
    expect(readiness.blocking).toEqual([]);
    expect(readiness.ready).toBe(true);
  });

  it("keeps every section non-empty and marks it with the lock bracket", () => {
    const sections = standardTemplate({ type: "institutional" });
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(section.title.length).toBeGreaterThan(0);
      expect(section.body.trim().length).toBeGreaterThan(40);
      // The bracket is deliberate: it keeps an unanswered section locked.
      expect(section.body).toContain(SCAFFOLD_MARKER);
    }
  });

  it("uses the headings the notice asks for", () => {
    const sections = standardTemplate({
      type: "executive_summary",
      headings: ["Community Need", "Proposed Activities", "Budget Narrative"],
    });
    expect(sections.map((section) => section.title)).toEqual([
      "Community Need",
      "Proposed Activities",
      "Budget Narrative",
    ]);
    // Each heading gets guidance for its own topic, not one generic paragraph.
    expect(sections[0]?.body).not.toBe(sections[1]?.body);
  });
});
