#!/usr/bin/env bash
# Build the app and deploy the Worker that Nitro generates for Cloudflare.
#
# One-time setup on this machine:
#   bun x wrangler login
#
# Deployment configuration is documented in README.md under "Deploying to
# Cloudflare Workers": target the makersmarks-autogrant-ai Worker, set the
# VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY build variables, and add
# the runtime SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY plus the AI and SAM.gov
# values as Worker secrets. Set each once with:
#   bun x wrangler secret put <NAME>
# (secrets attach to the Worker named in wrangler.jsonc at the repository root)
set -euo pipefail

cd "$(dirname "$0")/.."

# Never publish the exact broken bundle this project has produced before: a build
# without the two public Supabase values serves the configuration-error page.
node scripts/check-build-vars.mjs

bun run build

# wrangler.jsonc at the repository root points at Nitro's build output and is the
# same config Cloudflare Workers Builds reads, so manual and CI deploys target the
# same Worker. Keep it there.
bun x wrangler deploy

# Confirm the live site serves this build (exit 0) rather than an older one (exit 1).
node scripts/check-deploy-current.mjs --no-build
