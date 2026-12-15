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
          "What AutoGrant AI sends to an AI provider, what stays private, and why you must check every fact and source in a document.",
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
            You can ask for a draft, a grant read, a document review or a Copilot answer. For each
            one, AutoGrant sends only what that request needs. That can be your profile and budget
            figures. It can be the Vault files you attached and the notice text. The request goes
            to the AI provider set up for this site. AutoGrant does not keep it except for the
            result you save.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>What you should not upload</h2>
          <p className={body}>
            Do not upload your Social Security number. Do not upload a bank account or routing
            number. Do not upload a password or private material you cannot share. The Vault stores
            what you give it. Remove a file when you no longer need it.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Your documents and your data</h2>
          <p className={body}>
            Vault files are private to your account and stored in private storage. You can delete a
            file at any time. We count site traffic ourselves. These counts do not include the
            text of your messages or your quiz answers.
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
            from the funder's official notice. It is not legal, tax or investment advice, and it
            does not guarantee an award.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className={heading}>Where to read more</h2>
          <p className={body}>
            The{" "}
            <Link to="/trust" className="underline">
              Trust page
            </Link>{" "}
            lists our data sources and what we do not claim. The{" "}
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
