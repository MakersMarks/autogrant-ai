import { WORKSPACE_VIEWS, type WorkspaceView } from "@/lib/workspace-views";

type WorkspaceRailProps = {
  current: WorkspaceView;
  onSelect: (view: WorkspaceView) => void;
  deadlineCount?: number;
};

/**
 * The workspace's only navigation. It renders the shared page registry, so a
 * page's rail label and its heading can never disagree.
 */
export function WorkspaceRail({ current, onSelect, deadlineCount = 0 }: WorkspaceRailProps) {
  return (
    <nav
      aria-label="Workspace pages"
      className="operator-rail md:sticky md:top-4 flex md:min-h-[calc(100vh-3rem)] md:flex-col gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
    >
      {WORKSPACE_VIEWS.map(({ key: view, label }) => (
        <button
          key={view}
          type="button"
          aria-current={current === view ? "page" : undefined}
          onClick={() => onSelect(view)}
          className={`shrink-0 md:w-full px-3 py-3 rounded-lg text-left text-xs font-bold transition ${view === "Settings" ? "md:mt-auto" : ""} ${current === view ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white hover:bg-slate-800"}`}
        >
          {label}
          {view === "Tracker" && deadlineCount > 0 && (
            <>
              <span className="ml-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                {deadlineCount}
              </span>
              <span className="sr-only"> — {deadlineCount} deadlines due or overdue</span>
            </>
          )}
        </button>
      ))}
      <a
        href="/discover-profile"
        className="rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-600 hover:bg-emerald-50 hover:text-emerald-700"
      >
        Smart match quiz
      </a>
    </nav>
  );
}
