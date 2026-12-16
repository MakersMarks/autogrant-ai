# AutoGrant AI store listing, privacy answers and review notes

Written from the app code checked on 16 December 2026. Paste each block into the store
console. Check every answer against the live app before you submit. Do not put passwords,
keys or private account details in this file or the repository.

Production links:

- App site: `https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/`
- Privacy and AI use: `https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/privacy`
- Support and About page: `https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/about`
- Support email: `magoneesupport@gmail.com`

## Facts to keep true in both stores

- The app is free. There are no ads and no in-app purchases.
- It finds grants and helps draft applications. It does not submit to funders and does
  not guarantee an award.
- AI can be wrong. The user must review every fact, number, date and citation.
- The app is not legal, tax or accounting advice. It is not a paid grant-writing service.
- The native app hides Google and Apple sign-in buttons until OAuth deep links are set
  up. Use email and password in the listing steps and review notes.
- Phone reminders are local notifications. There is no email or push alert server.
- Do not add competitor names, "best" claims, award promises, or claims that the app
  files applications.

## App Store listing text (iOS)

### App name (29/30 characters)

```text
AutoGrant AI: Grants & Drafts
```

### Subtitle (29/30 characters)

```text
Find grants. Draft proposals.
```

### Promotional text (164/170 characters)

```text
Find grants you do not repay, check your fit, and build an application from your facts and documents. Review every draft, then submit on the funder's official site.
```

### Description (paste as plain text)

```text
AutoGrant AI helps U.S. small businesses and small nonprofits find grants that do not need to be repaid. It also helps you prepare a grant application from your own facts and documents.

FIND GRANTS
- Browse live federal grants from Grants.gov and a checked list of state, local, foundation and corporate programs.
- See the funder's own page and the date the listing was checked.
- Take a short quiz about your business, state, stage and eligibility. The match view hides programs that are closed, in another place or outside the funder's rules.

DRAFT THE APPLICATION
- Answer a short interview about your work, the need and your plan.
- AutoGrant drafts sections from your answers, budget and Vault files.
- Match the funder's tone: technical for federal and SBIR/STTR notices, mission-led for foundations and corporate funders.
- See brackets where a fact is missing. The draft audit flags numbers that do not trace to your evidence and long paragraphs with no clear detail.
- Build an itemized budget and look up listed prices on public store pages. AutoGrant does not guess prices.
- Export a TXT file, a PDF or a full application ZIP with documents, budget and checklists.

KEEP EVIDENCE AND TRACK DEADLINES
- Store documents and photos in a private Vault. AutoGrant reads PDF, DOCX and TXT files. You can delete a file at any time.
- Track status, tasks, notes and recorded awards. Export dates to a calendar (.ics file).
- On iPhone, turn on phone reminders in Settings. Get a local alert at 9:00 AM on 7, 3 and 1 day before each saved closing date. The app can also save and share files and opens outside links in Safari.

ASK STARK
- Stark is a grant copilot. Ask it about grant rules, ask it to read a notice, or ask it to update your account. It asks before it changes your data.

WHAT AUTOGRANT DOES NOT DO
- It does not submit applications. You submit on the funder's official site.
- It does not guarantee an award. It does not decide who can apply or what a funder will pay.
- AI can be wrong. Read every draft and check every fact, number, date and citation. Some funders ask if you used AI. Check the notice and tell the funder if required.
- AutoGrant is not legal, tax or accounting advice. It is not a professional grant-writer service.

FREE AND PRIVATE
AutoGrant AI is free to use. There are no ads and no in-app purchases. Vault files are private to your account. Read the Privacy and AI use page to learn what is sent to AI, what data is stored and how to delete your account.
```

### Keywords (96/100 characters)

```text
small business,nonprofit,grant finder,grant application,funding,proposal,deadline,budget,SBIR,AI
```

### Other App Store Connect fields

