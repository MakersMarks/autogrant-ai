/**
 * The founder's own reasons for marking a draft ready while a checklist warning
 * stands. A warning is not a fact check — the criterion may not map to any
 * section — so the founder can confirm past it and say why. Stored in this
 * browser, per application, so no note is sent to a funder or a model.
 */

const KEY = "autogrant:checklist-notes";
const MAX_NOTE = 300;

function readAll(): Record<string, Record<string, string>> {
  if (typeof localStorage === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, Record<string, string>> = {};
    for (const [applicationId, notes] of Object.entries(parsed as Record<string, unknown>)) {
      if (!notes || typeof notes !== "object" || Array.isArray(notes)) continue;
      const clean: Record<string, string> = {};
      for (const [noteKey, note] of Object.entries(notes as Record<string, unknown>)) {
        if (typeof note !== "string") continue;
        const value = note.trim().slice(0, MAX_NOTE);
        if (value) clean[noteKey.slice(0, 320)] = value;
      }
      if (Object.keys(clean).length) result[applicationId] = clean;
    }
    return result;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Record<string, string>>) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // The draft still works without the saved note.
  }
}

export function loadChecklistNotes(applicationId: string): Record<string, string> {
  return readAll()[applicationId] ?? {};
}

export function saveChecklistNote(applicationId: string, noteKey: string, note: string) {
  const value = note.trim().slice(0, MAX_NOTE);
  if (!value) return;
  const all = readAll();
  all[applicationId] = { ...(all[applicationId] ?? {}), [noteKey.slice(0, 320)]: value };
  writeAll(all);
}

export function clearChecklistNote(applicationId: string, noteKey: string) {
  const all = readAll();
  const notes = all[applicationId];
  if (!notes || !(noteKey in notes)) return;
  delete notes[noteKey];
  if (Object.keys(notes).length) all[applicationId] = notes;
  else delete all[applicationId];
  writeAll(all);
}
