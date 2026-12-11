import { describe, expect, it } from "vitest";

import { joinDraftSections, splitDraftSections } from "@/lib/drafting/draft-sections";

describe("saved draft sections", () => {
  it("splits each level-two heading and keeps the body with it", () => {
    expect(
      splitDraftSections(
        "## Need\n\nWe serve 240 families.\n\n## Work plan\n\nWe will hire two staff.",
      ),
    ).toEqual([
      { title: "Need", body: "We serve 240 families." },
      { title: "Work plan", body: "We will hire two staff." },
    ]);
  });

  it("keeps a level-three heading inside its parent section", () => {
    const sections = splitDraftSections("## Plan\n\n### Steps\n\nBuy a truck.");
    expect(sections).toHaveLength(1);
    expect(sections[0]?.body).toContain("### Steps");
  });

  it("keeps text before the first heading", () => {
    expect(splitDraftSections("Opening line.\n\n## Need\n\nWe serve families.")).toEqual([
      { title: "", body: "Opening line." },
      { title: "Need", body: "We serve families." },
    ]);
  });

  it("rebuilds the studio format exactly", () => {
    const text = "## Need\n\nWe serve families.\n\n## Budget\n\nWe ask for $5,000.";
    expect(joinDraftSections(splitDraftSections(text))).toBe(text);
  });

  it("returns one untitled section when a saved draft has no headings", () => {
    expect(splitDraftSections("A saved narrative.")).toEqual([
      { title: "", body: "A saved narrative." },
    ]);
    expect(joinDraftSections(splitDraftSections("A saved narrative."))).toBe("A saved narrative.");
  });
});
