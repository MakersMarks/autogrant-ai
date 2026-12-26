import { useEffect, useRef } from "react";

import { useDialogFocus } from "@/hooks/useDialogFocus";
import { trackEvent } from "@/lib/analytics/tracker";
import { AuthScreen } from "./autogrant/AuthScreen";

export function AuthModal({
  onClose,
  recovery = false,
  initialError = "",
  initialMode = "login",
  nextPath = "/",
}: {
  onClose: () => void;
  recovery?: boolean;
  initialError?: string;
  initialMode?: "login" | "signup";
  /** Same-origin path to return to after sign-in, such as a Start Draft link. */
  nextPath?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(containerRef, true, onClose);
  useEffect(() => {
    trackEvent("auth_modal_opened", { properties: { mode: initialMode } });
  }, [initialMode]);

  return (
    // Sits above the onboarding wizard (z-60): a recovery link for a brand-new
    // account opens this modal while the wizard is also eligible to render.
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Sign in or create an account"
      tabIndex={-1}
      className="fixed inset-0 z-[70] overflow-y-auto bg-slate-900/40 backdrop-blur-sm"
    >
      <button
        onClick={onClose}
        className="absolute right-4 top-4 z-10 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
      >
        Close
      </button>
      <AuthScreen
        initialRecovery={recovery}
        initialError={initialError}
        initialMode={initialMode}
        onRecovered={onClose}
        nextPath={nextPath}
      />
    </div>
  );
}
