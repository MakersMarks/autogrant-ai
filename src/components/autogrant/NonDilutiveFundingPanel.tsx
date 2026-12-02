import {
  buildNonDilutivePlan,
  type NonDilutiveInstrument,
  type NonDilutivePriority,
  type NonDilutiveProfile,
} from "@/lib/non-dilutive-funding";

const PRIORITY_STYLES: Record<NonDilutivePriority, { label: string; className: string }> = {
  primary: {
    label: "Best fit",
    className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  },
  supporting: {
    label: "Supporting",
    className: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  },
  conditional: {
    label: "Only if it fits",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
};

function money(value: number | null): string {
  if (value === null || value <= 0) return "";
  return `$${value.toLocaleString("en-US")}`;
}

function InstrumentCard({ instrument }: { instrument: NonDilutiveInstrument }) {
  const priority = PRIORITY_STYLES[instrument.priority];
  return (
    <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {instrument.url ? (
            <a
              href={instrument.url}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-semibold text-white underline decoration-slate-600 underline-offset-2 hover:text-emerald-300"
            >
              {instrument.name}
            </a>
          ) : (
            <p className="text-sm font-semibold text-white">{instrument.name}</p>
          )}
          <p className="text-[11px] text-slate-400">{instrument.provider}</p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${priority.className}`}
        >
          {priority.label}
        </span>
      </div>
      <p className="text-xs text-slate-300">{instrument.range}</p>
      <p className="text-xs text-slate-400">{instrument.funds}</p>
      <p className="text-xs text-slate-300">{instrument.why}</p>
      <p className="text-[11px] font-semibold text-emerald-300">Not repaid · No equity given up</p>
      <details className="text-[11px] text-slate-400">
        <summary className="cursor-pointer text-slate-300">Requirements and conditions</summary>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {instrument.requirements.map((requirement) => (
            <li key={requirement}>{requirement}</li>
          ))}
          {instrument.conditions.map((condition) => (
            <li key={condition}>{condition}</li>
          ))}
        </ul>
        <p className="mt-1 text-amber-300/90">{instrument.caution}</p>
      </details>
    </div>
  );
}

/**
 * The only funding plan AutoGrant presents. It is deliberately strict: grants,
 * prizes, and project-preparation or research grants only. Anything that must be
 * repaid or that takes ownership is listed as excluded, not recommended.
 */
export function NonDilutiveFundingPanel({ profile }: { profile: NonDilutiveProfile }) {
  const plan = buildNonDilutivePlan(profile);
  const primary = plan.instruments.filter((instrument) => instrument.priority === "primary");
  const supporting = plan.instruments.filter((instrument) => instrument.priority === "supporting");
  const conditional = plan.instruments.filter(
    (instrument) => instrument.priority === "conditional",
  );

  return (
    <section className="space-y-4 rounded-xl border border-emerald-900/40 bg-slate-900 p-5 shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-white">Non-dilutive funding</h2>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
              Nothing repaid · No equity
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300">
              {plan.archetypeLabel}
            </span>
          </div>
          <p className="max-w-3xl text-sm font-semibold text-emerald-300">{plan.headline}</p>
          <p className="max-w-3xl text-xs text-slate-400">{plan.verdict}</p>
        </div>
        {plan.targetAmount ? (
          <div className="shrink-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-right">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Funding goal</p>
            <p className="text-sm font-bold text-white">{money(plan.targetAmount)}</p>
            <p className="text-[10px] text-slate-500">Grants rarely cover all of it</p>
          </div>
        ) : null}
      </div>

      <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
          The rule for this plan
        </p>
        <p className="mt-1 text-xs text-slate-300">{plan.grantRole}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          What non-dilutive money can and cannot pay for
        </h3>
        <div className="overflow-hidden rounded-lg border border-slate-800">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="bg-slate-950 text-slate-400">
              <tr>
                <th className="p-2 font-semibold">Purpose</th>
                <th className="p-2 font-semibold">What fits</th>
                <th className="p-2 font-semibold">Typical amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {plan.uses.map((use) => (
                <tr key={use.purpose}>
                  <td className="p-2 align-top font-medium text-white">{use.purpose}</td>
                  <td className="p-2 align-top">
                    {use.fit}
                    <p className="mt-0.5 text-[10px] text-slate-500">{use.note}</p>
                  </td>
                  <td className="p-2 align-top text-slate-400">{use.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Grants and prizes that fit
        </h3>
        <div className="grid gap-2 lg:grid-cols-2">
          {[...primary, ...supporting].map((instrument) => (
            <InstrumentCard key={instrument.id} instrument={instrument} />
          ))}
        </div>
        {conditional.length > 0 && (
          <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <summary className="cursor-pointer text-xs font-semibold text-slate-300">
              Only if the facts fit ({conditional.length})
            </summary>
            <div className="mt-2 grid gap-2 lg:grid-cols-2">
              {conditional.map((instrument) => (
                <InstrumentCard key={instrument.id} instrument={instrument} />
              ))}
            </div>
          </details>
        )}
      </div>

      <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-300">
          Excluded because it must be repaid or dilutes ownership ({plan.excluded.length})
        </summary>
        <p className="mt-2 text-[11px] text-slate-400">
          These are real funding options, but they do not meet the non-dilutive rule. They are not
          part of this plan.
        </p>
        <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
          {plan.excluded.map((item) => (
            <li key={item.name}>
              <span className="font-medium text-slate-300">{item.name}</span> — {item.reason}
            </li>
          ))}
        </ul>
      </details>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Next steps, in order
          </h3>
          <ol className="list-decimal space-y-1 pl-4 text-xs text-slate-300">
            {plan.nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Before you apply
          </h3>
          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-400">
            {plan.cautions.map((caution) => (
              <li key={caution}>{caution}</li>
            ))}
          </ul>
        </div>
      </div>

      {plan.localHelp ? (
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
          <p className="text-xs font-semibold text-white">{plan.localHelp.name}</p>
          <p className="mt-1 text-[11px] text-slate-400">{plan.localHelp.detail}</p>
          <a
            className="mt-1 inline-block text-[11px] font-semibold text-sky-300 underline"
            href={plan.localHelp.url}
            target="_blank"
            rel="noreferrer"
          >
            Request free counseling
          </a>
        </div>
      ) : null}
    </section>
  );
}
