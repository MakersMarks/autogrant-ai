import { documentSpecs, type DocumentType } from "@/lib/ai/proposal-policy";
import { splitDraftSections } from "./draft-sections";

export type RestoredSection = { title: string; body: string };
export type RestoredDraftDocument = { sections: RestoredSection[]; fileName: string };

type DraftTarget = { type: DocumentType; headings: readonly string[] };

function normalizeHeading(value: string) {
  return value
    .toLowerCase()
    .replace(/^\s*\d+[.)]\s*/u, "")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function cleanTitle(value: string, index: number) {
  const title = value.replace(/^\s*\d+[.)]\s*/u, "").trim();
  return title || `Section ${index + 1}`;
}

/**
 * Rebuild the studio's document map from a saved tracker narrative. The
 * narrative is stored as "## Heading\n\nBody" blocks joined by blank lines.
 * When the notice asks for one document, every block belongs to that document.
 * With several documents, matching headings go to their own document and any
 * unmatched blocks stay with the first document instead of being lost.
 */
export function restoreSavedDraftDocuments(
  narrative: string,
  required: readonly DraftTarget[],
  fallbackType?: DocumentType,
): Partial<Record<DocumentType, RestoredDraftDocument>> {
  const sections: RestoredSection[] = splitDraftSections(narrative)
    .map((section, index) => ({
      title: cleanTitle(section.title, index),
      body: section.body.trim(),
    }))
    .filter((section) => section.body.length > 0);
  if (!sections.length) return {};

  const docs: Partial<Record<DocumentType, RestoredDraftDocument>> = {};
  const targets = required.filter((item) => Boolean(item.type));
  if (!targets.length) {
    if (!fallbackType) return {};
    return {
      [fallbackType]: {
        sections,
        fileName: documentSpecs[fallbackType].fileLabel,
      },
    };
  }
  if (targets.length === 1) {
    return {
      [targets[0]!.type]: {
        sections,
        fileName: documentSpecs[targets[0]!.type].fileLabel,
      },
    };
  }

  const remaining = [...sections];
  let unmatchedTarget: DocumentType | undefined;
  for (const target of targets) {
    const headings = new Set(target.headings.map(normalizeHeading).filter(Boolean));
    const matched = remaining.filter((section) => headings.has(normalizeHeading(section.title)));
    if (!matched.length) continue;
    unmatchedTarget ??= target.type;
    docs[target.type] = {
      sections: matched,
      fileName: documentSpecs[target.type].fileLabel,
    };
    for (const section of matched) {
      const index = remaining.indexOf(section);
      if (index >= 0) remaining.splice(index, 1);
    }
  }
  if (remaining.length) {
    const targetType = unmatchedTarget ?? targets[0]!.type;
    docs[targetType] = {
      sections: [...(docs[targetType]?.sections ?? []), ...remaining],
      fileName: documentSpecs[targetType].fileLabel,
    };
  }
  return docs;
}
