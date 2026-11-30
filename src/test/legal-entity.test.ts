import { describe, expect, it } from "vitest";
import { LEGAL_ENTITY_OPTIONS, normalizeLegalEntityType } from "@/lib/legal-entity";

describe("legal entity normalization", () => {
  it("keeps a valid legal entity unchanged", () => {
    expect(normalizeLegalEntityType("Sole Proprietor / Creator")).toBe("Sole Proprietor / Creator");
    expect(normalizeLegalEntityType("501(c)(3) Nonprofit")).toBe("501(c)(3) Nonprofit");
  });

  it("normalizes known UI aliases", () => {
    expect(normalizeLegalEntityType("LLC / Corporation")).toBe("LLC / Corp registered");
    expect(normalizeLegalEntityType("Sole Proprietorship")).toBe("Sole Proprietor / Creator");
    expect(normalizeLegalEntityType("Non-Profit Organization")).toBe("501(c)(3) Nonprofit");
  });

  it("never stores a stage label as an entity type", () => {
    expect(normalizeLegalEntityType("Idea / Pre-Launch Founder")).toBe("Not registered yet");
    expect(normalizeLegalEntityType("Established Operating Business")).toBe("Not registered yet");
    expect(normalizeLegalEntityType("")).toBe("Not registered yet");
    expect(normalizeLegalEntityType(null)).toBe("Not registered yet");
  });

  it("exposes the same six choices used by onboarding", () => {
    expect(LEGAL_ENTITY_OPTIONS).toHaveLength(6);
    expect(LEGAL_ENTITY_OPTIONS).toContain("Sole Proprietor / Creator");
    expect(LEGAL_ENTITY_OPTIONS).not.toContain("Idea / Pre-Launch Founder");
  });
});
