import { describe, expect, it } from "vitest";
import { isValidSamUei, samRegistrationVerdict } from "@/lib/grants/sam-registration";

describe("SAM.gov registration helpers", () => {
  it("accepts valid UEIs that contain Q and rejects I or O", () => {
    expect(isValidSamUei("WM1KQNQGV7M9")).toBe(true);
    expect(isValidSamUei("UE9QJD4KK1L6")).toBe(true);
    expect(isValidSamUei("wm1kqnqgv7m9")).toBe(true);
    expect(isValidSamUei("ABCDEFGHIJKL")).toBe(false);
    expect(isValidSamUei("ABCDEFGHOKLM")).toBe(false);
    expect(isValidSamUei("ABCDEFGHJKL")).toBe(false);
  });

  it("reads SAM.gov word and code statuses", () => {
    expect(samRegistrationVerdict("Active")).toBe("active");
    expect(samRegistrationVerdict("ACTIVE")).toBe("active");
    expect(samRegistrationVerdict("A")).toBe("active");
    expect(samRegistrationVerdict("Expired")).toBe("expired");
    expect(samRegistrationVerdict("E")).toBe("expired");
    expect(samRegistrationVerdict("Inactive")).toBe("inactive");
    expect(samRegistrationVerdict("I")).toBe("inactive");
    expect(samRegistrationVerdict("Submitted")).toBe("unknown");
    expect(samRegistrationVerdict(undefined)).toBe("unknown");
  });
});
