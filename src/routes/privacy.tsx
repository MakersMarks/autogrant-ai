import { createFileRoute, Link } from "@tanstack/react-router";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

/**
 * Public privacy policy. It follows the order used by grant and application
 * platforms: who we are, what we collect, how we use and share it, cookies,
 * retention, security, rights, state notices, children, changes and contact.
 * It names categories of data and providers, not internal systems or schemas.
 */
export const Route = createFileRoute("/privacy")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Privacy Policy | AutoGrant AI" },
      {
        name: "description",
        content:
          "How AutoGrant AI collects, uses, shares and protects personal information, and the privacy rights and choices you have.",
      },
      { property: "og:title", content: "Privacy Policy | AutoGrant AI" },
      {
        property: "og:description",
        content:
          "How we collect, use, share and protect personal information, and the rights you have.",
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

const heading = "font-headline text-lg font-semibold text-forest";
const subheading = "pt-2 text-sm font-bold text-forest";
const body = "text-sm leading-relaxed text-slate-700";
const list = "list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700";
const nestedList = "mt-1 list-disc space-y-1 pl-5";

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-paper text-forest">
      <MarketingHeader />
      <section className="ag-hero-glow border-b border-brass/50 bg-forest text-white">
        <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-pale">
            Legal
          </p>
          <h1 className="mt-3 font-headline text-3xl font-bold tracking-[-0.01em] sm:text-5xl">
            Privacy Policy
          </h1>
          <div className="mt-5 h-1 w-14 rounded-full bg-brass" aria-hidden />
          <p className="mt-5 text-xs font-medium text-brass-pale">Last updated 21 December 2026.</p>
        </div>
      </section>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <main
          id="main-content"
          className="ag-legal space-y-8 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-8"
        >
          <header className="space-y-3">
            <p className={body}>This page tells you how we handle your data.</p>
            <p className={body}>
              It covers our website, our iPhone app and our Android app. It also lists your choices
              and rights.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className={heading}>1. Who we are</h2>
            <p className={body}>
              AutoGrant AI helps small businesses find grants and write grant papers. Magonee runs
              this service from Iowa.
            </p>
            <p className={body}>
              Magonee decides how we use your data. Email us if you have a question or a request.
            </p>
            <p className={body}>
              <a href="mailto:magoneesupport@gmail.com" className="underline">
                magoneesupport@gmail.com
              </a>
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>2. What we collect</h2>
            <p className={body}>We collect the data listed below.</p>

            <h3 className={subheading}>Data you give us</h3>
            <ul className={list}>
              <li>
                <strong>Account details.</strong> Your name, sign-in email and password. Our sign-in
                provider handles your password.
              </li>
              <li>
                <strong>Contact details.</strong> A phone number or alert email if you add one. We
                also keep your email opt-in choice.
              </li>
              <li>
                <strong>Business details.</strong> Your business name and address. Your trade,
                entity type and start date. Your tax ID or EIN. Your worker count and revenue. Your
                funding goal and its purpose.
              </li>
              <li>
                <strong>Owner facts.</strong> You choose if we store these facts. You can change or
                remove them at any time.
                <ul className={nestedList}>
                  <li>Race, ethnicity or gender</li>
                  <li>LGBTQ+ status</li>
                  <li>Disability status</li>
                  <li>Veteran status</li>
                  <li>Low-income or rural status</li>
                </ul>
              </li>
              <li>
                <strong>Vault files.</strong> Documents and photos you upload, with each file&apos;s
                name, type and size. We read the text or image when you ask us to use that file.
              </li>
              <li>
                <strong>Your work.</strong> We store drafts, tasks, notes, budgets and quiz answers.
                We also store deposits you record. We keep messages you send our assistant.
              </li>
              <li>
                <strong>Bank details.</strong> Bank name, account type and the last four digits of
                an account. We do not store full account or routing numbers. We do not link to your
                bank.
              </li>
              <li>
                <strong>Support access.</strong> You can let a support person view your account.
                Then we store their email, the request and the last time they had access.
              </li>
              <li>
                <strong>Portal logins.</strong> You choose if you save a portal login. We store the
                sign-in link, your username and password for that funder portal. The password is
                encrypted on our server. We use it only to read that portal for you.
              </li>
              <li>
                <strong>Shared grant questions.</strong> AutoGrant&apos;s owner can read a funder
                portal and share the grant&apos;s form questions and scoring items. Other signed-in
                users can read that shared library. We do not share logins, account details or
                answers. Shared items stay marked as not checked against the public notice.
              </li>
              <li>
                <strong>Shared grant listings.</strong> The owner can use a saved portal login to
                scan a grant website. AutoGrant adds grant details to a shared list. All signed-in
                users can read that list. It adds the grant title and funder. It also adds the
                amount and deadline. It adds who can apply and what the grant needs. The owner can
                set a weekly or monthly scan. It runs on its own. AutoGrant signs in with the saved
                login each time. It does not sign up for newsletters or promotional mail. It still
                stops at a CAPTCHA or code. We store when a scan is due and its last result. We do
                not share logins, cookies, account details or answers. Listings stay marked as read
                from the site, not publicly checked.
              </li>
            </ul>

            <h3 className={subheading}>Data we collect on our own</h3>
            <ul className={list}>
              <li>
                <strong>Usage data.</strong> We log pages you visit and the steps you take. We log
                the buttons and links you click. The log holds the label, page and section only. It
                never holds typed text or form values. We record how many seconds a page stays
                visible. We log the site that sent you, your country and your device type. If you
                are signed in, the event also holds your account ID. We do not store your IP address
                in these events.
              </li>
              <li>
                <strong>Browser IDs.</strong> Each browser tab gets a random session ID. Your
                browser keeps a random visitor ID too. We do not use them to learn about your device
                or where you are.
              </li>
              <li>
                <strong>Server logs.</strong> Our host keeps basic request logs. These logs can hold
                your IP address, browser, time and web address.
              </li>
              <li>
                <strong>Price lookups.</strong> When you look up a price, we store your search
                words. We also store the month and if we found a price. A shared price lists the
                item, store, link, price, date and trade. It has no account ID.
              </li>
              <li>
                <strong>Security records.</strong> If a signed-in account tries to open a locked
                page, we record the email, time, path and browser. We also record the account ID. We
                alert our owner.
              </li>
            </ul>

            <h3 className={subheading}>Data from other sources</h3>
            <ul className={list}>
              <li>
                <strong>Location lookup.</strong> If you tap the location button, we get your device
                coordinates and send them to the <strong>U.S. Census Bureau</strong>. It returns
                your city, county and state. We do not save your raw coordinates in your account.
              </li>
              <li>
                <strong>Public data.</strong> We show local need figures from public data. We also
                read public funder pages and public award records. We read public records like IRS
                990 filings too.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>3. How we use your data</h2>
            <p className={body}>We use your data in these ways:</p>
            <ul className={list}>
              <li>Create and run your account, and save your work between visits.</li>
              <li>Match you with grants, draft papers and check your facts.</li>
              <li>Store and read Vault files only when you ask us to use them.</li>
              <li>Show local need figures and run price lookups you request.</li>
              <li>Count visits, find where people get stuck, and make the service better.</li>
              <li>Protect the service, stop misuse and answer your support requests.</li>
              <li>Meet legal duties, enforce our terms and answer lawful requests.</li>
            </ul>
            <p className={body}>
              Phone reminders run on your device only. AutoGrant does not send email grant alerts
              yet.
            </p>
            <p className={body}>
              We do not use your data for ads. We do not sell your data. We do not track you across
              other apps or sites.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>4. AI features and providers</h2>
            <p className={body}>
              We use AI to write drafts, read grant notices, review your work and answer assistant
              questions. We send data to an AI provider only when you ask for that help.
            </p>
            <p className={body}>
              We share only what the request needs. That can include profile facts and budget
              details. It can also include notice text, messages and Vault files you attach. We do
              not use your data to train our own models. We keep only the draft or message you save.
            </p>
            <ul className={list}>
              <li>
                <strong>Google AI Studio.</strong> It handles some drafts and image reads.
              </li>
              <li>
                <strong>OpenRouter.</strong> It sends each request to a model company.
                <ul className={nestedList}>
                  <li>Anthropic and Claude</li>
                  <li>OpenAI</li>
                  <li>Google</li>
                  <li>NVIDIA</li>
                  <li>Z.AI</li>
                </ul>
              </li>
              <li>
                <strong>Lovable AI gateway.</strong> It acts as a backup path for AI requests.
              </li>
            </ul>
            <p className={body}>
              Each provider has its own privacy terms. We do not control how long it keeps data or
              if it trains on it. Check those terms before you send private data. Do not upload
              anything you cannot share with an AI provider.
            </p>
            <p className={body}>
              Dictation uses the speech service in your browser or phone. We do not receive or store
              your audio.
            </p>
            <p className={body}>
              AI output can be wrong. You must check every fact, date and number before you send it.
              Some funders ask whether you used AI. Check the notice and tell them if it asks.
            </p>
          </section>

          <section id="third-parties" className="scroll-mt-20 space-y-3">
            <h2 className={heading}>5. How we share data</h2>
            <p className={body}>
              We share your data only in the ways listed below. We do not sell it.
            </p>
            <ul className={list}>
              <li>
                <strong>Service providers.</strong> Companies that host, secure, store or support
                the service. They may use the data only to provide those services for us.
              </li>
              <li>
                <strong>AI providers.</strong> As described in section 4, when you use an AI
                feature.
              </li>
              <li>
                <strong>Legal and safety reasons.</strong> If the law, a court order or a valid
                request requires it. We may also share data to keep people safe.
              </li>
              <li>
                <strong>Business changes.</strong> If we merge, sell or reorganize, data may pass to
                the new owner. This page will still apply until it is updated.
              </li>
              <li>
                <strong>At your direction.</strong> For example, when you open a funder&apos;s site.
                Funder sites have their own privacy practices.
              </li>
            </ul>
            <p className={body}>Our main service providers are:</p>
            <ul className={list}>
              <li>
                <strong>Supabase.</strong> It runs sign-in, our database and private file storage.
              </li>
              <li>
                <strong>Cloudflare.</strong> It runs our website, server logs and the remote browser
                that reads a portal when you ask.
              </li>
              <li>
                <strong>U.S. Census Bureau</strong> and <strong>Census Reporter</strong>. They help
                with location lookup and public local data.
              </li>
              <li>
                <strong>Brave Search</strong> and <strong>Exa</strong>. They run price lookup and
                research searches. They do not get your account ID or Vault files.
              </li>
              <li>
                <strong>Resend.</strong> It sends security alert emails to our owner.
              </li>
              <li>
                <strong>Google Fonts.</strong> It loads font files for our public pages.
              </li>
              <li>
                <strong>Apple</strong> and <strong>Google</strong>. They run reminders, location,
                sharing and file saves. We do not include ad or crash reporting tools.
              </li>
              <li>
                <strong>Store pages.</strong> Our server reads public store pages to check a price.
                No account data is sent.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>6. Cookies and browser storage</h2>
            <p className={body}>
              We use small IDs in your browser storage. They keep you signed in and remember your
              choices. They also save your notice choice and count visits. The assistant chat stays
              in your browser until you sign out.
            </p>
            <p className={body}>
              We do not use ad cookies. We do not track you across other sites. You can clear or
              block cookies and storage in your browser or phone settings. Some features, such as
              staying signed in, may stop working.
            </p>
          </section>

          <section id="retention" className="scroll-mt-20 space-y-3">
            <h2 className={heading}>7. How long we keep data</h2>
            <p className={body}>
              We keep your data while you use the service. You can delete it at any time. You can
              delete a Vault file, draft or other saved item too.
            </p>
            <p className={body}>
              When you delete your account, we remove your sign-in, profile, tracker, drafts and
              Vault files. We also remove your saved portal logins and your account ID from usage
              events. The events stay as counts with no name or ID.
            </p>
            <p className={body}>
              Price lookup records and shared prices have no account ID, so they remain. Shared
              grant questions and listings have no account ID and stay in the shared library.
              Security records stay so our owner can review them. Local data on your device stays
              until you clear it.
            </p>
            <p className={body}>
              Our providers keep backups and logs for their own limited periods. Copies may remain
              for a short time after deletion.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>8. How we keep data safe</h2>
            <p className={body}>
              We use HTTPS in transit and private storage for Vault files. Access rules limit your
              data to your account. Saved portal passwords are encrypted. Shared grant questions and
              listings are read on the server only. Only our owner can add them. No system is fully
              secure.
            </p>
            <p className={body}>
              Use a strong password and keep it private. Tell us at once if you think someone else
              can access your account.
            </p>
          </section>

          <section id="your-rights" className="scroll-mt-20 space-y-3">
            <h2 className={heading}>9. Your privacy rights</h2>
            <p className={body}>
              You may have rights under the law where you live. You can ask us to:
            </p>
            <ul className={list}>
              <li>Tell you what data we hold and give you a copy.</li>
              <li>Fix data that is wrong or incomplete.</li>
              <li>Delete your data, except where the law lets us keep it.</li>
              <li>Stop some uses of your data, or limit them.</li>
              <li>Not treat you differently if you use your rights.</li>
            </ul>
            <p className={body}>
              You can delete your account in Settings at any time. Open Delete account and type
              DELETE to confirm. This is permanent and cannot be undone.
            </p>
            <p className={body}>
              You can also email us from your sign-in email to make a request. We may need to verify
              your identity first. You can name another person to ask for you. Give us your written
              permission first. We will answer within 30 days. The law may allow us more time.
            </p>
            <p className={body}>
              We need some data to run the service. If you do not give it, we may not be able to
              offer every feature.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>10. State privacy notices</h2>
            <h3 className={subheading}>California residents</h3>
            <p className={body}>
              If you live in California, you have more rights under state law. The law is the{" "}
              <strong>California Consumer Privacy Act</strong> (CCPA).
            </p>
            <p className={body}>
              You can ask to see, fix, delete or limit the use of your data. You can say no to the
              sale or sharing of your data. We do not sell your data.
            </p>
            <p className={body}>In the last 12 months, we collected these kinds of data:</p>
            <ul className={list}>
              <li>Name and contact details</li>
              <li>Account and business details</li>
              <li>Bank details you choose to add</li>
              <li>Order and price data</li>
              <li>Pages and actions on our site</li>
              <li>Location data you share</li>
              <li>Owner facts you add</li>
              <li>Data used to match grants</li>
            </ul>
            <p className={body}>
              We use and share it as described above. We do not sell or share your data for ads. We
              do not pay you for your data. We do not sell or share data of children under 16.
            </p>
            <h3 className={subheading}>Other U.S. states</h3>
            <p className={body}>
              Other states with privacy laws give you similar rights. Send your request to our
              email. If we say no, you can reply and ask us to check again.
            </p>
            <h3 className={subheading}>Outside the United States</h3>
            <p className={body}>
              We process data in the United States. Our providers may work in other countries too.
              Your data can move across borders for these services.
            </p>
            <p className={body}>
              If you live in Europe, the UK or Switzerland, you may have more rights. You can ask us
              to restrict or object to some uses. You can take back your consent at any time. You
              can also file a complaint with a local regulator.
            </p>
            <p className={body}>
              We rely on your consent and our contract with you. We also rely on our own business
              interests.
            </p>
            <h3 className={subheading}>Do Not Track</h3>
            <p className={body}>
              We do not track you across other sites. So we do not change our data use when a
              browser sends Do Not Track.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>11. Children&apos;s privacy</h2>
            <p className={body}>
              AutoGrant AI is for adults who own or run a business or nonprofit. It is not for
              children under 13. We do not collect data from children on purpose. If a child made an
              account, email us so we can remove it.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>12. What not to upload</h2>
            <p className={body}>
              Do not upload your Social Security number. Do not upload a full bank account or
              routing number. Do not upload a password or anything you cannot share. Remove a Vault
              file when you no longer need it.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>13. Other sites</h2>
            <p className={body}>
              Our pages link to funder sites and other outside sites. Their own privacy rules apply
              when you visit them. We are not responsible for those sites.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>14. Changes to this page</h2>
            <p className={body}>
              We may update this page from time to time. We will post the new version here and
              change the date above. We will give extra notice if a change is important.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className={heading}>15. Contact us</h2>
            <p className={body}>
              Email us if you have a question or a request. Read our{" "}
              <Link to="/trust" className="underline">
                Trust page
              </Link>{" "}
              for our data sources and what we do not claim.
            </p>
            <p className={body}>AutoGrant AI is run by Magonee in Iowa, USA.</p>
            <p className={body}>
              <a href="mailto:magoneesupport@gmail.com" className="underline">
                magoneesupport@gmail.com
              </a>
            </p>
          </section>
        </main>
      </div>
      <MarketingFooter />
    </div>
  );
}
