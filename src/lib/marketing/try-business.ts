import { PREVIEW_BUSINESSES } from "@/lib/grants/preview-fit";
import { starterPackFor } from "@/lib/prices/starter-packs";

/**
 * The business types a visitor can pick without an account.
 *
 * Each type carries the words used to narrow the real grant list and the key of
 * its own starter pack. Built from `PREVIEW_BUSINESSES` so the two lists can
 * never drift apart. An unknown pick gets the general small-business pack,
 * never another trade's pack.
 */
export type TryBusiness = {
  key: string;
  label: string;
  words: string[];
  /** The starter pack key for this trade. */
  packIndustry: string;
};

export const TRY_BUSINESSES: TryBusiness[] = PREVIEW_BUSINESSES.map((type) => ({
  key: type.key,
  label: type.label,
  words: type.words,
  packIndustry: starterPackFor(type.key).key,
}));

export type BusinessMatchable = {
  title: string;
  summary_text?: string | null;
  funder_name?: string | null;
  funder?: string | null;
  keywords?: readonly string[] | null;
};

/**
 * Narrow a real grant list to one business type. Fewer than three matches means
 * the preview is too thin to help, so the full list comes back with
 * `narrowed: false` and the panel says why.
 */
export function pickGrantsForBusiness<T extends BusinessMatchable>(
  rows: readonly T[],
  words: readonly string[],
): { rows: T[]; narrowed: boolean } {
  if (!words.length) return { rows: [...rows], narrowed: false };
  const matches = rows.filter((row) => {
    const text =
      `${row.title} ${row.summary_text ?? ""} ${row.funder_name ?? ""} ${row.funder ?? ""} ${(row.keywords ?? []).join(" ")}`.toLowerCase();
    return words.some((word) => text.includes(word.toLowerCase()));
  });
  return matches.length >= 3
    ? { rows: matches, narrowed: true }
    : { rows: [...rows], narrowed: false };
}

export function businessTypeFor(key: string): TryBusiness {
  const found = TRY_BUSINESSES.find((type) => type.key === key.trim().toLowerCase());
  if (found) return found;
  return TRY_BUSINESSES.find((type) => type.key === "any")!;
}
