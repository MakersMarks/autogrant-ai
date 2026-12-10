import { useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";

import { trackPageview } from "@/lib/analytics/tracker";

/** Record one pageview for each real path change, including the first load. */
export function usePageviewTracking(): void {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const last = useRef("");

  useEffect(() => {
    if (!path || path === last.current) return;
    last.current = path;
    trackPageview(path);
  }, [path]);
}
