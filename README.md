# AutoGrant AI

AutoGrant helps applicants find funding opportunities, review grant requirements, draft proposal materials, organize Vault evidence, and track applications. AI requests use authenticated server functions and Lovable's AI Gateway; deployed environments need the server-side `LOVABLE_API_KEY` configured in Lovable Secrets.

## Current coverage and limitations

- Supabase project wiring is checked by tests: `.env` (`SUPABASE_URL`, `SUPABASE_PROJECT_ID`, and the `VITE_` copies) and `supabase/config.toml` must name the same project. Retiring a project without updating all of them stops the host from resolving, and a publishable key from a different project is rejected with "Invalid API key"; update the URL, project id, and key together.
- **Readiness boundary:** This repository's implementation and CI results do not prove that a published deployment is healthy or fully configured. Live production health, deployed database/RLS state, and Lovable/GitHub secrets must be independently checked before describing the service as production-ready. AutoGrant is an application-preparation assistant, not a grant-award guarantee.
- Federal opportunities are searched through Grants.gov. An SBIR/STTR topic search uses the public SBIR.gov API; that API can return an unavailable (403/503) response, so use its official Topics page when the live request fails.
- State routing links to economic-development agencies in all 50 states. Other state, local, corporate, and foundation listings are partial directory/curated coverage, not an exhaustive live catalog. There is no verified 25–40-opportunity active seed catalog or universal automated dead-link/closed-status checker; verify each opportunity at its official source before applying.
- Grant cards show a 0–50 fit score and a low-competition score with its component math and data source labels. Hard eligibility failures are excluded from actionable matches. Historical win rates are shown only when award and applicant counts are reported; profile-alignment and scarcity heuristics are labeled as estimates, not predictions.
- Autopilot requires a project name, a Vault item tagged as `photo_id`, and at least one Vault document. This checks for an uploaded ID document; it does not verify the document owner's identity. The Auto setting is a saved preference and does not submit applications.
- Stark is AutoGrant's AI assistant. It can chat and review Vault uploads before intake is complete, and can read the user's profile, tracker, and extracted Vault contents, draft/edit text assets, update the intake/settings fields it is authorized to edit (including City, State, County, street and ZIP; demographic self-identification and autopilot stay applicant-set), add a grant to the tracker as a draft, change or remove a tracker card, add a budget line item, search grant discovery, and delete Vault items. On request, Stark can compare document contents with their claimed Vault labels; classifications are AI estimates, not document verification. Stark can also draft requested routine business documents after confirmation and saves these as readable text files in the private Vault. Proposal Studio drafting still requires a saved intake profile. Generated documents are drafts for human review, not legal, tax, accounting, regulatory, or professional advice. Stark does not create binding contracts, official filings, certifications, signatures, or certified financial statements. It proposes changes first; data-changing actions require user confirmation. Chat responses are request/response, not token-streamed.
- Stark receives the version-controlled product context in `src/lib/ai/project-memory.ts` on each copilot request. This is maintained product guidance, not a complete conversation archive; Stark currently has no source-code, shell, GitHub write, commit, or deployment access.
- Vault deletion removes the database record first and then runs a bounded, best-effort storage cleanup, so a slow object delete cannot report a false failure or leave the row undeleted. Stored text files can be edited in the viewer. Settings save a notification email to the profile and a display name/opt-in flag to the authenticated user's metadata; email notifications are not currently sent.
- Vault supports PDF, DOCX, XLSX, PPTX, ODT/ODS/ODP, TXT, MD, CSV, HTML, RTF, JPG, and PNG uploads. Readable text is extracted from PDF, Word, spreadsheet, presentation, OpenDocument, HTML, RTF, and plain-text formats; JPG/PNG images are transcribed. Readable extracted contents, rather than filenames or slot/category labels, are provided to AI drafting; unreadable files fail explicitly instead of being silently omitted. Image-only PDFs may still be unreadable. The current intake profile does not capture dedicated EIN, NAICS, revenue/tenure, or ZIP/county fields, so eligibility checks cannot rely on those values. Profile fields and Vault evidence are not independent third-party verification.
- Amber Grant application advice and two winner interviews are source-linked for the AI and visible in Proposal Studio. Other programs have no connected winner case studies yet; public stories do not establish why a funder selected a winner.
- Proposal narratives export as PDF, DOCX, and TXT. Budget exports include PDF, CSV, and a text justification; Vault attachments can be included in the ZIP.
- Grant discovery is driven by the live Grants.gov API and official-source program directories. Directory-only portal rows are shown separately, are not scored as active grants, and are excluded from Smart Match counts. The former locally generated sample opportunities are removed; an API failure is shown as an error rather than replaced with fake records.
- Requirement extraction returns an explicit `portal_only` checklist when source text is unreadable or the model returns invalid/unsupported JSON; it does not invent requirements or crash the red-team audit for those parser responses.
- Smart Match persists quiz tags to the applicant profile and filters current non-federal listings by demographic, state, business stage, and entity eligibility. Its count excludes directory-only and closed records; live Grants.gov results are searched separately in the main feed.
- AI-generated narratives and budget justifications with a recorded basis are saved to the user's application record and private Vault. Budget lines require a source/basis, applicant-entered amount, purpose, and milestone before they can be included.
- The tracker keeps `draft`, `submission_ready`, externally `submitted`, `under_review`, `awarded`, and `not_selected` states separate. A person must attest to fact accuracy, funder AI-use rules, solicitation requirements, the self-check, and a fresh-eyes review before marking a draft ready; only the applicant can confirm portal submission. Awarded applications include a downloadable post-award follow-through checklist.
- The deterministic red-team audit checks extracted prompt/section word and character limits, required Vault slots, budget/narrative consistency, and match amounts when those requirements and data are available. The Tracker gate requires saved content, resolved evidence markers, and human attestations, but does not persist or bind a successful audit result to the status transition; it therefore cannot guarantee every solicitation-specific check passed. It also does not validate every allowable-cost rule or complete logic-model alignment. Proposal statements are not yet traceable to exact source-document chunks; review generated text and requirements against the current official solicitation.
- The drafting engine offers an AI-use disclosure draft. Binding certifications, legal filings/contracts, certified financial statements, official licenses/permits, signatures, and final portal submissions remain human-only.
- Exported materials are drafts, not official SF-424/SF-424A forms. The app does not submit applications to grant portals.
- Proposal Studio includes a guided submission handoff: official-source link, requirement checklist, export/package, final review, and tracker confirmation. AutoGrant never clicks the portal's final Submit button or attests on the applicant's behalf.
- Application award outcomes are self-reported in the tracker and are not independently verified. The workspace funding total reflects manually recorded deposits; it does not treat an award status, submitted request, or award ceiling as received funding. The dashboard labels this total "recorded awarded" for that reason. Business bank details are typed in for reference only: there is no bank, Plaid, or aggregator connection, so nothing is pulled from an account, and the "Refresh workspace" control reloads saved data rather than contacting a bank.
- Pre-Launch / Established selection is retained in local browser storage and, for signed-in users, Supabase auth metadata. It controls grant-readiness emphasis and workspace guidance.
- Automated SAM.gov status checks require the server-side `SAM_GOV_API_KEY` Lovable secret. UEI/CAGE values entered for a check are not saved.
- The GitHub grant-sync workflow writes crawler data to the same Lovable Cloud database used by the app. Its `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` names refer to backend settings; Lovable does not automatically expose those values to GitHub Actions, so configure them as repository Actions secrets. Never commit their values. The workflow now reports a skipped or failed sync as a failed run after saving any updated crawler snapshot.
- The app emits privacy-minimized signup, quiz, Vault, Copilot, proposal, export, and grant interaction events through Lovable's runtime event hook when available; it does not send message text or quiz answers. Verify event collection in the published Lovable runtime. Email deadline reminders are not active; settings currently record only an opt-in preference.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/65981ac9-67f4-400b-a924-1578cf0db252).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

