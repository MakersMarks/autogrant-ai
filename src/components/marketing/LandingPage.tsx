import { Link } from "@tanstack/react-router";
import { ArrowRight, FileText, Landmark, Lock, Search, ShieldCheck, Trophy } from "lucide-react";

const HERO_TEAL = "#062e2f";

const trustBadges = [
  { icon: ShieldCheck, label: "Grants only — no loans" },
  { icon: Lock, label: "Private, user-scoped Vault" },
  { icon: Landmark, label: "Official federal sources" },
];

const steps = [
  {
    icon: Search,
    title: "Discover",
    body: "Search live federal opportunities alongside curated state, local, corporate, and foundation programs — filtered by your location, stage, and funding goal.",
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

export function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <Link to="/landing" className="font-display text-lg font-bold tracking-tight">
            AutoGrant <span className="text-teal-700">AI</span>
          </Link>
          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a href="#about" className="transition hover:text-slate-900">
              About
            </a>
            <a href="#trust" className="transition hover:text-slate-900">
              Trust
            </a>
            <a href="#how" className="transition hover:text-slate-900">
              How it works
            </a>
            <Link to="/" className="transition hover:text-slate-900">
              Login
            </Link>
            <Link
              to="/"
              className="rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
              style={{ backgroundColor: HERO_TEAL }}
            >
              Get Started
            </Link>
          </nav>
          <div className="flex items-center gap-4 md:hidden">
            <Link to="/" className="text-sm font-medium text-slate-600">
              Login
            </Link>
            <Link
              to="/"
              className="rounded-full px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: HERO_TEAL }}
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto grid max-w-[90rem] lg:grid-cols-[1.05fr_0.95fr]">
          <div className="px-6 py-16 sm:py-20 lg:py-24 lg:pl-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))] lg:pr-14">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
              Non-dilutive funding only
            </span>
            <h1 className="mt-7 font-display text-5xl font-bold leading-[0.92] tracking-tight sm:text-6xl lg:text-7xl">
              THE FUNDING
              <br />
              CATALYST.
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-teal-50/75">
              AI-powered grant discovery and proposal generation. Find federal, state, and
              foundation funding that fits your business, then draft the application in the same
              workspace. Grants and prizes — never loans or equity.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link
                to="/"
                className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 shadow-lg shadow-amber-900/20 transition hover:bg-amber-200"
              >
                Explore Grants
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/"
                className="inline-flex items-center gap-2 rounded-full bg-teal-500 px-6 py-3 text-sm font-bold text-white transition hover:bg-teal-400"
              >
                Get Started
              </Link>
            </div>
            <p className="mt-8 text-xs text-teal-100/55">
              Free to use · Save your profile once and reuse it on every application
            </p>
          </div>
          <div className="relative min-h-[300px] lg:min-h-[600px]">
            <img
              src="/images/landing-team.jpg"
              alt="A small team collaborating around a table in a bright office"
              className="h-full w-full object-cover"
            />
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

      <section id="about" className="scroll-mt-20 bg-white py-20 sm:py-24">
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

          <div id="how" className="mt-14 grid gap-10 md:grid-cols-3">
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

      <section className="bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-4xl px-6">
          <figure className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
            <blockquote className="font-display text-xl leading-relaxed text-slate-800 sm:text-2xl">
              “I stopped rebuilding the same answers from scratch. My profile, evidence, and budget
              live in one place, so the second application took a fraction of the time.”
            </blockquote>
            <figcaption className="mt-6 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white">
                DM
              </span>
              <span>
                <span className="block text-sm font-semibold text-slate-900">Dana M.</span>
                <span className="block text-xs text-slate-500">
                  Early-access applicant · Davenport, Iowa
                </span>
              </span>
            </figcaption>
          </figure>
        </div>
      </section>

      <footer className="bg-[#062e2f] py-6 text-teal-50/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 text-xs sm:flex-row">
          <p>© 2026 AutoGrant AI · Non-dilutive funding only.</p>
          <nav className="flex items-center gap-6">
            <a href="#about" className="transition hover:text-white">
              About
            </a>
            <a href="#trust" className="transition hover:text-white">
              Trust
            </a>
            <Link to="/" className="transition hover:text-white">
              Login
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
