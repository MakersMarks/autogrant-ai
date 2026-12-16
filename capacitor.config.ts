import type { CapacitorConfig } from "@capacitor/cli";

// The app id must stay unique in App Store Connect and Google Play Console.
// Change it here and run `bun run mobile:sync` before the first store upload.
// The live web app is loaded in the native shell. The local `mobile-shell`
// folder supplies the offline fallback page and its retry link.
const LIVE_APP_URL = "https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev";

const config: CapacitorConfig = {
  appId: "ai.autogrant.app",
  appName: "AutoGrant AI",
  webDir: "mobile-shell",
  backgroundColor: "#ffffff",
  loggingBehavior: "none",
  server: {
    url: LIVE_APP_URL,
    cleartext: false,
    errorPath: "offline.html",
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
    allowsLinkPreview: false,
    backgroundColor: "#ffffff",
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#ffffff",
    resolveServiceWorkerRequests: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#ffffff",
    },
    SplashScreen: {
      launchShowDuration: 1400,
      backgroundColor: "#062e2f",
      showSpinner: false,
      androidScaleType: "CENTER_CROP",
      splashFullScreen: false,
      splashImmersive: false,
    },
    LocalNotifications: {
      smallIcon: "ic_stat_autogrant",
      iconColor: "#0f766e",
      presentationOptions: ["badge", "sound", "banner", "list"],
    },
  },
};

export default config;
