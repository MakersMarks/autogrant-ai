import { useState } from "react";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";
import { ArrowRight, FileText, Search, Send } from "lucide-react";
import { EinHelpButton } from "@/components/EinHelpButton";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { JsonLd } from "@/components/marketing/JsonLd";
import { landingGraph } from "@/lib/seo";
import { businessFor, OTHER_BUSINESS_KEY, sortedBusinessOptions } from "@/lib/grants/preview-fit";

/**
 * The five trades most new US businesses pick. They are the first choice a
 * visitor sees because they are the answer most visitors need. Every other
 * trade stays one click away in the picker beside them.
 */
const HOME_TRADES = ["bakery", "retail", "salon", "professional", "construction"] as const;

const homeTradeKeys = new Set<string>(HOME_TRADES);
const ALL_TRADE_OPTIONS = sortedBusinessOptions().filter((type) => type.key !== "any");
const OTHER_TRADE_OPTIONS = ALL_TRADE_OPTIONS.filter((type) => !homeTradeKeys.has(type.key));

const steps = [
  {
    icon: Search,
    title: "Discover",
    body: "Search live federal grants and checked state, local, corporate and foundation programs. Results filter by your trade and your state.",
    detail: "Federal and state programs",
  },
  {
    icon: FileText,
    title: "Draft",
    body: "Draft sections from one saved profile and your Vault. Each section uses your own proof and the funder's scoring rules. You can reuse it next time.",
    detail: "Reusable answers, not rewrites",
  },
  {
    icon: Send,
    title: "Submit",
    body: "Follow each form, letter and sign-up the notice asks for. Each step gets a date. Then file on the funder's portal and save the receipt.",
    detail: "You control the submission",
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
                No loan. You keep full ownership.
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-300/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-200">
                Always free. No credit card.
              </span>
            </div>
            <h1 className="mt-5 font-display text-4xl font-bold leading-[0.95] tracking-tight sm:mt-7 sm:text-6xl lg:text-7xl">
              GRANT MONEY
              <br />
              FOR YOUR BUSINESS.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-teal-50/75 sm:mt-6 sm:text-base">
              Microgrants up to $25,000 and state grants up to $1,000,000. Find your fit in under 2
              minutes.
            </p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-teal-100/70 sm:text-sm">
              No fee if you win. You keep full ownership of your business.
            </p>
            {/* Look around, or take the quiz and see real matches. Both paths
                stay open to a visitor with no account; neither opens the
                sign-in dialog. */}
            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-9">
              <a
                href="/discover-profile"
                onClick={() =>
                  trackEvent("get_started_click", { properties: { placement: "hero" } })
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 shadow-lg shadow-amber-900/20 transition hover:bg-amber-200 sm:w-auto"
              >
                Take the 2-min quiz
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => {
                  trackLovableEvent("grant_directory_opened", { source: "landing" });
                  explore();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-teal-500 px-6 py-3 text-sm font-bold text-white transition hover:bg-teal-400"
              >
                Explore grants
              </button>
              <a
                href="/trust"
                className="hidden items-center gap-2 rounded-full border border-teal-400/30 px-5 py-3 text-sm font-semibold text-teal-100 transition hover:bg-teal-400/10 sm:inline-flex"
              >
                Learn more
              </a>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="hidden text-teal-100/60 sm:inline">Or start with your trade:</span>
              <div className="hidden flex-wrap items-center gap-2 sm:flex">
                {HOME_TRADES.map((key) => (
                  <a
                    key={key}
                    href={`/discover-profile?trade=${key}`}
                    className="rounded-full border border-teal-400/30 px-3 py-1 font-semibold text-teal-100 transition hover:bg-teal-400/10"
                  >
                    {businessFor(key).label}
                  </a>
                ))}
              </div>
              <label className="w-full sm:hidden">
                <span className="sr-only">Pick your trade to start the quiz</span>
                <select
                  aria-label="Pick your trade to start the quiz"
                  defaultValue=""
                  onChange={(event) => {
                    const key = event.target.value;
                    if (key) window.location.assign(`/discover-profile?trade=${key}`);
                  }}
                  className="min-h-9 w-full rounded-full border border-teal-400/30 bg-[#062e2f] px-4 py-1.5 text-xs font-semibold text-teal-100"
                >
                  <option value="">Pick your trade to start</option>
                  {ALL_TRADE_OPTIONS.map((type) => (
                    <option key={type.key} value={type.key}>
                      {type.label}
                    </option>
                  ))}
                  <option value={OTHER_BUSINESS_KEY}>Other — type your business</option>
                </select>
              </label>
              <label className="hidden items-center gap-1.5 sm:inline-flex">
                <span className="sr-only">Pick another trade</span>
                <select
                  aria-label="Pick another trade"
                  defaultValue=""
                  onChange={(event) => {
                    const key = event.target.value;
                    if (key) window.location.assign(`/discover-profile?trade=${key}`);
                  }}
                  className="min-h-8 rounded-full border border-teal-400/30 bg-[#062e2f] px-2 py-1 text-xs font-semibold text-teal-100"
                >
                  <option value="">More trades</option>
                  {OTHER_TRADE_OPTIONS.map((type) => (
                    <option key={type.key} value={type.key}>
                      {type.label}
                    </option>
                  ))}
                  <option value={OTHER_BUSINESS_KEY}>Other — type your business</option>
                </select>
              </label>
            </div>
            <p className="mt-5 text-xs text-teal-100/55 sm:mt-8">
              No account is needed to browse or take the quiz. Log in only to save your workspace.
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
                alt="Bakery owner in a kitchen, reading a grant letter by her laptop"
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
            One workspace, from your first search to a ready package.
          </h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
            Keep your profile, drafts, budgets and deadlines in one place. Write it once, then use
            it again on your next application.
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
              Answer a few questions about your business. You get a real count of checked programs
              that fit you. The same picks open in the directory. No account needed.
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

      <section id="faq" className="border-t border-slate-200 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-3xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            Common questions
          </p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            What to know before you start.
          </h2>
          <Accordion
            type="single"
            collapsible
            className="mt-8 rounded-2xl border border-slate-200 bg-white px-5"
          >
            <AccordionItem value="repay">
              <AccordionTrigger>Do I have to repay the money?</AccordionTrigger>
              <AccordionContent className="text-slate-600">
                No. We list grants and prizes only. You do not repay them, and you keep full
                ownership. We leave out loans and any deal that takes part of your business or a
                share of your sales. We also leave out deals that claim part of what you make. Check
                each funder&apos;s terms before you apply.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="submit">
              <AccordionTrigger>Does AutoGrant send my application in?</AccordionTrigger>
              <AccordionContent className="text-slate-600">
                No. AutoGrant prepares the draft, budget and checklist. You submit on the
                funder&apos;s official portal and keep the receipt.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="facts">
              <AccordionTrigger>Where do the grant facts come from?</AccordionTrigger>
              <AccordionContent className="text-slate-600">
                Federal listings come from Grants.gov. State, local, corporate and foundation
                programs come from the funder&apos;s own page. We show an amount, who may apply and
                a time window only when the funder states it. Confirm every detail on the
                funder&apos;s page.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="account">
              <AccordionTrigger>Do I need an account?</AccordionTrigger>
              <AccordionContent className="text-slate-600">
                No, not for the directory or the match quiz. An account saves your profile, Vault
                files, drafts and tracker.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="vault">
              <AccordionTrigger>Who can see my Vault?</AccordionTrigger>
              <AccordionContent className="text-slate-600">
                Only you. Vault files sit in private storage. AutoGrant sends a file to the AI only
                when you attach it to a draft.
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          <div className="mt-6 rounded-2xl border border-teal-200 bg-teal-50 p-5">
            <p className="text-sm font-bold text-slate-900">
              No EIN yet? The IRS gives them out for free.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              It is your business tax ID. Skip any website that asks for money.
            </p>
            <div className="mt-3">
              <EinHelpButton />
            </div>
          </div>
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