- Primary category: **Business**. Secondary category: **Productivity**.
- Price: **Free**. In-app purchases: **None**.
- Privacy Policy URL: use the `/privacy` URL above.
- Support URL: use the `/about` URL above.
- Marketing URL: use the app site above.
- Copyright: enter the legal owner name on your Apple Developer account.
- App Review contact: enter your own name, email and phone in App Store Connect.
- Age rating: complete the questionnaire truthfully. Do not claim unrestricted web
  access; outside links open in Safari, not inside the app. Confirm how Apple treats the
  AI chat before you finish the questionnaire.
- Export compliance: `ITSAppUsesNonExemptEncryption` is already `false` in
  `ios/App/App/Info.plist`. Confirm the app uses only standard HTTPS and OS encryption.
- App icon: use the brand icon set already in the Xcode project. It must not have alpha
  transparency.
- Screenshots: show real screens. Use the TestFlight/review account. Do not show real
  personal data, real emails or private files. Good screens to capture: home, grant
  matches, quiz, proposal studio, Vault, tracker/calendar and phone reminders in Settings.

## Google Play listing text (Android)

### App name (29/30 characters)

```text
AutoGrant AI: Grants & Drafts
```

### Short description (68/80 characters)

```text
Find grants, check your fit, and draft applications from your facts.
```

### Full description (paste as plain text)

```text
AutoGrant AI helps U.S. small businesses and small nonprofits find grants that do not need to be repaid. It also helps you prepare a grant application from your own facts and documents.

FIND GRANTS
- Browse live federal grants from Grants.gov and a checked list of state, local, foundation and corporate programs.
- See the funder's own page and the date the listing was checked.
- Take a short quiz about your business, state, stage and eligibility. The match view hides programs that are closed, in another place or outside the funder's rules.

DRAFT THE APPLICATION
- Answer a short interview about your work, the need and your plan.
- AutoGrant drafts sections from your answers, budget and Vault files.
- Match the funder's tone: technical for federal and SBIR/STTR notices, mission-led for foundations and corporate funders.
- See brackets where a fact is missing. The draft audit flags numbers that do not trace to your evidence and long paragraphs with no clear detail.
- Build an itemized budget and look up listed prices on public store pages. AutoGrant does not guess prices.
- Export a TXT file, a PDF or a full application ZIP with documents, budget and checklists.

KEEP EVIDENCE AND TRACK DEADLINES
- Store documents and photos in a private Vault. AutoGrant reads PDF, DOCX and TXT files. You can delete a file at any time.
- Track status, tasks, notes and recorded awards. Export dates to a calendar (.ics file).
- On Android, turn on phone reminders in Settings. Get a local alert at 9:00 AM on 7, 3 and 1 day before each saved closing date. The app can also save and share files through the share sheet and opens outside links in your phone browser.

ASK STARK
- Stark is a grant copilot. Ask it about grant rules, ask it to read a notice, or ask it to update your account. It asks before it changes your data.

WHAT AUTOGRANT DOES NOT DO
- It does not submit applications. You submit on the funder's official site.
- It does not guarantee an award. It does not decide who can apply or what a funder will pay.
- AI can be wrong. Read every draft and check every fact, number, date and citation. Some funders ask if you used AI. Check the notice and tell the funder if required.
- AutoGrant is not legal, tax or accounting advice. It is not a professional grant-writer service.

FREE AND PRIVATE
AutoGrant AI is free to use. There are no ads and no in-app purchases. Vault files are private to your account. Read the Privacy and AI use page to learn what is sent to AI, what data is stored and how to delete your account.
```

### Other Play Console listing fields

- App category: **Business**.
- Tags: choose the closest match Play offers, such as grants, small business or
  productivity. Do not pick finance or lending tags unless Play requires them.
- Price: **Free**. In-app purchases: **None**. Ads: **No**.
- Contact email: `magoneesupport@gmail.com`.
- Website: app site URL.
- Privacy policy URL: `/privacy` URL. You must update the page first (see below).
- App access: use the review instructions at the end of this file.
- Graphics: app icon 512 x 512 PNG (32-bit, no transparency), feature graphic 1024 x 500,
  at least 2 phone screenshots. Add tablet screenshots if you list the app for tablets.
- Target audience: business owners and nonprofit staff. Choose the adult audience that
  fits the app. Do not select children or families.

## Privacy answer checklist