### Deploying to Cloudflare Workers

`vite build` emits a Cloudflare Worker (Nitro's `cloudflare-module` preset), so the app can run on Workers without a code change:

```sh
bun x wrangler login   # once per machine
bun run deploy:cloudflare
```

The Worker is named `makersmarks-autogrant-ai`; the current deployment is <https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev>. `wrangler.jsonc` at the repository root is the deploy target (its `name` must stay `makersmarks-autogrant-ai`), and Cloudflare Workers Builds uses it with build command `npm run build`, preview command `npx wrangler preview`, and deploy command `npx wrangler deploy`.

Configure the deployment in three places:

1. **Workers Builds target:** point the project at `makersmarks-autogrant-ai`. A build connected to a separate service such as `autogrant-ai` deploys successfully, then serves an app with no Supabase configuration.
2. **Build variables** (Workers Builds → Settings → Build variables): `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Without them the Worker serves the "This deployment is missing its Supabase configuration" error page, even though the build is green. Sign-in, the grants feed, the tracker and the Vault use these public values.
3. **Runtime values** (Worker secrets): `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, which authenticated server functions read. Both are public values, not credentials.

AI calls additionally need `SUPABASE_SERVICE_ROLE_KEY` and one gateway key: `OPENROUTER_API_KEY` (recommended off Lovable) or `LOVABLE_API_KEY`. Through OpenRouter, proposal drafting and scanned-document transcription default to `anthropic/claude-sonnet-5.5` (strongest long-form writing and image understanding) and the tool-calling copilot defaults to `openai/gpt-5.6-terra` (reliable multi-step tool use); override either with `AI_DRAFT_MODEL` / `AI_COPILOT_MODEL`. `LOVABLE_API_KEY` is issued by Lovable and is not available on other hosts, so a Cloudflare deployment needs `OPENROUTER_API_KEY` for AI features. SAM.gov status checks need `SAM_GOV_API_KEY`. Set these as Worker secrets (`bun x wrangler secret put <NAME>`) or in the Cloudflare dashboard; GitHub Actions repository secrets are separate and do not configure the Worker. Allowlist the deployed origin in Supabase under Authentication → URL Configuration so confirmation, reset and OAuth links return to the Worker.
