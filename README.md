# AutoGrant AI

AutoGrant helps applicants find funding opportunities, review grant requirements, draft proposal materials, organize Vault evidence, and track applications. AI requests use authenticated server functions and an AI gateway: OpenRouter when `OPENROUTER_API_KEY` is set, otherwise Lovable's gateway with `LOVABLE_API_KEY`. A deployment outside Lovable needs `OPENROUTER_API_KEY`, because Lovable issues its key only to its own projects; both are server-side secrets and never belong in the browser bundle.

## Current coverage and limitations

- Supabase project wiring is checked by tests when a local `.env` exists: its `SUPABASE_URL`, `SUPABASE_PROJECT_ID`, and the `VITE_` copies must match `supabase/config.toml`. Retiring a project without updating all of them stops the host from resolving, and a publishable key from a different project is rejected with "Invalid API key"; update the URL, project id, and key together.
- **Readiness boundary:** This repository's implementation and CI results do not prove that a published deployment is healthy or fully configured. Live production health, deployed database/RLS state, and Lovable/GitHub secrets must be independently checked before describing the service as production-ready. AutoGrant is an application-preparation assistant, not a grant-award guarantee.
- Federal opportunities are searched through Grants.gov. The small-business eligibility code is 23; code 07 is tribal governments, and code 22 is a for-profit that is not a small business. The daily bulk ingest keeps codes 22 and 23, and keeps unrestricted 99 notices only when their own text names small business, commerce or commercialization. DoD SBIR/STTR topics are read from the public DSIP API because Grants.gov does not carry most of them. An SBIR/STTR topic search also reads SBIR.gov's official Topics page, because the public SBIR.gov JSON API has been in maintenance and answers 403; if that page is also unreachable, or returns its "Index not found" regeneration notice, the app shows an explicit source-outage error and links the official Topics search rather than presenting an empty list. The page returns up to 10 matching topics per search, and each card links its own topic page.
- AutoGrant presents non-dilutive funding only. Matched Grants, program directories, the Smart Match quiz, Copilot grant answers, SBIR/STTR results, federal listings, and saved opportunities all pass the same policy guard (the optional repayment/dilution flags when the table provides them, known repayable program IDs, and loan/guarantee/equity/royalty/offtake title and summary language). The live `site_grants` schema currently omits the flag columns, so the ID and title/summary rules carry the guard there. Every read of the shared `site_grants` table is filtered before a row can be scored, listed, drafted, or returned to the Copilot. The nightly Iowa and national sync scripts, the app, and the Supabase edge function all import the single `supabase/functions/_shared/repayable-policy.mjs` to skip repayable rows and delete their known IDs, so the stored table is cleaned on the next successful sync rather than merely hidden. This is an enforced classifier, not a mathematical proof about an arbitrary funder's terms, so confirm the current rules on each official notice.
- State routing links to economic-development agencies in all 50 states. Other state, local, corporate, and foundation listings are partial directory/curated coverage, not an exhaustive live catalog. There is no verified 25–40-opportunity active seed catalog or universal automated dead-link/closed-status checker; verify each opportunity at its official source before applying.
- Grant cards show a 0–55 fit score and a low-competition score with its component math and data source labels. Hard eligibility failures are excluded from actionable matches. Historical win rates are shown only when award and applicant counts are reported; profile-alignment and scarcity heuristics are labeled as estimates, not predictions.
- Autopilot requires a project name, a Vault item tagged as `photo_id`, and at least one Vault document. This checks for an uploaded ID document; it does not verify the document owner's identity. The Autopilot setting is a saved preference and does not submit applications.
- Stark is AutoGrant's AI assistant. It can chat and review Vault uploads before intake is complete, and can read the user's profile, tracker, and extracted Vault contents, draft/edit text assets, update the intake/settings fields it is authorized to edit (including City, State, County, street and ZIP; demographic self-identification and autopilot stay applicant-set), add a grant to the tracker as a draft, change or remove a tracker card, add a budget line item, search grant discovery, and delete Vault items. On request, Stark can compare document contents with their claimed Vault labels; classifications are AI estimates, not document verification. Stark can also draft requested routine business documents after confirmation and saves these as readable text files in the private Vault. Proposal studio drafting still requires a saved intake profile. Generated documents are drafts for human review, not legal, tax, accounting, regulatory, or professional advice. Stark does not create binding contracts, official filings, certifications, signatures, or certified financial statements. It proposes changes first; data-changing actions require user confirmation. Chat responses are request/response, not token-streamed.
- Stark receives the version-controlled product context in `src/lib/ai/project-memory.ts` on each copilot request. This is maintained product guidance, not a complete conversation archive; Stark currently has no source-code, shell, GitHub write, commit, or deployment access.
- Vault deletion removes the database record first and then runs a bounded, best-effort storage cleanup, so a slow object delete cannot report a false failure or leave the row undeleted. Stored text files can be edited in the viewer. Settings save a notification email to the profile and a display name/opt-in flag to the authenticated user's metadata; email notifications are not currently sent.
- Vault supports PDF, DOCX, XLSX, PPTX, ODT/ODS/ODP, TXT, MD, CSV, HTML, RTF, JPG, and PNG uploads. Readable text is extracted from PDF, Word, spreadsheet, presentation, OpenDocument, HTML, RTF, and plain-text formats; JPG/PNG images are transcribed. Readable extracted contents, rather than filenames or slot/category labels, are provided to AI drafting; unreadable files fail explicitly instead of being silently omitted. Image-only PDFs may still be unreadable. The profile stores city, state, ZIP, county and street as one saved location string and, once the profile has all four eligibility columns (`employee_count`, `months_in_business`, `annual_revenue`, `income_band`), four self-reported business facts used for employee-count caps, tenure rules and low/moderate-income requirements. It still has no dedicated EIN, NAICS or business-start-date fields, and self-reported values are not independently verified.
- Amber Grant application advice and two winner interviews are source-linked for the AI and visible in the proposal studio. Other programs have no connected winner case studies yet; public stories do not establish why a funder selected a winner.
- Proposal narratives export as PDF, DOCX, and TXT. Budget exports include PDF, CSV, and a text justification; Vault attachments can be included in the ZIP.
- Grant discovery is driven by the live Grants.gov API and official-source program directories. Directory-only portal rows are shown separately, are not scored as active grants, and are excluded from Smart Match counts. Funder and program rows for each situation the quiz asks about — all twenty NAICS business sectors plus the applicant situations — are regenerated nightly from three free sources — USAspending award records, the ProPublica/IRS 990 index of grantmaking foundations, and the funders' own pages fetched from a keyless search — so a funder appears without a code change. Every candidate must pass one admission gate (non-dilutive, https source, named funder, no stated deadline or amount, demographic rows gated) and is stored as a directory entry quoting only its own record. The former locally generated sample opportunities are removed; an API failure is shown as an error rather than replaced with fake records.
- Requirement extraction returns an explicit `portal_only` checklist when source text is unreadable or the model returns invalid/unsupported JSON; it does not invent requirements or crash the red-team audit for those parser responses.
- Smart Match persists quiz tags to the applicant profile and filters current non-federal listings by demographic, state, business stage, and entity eligibility. Its count excludes directory-only and closed records; live Grants.gov results are searched separately in the main feed.
- AI-generated narratives and budget justifications with a recorded basis are saved to the user's application record and private Vault. Budget lines require a source/basis, applicant-entered amount, purpose, and milestone before they can be included.
- The tracker keeps `draft`, `submission_ready`, externally `submitted`, `under_review`, `awarded`, and `not_selected` states separate. A person must attest to fact accuracy, funder AI-use rules, solicitation requirements, the self-check, and a fresh-eyes review before marking a draft ready; only the applicant can confirm portal submission. Awarded applications include a downloadable post-award follow-through checklist.
- The tracker adds a deadline calendar and a portable `.ics` export covering deadlines the applicant entered and opportunities saved from Matched Grants. When an application is first created, a real funder close date is seeded onto it only if the applicant has not set one; descriptive wording such as "rolling" is never turned into a guessed date, and clearing a date is not overwritten by a later save. The `.ics` file uses all-day events, stable UIDs (re-importing updates instead of duplicating), and display reminders 7, 3, and 1 day before each date. On a phone the export opens the share sheet, so a blob download that fails in mobile Safari is not the only path. The stage-count summary and CSV pipeline export are generated locally. Saved opportunities and tracker deadlines live in browser storage, not the account or database, so clearing site data loses them.
- Grant cards link to public funder research: ProPublica's Nonprofit Explorer 990 search for nonprofits and foundations, USAspending for federal agencies, and a web search for public winner announcements. These are research starting points, not verified recipient lists, and they do not establish any relationship with the funder.
- The deterministic red-team audit checks extracted prompt/section word and character limits, required Vault slots, budget/narrative consistency, and match amounts when those requirements and data are available. The Tracker gate requires saved content, resolved evidence markers, and human attestations, but does not persist or bind a successful audit result to the status transition; it therefore cannot guarantee every solicitation-specific check passed. It also does not validate every allowable-cost rule or complete logic-model alignment. Proposal statements are not yet traceable to exact source-document chunks; review generated text and requirements against the current official solicitation.
- The drafting engine offers an AI-use disclosure draft. Binding certifications, legal filings/contracts, certified financial statements, official licenses/permits, signatures, and final portal submissions remain human-only.
- Exported materials are drafts, not official SF-424/SF-424A forms. The app does not submit applications to grant portals.
- The proposal studio includes a guided submission handoff: official-source link, requirement checklist, export/package, final review, and tracker confirmation. AutoGrant never clicks the portal's final Submit button or attests on the applicant's behalf.
- Application award outcomes are self-reported in the tracker and are not independently verified. The workspace funding total reflects manually recorded deposits; it does not treat an award status, submitted request, or award ceiling as received funding. The dashboard labels this total "recorded awarded" for that reason. Business bank details are typed in for reference only: there is no bank, Plaid, or aggregator connection, so nothing is pulled from an account, and the "Refresh workspace" control reloads saved data rather than contacting a bank.
- Pre-Launch / Established selection is retained in local browser storage and, for signed-in users, Supabase auth metadata. It controls grant-readiness emphasis and workspace guidance.
- SAM.gov stays backend-only for now: the signed-in server lookup needs the server-side `SAM_GOV_API_KEY` Worker secret, and the app shows no SAM.gov check or prompts. UEI/CAGE values are not saved.
- Funder history uses Candid's paid Grants API only when the owner sets the server-side `CANDID_API_KEY` secret. Without a key, or after any Candid failure, AutoGrant reads free IRS Form 990-PF grant rows through DataDawn's open 990 database, which resolves the exact funder name and returns the paid grant rows. Both paths run on the server, ask the applicant for nothing, and never invent a grant. An exact funder-name match is required; a missing or ambiguous name returns no rows instead of another funder's grants.
- The GitHub grant-sync workflow must point at the same Supabase project the app uses: set its `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` repository Actions secrets to that project's values (Supabase → Project Settings → API keys). Never commit them. The workflow reports a skipped or failed sync as a failed run after saving any updated crawler snapshot.
- The app emits privacy-minimized signup, quiz, Vault, Copilot, proposal, export, and grant interaction events through Lovable's runtime event hook when available; it does not send message text or quiz answers. Verify event collection in the published Lovable runtime. Email deadline reminders are not active; settings currently record only an opt-in preference. Deadline dates and the `.ics` calendar export are the in-app alternatives.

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

