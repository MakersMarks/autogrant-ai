import {
  ArrowRight,
  Building2,
  FileText,
  FolderArchive,
  Mail,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { pageGraph } from "@/lib/seo";

const supportEmail = "autograntsupport@gmail.com";

const helpItems = [
  {
    icon: Search,
    title: "Grant Discovery",
    body: "We connect to official federal sources — live opportunities from Grants.gov, SAM.gov entity checks, and Simpler.Grants.gov search where configured — to match your business with real, non-dilutive funding. Never loans or debt.",
  },
  {
    icon: FileText,
    title: "Custom Document Drafting",
    body: "Our AI generates tailored proposals, budgets, executive summaries, and supporting narratives designed to meet strict reviewer standards.",
  },
  {
    icon: FolderArchive,
    title: "Submission-Ready Organization",
    body: "We combine your core business records — such as your EIN, leases, and vendor quotes — into a single, cleanly formatted ZIP folder ready for submission.",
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
            "AutoGrant AI helps small businesses find non-dilutive grants and prepare submission-ready applications.",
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
            Funding shouldn&rsquo;t be locked behind the cost of a grant writer.
          </h1>
          <div className="mt-6 max-w-2xl space-y-4 text-base leading-relaxed text-teal-50/75">
            <p>
              Grant writing is slow, expensive, and easy to get wrong. Professional help can cost
              thousands of dollars, and doing it yourself means hours of research, formatting, and
              paperwork. Administrative mistakes and missing files can sink an otherwise strong
              application.
            </p>
            <p>
              We built AutoGrant AI to make that work faster, more organized, and free to start —
              without pretending it guarantees an award.
            </p>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="/?signin=1"
              className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
            >
              Start Your Free Grant Package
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
            How we help you win
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            We handle the heavy lifting so you can run the business.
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
            AutoGrant AI prepares comprehensive grant application materials and administrative
            packages. It does not provide legally binding contracts or legal counsel.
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
              Built by Magonee.
            </h2>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600">
              <Building2 className="h-3.5 w-3.5 text-teal-700" aria-hidden />
              Iowa-based software development company
            </div>
          </div>
          <div className="space-y-4 text-base leading-relaxed text-slate-600">
            <p>
              AutoGrant AI is created and operated by Magonee, an Iowa-based software development
              company founded by a University of Iowa graduate.
            </p>
            <p>
              Magonee builds practical, consumer- and business-focused digital products designed to
              simplify everyday workflows, eliminate unnecessary friction, and save people time and
              money.
            </p>
          </div>
        </div>
        {/* Founder story and photo are pending; add a section here once supplied. */}
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700">
                Your data stays yours
              </p>
              <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Sensitive records, treated that way.
              </h2>
            </div>
            <div className="space-y-4 text-base leading-relaxed text-slate-600">
              <p>
                We know you are trusting us with sensitive business records. Every document you
                upload — from your EIN to vendor quotes — is used strictly to compile and format
                your grant package, and stored in your private, account-scoped Vault.
              </p>
              <p>
                We never sell or rent your proprietary business data. Generating drafts requires
                sending the relevant content to our configured AI provider for that request only; we
                do not share your data with third parties for advertising or resale.
              </p>
              <ul className="space-y-2 text-sm text-slate-600">
                <li className="flex gap-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden />
                  Vault files are private to your account, not shared with other applicants.
                </li>
                <li className="flex gap-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden />
                  You can delete Vault files at any time, including uploads and generated drafts.
                </li>
              </ul>
            </div>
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
                Free while we build together
              </p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Open beta. 100% free.
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
                AutoGrant AI is currently in open beta and free to use. In return, we simply ask for
                your honest feedback and reviews so we can keep refining the platform and making
                grant funding simpler for small businesses everywhere.
              </p>
              <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <Mail className="h-4 w-4 text-teal-700" aria-hidden />
                Have questions or feedback? Reach out anytime at{" "}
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
              Ready to stop paying for paperwork?
            </h2>
            <p className="mt-2 text-sm text-teal-50/70">
              Start your free grant package — no card, no paywall.
            </p>
          </div>
          <a
            href="/?signin=1"
            className="inline-flex items-center gap-2 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
          >
            Start Your Free Grant Package
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
