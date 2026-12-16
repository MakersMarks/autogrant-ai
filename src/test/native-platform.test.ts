import { afterEach, describe, expect, it } from "vitest";
import { isNativeApp, nativePlatform } from "@/lib/native/platform";

type CapacitorMock = { getPlatform?: () => string; isNativePlatform?: () => boolean };
const testWindow = window as unknown as { Capacitor?: CapacitorMock };

afterEach(() => {
  delete testWindow.Capacitor;
});

describe("native platform detection", () => {
  it("reports web in a normal browser", () => {
    expect(nativePlatform()).toBe("web");
    expect(isNativeApp()).toBe(false);
  });

  it("reports iOS and Android inside the native shell", () => {
    testWindow.Capacitor = { getPlatform: () => "ios", isNativePlatform: () => true };
    expect(nativePlatform()).toBe("ios");
    expect(isNativeApp()).toBe(true);

    testWindow.Capacitor = { getPlatform: () => "android", isNativePlatform: () => true };
    expect(nativePlatform()).toBe("android");
    expect(isNativeApp()).toBe(true);
  });

  it("treats the web Capacitor runtime as web", () => {
    testWindow.Capacitor = { getPlatform: () => "web", isNativePlatform: () => false };
    expect(nativePlatform()).toBe("web");
    expect(isNativeApp()).toBe(false);

    testWindow.Capacitor = { getPlatform: () => "ios", isNativePlatform: () => false };
    expect(nativePlatform()).toBe("web");
  });

  it("detects the native bridge before Capacitor core loads", () => {
    const bridged = window as unknown as {
      androidBridge?: unknown;
      webkit?: { messageHandlers?: { bridge?: unknown } };
    };
    try {
      bridged.androidBridge = {};
      expect(nativePlatform()).toBe("android");
      delete bridged.androidBridge;
      bridged.webkit = { messageHandlers: { bridge: {} } };
      expect(nativePlatform()).toBe("ios");
    } finally {
      delete bridged.androidBridge;
      delete bridged.webkit;
    }
  });
});
