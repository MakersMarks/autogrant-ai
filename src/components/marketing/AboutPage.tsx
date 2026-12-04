import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  FileCheck2,
  FlaskConical,
  HeartHandshake,
  ListChecks,
  Lock,
  Search,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";

const audiences = [
  {
    icon: Store,
    title: "Small businesses and pre-launch founders",
    body: "State, local, corporate, foundation, and federal programs — including SBIR/STTR topics — matched to your location, stage, and funding goal.",
  },
  {
    icon: FlaskConical,
    title: "Researchers and project teams",
    body: "Research and project-preparation grants, with budgets, milestones, and supporting evidence kept in one place.",
  },
  {
    icon: HeartHandshake,
    title: "Nonprofits and community organizations",
    body: "Program, equipment, and capacity-building funding, tracked from the first search to the funder's portal.",
  },
];

const principles = [
  {
    icon: ShieldCheck,
    title: "Non-dilutive only",
    body: "Grants, prizes, fellowships, and research funding — never loans, lines of credit, equity, or royalties. If a funding gap needs repayable capital, we say so instead of dressing it up as a grant.",
  },
  {
    icon: FileCheck2,
    title: "Show the evidence",
    body: "Drafts are grounded in your saved profile and Vault contents. Missing facts stay visibly missing, and every listing points back to the official source so you can verify a deadline or amount yourself.",
  },
  {
    icon: Lock,
    title: "You are the applicant",
    body: "Every change to your profile, tracker, or Vault asks for confirmation first. You submit on the funder's portal. No guarantees, no auto-submissions, no invented credentials.",
  },
  {
    icon: Users,
    title: "Plain English, no theater",
    body: "Grant work is full of acronyms and inherited rules. We explain them the first time and skip the consultant-speak — the goal is a fundable application, not an impressive-sounding one.",
  },
];

const does = [
  "Find live federal opportunities and curated regional programs",
  "Read notices, extract requirements, and flag rubrics and page limits",
  "Draft proposal sections from your own evidence, with reusable blocks",
  "Keep a private, user-scoped Vault for the documents funders ask for",
  "Build budgets, track deadlines, and audit a draft before you file",
];

const doesNot = [
  "Recommend loans, equity, royalties, or any repayable capital",
  "Submit applications or sign attestations for you",
  "Guarantee an award, a score, or a deadline",
  "Connect to your bank or verify deposits",
  "Replace legal, tax, or accounting advice",
];

export function AboutPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <MarketingHeader active="about" />

      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
            About AutoGrant AI
          </span>
          <h1 className="mt-6 max-w-3xl font-display text-4xl font-bold leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">
            Funding shouldn&rsquo;t depend on who can afford a grant writer.
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-teal-50/75">
            AutoGrant AI is a grant discovery and proposal workspace for small businesses,
            researchers, and nonprofits pursuing non-dilutive money — funding you don&rsquo;t repay
            and don&rsquo;t give up ownership for.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
            >
              Explore Grants
              <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href="/landing#how"
              className="inline-flex items-center rounded-full border border-teal-300/40 px-6 py-3 text-sm font-semibold text-white transition hover:bg-teal-400/10"
            >
              How it works
            </a>
          </div>
        </div>
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
              Why we built it
            </p>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Good projects lose to good paperwork.
            </h2>
          </div>
          <div className="space-y-4 text-base leading-relaxed text-slate-600">
            <p>
              A grant application rewards a specific kind of labor: finding the right program,
              reading a long notice, proving eligibility, assembling evidence, matching a scoring
              rubric, and doing it again next cycle under different rules. Agencies and consultants
              charge for that labor, and most small organizations don&rsquo;t have it on staff.
            </p>
            <p>
              AutoGrant AI puts the repetitive parts in one place — a saved profile, a private
              evidence Vault, drafts grounded in your own facts, and a tracker that remembers what
              each funder asked for. The point isn&rsquo;t to automate your judgment. It&rsquo;s to
              stop you from paying for the same paragraph twice.
            </p>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            Who it&rsquo;s for
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Built for the people doing the work, not the people selling to them.
          </h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {audiences.map(({ icon: Icon, title, body }) => (
              <div
                key={title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <Icon className="h-5 w-5 text-teal-700" aria-hidden />
                <h3 className="mt-4 font-display text-lg font-bold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            What we believe
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Four rules we don&rsquo;t bend.
          </h2>
          <div className="mt-10 grid gap-8 sm:grid-cols-2">
            {principles.map(({ icon: Icon, title, body }) => (
              <div key={title} className="border-t-2 border-slate-900/90 pt-6">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-700/10">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-4 font-display text-lg font-bold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-slate-200 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
                What we do
              </p>
              <ul className="mt-5 space-y-3">
                {does.map((item) => (
                  <li key={item} className="flex gap-3 text-sm leading-relaxed text-slate-700">
                    <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                What we don&rsquo;t do
              </p>
              <ul className="mt-5 space-y-3">
                {doesNot.map((item) => (
                  <li key={item} className="flex gap-3 text-sm leading-relaxed text-slate-600">
                    <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            Where we are today
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Early, and honest about it.
          </h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 p-6">
              <Search className="h-5 w-5 text-teal-700" aria-hidden />
              <h3 className="mt-4 font-display text-base font-bold">Live federal data</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Federal opportunities come from Grants.gov. State, local, corporate, and foundation
                listings are curated records rather than a complete catalog, so verify each one at
                the official source.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 p-6">
              <ShieldCheck className="h-5 w-5 text-teal-700" aria-hidden />
              <h3 className="mt-4 font-display text-base font-bold">Free during early access</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                No card, no tiers, no paywall on the features described above. SAM.gov entity checks
                depend on an optional federal API key, and email reminders are not active yet —
                we&rsquo;d rather tell you than let you assume.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 p-6">
              <BadgeCheck className="h-5 w-5 text-teal-700" aria-hidden />
              <h3 className="mt-4 font-display text-base font-bold">No logo wall — yet</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                We don&rsquo;t have a shelf of customer logos to show you. What we have is a
                workspace that shows its sources, separates drafts from filings, and keeps you in
                control of every claim.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#062e2f] py-14 text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-2xl font-bold sm:text-3xl">
              Start with the next application.
            </h2>
            <p className="mt-2 text-sm text-teal-50/70">
              Save your profile once, then put it to work on every grant that fits.
            </p>
          </div>
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
          >
            Get Started
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