These answers are based on the current code and the public `/privacy` page. They are a
starting point, not legal advice. Confirm every line with the live app and your service
providers before you press submit.

### First fix these gaps

- [ ] **Update the public `/privacy` page before submitting.** It currently explains AI
  use, what not to upload, private Vault storage and analytics in general terms. Apple and
  Google need a full privacy policy. Add:
  - [ ] Who runs AutoGrant AI, contact email and mailing address if required.
  - [ ] What data is collected: account name, email, optional phone, optional
    notification email, business profile, business address/location, funding goal and
    purpose, self-reported owner facts, Vault files and photos, drafts, chat messages,
    budgets, price lookups, tracker data, deposit records and bank reference details,
    support access records and usage analytics.
  - [ ] How each type is used, including grant matching, drafting, Vault processing,
    reminders, analytics and account support.
  - [ ] Third-party services: Supabase (auth, database, storage), Cloudflare (hosting and
    logs), AI providers (Google AI Studio/Gemini, OpenRouter models, Lovable AI gateway;
    models may include Anthropic and OpenAI), the U.S. Census geocoder for address lookup,
    Brave/Exa for the owner's public web research brief (no user files), Resend for owner
    security alerts, and Google Fonts on the public site. Name each provider and what it
    receives.
  - [ ] AI processing details: what is sent, whether providers store or use it for
    training, and how long they keep it. Check your actual provider settings and write
    what is true.
  - [ ] Retention periods and deletion: what is deleted at once, what may remain in
    backups or logs, and how long it stays.
  - [ ] Account deletion steps: Settings > Delete account > type DELETE, plus a way for
    people who cannot sign in to ask for deletion by email.
  - [ ] Security, data location/international transfer, children's privacy, changes to the
    policy and effective date.
  - [ ] A clear statement that AutoGrant does not sell personal data and has no ads or
    tracking for advertising.
  - [ ] Decide whether the policy is for the website and the apps. Add the same text or a
    short app section that covers the iOS and Android app.
- [ ] **Fix account deletion before store submission.** The delete function removes the
  sign-in account, profile, applications and Vault files/records. It does not remove
  `analytics_events` rows that carry `user_id`. Remove or anonymize those rows when an
  account is deleted. Also confirm every other user-owned table is removed by cascade
  (including draft jobs/sections and any future tables) and check server logs.
- [ ] **Check the price lookup log.** `price_searches` stores the item query, month and
  found flag, with no account id. Decide whether to declare in-app search history or stop
  logging raw queries. Disclose it in the privacy policy.
- [ ] **Check the real data list in Supabase.** List the tables and storage folders that
  hold user data and make sure the policy, Apple App Privacy and Play Data safety all
  match that list.
- [ ] **Confirm AI provider retention and training settings.** The current privacy page
  says AutoGrant does not keep an AI request except the saved result. Confirm that your
  providers do not keep or train on the data, or disclose it if they do.
- [ ] **Use the existing QA account for review.** Do not create another browser test
  account. Put its password only in App Store Connect and Play Console. Before submitting,
  sign in and add one saved grant with a real future closing date so a reviewer can test
  phone reminders. Check that the account can delete itself or be reset for review.
- [ ] **Confirm the public support email works.** It is currently
  `magoneesupport@gmail.com`.
- [ ] **Confirm microphone/dictation.** The public site offers browser speech dictation via
  the Web Speech API. Test whether it works in the iOS and Android app. If it does not
  work, remove the unused microphone permission text. If it does work, explain how audio
  is handled and whether it is sent to Apple/Google speech services.
- [ ] **Confirm production error reporting.** The code only calls the Lovable error hook
  when the editor preview provides it. Confirm production does not send crash reports to
  a third party. If you add crash reporting, update both stores.
- [ ] **Confirm no tracking or ads.** There are no ad SDKs, no ATT prompt and no
  cross-app tracking. `NSPrivacyTracking` is `false` in `PrivacyInfo.xcprivacy`.
- [ ] **Export compliance.** Keep `ITSAppUsesNonExemptEncryption` false unless you add
  non-standard encryption. Confirm your answer in App Store Connect.
