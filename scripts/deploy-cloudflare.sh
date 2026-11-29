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
#   bun x wrangler secret put <NAME> --config .output/server/wrangler.json
set -euo pipefail

cd "$(dirname "$0")/.."

bun run build

# vite build writes .wrangler/deploy/config.json, which makes wrangler refuse to
# choose between it and .output/server/wrangler.json. It is build output rather
# than source, so drop it before deploying.
rm -rf .wrangler/deploy

bun x wrangler deploy --config .output/server/wrangler.json
