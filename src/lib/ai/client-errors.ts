/**
 * One plain error voice for every Stark chat and Vault intake screen. Raw
 * transport or server-bundle errors never reach the founder.
 */
export const COPILOT_TIMEOUT_MS = 120_000;
export const COPILOT_ACTION_TIMEOUT_MS = 120_000;
export const COPILOT_TIMEOUT_MESSAGE = "Stark took too long to answer. Try again in a moment.";
export const COPILOT_MISSING_REPLY_MESSAGE = "Stark's reply didn't come through. Send that again.";
export const COPILOT_FALLBACK_MESSAGE = "Stark could not answer that. Try again in a moment.";
export const SERVER_BUSY_MESSAGE =
  "The server is busy right now. Nothing was saved. Try again in a moment.";

const TECHNICAL_ERROR =
  /worker exceeded|error 1102|failed to fetch|networkerror|load failed|unexpected end of json|unexpected token|cannot read properties|status code 5\d\d|http error 5\d\d|\b50[0234]\b|bad gateway|service unavailable|internal server error/iu;

/** Turn a thrown error into a short sentence a founder can act on. */
export function friendlyClientError(cause: unknown, fallback = COPILOT_FALLBACK_MESSAGE): string {
  const raw = cause instanceof Error ? cause.message.trim() : "";
  if (!raw) return fallback;
  if (TECHNICAL_ERROR.test(raw)) return SERVER_BUSY_MESSAGE;
  return raw;
}
