import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  createSupportApplication,
  deleteSupportApplication,
  openSupportAccount,
  requestSupportApplicationStatus,
  updateSupportApplication,
  updateSupportProfile,
} from "@/lib/support-access.functions";
import {
  SUPPORT_ACCESS_SCOPE,
  SUPPORT_REQUESTABLE_STATUSES,
  type SupportAccount,
  type SupportProfile,
  type SupportRequestableStatus,
} from "@/lib/support-access";
import { withTimeout } from "@/lib/async-timeout";

function supportRequest<T>(promise: Promise<T>): Promise<T> {
  return withTimeout(
    promise,
    30_000,
    "The support service did not respond in time. Check the client account before trying again.",
  );
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submission_ready: "Submission-ready",
  submitted: "Submitted",
  under_review: "Under review",
  awarded: "Awarded",
  not_selected: "Not selected",
};

const PROFILE_FIELDS: {
  key: keyof Pick<
    SupportProfile,
    | "project_name"
    | "entity_type"
    | "lifecycle_stage"
    | "industry"
    | "sector_code"
    | "location"
    | "funding_goal"
    | "funding_purpose"
    | "email"
  >;
  label: string;
  placeholder?: string;
  multiline?: boolean;
}[] = [
  { key: "project_name", label: "Project / venture name" },
  { key: "entity_type", label: "Legal entity type", placeholder: "e.g. LLC, sole proprietor" },
  { key: "lifecycle_stage", label: "Business stage", placeholder: "e.g. startup, growing" },
  { key: "industry", label: "Industry" },
  { key: "sector_code", label: "Sector code", placeholder: "e.g. BC" },
  { key: "location", label: "Location", placeholder: "City, State" },
  { key: "funding_goal", label: "Funding goal" },
  { key: "funding_purpose", label: "Funding purpose", multiline: true },
  { key: "email", label: "Notification email" },
];

