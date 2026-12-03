import { parseLocation } from "@/lib/grants-gov/rules";

/**
 * True when an edit changes the state but names no new city. Keeping the saved
 * city would pair it with a state it does not belong to ("Nashville, Iowa"), so
 * the caller asks for the city instead of saving the combination.
 */
export function stateChangeWithoutCity(
  savedLocation: string | null | undefined,
  update: { city?: string | undefined; stateCode?: string | undefined },
): boolean {
  if (update.city !== undefined || !update.stateCode) return false;
  const saved = parseLocation(savedLocation);
  return (
    Boolean(saved.stateCode) && saved.stateCode.toUpperCase() !== update.stateCode.toUpperCase()
  );
}
