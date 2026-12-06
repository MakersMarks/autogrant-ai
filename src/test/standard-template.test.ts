import { describe, expect, it } from "vitest";
import { standardTemplate } from "@/lib/ai/standard-template";
import { checkPackage, requiredDocumentsFromNotice } from "@/lib/ai/document-standards";
import type { DocumentType } from "@/lib/ai/proposal-policy";

/**
 * The offline path exists so an applicant can always finish and export. These
 * checks hold it to the same standard as a drafted document: it must satisfy
 * the package readiness check and must never smuggle a placeholder past it.
 */
describe("standard template fallback", () => {
  const types: DocumentType[] = [
    "executive_summary",
    "institutional",
    "letter_of_inquiry",
    "portal_answers",
  ];

  it("produces a package the standards check can export", () => {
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
      expect(readiness.blocking, type).toEqual([]);
      expect(readiness.ready, type).toBe(true);
    }
  });

  it("keeps every section non-empty and free of bracketed placeholders", () => {
    const sections = standardTemplate({ type: "institutional" });
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(section.title.length).toBeGreaterThan(0);
      expect(section.body.trim().length).toBeGreaterThan(40);
      expect(section.body).not.toMatch(/\[[^\]]*\]/u);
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
