import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { startGoogleSignIn } from "@/lib/auth/google-signin";
import { startAppleSignIn } from "@/lib/auth/apple-signin";
import { isLovablePreviewHost } from "@/lib/auth/lovable-host";
import {
  getProviderAvailability,
  type ProviderAvailability,
} from "@/lib/auth/provider-availability";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { isNativeApp } from "@/lib/native/platform";
import { returnAfterPasswordSignIn, safeSameOriginNextPath } from "@/lib/start-draft-handoff";

const GOOGLE_G = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

/**
 * Sign in or create an account.
 *
 * It follows the landing page: a deep teal band, then a white page with one
 * white card. The page used the dark app tokens and looked like a different
 * product.
 */
export function AuthScreen({
  initialRecovery = false,
  initialError = "",
  onRecovered,
  nextPath = "/",
}: {
  initialRecovery?: boolean;
  initialError?: string;
  onRecovered?: (() => void) | undefined;
  /** Canonical same-origin return path, validated here before any redirect. */
  nextPath?: string;
} = {}) {
  const returnPath =
    typeof window === "undefined" ? "/" : safeSameOriginNextPath(nextPath, window.location.origin);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<"google" | "apple" | null>(null);
  // Google and Apple OAuth return to a browser callback URL, which is not wired
  // in the native shell yet. Email and password work in the app today.
  const nativeApp = isNativeApp();

  // Only offer providers this Supabase project actually has enabled: a disabled
  // provider is a dead-end button, and starting its OAuth flow lands the window
  // on Supabase's raw JSON error page. "unknown" keeps the button, because an
  // unreachable settings endpoint must not be presented to users as "disabled".
  const [availability, setAvailability] = useState<{
    google: ProviderAvailability;
    apple: ProviderAvailability;
  } | null>(null);

  useEffect(() => {
    if (nativeApp) return;
    let active = true;
    void Promise.all([getProviderAvailability("google"), getProviderAvailability("apple")]).then(
      ([google, apple]) => {
        if (active) setAvailability({ google, apple });
      },
    );
    return () => {
      active = false;
    };
  }, [nativeApp]);

  // Hidden while the answer is in flight, so the buttons never land and then
  // vanish: a provider that resolves as enabled appears once, in place.
  // The native shell keeps them hidden until OAuth deep links are configured.
  const showGoogle = !nativeApp && availability !== null && availability.google !== "disabled";
  const showApple = !nativeApp && availability !== null && availability.apple !== "disabled";
  const showSocial = showGoogle || showApple;

  const social = async (provider: "google" | "apple") => {
    setError("");
    setInfo("");

    // Both providers go through the Supabase project itself. Only the button in
    // flight is disabled, so the email form stays usable.
    setPendingProvider(provider);
    const outcome =
      provider === "google"
        ? await startGoogleSignIn(new URL(returnPath, window.location.origin).href)
        : await startAppleSignIn(new URL(returnPath, window.location.origin).href);
    setPendingProvider(null);

    const label = provider === "google" ? "Google" : "Apple";
    if (outcome === "disabled") {
      setError(`${label} sign-in is not available just now. Use email and password.`);
    } else if (outcome === "unreachable") {
      setError("Couldn't reach the sign-in service — try again.");
    } else if (outcome === "error") {
      setError(
        isLovablePreviewHost(window.location.hostname)
          ? `${label} sign-in could not finish in this preview. Open the published app in a new tab, or log in with your email here.`
          : `${label} sign-in failed. Try again, or log in with your email.`,
      );
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(cleanEmail))
      return setError("Enter a valid email address, such as you@business.com.");
    if (mode === "signup" && name.trim().length < 2)
      return setError("Enter your first and last name.");
    if (mode === "signup" && password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: new URL(returnPath, window.location.origin).href,
            // The owner's signup list reads this name; nothing else uses it.
            data: { full_name: name.trim() },
          },
        });
        if (error) {
          setError(
            /already registered/i.test(error.message)
              ? "That email already has an account. Use Log In instead."
              : error.message,
          );
        } else {
          trackLovableEvent("sign_up_completed");
          if (!data.session) setInfo("Check your email to confirm your account, then log in.");
          else returnAfterPasswordSignIn(returnPath);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) setError(error.message);
        else returnAfterPasswordSignIn(returnPath);
      }
    } catch {
      setError("Couldn't reach the sign-in service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async () => {
    setError("");
    setInfo("");
    if (!email.trim()) {
      setError("Enter your email address first.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL(returnPath, window.location.origin).href,
      });
      if (error) {
        setError(
          /rate limit|too many/i.test(error.message)
            ? "Too many emails have been sent recently. Try again later, or log in with your password."
            : /not authorized/i.test(error.message)
              ? "We couldn't send a reset email to that address. Log in with your password instead."
              : error.message,
        );
      } else {
        setInfo("If that address has an account, a reset link is on its way. Check spam too.");
      }
    } catch {
      setError("Couldn't reach the sign-in service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) setError(error.message);
      else {
        setInfo("Password updated. You are signed in.");
        onRecovered?.();
      }
    } catch {
      setError("Couldn't reach the sign-in service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const input =
    "w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none";
  const label = "block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600 mb-1";
  const primary =
    "w-full py-3.5 rounded-xl bg-amber-300 text-slate-900 font-bold text-sm hover:bg-amber-200 disabled:opacity-50";
  const errorBox =
    "p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-semibold";
  const infoBox =
    "p-3 bg-teal-50 border border-teal-200 text-teal-800 text-xs rounded-lg font-semibold";

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <div className="bg-[#062e2f] px-5 py-6 text-white sm:py-8">
        <div className="mx-auto flex max-w-md flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-300 font-display text-lg font-bold text-slate-900">
              A»
            </span>
            <span className="font-display text-xl font-bold">
              AUTOGRANT<span className="text-amber-300">.AI</span>
            </span>
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold">
              {initialRecovery ? "Set a new password" : "Sign in to your workspace"}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-teal-50/75">
              Your profile, Vault and drafts stay yours.
            </p>
          </div>
        </div>
      </div>

      <div className="px-4 py-6 sm:py-8">
        <div className="mx-auto w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          {initialRecovery ? (
            <form onSubmit={submitRecovery} className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                You opened a recovery link. Choose a new password to finish signing in.
              </p>
              {error && <div className={errorBox}>{error}</div>}
              {info && <div className={infoBox}>{info}</div>}
              <label className="block">
                <span className={label}>New password</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={input}
                />
              </label>
              <label className="block">
                <span className={label}>Confirm new password</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className={input}
                />
              </label>
              <button disabled={busy} type="submit" className={primary}>
                {busy ? "Please wait…" : "Set password"}
              </button>
            </form>
          ) : (
            <>
              {error && <div className={errorBox}>{error}</div>}
              {info && <div className={infoBox}>{info}</div>}
              {showSocial && (
                <>
                  <div className="space-y-2.5">
                    {showGoogle && (
                      <button
                        type="button"
                        disabled={pendingProvider === "google"}
                        onClick={() => social("google")}
                        style={{
                          background: "#131314",
                          color: "#E3E3E3",
                          border: "1px solid #8E918F",
                        }}
                        className="flex h-11 w-full items-center justify-center gap-[10px] rounded-xl px-3 text-sm font-medium"
                      >
                        {GOOGLE_G}
                        <span>Continue with Google</span>
                      </button>
                    )}
                    {showApple && (
                      <button
                        type="button"
                        disabled={pendingProvider === "apple"}
                        onClick={() => social("apple")}
                        className="flex h-11 w-full items-center justify-center rounded-xl border border-slate-300 bg-white text-[17px] font-medium text-slate-900"
                      >
                        Continue with Apple
                      </button>
                    )}
                  </div>
                  <div className="flex items-center">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="px-3 text-[11px] font-semibold uppercase text-slate-500">
                      Or email
                    </span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>
                </>
              )}
              <form onSubmit={submit} className="space-y-4">
                {mode === "signup" && (
                  <label className="block">
                    <span className={label}>Your name</span>
                    <input
                      type="text"
                      required
                      minLength={2}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Jordan Lee"
                      className={input}
                    />
                  </label>
                )}
                <label className="block">
                  <span className={label}>Email address</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="founder@company.com"
                    className={input}
                  />
                </label>
                <label className="block">
                  <span className={label}>Password</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={input}
                  />
                </label>
                {mode === "signup" && (
                  <label className="block">
                    <span className={label}>Confirm password</span>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      className={input}
                    />
                  </label>
                )}
                <button disabled={busy} type="submit" className={primary}>
                  {busy ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
                </button>
              </form>
              {mode === "signup" && (
                <p className="text-center text-[11px] leading-relaxed text-slate-500">
                  By creating an account, you agree to the{" "}
                  <a href="/terms" className="font-semibold text-teal-800 underline">
                    Terms of use
                  </a>{" "}
                  and the{" "}
                  <a href="/privacy" className="font-semibold text-teal-800 underline">
                    Privacy page
                  </a>
                  .
                </p>
              )}
              <div className="space-y-2 text-center">
                <button
                  onClick={() => {
                    setMode(mode === "login" ? "signup" : "login");
                    setError("");
                    setInfo("");
                  }}
                  className="text-xs font-semibold text-teal-800 hover:underline"
                >
                  {mode === "login"
                    ? "Need an account? Sign up"
                    : "Already have an account? Log in"}
                </button>
                {mode === "login" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendReset()}
                    className="block w-full text-xs text-slate-500 hover:underline disabled:opacity-50"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
