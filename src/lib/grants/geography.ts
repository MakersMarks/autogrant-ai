import type { UnifiedGrant } from "@/lib/grants";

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
  const state = stateCode.trim().toUpperCase();
  if (!state) return true;
  return allowed.includes(state);
}
