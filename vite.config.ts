// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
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
  },
  // wrangler.jsonc at the repository root is the deploy config, and Cloudflare
  // Workers Builds reads it before the build. Nitro's generated
  // .wrangler/deploy/config.json would point wrangler at a second config, which
  // wrangler refuses, so keep it off.
  nitro: siteAuditNitro,
});
