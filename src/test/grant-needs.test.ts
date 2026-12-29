import { describe, expect, it } from "vitest";
import {
  documentNeeds,
  einLabel,
  einNeed,
  grantDocumentLabel,
  grantNeeds,
  infoNeeds,
} from "@/lib/grants/grant-needs";
import { directoryPreviewPrograms } from "@/lib/grants/directory";
import { grantFromPool } from "@/lib/grants/draft-grant";
import { draftVerdict } from "@/lib/grants/draft-fit";
import type { UnifiedGrant } from "@/lib/grants";

describe("document labels", () => {
  it("turns a saved slot key into a plain name and keeps the page's own words", () => {
    expect(grantDocumentLabel("business_plan")).toBe("Business plan");
    expect(grantDocumentLabel("w9")).toBe("W-9 form");
    expect(grantDocumentLabel("Copy of the lease")).toBe("Copy of the lease");
    expect(grantDocumentLabel("")).toBe("");
  });

  it("maps page-worded labels onto the Vault slots a founder already has", () => {
    const slots = (names: string[]) =>
      documentNeeds({ requiredDocuments: names }).map((item) => item.key);
    expect(slots(["Copy of the lease"])).toEqual(["lease_agreement"]);
    expect(slots(["Estimates from vendors"])).toEqual(["vendor_quote"]);
    expect(slots(["Construction bid"])).toEqual(["vendor_quote"]);
    expect(slots(["Letter of Good Standing"])).toEqual(["good_standing"]);
    expect(slots(["Copy of your W-9"])).toEqual(["w9"]);
  });
});

describe("EIN rule for one grant", () => {
  it("reads a requirement from the listing's own words", () => {
    const need = einNeed({
      prerequisites: ["A New Hampshire registered for-profit business with an EIN"],
    });
    expect(need.status).toBe("required");
    expect(need.evidence).toContain("with an EIN");
    expect(einLabel(need.status)).toBe("EIN required");
  });

  it("keeps silence as not stated instead of claiming no EIN is needed", () => {
    const need = einNeed({
      summaryText: "Up to $10,000 for small retail shops in Ohio.",
      prerequisites: ["A for-profit business in Ohio"],
    });
    expect(need.status).toBe("not_stated");
    expect(need.evidence).toBeNull();
    expect(einLabel(need.status)).toBe("EIN not stated");
  });

  it("reads an explicit no-EIN rule from the listing", () => {
    expect(einNeed({ summaryText: "No EIN needed to apply. Open to sole proprietors." })).toEqual({
      status: "not_required",
      evidence: "No EIN needed to apply.",
    });
    expect(einNeed({ prerequisites: ["Sole proprietors may apply without an EIN."] }).status).toBe(
      "not_required",
    );
    expect(einNeed({ summaryText: "An EIN is not required for this program." }).status).toBe(
      "not_required",
    );
  });
});

describe("base facts and documents a grant names", () => {
  it("names the info a real directory row states", () => {
    const record = {
      title: "Ulster County Entrepreneur Employment Grant",
      prerequisites: [
        "A for-profit business with five or fewer employees, counting the owners",
        "A full SAM.gov registration with a Unique Entity ID; the process can start before the deadline",
      ],
      geographicScope: {
        level: "local_county",
        allowedStates: ["NY"],
        allowedCounties: ["Ulster County"],
      },
    };
    const info = infoNeeds(record, { includeSam: true });
    expect(info.map((item) => item.key)).toEqual(
      expect.arrayContaining(["uei", "employees", "location"]),
    );
    expect(infoNeeds(record).map((item) => item.key)).not.toContain("uei");
    const employees = info.find((item) => item.key === "employees");
    expect(employees?.label).toBe("How many people you employ");
    expect(employees?.evidence).toContain("five or fewer employees");
    expect(employees?.evidence).not.toBeNull();
  });

  it("keeps AutoGrant-written documents apart from files the founder uploads", () => {
    const needs = grantNeeds(
      {
        title: "Example Grant",
        prerequisites: ["Submit a W-9 form and your latest business tax return."],
        requiredDocuments: ["w9", "business_plan"],
      },
      {
        requiredDocuments: [
          {
            type: "project_narrative",
            label: "Project Narrative",
            noticeTitle: "Project Narrative",
          },
          { type: "budget_justification", label: "Budget Justification" },
        ],
        bom: {
          userRequiredEvidence: [
            {
              evidenceId: "ev-1",
              name: "Certificate of Insurance",
              category: "license_permit",
              isMandatory: true,
              reason: "Required for site work.",
              autoMatchVaultTag: "insurance_certificate",
            },
          ],
          administrativeRequirements: [
            {
              id: "a1",
              category: "attachment",
              label: "Required document: W-9",
              requirement: "Submit a W-9.",
              evidenceQuote: "Submit a W-9.",
            },
          ],
          guidelinesUrl: "https://example.org/notice",
        },
      },
    );

    const written = needs.documents.filter((item) => item.kind === "write");
    const uploads = needs.documents.filter((item) => item.kind === "upload");
    expect(written.map((item) => item.name)).toEqual(["Project Narrative", "Budget Justification"]);
    expect(written.every((item) => item.source === "notice")).toBe(true);
    expect(written.every((item) => item.mandatory)).toBe(true);

    const uploadNames = uploads.map((item) => item.name);
    expect(uploadNames).toContain("Certificate of insurance");
    expect(uploadNames).toContain("W-9 form");
    expect(uploadNames).toContain("Business tax return");
    expect(uploadNames).toContain("Business plan");
    // A W-9 named by the record and by the notice is still one file.
    expect(uploadNames.filter((name) => name === "W-9 form")).toHaveLength(1);
    // AutoGrant-written documents never appear in the upload list.
    expect(uploadNames).not.toContain("Project Narrative");
    const w9 = uploads.find((item) => item.key === "w9");
    expect(w9?.evidence).toContain("Submit a W-9");
  });

  it("does not invent files when the grant names none", () => {
    const needs = grantNeeds({
      title: "Simple Prize",
      summaryText: "A $1,000 prize for a small shop. Apply online.",
    });
    expect(needs.documents.filter((item) => item.kind === "upload")).toEqual([]);
    expect(needs.ein.status).toBe("not_stated");
  });

  it("shows only upload files on public preview cards, never eligibility rules", () => {
    const rows = directoryPreviewPrograms("2026-12-15");
    const philly = rows.find((row) => row.id === "philly-catalyst-fund");
    expect(philly?.documents).toEqual(
      expect.arrayContaining([
        "Business plan",
        "Financial statement (profit and loss or balance sheet)",
        "Business tax return",
      ]),
    );
    // Prerequisites like "Be a for-profit business" are not documents.
    expect(philly?.documents?.join(" ")).not.toMatch(/for-profit/i);

    const ulster = rows.find((row) => row.id === "ulster-county-entrepreneur-employment-grant");
    expect(ulster?.ein_status).toBe("not_stated");
    expect(ulster?.info_needs ?? []).not.toEqual(
      expect.arrayContaining(["SAM.gov registration (UEI)"]),
    );
    expect(ulster?.documents).not.toEqual(expect.arrayContaining(["SAM.gov registration record"]));
  });

  it("hides SAM.gov needs in the UI and keeps them available to the backend", () => {
    const record = { requiredDocuments: ["sam_registration_record"] };
    expect(
      grantNeeds(record).documents.some((item) => item.key === "sam_registration_record"),
    ).toBe(false);
    expect(
      grantNeeds(record, null, { includeSam: true }).documents.some(
        (item) => item.key === "sam_registration_record",
      ),
    ).toBe(true);
  });
});

