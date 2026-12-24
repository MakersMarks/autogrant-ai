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
    body: "Search live federal grants from Grants.gov and state, local, corporate and foundation programs checked by hand. Filter by your trade, your state and your owner group.",
    tone: "brass",
  },
  {
    icon: FileText,
    title: "Draft your documents",
    body: "Our AI writes draft proposals, budgets, summaries and supporting stories for your grant. Each one is made to meet strict reviewer rules.",
    tone: "sage",
  },
  {
    icon: FolderArchive,
    title: "Get a ready-to-file package",
    body: "We gather your core records, like your EIN letter, leases and vendor quotes. We format them into one clean ZIP folder that is ready to file.",
    tone: "clay",
  },
] as const;

const helpTones = {
  brass: {
    top: "border-t-brass",
    tile: "bg-brass-soft text-brass-ink",
    number: "text-brass-ink",
  },
  sage: {
    top: "border-t-sage",
    tile: "bg-sage-soft text-sage",
    number: "text-sage",
  },
  clay: {
    top: "border-t-clay",
    tile: "bg-clay-soft text-clay",
    number: "text-clay",
  },
};

export function AboutPage() {
  return (
    <div className="min-h-screen bg-paper text-forest">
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

      <main id="main-content">
        <section className="ag-hero-glow border-b border-brass/50 bg-forest text-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
            <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-pale">
              About AutoGrant AI
            </p>
            <h1 className="mt-3 max-w-4xl text-balance font-headline text-4xl font-bold leading-[1.04] tracking-[-0.02em] sm:text-5xl lg:text-6xl">
              You should not need to pay a grant writer to get funding.
            </h1>
            <div className="mt-5 h-1 w-14 rounded-full bg-brass" aria-hidden />
            <div className="mt-6 max-w-2xl space-y-4 text-base leading-relaxed text-white/75">
              <p>
                Grant writing is slow, costly and easy to get wrong. A grant writer can cost
                thousands of dollars. Doing it yourself takes hours of research, formatting and
                paperwork. One missing file or small mistake can sink a strong application.
              </p>
              <p>
                We built AutoGrant AI to make that work faster and better organized. We do not claim
                it will win you an award.
              </p>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href="/?signin=1"
                className="ag-arrow-trigger inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-paper px-6 py-3 text-sm font-bold text-forest transition hover:bg-white"
              >
                Start your grant package
                <span className="ag-arrow" aria-hidden="true">
                  <ArrowRight />
                  <ArrowRight />
                </span>
              </a>
              <a
                href="#how-we-help"
                className="ag-trace inline-flex min-h-[48px] items-center justify-center overflow-hidden rounded-lg border border-white/30 px-6 py-3 text-sm font-semibold text-white transition hover:border-brass-pale"
              >
                <span className="ag-trace-line ag-trace-top" aria-hidden />
                <span className="ag-trace-line ag-trace-right" aria-hidden />
                <span className="ag-trace-line ag-trace-bottom" aria-hidden />
                <span className="ag-trace-line ag-trace-left" aria-hidden />
                How we help
              </a>
            </div>
          </div>
        </section>

        <section id="how-we-help" className="scroll-mt-20 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-ink">
              What we do
            </p>
            <h2 className="mt-2 max-w-2xl text-balance font-headline text-3xl font-semibold leading-tight tracking-[-0.015em] text-forest sm:text-4xl">
              We do the paperwork so you can run your business.
            </h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {helpItems.map(({ icon: Icon, title, body, tone }, index) => {
                const styles = helpTones[tone];
                return (
                  <div
                    key={title}
                    className={`ag-lift-tilt rounded-2xl border border-forest/10 border-t-4 bg-white p-5 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-6 ${styles.top}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`grid h-11 w-11 place-items-center rounded-xl ${styles.tile}`}
                      >
                        <Icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span
                        className={`font-headline text-xl font-semibold tabular-nums ${styles.number}`}
                      >
                        {String(index + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <h3 className="mt-5 font-headline text-xl font-semibold text-forest">
                      {title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
                  </div>
                );
              })}
            </div>
            <p className="mt-8 max-w-3xl rounded-2xl border border-brass/30 bg-brass-soft/60 p-4 text-xs leading-relaxed text-slate-700">
              AutoGrant AI helps you write grant papers. It does not make binding contracts. It does
              not give legal advice.
            </p>
          </div>
        </section>

        <section className="border-y border-forest/10 bg-paper py-16 sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-ink">
                Who built this
              </p>
              <div className="mt-4 flex items-start gap-4">
                <span
                  className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-forest font-headline text-lg font-bold text-brass-pale shadow-sm"
                  aria-hidden
                >
                  JD
                </span>
                <h2 className="text-balance font-headline text-3xl font-semibold leading-tight tracking-[-0.015em] text-forest sm:text-4xl">
                  I&apos;m Jeremiah Daniels.
                </h2>
              </div>
              <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-brass/35 bg-white px-3 py-1.5 text-[11px] font-medium text-brass-ink">
                <Building2 className="h-3.5 w-3.5 text-brass-ink" aria-hidden />
                Iowa-based software development company
              </div>
            </div>
            <div className="space-y-4 text-base leading-relaxed text-slate-700">
              <p>
                I started Magonee. I grew up in New York and was the first in my family to go to
                college. I went to the University of Iowa, where I was in the Tippie program. I
                worked my way through school with hotel work and a few early business ventures. The
                dream of owning a business stayed with me, even when money was tight.
              </p>
              <p>
                In college, I entered pitch and innovation contests to get money for my ideas. I
                learned how much time one application takes when you already work full time. After a
                long shift, finding three or four more hours is hard. When a grant is denied, you
                often never learn why.
              </p>
              <p>
                That money exists to help people start and grow a business. It should not be this
                hard to find or apply for. I built AutoGrant AI to help owners find real grants that
                fit. You tell your story once and build one complete application. We help you catch
                the rules you might miss. You should not have to give up your nights and weekends
                for a fair shot at funding.
              </p>
            </div>
          </div>
        </section>

        <section className="border-t border-forest/10 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex items-start gap-4">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sage text-white">
                <Sparkles className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <h2 className="text-balance font-headline text-3xl font-semibold leading-tight tracking-[-0.015em] text-forest sm:text-4xl">
                  We read every note.
                </h2>
                <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
                  We keep making the site better. We want grant money to be easy to find for small
                  businesses everywhere. Tell us where you get stuck and what you would change.
                </p>
                <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <Mail className="h-4 w-4 text-brass-ink" aria-hidden />
                  Have a question or feedback? Email us at{" "}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-semibold text-forest underline decoration-brass decoration-2 underline-offset-4 transition hover:text-brass-ink"
                  >
                    {supportEmail}
                  </a>
                  .
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
