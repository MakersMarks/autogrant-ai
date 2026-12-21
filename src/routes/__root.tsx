import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { NativeBridge } from "@/components/autogrant/NativeBridge";
import { usePageviewTracking } from "@/hooks/usePageviewTracking";

import appCss from "../styles.css?url";

import { describeLoadError } from "../lib/error-page";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="ag-hero-glow flex min-h-screen items-center justify-center bg-forest px-4 text-white">
      <div className="max-w-md text-center">
        <p className="font-headline text-xs font-semibold uppercase tracking-[0.2em] text-brass-pale">
          AutoGrant AI
        </p>
        <h1 className="mt-3 font-headline text-7xl font-bold text-white">404</h1>
        <h2 className="mt-4 font-headline text-xl font-semibold text-white">Page not found</h2>
        <p className="mt-2 text-sm text-white/75">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-paper px-5 py-3 text-sm font-bold text-forest transition-colors hover:bg-white"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  const copy = describeLoadError(error);

  return (
    <div className="ag-hero-glow flex min-h-screen items-center justify-center bg-forest px-4 text-white">
      <div className="max-w-md text-center">
        <h1 className="font-headline text-xl font-semibold tracking-tight text-white">{copy.title}</h1>
        <p className="mt-2 text-sm text-white/75">{copy.message}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-paper px-5 py-3 text-sm font-bold text-forest transition-colors hover:bg-white"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-white/30 px-5 py-3 text-sm font-semibold text-white transition-colors hover:border-brass-pale"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "google-site-verification", content: "6fV2fzMArU78qPmMwtIxkxLWNG7-UtMVsbhXdNVSA8I" },
      { name: "theme-color", content: "#062e2f" },
      { name: "application-name", content: "AutoGrant AI" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "AutoGrant" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "AutoGrant.ai" },
      {
        name: "description",
        content: "AI-powered grant discovery, document vault and proposal drafting.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "AutoGrant AI" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=DM+Sans:wght@400;500;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  usePageviewTracking();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <NativeBridge />
      <Toaster />
    </QueryClientProvider>
  );
}