export function SupportConsole({ onClose }: { onClose: () => void }) {
  const openAccount = useServerFn(openSupportAccount);
  const saveProfile = useServerFn(updateSupportProfile);
  const saveApplication = useServerFn(updateSupportApplication);
  const addApplication = useServerFn(createSupportApplication);
  const removeApplication = useServerFn(deleteSupportApplication);
  const requestStatus = useServerFn(requestSupportApplicationStatus);

  const [lookupEmail, setLookupEmail] = useState("");
  const [account, setAccount] = useState<SupportAccount | null>(null);
  const [profile, setProfile] = useState<SupportProfile | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notificationOptIn, setNotificationOptIn] = useState(false);
  const [narratives, setNarratives] = useState<Record<string, string>>({});
  const [newApplication, setNewApplication] = useState({
    name: "",
    funder: "",
    amount: "",
    narrative: "",
  });
  const [newApplicationRequestId, setNewApplicationRequestId] = useState(() => crypto.randomUUID());
  const [loading, setLoading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingApplicationId, setSavingApplicationId] = useState("");
  const [addingApplication, setAddingApplication] = useState(false);
  const [deletingApplicationId, setDeletingApplicationId] = useState("");
  const [confirmingRemovalId, setConfirmingRemovalId] = useState("");
  const [requestingApplicationId, setRequestingApplicationId] = useState("");
  const [requestStatuses, setRequestStatuses] = useState<Record<string, SupportRequestableStatus>>(
    {},
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const resetDraftForm = () => {
    setNewApplication({ name: "", funder: "", amount: "", narrative: "" });
    setNewApplicationRequestId(crypto.randomUUID());
  };

  const supportedEmail = account?.ownerEmail ?? "";
  const applicationCount = account?.applications.length ?? 0;

  const open = async () => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const next = await supportRequest(openAccount({ data: { ownerEmail: lookupEmail } }));
      setAccount(next);
      setProfile(next.profile);
      setContactName(next.account.name);
      setContactPhone(next.account.phone);
      setNotificationOptIn(next.account.notificationOptIn);
      setNarratives(
        Object.fromEntries(
          next.applications.map((application) => [application.id, application.narrative]),
        ),
      );
      setRequestStatuses({});
      resetDraftForm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The client account could not be opened.");
    } finally {
      setLoading(false);
    }
  };

  const updateProfileField = (key: keyof SupportProfile, value: string) => {
    setProfile((current) => (current ? { ...current, [key]: value } : current));
  };

  const saveClientProfile = async () => {
    if (!profile || !account) return;
    setError("");
    setNotice("");
    setSavingProfile(true);
    try {
      const next = await supportRequest(
        saveProfile({
          data: {
            ownerEmail: account.ownerEmail,
            profile: {
              project_name: profile.project_name,
              entity_type: profile.entity_type,
              lifecycle_stage: profile.lifecycle_stage,
              industry: profile.industry,
              sector_code: profile.sector_code,
              location: profile.location,
              funding_goal: profile.funding_goal,
              funding_purpose: profile.funding_purpose,
              email: profile.email,
              autopilot: profile.autopilot,
              onboarded: profile.onboarded,
            },
            accountName: contactName,
            accountPhone: contactPhone,
            notificationOptIn,
          },
        }),
      );
      setAccount(next);
      setProfile(next.profile);
      setNotificationOptIn(next.account.notificationOptIn);
      setNotice("Client profile saved. Vault documents were not read or changed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The client profile could not be saved.");
    } finally {
      setSavingProfile(false);
    }
  };

  const saveClientApplication = async (applicationId: string, narrative: string) => {
    if (!account) return;
    setError("");
    setNotice("");
    setSavingApplicationId(applicationId);
    try {
      const next = await supportRequest(
        saveApplication({
          data: {
            ownerEmail: account.ownerEmail,
            applicationId,
            narrative,
          },
        }),
      );
      setAccount(next);
      // Keep unsaved narrative edits for the other cards; only replace the
      // narrative returned by this save.
      setNarratives((current) => {
        const saved = next.applications.find((application) => application.id === applicationId);
        return saved ? { ...current, [saved.id]: saved.narrative } : current;
      });
      setNotice("Application narrative saved. The applicant keeps control of status.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The application could not be saved.");
    } finally {
      setSavingApplicationId("");
    }
  };

  const addClientApplication = async () => {
    if (!account) return;
    setError("");
    setNotice("");
    setAddingApplication(true);
    try {
      const next = await supportRequest(
        addApplication({
          data: {
            ownerEmail: account.ownerEmail,
            requestId: newApplicationRequestId,
            name: newApplication.name,
            funder: newApplication.funder,
            amount: newApplication.amount,
            narrative: newApplication.narrative,
          },
        }),
      );
      setAccount(next);
      setNarratives(
        Object.fromEntries(
          next.applications.map((application) => [application.id, application.narrative]),
        ),
      );
      resetDraftForm();
      setNotice("Draft tracker record added as a draft. Vault documents were not read.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The tracker draft could not be added.");
    } finally {
      setAddingApplication(false);
    }
  };

  const requestClientStatus = async (
    applicationId: string,
    nextStatus: SupportRequestableStatus,
  ) => {
    if (!account) return;
    setError("");
    setNotice("");
    setRequestingApplicationId(applicationId);
    try {
      const next = await supportRequest(
        requestStatus({
          data: {
            ownerEmail: account.ownerEmail,
            applicationId,
            nextStatus,
          },
        }),
      );
      setAccount(next);
      setNotice("Status change requested. Nothing changes until the applicant approves it.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The status request could not be sent.");
    } finally {
      setRequestingApplicationId("");
    }
  };

  const removeClientApplication = async (applicationId: string) => {
    if (!account) return;
    setError("");
    setNotice("");
    setDeletingApplicationId(applicationId);
    try {
      const next = await supportRequest(
        removeApplication({
          data: { ownerEmail: account.ownerEmail, applicationId },
        }),
      );
      setAccount(next);
      setNarratives((current) =>
        Object.fromEntries(
          next.applications.map((application) => [
            application.id,
            current[application.id] ?? application.narrative,
          ]),
        ),
      );
      setNotice("Application tracker record removed. Vault documents were not read or changed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The tracker record could not be removed.");
    } finally {
      setDeletingApplicationId("");
      setConfirmingRemovalId("");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Support account view"
      className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/95 p-4 text-slate-100"
    >
      <div className="mx-auto max-w-4xl space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-400">
              Support access
            </p>
            <h2 className="text-xl font-bold">Help a client in their account</h2>
            <p className="mt-1 max-w-2xl text-xs text-slate-400">{SUPPORT_ACCESS_SCOPE}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            Exit support view
          </button>
        </div>

        {!account ? (
          <form
            className="max-w-lg space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void open();
            }}
          >
            <label className="block space-y-1 text-xs">
              <span>Client sign-in email</span>
              <input
                type="email"
                required
                autoFocus
                value={lookupEmail}
                onChange={(event) => setLookupEmail(event.target.value)}
                placeholder="client@example.com"
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </label>
            <p className="text-xs text-slate-400">
              Use the email on the client&apos;s AutoGrant account. They must grant your signed-in
              email access from their Settings first.
            </p>
            <button
              type="submit"
              disabled={loading}
              className="rounded bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
            >
              {loading ? "Checking access…" : "Open client account"}
            </button>
          </form>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-900 bg-cyan-950/30 px-3 py-2">
              <div>
                <p className="text-xs font-semibold text-cyan-100">Viewing {supportedEmail}</p>
                <p className="text-[11px] text-cyan-200/80">
                  {applicationCount} application{applicationCount === 1 ? "" : "s"} · Vault locked
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAccount(null);
                  setProfile(null);
                  resetDraftForm();
                  setNotice("");
                  setError("");
                }}
                className="rounded border border-cyan-800 px-3 py-1.5 text-xs text-cyan-100 hover:bg-cyan-900/50"
              >
                Switch client
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/50 p-3 sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase text-slate-400">Funding goal</p>
                <p className="text-sm font-bold">${account.funding.goal.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-slate-400">Recorded awarded</p>
                <p className="text-sm font-bold">${account.funding.awarded.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-slate-400">Remaining</p>
                <p className="text-sm font-bold">${account.funding.remaining.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-slate-400">Progress</p>
                <p className="text-sm font-bold">{account.funding.progress}%</p>
              </div>
            </div>

            <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
              <h3 className="text-sm font-bold">Bank & deposit context</h3>
              <p className="text-xs text-slate-400">
                Read-only from the client&apos;s account. The client records deposits; support
                cannot create or remove financial records. No bank connection exists.
              </p>
              <p className="text-xs text-slate-300">
                {account.bank.connected || account.bank.institutionName ? (
                  <>
                    {account.bank.institutionName || "Bank details saved"}
                    {account.bank.accountType ? ` · ${account.bank.accountType}` : ""}
                    {account.bank.mask ? ` · ending ${account.bank.mask}` : ""}
                    {account.bank.routingLast4
                      ? ` · routing ending ${account.bank.routingLast4}`
                      : ""}
                  </>
                ) : (
                  "No bank details saved."
                )}
              </p>
              {account.bank.deposits.length > 0 ? (
                <ul className="space-y-1 text-xs text-slate-300">
                  {account.bank.deposits.map((deposit) => (
                    <li key={deposit.id}>
                      ${deposit.amount.toLocaleString()} · {deposit.sourceLabel}
                      {deposit.postedAt
                        ? ` · ${new Date(deposit.postedAt).toLocaleDateString()}`
                        : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No recorded deposits.</p>
              )}
            </section>

            <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
              <div>
                <h3 className="text-sm font-bold">Business profile</h3>
                <p className="text-xs text-slate-400">
                  Changes save directly to the client&apos;s account. Nothing here can read a Vault
                  file.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span>Contact name</span>
                  <input
                    value={contactName}
                    onChange={(event) => setContactName(event.target.value)}
                    maxLength={120}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span>Contact phone</span>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(event) => setContactPhone(event.target.value)}
                    maxLength={40}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  />
                </label>
                {PROFILE_FIELDS.map((field) => (
                  <label
                    key={field.key}
                    className={`block space-y-1 text-xs ${field.multiline ? "sm:col-span-2" : ""}`}
                  >
                    <span>{field.label}</span>
                    {field.multiline ? (
                      <textarea
                        value={profile?.[field.key] ?? ""}
                        onChange={(event) => updateProfileField(field.key, event.target.value)}
                        maxLength={5000}
                        rows={3}
                        className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      />
                    ) : (
                      <input
                        value={profile?.[field.key] ?? ""}
                        onChange={(event) => updateProfileField(field.key, event.target.value)}
                        maxLength={field.key === "email" ? 254 : 500}
                        placeholder={field.placeholder}
                        className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      />
                    )}
                  </label>
                ))}
              </div>
              <div className="grid gap-2 rounded border border-slate-800 bg-slate-900 p-3 text-xs sm:grid-cols-2">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={profile?.autopilot === true}
                    onChange={(event) =>
                      setProfile((current) =>
                        current ? { ...current, autopilot: event.target.checked } : current,
                      )
                    }
                    className="mt-0.5"
                  />
                  <span>
                    Autopilot preference
                    <span className="block text-[11px] text-slate-400">
                      This is a saved preference only; it never submits applications.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={notificationOptIn}
                    onChange={(event) => setNotificationOptIn(event.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Email notification opt-in
                    <span className="block text-[11px] text-slate-400">
                      AutoGrant does not currently send these alerts.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={profile?.onboarded === true}
                    onChange={(event) =>
                      setProfile((current) =>
                        current ? { ...current, onboarded: event.target.checked } : current,
                      )
                    }
                    className="mt-0.5"
                  />
                  <span>
                    Onboarding complete
                    <span className="block text-[11px] text-slate-400">
                      Set this only after the client&apos;s intake has been reviewed and saved.
                    </span>
                  </span>
                </label>
              </div>
              {account.profile.demographics.length > 0 && (
                <p className="text-xs text-slate-400">
                  Self-identified demographics (read only):{" "}
                  <span className="text-slate-200">{account.profile.demographics.join(", ")}</span>
                </p>
              )}
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => void saveClientProfile()}
                className="rounded bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {savingProfile ? "Saving…" : "Save client profile"}
              </button>
            </section>

            <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
              <div>
                <h3 className="text-sm font-bold">Application tracker</h3>
                <p className="text-xs text-slate-400">
                  Support can correct narratives, add draft tracker records, and remove tracker
                  records. Status and submission receipts stay with the applicant&apos;s audited
                  workflow; nothing here submits to a funder.
                </p>
              </div>
              {account.applications.length === 0 ? (
                <p className="text-xs text-slate-400">No applications in this account yet.</p>
              ) : (
                <div className="space-y-3">
                  {account.applications.map((application) => {
                    const saving = savingApplicationId === application.id;
                    const deleting = deletingApplicationId === application.id;
                    const confirmingRemoval = confirmingRemovalId === application.id;
                    const requesting = requestingApplicationId === application.id;
                    const requestable =
                      application.status === "submitted"
                        ? [...SUPPORT_REQUESTABLE_STATUSES]
                        : application.status === "under_review"
                          ? SUPPORT_REQUESTABLE_STATUSES.filter(
                              (status) => status !== "under_review",
                            )
                          : [];
                    const pendingStatusRequest =
                      account.statusRequest?.applicationId === application.id
                        ? account.statusRequest
                        : null;
                    const selectedRequest = requestStatuses[application.id] ?? requestable[0] ?? "";
                    return (
                      <div
                        key={application.id}
                        className="space-y-2 rounded border border-slate-800 bg-slate-900 p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold">{application.name}</p>
                            <p className="text-xs text-slate-400">
                              {[application.funder, application.amount].filter(Boolean).join(" · ")}
                            </p>
                            {application.confirmation && (
                              <p className="font-mono text-[10px] text-emerald-300">
                                Confirmation: {application.confirmation}
                              </p>
                            )}
                          </div>
                          <span className="rounded bg-slate-800 px-2 py-1 text-[10px] uppercase tracking-wide text-slate-300">
                            {STATUS_LABELS[application.status] ?? application.status}
                          </span>
                        </div>
                        {pendingStatusRequest ? (
                          <p className="rounded border border-amber-800 bg-amber-950/20 px-2 py-1.5 text-xs text-amber-200">
                            Applicant approval pending: {pendingStatusRequest.applicationName} →{" "}
                            {STATUS_LABELS[pendingStatusRequest.nextStatus] ??
                              pendingStatusRequest.nextStatus}
                            . The applicant must approve it in Settings.
                          </p>
                        ) : requestable.length > 0 ? (
                          <div className="flex flex-wrap items-end gap-2 rounded border border-slate-800 bg-slate-950/60 p-2">
                            <label className="block min-w-44 flex-1 space-y-1 text-xs">
                              <span>Request a status change</span>
                              <select
                                aria-label={`Requested status for ${application.name}`}
                                value={selectedRequest}
                                onChange={(event) =>
                                  setRequestStatuses((current) => ({
                                    ...current,
                                    [application.id]: event.target
                                      .value as SupportRequestableStatus,
                                  }))
                                }
                                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs"
                              >
                                {requestable.map((status) => (
                                  <option key={status} value={status}>
                                    {STATUS_LABELS[status] ?? status}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              type="button"
                              disabled={requesting || !selectedRequest}
                              onClick={() =>
                                void requestClientStatus(
                                  application.id,
                                  selectedRequest as SupportRequestableStatus,
                                )
                              }
                              className="rounded border border-amber-700 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-950 disabled:opacity-50"
                            >
                              {requesting ? "Requesting…" : "Request owner approval"}
                            </button>
                          </div>
                        ) : null}
                        <label className="block space-y-1 text-xs">
                          <span>Saved narrative</span>
                          <textarea
                            value={narratives[application.id] ?? ""}
                            onChange={(event) =>
                              setNarratives((current) => ({
                                ...current,
                                [application.id]: event.target.value,
                              }))
                            }
                            rows={3}
                            maxLength={50000}
                            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={saving || deleting}
                            onClick={() =>
                              void saveClientApplication(
                                application.id,
                                narratives[application.id] ?? application.narrative,
                              )
                            }
                            className="rounded border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                          >
                            {saving ? "Saving…" : "Save narrative"}
                          </button>
                          {confirmingRemoval ? (
                            <div
                              role="group"
                              aria-label={`Confirm removing ${application.name}`}
                              className="flex flex-wrap items-center gap-2 rounded border border-red-900 bg-red-950/30 px-2 py-1"
                            >
                              <span className="text-[11px] text-red-200">Remove this record?</span>
                              <button
                                type="button"
                                disabled={deleting}
                                onClick={() => void removeClientApplication(application.id)}
                                className="rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50"
                              >
                                {deleting ? "Removing…" : "Remove record"}
                              </button>
                              <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setConfirmingRemovalId("")}
                                className="rounded border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Remove ${application.name}`}
                              disabled={saving || deleting}
                              onClick={() => setConfirmingRemovalId(application.id)}
                              className="rounded border border-red-900 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-950 disabled:opacity-50"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="space-y-2 rounded border border-dashed border-slate-700 p-3">
                <h4 className="text-xs font-bold">Add a tracker draft</h4>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="block space-y-1 text-xs">
                    <span>Application / grant name</span>
                    <input
                      value={newApplication.name}
                      onChange={(event) =>
                        setNewApplication((current) => ({ ...current, name: event.target.value }))
                      }
                      maxLength={300}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span>Funder</span>
                    <input
                      value={newApplication.funder}
                      onChange={(event) =>
                        setNewApplication((current) => ({ ...current, funder: event.target.value }))
                      }
                      maxLength={300}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span>Amount</span>
                    <input
                      value={newApplication.amount}
                      onChange={(event) =>
                        setNewApplication((current) => ({ ...current, amount: event.target.value }))
                      }
                      maxLength={100}
                      placeholder="$25,000"
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
                    />
                  </label>
                </div>
                <label className="block space-y-1 text-xs">
                  <span>Narrative (optional)</span>
                  <textarea
                    value={newApplication.narrative}
                    onChange={(event) =>
                      setNewApplication((current) => ({
                        ...current,
                        narrative: event.target.value,
                      }))
                    }
                    rows={2}
                    maxLength={50000}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
                  />
                </label>
                <button
                  type="button"
                  disabled={addingApplication || !newApplication.name.trim()}
                  onClick={() => void addClientApplication()}
                  className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                >
                  {addingApplication ? "Adding…" : "Add tracker draft"}
                </button>
              </div>
            </section>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded border border-red-800 bg-red-950/40 px-3 py-2 text-xs text-red-200"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="rounded border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200"
          >
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}
