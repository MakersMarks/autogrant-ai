# Live audit: drafting and funder reading (20 Dec 2026)

Site: `https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/?test=1`

Test account: `qa.autogrant.20261213@example.com` (Mercer Auto & Diesel, auto repair, pre-launch, St. Cloud, Minnesota, $30,000 goal). No source code changed during the run. No application was submitted.

## Analytics check

The run did not add analytics data.

- Opened the live site with `?test=1`. `sessionStorage["autogrant.analytics.test.v1"]` was `"1"` for the whole run.
- No analytics session id was created (`autogrant.analytics.session.v1` stayed empty).
- A page-level fetch/beacon logger recorded 42 network calls during the audit, including notice reads, draft generation and app updates. None was an analytics call and none had an analytics event name.
- `analytics_events` count was 1,792 before the audit and 1,792 after it. Rows for the QA user id were 0 before and 0 after.
- A query for rows created in the last 30 minutes with `test=1` in the path or the QA user id returned 0 rows.
- The newest analytics row is from 05:59:19 UTC, before the audit started (06:04 UTC).

## What worked

- A fresh grant starts the notice read automatically. Coach K (`christmasgrant.com`) read in about 6 seconds; Job Creation Fund tried and returned a clear "could not read" state.
- Business Freedom's manual re-read finished in about 6.3 seconds. It found the 4 published scoring criteria and their 30/30/20/20 point weights from the page.
- The studio saved the notice text to the Vault and offered the source link and "Read the funder's own wording".
- Export stayed locked while bracketed placeholders remained. The export click showed: "Fill 6 bracketed placeholders before export".
- The audit panel found long sentences and repeated paragraph patterns in the new draft.
- Funder History handled a company honestly: for Darcy's Business it said the IRS index has no exact organization and did not guess a similar funder.
- No page console errors appeared. There was one existing accessibility warning about password fields.

## Findings

### 1. High: drafting the same grant again creates a duplicate application and Vault file

The saved application cannot be resumed in the studio after a new tab.

- A new tab opened Proposal studio with "Continue your saved application". "Open my application" led to the Tracker.
- The Tracker offers only "Edit draft text", Markdown export and Mark Submission-Ready. It has no control to return to the studio.
- Reopening Business Freedom Grant from Find grants → Start proposal loaded the saved notice read, but showed "0 of 1 drafted" even though a saved draft existed from 18 Dec.
- Clicking "Draft all required (1 left)" created a second row in `applications`:
  - Existing: `81365f6f-b058-4b02-90d0-a4d985c47b60` (18 Dec)
  - New: `4775e5f4-d87d-423f-be7e-a4f64cbdbaa9` (20 Dec, 06:13 UTC)
- It also wrote a second Vault file with the same name:
  `Mercer Auto & Diesel - Business Freedom Grant - Funder Requested Document.txt`.
- The Tracker changed from Draft 1 to Draft 2 and showed two Business Freedom Grant rows. The calendar's .ics count went from 2 to 3, Next 30 days from 2 to 3, and Tracked from 2 to 3.
- Opening the studio again still showed "0 of 1 drafted", so the new draft is not restored either.

Expected: reuse the saved application row and Vault file for that grant, or let the Tracker reopen the studio with the saved draft.

### 2. High: Business Freedom Grant's public application questions are missed

The funder page (`https://businessfreedomgrant.com/`) embeds a public Tally form at `https://tally.so/embed/0QzNO6`. It has 3 pages and written questions, including:

- "Briefly describe your business idea or the business you are building. (What problem does it solve? What will you offer?)" — 250 words max
- "Who does your business help, and how will it make their life better?" — 250 words max
- A question ending "...in the next 90 days?" — 250 words max
- "What is one concrete step you've already taken toward this business?" — 150 words max

The live studio said: "The notice lists no separate written questions." It generated 4 sections from the scoring criteria instead, with 211, 263, 268 and 259 words. Three sections exceed the 250-word cap, and the copy tells the founder to paste them into "matching boxes" that do not match the Tally form.

Additional reader problems on this page:

- The reader fetched the same page 3 times as 3 documents: `/`, `/#form` and `/#`. It reported 29,071 characters (3 × 9,689) instead of 9,689.
- The page's "Official Rules" Google Doc link was not read.
- The form reader's supported list is Google Forms, Jotform, Wufoo and Zoho (`src/lib/grants/application-form.ts:5`). Tally is not included.

