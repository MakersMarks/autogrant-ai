import { Link } from "@tanstack/react-router";

export const MARKETING_TEAL = "#062e2f";

export function MarketingHeader({ active }: { active?: "about" }) {
  const onLanding = active !== "about";
  const trustHref = onLanding ? "#trust" : "/landing#trust";
  const howHref = onLanding ? "#how" : "/landing#how";

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
        <Link to="/landing" className="font-display text-lg font-bold tracking-tight">
          AutoGrant <span className="text-teal-700">AI</span>
        </Link>
        <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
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
          <a href={howHref} className="transition hover:text-slate-900">
            How it works
          </a>
          <Link to="/" className="transition hover:text-slate-900">
            Login
          </Link>
          <Link
            to="/"
            className="rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
            style={{ backgroundColor: MARKETING_TEAL }}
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
            style={{ backgroundColor: MARKETING_TEAL }}
          >
            Get Started
          </Link>
        </div>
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
