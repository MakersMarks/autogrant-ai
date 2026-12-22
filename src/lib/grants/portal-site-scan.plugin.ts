import { installSupabaseBuildEnvFallback } from "../supabase-build-env.server";

/**
 * Nitro plugin for the Cloudflare Worker cron trigger.
 *
 * The existing 10-minute cron wakes this hook too. On each wake it runs at
 * most one due owner portal scan. Weekly and monthly connections become due
 * from their last scan time, so several saved sites take turns without
 * overlapping browser runs.
 */

type ScheduledEvent = {
  controller?: { cron?: string };
};

type NitroAppLike = {
  hooks: {
    hook: (
      name: "cloudflare:scheduled",
      handler: (event: ScheduledEvent) => Promise<void> | void,
    ) => unknown;
  };
};

export default function portalSiteScanScheduledPlugin(nitroApp: NitroAppLike): void {
  nitroApp.hooks.hook("cloudflare:scheduled", async () => {
    installSupabaseBuildEnvFallback();
    try {
      const { runScheduledPortalSiteScanTick } = await import(
        "./portal-site-scan.schedule.server"
      );
      const result = await runScheduledPortalSiteScanTick(new Date());
      if (!result.ran) return;
      if (!result.ok) {
        console.warn(`[portal-scan] Scheduled scan did not finish: ${result.reason}`);
        return;
      }
      console.log(
        `[portal-scan] Scheduled scan saved ${result.saved ?? 0} grant(s).`,
      );
    } catch (error) {
      console.error("[portal-scan] Scheduled scan failed.", error);
    }
  });
}
