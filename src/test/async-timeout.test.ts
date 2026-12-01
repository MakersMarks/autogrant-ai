import { describe, expect, it } from "vitest";
import { withTimeout } from "@/lib/async-timeout";

describe("withTimeout", () => {
  it("returns the original result when it finishes in time", async () => {
    await expect(withTimeout(Promise.resolve("saved"), 1000, "timed out")).resolves.toBe("saved");
  });

  it("rejects with the caller's message when the work stalls", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "delete timed out")).rejects.toThrow(
      "delete timed out",
    );
  });
});
