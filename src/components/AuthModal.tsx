import { useRef } from "react";

import { useDialogFocus } from "@/hooks/useDialogFocus";
import { AuthScreen } from "./autogrant/AuthScreen";

export function AuthModal({
  onClose,
  recovery = false,
  initialError = "",
}: {
  onClose: () => void;
  recovery?: boolean;
  initialError?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(containerRef, true, onClose);

  return (
    // Sits above the onboarding wizard (z-60): a recovery link for a brand-new
    // account opens this modal while the wizard is also eligible to render.
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Sign in or create an account"
      tabIndex={-1}
      className="fixed inset-0 z-[70] bg-background/80 backdrop-blur-sm overflow-y-auto"
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 z-10 text-xs px-3 py-1.5 rounded bg-card border border-border"
      >
        Close
      </button>
      <AuthScreen initialRecovery={recovery} initialError={initialError} onRecovered={onClose} />
    </div>
  );
}
