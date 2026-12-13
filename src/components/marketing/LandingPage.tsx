import { useState } from "react";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";
import { ArrowRight, FileText, Search, Send } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";
import { LearnMore } from "@/components/marketing/LearnMore";
import { JsonLd } from "@/components/marketing/JsonLd";
import { landingGraph } from "@/lib/seo";

const steps = [
  {
    icon: Search,
    title: "Discover",
    body: "Search live federal opportunities alongside checked state, local, corporate and foundation programs — filtered by your business type and your state.",
    detail: "Federal + regional programs",
  },
  {
    icon: FileText,
    title: "Draft",
    body: "Turn one saved profile and Vault into proposal sections grounded in your own evidence, with reusable content blocks and rubric-aware structure.",
    detail: "Reusable answers, not rewrites",
  },
  {
    icon: Send,
    title: "Submit",
    body: "Work through every form, letter and registration the notice names, each with a date, then file on the funder's portal and save the receipt.",
    detail: "You stay in control of submission",
  },
];

export function LandingPage({
  onExplore,
}: {
  /** Opens the public grant preview. The quiz is the guest path, not a sign-in. */
  onExplore?: (() => void) | undefined;
}) {
  // `/landing` renders this page on its own, so it needs its own copy of the
  // same preview. The root gate passes `onExplore` and already owns the modal.
  const [showPreview, setShowPreview] = useState(false);
  const explore = onExplore ?? (() => setShowPreview(true));

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd data={landingGraph()} />
      <MarketingHeader />

      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto grid max-w-[90rem] lg:grid-cols-[1.05fr_0.95fr]">
          <div className="px-6 py-8 sm:py-20 lg:py-24 lg:pl-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))] lg:pr-14">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
              No loan. You keep full ownership.
            </span>
            <h1 className="mt-5 font-display text-4xl font-bold leading-[0.95] tracking-tight sm:mt-7 sm:text-6xl lg:text-7xl">
              GRANT MONEY
              <br />
              FOR YOUR BUSINESS.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-teal-50/75 sm:mt-6 sm:text-base">
              See grants that fit your business, and write the application with AutoGrant.
            </p>
            <div className="mt-3 max-w-md text-left">
              <LearnMore tone="dark" summary="What you get, and what you keep">
                <p>
                  AutoGrant uses your own facts, prices and documents. You review every word before
                  you send it.
                </p>
                <p>
                  Grants and prizes only. A loan or a guarantee must be repaid, and equity, a
                  royalty or an offtake payment takes a share of the business. The site leaves all
                  of them out.
                </p>
              </LearnMore>
            </div>
            {/* Look around, or answer two questions and see real matches. Both
                paths stay open to a visitor with no account; neither opens the
                sign-in dialog. */}
            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-9">
              <button
                type="button"
                onClick={() => {
                  trackLovableEvent("grant_directory_opened", { source: "landing" });
                  explore();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 shadow-lg shadow-amber-900/20 transition hover:bg-amber-200"
              >
                Explore Grants
                <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="/discover-profile"
                onClick={() =>
                  trackEvent("get_started_click", { properties: { placement: "hero" } })
                }
                className="hidden items-center gap-2 rounded-full bg-teal-500 px-6 py-3 text-sm font-bold text-white transition hover:bg-teal-400 sm:inline-flex"
              >
                Get Started
              </a>
              <a
                href="#more"
                className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 px-5 py-3 text-sm font-semibold text-teal-100 transition hover:bg-teal-400/10"
              >
                More information
              </a>
            </div>
            <p className="mt-5 text-xs text-teal-100/55 sm:mt-8">
              No account needed for the directory or the quiz. Login is only for a saved workspace.
            </p>
          </div>
          <div className="relative h-[210px] sm:h-auto sm:min-h-[300px] lg:min-h-[600px]">
            <picture>
              <source
                type="image/webp"
                srcSet="/images/landing-team-640.webp 640w, /images/landing-team.webp 1248w"
                sizes="(min-width: 1024px) 46vw, 100vw"
              />
              <img
                src="/images/landing-team.jpg?v=4"
                alt="Bakery owner in a flour-dusted kitchen reading a grant application beside her laptop and calculator"
                width={1248}
                height={832}
                loading="eager"
                decoding="async"
                fetchPriority="high"
                className="h-full w-full object-cover"
              />
            </picture>
            <div className="absolute inset-0 bg-gradient-to-t from-[#062e2f]/45 via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#062e2f]/55 lg:via-[#062e2f]/10 lg:to-transparent" />
          </div>
        </div>
      </section>

      <section id="how" className="scroll-mt-20 bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            How it works
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            One workspace, from first search to a package you can file.
          </h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
            Your profile, drafts, budgets and deadlines stay in one place. Write it once and reuse
            it on the next application.
          </p>
          <div className="mt-14 grid gap-10 md:grid-cols-3">
            {steps.map(({ icon: Icon, title, body, detail }) => (
              <div key={title} className="border-t-2 border-slate-900/90 pt-6">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-700/10">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-5 font-display text-xl font-bold text-slate-900">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
                <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-700">
                  {detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="quiz"
        className="border-t border-slate-200 bg-[#062e2f] py-16 text-white sm:py-20"
      >
        <div className="mx-auto grid max-w-6xl gap-6 px-6 sm:grid-cols-[1.1fr_auto] sm:items-center">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-300">
              Grant match quiz
            </p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              See which grants you qualify for.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-teal-50/75">
              Answer a few questions about your business. You get a real count of the checked
              programs that fit you, and the same picks open in the directory. No account needed.
            </p>
          </div>
          <a
            href="/discover-profile"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
          >
            Take the quiz
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </section>

      <section id="more" className="scroll-mt-20 border-t border-slate-200 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-3xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            More information
          </p>
          <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            The rules and the sources, in one place.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Open a bubble to read the detail. Nothing here is guessed.
          </p>
          <div className="mt-6 space-y-3">
            <LearnMore summary="Grants only. Nothing repaid, no ownership given up.">
              <p>Grants and prizes only: no loans, guarantees, equity, royalties or offtake.</p>
              <p>
                A program that must be repaid, or that takes a share of the business, is left out of
                the directory and the match list.
              </p>
              <p>A fit score is an estimate, never the odds of winning an award.</p>
            </LearnMore>
            <LearnMore summary="Where the programs come from">
              <p>Live federal opportunities come from Grants.gov.</p>
              <p>
                State, local, corporate and foundation programs are checked by hand and kept in the
                directory.
              </p>
              <p>
                A deadline, an award limit and an eligibility rule always come from the
                funder&apos;s own notice.
              </p>
            </LearnMore>
            <LearnMore summary="What a draft uses">
              <p>
                Drafting reads your saved profile, your budget lines and the documents you uploaded.
              </p>
              <p>
                A number in a draft must appear in those facts, or it is listed for you to replace.
              </p>
              <p>
                A rubric score follows the criteria the funder published. With no published criteria
                there is no score.
              </p>
            </LearnMore>
            <LearnMore summary="Your documents and your data">
              <p>Your Vault is private to your account.</p>
              <p>
                Files are used only to compile and format your grant package. They are not sold.
              </p>
              <p>You can delete a Vault file at any time.</p>
              <p>Visit counts come from our own counter, not a third-party ad script.</p>
            </LearnMore>
            <LearnMore summary="What the site does not claim">
              <p>
                AutoGrant prepares application materials and the package. It does not give legal
                advice and does not guarantee an award.
              </p>
              <p>You review, edit and submit on the funder&apos;s own portal.</p>
            </LearnMore>
          </div>
          <a
            href="/trust"
            className="mt-6 inline-flex items-center gap-2 rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-900 transition hover:border-teal-700"
          >
            Read the full facts
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </section>

      <MarketingFooter />
      {!onExplore && showPreview && (
        <PublicGrantsPreview
          onClose={() => setShowPreview(false)}
          onSignIn={() => {
            window.location.assign("/?signin=1");
          }}
        />
      )}
    </div>
  );
}
