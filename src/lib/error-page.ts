export type LoadErrorCopy = { title: string; message: string };

const GENERIC_ERROR: LoadErrorCopy = {
  title: "This page didn't load",
  message: "Something went wrong on our end. You can try refreshing or head back home.",
};

// A deployment without its public Supabase values cannot sign anyone in or read
// saved data. Say so: the generic "something went wrong" copy sends whoever
// deployed it looking for a code bug instead of the missing build variables.
const MISSING_CONFIG: LoadErrorCopy = {
  title: "This deployment is missing its Supabase configuration",
  message:
    "Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY as build variables, then redeploy; the Worker falls back to those public values when SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are not set. On Lovable, connect Supabase in Lovable Cloud instead. Until then, sign-in and saved data are unavailable.",
};

function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

/** The copy a load failure should show. Only these fixed strings ever reach the page. */
export function describeLoadError(error: unknown): LoadErrorCopy {
  return /Missing Supabase environment variable/i.test(errorMessage(error))
    ? MISSING_CONFIG
    : GENERIC_ERROR;
}

export function renderErrorPage(error?: unknown): string {
  const copy = describeLoadError(error);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${copy.title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font: 15px/1.5 system-ui, -apple-system, sans-serif; background: #fafafa; color: #111; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #4b5563; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.375rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #111; color: #fff; }
      .secondary { background: #fff; color: #111; border-color: #d1d5db; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${copy.title}</h1>
      <p>${copy.message}</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
  </body>
</html>`;
}
