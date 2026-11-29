#!/usr/bin/env bash
# Build the app and deploy the Worker that Nitro generates for Cloudflare.
#
# One-time setup on this machine:
#   bun x wrangler login
#
# Auth, grants, the tracker and the Vault run without any Worker secrets: the
# publishable Supabase key is baked into the client build. Server-side AI needs
# SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and one gateway key: OPENROUTER_API_KEY
# (recommended off Lovable) or LOVABLE_API_KEY. Optional AI_DRAFT_MODEL and
# AI_COPILOT_MODEL override the default model ids. SAM.gov status checks need
# SAM_GOV_API_KEY. Set each once with:
#   bun x wrangler secret put <NAME>
# (secrets attach to the Worker named in wrangler.jsonc at the repository root)
set -euo pipefail

cd "$(dirname "$0")/.."

bun run build

# wrangler.jsonc at the repository root points at Nitro's build output and is the
# same config Cloudflare Workers Builds reads, so manual and CI deploys target the
# same Worker. Keep it there.
bun x wrangler deploy
