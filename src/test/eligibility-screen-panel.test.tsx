import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, from } = vi.hoisted(() => ({ getSession: vi.fn(), from: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession }, from },
}));

import { EligibilityScreenPanel } from "@/components/autogrant/EligibilityScreenPanel";

beforeEach(() => {
  getSession.mockReset();
  from.mockReset();
  from.mockReturnValue(undefined);
  getSession.mockResolvedValue({
    data: { session: { user: { id: "user-1", user_metadata: {} } } },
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

  it("shows the EIN the Vault wrote to the profile", async () => {
    from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { ein: "12-3456789" } }),
        }),
      }),
    });
    render(<EligibilityScreenPanel />);

    await screen.findByLabelText("EIN");
    await waitFor(() =>
      expect((screen.getByLabelText("EIN") as HTMLSelectElement).value).toBe("yes"),
    );
    expect(screen.getByText(/EIN on file: 12-3456789/)).toBeTruthy();
  });

  it("loads annual revenue, age band and licence facts into the new fields", async () => {
    from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { annual_revenue: 180000 } }),
        }),
      }),
    });
    getSession.mockResolvedValue({
      data: {
        session: {
          user: {
            id: "user-1",
            user_metadata: {
              grant_eligibility: { ownerAgeBand: "25_39", hasRequiredLicenses: false },
            },
          },
        },
      },
    });
    render(<EligibilityScreenPanel />);

    const revenue = (await screen.findByLabelText("Annual revenue")) as HTMLInputElement;
    await waitFor(() => expect(revenue.value).toBe("180000"));
    expect((screen.getByLabelText("Owner age band") as HTMLSelectElement).value).toBe("25_39");
    expect((screen.getByLabelText("Required licenses or permits") as HTMLSelectElement).value).toBe(
      "no",
    );
    expect(revenue.className).toContain("text-base");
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
