import { useState } from "react";
import { ExternalLink } from "lucide-react";

const IRS_EIN_URL =
  "https://www.irs.gov/businesses/small-businesses-self-employed/get-an-employer-identification-number";

/**
 * A short, plain answer to the EIN question. The IRS issues an EIN free, and
 * getting one does not create a tax bill by itself. State fees and filing rules
 * can still apply, so the panel says that instead of promising no tax at all.
 */
export function EinHelpButton() {
  const [open, setOpen] = useState(false);

  return (
    <div className="w-full">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-teal-700/25 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900 transition hover:bg-teal-100 sm:min-h-0"
      >
        {open ? "Hide EIN help" : "Get a free EIN"}
      </button>
      {open ? (
        <div className="mt-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs leading-relaxed text-teal-950">
          <p>
            An EIN is your business tax ID. The IRS gives it to you free at IRS.gov. An EIN does not
            create a tax bill by itself. With no profit, you usually owe no federal income tax. But
            you may still need to file a return. Your state may charge a yearly fee.
          </p>
          <a
            href={IRS_EIN_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-2 inline-flex min-h-11 items-center gap-1 font-semibold text-teal-800 underline sm:min-h-0"
          >
            Apply free at IRS.gov
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        </div>
      ) : null}
    </div>
  );
}
