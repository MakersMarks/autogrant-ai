import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { trackEvent } from "@/lib/analytics/tracker";

export const MARKETING_TEAL = "#062e2f";

/**
 * The guest path is the quiz, not the sign-in dialog. "Get Started" asks two
 * questions and shows real matching programs; Login stays the separate way in
 * for an account someone already has.
 */
const QUIZ_HREF = "/discover-profile";

export function MarketingHeader({ active }: { active?: "about" | "trust" | "try" }) {
  // On a phone the header keeps only the name and this menu. Before, Login and
  // Get Started sat 8px apart with no menu, and About, Trust and How it works
  // could not be reached at all.
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const trustHref = "/trust";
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
          <Link
            to="/about"
            className={`${active === "about" ? "font-semibold text-slate-900" : "transition hover:text-slate-900"} hidden sm:inline`}
          >
            About
          </Link>
          <a
            href="/grants"
            className="hidden transition hover:text-slate-900 md:inline"
          >
            Grants
          </a>
          <a
            href={trustHref}
            className={`${active === "trust" ? "font-semibold text-slate-900" : "transition hover:text-slate-900"} hidden sm:inline`}
          >
            Trust
          </a>
          <a href="/?signin=1" className="hidden transition hover:text-slate-900 sm:inline">
            Login
          </a>
          <a
            href={QUIZ_HREF}
            onClick={() => trackEvent("get_started_click", { properties: { placement: "header" } })}
            className="hidden rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-teal-600 sm:inline-flex sm:px-5 sm:py-2.5 sm:text-sm"
          >
            Get Started
          </a>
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
          <Link
            to="/about"
            onClick={close}
            className={active === "about" ? `${mobileLink} font-semibold` : mobileLink}
          >
            About
          </Link>
          <a href="/grants" onClick={close} className={mobileLink}>
            Grants by owner, trade &amp; state
          </a>
          <a
            href={trustHref}
            onClick={close}
            className={active === "trust" ? `${mobileLink} font-semibold` : mobileLink}
          >
            Trust
          </a>
          <a href="/?signin=1" onClick={close} className={mobileLink}>
            Login
          </a>
          <a
            href={QUIZ_HREF}
            onClick={() => {
              close();
              trackEvent("get_started_click", { properties: { placement: "menu" } });
            }}
            className="mt-2 flex w-full items-center justify-center rounded-full bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-600"
          >
            Get Started
          </a>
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
        <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:gap-x-6">
          <Link to="/about" className="transition hover:text-white">
            About
          </Link>
          <Link to="/discover-profile" className="transition hover:text-white">
            Grant match quiz
          </Link>
          <a href="/grants" className="transition hover:text-white">
            Grants by owner, trade &amp; state
          </a>
          <a href="/?try=1" className="transition hover:text-white">
            Browse grants
          </a>
          <Link to="/trust" className="transition hover:text-white">
            Trust
          </Link>
          <Link to="/privacy" className="transition hover:text-white">
            Privacy &amp; AI use
          </Link>
          <a href="/?signin=1" className="transition hover:text-white">
            Login
          </a>
        </nav>
      </div>
    </footer>
  );
}
