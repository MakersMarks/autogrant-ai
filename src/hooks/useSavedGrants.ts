import { useEffect, useMemo, useState } from "react";

import { isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import {
  dispatchSavedGrantsChanged,
  loadSavedGrants,
  removeSavedGrant,
  SAVED_GRANTS_CHANGED_EVENT,
  saveSavedGrants,
  toggleSavedGrant,
  type SavedGrant,
  type SavedGrantInput,
} from "@/lib/grants/watchlist";

export type SavedGrantsState = {
  saved: SavedGrant[];
  savedIds: Set<string>;
  /** Adds or removes the opportunity; false when browser storage refused the write. */
  toggle: (input: SavedGrantInput) => boolean;
  remove: (id: string) => boolean;
  /** True after a write failed, so the UI can say the change is session-only. */
  storageBlocked: boolean;
};

/** A shortlist entry saved before a filter was tightened must not resurface as
 * a loan. The title is the only classification a stored entry carries.
 */
function retainNonDilutive(grants: SavedGrant[]): SavedGrant[] {
  return grants.filter((grant) =>
    isNonDilutiveGrant({
      id: grant.id,
      title: grant.title,
      summaryText: grant.summaryText,
      requiresRepayment: grant.requiresRepayment,
      isDilutive: grant.isDilutive,
    }),
  );
}

/**
 * The one owner of the browser-local shortlist. The feed, the deadline calendar
 * and the dashboard read the same hook (separate instances stay in sync through
 * the storage change event), so no view keeps its own copy.
 */
export function useSavedGrants(savedScope?: string | undefined): SavedGrantsState {
  const scopeKey = savedScope ?? "device";
  const [state, setState] = useState<{ scope: string; entries: SavedGrant[] }>(() => ({
    scope: scopeKey,
    entries: retainNonDilutive(loadSavedGrants({ scope: savedScope })),
  }));
  const [storageBlocked, setStorageBlocked] = useState(false);

  useEffect(() => {
    const load = () =>
      setState({
        scope: scopeKey,
        entries: retainNonDilutive(loadSavedGrants({ scope: savedScope })),
      });
    load();
    setStorageBlocked(false);
    window.addEventListener(SAVED_GRANTS_CHANGED_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(SAVED_GRANTS_CHANGED_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, [scopeKey, savedScope]);

  // Until the effect above has loaded the new scope, show nothing rather than
  // the previous account's shortlist for a frame.
  const saved = useMemo(() => (state.scope === scopeKey ? state.entries : []), [state, scopeKey]);

  const persist = (next: SavedGrant[]) => {
    const retained = retainNonDilutive(next);
    const persisted = saveSavedGrants(retained, { scope: savedScope });
    setState({ scope: scopeKey, entries: retained });
    setStorageBlocked(!persisted);
    if (persisted) dispatchSavedGrantsChanged();
    return persisted;
  };

  const savedIds = useMemo(() => new Set(saved.map((grant) => grant.id)), [saved]);

  return {
    saved,
    savedIds,
    toggle: (input) => persist(toggleSavedGrant(saved, input)),
    remove: (id) => persist(removeSavedGrant(saved, id)),
    storageBlocked,
  };
}
