/**
 * Single source of truth for the applicant workspace's pages and page names.
 *
 * The rail, each page heading, and the page name handed to the copilot all read
 * from here. Before this, the same page was called three things ("Tracker" /
 * "Proposals" / "Application tracker"), which is what made the workspace hard
 * to navigate. The keys are internal and stable; only the labels are user-facing.
 * Order is the applicant's journey, not the order features shipped.
 */
export const WORKSPACE_VIEWS = [
  { key: "Dashboard", label: "Overview" },
  { key: "Profile", label: "Profile" },
  { key: "Grants", label: "Find grants" },
  { key: "Vault", label: "Vault" },
  { key: "Budget", label: "Budget" },
  { key: "Studio", label: "Proposal studio" },
  { key: "Tracker", label: "Application tracker" },
  { key: "Settings", label: "Settings" },
] as const;

export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number]["key"];

export const DEFAULT_WORKSPACE_VIEW: WorkspaceView = "Dashboard";

/** The one name a page is shown, linked and spoken about as. */
export function viewLabel(view: WorkspaceView): string {
  // WorkspaceView is derived from this array, so the entry is always present.
  return WORKSPACE_VIEWS.find((entry) => entry.key === view)!.label;
}
