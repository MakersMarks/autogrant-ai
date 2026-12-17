import { installSupabaseBuildEnvFallback } from "../supabase-build-env.server";

/**
 * Nitro plugin for the Cloudflare Worker cron trigger.
 *
 * The Worker calls the `cloudflare:scheduled` hook when a cron fires. This
 * plugin runs one page per tick and lets the next tick continue it. It uses
 * no AI model and no paid SEO credits.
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

export default function siteAuditScheduledPlugin(nitroApp: NitroAppLike): void {
  nitroApp.hooks.hook("cloudflare:scheduled", async () => {
    installSupabaseBuildEnvFallback();
    try {
      const { runScheduledSiteAuditTick } = await import("./site-audit.server");
      const result = await runScheduledSiteAuditTick(new Date());
      if (!result.ok) {
        console.warn(`[site-audit] Background check skipped: ${result.reason}`);
        return;
      }
      if (!result.ran) return;
      if (result.inProgress) {
        console.log(
          `[site-audit] Background check: ${result.pagesChecked} of ${result.pagesTotal} pages checked. The next scheduled tick continues.`,
        );
      } else {
        console.log(
          `[site-audit] Background check complete: ${result.pagesChecked} pages checked.`,
        );
      }
    } catch (error) {
      console.error("[site-audit] Background check failed.", error);
    }
  });
}
