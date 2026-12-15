import { ArrowRight, Database, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { directoryProgramCount, directoryUpdatedAt } from "@/lib/grants/directory";
import { pageGraph } from "@/lib/seo";

const SUPPORT_EMAIL = "magoneesupport@gmail.com";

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

export function TrustPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd
        data={pageGraph({
          path: "/trust",
          title: "Trust and facts about AutoGrant AI",
          description:
            "What AutoGrant AI lists, the money it leaves out, where the facts come from, and how we protect your data.",
        })}
      />
      <MarketingHeader active="trust" />

      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto max-w-4xl px-6 py-14 sm:py-20">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
            Trust and facts
          </span>
          <h1 className="mt-5 max-w-3xl font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
            What AutoGrant AI does, in plain facts.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-teal-50/75">
            We do not guess an amount, a deadline or who can apply. When the record does not say,
            the page says so.
          </p>
          <p className="mt-4 text-xs font-semibold text-teal-200/80">
            {directoryProgramCount} programs checked · updated {writtenDate(directoryUpdatedAt)}
          </p>
        </div>
      </section>

      <main className="mx-auto max-w-4xl px-6 py-12 sm:py-16">
        <div className="space-y-10">
          {facts.map(({ icon: Icon, title, lines }) => (
            <section key={title} className="border-t-2 border-slate-900/90 pt-6">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-700/10">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <h2 className="font-display text-2xl font-bold tracking-tight">{title}</h2>
              </div>
              <ul className="mt-4 space-y-2">
                {lines.map((line) => (
                  <li key={line} className="flex gap-3 text-sm leading-relaxed text-slate-600">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-700" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <section
            id="non-dilutive-funding"
            className="scroll-mt-24 border-t-2 border-slate-900/90 pt-6"
          >
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-700/10">
                <ShieldCheck className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="font-display text-2xl font-bold tracking-tight">
                Funding you do not repay
              </h2>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              AutoGrant uses grants and prizes only. We leave out loans, guarantees, equity,
              royalties and offtake deals. A program that must be repaid, or takes part of your
              business, is not in this plan.
            </p>

            <h3 className="mt-6 font-display text-lg font-bold">What it can and cannot pay for</h3>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-3 font-semibold">Purpose</th>
                    <th className="p-3 font-semibold">What fits</th>
                    <th className="p-3 font-semibold">Typical amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-600">
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">
                      Research and prototype
                    </td>
                    <td className="p-3 align-top">
                      SBIR/STTR research grants. You do not repay them and you keep ownership. The
                      work must fit a topic the agency asks for.
                    </td>
                    <td className="p-3 align-top">An award set by each agency</td>
                  </tr>
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">
                      Commercialization and hiring
                    </td>
                    <td className="p-3 align-top">
                      Matched grants and prizes. You do not repay them. You must follow the rules on
                      how you spend the money.
                    </td>
                    <td className="p-3 align-top">Typically $1,000–$25,000</td>
                  </tr>
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">Working capital</td>
                    <td className="p-3 align-top">
                      Matched grants and prizes. Awards are small and competitive, so keep some cash
                      in reserve.
                    </td>
                    <td className="p-3 align-top">Depends on the award</td>
                  </tr>
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">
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

            <h3 className="mt-6 font-display text-lg font-bold">Grants and prizes that fit</h3>
            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              <article className="rounded-xl border border-slate-200 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-teal-700">
                  Best fit
                </p>
                <h4 className="mt-1 text-sm font-bold text-slate-900">SBIR / STTR research grant</h4>
                <p className="text-[11px] text-slate-500">Federal agencies through SBIR.gov</p>
                <p className="mt-2 text-xs text-slate-600">
                  Each agency sets its own Phase I and Phase II awards. The money pays for research
                  and development that could become a product. It does not pay for construction or
                  routine extraction.
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  The agency pays for the research. It does not take ownership or ask for repayment.
                </p>
                <p className="mt-2 text-[11px] font-semibold text-teal-800">
                  Not repaid · No ownership given up
                </p>
                <details className="mt-2 text-[11px] text-slate-500">
                  <summary className="cursor-pointer text-slate-700">
                    Rules and conditions
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>U.S. small business</li>
                    <li>A new technology and a research plan</li>
                    <li>A topic the agency is asking for</li>
                    <li>A SAM.gov registration and the agency&apos;s format</li>
                    <li>Some agencies ask you to pay part of the cost. Read the notice.</li>
                  </ul>
                </details>
              </article>

              <article className="rounded-xl border border-slate-200 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700">
                  Supporting
                </p>
                <h4 className="mt-1 text-sm font-bold text-slate-900">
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
                <p className="mt-2 text-[11px] font-semibold text-teal-800">
                  Not repaid · No ownership given up
                </p>
                <details className="mt-2 text-[11px] text-slate-500">
                  <summary className="cursor-pointer text-slate-700">
                    Rules and conditions
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>A for-profit business registered in the U.S., for most programs</li>
                    <li>Rules set by each program for location, stage, revenue and owner type</li>
                    <li>A short application and a plan for the money</li>
                    <li>Some programs charge an application fee.</li>
                  </ul>
                </details>
              </article>

              <article className="rounded-xl border border-slate-200 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700">
                  Supporting
                </p>
                <h4 className="mt-1 text-sm font-bold text-slate-900">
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
                <p className="mt-2 text-[11px] font-semibold text-teal-800">
                  Not repaid · No ownership given up
                </p>
              </article>
            </div>

            <h3 className="mt-6 font-display text-lg font-bold">What is excluded</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              We leave out loans and loan guarantees. We also leave out equity and royalties. We
              leave out offtake prepayments too. You must repay them, or they take a share of your
              business. A grant to a for-profit may be taxable. Ask a tax adviser how it applies to
              you.
            </p>

            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="font-display text-lg font-bold">Next steps, in order</h3>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
                  <li>
                    Check the current SBIR/STTR topics at the agencies that fund your technology.
                  </li>
                  <li>
                    Write the research story and the plan to sell the product. Add the costs before
                    the window closes.
                  </li>
                  <li>Register in SAM.gov to get a UEI. Most federal agencies ask for one.</li>
                  <li>
                    Apply for the matched grants and prizes for daily costs and growth.
                  </li>
                  <li>
                    Do not sell part of your business or take a loan if you want to keep full
                    ownership.
                  </li>
                </ol>
              </div>
              <div>
                <h3 className="font-display text-lg font-bold">Before you apply</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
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

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-7">
            <h2 className="font-display text-xl font-bold">What we do not claim</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              AutoGrant AI helps you write grant papers. It does not give legal advice or promise an
              award. You review and edit every draft, then submit on the funder&apos;s own portal. A
              grant office that asks for a fee to submit is a scam. Apply only at the funder&apos;s
              own site.
            </p>
          </section>

          <p className="text-sm leading-relaxed text-slate-600">
            A question about any of this? Email{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-teal-800 underline">
              {SUPPORT_EMAIL}
            </a>
            .
          </p>

          <div className="flex flex-wrap gap-3">
            <a
              href="/?try=1"
              className="inline-flex items-center gap-2 rounded-full bg-[#062e2f] px-5 py-3 text-sm font-bold text-white transition hover:bg-teal-800"
            >
              Browse the directory
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="/discover-profile"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:border-teal-700"
            >
              Take the grant match quiz
            </a>
          </div>
        </div>
      </main>

      <MarketingFooter />
    </div>
  );
}