- [ ] **Content rights.** You need the right to use every screenshot, logo, photo and
  directory description you show. The grant listings come from public sources, but check
  any copied quote or photo before using it in store art.

### Apple App Privacy answers (App Store Connect)

Use **Data linked to you** for the items below. Do not select "Used to track you" for any
item. AutoGrant has no advertising or cross-app tracking.

| Apple data type | Collect? | Linked? | Purpose | Why / check |
| --- | --- | --- | --- | --- |
| Contact Info → Name | Yes | Yes | App Functionality | Name typed at signup and saved in the account. |
| Contact Info → Email Address | Yes | Yes | App Functionality | Sign-in email and optional notification email. |
| Contact Info → Phone Number | Yes | Yes | App Functionality | Optional phone field in Settings. |
| Contact Info → Physical Address | Yes | Yes | App Functionality | Business street/city/county/state/ZIP entered in the profile. |
| Sensitive Info → Racial or Ethnic Data, Sexual Orientation, Disability or Medical Information, Other Sensitive Info | Yes, where stored | Yes | App Functionality | Self-reported owner facts saved in the profile/demographics and sent to AI when drafting: race/ethnicity, woman-owned, LGBTQ+, disability/neurodivergent, veteran/military spouse, low-income/rural. Pick the matching Sensitive Info types that App Store Connect offers. Mark optional fields as optional if the console asks. |
| Financial Info → Other Financial Info | Yes | Yes | App Functionality | Funding goal, budget lines, application amounts, deposits, and bank reference details. The bank form stores only the account type, institution name and last 4 digits of the account and routing numbers. Confirm it never stores full account or routing numbers. |
| Location → Coarse Location | Yes | Yes | App Functionality | Saved city/county/state from typed input or device lookup. |
| Location → Precise Location | Check | Yes | App Functionality | The device location button sends coordinates to the server for the Census lookup. If you store or log those coordinates, declare Precise Location. If they are processed and discarded without logging, confirm Apple's current rule before leaving it out. |
| User Content → Photos or Videos | Yes | Yes | App Functionality | Photos or images uploaded to the Vault or chosen from the library/camera. |
| User Content → Other User Content | Yes | Yes | App Functionality | Vault documents, drafts, chat inputs, budget notes, tracker notes and other text the user enters. |
| Identifiers → User ID | Yes | Yes | App Functionality | Supabase account id that owns the profile, files and tracker. |
| Usage Data → Product Interaction | Yes | Yes | Analytics | First-party analytics: page views, button/funnel events, device type, path, referrer/UTM words, country and a per-tab session id. Signed-in events store the user id. No ads, no cross-app tracking. |
| Search History | Check | No | Analytics or App Functionality | Price lookup queries are logged in `price_searches` with month and found flag, no account id. Either declare it or stop storing raw queries. |
| Diagnostics | No, unless added | — | — | No crash-reporting SDK found in the app code. Check hosting logs and any future monitoring. |
| Audio Data | Check | — | — | Only if dictation audio reaches AutoGrant or a speech provider. The app does not store audio. |

- Data used to track you: **None**.
- Data used for advertising: **None**.
- Third-party advertising: **No**.
- App Analytics: the app does not use Apple's analytics; your own server analytics are
  covered by Product Interaction.
- Privacy manifest: `ios/App/App/PrivacyInfo.xcprivacy` says tracking is off and declares
  UserDefaults (CA92.1) and file timestamps (C617.1). Update it if you add SDKs or APIs
  that need new reasons.

### Google Play Data safety answers

Use **Data collected** for items sent off the device or saved to the account. Review the
Play Console definitions for "ephemeral" and "shared" before you submit. If an AI provider
processes user content on your behalf, confirm with Play's current rules whether that is
service-provider processing or "sharing", and answer truthfully.

