import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getProviderAvailability } = vi.hoisted(() => ({
  getProviderAvailability: vi.fn(),
}));

vi.mock("@/lib/auth/provider-availability", () => ({ getProviderAvailability }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
    },
  },
}));

vi.mock("@/lib/auth/google-signin", () => ({
  startGoogleSignIn: vi.fn().mockResolvedValue("disabled"),
}));

vi.mock("@/lib/auth/apple-signin", () => ({
  startAppleSignIn: vi.fn().mockResolvedValue("disabled"),
}));

vi.mock("@/lib/lovable-error-reporting", () => ({
  trackLovableEvent: vi.fn(),
}));

import { AuthScreen } from "@/components/autogrant/AuthScreen";

const googleButton = () => screen.queryByRole("button", { name: /Continue with Google/ });
const appleButton = () => screen.queryByRole("button", { name: /Continue with Apple/ });
const divider = () => screen.queryByText("Or email");

function answerWith(google: string, apple: string) {
  getProviderAvailability.mockImplementation((provider: "google" | "apple") =>
    Promise.resolve(provider === "google" ? google : apple),
  );
}

// Resolves the mount-time availability request, so "absent" afterwards means the
// answer arrived rather than that it is still in flight.
async function settle() {
  await waitFor(() => expect(getProviderAvailability).toHaveBeenCalledTimes(2));
  await act(async () => {
    await Promise.resolve();
  });
}

describe("AuthScreen provider availability", () => {
  beforeEach(() => {
    getProviderAvailability.mockReset();
  });

  it("renders no social buttons at all while the answer is still in flight", async () => {
    answerWith("disabled", "disabled");
    render(<AuthScreen />);

    // Synchronous first paint: a disabled provider must never be offered, not
    // even for one frame, so the buttons cannot land and then vanish.
    expect(googleButton()).not.toBeInTheDocument();
    expect(appleButton()).not.toBeInTheDocument();
    expect(divider()).not.toBeInTheDocument();

    await settle();

    expect(googleButton()).not.toBeInTheDocument();
    expect(appleButton()).not.toBeInTheDocument();
    expect(divider()).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("founder@company.com")).toBeInTheDocument();
  });

  it("renders only the provider the project has enabled", async () => {
    answerWith("enabled", "disabled");
    render(<AuthScreen />);
    await settle();

    expect(googleButton()).toBeInTheDocument();
    expect(appleButton()).not.toBeInTheDocument();
    expect(divider()).toBeInTheDocument();
  });

  it("keeps both buttons when the settings endpoint cannot be reached", async () => {
    answerWith("unknown", "unknown");
    render(<AuthScreen />);
    await settle();

    expect(googleButton()).toBeInTheDocument();
    expect(appleButton()).toBeInTheDocument();
  });

  it("hides social buttons inside the native app", async () => {
    const testWindow = window as unknown as {
      Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean };
    };
    testWindow.Capacitor = { getPlatform: () => "ios", isNativePlatform: () => true };
    try {
      answerWith("enabled", "enabled");
      render(<AuthScreen />);
      await act(async () => {
        await Promise.resolve();
      });

      expect(googleButton()).not.toBeInTheDocument();
      expect(appleButton()).not.toBeInTheDocument();
      expect(divider()).not.toBeInTheDocument();
      expect(getProviderAvailability).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText("founder@company.com")).toBeInTheDocument();
    } finally {
      delete testWindow.Capacitor;
    }
  });
});
