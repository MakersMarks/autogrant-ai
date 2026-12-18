/**
 * The unedited text the writer produced for a draft.
 *
 * The learning loop reads findings from this text, never from the founder's
 * later edits. Sections with no writer original (a template placeholder) are
 * left out.
 */

export type WriterDraftDocs = Partial<
  Record<string, { sections: ReadonlyArray<{ title: string; body: string }> } | undefined>
>;

export function writerDraftText(
  docs: WriterDraftDocs,
  writerBody: (docType: string, index: number) => string | undefined,
): string {
  return Object.entries(docs)
    .flatMap(([docType, doc]) =>
      (doc?.sections ?? []).flatMap((section, index) => {
        const body = writerBody(docType, index);
        return body === undefined ? [] : [`## ${section.title}\n${body}`];
      }),
    )
    .join("\n\n");
}
