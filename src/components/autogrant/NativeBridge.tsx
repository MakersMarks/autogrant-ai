import { useEffect, useState } from "react";
import { isNativeApp } from "@/lib/native/platform";

/**
 * Root-level phone bridge. On iOS and Android it hides the splash screen,
 * keeps the status bar readable, listens for network loss and opens outside
 * links in the system browser. On the web it registers the PWA service worker.
 */
export function NativeBridge() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!isNativeApp()) {
      if (!import.meta.env.PROD || typeof navigator === "undefined") return;
      if (!("serviceWorker" in navigator)) return;
      const timer = window.setTimeout(() => {
        void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      }, 1200);
      return () => window.clearTimeout(timer);
    }

    let disposed = false;
    const removers: Array<() => void | Promise<void>> = [];

    const openExternalLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(target instanceof HTMLAnchorElement)) return;
      const href = target.getAttribute("href");
      if (!href || href.startsWith("#") || target.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(target.href, window.location.href);
      } catch {
        return;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      if (url.origin === window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      void import("@capacitor/browser")
        .then(({ Browser }) => Browser.open({ url: url.toString(), toolbarColor: "#062e2f" }))
        .catch(() => {
          window.open(url.toString(), "_system");
        });
    };
    document.addEventListener("click", openExternalLink, true);
    removers.push(() => document.removeEventListener("click", openExternalLink, true));

    void (async () => {
      try {
        const { SplashScreen } = await import("@capacitor/splash-screen");
        await SplashScreen.hide();
      } catch {
        // The splash screen hides on its own after the configured duration.
      }
      if (disposed) return;

      try {
        const { StatusBar, Style } = await import("@capacitor/status-bar");
        await StatusBar.setStyle({ style: Style.Light });
      } catch {
        // Status bar styling is optional.
      }
      if (disposed) return;

      try {
        const { Network } = await import("@capacitor/network");
        const status = await Network.getStatus();
        if (!disposed) setOffline(!status.connected);
        const handle = await Network.addListener("networkStatusChange", (next) => {
          setOffline(!next.connected);
        });
        if (disposed) {
          void handle.remove();
          return;
        }
        removers.push(() => handle.remove());
      } catch {
        // Network status falls back to browser events below.
        const update = () => setOffline(!window.navigator.onLine);
        update();
        window.addEventListener("offline", update);
        window.addEventListener("online", update);
        removers.push(() => {
          window.removeEventListener("offline", update);
          window.removeEventListener("online", update);
        });
      }
    })();

    return () => {
      disposed = true;
      for (const remove of removers) void remove();
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[100] bg-amber-300 px-4 py-2.5 text-center text-sm font-semibold text-amber-950 shadow-md"
      style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
    >
      No internet. Reconnect to load grants and drafts. Saved changes stay on this screen.
    </div>
  );
}
