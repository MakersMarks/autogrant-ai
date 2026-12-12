interface VaultDeleteDialogProps {
  fileName: string;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function VaultDeleteDialog({
  fileName,
  deleting,
  onCancel,
  onConfirm,
}: VaultDeleteDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#062e2f]/80 p-4"
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !deleting) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-vault-title"
        aria-describedby="delete-vault-description"
        className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl"
      >
        <h2 id="delete-vault-title" className="text-lg font-bold">
          Delete this Vault file?
        </h2>
        <p id="delete-vault-description" className="mt-2 break-words text-sm text-teal-200/60">
          <span className="font-semibold text-slate-900">{fileName}</span> will be permanently
          removed from your Vault. This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={deleting}
            className="rounded border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Keep file
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete permanently"}
          </button>
        </div>
      </div>
    </div>
  );
}
