import { useState } from "react";
import { formatMoney } from "@/lib/budget";
import { indirectCostAtRate } from "@/lib/budget/indirect";

/**
 * A calculator for a rate the applicant already knows is allowed. It does not
 * decide the MTDC base or add an unallowable cost to the budget by itself.
 */
export function IndirectCostHelper({ onUse }: { onUse: (amount: number) => void }) {
  const [base, setBase] = useState("");
  const [rate, setRate] = useState("10");
  const amount =
    base.trim() === "" || rate.trim() === ""
      ? null
      : indirectCostAtRate(Number(base), Number(rate));

  return (
    <section className="space-y-3 rounded-xl border border-teal-800 bg-[#0b3d3a] p-4">
      <div>
        <h5 className="text-sm font-semibold">Indirect cost check</h5>
        <p className="mt-1 text-xs leading-relaxed text-teal-100/80">
          If the notice allows the 10% de minimis rate, enter your modified total direct cost (MTDC)
          base. The base is not the total budget: MTDC normally leaves out equipment, construction,
          and the part of each subaward over $25,000. Ask your accountant or the funder if you are
          not sure.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="block font-medium">MTDC base ($)</span>
          <input
            aria-label="MTDC base"
            type="number"
            min="0"
            step="0.01"
            value={base}
            onChange={(event) => setBase(event.target.value)}
            placeholder="e.g. 120000"
            className="w-full rounded-lg border border-border bg-[#062e2f] px-3 py-2 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="block font-medium">Rate (%)</span>
          <input
            aria-label="Indirect cost rate"
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
            className="w-full rounded-lg border border-border bg-[#062e2f] px-3 py-2 text-sm"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm">
          Indirect cost:{" "}
          <span className="font-semibold">
            {amount === null ? "Enter a base and a rate" : formatMoney(amount)}
          </span>
        </p>
        <button
          type="button"
          disabled={amount === null}
          onClick={() => {
            if (amount === null) return;
            onUse(amount);
          }}
          className="rounded-lg border border-primary px-3 py-2 text-xs font-semibold text-primary disabled:opacity-40"
        >
          Use as Indirect costs
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-teal-100/80">
        This does not decide whether indirect costs are allowed. Check 2 CFR 200.414 and the notice.
        If the funder prohibits indirect costs, enter 0.
      </p>
    </section>
  );
}
