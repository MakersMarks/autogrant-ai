export type NaicsSector = {
  readonly code: string;
  readonly label: string;
  readonly choice: string;
  readonly naics: readonly string[];
  readonly topics: readonly string[];
  readonly matchWords: readonly string[];
  readonly situations: readonly string[];
};

export const CROSS_CUTTING_SITUATIONS: readonly string[];
export const NAICS_SECTORS: readonly NaicsSector[];
export function sectorForCode(code: string | null | undefined): NaicsSector | null;
export function sectorForIndustryCode(code: string | null | undefined): NaicsSector | null;
export function coveredSituationKeys(): string[];
export function coverageProblem(
  situationKeys: readonly string[],
  gatedSituationKeys?: readonly string[],
): string | null;
