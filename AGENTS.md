<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Project rules

- Public sitemap paths derive from required route-level staticData.sitemap decisions; omit lastmod without authoritative page timestamps to keep discovery accurate.
- Resolve public Supabase build defaults in the Vite configuration, preserving explicit environment overrides as a pair; this keeps publishes working without tracked env files or edits to generated clients.
- AutoGrant UI lives in `src/components/autogrant/`; `/` renders it client-only (`ssr: false`) because the session is in localStorage.
- AI calls go through `src/lib/ai/ai.functions.ts` (auth-protected server fns) → `ai.server.ts`, which prefers OpenRouter when `OPENROUTER_API_KEY` is set and falls back to the Lovable AI Gateway.
- A billing or quota refusal from the paid model walks a free OpenRouter chain (`AI_FREE_MODEL` names the first choice; the measured ladder follows) and steps past a 429, 404 or 5xx on one model instead of failing the request; the free daily limit is reported honestly and never as "buy credits". `geolocation=(self)` stays in the permissions policy because onboarding offers device location. Drafting/OCR defaults to `anthropic/claude-sonnet-5.5`, the copilot to `openai/gpt-5.6-terra` (override with `AI_DRAFT_MODEL` / `AI_COPILOT_MODEL`); never ship provider keys to the browser.
- Vault files live in the private `vault` bucket under `<user_id>/...`; upload rules are in `validateVaultFile` (covered by tests).
- Both drafting entry points use the shared proposal policy and server-side profile/Vault reads; persisted application rows are the tracker source of truth to prevent template-only or session-only drafts.
- Parse Vault PDF/DOCX/TXT evidence on the server with edge-compatible libraries; JPG/PNG are transcribed via Gemini vision (generateWithGemini image arg); fail explicitly rather than silently omit unreadable evidence.
- Persist AI access pauses in the server-only gateway-state table; ordinary application data continues to use the authenticated RLS client.
- Live grants come from the public Grants.gov search2/fetchOpportunity API via auth-protected server fns in src/lib/grants-gov/; filter rules live in rules.ts (tested).
- Feed seeds category/eligibility from the intake profile and hides other-state-only grants via stateFromLocation/isOtherStateOnly in rules.ts.
- Keep src/lib/ai/project-memory.ts synchronized with durable product architecture, capabilities, and limitations; Stark receives this context on every copilot request.
- Any future Stark repository-editing integration must use a server-side least-privilege GitHub App and isolated branch/PR workflow; do not expose arbitrary shell access or direct writes to the connected main branch.
- Keep the product's core values and the approval boundary for any proposed daily code-audit automation current in src/lib/ai/project-memory.ts.
- Resumable drafting storage uses profile-owned `draft_jobs` and parent-owned `draft_sections`; enforce ownership for both reads and writes in RLS, with no guest access, so section reassignment cannot bypass tenant isolation.
- Analytics storage is server-only; verify the owner before report reads, paginate bounded queries, and never relink historical visits using untrusted session IDs.
- Shared price writes and price-search logs use the server-only admin client after authentication; browsers may read shared prices but never mutate them or read individual search logs.
- The QA account for user tests is `qa.autogrant.20261213@example.com` (business: AutoGrant.ai, software, pre-launch, Cedar Rapids, Iowa). Use it for every browser user test. Its password is a project secret, never a file or a chat message.
- A user test only observes. Do not change product code or data during a user test. Enter real answers, follow the normal path, try the likely mistakes on purpose, and write what happened. Fix code only after the test ends, in a separate step.
- Never claim a GPC credential, a grant-writing certification, or a professional grant-writer title for AutoGrant AI or its staff. Describe the checks the product runs instead.
- Never charge a percentage of an award, a finder's fee or a contingency bonus. Keep any future service on a flat or hourly fee.
- The public /privacy page states what is sent to the AI, what to keep out of the Vault, that the applicant answers for every fact and citation, and that some funders ask the applicant to disclose AI help. Keep it linked from the marketing footer.
- Drafting starts from the founder's own words. The readiness interview (`src/lib/drafting/readiness-interview.ts`, `stark-interview.ts`) asks the few questions a reviewer scores, pushes back on a vague answer (`starkAnswerPushback`), and keeps each answer as a fact line (`fact-questions.ts`, `proof-notes.ts`). Every paragraph must trace to a supplied fact or to a bracketed placeholder.
- The tone follows the funder; the voice stays the founder's. Federal and SBIR/STTR writing is technical and answers the notice's published criteria. Corporate, state and private foundation writing is a mission-driven narrative scored on need, approach, capacity, evaluation and sustainability. The founder's pronoun, diction and sentence length do not change with the funder.
- Integrity guardrails stay deterministic where possible. Inflated wording lives in one list per surface (`bannedPhrases` in `src/lib/ai/proposal-policy.ts`, `redTeamBannedTerms` in `src/lib/ai/red-team.ts`); a figure that no supplied fact supports becomes a placeholder (`replaceUngroundedFigures` in `src/lib/drafting/figure-grounding.ts`). Never relax one of these checks to make a draft pass.
