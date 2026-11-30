import { AuthScreen } from "./autogrant/AuthScreen";

export function AuthModal({
  onClose,
  recovery = false,
}: {
  onClose?: () => void;
  recovery?: boolean;
}) {
  return (
    // Sits above the onboarding wizard (z-60): a recovery link for a brand-new
    // account opens this modal while the wizard is also eligible to render.
    <div className="fixed inset-0 z-[70] bg-background/80 backdrop-blur-sm overflow-y-auto">
      {onClose && (
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-10 text-xs px-3 py-1.5 rounded bg-card border border-border"
        >
          Close
        </button>
      )}
      <AuthScreen initialRecovery={recovery} onRecovered={onClose} />
    </div>
  );
}
