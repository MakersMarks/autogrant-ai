import { useEffect, useMemo, useReducer, useState } from "react";

import {
  APPLICATION_PLANS_CHANGED_EVENT,
  readApplicationPlan,
  type ApplicationPlan,
} from "@/lib/application-plan";
import type { ProposalDraft } from "@/lib/autopilot";
import {
  collectDeadlines,
  deadlineOutlook,
  daysUntil,
  type DeadlineEntry,
  type DeadlineItem,
  type DeadlineOutlook,
} from "@/lib/grants/deadlines";
import type { SavedGrant } from "@/lib/grants/watchlist";
import { useSavedGrants } from "@/hooks/useSavedGrants";
import { loadHiddenOpenings, saveHiddenOpenings } from "@/lib/grants/hidden-openings";
import {
  deadlineRepeatText,
  deadlineTimeText,
  resolveDeadlineDetail,
} from "@/lib/grants/deadline-detail";

export type DeadlineOverview = {
  today: Date;
  items: DeadlineItem[];
  outlook: DeadlineOutlook;
  /** The soonest deadline that has not passed. */
  next: DeadlineItem | undefined;
  saved: SavedGrant[];
  /** Removes a saved opportunity; false when browser storage refused the write. */
  remove: (id: string) => boolean;
  /** Opening ids the founder removed from the calendar. */
  hiddenOpenings: string[];
  /** Removes an opening day from the calendar; false when storage refused it. */
  removeOpening: (id: string) => boolean;
  /** Puts every removed opening day back on the calendar. */
  restoreHiddenOpenings: () => boolean;
  storageBlocked: boolean;
};

function readPlans(proposals: readonly ProposalDraft[]): Record<string, ApplicationPlan> {
  const plans: Record<string, ApplicationPlan> = {};
  for (const proposal of proposals) plans[proposal.id] = readApplicationPlan(proposal.id);
  return plans;
}

/**
 * One source for tracker deadlines and saved opportunities. The dashboard strip,
 * the tracker calendar and the nav badge all read this hook, so a deadline typed
 * in one place appears everywhere without a reload.
 *
 * Plans are read during render instead of cached in state: callers may pass a
 * fresh proposals array on every render, and an effect that wrote plans back to
 * state would then loop forever. The change counter only forces a re-read.
 */
export function useDeadlineOverview(
  proposals: readonly ProposalDraft[],
  savedScope?: string | undefined,
  /** Opening days from the checked directory, already filtered to this founder. */
  openings: readonly DeadlineItem[] = [],
): DeadlineOverview {
  const [today] = useState(() => new Date());
  const [, refreshPlans] = useReducer((value: number) => value + 1, 0);
  const { saved, remove, storageBlocked } = useSavedGrants(savedScope);
  const savedScopeKey = savedScope ?? "device";
  const [openingState, setOpeningState] = useState(() => ({
    scope: savedScopeKey,
    ids: loadHiddenOpenings(savedScope),
  }));
  const hiddenOpenings = useMemo(
    () =>
      openingState.scope === savedScopeKey ? openingState.ids : loadHiddenOpenings(savedScope),
    [openingState, savedScopeKey, savedScope],
  );
  const plans = readPlans(proposals);

  useEffect(() => {
    const refresh = () => refreshPlans();
    window.addEventListener(APPLICATION_PLANS_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(APPLICATION_PLANS_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const entries: DeadlineEntry[] = [];
  for (const proposal of proposals) {
    const deadline = plans[proposal.id]?.deadline;
    if (!deadline) continue;
    entries.push({
      id: `application:${proposal.id}`,
      source: "application",
      title: proposal.grantTitle,
      detail: [proposal.funder, proposal.amount].filter(Boolean).join(" · ") || "Application",
      date: deadline,
    });
  }
  for (const grant of saved) {
    if (!grant.deadline) continue;
    const detail = resolveDeadlineDetail({
      closeDate: grant.deadline,
      stored: grant.deadlineDetail,
      today,
    });
    const deadlineNote = [deadlineTimeText(detail), deadlineRepeatText(detail)]
      .filter(Boolean)
      .join(" · ");
    entries.push({
      id: `opportunity:${grant.id}`,
      source: "opportunity",
      title: grant.title,
      detail:
        [grant.funder, grant.amount, deadlineNote].filter(Boolean).join(" · ") ||
        "Saved opportunity",
      date: grant.deadline,
      ...(grant.url ? { url: grant.url } : {}),
    });
  }

  const hiddenOpeningIds = new Set(hiddenOpenings);
  for (const opening of openings) {
    if (hiddenOpeningIds.has(opening.id)) continue;
    entries.push({
      id: opening.id,
      source: opening.source,
      kind: "opens",
      title: opening.title,
      date: opening.date,
      ...(opening.detail ? { detail: opening.detail } : {}),
      ...(opening.url ? { url: opening.url } : {}),
    });
  }

  const items = collectDeadlines(entries);
  const outlook = deadlineOutlook(items, today);
  const next = items.find((item) => {
    const days = daysUntil(item.date, today);
    return days !== null && days >= 0;
  });

  const persistOpenings = (ids: string[]) => {
    const persisted = saveHiddenOpenings(ids, savedScope);
    setOpeningState({ scope: savedScopeKey, ids });
    return persisted;
  };
  const removeOpening = (id: string) => {
    if (hiddenOpenings.includes(id)) return true;
    return persistOpenings([...hiddenOpenings, id]);
  };
  const restoreHiddenOpenings = () => persistOpenings([]);

  return {
    today,
    items,
    outlook,
    next,
    saved,
    remove,
    hiddenOpenings,
    removeOpening,
    restoreHiddenOpenings,
    storageBlocked,
  };
}
