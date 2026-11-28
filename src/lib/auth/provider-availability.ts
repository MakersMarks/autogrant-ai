/**
 * Asks the Supabase project which sign-in providers it actually has enabled.
 *
 * Without this, clicking a disabled provider sends the whole window to
 * `.../auth/v1/authorize`, which answers with a raw JSON error page instead of
 * returning to the app. A provider can only be toggled in the Supabase
 * dashboard, so the app has to check rather than assume.
 */
export async function isProviderEnabled(provider: "google"): Promise<boolean> {
  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

  if (!url || !key) return false;

  try {
    const response = await fetch(`${String(url).replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: key },
    });
    if (!response.ok) return false;

    const settings = (await response.json()) as { external?: Record<string, boolean> };
    return settings.external?.[provider] === true;
  } catch {
    return false;
  }
}
