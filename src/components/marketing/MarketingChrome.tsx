import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { trackEvent } from "@/lib/analytics/tracker";
import { StorageNotice } from "./StorageNotice";

export const MARKETING_TEAL = "#0A2E23";

/**
 * The guest path is the quiz, not the sign-in dialog. "Get Started" asks two
 * questions and shows real matching programs; Login stays the separate way in
 * for an account someone already has.
 */
const QUIZ_HREF = "/discover-profile";

const activeDesktopLink =
  "relative inline-flex font-semibold text-[#0A2E23] after:absolute after:inset-x-0 after:-bottom-1.5 after:h-0.5 after:rounded-full after:bg-[#C59B27]";

const footerLink =
  "ag-brackets inline-flex min-h-11 items-center transition hover:text-[#E8CD7C] md:min-h-0";

export function MarketingHeader({ active }: { active?: "about" | "trust" | "try" }) {
  // Below md, the header shows only the logo, a compact Get Started button and
  // the menu toggle. Links live in the drawer with 48px tap rows.
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const trustHref = "/trust";
  const mobileLink =
    "flex min-h-12 items-center rounded-lg px-3 text-sm font-medium text-slate-700 transition hover:bg-brass-soft hover:text-forest";

  return (
    <header className="sticky top-0 z-50 border-b border-[#0A2E23]/10 bg-[#F7F5EF]/92 backdrop-blur">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-[#0A2E23] focus:px-4 focus:py-3 focus:text-sm focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-headline text-lg font-semibold tracking-[-0.01em] text-forest sm:text-xl"
        >
          <span className="inline-block h-2 w-2 rounded-sm bg-brass" aria-hidden="true" />
          AutoGrant AI
        </Link>
        <nav className="hidden items-center gap-7 text-sm font-medium text-slate-700 md:flex">
          <Link
            to="/about"
            className={
              active === "about" ? activeDesktopLink : "inline-flex transition hover:text-[#0A2E23]"
            }
          >
            About
          </Link>
          <a href="/grants" className="inline-flex transition hover:text-[#0A2E23]">
            Grants
          </a>
          <a
            href={trustHref}
            className={
              active === "trust" ? activeDesktopLink : "inline-flex transition hover:text-[#0A2E23]"
            }
          >
            Trust
          </a>
          <a href="/?signin=1" className="inline-flex transition hover:text-[#0A2E23]">
            Log in
          </a>
          <a
            href={QUIZ_HREF}
            onClick={() => trackEvent("get_started_click", { properties: { placement: "header" } })}
            className="inline-flex rounded-lg bg-[#0A2E23] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#124435]"
          >
            Get Started
          </a>
        </nav>
        <div className="flex items-center gap-2 md:hidden">
          <a
            href={QUIZ_HREF}
            onClick={() => trackEvent("get_started_click", { properties: { placement: "header" } })}
            className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-[#0A2E23] px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#124435]"
          >
            Get Started
          </a>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="marketing-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="ag-square-toggle inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#0A2E23]/15 text-[#0A2E23]"
          >
            <span className="ag-square-fill" aria-hidden />
            {menuOpen ? (
              <X className="h-5 w-5" aria-hidden />
            ) : (
              <Menu className="h-5 w-5" aria-hidden />
            )}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div
          id="marketing-mobile-menu"
          className="border-t border-[#0A2E23]/10 bg-[#F7F5EF] px-4 pb-4 pt-2 md:hidden"
        >
          <Link
            to="/about"
            onClick={close}
            className={
              active === "about" ? `${mobileLink} font-semibold text-[#0A2E23]` : mobileLink
            }
          >
            About
          </Link>
          <a href="/grants" onClick={close} className={mobileLink}>
            Grants by owner, trade &amp; state
          </a>
          <a
            href={trustHref}
            onClick={close}
            className={
              active === "trust" ? `${mobileLink} font-semibold text-[#0A2E23]` : mobileLink
            }
          >
            Trust
          </a>
          <a href="/?signin=1" onClick={close} className={mobileLink}>
            Log in
          </a>
        </div>
      )}
      {/* In flow, not fixed: the notice pushes the page down and never covers
          content or a dialog. It shows once until the visitor accepts it. */}
      <StorageNotice />
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-[#C59B27]/35 bg-[#0A2E23] text-white/70">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1fr_auto] md:items-start">
        <div>
          <p className="font-headline text-xl font-semibold text-white">AutoGrant AI</p>
          <p className="mt-2 max-w-xs text-xs leading-relaxed text-white/65">
            Grants and prizes only. Built by Magonee in Iowa.
          </p>
          <p className="mt-1 text-xs text-white/50">© 2026 AutoGrant AI</p>
        </div>
        <nav className="flex max-w-md flex-wrap gap-x-6 gap-y-3 text-xs md:justify-end">
          <Link to="/about" className={footerLink}>
            About
          </Link>
          <Link to="/discover-profile" className={footerLink}>
            Grant match quiz
          </Link>
          <a href="/grants" className={footerLink}>
            Grants by owner, trade &amp; state
          </a>
          <a href="/?try=1" className={footerLink}>
            Browse grants
          </a>
          <Link to="/trust" className={footerLink}>
            Trust
          </Link>
          <Link to="/privacy" className={footerLink}>
            Privacy &amp; AI use
          </Link>
          <Link to="/terms" className={footerLink}>
            Terms of use
          </Link>
          <a href="/?signin=1" className={footerLink}>
            Log in
          </a>
        </nav>
      </div>
    </footer>
  );
}
