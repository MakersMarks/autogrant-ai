import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getProviderAvailability, startGoogleSignIn, startAppleSignIn, signUp, signInWithPassword } =
  vi.hoisted(() => ({
    getProviderAvailability: vi.fn(),
    startGoogleSignIn: vi.fn(),
    startAppleSignIn: vi.fn(),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
  }));

vi.mock("@/lib/auth/provider-availability", () => ({ getProviderAvailability }));
vi.mock("@/lib/auth/google-signin", () => ({ startGoogleSignIn }));
vi.mock("@/lib/auth/apple-signin", () => ({ startAppleSignIn }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signUp,
      signInWithPassword,
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
    },
  },
}));
vi.mock("@/lib/lovable-error-reporting", () => ({ trackLovableEvent: vi.fn() }));

import { AuthScreen } from "@/components/autogrant/AuthScreen";

const returnPath = "/?grant=grant-alpha&draft=1&test=1";
const absoluteReturn = () => new URL(returnPath, window.location.origin).href;

beforeEach(() => {
  getProviderAvailability.mockReset();
  startGoogleSignIn.mockReset().mockResolvedValue("redirected");
  startAppleSignIn.mockReset().mockResolvedValue("redirected");
  signUp.mockReset();
  signInWithPassword.mockReset();
  getProviderAvailability.mockImplementation((provider: "google" | "apple") =>
    Promise.resolve(provider === "google" ? "enabled" : "disabled"),
  );
});

async function settle() {
  await waitFor(() => expect(getProviderAvailability).toHaveBeenCalledTimes(2));
  await act(async () => {
    await Promise.resolve();
  });
}

describe("AuthScreen Start Draft return", () => {
  it("sends OAuth back to the full Start Draft path", async () => {
    render(<AuthScreen nextPath={returnPath} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() => expect(startGoogleSignIn).toHaveBeenCalledWith(absoluteReturn()));
  });

  it("sends the email confirmation link back to the full Start Draft path", async () => {
    signUp.mockResolvedValue({ data: { session: null }, error: null });
    render(<AuthScreen nextPath={returnPath} />);
    fireEvent.click(screen.getByRole("button", { name: /Need an account\? Sign up/ }));
    expect(screen.queryByLabelText("Your name")).toBeNull();
    expect(screen.queryByLabelText("Confirm password")).toBeNull();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "jordan@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(signUp).toHaveBeenCalled());
    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ emailRedirectTo: absoluteReturn() }),
      }),
    );
    expect(await screen.findByText(/Check your email to confirm/)).toBeInTheDocument();
  });

  it("opens in sign-up mode first when a new visitor comes to save matches", async () => {
    render(<AuthScreen nextPath="/discover-profile" initialMode="signup" />);
    await settle();
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Confirm password")).toBeNull();
  });

  it("rejects a cross-origin nextPath before starting OAuth", async () => {
    render(<AuthScreen nextPath="https://evil.test/steal" />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() =>
      expect(startGoogleSignIn).toHaveBeenCalledWith(new URL("/", window.location.origin).href),
    );
  });
});
