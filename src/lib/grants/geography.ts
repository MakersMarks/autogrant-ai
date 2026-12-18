import type { UnifiedGrant } from "@/lib/grants";
import {
  parseLocation,
  placeNameMatches,
  stateCodeFromLocation,
  stateFromLocation,
  type ParsedLocation,
} from "@/lib/grants-gov/rules";

/**
 * Corporate and foundation directories are not covered by the state/local
 * registry filters, so restricted national programs (for example, a grant open
 * only to New England states) need the same geographic check before they are
 * shown to a user.
 */
export function grantMatchesState(
  grant: Pick<UnifiedGrant, "geographicScope">,
  stateCode: string,
): boolean {
  const allowed = grant.geographicScope.allowedStates;
  if (!allowed?.length) return true;
  const state = (stateCodeFromLocation(stateCode) || stateCode.trim()).toUpperCase();
  if (!state) return true;
  const stateName = stateFromLocation(stateCode)?.toLowerCase() ?? "";
  return allowed.some((value) => {
    const normalized = value.trim();
    return (
      normalized.toUpperCase() === state || (!!stateName && normalized.toLowerCase() === stateName)
    );
  });
}

/**
 * Full location check for the grant feed: state first, then municipal/county
 * restrictions declared by the program. Unknown city/county never disqualifies
 * a grant; a known mismatch does.
 */
export function grantMatchesLocation(
  grant: Pick<UnifiedGrant, "geographicScope">,
  location: string | ParsedLocation | null | undefined,
): boolean {
  const parsed =
    typeof location === "object" && location !== null ? location : parseLocation(location);
  const scope = grant.geographicScope;
  const allowedStates = scope.allowedStates ?? [];
  // A known non-U.S. address cannot qualify for a state-, city- or county-scoped
  // program, even though it has no U.S. state code to compare.
  const knownForeign = Boolean(parsed.countryCode) && parsed.countryCode !== "US";
  if (
    knownForeign &&
    (allowedStates.length || scope.allowedCities?.length || scope.allowedCounties?.length)
  ) {
    const national = allowedStates.some((state) =>
      ["ALL", "US", "NATIONAL"].includes(state.trim().toUpperCase()),
    );
    if (!national) return false;
  }
  if (allowedStates.length) {
    const national = allowedStates.some((state) =>
      ["ALL", "US", "NATIONAL"].includes(state.trim().toUpperCase()),
    );
    if (!national) {
      // A state-fenced program cannot be offered to a profile with no known
      // state; otherwise the missing fact would silently bypass the fence.
      if (!parsed.stateCode || !grantMatchesState(grant, parsed.stateCode)) return false;
    }
  }

  const allowedCities = scope.allowedCities ?? [];
  const allowedCounties = scope.allowedCounties ?? [];
  const cityKnown = Boolean(parsed.city);
  const countyKnown = Boolean(parsed.county);
  const cityOk =
    !allowedCities.length || (cityKnown && placeNameMatches(allowedCities, parsed.city));
  const countyOk =
    !allowedCounties.length || (countyKnown && placeNameMatches(allowedCounties, parsed.county));

  if (allowedCities.length && allowedCounties.length) {
    // A city or county match is enough. If neither matches, a known outside
    // city or an unknown place does not confirm the applicant is in the area.
    return cityOk || countyOk;
  }
  // A known city outside the list disqualifies the grant. An applicant who has
  // not entered a city yet is not hidden by that missing fact.
  if (allowedCities.length) return !cityKnown || cityOk;
  if (allowedCounties.length) return countyKnown && countyOk;
  return true;
}
