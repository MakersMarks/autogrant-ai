/**
 * Asks the Supabase project which sign-in providers it actually has enabled.
 *
 * A provider can only be toggled in the Supabase dashboard, so the app has to
 * check rather than assume: starting an OAuth request for a disabled provider
 * sends the whole window to Supabase's raw JSON error page.
 *
 * "unknown" means the answer could not be obtained (offline, timeout, missing
 * config) and must not be shown to users as "disabled".
 */
const SETTINGS_TIMEOUT_MS = 5000;

export type ProviderAvailability = "enabled" | "disabled" | "unknown";

export async function getProviderAvailability(
  provider: "google" | "apple",
): Promise<ProviderAvailability> {
  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

  if (!url || !key) return "unknown";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SETTINGS_TIMEOUT_MS);

  try {
    const response = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key },
      signal: controller.signal,
    });
    if (!response.ok) return "unknown";

    const settings = (await response.json()) as { external?: Record<string, boolean> };
    return settings.external?.[provider] === true ? "enabled" : "disabled";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}
