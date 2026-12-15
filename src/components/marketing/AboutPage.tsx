import {
  ArrowRight,
  Building2,
  FileText,
  FolderArchive,
  Mail,
  Search,
  Sparkles,
} from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { pageGraph } from "@/lib/seo";

const supportEmail = "magoneesupport@gmail.com";

const helpItems = [
  {
    icon: Search,
    title: "Find grants",
    body: "See live grants from Grants.gov. See state, local, corporate and foundation programs checked by hand. We list grants and prizes only, never a loan or debt.",
  },
  {
    icon: FileText,
    title: "Draft your documents",
    body: "Our AI writes draft proposals, budgets, summaries and supporting stories for your grant. Each one is made to meet strict reviewer rules.",
  },
  {
    icon: FolderArchive,
    title: "Get a ready-to-file package",
    body: "We gather your core records, like your EIN letter, leases and vendor quotes. We format them into one clean ZIP folder that is ready to file.",
  },
];

export function AboutPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd
        data={pageGraph({
          path: "/about",
          title: "About AutoGrant AI",
          description:
            "AutoGrant AI helps small businesses find grants they do not repay. It also helps them get applications ready to file.",
          type: "AboutPage",
        })}
      />
      <MarketingHeader active="about" />

      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-200">
            About AutoGrant AI
          </span>
          <h1 className="mt-6 max-w-4xl font-display text-4xl font-bold leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">
            You should not need to pay a grant writer to get funding.
          </h1>
          <div className="mt-6 max-w-2xl space-y-4 text-base leading-relaxed text-teal-50/75">
            <p>
              Grant writing is slow, costly and easy to get wrong. A grant writer can cost
              thousands of dollars. Doing it yourself takes hours of research, formatting and
              paperwork. One missing file or small mistake can sink a strong application.
            </p>
            <p>
              We built AutoGrant AI to make that work faster and better organized. We do not
              claim it will win you an award.
            </p>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="/?signin=1"
              className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
            >
              Start your grant package
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#how-we-help"
              className="inline-flex items-center rounded-full border border-teal-300/40 px-6 py-3 text-sm font-semibold text-white transition hover:bg-teal-400/10"
            >
              How we help
            </a>
          </div>
        </div>
      </section>

      <section id="how-we-help" className="scroll-mt-20 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
            How we help you apply
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            We do the paperwork so you can run your business.
          </h2>
          <div className="mt-12 grid gap-8 md:grid-cols-3">
            {helpItems.map(({ icon: Icon, title, body }) => (
              <div key={title} className="border-t-2 border-slate-900/90 pt-6">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-700/10">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-5 font-display text-xl font-bold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 max-w-3xl rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
            AutoGrant AI helps you write grant papers. It does not make binding contracts. It does
            not give legal advice.
          </p>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
              About the creator
            </p>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              I&apos;m Jeremiah Daniels.
            </h2>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600">
              <Building2 className="h-3.5 w-3.5 text-teal-700" aria-hidden />
              Iowa-based software development company
            </div>
          </div>
          <div className="space-y-4 text-base leading-relaxed text-slate-600">
            <p>
              I&apos;m Jeremiah Daniels. I started Magonee. I was the first in my family to go
              to college. I went to the University of Iowa. I was in the Tippie program. I grew up
              in New York. I worked my way through school, hotel work and early business ventures.
              I kept my dream of owning a business, even when life was hard.
            </p>
            <p>
              In college, I entered pitch and innovation contests to get money for my ideas. When
              you work a full-time job just to pay bills, it takes your money and your time. You
              come home tired. You do not want to spend three or four more hours a day on one
              grant. Then you get turned down and never learn why.
            </p>
            <p>
              That money is meant to help you start a business. Yet it is far too hard to find and
              apply for. That is why I built AutoGrant AI.
            </p>
            <p>
              You should not spend hours searching or guessing what went wrong. AutoGrant helps you
              find real grants that fit, with no loans in the mix. You enter your info and documents
              once. We help you put the application together, so you do not miss pieces or trip on
              confusing rules. Then you have a clean package ready to go.
            </p>
            <p>
              You should not have to give up your nights and weekends for a fair shot at funding.
              That is what we are fixing.
            </p>
          </div>
        </div>
      </section>

      <section className="border-t border-slate-200 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex items-start gap-4">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
              <Sparkles className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
                Tell us what to fix
              </p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
                We read every note.
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
                We keep making the site better. We want grant money to be easy to find for small
                businesses everywhere. Tell us where you get stuck and what you would change.
              </p>
              <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <Mail className="h-4 w-4 text-teal-700" aria-hidden />
                Have a question or feedback? Email us at{" "}
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-semibold text-teal-700 underline decoration-teal-700/40 underline-offset-2 hover:decoration-teal-700"
                >
                  {supportEmail}
                </a>
                .
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#062e2f] py-14 text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-2xl font-bold sm:text-3xl">
              Ready to put the paperwork in one place?
            </h2>
            <p className="mt-2 text-sm text-teal-50/70">
              Set up your profile, find a program and start a draft.
            </p>
          </div>
          <a
            href="/?signin=1"
            className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
          >
            Start your grant package
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
