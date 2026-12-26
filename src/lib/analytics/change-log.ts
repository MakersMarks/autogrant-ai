import type { AnalyticsChange } from "./events";

/**
 * Changes the owner wants to judge. Add a line when a change goes live. The
 * owner board compares the events before and after each real start time, inside
 * the chosen report window. Times are UTC.
 *
 * Do not guess a start time. When `at` is null, the board uses the first stored
 * event that only the new code can send (`goLiveEvents`). For this release
 * that is the first click or time event, so the cutoff comes from live traffic
 * and never puts old events in the after group.
 */
export const ANALYTICS_CHANGES: AnalyticsChange[] = [
  {
    id: "quiz-signup-tracking-2026-12-26",
    at: null,
    goLiveEvents: ["ui_click", "time_on_page"],
    title: "Quiz, sign-up, and tracking update",
    summary:
      "Click tracking, time on page, save-my-matches button, sign-up-first account form, shorter quiz setup, and a fixed finish event.",
  },
];
