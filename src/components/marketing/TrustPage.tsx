import { ArrowRight, Database, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { directoryProgramCount, directoryUpdatedAt } from "@/lib/grants/directory";
import { pageGraph } from "@/lib/seo";

const SUPPORT_EMAIL = "autograntsupport@gmail.com";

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
      "SAM.gov entity checks run only when that integration is enabled.",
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
      "Visit counts come from our own first-party counter. There is no third-party ad script.",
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
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.14em] text-teal-200/80">
            {directoryProgramCount} checked programs · directory last updated{" "}
            {writtenDate(directoryUpdatedAt)}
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
