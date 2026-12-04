import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { startGoogleSignIn } from "@/lib/auth/google-signin";
import { startAppleSignIn } from "@/lib/auth/apple-signin";
import { isLovablePreviewHost } from "@/lib/auth/lovable-host";
import {
  getProviderAvailability,
  type ProviderAvailability,
} from "@/lib/auth/provider-availability";
import { Logo } from "./Logo";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";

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

export function AuthScreen({
  initialRecovery = false,
  initialError = "",
  onRecovered,
  nextPath = "/",
}: {
  initialRecovery?: boolean;
  initialError?: string;
  onRecovered?: (() => void) | undefined;
  /** Canonical same-origin return path validated by the login route. */
  nextPath?: string;
} = {}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<"google" | "apple" | null>(null);

  // Only offer providers this Supabase project actually has enabled: a disabled
  // provider is a dead-end button, and starting its OAuth flow lands the window
  // on Supabase's raw JSON error page. "unknown" keeps the button, because an
  // unreachable settings endpoint must not be presented to users as "disabled".
  const [availability, setAvailability] = useState<{
    google: ProviderAvailability;
    apple: ProviderAvailability;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([getProviderAvailability("google"), getProviderAvailability("apple")]).then(
      ([google, apple]) => {
        if (active) setAvailability({ google, apple });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // Hidden while the answer is in flight, so the buttons never land and then
  // vanish: a provider that resolves as enabled appears once, in place.
  const showGoogle = availability !== null && availability.google !== "disabled";
  const showApple = availability !== null && availability.apple !== "disabled";
  const showSocial = showGoogle || showApple;

  const social = async (provider: "google" | "apple") => {
    setError("");
    setInfo("");

    // Both providers go through the Supabase project itself. Only the button in
    // flight is disabled, so the email form stays usable.
    setPendingProvider(provider);
    const outcome =
      provider === "google"
        ? await startGoogleSignIn(new URL(nextPath, window.location.origin).href)
        : await startAppleSignIn(new URL(nextPath, window.location.origin).href);
    setPendingProvider(null);

    const label = provider === "google" ? "Google" : "Apple";
    if (outcome === "disabled") {
      setError(`${label} sign-in is not enabled for this Supabase project yet.`);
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
    if (mode === "signup" && password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: new URL(nextPath, window.location.origin).href },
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
          else if (nextPath !== "/") window.location.assign(nextPath);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) setError(error.message);
        else if (nextPath !== "/") window.location.assign(nextPath);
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
        redirectTo: new URL(nextPath, window.location.origin).href,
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
    "w-full bg-background border border-border rounded-lg p-3 text-sm focus:outline-none focus:border-primary";
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <div className="bg-card border border-border p-8 rounded-2xl max-w-md w-full space-y-6 shadow-2xl">
        <div className="text-center flex flex-col items-center gap-2">
          <Logo />
          <p className="text-xs text-muted-foreground">Autonomous Grant Web Platform</p>
        </div>
        {initialRecovery ? (
          <form onSubmit={submitRecovery} className="space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold">Set a new password</p>
              <p className="text-xs text-muted-foreground">
                You opened a recovery link. Choose a new password to finish signing in.
              </p>
            </div>
            {error && (
              <div className="p-3 bg-destructive/10 border border-destructive/30 text-destructive text-xs rounded-lg font-semibold">
                {error}
              </div>
            )}
            {info && (
              <div className="p-3 bg-success/10 border border-success/30 text-success text-xs rounded-lg font-semibold">
                {info}
              </div>
            )}
            <label className="block">
              <span className="block text-xs text-muted-foreground mb-1 font-semibold uppercase">
                New Password
              </span>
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
              <span className="block text-xs text-muted-foreground mb-1 font-semibold uppercase">
                Confirm New Password
              </span>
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
            <button
              disabled={busy}
              type="submit"
              className="w-full py-3.5 bg-primary text-primary-foreground font-bold text-xs uppercase tracking-wider rounded-xl hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Please wait…" : "Set Password"}
            </button>
          </form>
        ) : (
          <>
            {error && (
              <div className="p-3 bg-destructive/10 border border-destructive/30 text-destructive text-xs rounded-lg font-semibold">
                {error}
              </div>
            )}
            {info && (
              <div className="p-3 bg-success/10 border border-success/30 text-success text-xs rounded-lg font-semibold">
                {info}
              </div>
            )}
            {showSocial && (
              <>
                <div className="space-y-3">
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
                      className="w-full h-11 px-3 rounded-xl flex items-center justify-center gap-[10px] text-sm font-medium"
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
                      style={{ background: "#FFFFFF", color: "#000000" }}
                      className="w-full h-11 rounded-xl flex items-center justify-center text-[17px] font-medium"
                    >
                      Continue with Apple
                    </button>
                  )}
                </div>
                <div className="flex items-center">
                  <div className="flex-grow border-t border-border" />
                  <span className="px-3 text-xs text-muted-foreground uppercase">Or email</span>
                  <div className="flex-grow border-t border-border" />
                </div>
              </>
            )}
            <form onSubmit={submit} className="space-y-4">
              <label className="block">
                <span className="block text-xs text-muted-foreground mb-1 font-semibold uppercase">
                  Email Address
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@company.com"
                  className={input}
                />
              </label>
              <label className="block">
                <span className="block text-xs text-muted-foreground mb-1 font-semibold uppercase">
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={input}
                />
              </label>
              {mode === "signup" && (
                <label className="block">
                  <span className="block text-xs text-muted-foreground mb-1 font-semibold uppercase">
                    Confirm Password
                  </span>
                  <input
                    type="password"
                    required
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    className={input}
                  />
                </label>
              )}
              <button
                disabled={busy}
                type="submit"
                className="w-full py-3.5 bg-primary text-primary-foreground font-bold text-xs uppercase tracking-wider rounded-xl hover:opacity-90 disabled:opacity-50"
              >
                {busy ? "Please wait…" : mode === "login" ? "Log In" : "Create Account"}
              </button>
            </form>
            <div className="text-center space-y-2">
              <button
                onClick={() => {
                  setMode(mode === "login" ? "signup" : "login");
                  setError("");
                  setInfo("");
                }}
                className="text-xs text-primary hover:underline"
              >
                {mode === "login" ? "Need an account? Sign Up" : "Already have an account? Log In"}
              </button>
              {mode === "login" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendReset()}
                  className="block w-full text-xs text-muted-foreground hover:underline disabled:opacity-50"
                >
                  Forgot password?
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
