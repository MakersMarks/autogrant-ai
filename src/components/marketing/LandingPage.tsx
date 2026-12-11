import { useState, type ReactNode } from "react";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { ArrowRight, FileText, Landmark, Lock, Search, ShieldCheck, Trophy } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";
import { JsonLd } from "@/components/marketing/JsonLd";
import { landingGraph } from "@/lib/seo";

const trustBadges = [
  { icon: ShieldCheck, label: "Grants only — no loans" },
  { icon: Lock, label: "Private, user-scoped Vault" },
  { icon: Landmark, label: "Official federal sources" },
];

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
    icon: Trophy,
    title: "Win",
    body: "Track requirements, budgets, and deadlines in the same workspace, then file on the funder's portal with everything you need at hand.",
    detail: "You stay in control of submission",
  },
];

function StartAction({
  onStart,
  className,
  children,
}: {
  onStart?: (() => void) | undefined;
  className: string;
  children: ReactNode;
}) {
  if (onStart) {
    return (
      <button type="button" onClick={onStart} className={className}>
        {children}
      </button>
    );
  }
  return (
    <a href="/?signin=1" className={className}>
      {children}
    </a>
  );
}

export function LandingPage({
  onStart,
  onExplore,
}: {
  onStart?: (() => void) | undefined;
  /** Opens the public grant preview. Signing in is the second button, not this one. */
  onExplore?: (() => void) | undefined;
}) {
  // `/landing` renders this page on its own, so it needs its own copy of the
  // same preview. The root gate passes `onExplore` and already owns the modal.
  const [showPreview, setShowPreview] = useState(false);
  const explore = onExplore ?? (() => setShowPreview(true));

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd data={landingGraph()} />
      <MarketingHeader onStart={onStart} />

      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto grid max-w-[90rem] lg:grid-cols-[1.05fr_0.95fr]">
          <div className="px-6 py-8 sm:py-20 lg:py-24 lg:pl-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))] lg:pr-14">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
              Non-dilutive funding only
            </span>
            <h1 className="mt-5 font-display text-4xl font-bold leading-[0.95] tracking-tight sm:mt-7 sm:text-6xl lg:text-7xl">
              THE FUNDING
              <br />
              CATALYST.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-teal-50/75 sm:mt-6 sm:text-base">
              AI-powered grant discovery and proposal drafting. Find federal, state and foundation
              funding that fits your business, then draft the application in the same workspace.
            </p>
            {/* One primary action on a phone. Signing in stays in the header, and
                the quiz link below is the second, quieter path. */}
            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-9">
              <StartAction
                onStart={() => {
                  trackLovableEvent("grant_directory_opened", { source: "landing" });
                  explore();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 shadow-lg shadow-amber-900/20 transition hover:bg-amber-200"
              >
                Explore Grants
                <ArrowRight className="h-4 w-4" />
              </StartAction>
              <StartAction
                onStart={onStart}
                className="hidden items-center gap-2 rounded-full bg-teal-500 px-6 py-3 text-sm font-bold text-white transition hover:bg-teal-400 sm:inline-flex"
              >
                Get Started
              </StartAction>
            </div>
            <p className="mt-5 text-xs text-teal-100/55 sm:mt-8">
              Free during the open beta · No account needed to look at grants and real prices ·{" "}
              <a href="/pricing" className="underline hover:text-white">
                What it costs
              </a>
            </p>
            <p className="mt-2 text-xs text-teal-100/60">
              New to grants?{" "}
              <a href="/discover-profile" className="underline hover:text-white">
                Take the free grant match quiz
              </a>{" "}
              or{" "}
              <a href="/about" className="underline hover:text-white">
                read how AutoGrant works
              </a>
              .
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

      <section id="trust" className="scroll-mt-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden />
            <p className="max-w-xl text-sm leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-900">Powered by official federal data</span>{" "}
              — live opportunities from Grants.gov, plus SAM.gov entity checks when that optional
              integration is enabled.
            </p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {trustBadges.map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-600"
              >
                <Icon className="h-3.5 w-3.5 text-teal-700" aria-hidden />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="how" className="scroll-mt-20 bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            How it works
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            One workspace, from first search to filed application.
          </h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
            AutoGrant AI helps small businesses, researchers, and nonprofits pursue non-dilutive
            funding. Your profile, evidence, drafts, budgets, and deadlines stay together, so
            everything you write once becomes a reusable block on the next application.
          </p>
          <div className="mt-6 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-700">
              <span className="font-semibold text-slate-900">Free during the open beta.</span>{" "}
              After the beta, the price will be posted before anything is charged.
            </p>
            <a
              href="/pricing"
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:border-teal-700"
            >
              See the price
              <ArrowRight className="h-4 w-4" />
            </a>
          </div>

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
