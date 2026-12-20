import { createFileRoute, Link } from "@tanstack/react-router";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

/**
 * The public statement on AI use and data. It is linked from every marketing
 * footer, and it says in plain words what is collected, who receives it, how
 * long we keep it, how to delete an account, and who answers for the facts in
 * a document. It makes no price or outcome claim.
 */
export const Route = createFileRoute("/privacy")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Privacy and AI Use | AutoGrant AI" },
      {
        name: "description",
        content:
          "What data AutoGrant AI collects, who receives it, how long we keep it, how to delete your account, and how we use AI.",
      },
      { property: "og:title", content: "Privacy and AI Use | AutoGrant AI" },
      {
        property: "og:description",
        content: "What data we collect, who receives it, how long we keep it and how to delete it.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/privacy` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/privacy" }],
  }),
  component: PrivacyPage,
});

const heading = "font-editorial text-lg font-semibold text-slate-900";
const body = "text-sm leading-relaxed text-slate-700";
const list = "list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700";

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
        <header className="space-y-2">
          <h1 className="font-editorial text-3xl font-semibold tracking-[-0.01em]">
            Privacy and AI use
          </h1>
          <p className="text-sm text-slate-600">Last updated 17 December 2026.</p>
          <p className={body}>This policy covers our website, iPhone app and Android app.</p>
          <p className={body}>
            It explains what data we collect, who gets it and how to delete it.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className={heading}>Who we are</h2>
          <p className={body}>
            AutoGrant AI is a grant search and drafting tool for small businesses and nonprofits.
          </p>
          <p className={body}>Email us with any question about this policy.</p>
          <p className={body}>
            <a href="mailto:magoneesupport@gmail.com" className="underline">
              magoneesupport@gmail.com
            </a>
          </p>
          <p className={body}>
            We do not sell your data. We have no ads, no ad tracking and no in-app purchases.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>What we collect</h2>
          <p className={body}>We collect only what the app needs to work.</p>
          <ul className={list}>
            <li>Account: your name, sign-in email and password. Supabase handles your sign-in.</li>
            <li>
              You can also save a phone number and a notification email. We store your email opt-in
              choice.
            </li>
            <li>
              We save your business name and address. We also save your industry and entity type.
            </li>
            <li>
              Your profile can hold your start date and your EIN. It can hold your federal ID,
              employee count and revenue. It also holds your funding goal and purpose.
            </li>
            <li>
              You can choose to share owner facts in your profile. These can include race, ethnicity
              and gender. They can also include LGBTQ+ status.
              <ul className={list}>
                <li>Disability status</li>
                <li>Veteran status</li>
                <li>Low-income or rural status</li>
              </ul>
            </li>
            <li>
              Vault files: the documents and photos you upload. We store each file&apos;s name, type
              and size. We read the text or image to help your draft.
            </li>
            <li>
              Drafts, saved applications, tasks, notes and budgets stay in your account. Some data,
              like quiz answers, stays on your device.
            </li>
            <li>Stark chat stays in your browser or app storage. It clears when you sign out.</li>
            <li>
              If you tap the location button, we get your device coordinates. We send them to the
              U.S. Census Bureau. It finds your city, county and state. We do not save your raw
              coordinates in your account.
            </li>
            <li>
              Bank details are optional: bank name, account type and your last 4 digits. This covers
              the account and routing numbers. We do not store full numbers and have no bank link.
            </li>
            <li>
              You can also record deposits you received yourself. That includes the amount, source
              and date. AutoGrant does not check deposits with a bank.
            </li>
            <li>
              When you look up a price, we log your search text. We also log the month and if a
              price was found. This log has no account ID.
            </li>
            <li>
              Shared prices include the product, store, link, price and date. They also include the
              industry and no account ID.
            </li>
            <li>
              If you grant support access, we store that person&apos;s email. We store any status
              request and the last access time. They can read your profile, tracker and saved bank
              details. They cannot see your Vault files or password.
            </li>
            <li>
              We record usage events when you use the site or app. An event can hold the page path,
              event name and a few step details. It can also hold the referrer, campaign tags,
              country and device type. Signed-in events also store your account ID. Each browser tab
              gets a random session ID. Each browser also saves a random visitor ID in local
              storage. We use it to tell a new visitor from a returning one. It does not come from
              your device or your location. We do not store your IP address.
            </li>
            <li>
              A signed-in account can try to open our analytics page. If that happens, we flag the
              account. We store your email, account ID, time, path and browser text. We alert the
              owner by email and in the owner inbox.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>How we use it</h2>
          <p className={body}>
            Your data runs your account and saves your work. We use it to match grants, draft text,
            check facts and keep your Vault.
          </p>
          <p className={body}>
            Phone reminders run on your device only. AutoGrant does not send email alerts yet.
          </p>
          <p className={body}>
            We use usage events to count visits and find blocks in the flow. We do not put your
            messages in usage events. We do not put Vault text in usage events either. We do not put
            quiz answers in usage events.
          </p>
          <p className={body}>
            Security records help us guard the owner page. We use support data to answer your
            request. We do not sell your data. We do not use it for ads or tracking across apps.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>AI and providers</h2>
          <p className={body}>
            AutoGrant sends data to an AI provider only when you ask for help. That help can be a
            draft, a notice read, a review or a Stark answer. We send only the facts and files that
            request needs. That can be your profile, budget, notice text, chat text or attached
            Vault files.
          </p>
          <p className={body}>
            We do not keep the request except for the draft or message you save. We do not use your
            data to train our own models.
          </p>
          <ul className={list}>
            <li>
              <strong>Google AI Studio.</strong> It handles some drafts and image reads. It receives
              the facts and files it needs.
            </li>
            <li>
              <strong>OpenRouter.</strong> It sends AI text to model makers.
              <ul className={list}>
                <li>Anthropic and Claude</li>
                <li>OpenAI</li>
                <li>Google</li>
                <li>NVIDIA</li>
                <li>Z.AI</li>
              </ul>
            </li>
            <li>
              <strong>Lovable AI gateway.</strong> It is a backup for AI requests. It receives the
              facts and files that request needs.
            </li>
          </ul>
          <p className={body}>
            We do not control how long a provider keeps data or if it trains on it. Each
            provider&apos;s own terms apply. Check their terms before you send private data. Do not
            upload anything you cannot share with a third-party AI provider.
          </p>
          <p className={body}>
            Dictation uses the speech service in your browser or phone. Your audio goes to that
            service, not to AutoGrant. We do not store audio.
          </p>
        </section>

        <section id="third-parties" className="space-y-3 scroll-mt-20">
          <h2 className={heading}>Other providers</h2>
          <ul className={list}>
            <li>
              <strong>Supabase.</strong> It runs sign-in, the database and Vault file storage. It
              stores your account and app data for us.
            </li>
            <li>
              <strong>Cloudflare.</strong> It hosts this site and its server. It keeps standard
              request logs. These logs can include your IP address, browser, time and URL.
            </li>
            <li>
              <strong>U.S. Census Bureau.</strong> It gets your coordinates when you tap the
              location button. It returns your city, county and state.
            </li>
            <li>
              <strong>Census Reporter.</strong> It gets your state and county for local need
              figures. It returns public data from the Census Bureau.
            </li>
            <li>
              <strong>Brave Search and Exa.</strong> They get your price lookup text or the
              owner&apos;s research query. They do not get your account ID or Vault files.
            </li>
            <li>
              <strong>Store pages.</strong> Our server reads public store pages to check a price. No
              account data goes with that request.
            </li>
            <li>
              <strong>Resend.</strong> It sends security alert emails to the owner. The email lists
              the flagged email, account ID, time, path and browser text.
            </li>
            <li>
              <strong>Google Fonts.</strong> Our public pages load fonts from Google. Google gets
              the request data, such as your IP address and browser.
            </li>
            <li>
              <strong>Apple and Google phone services.</strong> Your phone handles reminders,
              location, sharing and file saves. AutoGrant has no ad or crash reporting SDK.
            </li>
            <li>
              <strong>Funder sites.</strong> Links to funder sites open on those sites. Their own
              privacy rules apply.
            </li>
          </ul>
        </section>

        <section id="retention" className="space-y-3 scroll-mt-20">
          <h2 className={heading}>How long we keep data</h2>
          <p className={body}>
            We keep your account data, Vault files, tracker and drafts until you delete them. You
            can delete a Vault file at any time. You can delete any other saved item in the app.
          </p>
          <p className={body}>
            When you delete your account, we remove your sign-in account and its metadata. We also
            remove your profile, tracker, drafts and Vault files and records. We remove the account
            ID from your usage events. Those events stay only as anonymous counts.
          </p>
          <p className={body}>
            Price lookup logs and shared prices have no account ID. They stay in the shared tables.
            Local phone reminders stay on your device until you turn them off.
          </p>
          <p className={body}>
            Stark chat in your browser clears when you sign out. Other local data stays until you
            clear site or app data.
          </p>
          <p className={body}>
            Supabase and Cloudflare keep backups and logs for their own set periods. Copies can stay
            there for a short time after deletion. We do not set those backup periods. Alert records
            stay so the owner can review them.
          </p>
        </section>

        <section id="delete-account" className="space-y-3 scroll-mt-20">
          <h2 className={heading}>Delete your account</h2>
          <p className={body}>
            Sign in and open Settings. Open Delete account and type DELETE to confirm. Press the
            final button to finish. This is permanent and cannot be undone.
          </p>
          <p className={body}>
            It removes your sign-in, profile, tracker, drafts and Vault files. It also removes the
            account link from your usage events.
          </p>
          <p className={body}>
            If you cannot sign in, email us from your sign-in email. We will confirm the request and
            delete the account within 30 days. Provider backups keep copies for a short time. Local
            data on your device can stay after deletion. Clear site or app data to remove it.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>What you should not upload</h2>
          <p className={body}>
            Do not upload your Social Security number. Do not upload a full bank account or routing
            number. Do not upload a password or private material you cannot share. The Vault stores
            what you give it. Remove a file when you no longer need it.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Security and data location</h2>
          <p className={body}>
            We use HTTPS in transit and private storage for Vault files. Access rules limit your
            data to your account. No system is fully secure. Use a strong password and keep it
            private.
          </p>
          <p className={body}>
            Our providers process data in the United States and other countries. Your data can move
            across borders for these services. We do not sell your data.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>AI writes, you answer for the facts</h2>
          <p className={body}>
            AutoGrant uses an AI model to write and to read notices. The model can be wrong. You are
            in charge of every fact and number in a document. That includes dates, partners and
            credentials. Read every draft before you submit it. Fill every bracket with your own
            value.
          </p>
          <p className={body}>
            Some funders ask applicants to say if they used AI to prepare a proposal, and how. Check
            the rules in the notice. If the notice asks, say so in the place it names. AutoGrant
            does not submit anything to a funder for you.
          </p>
          <p className={body}>
            AutoGrant does not decide who can apply, the award amount or the deadline. Those come
            from the funder&apos;s official notice. It is not legal, tax or investment advice, and
            it does not guarantee an award.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Children&apos;s privacy</h2>
          <p className={body}>
            AutoGrant is for adults who run a business or nonprofit. It is not for children under
            13. We do not knowingly collect data from children. If a child made an account, email us
            so we can remove it.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Changes</h2>
          <p className={body}>We will post changes on this page and update the date above.</p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Where to read more</h2>
          <p className={body}>
            The{" "}
            <Link to="/trust" className="underline">
              Trust page
            </Link>{" "}
            lists our data sources and what we do not claim.
          </p>
          <p className={body}>
            The{" "}
            <Link to="/about" className="underline">
              About page
            </Link>{" "}
            has our support contact.
          </p>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