The visitor tracker is removed from the HTML shell for now. It asked for `/APP-ADDRESS/track.js` on every page and that address does not exist, so the request returned 404. Do not add it back until the Marketing AI app has a real public address; then load `<address>/track.js` once, async, in `src/routes/__root.tsx` with `data-key="sk_6c5a2a304b9f3c27e4291857174e6eba"`.

The Worker is named `makersmarks-autogrant-ai`; the current deployment is <https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev>. `wrangler.jsonc` at the repository root is the deploy target (its `name` must stay `makersmarks-autogrant-ai`), and Cloudflare Workers Builds uses it with build command `npm run build` and deploy command `npx wrangler deploy`.

#### Point Workers Builds at the right Worker

A build can be green and still never reach the site. Workers Builds overrides the `name` in `wrangler.jsonc` with the Worker it is connected to (`WRANGLER_CI_OVERRIDE_NAME`), so a project attached to `autogrant-ai` deploys there successfully while `makersmarks-autogrant-ai` keeps serving its last manual deploy. The account is `8fed817453daae3ad2928081e16d01ce`.

1. **Disconnect the wrong Worker.** Open <https://dash.cloudflare.com/8fed817453daae3ad2928081e16d01ce/workers-and-pages>, select `autogrant-ai`, then **Settings → Builds → Disconnect**. Otherwise every push keeps deploying a second, unconfigured copy.
2. **Connect the right Worker.** Select `makersmarks-autogrant-ai`, then **Settings → Builds → Connect**, and set:

   | Field             | Value                                 |
   | ----------------- | ------------------------------------- |
   | Git provider      | GitHub                                |
   | Repository        | `MakersMarks/autogrant-ai`            |
   | Production branch | `main`                                |
   | Build token       | `autogrant-ai build token`            |
   | Build command     | `npm run build`                       |
   | Deploy command    | `npx wrangler deploy`                 |
   | Root directory    | `/` (leave the dashboard field blank) |

   The Worker's script tag is `494ba563d43b4eb388aaaf51dfa96dc3`. Leave preview builds off unless you set their command to `npx wrangler preview`. Preview builds need the same two build variables as step 3 under their own settings, or every preview serves the configuration page.

   To apply the same settings from the API instead, run `npm run connect:builds`. It also sets the two build variables from step 3 when they are in the environment or `.env.local`; without them the connection still works, but the next build serves the configuration page. It changes only the settings that differ, reports what it applied, and leaves preview builds off when it creates the connection without changing them on later runs. It needs a **user-owned** token from <https://dash.cloudflare.com/profile/api-tokens> with _Workers Builds Configuration: Edit_ and _Workers Scripts: Read_, stored as `CLOUDFLARE_API_TOKEN`; the Builds API rejects account-owned tokens with `Invalid token`, and the existing build token is a deploy credential rather than an API credential. Put the token (and both `VITE_SUPABASE_*` values) in `.env.local`, check the request with `npm run connect:builds -- --dry-run`, then run the command without the flag.

