// These are public connection values, not privileged credentials.
const DEFAULT_URL = "https://amcuaoihfwtffvyjrbuu.supabase.co";
const DEFAULT_PUBLISHABLE_KEY = "sb_publishable_0N_7BMhZK09eA9CXpa5WPw_YnEpEZ4a";

export function publicSupabaseDefines(env: Record<string, string | undefined>) {
  const url = env["VITE_SUPABASE_URL"] || DEFAULT_URL;
  const key = env["VITE_SUPABASE_PUBLISHABLE_KEY"] || DEFAULT_PUBLISHABLE_KEY;
  // Never pair a different project's URL/key with one of our defaults.
  if (
    (url !== DEFAULT_URL && !env["VITE_SUPABASE_PUBLISHABLE_KEY"]) ||
    (key !== DEFAULT_PUBLISHABLE_KEY && !env["VITE_SUPABASE_URL"])
  ) {
    throw new Error(
      "Set both public Supabase build variables when overriding the connected project.",
    );
  }
  return {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(url),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(key),
    "import.meta.env.VITE_SUPABASE_PROJECT_ID": JSON.stringify(
      env["VITE_SUPABASE_PROJECT_ID"] || new URL(url).hostname.split(".")[0],
    ),
  };
}
