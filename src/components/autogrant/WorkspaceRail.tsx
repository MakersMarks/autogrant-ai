import {
  ClipboardList,
  FolderLock,
  LayoutDashboard,
  PenLine,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { WORKSPACE_VIEWS, type WorkspaceView } from "@/lib/workspace-views";

type WorkspaceRailProps = {
  current: WorkspaceView;
  onSelect: (view: WorkspaceView) => void;
  deadlineCount?: number;
  /** True only for the analytics owner; the link is absent for every other account. */
  owner?: boolean;
};

const VIEW_ICONS: Record<WorkspaceView, LucideIcon> = {
  Dashboard: LayoutDashboard,
  Grants: Search,
  Profile: UserRound,
  Studio: PenLine,
  Budget: Wallet,
  Vault: FolderLock,
  Tracker: ClipboardList,
  Settings: Settings,
};

/**
 * The workspace's only navigation. It renders the shared page registry, so a
 * page's rail label and its heading can never disagree.
 */
export function WorkspaceRail({
  current,
  onSelect,
  deadlineCount = 0,
  owner = false,
}: WorkspaceRailProps) {
  return (
    <nav
      aria-label="Workspace pages"
      className="operator-rail flex max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:sticky md:top-4 md:min-h-[calc(100vh-2rem)] md:flex-col md:overflow-visible md:rounded-2xl md:p-2.5"
    >
      <p className="hidden px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400 md:block">
        Workspace · follow in order
      </p>
      {WORKSPACE_VIEWS.map(({ key: view, label }) => {
        const Icon = VIEW_ICONS[view];
        return (
          <button
            key={view}
            type="button"
            aria-current={current === view ? "page" : undefined}
            onClick={() => onSelect(view)}
            className={`group flex min-h-10 min-w-0 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-transparent px-3 py-2 text-left text-xs font-semibold leading-snug transition md:w-full md:shrink md:whitespace-normal md:rounded-xl md:gap-2.5 md:px-3 md:py-2.5 md:text-[13px] ${
              view === "Settings" ? "md:mt-auto" : ""
            } ${
              current === view
                ? "bg-[#0b3d3a] text-amber-100 shadow-sm"
                : "text-slate-600 hover:bg-teal-50/70 hover:text-teal-900"
            }`}
          >
            <Icon
              className={`h-4 w-4 shrink-0 ${current === view ? "text-[#fcd34d]" : "text-slate-400 group-hover:text-teal-700"}`}
              aria-hidden
            />
            <span className="min-w-0">{label}</span>
            {view === "Tracker" && deadlineCount > 0 && (
              <>
                <span className="ml-auto rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold text-[#062e2f]">
                  {deadlineCount}
                </span>
                <span className="sr-only"> — {deadlineCount} deadlines due or overdue</span>
              </>
            )}
          </button>
        );
      })}
      <a
        href="/discover-profile"
        className="flex min-h-10 min-w-0 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-dashed border-slate-200 px-3 py-2 text-left text-xs font-semibold leading-snug text-slate-600 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900 md:mt-1 md:w-full md:shrink md:whitespace-normal md:gap-2.5 md:rounded-xl md:px-3 md:py-2.5 md:text-[13px]"
      >
        <Sparkles className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />
        Smart match quiz
      </a>
      {owner && (
        <a
          href="/admin/analytics"
          className="flex min-h-10 min-w-0 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-teal-700/20 bg-teal-50 px-3 py-2 text-left text-xs font-semibold leading-snug text-teal-900 transition hover:bg-teal-100 md:mt-1 md:w-full md:shrink md:whitespace-normal md:gap-2.5 md:rounded-xl md:px-3 md:py-2.5 md:text-[13px]"
        >
          <ShieldCheck className="h-4 w-4 shrink-0 text-amber-300" aria-hidden />
          Owner analytics
        </a>
      )}
    </nav>
  );
}
