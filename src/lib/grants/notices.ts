/**
 * The few things a founder needs to know when the workspace opens.
 *
 * Every line comes from a record the founder owns: an application in the
 * tracker, a saved opportunity, or a checked directory programme with a stated
 * opening day. A line with no real date says so; nothing is estimated.
 */

import type { ProposalDraft } from "@/lib/autopilot";
import { daysUntil, type DeadlineItem } from "./deadlines";
import type { SavedGrant } from "./watchlist";

export type NoticeKind = "application" | "saved" | "opening";

export type NeedNotice = {
  id: string;
  kind: NoticeKind;
  title: string;
  detail: string;
  /** A real calendar day when the line has one. */
  date?: string;
  /** Days from today; negative means the date has passed; null means no date. */
  days: number | null;
  /** The saved row or directory program to open when the founder clicks this line. */
  grantId?: string;
  /** The funder's own page, when the saved row or opening states one. */
  url?: string;
};

/** Statuses that still need work from the founder. */
const OPEN_APPLICATION = new Set<ProposalDraft["status"]>(["draft", "submission_ready"]);

/** How many days ahead a saved grant counts as coming up. */
const SAVED_WINDOW_DAYS = 14;
/** How many days ahead an opening counts as coming up. */
const OPENING_WINDOW_DAYS = 30;

export function needToKnow(input: {
  proposals: readonly ProposalDraft[];
  items: readonly DeadlineItem[];
  saved: readonly SavedGrant[];
  now?: Date;
}): NeedNotice[] {
  const now = input.now ?? new Date();
  const byId = new Map(input.items.map((item) => [item.id, item]));
  const notices: NeedNotice[] = [];

  for (const proposal of input.proposals) {
    if (!OPEN_APPLICATION.has(proposal.status)) continue;
    const item = byId.get(`application:${proposal.id}`);
    if (!item) {
      notices.push({
        id: `notice:application:${proposal.id}`,
        kind: "application",
        title: proposal.grantTitle,
        detail: "No close date set. Add one in the tracker so this date can remind you.",
        days: null,
        ...(proposal.grantId ? { grantId: proposal.grantId } : {}),
      });
      continue;
    }
    notices.push({
      id: `notice:application:${proposal.id}`,
      kind: "application",
      title: proposal.grantTitle,
      detail: `Close date ${item.date}`,
      date: item.date,
      days: daysUntil(item.date, now),
      ...(proposal.grantId ? { grantId: proposal.grantId } : {}),
    });
  }

  const seenSaved = new Set<string>();
  for (const grant of input.saved) {
    if (!grant.deadline || seenSaved.has(grant.id)) continue;
    const days = daysUntil(grant.deadline, now);
    if (days === null || days > SAVED_WINDOW_DAYS) continue;
    seenSaved.add(grant.id);
    notices.push({
      id: `notice:saved:${grant.id}`,
      kind: "saved",
      title: grant.title,
      detail: `Saved grant closes ${grant.deadline}`,
      date: grant.deadline,
      days,
      grantId: grant.id,
      ...(grant.url ? { url: grant.url } : {}),
    });
  }

  for (const item of input.items) {
    if (item.kind !== "opens") continue;
    const days = daysUntil(item.date, now);
    if (days === null || days < 0 || days > OPENING_WINDOW_DAYS) continue;
    const grantId = item.id.replace(/^(?:opening|opportunity):/u, "");
    notices.push({
      id: `notice:${item.id}`,
      kind: "opening",
      title: item.title,
      detail: [item.expected ? "Expected open" : "Opens", item.date, item.detail]
        .filter(Boolean)
        .join(" · "),
      date: item.date,
      days,
      ...(grantId !== item.id ? { grantId } : {}),
      ...(item.url ? { url: item.url } : {}),
    });
  }

  return notices.sort((a, b) => {
    const left = a.days ?? 9999;
    const right = b.days ?? 9999;
    if (left !== right) return left - right;
    return a.title.localeCompare(b.title);
  });
}