### 3. High: Coach K's profile, choice and marketing fields become written-response prompts

The Coach K page embeds a LeadConnector form. The automatic read finished in about 6 seconds and read 3,704 characters in full. The studio then showed "6 questions from the notice", calling them "written-response questions":

1. What Year Was Your Business Established? (If Applicable)
2. What City Do You Currently Reside In?
3. What Is Your Current Monthly Revenue?
4. What Will You Use This Grant For?
5. Which Of The Below Describes You Best?
6. How Did You Hear About The Legacy Grant?

Only question 4 is a narrative response. The source page shows the rest as form fields with preset choices (for example Self Employed / Business Owner / Non-Profit Owner, and Referral / Facebook / Instagram / Email Marketing). The Grant Requirements checklist stores 12 items as prompts, including Full Name, Email, Phone, IG Handle, Select Your Business Industry and a page heading. The studio hides the contact items in its summary but still treats the remaining fields as questions to draft.

Risk: AutoGrant will write application sections for fields that should be typed or selected in the form, instead of writing the one narrative answer the funder asks for.

### 4. Medium-high: Job Creation Fund notice read fails on a public page because of a bot-check redirect

The official page (`https://mn.gov/deed/business/financing-business/deed-programs/mn-jcf/`) is public and contains the application steps, application checklist PDF and scoring considerations PDF. The live read returned "AutoGrant could not read a public notice" and saved a portal-only checklist.

The saved extraction note says: "Could not read the public guidelines URL: Only public HTTPS grant pages can be fetched."

Cause observed: `mn.gov` returned a 302 redirect to `http://validate.perfdrive.com/...` (a bot check). The reader rejects any non-HTTPS redirect, so it never gets the page. The message is misleading because the funder URL itself is HTTPS. Because the primary fetch failed, the linked PDFs were not read either. This also matches the earlier portal-only read for the PROMISE Act Grant on the same domain.

### 5. Medium: supplied facts become missing placeholders, and readiness wording contradicts the export lock

The new Business Freedom draft had 19 bracketed placeholder occurrences across 6 unique placeholders:

`[N clients]`, `[X months]`, `[7 years]`, `[Month Year]`, `[$30,000]`, `[$X,XXX]`

Two of these are already in the saved account data:

- `$30,000` is the saved funding goal and the quiz answer says "The applicant is seeking about $30,000."
- `7 years` is in the saved proof notes ("I worked as a mechanic for 7 years") and the founder's voice sample.

The studio asked "What dollar amount belongs with '$30,000'?" and still listed `[7 years]` as missing.

At the same time, the messages disagreed:

- After drafting: "Drafted 1 required document; standards check passed." The document card said "Passes check".
- Prepare to Submit said "Standards check passed / All required documents are drafted and fit the notice limits."
- But export was blocked by 6 bracketed placeholders, and the Prepare to Submit task list said "Finish and export Funder-Requested Document: Fill every bracket, then run the standards check before you export."
- The Tracker's Mark Submission-Ready was disabled.

### 6. Medium: the new draft has voice and consistency problems

- The saved voice sample is first person singular ("I am finally ready to open Mercer..."). The new draft uses "we / our / us" throughout.
- The studio audit found 6 sentences over 35 words, the longest 92 words, plus repeated sentence text or identical paragraph lengths.
- The draft never names the $1,000 award request. It leaves 8 `[$X,XXX]` budget amounts and the audit says: "A grant ceiling is known, but the requested amount is missing."
- The audit says "Matching funds are required, but the required amount or documented commitment is missing." The directory record says `costSharingRequired: false`, and the funder page has no match requirement. This is a false warning.
- Some details are not in the saved facts: a "two-post vehicle lift" (the notes say "a lift and tools"), "shop management software", and "equipment financing" (the notes say "First I will save for a lift and tools").

## Test-account changes made by this run

The normal drafting actions left these test-account changes:

- 1 extra Business Freedom Grant draft row (`4775e5f4-d87d-423f-be7e-a4f64cbdbaa9`) and 1 extra Vault copy of the generated document.
- Saved notice reads for Job Creation Fund and Coach K Legacy Christmas Grant.
- A saved Business Freedom Grant budget state.

No other account was used. No application was marked submission-ready or submitted.