3. **Build variables** (**Settings → Builds → Build variables and secrets**), before the first production build:
   - `VITE_SUPABASE_URL` = `https://amcuaoihfwtffvyjrbuu.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the project's publishable key (`sb_publishable_…`, from Supabase → Project Settings → API keys)

   Both are public values that get inlined into the browser bundle; a build without them serves the "This deployment is missing its Supabase configuration" page. Marking the key secret only hides it in the dashboard.

4. **Runtime values** (**Settings → Variables & Secrets** on the same Worker): `SUPABASE_URL` (the same URL) and `SUPABASE_PUBLISHABLE_KEY` (the same key). Authenticated server functions read these, so sign-in, the grants feed, the tracker and the Vault fail without them even though the page loads. Both are public values, so the server also falls back to the `VITE_` pair compiled into the build (`src/lib/supabase-build-env.server.ts`) when the host sets neither; a host that does set them always wins. The fallback is all-or-nothing, so a host that sets only one of the two keeps the explicit missing-variable error instead of mixing one project's URL with another project's key. The service-role and AI keys are never part of that fallback — they must come from the host's secret store.
5. **Build with the variables.** Saved settings apply to the next build, so trigger one now: push any commit to `main`. With nothing to push, send an empty commit: `git commit --allow-empty -m "Trigger Workers build" && git push`. If a build already ran without them, retry it from **Deployments**.
6. **Verify.** That build shows Build and Deploy succeeded, <https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev> loads the app instead of the configuration error, and `npm run check:deploy` reports `Current`. Put both `VITE_SUPABASE_*` values in `.env.local` first — the same two values you set in step 3 — as the check section explains.

AI calls additionally need `SUPABASE_SERVICE_ROLE_KEY` and one gateway key: `OPENROUTER_API_KEY` (recommended off Lovable) or `LOVABLE_API_KEY`. Through OpenRouter, proposal drafting and scanned-document transcription default to `anthropic/claude-sonnet-5.5` (strongest long-form writing and image understanding) and the tool-calling copilot defaults to `openai/gpt-5.6-terra` (reliable multi-step tool use); override either with `AI_DRAFT_MODEL` / `AI_COPILOT_MODEL`. `LOVABLE_API_KEY` is issued by Lovable and is not available on other hosts, so a Cloudflare deployment needs `OPENROUTER_API_KEY` for AI features. The backend-only SAM.gov entity lookup needs `SAM_GOV_API_KEY`. Set these as Worker secrets (`bun x wrangler secret put <NAME>`) or in the Cloudflare dashboard; GitHub Actions repository secrets are separate and do not configure the Worker. Allowlist the deployed origin in Supabase under Authentication → URL Configuration so confirmation, reset and OAuth links return to the Worker.

#### Check the credentials in order

`npm run check:credentials` walks the three credential groups in the order they gate the app and reports whether each value is present, well-formed and accepted by its provider. It reads `.env`, `.env.local` and the environment, never prints a secret value, and exits `0` when nothing failed, `1` when a value is missing or rejected, and `2` for a usage error such as an unknown group or flag.

```sh
npm run check:credentials                 # OpenRouter, then Lovable, then Supabase
npm run check:credentials -- supabase     # one group: openrouter | lovable | supabase
npm run check:credentials -- --live       # also make one minimal model call to prove the AI key
npm run check:credentials -- --json       # machine-readable, still without secret values
```

- **OpenRouter** — checks `OPENROUTER_API_KEY` against the authenticated `/api/v1/key` endpoint, and checks the effective `AI_DRAFT_MODEL` / `AI_COPILOT_MODEL` against the public model catalog, so a bad override fails before it spends a credit. Create a key at <https://openrouter.ai/keys>.
- **Lovable** — the gateway's model list is public, so only a live call proves a `LOVABLE_API_KEY`; without `--live` the key is reported as unverified rather than valid. Both effective models are checked, because an override written for OpenRouter can name an id Lovable does not list (`claude-sonnet-5-5`, not `claude-sonnet-5.5`). The key is issued inside Lovable and cannot be created elsewhere.
- **Supabase** — checks the build pair (`VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY`) against `/auth/v1/settings`, confirms the runtime pair (`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`) that auth-protected server functions read, and proves `SUPABASE_SERVICE_ROLE_KEY` with an admin-only read plus the `ai_gateway_state` table every AI request consults. Values come from Supabase → Project Settings → API Keys. A value saved with a stray leading `.`, a `Bearer ` prefix or a line break is named as such and tested with that artifact removed, because Supabase rejects the whole value with "Invalid API key" and the fix is one character, not a rotated key. A 402 from OpenRouter is reported with the account-credit or key-limit remedy it actually names, and a free-tier key is labeled as having no purchased credits rather than a balance.

AI drafting needs an AI key **and** `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`: the gateway pause check reads `ai_gateway_state` before every request, so a working OpenRouter key alone still stops with a missing-service-role error.

#### Keep Worker settings in step with the dashboard

Workers Builds warns _Update wrangler.jsonc in your repo to keep settings consistent_ when the Worker in the dashboard and the file do not agree, and offers a pull request that reconciles them. The warning does not fail a build, and `keep_vars: true` does not silence it: the two have to agree.

This project keeps them in step. `wrangler.jsonc` declares the three public plain-text variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `RESUMABLE_DRAFTING`), the logging settings and the current `compatibility_date` that the dashboard holds. Secrets stay on the Worker in the dashboard only. When a dashboard setting changes, change `wrangler.jsonc` to match, or change the dashboard back to the file, so the warning stays away.

`keep_vars: true` still protects any dashboard variable the file does not declare. `wrangler deploy` otherwise deletes every plain-text variable the file does not declare before applying its own, so the next deploy would remove `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` and sign-in, the grants feed and the Vault would fail while the page still loaded. Secrets survive a deployment either way; bindings added only in the dashboard do not.

#### Check whether the deploy is current

`npm run check:deploy` reproduces the Workers Builds bundle: it installs from `bun.lock` with `bun install --frozen-lockfile`, runs the build, then compares the hashed asset filenames the live page requests with the files that build produced. npm-installed dependencies resolve differently and produce different hashes, so the check installs with Bun rather than trusting the current `node_modules`. Vite derives each hash from the file's contents, so matching names mean the deployed browser bundle came from this source and these build variables; a mismatch means the live site is an older build. It also requests every asset the page names and fails if one is missing, so HTML that is ahead of its files does not pass. It builds this checkout, so uncommitted or unpushed work is what gets compared, and the output labels it.

Asset names describe the client build only. A server-only change, such as `src/server.ts` or a `*.server.ts` module, does not alter them, so a fully current client can sit on an older Worker; deploy before relying on server-side behaviour.

```sh
npm run check:deploy                 # build, then compare with the deployed Worker
npm run check:deploy -- --no-build   # compare the existing Bun-stamped .output
npm run check:deploy -- --url https://autogrant-ai.jeremiahdaniels95.workers.dev
```

It exits 0 when current, 1 when stale, and 2 when it cannot compare (missing build variables, unreachable site, no assets) or when the live bundle has no Supabase configuration. `--no-build` refuses an `.output` that was not stamped by a previous Bun run, or whose source, lockfile, or `VITE_SUPABASE_*` build variables changed since that build, rather than reporting a false current or stale result; run the full check once after switching install methods or editing those inputs. It needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the environment or `.env.local` because a build without them hashes differently, and it says so rather than reporting a false stale. It also needs Bun installed (<https://bun.sh>) and will stop with a clear error rather than report a false stale if Bun is missing. It also warns when the live bundle contains no Supabase configuration — how a deploy built without the build variables shows up.
