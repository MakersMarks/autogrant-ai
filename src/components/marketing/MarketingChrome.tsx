import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";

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
  // On a phone the header keeps only the name, Pricing and this menu. Before,
  // Login and Get Started sat 8px apart with no menu, and About, Trust and How
  // it works could not be reached at all.
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const onLanding = active === undefined;
  const trustHref = onLanding ? "#trust" : "/landing#trust";
  const howHref = onLanding ? "#how" : "/landing#how";
  const mobileLink =
    "block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50";

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className="whitespace-nowrap font-display text-base font-bold tracking-tight sm:text-lg"
        >
          AutoGrant <span className="text-teal-700">AI</span>
        </Link>
        <nav className="flex items-center gap-3 text-[11px] font-medium text-slate-600 sm:gap-4 sm:text-sm md:gap-8">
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
          <a href="/?signin=1" className="hidden transition hover:text-slate-900 sm:inline">
            Login
          </a>
          <HeaderCta
            onStart={onStart}
            className="hidden rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-teal-600 sm:inline-flex sm:px-5 sm:py-2.5 sm:text-sm"
          >
            Get Started
          </HeaderCta>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="marketing-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 sm:hidden"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </nav>
      </div>
      {menuOpen && (
        <div
          id="marketing-mobile-menu"
          className="border-t border-slate-200 bg-white px-4 pb-4 pt-2 sm:hidden"
        >
          <a href="/?try=1" onClick={close} className={mobileLink}>
            Find grants
          </a>
          <Link
            to="/about"
            onClick={close}
            className={active === "about" ? `${mobileLink} font-semibold` : mobileLink}
          >
            About
          </Link>
          <a href={trustHref} onClick={close} className={mobileLink}>
            Trust
          </a>
          <a href={howHref} onClick={close} className={mobileLink}>
            How it works
          </a>
          <a href="/?signin=1" onClick={close} className={mobileLink}>
            Login
          </a>
          <HeaderCta
            onStart={() => {
              close();
              onStart?.();
            }}
            className="mt-2 flex w-full items-center justify-center rounded-full bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-600"
          >
            Get Started
          </HeaderCta>
        </div>
      )}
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
