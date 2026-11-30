import { describe, expect, it } from "vitest";
import {
  documentFileName,
  documentSpecs,
  documentTypes,
  isRestrictedDocumentRequest,
  parseDocument,
} from "@/lib/ai/proposal-policy";
import { parseGrantRequirementResponse } from "@/lib/ai/rfp-parser";

describe("AI-draftable grant document catalog", () => {
  it("has a complete, uniquely labeled spec for every offered document", () => {
    const labels = new Set<string>();
    for (const type of documentTypes) {
      const spec = documentSpecs[type];
      expect(spec, type).toBeDefined();
      expect(spec.label.trim(), type).not.toBe("");
      expect(spec.fileLabel.trim(), type).not.toBe("");
      expect(spec.guidance.trim(), type).not.toBe("");
      expect(spec.sections.length, type).toBeGreaterThan(0);
      expect(
        spec.sections.every((section) => section.title.trim()),
        type,
      ).toBe(true);
      expect(labels.has(spec.label), `${type} duplicates ${spec.label}`).toBe(false);
      labels.add(spec.label);
    }
  });

  it("covers the documents reviewers actually ask applicants to produce", () => {
    const required = [
      "cover_letter",
      "project_abstract",
      "statement_of_need",
      "scope_of_work",
      "logic_model",
      "evaluation_plan",
      "sustainability_plan",
      "risk_management_plan",
      "timeline_workplan",
      "key_personnel",
      "organizational_capacity",
      "budget_justification",
      "letter_of_support_template",
      "dissemination_plan",
      "funder_requested",
      "data_management_plan",
      "facilities_resources",
      "federal_biosketch",
      "financial_projections",
      "commercialization_roadmap",
      "ai_use_disclosure",
    ];
    for (const type of required) expect(documentTypes).toContain(type);
  });

  it("parses the exact numbered headings for every document type", () => {
    for (const type of documentTypes) {
      const sections = documentSpecs[type].sections;
      const text = sections
        .map((section, index) => `## ${index + 1}. ${section.title}\n\nDraft body for ${type}.`)
        .join("\n\n");
      const parsed = parseDocument(type, text);
      expect(parsed.map((section) => section.title)).toEqual(
        sections.map((section) => section.title),
      );
    }
  });

  it("keeps the one-page cover letter within a real page", () => {
    const words = documentSpecs.cover_letter.sections.reduce(
      (total, section) => total + (section.maxWords ?? 0),
      0,
    );
    expect(words).toBeGreaterThan(0);
    expect(words).toBeLessThanOrEqual(420);
  });

  it("normalizes every catalog type from an extracted solicitation", () => {
    const raw = JSON.stringify({
      aiDraftableDocuments: documentTypes.map((type) => ({
        documentType: type,
        requiredHeadings: ["Project Narrative"],
        evidenceQuote: "Submit a Project Narrative.",
      })),
    });
    const bom = parseGrantRequirementResponse({
      grantId: "1",
      grantTitle: "Test program",
      raw,
      sources: [
        {
          url: "https://example.gov/notice",
          text: "Submit a Project Narrative. Apply through the funder portal. ".repeat(3),
        },
      ],
    });
    expect(bom.aiDraftableDocuments.map((document) => document.documentType)).toEqual(
      documentTypes,
    );
  });

  it("keeps an unknown narrative document as a named funder-requested draft", () => {
    const bom = parseGrantRequirementResponse({
      grantId: "1",
      grantTitle: "Test program",
      raw: JSON.stringify({
        aiDraftableDocuments: [
          {
            documentType: "Mentoring Plan",
            requiredHeadings: ["Mentoring Plan"],
            evidenceQuote: "Submit a Mentoring Plan.",
          },
        ],
      }),
      sources: [
        {
          url: "https://example.gov/notice",
          text: "Submit a Mentoring Plan. Apply through the funder portal. ".repeat(3),
        },
      ],
    });
    expect(bom.aiDraftableDocuments).toHaveLength(1);
    expect(bom.aiDraftableDocuments[0]).toMatchObject({
      documentType: "funder_requested",
      documentTitle: "Mentoring Plan",
    });
    expect(documentFileName("funder_requested", "Acme", "Program", "Mentoring Plan")).toContain(
      "Mentoring Plan",
    );
  });

  it("verifies an explicit font size from the solicitation", () => {
    const bom = parseGrantRequirementResponse({
      grantId: "1",
      grantTitle: "Test program",
      raw: JSON.stringify({
        formatting: {
          submissionMedium: "not_stated",
          fontFamilyRequired: "Times New Roman",
          fontSizePoints: 12,
          evidenceQuote: "Use 12-point Times New Roman.",
        },
      }),
      sources: [
        {
          url: "https://example.gov/notice",
          text: "Use 12-point Times New Roman. Submit through the funder portal. ".repeat(3),
        },
      ],
    });
    expect(bom.formatting).toMatchObject({
      fontFamilyRequired: "Times New Roman",
      fontSizePoints: 12,
    });
  });

  it("keeps binding legal documents out of AI generation", () => {
    expect(isRestrictedDocumentRequest("Draft a memorandum of understanding for the partner")).toBe(
      true,
    );
    expect(isRestrictedDocumentRequest("Complete SF-424A and sign the certification")).toBe(true);
    expect(isRestrictedDocumentRequest("Draft a letter of support template for our partner")).toBe(
      false,
    );
    expect(isRestrictedDocumentRequest("Draft a project budget justification")).toBe(false);
  });
});
