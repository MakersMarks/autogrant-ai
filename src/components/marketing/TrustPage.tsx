import { ArrowRight, Database, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import {
  publicDirectorySnapshot,
  snapshotCheckedDate,
} from "@/lib/grants/public-directory-snapshot";
import { pageGraph } from "@/lib/seo";

const SUPPORT_EMAIL = "magoneesupport@gmail.com";

// Read from the prebuilt snapshot, never the curated builder, so this public
// page stays cheap on the Worker and its numbers match the grant pages.
const CHECKED_DATE = snapshotCheckedDate();
const CHECKED_PROGRAMS = publicDirectorySnapshot.rows.length;
const OPEN_AT_CHECK = publicDirectorySnapshot.rows.filter(
  (row) => row.opportunity_status === "open" && row.opportunity_verified === true,
).length;

/** "December 9, 2026", built from the ISO date so the server and browser agree. */
function writtenDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "date not recorded";
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const facts = [
  {
    icon: ShieldCheck,
    title: "Grants and prizes only",
    lines: [
      "We list grants and prizes only. We leave out loans, guarantees, equity, royalties and offtake deals.",
      "Equity means giving up part of your business. Royalties mean sharing sales. Offtake means selling future output early.",
      "A program that must be repaid, or takes part of your business, stays out of the directory and the match list.",
      "A fit score is only an estimate. It is not your chance of winning.",
    ],
  },
  {
    icon: Database,
    title: "Where the programs come from",
    lines: [
      "Live federal grants come from Grants.gov.",
      "We check state, local, corporate and foundation programs by hand. We keep them in the directory.",
      "Funder history comes from IRS 990 forms and USAspending. Both are public records.",
      "The funder's own notice gives each deadline and award limit. It also gives the rules for who can apply.",
    ],
  },
  {
    icon: Sparkles,
    title: "What the draft uses",
    lines: [
      "Drafting reads your saved profile, your budget lines and the files you uploaded.",
      "Every number in a draft must come from those facts. If we cannot find it, we flag it for you to fix.",
      "A score follows the rules the funder published. If the funder published no rules, we show no score.",
    ],
  },
  {
    icon: Lock,
    title: "Your data",
    lines: [
      "Your Vault is private to your account.",
      "We use your files only to build and format your grant package. We never sell or rent them.",
      "You can delete a Vault file at any time.",
      "The AI provider gets only the content needed for that one request.",
      "This site has no third-party ad scripts.",
    ],
  },
];

const factTones = [
  {
    tile: "bg-brass-soft text-brass-ink",
    dot: "bg-brass",
  },
  {
    tile: "bg-sage-soft text-sage",
    dot: "bg-sage",
  },
  {
    tile: "bg-clay-soft text-clay",
    dot: "bg-clay",
  },
  {
    tile: "bg-forest text-brass-pale",
    dot: "bg-forest",
  },
];

export function TrustPage() {
  return (
    <div className="min-h-screen bg-paper text-forest">
      <JsonLd
        data={pageGraph({
          path: "/trust",
          title: "Trust and facts about AutoGrant AI",
          description:
            "What AutoGrant AI lists, the money it leaves out, where the facts come from, and how we protect your data.",
        })}
      />
      <MarketingHeader active="trust" />

      <main id="main-content">
        <section className="ag-hero-glow border-b border-brass/50 bg-forest text-white">
          <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20">
            <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-pale">
              Trust and facts
            </p>
            <h1 className="mt-3 max-w-3xl text-balance font-headline text-4xl font-bold leading-[1.06] tracking-[-0.02em] sm:text-5xl">
              What AutoGrant AI does, in plain facts.
            </h1>
            <div className="mt-5 h-1 w-14 rounded-full bg-brass" aria-hidden />
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-white/75">
              We do not guess an amount, a deadline or who can apply. When the record does not say,
              the page says so.
            </p>
            <p className="mt-5 inline-flex rounded-full border border-brass/40 bg-white/5 px-3 py-1.5 text-xs font-medium text-brass-pale">
              {CHECKED_PROGRAMS} programs in the directory. {OPEN_AT_CHECK} were open at that check.{" "}
              Updated {writtenDate(CHECKED_DATE)}.
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
          <div className="space-y-5">
            {facts.map(({ icon: Icon, title, lines }, index) => {
              const tone = factTones[index % factTones.length] ?? factTones[0]!;
              return (
                <section
                  key={title}
                  className="rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-38px_rgba(10,46,35,0.55)] sm:p-6"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone.tile}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-forest">
                      {title}
                    </h2>
                  </div>
                  <ul className="mt-4 space-y-2">
                    {lines.map((line) => (
                      <li key={line} className="flex gap-3 text-sm leading-relaxed text-slate-600">
                        <span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}

            <section
              id="non-dilutive-funding"
              className="scroll-mt-24 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-38px_rgba(10,46,35,0.55)] sm:p-7"
            >
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brass-soft text-brass-ink">
                  <ShieldCheck className="h-5 w-5" aria-hidden />
                </span>
                <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-forest">
                  Funding you do not repay
                </h2>
              </div>
              <h3 className="mt-6 font-headline text-lg font-semibold text-forest">
                What it can and cannot pay for
              </h3>
              <div className="mt-3 overflow-x-auto rounded-xl border border-forest/10">
                <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                  <thead className="bg-brass-soft text-brass-ink">
                    <tr>
                      <th className="p-3 font-semibold">Purpose</th>
                      <th className="p-3 font-semibold">What fits</th>
                      <th className="p-3 font-semibold">Typical amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-forest/10 text-slate-600">
                    <tr className="even:bg-paper/50">
                      <td className="p-3 align-top font-medium text-forest">
                        Research and prototype
                      </td>
                      <td className="p-3 align-top">
                        SBIR/STTR research grants. You do not repay them and you keep ownership. The
                        work must fit a topic the agency asks for.
                      </td>
                      <td className="p-3 align-top">An award set by each agency</td>
                    </tr>
                    <tr className="even:bg-paper/50">
                      <td className="p-3 align-top font-medium text-forest">
                        Commercialization and hiring
                      </td>
                      <td className="p-3 align-top">
                        Matched grants and prizes. You do not repay them. You must follow the rules
                        on how you spend the money.
                      </td>
                      <td className="p-3 align-top">Typically $1,000–$25,000</td>
                    </tr>
                    <tr className="even:bg-paper/50">
                      <td className="p-3 align-top font-medium text-forest">Working capital</td>
                      <td className="p-3 align-top">
                        Matched grants and prizes. Awards are small and competitive, so keep some
                        cash in reserve.
                      </td>
                      <td className="p-3 align-top">Depends on the award</td>
                    </tr>
                    <tr className="even:bg-paper/50">
                      <td className="p-3 align-top font-medium text-forest">
                        Scale beyond a grant
                      </td>
                      <td className="p-3 align-top">
                        Not available as a grant. Growth money usually means a loan or giving up
                        ownership. This plan leaves both out.
                      </td>
                      <td className="p-3 align-top">—</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <h3 className="mt-7 font-headline text-lg font-semibold text-forest">
                Grants and prizes that fit
              </h3>
              <div className="mt-3 grid gap-4 lg:grid-cols-3">
                <article className="rounded-2xl border border-forest/10 border-t-4 border-t-sage bg-sage-soft/30 p-4">
                  <p className="inline-flex rounded-full bg-sage px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    Best fit
                  </p>
                  <h4 className="mt-2 font-headline text-sm font-bold text-forest">
                    SBIR / STTR research grant
                  </h4>
                  <p className="text-[11px] text-slate-500">Federal agencies through SBIR.gov</p>
                  <p className="mt-2 text-xs text-slate-600">
                    Each agency sets its own Phase I and Phase II awards. The money pays for
                    research and development that could become a product. It does not pay for
                    construction or routine extraction.
                  </p>
                  <p className="mt-2 text-xs text-slate-600">
                    The agency pays for the research. It does not take ownership or ask for
                    repayment.
                  </p>
                  <p className="mt-2 text-[11px] font-semibold text-sage">
                    Not repaid. No ownership given up.
                  </p>
                  <details className="mt-2 text-[11px] text-slate-500">
                    <summary className="cursor-pointer text-forest">Rules and conditions</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      <li>U.S. small business</li>
                      <li>A new technology and a research plan</li>
                      <li>A topic the agency is asking for</li>
                      <li>The agency&apos;s sign-up rules and form layout</li>
                      <li>Some agencies ask you to pay part of the cost. Read the notice.</li>
                    </ul>
                  </details>
                </article>

                <article className="rounded-2xl border border-forest/10 border-t-4 border-t-brass bg-brass-soft/40 p-4">
                  <p className="inline-flex rounded-full bg-brass px-2.5 py-0.5 text-[11px] font-semibold text-forest">
                    Supporting
                  </p>
                  <h4 className="mt-2 font-headline text-sm font-bold text-forest">
                    Matched small-business grants and prizes
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Programs from companies and foundations, plus public ones. All are in our
                    directory.
                  </p>
                  <p className="mt-2 text-xs text-slate-600">
                    Most awards are $1,000 to $25,000. A few reach $50,000. The money can pay for
                    daily costs and equipment. You can use it for marketing or certification. It can
                    also help the owner run the U.S. business.
                  </p>
                  <p className="mt-2 text-xs text-slate-600">
                    AutoGrant matches these programs and drafts their applications. You do not repay
                    them, and you do not give up ownership.
                  </p>
                  <p className="mt-2 text-[11px] font-semibold text-brass-ink">
                    Not repaid. No ownership given up.
                  </p>
                  <details className="mt-2 text-[11px] text-slate-500">
                    <summary className="cursor-pointer text-forest">Rules and conditions</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      <li>A for-profit business registered in the U.S., for most programs</li>
                      <li>Rules set by each program for location, stage, revenue and owner type</li>
                      <li>A short application and a plan for the money</li>
                      <li>
                        AutoGrant leaves programs with an application fee out of its active matches.
                      </li>
                    </ul>
                  </details>
                </article>

                <article className="rounded-2xl border border-forest/10 border-t-4 border-t-clay bg-clay-soft/40 p-4">
                  <p className="inline-flex rounded-full bg-clay px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    Supporting
                  </p>
                  <h4 className="mt-2 font-headline text-sm font-bold text-forest">
                    Free SBDC grant-package review
                  </h4>
                  <p className="text-[11px] text-slate-500">America&apos;s SBDC Iowa</p>
                  <p className="mt-2 text-xs text-slate-600">Free private advice.</p>
                  <p className="mt-2 text-xs text-slate-600">
                    An adviser can read your business plan, your cash-flow forecast and your grant
                    papers.
                  </p>
                  <p className="mt-2 text-xs text-slate-600">
                    This is free help to build a stronger application. It is advice, not money, so
                    there is nothing to repay.
                  </p>
                  <p className="mt-2 text-[11px] font-semibold text-clay">
                    Not repaid. No ownership given up.
                  </p>
                </article>
              </div>

              <h3 className="mt-7 font-headline text-lg font-semibold text-forest">
                What is excluded
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                We leave out loans and loan guarantees. We also leave out equity and royalties. We
                leave out offtake prepayments too. You must repay them, or they take a share of your
                business. A grant to a for-profit may be taxable. Ask a tax adviser how it applies
                to you.
              </p>

              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-forest/10 bg-paper p-4">
                  <h3 className="font-headline text-lg font-semibold text-forest">
                    Next steps, in order
                  </h3>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600 marker:font-semibold marker:text-brass-ink">
                    <li>
                      Check the current SBIR/STTR topics at the agencies that fund your technology.
                    </li>
                    <li>
                      Write the research story and the plan to sell the product. Add the costs
                      before the window closes.
                    </li>
                    <li>Complete the sign-up steps the agency asks for. They can take time.</li>
                    <li>Apply for the matched grants and prizes for daily costs and growth.</li>
                    <li>
                      Do not sell part of your business or take a loan if you want to keep full
                      ownership.
                    </li>
                  </ol>
                </div>
                <div className="rounded-xl border border-forest/10 bg-paper p-4">
                  <h3 className="font-headline text-lg font-semibold text-forest">
                    Before you apply
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-600 marker:text-brass">
                    <li>
                      A grant you do not repay still has rules. You must follow rules for spending,
                      reports and matching money. You must also meet the rules for who can apply.
                    </li>
                    <li>
                      Cost share is your own cash, not a loan. Make sure you have it before you
                      apply.
                    </li>
                    <li>
                      Application fees are cash out, not repayment. Check the fee before you apply.
                    </li>
                    <li>
                      A grant to a for-profit may be taxable. Ask a tax adviser how it applies to
                      you.
                    </li>
                    <li>
                      Listed amounts are the top award a program offers, not a promise. No grant is
                      guaranteed.
                    </li>
                    <li>
                      If a program asks you to repay money or give up ownership, it is not in this
                      plan.
                    </li>
                    <li>
                      Do not upload secret or unpublished data to an AI tool without permission. Do
                      not upload ID or bank details either.
                    </li>
                  </ul>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-brass/35 bg-brass-soft/70 p-5 sm:p-7">
              <h2 className="font-headline text-xl font-semibold text-forest">
                What we do not claim
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                AutoGrant AI helps you write grant papers. It does not give legal advice or promise
                an award. You review and edit every draft, then submit on the funder&apos;s own
                portal. Apply only at the funder&apos;s own site.
              </p>
            </section>

            <div className="rounded-2xl border border-forest/10 bg-white p-5 sm:p-6">
              <p className="text-sm leading-relaxed text-slate-600">
                A question about any of this? Email{" "}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="font-semibold text-forest underline decoration-brass decoration-2 underline-offset-4 transition hover:text-brass-ink"
                >
                  {SUPPORT_EMAIL}
                </a>
                .
              </p>

              <div className="mt-5 flex flex-wrap gap-3">
                <a
                  href="/?try=1"
                  className="ag-arrow-trigger inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-forest px-5 py-3 text-sm font-bold text-white transition hover:bg-forest-hover"
                >
                  Browse the directory
                  <span className="ag-arrow" aria-hidden="true">
                    <ArrowRight />
                    <ArrowRight />
                  </span>
                </a>
                <a
                  href="/discover-profile"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-forest/15 bg-white px-5 py-3 text-sm font-semibold text-forest transition hover:border-brass"
                >
                  Take the grant match quiz
                </a>
              </div>
            </div>
          </div>
        </div>
      </main>

      <MarketingFooter />
    </div>
  );
}
