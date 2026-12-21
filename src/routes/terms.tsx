import { createFileRoute, Link } from "@tanstack/react-router";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

/**
 * The public rules for using AutoGrant. It says what the tool does, that no
 * award is promised, who owns the founder's files and who answers for an AI
 * draft. It makes no price or outcome claim.
 */
export const Route = createFileRoute("/terms")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Terms of Use | AutoGrant AI" },
      {
        name: "description",
        content:
          "The rules for using AutoGrant AI: what the tool does, what it does not promise, your account and your data.",
      },
      { property: "og:title", content: "Terms of Use | AutoGrant AI" },
      {
        property: "og:description",
        content: "The rules for using AutoGrant AI, your account and your data.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/terms` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/terms" }],
  }),
  component: TermsPage,
});

const heading = "font-headline text-lg font-semibold text-forest";
const body = "text-sm leading-relaxed text-slate-700";
const list = "list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700";

function TermsPage() {
  return (
    <div className="min-h-screen bg-paper text-forest">
      <MarketingHeader />
      <section className="ag-hero-glow border-b border-brass/50 bg-forest text-white">
        <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-pale">
            Legal
          </p>
          <h1 className="mt-3 font-headline text-3xl font-bold tracking-[-0.01em] sm:text-5xl">
            Terms of use
          </h1>
          <div className="mt-5 h-1 w-14 rounded-full bg-brass" aria-hidden />
          <p className="mt-5 text-xs font-medium text-brass-pale">
            Last updated 20 December 2026.
          </p>
        </div>
      </section>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <main
          id="main-content"
          className="ag-legal space-y-8 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-8"
        >
        <header className="space-y-3">
          <p className={body}>
            These terms cover our website, iPhone app and Android app. By using AutoGrant AI, you
            agree to them.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className={heading}>What AutoGrant does</h2>
          <p className={body}>
            AutoGrant AI helps you find grant programs and prepare an application. It is a software
            tool, not a funder, a lender or a law firm.
          </p>
          <p className={body}>
            AutoGrant does not send applications for you. You send each application on the
            funder&apos;s own portal.
          </p>
          <p className={body}>
            AutoGrant does not charge you a fee. The app has no ads and no in-app purchases.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>No promise of an award</h2>
          <p className={body}>
            Many more people apply for grants than get one. AutoGrant does not promise that you will
            win a grant.
          </p>
          <p className={body}>
            Each funder makes its own choice and sets its own rules. Check the funder&apos;s own
            notice before you apply.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Your account</h2>
          <ul className={list}>
            <li>You must be 18 or older to use AutoGrant.</li>
            <li>Give true details about yourself and your business.</li>
            <li>
              You are responsible for your password. Tell us if someone else gets into your account.
            </li>
            <li>
              You can delete your account at any time. The{" "}
              <Link to="/privacy" className="underline">
                privacy page
              </Link>{" "}
              explains what we remove.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Your files and text</h2>
          <p className={body}>
            You own the files you upload and the text you write. You allow us to store and read them
            only to run the app for you.
          </p>
          <p className={body}>
            Do not upload private files that belong to someone else. Ask them first. Do not upload
            your Social Security number.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>AI drafts</h2>
          <p className={body}>
            AutoGrant uses AI to draft text from the facts you give it. AI can make mistakes.
          </p>
          <p className={body}>
            Check every fact, number and source before you send an application. You answer for what
            you send to the funder.
          </p>
          <p className={body}>
            Some funders ask you to say when you used AI. Read the funder&apos;s rules first.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Fair use</h2>
          <p className={body}>
            Do not use AutoGrant to break the law or harm others. Do not overload our service or try
            to reach another person&apos;s account or files.
          </p>
          <p className={body}>We can close an account that misuses the service.</p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Other sites</h2>
          <p className={body}>
            AutoGrant links to funder pages and other websites. We do not control those sites. Their
            terms and privacy rules apply there.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Changes and questions</h2>
          <p className={body}>
            We may update these terms. We will change the date at the top when we do. If you keep
            using AutoGrant, the new terms apply.
          </p>
          <p className={body}>
            Email us at{" "}
            <a href="mailto:magoneesupport@gmail.com" className="underline">
              magoneesupport@gmail.com
            </a>{" "}
            with any question about these terms.
          </p>
        </section>
        </main>
      </div>
      <MarketingFooter />
    </div>
  );
}
