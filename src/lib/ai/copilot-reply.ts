/**
 * A model can add a stray brace or an unescaped character around an otherwise
 * readable reply. Keep the founder-facing text and never show raw JSON in a
 * chat bubble.
 */
export function salvageCopilotReply(raw: string): string | null {
  const marker = /"reply"\s*:\s*"/u.exec(raw);
  if (!marker) return null;
  const rest = raw.slice(marker.index + marker[0].length);
  const end =
    /"\s*\}?\s*,\s*"action"\s*:/u.exec(rest) ??
    /"\s*\}?\s*$/u.exec(rest);
  const body = end ? rest.slice(0, end.index) : rest;
  if (!body.trim()) return null;
  let value: string;
  try {
    const parsed = JSON.parse(`"${body}"`) as unknown;
    value = typeof parsed === "string" ? parsed : body;
  } catch {
    value = body
      .replace(/\\(["\\/])/gu, "$1")
      .replace(/\\n/gu, "\n")
      .replace(/\\r/gu, "\r")
      .replace(/\\t/gu, "\t")
      .replace(/\\\\/gu, "\\");
  }
  return value.trim() || null;
}
