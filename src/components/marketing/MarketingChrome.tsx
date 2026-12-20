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

export function MarketingHeader({ active }: { active?: "about" | "trust" | "try" }) {
  // Below md, the header shows only the logo, a compact Get Started button and
  // the menu toggle. Links live in the drawer with 48px tap rows.
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const trustHref = "/trust";
  const mobileLink =
    "flex min-h-12 items-center rounded-lg px-3 text-sm font-medium text-slate-700 transition hover:bg-[#F8FAF9] hover:text-[#0A2E23]";

  return (
    <header className="sticky top-0 z-50 border-b border-[#0A2E23]/10 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className="shrink-0 whitespace-nowrap font-display text-base font-bold tracking-tight text-[#0A2E23] sm:text-lg"
        >
          AutoGrant <span className="text-[#8A6A12]">AI</span>
        </Link>
        <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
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
            Login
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
            className="inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-lg bg-[#0A2E23] px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-[#124435]"
          >
            Get Started
          </a>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="marketing-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#0A2E23]/15 text-[#0A2E23]"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div
          id="marketing-mobile-menu"
          className="border-t border-[#0A2E23]/10 bg-white px-4 pb-4 pt-2 md:hidden"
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
            Login
          </a>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <>
      <footer className="border-t border-[#C59B27]/35 bg-[#0A2E23] py-7 text-white/65">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-center text-xs sm:flex-row sm:px-6 sm:text-left">
          <p className="max-w-full break-words">
            © 2026 AutoGrant AI · Built by Magonee · Grants and prizes only.
          </p>
          <nav className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:w-auto sm:gap-x-6">
            <Link to="/about" className="transition hover:text-[#E8CD7C]">
              About
            </Link>
            <Link to="/discover-profile" className="transition hover:text-[#E8CD7C]">
              Grant match quiz
            </Link>
            <a href="/grants" className="transition hover:text-[#E8CD7C]">
              Grants by owner, trade &amp; state
            </a>
            <a href="/?try=1" className="transition hover:text-[#E8CD7C]">
              Browse grants
            </a>
            <Link to="/trust" className="transition hover:text-[#E8CD7C]">
              Trust
            </Link>
            <Link to="/privacy" className="transition hover:text-[#E8CD7C]">
              Privacy &amp; AI use
            </Link>
            <Link to="/terms" className="transition hover:text-[#E8CD7C]">
              Terms of use
            </Link>
            <a href="/?signin=1" className="transition hover:text-[#E8CD7C]">
              Login
            </a>
          </nav>
        </div>
      </footer>
      <StorageNotice />
    </>
  );
}
