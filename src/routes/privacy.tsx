import { createFileRoute, Link } from "@tanstack/react-router";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

/**
 * The public statement on AI use and data. It is linked from every marketing
 * footer, and it says in plain words what is sent, what is not, and who is
 * responsible for the facts in a document. It makes no price or outcome claim.
 */
export const Route = createFileRoute("/privacy")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Privacy and AI Use | AutoGrant AI" },
      {
        name: "description",
        content:
          "What AutoGrant AI sends to an AI provider, what it keeps private, and why the applicant is responsible for every fact and citation in a document.",
      },
      { property: "og:title", content: "Privacy and AI Use | AutoGrant AI" },
      {
        property: "og:description",
        content: "What is sent to the AI, what stays private, and who answers for the facts.",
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

const heading = "font-display text-lg font-bold text-slate-900";
const body = "text-sm leading-relaxed text-slate-700";

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MarketingHeader />
      <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
        <header className="space-y-2">
          <h1 className="font-display text-3xl font-bold tracking-tight">Privacy and AI use</h1>
          <p className="text-sm text-slate-600">Last updated 13 December 2026.</p>
        </header>

        <section className="space-y-3">
          <h2 className={heading}>What AutoGrant sends to an AI provider</h2>
          <p className={body}>
            When you ask for a draft, a grant read, a document review or a Copilot answer, AutoGrant
            sends only what that request needs: the business profile fields, the budget figures, the
            text of the Vault files you attached, and the notice text. The request goes to the AI
            provider that this deployment is configured with. It is not kept by AutoGrant beyond the
            result you save.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>What you should not upload</h2>
          <p className={body}>
            Do not upload a Social Security number, a bank account or routing number, a password, or
            confidential material you are not allowed to share. The Vault stores what you give it.
            Remove a file when you no longer need it.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Your documents and your data</h2>
          <p className={body}>
            Vault files are private to your account and stored in a private bucket. You can delete a
            file at any time. Traffic statistics are first-party counts. They do not include the
            text of your messages or your quiz answers.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>AI writes, you answer for the facts</h2>
          <p className={body}>
            AutoGrant uses an AI model to write and to read notices. The model can be wrong. Every
            fact, number, date, partner and credential in a document is your responsibility. Read
            every draft before you submit it, and fill every bracketed placeholder with your own
            value.
          </p>
          <p className={body}>
            Some funders now ask applicants to say whether they used AI to prepare a proposal, and
            how. Check the notice's own rules. When the notice asks, disclose it in the place the
            notice names. AutoGrant does not submit anything to a funder for you.
          </p>
          <p className={body}>
            AutoGrant does not decide eligibility, an award amount, or a deadline. Those come from
            the funder's official notice. It is not legal, tax or investment advice, and it does not
            guarantee an award.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Where to read more</h2>
          <p className={body}>
            The{" "}
            <Link to="/trust" className="underline">
              Trust page
            </Link>{" "}
            lists the data sources and what the product does not claim. The{" "}
            <Link to="/about" className="underline">
              About page
            </Link>{" "}
            carries the support contact.
          </p>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
