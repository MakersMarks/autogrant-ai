import { describe, expect, it } from "vitest";
import { vaultCategoryMetadata } from "@/lib/vault";

describe("Vault category read boundaries", () => {
  it.each(["legal_tax", "license_permit", "vendor_quote", "financial"])(
    "preserves %s",
    (categoryTag) => {
      expect(vaultCategoryMetadata(categoryTag)).toEqual({ categoryTag });
    },
  );
  it.each([null, undefined, "unknown", ""])("omits unsupported values", (value) => {
    expect(vaultCategoryMetadata(value)).toEqual({});
  });
});
