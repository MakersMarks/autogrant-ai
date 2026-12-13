import { describe, expect, it } from "vitest";
import {
  readinessDocumentsFor,
  readinessQuestionsFor,
  readinessTrackLabel,
  readinessTrackFor,
} from "@/lib/drafting/readiness-interview";

describe("readiness interview questions", () => {
  it("separates pre-launch, new, and established applicants", () => {
    expect(readinessTrackFor("Idea / Pre-Launch")).toBe("pre_launch");
    expect(readinessTrackFor("New Startup / Creator (Under 1 Year)")).toBe("new");
    expect(readinessTrackFor("Established Business (1+ Years)")).toBe("established");
    expect(readinessTrackFor("Established >2 yrs")).toBe("established");
    expect(readinessTrackFor("", "Not registered yet")).toBe("pre_launch");
    expect(readinessTrackLabel("pre_launch")).toBe("Pre-launch");
  });

  it("asks a pre-launch founder for a legal route and pilot evidence, not an audit", () => {
    const labels = readinessQuestionsFor("pre_launch").map((question) => question.label);
    expect(labels[0]).toBe("Legal route and fiscal sponsor");
    expect(labels).toContain("Founder proof");
    expect(labels).toContain("Pilot or test evidence");
    expect(labels).toContain("First-year money plan");
    expect(labels).not.toContain("Financial documents");
  });

  it("asks an established operator for financial documents and an indirect rate", () => {
    const labels = readinessQuestionsFor("established").map((question) => question.label);
    expect(labels[0]).toBe("Operating history and financials");
    expect(labels).toContain("Outcomes");
    expect(labels).toContain("Financial documents");
    expect(labels).toContain("Indirect cost rate and match");
  });

  it("asks every stage for local need, capacity, and confirmed partners", () => {
    for (const track of ["pre_launch", "new", "established"] as const) {
      const labels = readinessQuestionsFor(track).map((question) => question.label);
      expect(labels).toContain("Local need evidence");
      expect(labels).toContain("People served and delivery");
      expect(labels).toContain("Budget and capacity");
      expect(labels).toContain("Confirmed partners");
      expect(labels).toContain("Biggest risk and the plan for it");
      expect(labels).not.toContain("Funder award history");
    }
  });

  it("gives a document alternative instead of telling the applicant to invent one", () => {
    const preLaunch = readinessDocumentsFor("pre_launch");
    expect(
      preLaunch.find((document) => /formation|fiscal-sponsor/i.test(document.name))?.alternative,
    ).toMatch(/fiscal sponsor/i);
    expect(preLaunch.find((document) => /SAM\.gov/i.test(document.name))?.alternative).toMatch(
      /UEI alone/i,
    );

    const established = readinessDocumentsFor("established");
    expect(established.find((document) => /Audit/i.test(document.name))?.alternative).toMatch(
      /Do not create an audit/i,
    );
  });
});
