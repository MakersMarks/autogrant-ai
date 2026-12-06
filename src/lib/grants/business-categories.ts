import {
  NAICS_SECTORS,
  sectorForCode,
} from "../../../supabase/functions/_shared/industry-coverage.mjs";

/**
 * The twenty NAICS sectors, as the applicant picks from them and as the
 * directory groups programs. One table drives the quiz choice, the profile
 * wording and the coverage check, so a sector added here is asked about and
 * funded in the same change.
 */
export type BusinessCategory = {
  code: string;
  label: string;
  choice: string;
  naics: string[];
  topics: string[];
  matchWords: string[];
  situations: string[];
};

export const BUSINESS_CATEGORIES: readonly BusinessCategory[] = NAICS_SECTORS.map(
  (sector) => ({
    code: sector.code,
    label: sector.label,
    choice: sector.choice,
    naics: [...sector.naics],
    topics: [...sector.topics],
    matchWords: [...sector.matchWords],
    situations: [...sector.situations],
  }),
);

/** The quiz's sector answer, in the standard federal order. */
export const BUSINESS_CATEGORY_CHOICES = BUSINESS_CATEGORIES.map((category) => ({
  value: category.code,
  label: category.choice,
}));

export function businessCategory(code: string | null | undefined): BusinessCategory | null {
  const sector = sectorForCode(code);
  if (!sector) return null;
  return BUSINESS_CATEGORIES.find((category) => category.code === sector.code) ?? null;
}

/** "44-45 - Retail Trade", for a note or profile field. */
export function businessCategoryLabel(code: string | null | undefined): string {
  const category = businessCategory(code);
  return category ? `${category.code} - ${category.label}` : "";
}
