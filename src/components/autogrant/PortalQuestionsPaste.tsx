import { useState } from "react";
import {
  deletePortalLogin,
  importPortalPageSnapshot,
  importPortalQuestions,
  listPortalLogins,
  runPortalScrubber,
  savePortalLogin,
} from "@/lib/ai/ai.functions";
import { isPageSnapshot } from "@/lib/grants/page-snapshot";
import type { PortalLoginSummary } from "@/lib/grants/portal-browser";
import { readerBookmarkletUrl } from "@/lib/grants/reader-bookmarklet";

/**
 * A login-gated or paywalled portal hides its exact application questions from
 * any public reader. The founder can save their own portal login, encrypted on
 * the server, and AutoGrant's remote browser signs in, reads the application
 * form and leaves. The browser stops for a CAPTCHA or a verification code and
 * never stores cookies or returns the password. Saved items stay marked as
 * applicant-provided, so the app never calls them publicly verified. The manual
 * browser reader stays available when a portal needs a human step. For the
 * verified owner, a share box lets one portal read add the sanitized grant
 * questions to the shared library that every signed-in user can read; logins,
 * account details and answers are never shared.
 */
export function PortalQuestionsPaste({
  grantId,
  title,
  portalUrl,
  tone = "light",
  onImported,
}: {
  grantId: string;
  title: string;
  portalUrl?: string | undefined;
  tone?: "light" | "dark" | undefined;
  onImported?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [readerCopied, setReaderCopied] = useState(false);

  const [logins, setLogins] = useState<PortalLoginSummary[]>([]);
  const [browserReady, setBrowserReady] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [shareWithUsers, setShareWithUsers] = useState(true);
  const [loginsLoaded, setLoginsLoaded] = useState(false);
  const [loginUrl, setLoginUrl] = useState("");
  const [applicationUrl, setApplicationUrl] = useState(portalUrl ?? "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [autoBusy, setAutoBusy] = useState<string | null>(null);
  const [autoError, setAutoError] = useState("");
  const [autoResult, setAutoResult] = useState("");

  const dark = tone === "dark";
  const inputClass =
    "min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-base text-foreground sm:text-sm";
  const labelClass = "block space-y-1";
  const hintClass = dark ? "block text-teal-200/70" : "block text-muted-foreground";

  const refreshLogins = async () => {
    try {
      const saved = await listPortalLogins({ data: {} });
      setLogins(saved.connections);
      setBrowserReady(saved.configured);
      setIsOwner(Boolean(saved.isOwner));
      setLoginsLoaded(true);
    } catch (cause) {
      setAutoError(
        cause instanceof Error ? cause.message : "Could not load your saved portal logins.",
      );
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void refreshLogins();
  };

  const copyReader = async () => {
    setError("");
    try {
      await navigator.clipboard.writeText(readerBookmarkletUrl());
      setReaderCopied(true);
    } catch {
      setError("AutoGrant could not copy the reader. Allow clipboard access in your browser and try again.");
    }
  };

  const saveLogin = async () => {
    if (autoBusy) return;
    setAutoError("");
    setAutoResult("");
    if (!authorized) {
      setAutoError("Confirm that you own this portal account before saving the login.");
      return;
    }
    if (!loginUrl.trim() || !username.trim() || !password) {
      setAutoError("Enter the sign-in link, your email or username, and the password.");
      return;
    }
    setAutoBusy("save");
    try {
      await savePortalLogin({
        data: {
          loginUrl: loginUrl.trim(),
          ...(applicationUrl.trim() ? { applicationUrl: applicationUrl.trim() } : {}),
          username: username.trim(),
          password,
        },
      });
      setPassword("");
      setAutoResult("Login saved. AutoGrant can now read this portal.");
      await refreshLogins();
    } catch (cause) {
      setAutoError(
        cause instanceof Error ? cause.message : "AutoGrant could not save that login. Try again.",
      );
    } finally {
      setAutoBusy(null);
    }
  };

  const removeLogin = async (id: string) => {
    if (autoBusy) return;
    setAutoBusy(`remove:${id}`);
    setAutoError("");
    setAutoResult("");
    try {
      await deletePortalLogin({ data: { id } });
      setAutoResult("Saved login removed.");
      await refreshLogins();
    } catch (cause) {
      setAutoError(
        cause instanceof Error ? cause.message : "AutoGrant could not remove that login. Try again.",
      );
    } finally {
      setAutoBusy(null);
    }
  };

  const readWithSavedLogin = async (connectionId: string) => {
    if (autoBusy) return;
    setAutoError("");
    setAutoResult("");
    if (!authorized) {
      setAutoError("Confirm that you own this portal account before AutoGrant signs in.");
      return;
    }
    setAutoBusy(connectionId);
    try {
      const saved = await runPortalScrubber({
        data: {
          grantId,
          grantTitle: title,
          connectionId,
          ...(isOwner ? { share: shareWithUsers } : {}),
        },
      });
      if (saved.status === "ok" || saved.status === "no_new") {
        setAutoResult(saved.message);
        if (saved.addedPrompts > 0 || saved.addedCriteria > 0) onImported?.();
      } else {
        setAutoError(saved.message);
      }
    } catch (cause) {
      setAutoError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not read that portal. Check the login and try again.",
      );
    } finally {
      setAutoBusy(null);
    }
  };

  const submit = async () => {
    if (busy || text.trim().length < 10) return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      const saved = isPageSnapshot(text)
        ? await importPortalPageSnapshot({
            data: {
              grantId,
              grantTitle: title,
              snapshot: text,
              ...(isOwner ? { share: shareWithUsers } : {}),
            },
          })
        : await importPortalQuestions({
            data: { grantId, grantTitle: title, text },
          });
      if (saved.addedPrompts === 0 && saved.addedCriteria === 0) {
        setResult("Those items are already saved for this grant.");
      } else {
        const parts = [
          saved.addedPrompts > 0
            ? `${saved.addedPrompts} question${saved.addedPrompts === 1 ? "" : "s"}`
            : "",
          saved.addedCriteria > 0
            ? `${saved.addedCriteria} scoring item${saved.addedCriteria === 1 ? "" : "s"}`
            : "",
        ].filter(Boolean);
        setResult(
          `Added ${parts.join(" and ")}. Confirm the wording in the portal before you submit.${
            "sharedWithUsers" in saved && saved.sharedWithUsers
              ? " Shared with all AutoGrant users."
              : ""
          }`,
        );
        setText("");
      }
      onImported?.();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not save those questions. Check the copy and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={dark ? "space-y-2 text-teal-100" : "space-y-2 text-foreground"}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={
          dark
            ? "min-h-11 rounded-lg border border-teal-700 px-2.5 text-xs font-semibold text-teal-50 hover:border-amber-300 sm:min-h-0"
            : "min-h-11 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:border-primary/60 sm:min-h-0"
        }
      >
        {open ? "Hide portal reader" : "Read a sign-in portal page"}
      </button>
      {open && (
        <div
          className={
            dark
              ? "space-y-3 rounded-lg border border-teal-800 bg-[#0b3d3a]/70 p-3 text-xs"
              : "space-y-3 rounded-lg border border-border bg-muted/30 p-3 text-xs"
          }
        >
          <div className="space-y-2">
            <p className="font-semibold">Let AutoGrant sign in and read the form</p>
            <p className={hintClass}>
              Save your own portal login once. AutoGrant signs in, reads the form, and leaves.
            </p>
            <p className={hintClass}>
              AutoGrant stops for a CAPTCHA or a code. Finish that step yourself, then use the page
              reader below.
            </p>
            {loginsLoaded && !browserReady && (
              <p role="status" className={dark ? "text-amber-300" : "text-amber-800"}>
                Browser reading is not switched on yet. Add the browser token in the site secrets.
              </p>
            )}
            {isOwner && (
              <div
                className={
                  dark
                    ? "space-y-1 rounded-lg border border-amber-300/50 bg-amber-300/10 p-2"
                    : "space-y-1 rounded-lg border border-primary/30 bg-primary/5 p-2"
                }
              >
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={shareWithUsers}
                    onChange={(event) => setShareWithUsers(event.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0"
                  />
                  <span>Share these questions with all AutoGrant users</span>
                </label>
                <p className={hintClass}>
                  Owner mode shares only the form questions and scoring items. Your login, account
                  details and answers stay private.
                </p>
              </div>
            )}
          </div>

          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={authorized}
              onChange={(event) => setAuthorized(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0"
            />
            <span>I own this portal account and may use automated access.</span>
          </label>

          {logins.length > 0 && (
            <div className="space-y-2">
              <p className="font-semibold">Saved logins</p>
              <ul className="space-y-2">
                {logins.map((login) => (
                  <li
                    key={login.id}
                    className={
                      dark
                        ? "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-700 bg-[#0b3d3a]/60 p-2"
                        : "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-2"
                    }
                  >
                    <span className="min-w-0 break-words">
                      <span className="block font-semibold">{login.hostLabel}</span>
                      <span className={hintClass}>{login.usernameHint}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(autoBusy) || !authorized || !browserReady}
                        onClick={() => void readWithSavedLogin(login.id)}
                        className="min-h-11 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40 sm:min-h-0"
                      >
                        {autoBusy === login.id ? "Reading…" : "Read now"}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(autoBusy)}
                        onClick={() => void removeLogin(login.id)}
                        className={
                          dark
                            ? "min-h-11 rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-50 hover:border-amber-300 disabled:opacity-40 sm:min-h-0"
                            : "min-h-11 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:border-primary/60 disabled:opacity-40 sm:min-h-0"
                        }
                      >
                        {autoBusy === `remove:${login.id}` ? "Removing…" : "Remove"}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <label className={labelClass}>
              <span className="font-semibold">Sign-in page link</span>
              <input
                type="url"
                inputMode="url"
                autoComplete="off"
                value={loginUrl}
                onChange={(event) => setLoginUrl(event.target.value)}
                placeholder="https://..."
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className="font-semibold">Application form link (optional)</span>
              <input
                type="url"
                inputMode="url"
                autoComplete="off"
                value={applicationUrl}
                onChange={(event) => setApplicationUrl(event.target.value)}
                placeholder="https://..."
                className={inputClass}
              />
              <span className={hintClass}>Paste the page that holds the questions.</span>
            </label>
            <label className={labelClass}>
              <span className="font-semibold">Email or username</span>
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span className="font-semibold">Portal password</span>
              <input
                type="password"
                autoComplete="off"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={inputClass}
              />
            </label>
          </div>
          <p className={hintClass}>
            AutoGrant encrypts the password on our server. It never shows the password again.
          </p>
          <button
            type="button"
            disabled={Boolean(autoBusy) || !authorized}
            onClick={() => void saveLogin()}
            className={
              dark
                ? "min-h-11 rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-50 hover:border-amber-300 disabled:opacity-40 sm:min-h-0"
                : "min-h-11 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:border-primary/60 disabled:opacity-40 sm:min-h-0"
            }
          >
            {autoBusy === "save" ? "Saving…" : "Save login"}
          </button>
          {autoError && (
            <p role="alert" className={dark ? "text-amber-300" : "text-destructive"}>
              {autoError}
            </p>
          )}
          {autoResult && (
            <p role="status" className={dark ? "text-teal-100" : "font-medium text-foreground"}>
              {autoResult}
            </p>
          )}

          <details
            className={
              dark
                ? "rounded-lg border border-teal-800 bg-[#0b3d3a]/40 p-2"
                : "rounded-lg border border-border bg-background/60 p-2"
            }
          >
            <summary className="min-h-11 cursor-pointer py-2 font-semibold sm:min-h-0">
              Or copy the page yourself
            </summary>
            <div className="space-y-2 pt-2">
              <p className={dark ? "text-teal-200/80" : "text-muted-foreground"}>
                Sign in to the funder portal yourself, then open the form. The reader copies only the
                page you click.
              </p>
              <p className={dark ? "text-teal-200/80" : "text-muted-foreground"}>
                It never sees your password or cookies. Nothing leaves your browser until you paste the
                copy here.
              </p>
              <button
                type="button"
                onClick={() => void copyReader()}
                className={
                  dark
                    ? "min-h-11 rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-50 hover:border-amber-300 sm:min-h-0"
                    : "min-h-11 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:border-primary/60 sm:min-h-0"
                }
              >
                {readerCopied ? "Reader copied" : "Copy browser reader"}
              </button>
              <ol
                className={
                  dark
                    ? "list-decimal space-y-0.5 pl-4 text-teal-200/80"
                    : "list-decimal space-y-0.5 pl-4 text-muted-foreground"
                }
              >
                <li>Copy the reader.</li>
                <li>Add a bookmark and paste the reader as its address.</li>
                <li>Sign in to the portal and open the application form.</li>
                <li>Click the bookmark. It copies the page.</li>
                <li>Paste the copy in the box below.</li>
              </ol>
              <label className="block space-y-1">
                <span className="font-semibold">Questions or page copy</span>
                <textarea
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setReaderCopied(false);
                  }}
                  rows={6}
                  maxLength={80_000}
                  placeholder={
                    "1. Describe your business. (500 characters)\n2. How will you use the grant? (250 words)"
                  }
                  className="w-full rounded-lg border border-border bg-background p-3 text-base text-foreground sm:text-sm"
                />
                <span className={dark ? "block text-teal-200/70" : "block text-muted-foreground"}>
                  Paste portal questions one per line. Or paste a page copy from the reader.
                </span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={dark ? "text-teal-200/70" : "text-muted-foreground"}>
                  {text.length.toLocaleString("en-US")} characters
                </span>
                <button
                  type="button"
                  disabled={busy || text.trim().length < 10}
                  onClick={() => void submit()}
                  className="min-h-11 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40 sm:min-h-0"
                >
                  {busy ? "Saving…" : "Add these questions"}
                </button>
              </div>
              {error && (
                <p role="alert" className={dark ? "text-amber-300" : "text-destructive"}>
                  {error}
                </p>
              )}
              {result && (
                <p role="status" className={dark ? "text-teal-100" : "font-medium text-foreground"}>
                  {result}
                </p>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
