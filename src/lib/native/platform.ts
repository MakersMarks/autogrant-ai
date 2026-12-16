/**
 * Detects whether the web app is running inside the AutoGrant iOS or Android
 * shell. Safe on the server and in normal browsers, where it returns "web".
 */
export type NativePlatform = "ios" | "android" | "web";

type CapacitorGlobal = {
  getPlatform?: () => string;
  isNativePlatform?: () => boolean;
};

function capacitorGlobal(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return candidate && typeof candidate === "object" ? candidate : null;
}

export function nativePlatform(): NativePlatform {
  if (typeof window === "undefined") return "web";
  const capacitor = capacitorGlobal();
  if (capacitor) {
    if (typeof capacitor.isNativePlatform === "function" && !capacitor.isNativePlatform()) {
      return "web";
    }
    const platform = capacitor.getPlatform?.();
    if (platform === "ios" || platform === "android") return platform;
  }

  // Capacitor's native bridge exposes these globals before the core bundle
  // runs. Check them so detection still works when window.Capacitor is absent.
  const bridgeWindow = window as unknown as {
    androidBridge?: unknown;
    webkit?: { messageHandlers?: { bridge?: unknown } };
  };
  if (bridgeWindow.androidBridge) return "android";
  if (bridgeWindow.webkit?.messageHandlers?.bridge) return "ios";
  return "web";
}

export function isNativeApp(): boolean {
  return nativePlatform() !== "web";
}
