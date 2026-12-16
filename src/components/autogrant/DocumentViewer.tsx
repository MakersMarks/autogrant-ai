import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { updateVaultFileMetadata } from "@/lib/vault-update.functions";
import { updateVaultTextDocument } from "@/lib/vault";
import type { VaultDocument } from "@/lib/vault";
import {
  VAULT_USER_CATEGORIES,
  resolveVaultCategory,
  vaultCategoryForSlotKey,
  vaultCategoryLabel,
  vaultDocumentOrigin,
  vaultFileTypeLabel,
  vaultOriginLabel,
} from "@/lib/grants";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export type ViewerDoc = VaultDocument;

export type VaultDocumentSavedUpdate = {
  size?: number;
  storagePath?: string;
  name?: string;
  slotKey?: string;
  categoryTag?: VaultDocument["categoryTag"] | null;
};

/** Opens any Vault file inside the app: text, PDF, or photo. */
export function DocumentViewer({
  doc,
  slotOptions = [],
  onClose,
  onSaved,
}: {
  doc: ViewerDoc | null;
  slotOptions?: readonly { key: string; name: string }[];
  onClose: () => void;
  onSaved?: (id: string, update: VaultDocumentSavedUpdate) => void;
}) {
  const updateMetadata = useServerFn(updateVaultFileMetadata);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [metaEditing, setMetaEditing] = useState(false);
  const [metaName, setMetaName] = useState("");
  const [metaSlot, setMetaSlot] = useState("");
  const [metaCategory, setMetaCategory] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState("");
  const [metaNotice, setMetaNotice] = useState("");

  const isGeneratedDocument = doc ? vaultDocumentOrigin(doc.slotKey ?? "") !== "upload" : false;
  const metaDerivedCategory = vaultCategoryForSlotKey(metaSlot);
  const metaCategoryLocked = isGeneratedDocument || !!metaDerivedCategory;
  const metaSlotOptions = useMemo(() => {
    const options = [...slotOptions];
    if (metaSlot && !options.some((slot) => slot.key === metaSlot)) {
      options.unshift({ key: metaSlot, name: vaultFileTypeLabel(metaSlot) });
    }
    if (!options.some((slot) => slot.key === "other")) {
      options.push({ key: "other", name: "Other business or grant document" });
    }
    return options;
  }, [slotOptions, metaSlot]);

  useEffect(() => {
    setWarning("");
  }, [doc?.id]);

  useEffect(() => {
    if (!doc) return;
    const generated = vaultDocumentOrigin(doc.slotKey ?? "") !== "upload";
    const slotKey = doc.slotKey ?? "";
    setMetaName(doc.name);
    setMetaSlot(
      generated || (!slotKey.startsWith("chat-upload-") && !slotKey.startsWith("custom-"))
        ? slotKey || "other"
        : "other",
    );
    setMetaCategory(resolveVaultCategory(slotKey, doc.categoryTag) ?? "");
    setMetaEditing(false);
    setMetaError("");
    setMetaNotice("");
  }, [doc?.id]);

  useEffect(() => {
    if (!doc?.storagePath) return;
    const storagePath = doc.storagePath;
    const docType = doc.type;
    let objectUrl = "";
    let active = true;
    setUrl("");
    setText("");
    setDraft("");
    setError("");
    setEditing(false);
    setLoading(true);
    void (async () => {
      try {
        const { data, error: downloadError } = await supabase.storage
          .from("vault")
          .download(storagePath);
        if (downloadError || !data)
          throw new Error(downloadError?.message ?? "No file was returned.");
        if (docType.startsWith("text/")) {
          const contents = await data.text();
          if (active) {
            setText(contents);
            setDraft(contents);
          }
          return;
        }
        if (docType.includes("wordprocessingml")) {
          const { unzipSync, strFromU8 } = await import("fflate");
          const xml = unzipSync(new Uint8Array(await data.arrayBuffer()), {
            filter: (f) => f.name === "word/document.xml",
          })["word/document.xml"];
          const contents = xml
            ? strFromU8(xml)
                .replace(/<\/w:p>/g, "\n")
                .replace(/<[^>]*>/g, "")
                .replace(/&amp;/g, "&")
                .replace(/&lt;/g, "<")
                .replace(/&gt;/g, ">")
            : "No readable text found.";
          if (active) {
            setText(contents);
            setDraft(contents);
          }
          return;
        }
        objectUrl = URL.createObjectURL(data);
        if (active) setUrl(objectUrl);
      } catch (cause) {
        if (active)
          setError(
            cause instanceof Error
              ? `This document could not be opened: ${cause.message}`
              : "This document could not be opened.",
          );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc?.storagePath, doc?.type]);

  const saveText = async () => {
    if (!doc || saving) return;
    setSaving(true);
    setError("");
    try {
      const update = await updateVaultTextDocument(doc, draft);
      setText(draft);
      setEditing(false);
      setWarning(update.cleanupWarning ?? "");
      onSaved?.(doc.id, update);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The edited document could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const cancelMeta = () => {
    if (doc) {
      const generated = vaultDocumentOrigin(doc.slotKey ?? "") !== "upload";
      const slotKey = doc.slotKey ?? "";
      setMetaName(doc.name);
      setMetaSlot(
        generated || (!slotKey.startsWith("chat-upload-") && !slotKey.startsWith("custom-"))
          ? slotKey || "other"
          : "other",
      );
      setMetaCategory(resolveVaultCategory(slotKey, doc.categoryTag) ?? "");
    }
    setMetaEditing(false);
    setMetaError("");
  };

  const saveMetadata = async () => {
    if (!doc || savingMeta) return;
    const name = metaName.trim();
    if (!name) {
      setMetaError("Enter a file name before saving.");
      return;
    }
    setSavingMeta(true);
    setMetaError("");
    setMetaNotice("");
    try {
      const update = await updateMetadata({
        data: {
          documentId: doc.id,
          fileName: name,
          ...(isGeneratedDocument ? {} : { slotKey: metaSlot }),
          categoryTag: metaCategory || null,
        },
      });
      setMetaName(update.name);
      setMetaSlot(update.slotKey);
      setMetaCategory(update.categoryTag ?? "");
      setMetaEditing(false);
      setMetaNotice("Saved the file name and labels.");
      onSaved?.(doc.id, {
        name: update.name,
        slotKey: update.slotKey,
        categoryTag: update.categoryTag ?? null,
      });
    } catch (cause) {
      setMetaError(
        cause instanceof Error ? cause.message : "The file labels could not be saved.",
      );
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <Sheet
      open={!!doc}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="break-words pr-6">{doc?.name}</SheetTitle>
        </SheetHeader>
        <div className="mt-4">
          {doc && (
            <div className="mb-4 rounded-lg border border-border p-3 text-xs">
              {!metaEditing ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{vaultFileTypeLabel(doc.slotKey ?? "")}</span>
                  <span>·</span>
                  <span>
                    {vaultCategoryLabel(resolveVaultCategory(doc.slotKey ?? "", doc.categoryTag))}
                  </span>
                  <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {vaultOriginLabel(vaultDocumentOrigin(doc.slotKey ?? ""))}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMetaEditing(true)}
                    className="ml-auto rounded border border-border px-2 py-1 text-[11px]"
                  >
                    Rename or re-tag
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block">
                    File name
                    <input
                      aria-label="Vault file name"
                      value={metaName}
                      onChange={(event) => setMetaName(event.target.value)}
                      maxLength={255}
                      className="mt-1 w-full rounded border border-border bg-background px-2 py-1.5 text-sm"
                    />
                  </label>
                  {!isGeneratedDocument ? (
                    <label className="block">
                      File type
                      <select
                        aria-label="Vault file type"
                        value={metaSlot}
                        onChange={(event) => {
                          const next = event.target.value;
                          setMetaSlot(next);
                          const derived = vaultCategoryForSlotKey(next);
                          if (derived) setMetaCategory(derived);
                        }}
                        className="mt-1 w-full rounded border border-border bg-background px-2 py-1.5 text-sm"
                      >
                        {metaSlotOptions.map((slot) => (
                          <option key={slot.key} value={slot.key}>
                            {slot.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p>
                      File type:{" "}
                      <span className="font-medium">{vaultFileTypeLabel(doc.slotKey ?? "")}</span>
                    </p>
                  )}
                  {metaCategoryLocked ? (
                    <p>
                      Category:{" "}
                      <span className="font-medium">
                        {vaultCategoryLabel(metaDerivedCategory ?? metaCategory)}
                      </span>
                    </p>
                  ) : (
                    <label className="block">
                      Category
                      <select
                        aria-label="Vault category"
                        value={metaCategory}
                        onChange={(event) => setMetaCategory(event.target.value)}
                        className="mt-1 w-full rounded border border-border bg-background px-2 py-1.5 text-sm"
                      >
                        <option value="">No category</option>
                        {VAULT_USER_CATEGORIES.map((category) => (
                          <option key={category} value={category}>
                            {vaultCategoryLabel(category)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {metaCategoryLocked && (
                    <p className="text-muted-foreground">                    The type sets the group.</p>
                  )}
                  {metaError && (
                    <p role="alert" className="text-destructive">
                      {metaError}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={cancelMeta}
                      disabled={savingMeta}
                      className="rounded border border-border px-3 py-1.5 text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveMetadata()}
                      disabled={savingMeta || !metaName.trim()}
                      className="rounded bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {savingMeta ? "Saving…" : "Save labels"}
                    </button>
                  </div>
                </div>
              )}
              {metaNotice && (
                <p role="status" className="mt-2 text-teal-700">
                  {metaNotice}
                </p>
              )}
            </div>
          )}
          {loading && <p className="text-sm text-muted-foreground">Opening document…</p>}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {warning && (
            <p role="status" className="text-sm text-amber-700">
              {warning}
            </p>
          )}
          {text && doc?.type.startsWith("text/") && (
            <div className="space-y-2">
              {editing ? (
                <textarea
                  aria-label="Edit Vault document"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  className="min-h-[55vh] w-full rounded-md border border-border bg-background p-3 text-sm leading-relaxed"
                />
              ) : (
                <div className="whitespace-pre-wrap text-sm leading-relaxed">{text}</div>
              )}
              <div className="flex gap-2">
                {!editing ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(text);
                      setEditing(true);
                    }}
                    className="rounded border border-border px-3 py-1.5 text-xs"
                  >
                    Edit text
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(text);
                        setEditing(false);
                      }}
                      disabled={saving}
                      className="rounded border border-border px-3 py-1.5 text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveText()}
                      disabled={saving}
                      className="rounded bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {saving ? "Saving…" : "Save changes"}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {url && doc?.type.startsWith("image/") && (
            <img src={url} alt={doc.name} className="w-full rounded-lg border border-border" />
          )}
          {url && doc?.type === "application/pdf" && (
            <iframe
              src={url}
              title={doc.name}
              className="w-full h-[80vh] rounded-lg border border-border"
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