describe("EIN flows into the eligibility screen", () => {
  const pool = (over: Partial<UnifiedGrant> = {}): UnifiedGrant => ({
    id: "ein-check",
    poolTier: "foundation",
    title: "Main Street small business grant",
    funderName: "Example Fund",
    funderType: "private_foundation",
    awardFloor: 1_000,
    awardCeiling: 5_000,
    deadline: "Rolling",
    isRolling: true,
    costSharingRequired: false,
    eligibleEntityTypes: ["for_profit"],
    demographicSetAsides: [],
    geographicScope: { level: "national" },
    applicationMethod: "online_portal",
    directApplyUrl: "https://example.org/apply",
    isFreeToApply: true,
    summaryText: "A small grant for a retail shop.",
    ...over,
  });
  const owner = {
    entity_type: "LLC",
    location: "Cedar Rapids, IA 52401",
    months_in_business: 24,
    employee_count: 2,
  };

  it("blocks a founder with no EIN only when the listing asks for one", () => {
    const needsEin = grantFromPool(
      pool({
        prerequisites: ["A registered business with an EIN"],
        summaryText: "A small grant for a retail shop with an EIN.",
      }),
      "BC",
    );
    expect(needsEin.screen?.requiresEin).toBe(true);
    const blocked = draftVerdict(
      needsEin,
      owner,
      { hasEin: false, hasUei: true, ownerType: "none" },
      "small retail shop",
    );
    expect(blocked.status).toBe("blocked");
    expect(blocked.code).toBe("needs_ein");

    const silent = grantFromPool(pool(), "BC");
    expect(silent.screen?.requiresEin).toBeUndefined();
    const open = draftVerdict(
      silent,
      owner,
      { hasEin: false, hasUei: true, ownerType: "none" },
      "small retail shop",
    );
    expect(open.status).toBe("eligible");
  });

  it("carries the listing's summary, prerequisites and document keys into the studio grant", () => {
    const grant = grantFromPool(
      pool({
        prerequisites: ["A registered business with an EIN"],
        summaryText: "A small grant for a retail shop with an EIN.",
        requiredDocuments: ["w9"],
        costSharingRequired: true,
      }),
      "BC",
    );
    expect(grant.prerequisites).toEqual(["A registered business with an EIN"]);
    expect(grant.requiredDocuments).toEqual(["w9"]);
    expect(grant.summaryText).toContain("with an EIN");
    const needs = grantNeeds({
      title: grant.title,
      summaryText: grant.summaryText,
      prerequisites: grant.prerequisites,
      requiredDocuments: grant.requiredDocuments,
      costSharingRequired: grant.costSharingRequired,
      screen: grant.screen,
    });
    expect(needs.ein.status).toBe("required");
    expect(needs.documents.some((item) => item.name === "W-9 form")).toBe(true);
    expect(needs.info.some((item) => item.key === "match")).toBe(true);
  });
});

describe("documentNeeds order", () => {
  it("lists notice-written documents before upload files", () => {
    const needs = documentNeeds(
      { requiredDocuments: ["photo_id", "business_plan"] },
      { requiredDocuments: [{ type: "executive_summary", label: "Executive Summary" }] },
    );
    expect(needs.map((item) => item.kind)).toEqual(["write", "upload", "upload"]);
    expect(needs.map((item) => item.name)).toEqual([
      "Executive Summary",
      "Photo ID",
      "Business plan",
    ]);
  });
});
