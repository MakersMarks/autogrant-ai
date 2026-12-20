import { describe, expect, it } from "vitest";
import { assessDraftReadiness, cityFromLocation } from "@/lib/drafting/readiness";
import type { SamBackendReview } from "@/lib/grants/sam-registration";

const profile = { project_name: "AutoGrant", location: "Davenport, IA" };

describe("pre-draft readiness", () => {
  it("blocks drafting until an intake exists", () => {
    const result = assessDraftReadiness({ profile: null, evidence: [] });
    expect(result.ready).toBe(false);
    expect(result.warnings.map((warning) => warning.id)).toContain("no-intake");
  });

  it("is ready with an intake and no evidence, and says the draft is intake-only", () => {
    const result = assessDraftReadiness({ profile, evidence: [] });
    expect(result.ready).toBe(true);
    expect(result.warnings.map((warning) => warning.id)).toEqual(["no-evidence"]);
  });

  it("says so when cleaning left nothing usable, instead of implying evidence exists", () => {
    const result = assessDraftReadiness({
      profile,
      evidence: [
        {
          name: "scan.txt",
          text: "EIN letter lists Muscatine. This must be corrected before any claim.",
        },
      ],
      grant: { requirements: { extractedPrompts: [{}] } },
    });
    const warning = result.warnings.find((item) => item.id === "no-evidence");
    expect(warning?.title).toBe("Your Vault files left no usable evidence");
  });

  it("reports raw identifiers without ever rewriting the applicant's files", () => {
    const result = assessDraftReadiness({
      profile,
      evidence: [{ name: "ein-letter.pdf", text: "EIN 43-3178750 was assigned." }],
      grant: { requirements: { extractedPrompts: [{}], rubricCriteria: [] } },
    });
    const warning = result.warnings.find((item) => item.id === "identity-numbers");
    expect(warning?.detail).toContain("ein-letter.pdf");
    expect(warning?.detail).toContain("stripped from every draft");
    expect(result.warnings.map((item) => item.id)).not.toContain("funder-prompts");
  });

  it("flags an address the Vault and the intake disagree about", () => {
    const result = assessDraftReadiness({
      profile,
      evidence: [
        {
          name: "lease.pdf",
          text: "Principal place of business: Muscatine, IA. The tenant operates from this address.",
        },
      ],
      grant: { requirements: { extractedPrompts: [{}], rubricCriteria: [] } },
    });
    const warning = result.warnings.find((item) => item.id === "address-mismatch");
    expect(warning?.detail).toContain("Muscatine");
    expect(warning?.detail).toContain("Davenport");
  });

  it("does not treat a client city as the applicant's address", () => {
    const result = assessDraftReadiness({
      profile,
      evidence: [
        { name: "plan.pdf", text: "We will host workshops in Iowa City, IA for 200 owners." },
      ],
      grant: { requirements: { extractedPrompts: [{}], rubricCriteria: [] } },
    });
    expect(result.warnings.map((item) => item.id)).not.toContain("address-mismatch");
  });

  it("keeps the unverified-prompts caveat in the app, with the funder's wording", () => {
    const result = assessDraftReadiness({
      profile,
      evidence: [{ name: "plan.txt", text: "We serve 40 families." }],
      grant: {
        requirements: {
          aiDraftableDocuments: [
            { documentType: "project_narrative", requiredHeadings: ["Need"] },
          ],
          extractedPrompts: [],
          rubricCriteria: [],
        },
      },
    });
    const warning = result.warnings.find((item) => item.id === "funder-prompts");
    expect(warning?.detail).toBe(
      "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting.",
    );
  });

  it("names unreadable files", () => {
    const result = assessDraftReadiness({
      profile,
      evidence: [],
      unreadable: [{ name: "scan.pdf", reason: "no readable text was found in it" }],
      grant: { requirements: { extractedPrompts: [{}] } },
    });
    const warning = result.warnings.find((item) => item.id === "unreadable-file");
    expect(warning?.detail).toContain("scan.pdf");
  });

  it("names the outline the writer will use before drafting starts", () => {
    const fromNotice = assessDraftReadiness({
      profile,
      evidence: [],
      grant: {
        requirements: {
          aiDraftableDocuments: [
            { documentType: "project_narrative", requiredHeadings: ["Community Need", "Approach"] },
          ],
        },
      },
    });
    expect(fromNotice.outline).toEqual({
      source: "notice-headings",
      sections: ["Community Need", "Approach"],
    });
    const fallback = assessDraftReadiness({ profile, evidence: [] });
    expect(fallback.outline.source).toBe("none");
    expect(fallback.outline.sections).toHaveLength(0);
  });

  it("surfaces a federal registration review as a pre-draft warning", () => {
    const review: SamBackendReview = {
      signals: {
        federalAwardsReady: false,
        renewalDueSoon: false,
        expiresBeforeDeadline: true,
        daysUntilExpiry: 10,
        nextStep: "renew_before_applying",
      },
      supportsFederalAssistance: true,
      legalNameMatch: true,
      stateMatch: false,
      flags: ["expires_before_deadline", "state_mismatch"],
      nextStep: "renew_before_applying",
    };
    const result = assessDraftReadiness({
      profile,
      evidence: [],
      federal: true,
      federalRegistration: review,
    });
    const warning = result.warnings.find((item) => item.id === "federal-registration");
    expect(warning?.severity).toBe("check");
    expect(warning?.detail).toContain("expires before this grant closes");
    expect(warning?.detail).toContain("saved state does not match");
    expect(result.ready).toBe(true);
    expect(
      assessDraftReadiness({ profile, evidence: [], federalRegistration: review }).warnings.map(
        (item) => item.id,
      ),
    ).not.toContain("federal-registration");
  });

  it("reads a city only from a real location line", () => {
    expect(cityFromLocation("Davenport, IA")).toBe("Davenport");
    expect(cityFromLocation("120 W 3rd St, Davenport, IA")).toBeNull();
    expect(cityFromLocation("")).toBeNull();
    expect(cityFromLocation(undefined)).toBeNull();
  });
});
