import { describe, expect, it } from "vitest";

import { writerDraftText } from "@/lib/drafting/writer-text";

describe("writer draft text", () => {
  it("keeps the writer's unedited body after a founder edits a section", () => {
    const docs = {
      statement: {
        sections: [
          { title: "Community Need", body: "The founder added a much longer sentence here." },
        ],
      },
    };
    const text = writerDraftText(docs, (docType) =>
      docType === "statement" ? "We serve 96 families in Cedar Rapids." : undefined,
    );
    expect(text).toBe("## Community Need\nWe serve 96 families in Cedar Rapids.");
  });

  it("leaves out sections with no writer original, such as a template", () => {
    const docs = {
      statement: {
        sections: [{ title: "Community Need", body: "[Insert your answer here]" }],
      },
    };
    expect(writerDraftText(docs, () => undefined)).toBe("");
  });
});
