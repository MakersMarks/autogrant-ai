import { Link } from "@tanstack/react-router";

export const MARKETING_TEAL = "#062e2f";

export function MarketingHeader({ active }: { active?: "about" }) {
  const onLanding = active !== "about";
  const trustHref = onLanding ? "#trust" : "/landing#trust";
  const howHref = onLanding ? "#how" : "/landing#how";

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/landing" className="font-display text-base font-bold tracking-tight sm:text-lg">
          AutoGrant <span className="text-teal-700">AI</span>
        </Link>
        <nav className="flex items-center gap-2 text-[11px] font-medium text-slate-600 sm:gap-4 sm:text-sm md:gap-8">
          <Link
            to="/about"
            className={
              active === "about"
                ? "font-semibold text-slate-900"
                : "transition hover:text-slate-900"
            }
          >
            About
          </Link>
          <a href={trustHref} className="transition hover:text-slate-900">
            Trust
          </a>
          <a href={howHref} className="hidden transition hover:text-slate-900 md:inline">
            How it works
          </a>
          <Link to="/" className="transition hover:text-slate-900">
            Login
          </Link>
          <Link
            to="/"
            className="rounded-full px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:brightness-110 sm:px-5 sm:py-2.5 sm:text-sm"
            style={{ backgroundColor: MARKETING_TEAL }}
          >
            Get Started
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="bg-[#062e2f] py-6 text-teal-50/60">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 text-xs sm:flex-row">
        <p>© 2026 AutoGrant AI · Built by MakersMarks · Non-dilutive funding only.</p>
        <nav className="flex items-center gap-6">
          <Link to="/about" className="transition hover:text-white">
            About
          </Link>
          <a href="/landing#trust" className="transition hover:text-white">
            Trust
          </a>
          <Link to="/" className="transition hover:text-white">
            Login
          </Link>
        </nav>
      </div>
    </footer>
  );
}
