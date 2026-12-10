import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";

export const MARKETING_TEAL = "#062e2f";

function HeaderCta({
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

export function MarketingHeader({
  active,
  onStart,
}: {
  active?: "about" | "pricing" | "try";
  onStart?: (() => void) | undefined;
}) {
  const onLanding = active === undefined;
  const trustHref = onLanding ? "#trust" : "/landing#trust";
  const howHref = onLanding ? "#how" : "/landing#how";

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className="whitespace-nowrap font-display text-base font-bold tracking-tight sm:text-lg"
        >
          AutoGrant <span className="text-teal-700">AI</span>
        </Link>
        <nav className="flex items-center gap-2 text-[11px] font-medium text-slate-600 sm:gap-4 sm:text-sm md:gap-8">
          <a href="/?try=1" className="hidden transition hover:text-slate-900 sm:inline">
            Find grants
          </a>
          <Link
            to="/pricing"
            className={
              active === "pricing"
                ? "font-semibold text-slate-900"
                : "transition hover:text-slate-900"
            }
          >
            Pricing
          </Link>
          <Link
            to="/about"
            className={`${active === "about" ? "font-semibold text-slate-900" : "transition hover:text-slate-900"} hidden sm:inline`}
          >
            About
          </Link>
          <a href={trustHref} className="hidden transition hover:text-slate-900 sm:inline">
            Trust
          </a>
          <a href={howHref} className="hidden transition hover:text-slate-900 md:inline">
            How it works
          </a>
          <a href="/?signin=1" className="transition hover:text-slate-900">
            Login
          </a>
          <HeaderCta
            onStart={onStart}
            className="rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-teal-600 sm:px-5 sm:py-2.5 sm:text-sm"
          >
            Get Started
          </HeaderCta>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="bg-[#062e2f] py-6 text-teal-50/60">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 text-xs sm:flex-row">
        <p>© 2026 AutoGrant AI · Built by Magonee · Non-dilutive funding only.</p>
        <nav className="flex items-center gap-6">
          <Link to="/about" className="transition hover:text-white">
            About
          </Link>
          <Link to="/pricing" className="transition hover:text-white">
            Pricing
          </Link>
          <Link to="/discover-profile" className="transition hover:text-white">
            Grant match quiz
          </Link>
          <a href="/?try=1" className="transition hover:text-white">
            Browse grants
          </a>
          <a href="/landing#trust" className="transition hover:text-white">
            Trust
          </a>
          <a href="/?signin=1" className="transition hover:text-white">
            Login
          </a>
        </nav>
      </div>
    </footer>
  );
}