| Play data type | Collected? | Linked to user? | Optional? | Purpose | Notes |
| --- | --- | --- | --- | --- | --- |
| Personal info → Name | Yes | Yes | No | App functionality | Signup name. |
| Personal info → Email address | Yes | Yes | No | App functionality | Sign-in email and optional notification email. |
| Personal info → Phone number | Yes | Yes | Yes | App functionality | Optional Settings field. |
| Personal info → Address | Yes | Yes | Check each field | App functionality | Business street/city/county/state/ZIP. Some fields may be required for matching. |
| Personal info → User IDs | Yes | Yes | No | App functionality, Analytics | Supabase account id; analytics events also store it when signed in. |
| Personal info → Race and ethnicity | Yes, if stored | Yes | Yes | App functionality | Self-reported owner facts from the quiz/profile. |
| Personal info → Sexual orientation | Yes, if stored | Yes | Yes | App functionality | Self-reported LGBTQ+ owner fact. |
| Personal info → Other info | Yes | Yes | Yes | App functionality | Veteran/military spouse, disability/neurodivergence, low-income/rural status, business stage and other eligibility facts. |
| Financial info → Other financial info | Yes | Yes | Check each field | App functionality | Funding goal, budgets, deposits, and bank reference details (last 4 digits of account and routing numbers only). No full bank account connection. |
| Location → Approximate location | Yes | Yes | Yes | App functionality | City/county/state saved from typed input or lookup. |
| Location → Precise location | Check | Yes | Yes | App functionality | Device coordinates from the location button. Mark processed ephemerally only if you confirm the server and Census call do not store or log them. |
| Photos and videos → Photos | Yes | Yes | Yes | App functionality | Images uploaded to the Vault or selected with the file/photo picker. No video upload. |
| Files and docs | Yes | Yes | Yes | App functionality | Vault documents and exported drafts/files. |
| Audio files | Check | — | Yes | App functionality | Only if dictation audio is received or stored. Confirm platform speech behavior. |
| Messages → Other in-app messages | Check | Yes | Yes | App functionality | Chat messages with Stark stay in browser storage; they are sent to the AI provider for each reply. Declare if you keep chat on the server or treat provider processing as collection. Otherwise cover chat inputs under Other user-generated content and explain in the policy. |
| App activity → App interactions | Yes | Yes | No | Analytics | First-party page views, clicks/funnel events, device type, path, referrer/UTM words, country and per-tab session id. |
| App activity → In-app search history | Check | No | Yes | Analytics or App functionality | Price lookup queries in `price_searches` (query, month, found; no account id). Declare or stop logging raw queries. |
| App activity → Other user-generated content | Yes | Yes | Yes | App functionality | Drafts, tracker notes, chat inputs and other text saved in the account. |
| App info and performance → Crash logs / Diagnostics | No, unless added | — | — | — | No crash SDK found. Check Cloudflare/server logs. Add this if you enable reporting. |
| Device or other IDs | No | — | — | — | No advertising ID or device ID. The analytics session id is a random per-tab label, not a device id. |

- Data encrypted in transit: **Yes**. Confirm every endpoint uses HTTPS.
- Data deletion: **Yes**. Use in-app Settings > Delete account. After you fix the
  `analytics_events` gap and update `/privacy`, provide the public deletion page URL
  (for example the updated `/privacy` page with deletion steps and the support email).
- Ads: **No**.
- Independent security review: **No**, unless you pay for and complete one.
- Families policy: not a children's app. Pick the adult target audience.
- Financial features: AutoGrant is not a bank, lender, payment app or investment app. It
  helps find grants, draft budgets and record self-entered deposits. Answer the financial
  features questionnaire truthfully. If it triggers a declaration, explain that there is
  no money movement or credit product.

### Apple and Google content declarations

- **App access (Play) and App Review sign-in (Apple):** email and password are required
  to save data. Google and Apple buttons are hidden in the app. Use the review account
  below.
- **Ads:** none.
- **In-app purchases:** none.
- **User-generated content:** no public profiles, feeds, comments or public uploads. The
  Vault and AI chat are private to the signed-in user. Say this in review notes if asked.
- **AI:** the app provides AI drafts and a copilot. It tells users to check facts and
  warns that AI can be wrong. Some funders require AI disclosure. Do not claim drafts are
  human-written or guaranteed error-free.
- **Government/health/children:** no.
- **News:** no.

## App Review notes (paste into App Store Connect)

