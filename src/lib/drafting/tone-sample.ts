/**
 * A founder's edited prose, reduced to the way they write.
 *
 * The studio sends only sections the founder changed in this session, so the
 * writer never learns from its own untouched output. A sentence that carries a
 * number, a placeholder or a heading is dropped whole: cutting a number out of a
 * sentence would leave broken grammar for the writer to copy.
 */
import { stripAiFillerForVoiceSample } from "@/lib/ai/proposal-policy";

export function toneSampleFromFounder(text: string, limit = 900): string {
  const plain = text
    .replace(/\[[^\]]*\]/gu, " ")
    .replace(/^#{1,6}\s+.*$/gmu, " ")
    .replace(/[*_`#>|]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!plain) return "";
  const sentences = plain
    .split(/(?<=[.!?])\s+/u)
    .map((sentence) => stripAiFillerForVoiceSample(sentence.trim()))
    .filter((sentence) => sentence.length >= 15 && !/\d/u.test(sentence));
  const chosen: string[] = [];
  for (const sentence of sentences) {
    const next = [...chosen, sentence].join(" ");
    if (next.length > limit) break;
    chosen.push(sentence);
  }
  const sample = chosen.join(" ").trim();
  return sample && !/[.!?]$/u.test(sample) ? `${sample}.` : sample;
}
