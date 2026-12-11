/**
 * Split a saved proposal back into its headings so one section can be edited
 * without regenerating the document. The studio saves a draft as
 * "## Title\n\nBody" blocks joined by a blank line; this keeps that shape.
 */

export type DraftSectionEdit = { title: string; body: string };

const HEADING = /^##[ \t]+(.+?)[ \t]*$/u;

/** Split saved markdown into editable sections without losing the preface. */
export function splitDraftSections(text: string): DraftSectionEdit[] {
  const lines = text.replace(/\r\n?/gu, "\n").split("\n");
  const sections: DraftSectionEdit[] = [];
  let title: string | null = null;
  let body: string[] = [];

  const push = () => {
    const clean = body.join("\n").trim();
    if (title === null) {
      if (clean) sections.push({ title: "", body: clean });
      return;
    }
    sections.push({ title, body: clean });
  };

  for (const line of lines) {
    const heading = HEADING.exec(line);
    if (heading) {
      push();
      title = heading[1]!.trim();
      body = [];
    } else {
      body.push(line);
    }
  }
  push();
  return sections;
}

/** Rebuild the saved draft in the studio's own heading format. */
export function joinDraftSections(sections: readonly DraftSectionEdit[]): string {
  return sections
    .map((section) => {
      const title = section.title.trim();
      const body = section.body.trim();
      if (!title) return body;
      return body ? `## ${title}\n\n${body}` : `## ${title}`;
    })
    .filter(Boolean)
    .join("\n\n");
}