Replace the password placeholder in App Store Connect only. Do not save the password in a
file or the repository. If the password changes, update it there before resubmission.

```text
AutoGrant AI is a free grant discovery and application drafting app for U.S. small businesses and small nonprofits. An account is required so applicants can save a business profile, drafts, deadlines, budget and private Vault files.

Review account:
Email: qa.autogrant.20261213@example.com
Password: [enter the current QA account password here]

How to sign in:
Use the email and password form on the welcome screen. Google and Apple sign-in buttons are hidden in the iOS app because OAuth callback links are not set up for the native shell yet. Email and password is the full sign-in path.

What to test:
1. Sign in and open the workspace. Use the quiz, Explore Grants or Matched Grants to save a grant with a real future closing date.
2. Open Settings > Phone deadline reminders > Turn on phone reminders. Allow notifications. Reminders are local notifications at 9:00 AM on 7, 3 and 1 day before a saved closing date. The list updates when saved closing dates change. There is no push server.
3. Save or share a file. Open Deadline calendar and save the .ics file, or open Proposal Studio and export a TXT, PDF or application ZIP. The iOS share sheet should open.
4. Tap an outside funder link. It opens in Safari through the Browser plugin. Links inside AutoGrant stay in the app.
5. Turn on Airplane Mode. The app shows a no-internet banner. If the page cannot load, it shows a local No internet page with a Try again link.
6. Tap the device location button in onboarding or Settings. The app asks for location permission only after the tap, then fills city and state from the U.S. Census geocoder. The location purpose text is in Info.plist.
7. Open Settings > Delete account to see the account deletion path. Type DELETE and delete the account permanently.

Native features:
This is a Capacitor app with native local deadline reminders, native file save/share, system browser links, native geolocation, native splash and status bar handling, and a local offline fallback. The web content loads from our production site so content fixes ship without a new build.

Account deletion:
Settings > Delete account > type DELETE > Delete account permanently. This deletes the sign-in account, business profile, application tracker and Vault files and records. [Before submitting, remove this note and confirm analytics rows are also deleted.]

Data and AI:
AutoGrant sends only the facts, documents and notice text needed for each request to an AI provider. AI drafts can be wrong and may show bracketed placeholders. The app does not submit applications, does not guarantee awards and is not legal or tax advice. Users review and submit on the funder's site. There are no ads, no in-app purchases and no public user-generated content.

Permissions:
- Notifications: local grant deadline reminders only.
- Location: optional address lookup, only after the user taps the location button.
- Photos and camera: only when the user chooses a document or photo for their private Vault.
- No background location, contacts, tracking or advertising access.

Support: magoneesupport@gmail.com
```

## Google Play App access instructions

Paste this in Play Console > App content > App access. Put the password only in the Play
Console field.

```text
AutoGrant AI needs an account to save the business profile, drafts, deadlines, budget and private Vault files.

Review account:
Email: qa.autogrant.20261213@example.com
Password: [enter the current QA account password here]

Sign in with the email and password fields on the welcome screen. Google and Apple sign-in are hidden in the Android app. After sign-in, open Settings > Phone deadline reminders to test local notifications. Save a grant with a future closing date to see reminders. Deadline calendar, Proposal Studio and the Vault have file save/share actions. Outside funder links open in the phone browser. Account deletion is in Settings > Delete account.
```

## Before you press submit

- [ ] Update `/privacy` with the missing sections above.
- [ ] Fix account deletion so analytics rows tied to the user id are removed or anonymized.
- [ ] Decide how to handle price lookup queries and chat storage, then answer the matching
  privacy questions consistently in both stores and the policy.
- [ ] Confirm AI provider settings, retention and subprocessors.
- [ ] Test the review account and phone reminders on a real device. Reset the account data
  after review if needed.
- [ ] Capture screenshots on a clean review account. Remove personal emails, files and
  test-note text.
- [ ] Check that the store listing says **free** and has **no in-app purchases**.
- [ ] Confirm the app icon, feature graphic and screenshots have no third-party marks you
  cannot use.
- [ ] Keep `docs/mobile-release.md` open for the Xcode archive and Play Console upload
  steps.
