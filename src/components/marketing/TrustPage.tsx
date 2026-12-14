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
    title: "Non-dilutive only",
    lines: [
      "Grants and prizes only. No loans, guarantees, equity, royalties or offtake.",
      "A program that must be repaid, or that takes a share of the business, is left out of the directory and the match list.",
      "A fit score is an estimate, never the odds of winning an award.",
    ],
  },
  {
    icon: Database,
    title: "Where the programs come from",
    lines: [
      "Live federal opportunities come from Grants.gov.",
      "State, local, corporate and foundation programs are checked by hand and kept in the directory.",
      "Funder history reads public IRS 990 and USAspending records.",
      "A deadline, an award limit and an eligibility rule always come from the funder's own notice.",
    ],
  },
  {
    icon: Sparkles,
    title: "What the draft uses",
    lines: [
      "Drafting reads your saved profile, your budget lines and the documents you uploaded.",
      "A number in a draft must appear in those facts, or it is listed for you to replace.",
      "A rubric score follows the criteria the funder published. With no published criteria there is no score.",
    ],
  },
  {
    icon: Lock,
    title: "Your data",
    lines: [
      "Your Vault is private to your account.",
      "Files are used only to compile and format your grant package. They are not sold or rented.",
      "You can delete a Vault file at any time.",
      "The AI provider receives only the content needed for that one request.",
      "There is no third-party ad script.",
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
            "What AutoGrant AI indexes, the non-dilutive rule, the data sources, how a draft is grounded and how your data is handled.",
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
            No award amount, deadline or eligibility rule is guessed. When the record does not say
            it, the page says so.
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
                Non-dilutive funding, in plain facts
              </h2>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              AutoGrant uses grants and prizes only. No loans, guarantees, equity, royalties or
              offtake. A program that must be repaid, or that takes a share of the business, is not
              in this plan.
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
                      SBIR/STTR. No repayment and no equity; the work must fit a solicitation
                      topic.
                    </td>
                    <td className="p-3 align-top">Agency-specific Phase I award</td>
                  </tr>
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">
                      Commercialization and hiring
                    </td>
                    <td className="p-3 align-top">
                      Matched grants and prizes. No repayment; use-of-funds rules apply.
                    </td>
                    <td className="p-3 align-top">Typically $1,000–$25,000</td>
                  </tr>
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">Working capital</td>
                    <td className="p-3 align-top">
                      Matched grants and prizes. Small and competitive; plan a cash buffer.
                    </td>
                    <td className="p-3 align-top">Award-dependent</td>
                  </tr>
                  <tr>
                    <td className="p-3 align-top font-medium text-slate-900">
                      Scale beyond a grant
                    </td>
                    <td className="p-3 align-top">
                      Not available on a non-dilutive basis. Growth capital usually means a loan
                      or equity, which this plan excludes.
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
                  Agency-specific Phase I and Phase II awards. The money funds research and
                  development with commercial potential, not construction or routine extraction.
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  The agency pays for the research. It does not take equity or require repayment.
                </p>
                <p className="mt-2 text-[11px] font-semibold text-teal-800">
                  Not repaid · No equity given up
                </p>
                <details className="mt-2 text-[11px] text-slate-500">
                  <summary className="cursor-pointer text-slate-700">
                    Requirements and conditions
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>U.S. small business</li>
                    <li>An innovative technology and research plan</li>
                    <li>A matching agency solicitation topic</li>
                    <li>SAM.gov registration and the agency&apos;s proposal format</li>
                    <li>Some agencies require cost share; read the notice.</li>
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
                  Corporate, foundation and public programs in AutoGrant&apos;s directory
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  Typically $1,000–$25,000 per award; a few reach $50,000. The money can support
                  working capital, equipment, marketing, certification and founder support for the
                  U.S. operation.
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  These are the programs AutoGrant matches and drafts. They do not have to be repaid
                  and do not take equity.
                </p>
                <p className="mt-2 text-[11px] font-semibold text-teal-800">
                  Not repaid · No equity given up
                </p>
                <details className="mt-2 text-[11px] text-slate-500">
                  <summary className="cursor-pointer text-slate-700">
                    Requirements and conditions
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    <li>U.S.-registered for-profit for most programs</li>
                    <li>Program-specific location, stage, revenue and owner rules</li>
                    <li>A short application and use-of-funds plan</li>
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
                <p className="mt-2 text-xs text-slate-600">Free, confidential counseling.</p>
                <p className="mt-2 text-xs text-slate-600">
                  The adviser can review business planning, cash-flow projections, market research
                  and a grant application.
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  This is free help to prepare a stronger application. There is nothing to repay
                  because it is counseling, not capital.
                </p>
                <p className="mt-2 text-[11px] font-semibold text-teal-800">
                  Not repaid · No equity given up
                </p>
              </article>
            </div>

            <h3 className="mt-6 font-display text-lg font-bold">What is excluded</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Loans, guarantees, equity, royalties and offtake prepayments are excluded. They must
              be repaid or they dilute ownership. A grant to a for-profit may be taxable; confirm
              the treatment with a tax adviser.
            </p>

            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="font-display text-lg font-bold">Next steps, in order</h3>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
                  <li>
                    Check the current SBIR/STTR solicitation topics at the agencies that fund your
                    technology.
                  </li>
                  <li>
                    Build the technical narrative, commercialization plan and cost proposal before
                    the window closes.
                  </li>
                  <li>Register in SAM.gov and get a UEI; most federal agencies require it.</li>
                  <li>
                    Apply to the matched grants and prizes for working capital and
                    commercialization.
                  </li>
                  <li>
                    Do not sell equity or sign a loan if you intend to stay non-dilutive.
                  </li>
                </ol>
              </div>
              <div>
                <h3 className="font-display text-lg font-bold">Before you apply</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
                  <li>
                    Non-dilutive does not mean unconditional: use-of-funds, reporting, eligibility
                    and cost-share rules still apply.
                  </li>
                  <li>
                    Cost share is your cash, not a loan. Confirm you have it before applying.
                  </li>
                  <li>
                    Application fees are cash out, not repayment. Check the fee before you apply.
                  </li>
                  <li>
                    A grant to a for-profit may be taxable. Confirm the treatment with a tax
                    adviser.
                  </li>
                  <li>
                    Listed amounts are program ceilings, not awards. No grant is guaranteed.
                  </li>
                  <li>
                    If a program asks you to repay money or give up equity, it is not in this plan.
                  </li>
                  <li>
                    Do not upload secret or unpublished data, or identity and bank details, to an
                    AI tool without permission.
                  </li>
                </ul>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-7">
            <h2 className="font-display text-xl font-bold">What we do not claim</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              AutoGrant AI prepares application materials and the administrative package. It does
              not give legal advice and does not guarantee an award. You review, edit and submit on
              the funder&apos;s own portal. A grant office that asks for a fee to submit is a scam:
              apply only at the funder&apos;s own site.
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
