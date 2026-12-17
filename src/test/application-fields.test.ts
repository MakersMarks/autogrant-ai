import { describe, expect, it } from "vitest";
import { readApplicationFields } from "@/lib/grants/application-fields";
import {
  checkDocument,
  noticeDraftSections,
  requiredDocumentsFromNotice,
} from "@/lib/ai/document-standards";

const form = `
<form method="post" action="/en/projects">
  <p>Tips: Will our gift stand out? Keep this guidance in mind.</p>
  <label for="project_name">Project name</label><input id="project_name" required>
  <label for="project_description"><abbr>*</abbr> Describe your project.</label>
  <textarea id="project_description" maxlength="2000"></textarea>
  <label for="project_spending">How will you use the money?</label>
  <textarea id="project_spending" required maxlength="500"></textarea>
  <label for="project_bio">Tell us about yourself.</label>
  <textarea id="project_bio" aria-required="true" maxlength="500"></textarea>
  <label for="budget">What is your budget? Which part would the award cover?</label>
  <textarea id="budget"></textarea>
  <label for="impact">How will your project help the community?</label>
  <textarea id="impact"></textarea>
  <label for="additional">Anything else? When do you need the money?</label>
  <textarea id="additional" data-max-words="100"></textarea>
</form>`;

describe("public application form fields", () => {
  it("preserves the form order, compound questions, required status and field limits", () => {
    const fields = readApplicationFields(form);
    expect(fields?.map((field) => [field.id, field.required, field.maxCharacters])).toEqual([
      ["project_description", true, 2000],
      ["project_spending", true, 500],
      ["project_bio", true, 500],
      ["budget", false, undefined],
      ["impact", false, undefined],
      ["additional", false, undefined],
    ]);
    expect(fields?.find((field) => field.id === "budget")?.label).toBe(
      "What is your budget? Which part would the award cover?",
    );
    expect(fields?.find((field) => field.id === "additional")?.maxWords).toBe(100);
  });

  it("only drafts required responses by default and uses the field-specific limit", () => {
    const prompts = readApplicationFields(form)!.map((field) => ({
      formFieldId: field.id,
      question: field.label,
      evidenceQuote: field.label,
      isMandatory: field.required,
      ...(field.maxCharacters === undefined ? {} : { maxCharacters: field.maxCharacters }),
    }));
    const [draft] = requiredDocumentsFromNotice(
      {
        grantId: "test-grant",
        grantTitle: "Application fixture",
        formatting: { submissionMedium: "portal_text_fields" },
        aiDraftableDocuments: [],
        userRequiredEvidence: [],
        extractedPrompts: prompts,
      },
      "institutional",
      { verifiedOnly: true },
    );
    expect(draft?.type).toBe("portal_answers");
    expect(draft?.headings).toEqual(prompts.slice(0, 3).map((prompt) => prompt.question));
    expect(draft?.characterLimits["How will you use the money?"]).toBe(500);
    expect(noticeDraftSections(draft!)[1]).toEqual({
      title: "How will you use the money?",
      maxCharacters: 500,
    });
    const sections = draft!.headings.map((title) => ({
      title,
      body: title === "How will you use the money?" ? "a".repeat(501) : "A complete answer.",
    }));
    expect(
      checkDocument({ type: "portal_answers", sections, required: draft }).issues,
    ).toContainEqual(
      expect.objectContaining({
        code: "section-character-limit",
        severity: "blocking",
        message: expect.stringContaining("501 characters; the limit is 500"),
      }),
    );
  });

  it("does not promote an unrelated, incomplete or ambiguous form", () => {
    expect(readApplicationFields(form.replace("/en/projects", "/contact"))).toBeUndefined();
    expect(readApplicationFields(form.replace('for="budget"', 'for="unrelated"'))).toBeUndefined();
    expect(readApplicationFields(form + form)).toBeUndefined();
  });
});
