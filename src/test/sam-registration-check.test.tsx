import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serverFns = vi.hoisted(() => ({
  verifySamRegistration: vi.fn(),
}));

vi.mock("@/lib/grants-gov/grants.functions", () => serverFns);
vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: (...args: unknown[]) => unknown) => serverFn,
}));

import { SamRegistrationCheck } from "@/components/autogrant/SamRegistrationCheck";

describe("SAM.gov registration check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("checks a UEI that contains Q and shows the active expiration date", async () => {
    serverFns.verifySamRegistration.mockResolvedValueOnce({
      status: "active",
      expirationDate: "2027-04-17",
    });
    render(<SamRegistrationCheck />);
    const submit = screen.getByRole("button", { name: "Check SAM.gov" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("SAM.gov UEI"), {
      target: { value: "wm1kqnqgv7m9" },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(serverFns.verifySamRegistration).toHaveBeenCalledWith({
        data: { uei: "WM1KQNQGV7M9" },
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "active registration through 2027-04-17",
    );
  });

  it("rejects a UEI with an I or O before calling SAM.gov", async () => {
    render(<SamRegistrationCheck />);
    fireEvent.change(screen.getByLabelText("SAM.gov UEI"), {
      target: { value: "ABCDEFGHIJKL" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check SAM.gov" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A UEI has 12 letters and numbers. It never uses the letters I or O.",
    );
    expect(serverFns.verifySamRegistration).not.toHaveBeenCalled();
  });

  it("explains an inactive registration", async () => {
    serverFns.verifySamRegistration.mockResolvedValueOnce({ status: "inactive" });
    render(<SamRegistrationCheck />);
    fireEvent.change(screen.getByLabelText("SAM.gov UEI"), {
      target: { value: "ZQGGHJH74DW7" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check SAM.gov" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "SAM.gov says this registration is not active.",
    );
  });
});
