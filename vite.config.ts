// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

// The generated src/integrations/supabase/client.ts reads its public values as
// `import.meta.env["VITE_SUPABASE_URL"]` and `process.env["SUPABASE_URL"]`.
// Env replacement in this toolchain only matches dot access, so a bracket
// lookup is a different expression: nothing is inlined and every production
// build falls through to undefined, serving the missing-configuration page.
// Rewrite bracket access to the dot form the toolchain does replace. This only
// touches build output; the generated file stays as Lovable writes it.
const BRACKET_ENV_ACCESS = /\b(import\.meta|process)\.env\[\s*(["'])([A-Za-z_][A-Za-z0-9_]*)\2\s*\]/g;

function envBracketAccess(): Plugin {
  return {
    name: "autogrant:env-bracket-access",
    enforce: "pre",
    transform(code) {
      if (!code.includes(".env[")) return null;
      return code.replace(BRACKET_ENV_ACCESS, "$1.env.$3");
    },
  };
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // wrangler.jsonc at the repository root is the deploy config, and Cloudflare
  // Workers Builds reads it before the build. Nitro's generated
  // .wrangler/deploy/config.json would point wrangler at a second config, which
  // wrangler refuses, so keep it off.
  nitro: {
    cloudflare: { deployConfig: false },
  },
  vite: {
    plugins: [envBracketAccess()],
  },
});
