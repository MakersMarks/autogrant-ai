import { useEffect, useMemo, useRef, useState } from "react";
import type { DeadlineItem } from "@/lib/grants/deadlines";
import {
  phoneRemindersPreferred,
  syncPhoneReminders,
  turnOffPhoneReminders,
  type PhoneReminderResult,
} from "@/lib/native/notifications";
import { isNativeApp } from "@/lib/native/platform";

function summaryFor(result: PhoneReminderResult): string {
  if (result.scheduled === 0) {
    return result.message ?? "No upcoming closing dates to remind you about yet.";
  }
  return `${result.scheduled} phone reminder${result.scheduled === 1 ? "" : "s"} set for 9:00 AM local time, 7, 3 and 1 day before each saved closing date.`;
}

export function PhoneRemindersPanel({ items }: { items: readonly DeadlineItem[] }) {
  const [native, setNative] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scheduled, setScheduled] = useState(0);
  const [message, setMessage] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const skipNextAutoSync = useRef(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const itemsKey = useMemo(
    () =>
      items
        .filter((item) => item.kind !== "opens")
        .map((item) => `${item.id}|${item.date}`)
        .join(","),
    [items],
  );

  useEffect(() => {
    if (!isNativeApp()) return;
    setNative(true);
    if (phoneRemindersPreferred()) setEnabled(true);
  }, []);

  useEffect(() => {
    if (!native || !enabled) return;
    if (skipNextAutoSync.current) {
      skipNextAutoSync.current = false;
      return;
    }
    let cancelled = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      void syncPhoneReminders(itemsRef.current).then((result) => {
        if (cancelled) return;
        setBusy(false);
        if (result.status === "scheduled") {
          setScheduled(result.scheduled);
          setMessage({ kind: "info", text: summaryFor(result) });
        } else {
          setEnabled(false);
          setScheduled(0);
          setMessage({
            kind: "error",
            text: result.message ?? "Phone reminders could not be set. Try again.",
          });
        }
      });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [native, enabled, itemsKey]);

  if (!native) return null;

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    const result = await syncPhoneReminders(itemsRef.current);
    setBusy(false);
    if (result.status === "scheduled") {
      skipNextAutoSync.current = true;
      setEnabled(true);
      setScheduled(result.scheduled);
      setMessage({ kind: "info", text: summaryFor(result) });
    } else {
      setEnabled(false);
      setScheduled(0);
      setMessage({
        kind: "error",
        text: result.message ?? "Phone reminders could not be set. Try again.",
      });
    }
  };

  const disable = async () => {
    setBusy(true);
    setMessage(null);
    const result = await turnOffPhoneReminders();
    setBusy(false);
    setEnabled(false);
    setScheduled(0);
    setMessage({ kind: "info", text: result.message ?? "Phone reminders are off." });
  };

  const refresh = async () => {
    setBusy(true);
    setMessage(null);
    const result = await syncPhoneReminders(itemsRef.current);
    setBusy(false);
    if (result.status === "scheduled") {
      setScheduled(result.scheduled);
      setMessage({ kind: "info", text: summaryFor(result) });
    } else {
      setEnabled(false);
      setScheduled(0);
      setMessage({
        kind: "error",
        text: result.message ?? "Phone reminders could not be set. Try again.",
      });
    }
  };

  return (
    <div className="max-w-2xl rounded-lg border border-teal-800 bg-[#0b3d3a] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold">Phone deadline reminders</h3>
          <p className="mt-1 text-xs leading-relaxed text-teal-200/70">
            Get a local notification at 9:00 AM, 7, 3 and 1 day before each saved closing date.
            These reminders use this phone only. AutoGrant does not send email or push alerts.
            Always confirm dates on the funder&apos;s official notice.
          </p>
        </div>
        <span className="rounded-full border border-teal-700 px-2.5 py-1 text-[11px] font-semibold text-teal-200">
          {enabled ? `${scheduled} scheduled` : "Off"}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {enabled ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void refresh()}
              className="rounded border border-teal-500 bg-[#062e2f] px-3 py-2 text-xs font-bold text-teal-100 hover:bg-teal-900 disabled:opacity-50"
            >
              {busy ? "Updating…" : "Update reminders"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void disable()}
              className="rounded border border-amber-400/60 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-400/10 disabled:opacity-50"
            >
              Turn off
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void enable()}
            className="rounded bg-amber-300 px-3 py-2 text-xs font-bold text-[#062e2f] hover:bg-amber-200 disabled:opacity-50"
          >
            {busy ? "Turning on…" : "Turn on phone reminders"}
          </button>
        )}
      </div>
      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`mt-3 rounded border px-3 py-2 text-xs ${
            message.kind === "error"
              ? "border-red-800 text-red-300"
              : "border-teal-800 text-teal-200"
          }`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
