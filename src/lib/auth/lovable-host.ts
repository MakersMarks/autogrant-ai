/**
 * Hosts served by Lovable's preview/editor infrastructure. On these origins the
 * project's same-origin OAuth broker exists, and returning from a raw Supabase
 * OAuth redirect can land on a preview page the browser no longer has access to.
 */
const LOVABLE_HOSTS = [
  "lovableproject.com",
  "lovableproject-dev.com",
  "lovable.app",
  "lovable.dev",
  "gpt-eng.com",
  "gptengineer.run",
] as const;

const LOVABLE_PREVIEW_LABEL = /^(?:id-preview(?:-[a-z0-9]+)?|project|preview|live)--/i;
const UUID_LABEL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isLovableHostedOrigin(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return LOVABLE_HOSTS.some((zone) => host === zone || host.endsWith(`.${zone}`));
}

/**
 * Published `*.lovable.app` sites must keep using the Supabase project's OAuth
 * flow. Only Lovable preview hosts use the editor's OAuth broker.
 */
export function isLovablePreviewHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!isLovableHostedOrigin(host)) return false;
  if (!host.endsWith(".lovable.app")) return true;

  const firstLabel = host.split(".")[0] ?? "";
  return LOVABLE_PREVIEW_LABEL.test(firstLabel) || UUID_LABEL.test(firstLabel);
}
