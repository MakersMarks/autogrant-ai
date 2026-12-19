import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { verifySamRegistration } from "@/lib/grants-gov/grants.functions";
import { Button } from "@/components/ui/button";
import { isValidSamUei, SAM_CAGE_PATTERN } from "@/lib/grants/sam-registration";

export function SamRegistrationCheck() {
  const verify = useServerFn(verifySamRegistration);
  const [uei, setUei] = useState("");
  const [cageCode, setCageCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const check = async (event: FormEvent) => {
    event.preventDefault();
    const cleanUei = uei.trim().toUpperCase();
    const cleanCage = cageCode.trim().toUpperCase();
    if (cleanUei && !isValidSamUei(cleanUei)) {
      setMessage(
        "A UEI has 12 letters and numbers. It never uses the letters I or O. Check the number on SAM.gov.",
      );
      setIsError(true);
      return;
    }
    if (cleanCage && !SAM_CAGE_PATTERN.test(cleanCage)) {
      setMessage("A CAGE code has 5 letters and numbers. Check the code on SAM.gov.");
      setIsError(true);
      return;
    }
    setBusy(true);
    setMessage("");
    setIsError(false);
    try {
      const result = await verify({
        data: {
          ...(cleanUei ? { uei: cleanUei } : {}),
          ...(cleanCage ? { cageCode: cleanCage } : {}),
        },
      });
      if (result.status === "not_configured") {
        setMessage(
          "The automatic check is not available just now. Confirm your details on SAM.gov. Your UEI was not saved.",
        );
      } else if (result.status === "active") {
        setMessage(
          `SAM.gov reports an active registration${result.expirationDate ? ` through ${result.expirationDate}` : ""}. Check the notice's rules before you apply.`,
        );
      } else if (result.status === "expired") {
        setMessage(
          "SAM.gov says this registration is expired. Renew it before you apply if the notice asks for an active registration.",
        );
      } else if (result.status === "inactive") {
        setMessage(
          "SAM.gov says this registration is not active. Renew or activate it before you apply if the notice asks for an active registration.",
        );
      } else if (result.status === "identifier_mismatch") {
        setMessage(
          "SAM.gov found a record. But the UEI and CAGE code did not point to the same business. Check both on SAM.gov.",
        );
      } else if (result.status === "not_found") {
        setMessage(
          "SAM.gov found no registration for this UEI or CAGE code. Check the number and status on SAM.gov.",
        );
      } else {
        setMessage(
          "SAM.gov returned a record. But we could not confirm its status. Check it on SAM.gov.",
        );
      }
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      const formatProblem =
        /invalid_string|validation|expected/i.test(raw) && /uei|cage/i.test(raw);
      setIsError(true);
      setMessage(
        formatProblem
          ? "Check the UEI or CAGE code format. A UEI has 12 letters and numbers, with no I or O. A CAGE code has 5 letters or numbers."
          : raw || "Could not verify the SAM.gov registration.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-teal-800 bg-[#062e2f] p-3 space-y-2">
      <div>
        <h3 className="text-xs font-bold">SAM.gov registration status</h3>
      </div>
      <form onSubmit={check} className="flex flex-wrap gap-2">
        <input
          aria-label="SAM.gov UEI"
          value={uei}
          onChange={(event) =>
            setUei(
              event.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "")
                .slice(0, 12),
            )
          }
          placeholder="UEI (12 characters)"
          maxLength={12}
          className="min-w-[170px] flex-1 rounded-lg border border-teal-800 bg-[#0b3d3a] px-3 py-2 text-xs text-white"
        />
        <input
          aria-label="SAM.gov CAGE code"
          value={cageCode}
          onChange={(event) =>
            setCageCode(
              event.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "")
                .slice(0, 5),
            )
          }
          placeholder="CAGE (5 characters)"
          maxLength={5}
          className="min-w-[150px] flex-1 rounded-lg border border-teal-800 bg-[#0b3d3a] px-3 py-2 text-xs text-white"
        />
        <Button
          type="submit"
          disabled={busy || (uei.length !== 12 && cageCode.length !== 5)}
          className="text-xs"
        >
          {busy ? "Checking…" : "Check SAM.gov"}
        </Button>
      </form>
      {message && (
        <p
          role={isError ? "alert" : "status"}
          className={`text-xs ${isError ? "text-red-400" : "text-teal-100/80"}`}
        >
          {message}
        </p>
      )}
      <a
        href="https://sam.gov/entity-information"
        target="_blank"
        rel="noreferrer"
        className="text-[11px] underline text-blue-300"
      >
        Open SAM.gov entity search
      </a>
    </section>
  );
}
