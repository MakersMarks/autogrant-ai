import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession } },
}));

import { EligibilityScreenPanel } from "@/components/autogrant/EligibilityScreenPanel";

beforeEach(() => {
  getSession.mockReset();
  getSession.mockResolvedValue({
    data: { session: { user: { user_metadata: {} } } },
  });
});

describe("EligibilityScreenPanel EIN answer", () => {
  it("sets EIN to yes when a Vault EIN letter exists", async () => {
    render(<EligibilityScreenPanel hasEinDocument />);

    await screen.findByLabelText("EIN");
    await waitFor(() =>
      expect((screen.getByLabelText("EIN") as HTMLSelectElement).value).toBe("yes"),
    );
    expect(screen.getByText(/EIN letter is in your Vault/)).toBeTruthy();
  });

  it("sets EIN when the Vault EIN letter arrives after the panel loads", async () => {
    const { rerender } = render(<EligibilityScreenPanel />);
    const before = (await screen.findByLabelText("EIN")) as HTMLSelectElement;
    expect(before.value).toBe("");

    rerender(<EligibilityScreenPanel hasEinDocument />);

    await waitFor(() =>
      expect((screen.getByLabelText("EIN") as HTMLSelectElement).value).toBe("yes"),
    );
    expect(screen.getByText(/EIN letter is in your Vault/)).toBeTruthy();
  });

  it("keeps a saved No answer even when the Vault has an EIN letter", async () => {
    getSession.mockResolvedValue({
      data: {
        session: { user: { user_metadata: { grant_eligibility: { hasEin: false } } } },
      },
    });
    render(<EligibilityScreenPanel hasEinDocument />);

    await screen.findByLabelText("EIN");
    await waitFor(() =>
      expect((screen.getByLabelText("EIN") as HTMLSelectElement).value).toBe("no"),
    );
    expect(screen.queryByText(/EIN letter is in your Vault/)).toBeNull();
  });
});
