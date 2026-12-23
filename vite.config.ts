// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { readFileSync } from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv } from "vite";
import { publicSupabaseDefines } from "./build/supabase-public-config";

const siteAuditNitro = {
  cloudflare: { deployConfig: false },
  // Registers the Cloudflare cron hooks for the weekly SEO site audit and
  // the scheduled owner portal site scans.
  plugins: [
    "./src/lib/site-audit/site-audit.plugin.ts",
    "./src/lib/grants/portal-site-scan.plugin.ts",
  ],
};

// Public pages are rendered to HTML during the build and served by Cloudflare's
// static asset binding. A static request does not run the Worker, so it never
// uses the free plan's 10 ms CPU limit. scripts/prerender-paths.ts writes this
// list from the checked directory before each build.
const prerenderPages = (
  JSON.parse(
    readFileSync(new URL("./build/prerender-paths.json", import.meta.url), "utf8"),
  ) as string[]
).map((path) => ({ path }));

export default defineConfig({
  vite: {
    plugins: [
      {
        name: "autogrant-public-supabase-config",
        config: (_config, { mode }) => ({
          define: publicSupabaseDefines({
            ...loadEnv(mode, process.cwd(), "VITE_"),
            ...Object.fromEntries(Object.entries(process.env).filter(([, value]) => !!value)),
          }),
        }),
      },
    ],
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    // The list above is explicit, so admin or client-only routes are never
    // prerendered by accident. A failed page stops the build instead of
    // shipping a Worker-only route to the free plan's 10 ms CPU limit.
    pages: prerenderPages,
    prerender: {
      enabled: true,
      autoStaticPathsDiscovery: false,
      crawlLinks: false,
      maxRedirects: 3,
      failOnError: true,
    },
  },
  // wrangler.jsonc at the repository root is the deploy config, and Cloudflare
  // Workers Builds reads it before the build. Nitro's generated
  // .wrangler/deploy/config.json would point wrangler at a second config, which
  // wrangler refuses, so keep it off.
  nitro: siteAuditNitro,
});
