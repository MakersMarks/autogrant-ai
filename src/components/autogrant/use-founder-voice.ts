import { useRef } from "react";

import {
  stripAiFillerForVoiceSample,
  type DocumentType,
} from "@/lib/ai/proposal-policy";

type Sections = ReadonlyArray<{ body: string }>;

const SENTENCE = /(?<=[.!?])\s+/u;
const voiceKey = (docType: string, index: number) => `${docType}:${index}`;

/**
 * The founder's own words, kept apart from the model's.
 *
 * The model's text is stored as the original for each section. A tone sample
 * for the next draft then holds only the sentences the founder added, scoped to
 * the document being drafted, and it survives Save: a save clears the count of
 * edited sections, not the founder's words.
 */
export function useFounderVoice() {
  /** The founder's current text for each edited section. */
  const edited = useRef(new Map<string, string>());
  /** The text the model or the template wrote for each section. */
  const generated = useRef(new Map<string, { body: string; writer: boolean }>());
  /** Sections the founder changed since the last save. */
  const touched = useRef(new Set<string>());

  return {
    /** How many sections the founder changed since the last save. */
    editedCount: () => touched.current.size,
    /** Clears that count after a save. The founder's words stay. */
    clearEditedCount: () => touched.current.clear(),

    /** One section the founder typed in. */
    recordEdit(docType: DocumentType, index: number, body: string) {
      touched.current.add(voiceKey(docType, index));
      edited.current.set(voiceKey(docType, index), body);
    },

    /**
     * Text this app wrote: a model draft or a template scaffold. It becomes the
     * original, and any older founder edit in these sections is replaced.
     */
    recordGenerated(docType: string, sections: Sections, source: "writer" | "template" = "writer") {
      sections.forEach((section, index) => {
        generated.current.set(voiceKey(docType, index), {
          body: section.body,
          writer: source === "writer",
        });
        edited.current.delete(voiceKey(docType, index));
      });
    },

    /** The unedited text the writer produced for a section, if it was a model draft. */
    writerBody(docType: string, index: number): string | undefined {
      const original = generated.current.get(voiceKey(docType, index));
      return original?.writer ? original.body : undefined;
    },

    /**
     * Sentences the founder added to this document, and only those. A sentence
     * the model already wrote is dropped, so the writer never copies itself.
     */
    toneSample(docType: DocumentType) {
      const parts: string[] = [];
      for (const [key, body] of edited.current) {
        if (!key.startsWith(`${docType}:`)) continue;
        const original = generated.current.get(key)?.body ?? "";
        const originalSentences = new Set(
          original
            .split(SENTENCE)
            .flatMap((sentence) => [
              sentence.trim().toLowerCase(),
              stripAiFillerForVoiceSample(sentence.trim()).toLowerCase(),
            ])
            .filter(Boolean),
        );
        for (const sentence of body.split(SENTENCE)) {
          // Remove AI filler terms, but keep the founder's own words and rhythm.
          const clean = stripAiFillerForVoiceSample(sentence.trim());
          if (clean && !originalSentences.has(clean.toLowerCase())) parts.push(clean);
        }
      }
      return parts.join(" ").slice(0, 2_000);
    },
  };
}
