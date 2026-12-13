import { afterEach, describe, expect, it, vi } from "vitest";

import { burstConfetti } from "@/lib/celebrate";

afterEach(() => {
  document.querySelectorAll(".ag-confetti-layer").forEach((layer) => layer.remove());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("confetti burst", () => {
  it("draws a layer of pieces and takes it away", () => {
    vi.useFakeTimers();
    burstConfetti();

    expect(document.querySelectorAll(".ag-confetti-piece").length).toBeGreaterThan(0);

    vi.advanceTimersByTime(3000);
    expect(document.querySelector(".ag-confetti-layer")).toBeNull();
  });

  it("draws nothing when the visitor asks for less motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true }) as unknown as MediaQueryList),
    );
    burstConfetti();

    expect(document.querySelector(".ag-confetti-layer")).toBeNull();
  });
});
