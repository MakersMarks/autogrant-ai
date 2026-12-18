import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifiedOwner } from "@/lib/auth/owner.server";
import { mergeThemes, planBriefRun, type BriefTheme, type WeeklyBrief } from "./weekly-brief";

/**
 * The owner's weekly market brief.
 *
 * The run happens at most once a week, and only when the owner opens the page.
 * A failed run waits a day. A manual run waits an hour, so a clicked button
 * cannot spend money in a loop. A founder cannot read the brief or start a run.
 */

type LoadResult = {
  ok: boolean;
  configured: boolean;
  reason: string;
  brief: WeeklyBrief | null;
  attemptedAt: string | null;
  themes: BriefTheme[];
  ran: boolean;
};

type LooseContext = { claims?: { email?: unknown } | undefined; userId: string };

const input = z.object({ force: z.boolean().optional() });

/** The public address that served this request, without a port. */
function requestHost(): string {
  try {
    const host = (getRequest()?.headers.get("host") ?? "").trim().toLowerCase();
    return host.replace(/:\d+$/u, "");
  } catch {
    return "";
  }
}

export const loadWeeklyBrief = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.parse(value ?? {}))
  .handler(async ({ data, context }): Promise<LoadResult> => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) {
      return {
        ok: false,
        configured: false,
        reason: owner.reason,
        brief: null,
        attemptedAt: null,
        themes: [],
        ran: false,
      };
    }

    const { readStoredBrief, researchConfigured, researchTheWeek, saveStoredBrief } =
      await import("./weekly-brief.server");
    const stored = await readStoredBrief(owner.userId);
    const configured = researchConfigured();
    const themes = stored.themes ?? [];
    const plan = planBriefRun({
      brief: stored.brief ?? null,
      attemptedAt: stored.attemptedAt ?? null,
      configured,
      force: data.force === true,
      siteHost: requestHost(),
    });

    if (plan.action !== "run") {
      return {
        ok: plan.action !== "not_configured",
        configured,
        reason: plan.action === "return_fresh" ? "" : plan.reason,
        brief: stored.brief ?? null,
        attemptedAt: stored.attemptedAt ?? null,
        themes,
        ran: false,
      };
    }

    const attemptedAt = new Date().toISOString();
    try {
      await saveStoredBrief(owner.userId, { attemptedAt });
    } catch {
      // A failed marker is not worth failing the run over.
    }
    try {
      const brief = await researchTheWeek();
      const merged = mergeThemes(themes, brief.items);
      await saveStoredBrief(owner.userId, {
        brief,
        themes: merged,
        attemptedAt: new Date().toISOString(),
      });
      return {
        ok: true,
        configured: true,
        reason: "",
        brief,
        attemptedAt: brief.generatedAt,
        themes: merged,
        ran: true,
      };
    } catch (error) {
      return {
        ok: false,
        configured: true,
        reason: error instanceof Error ? error.message : "The weekly research could not run.",
        brief: stored.brief ?? null,
        attemptedAt,
        themes,
        ran: false,
      };
    }
  });
