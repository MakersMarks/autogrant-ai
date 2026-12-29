import assert from "node:assert/strict";
import test from "node:test";

import { extractRequiredDocuments } from "../supabase/functions/_shared/required-documents.mjs";

test("an explicit required-documents list is read first and keeps page wording", () => {
  const text = [
    "2027 Small Business Growth Grant Guidelines",
    "Required documents:",
    "- Business plan",
    "- Two years of financial statements",
    "- Copy of your W-9",
    "- Pitch deck (optional)",
    "Applicants must submit a certificate of insurance with the application.",
    "Describe the project you will fund with this grant.",
  ].join("\n");
  assert.deepEqual(extractRequiredDocuments(text), [
    "Business plan",
    "Two years of financial statements",
    "Copy of your W-9",
    "Certificate of insurance",
  ]);
});

test("questions, negated asks and optional asks never become required documents", () => {
  const text = [
    "Offered by Example Fund",
    "For-profit small businesses in Iowa may apply.",
    "Awards up to $5,000.",
    "Applications are due March 15, 2027.",
    "No application fee is required.",
    "Do I need a W-9 to apply?",
    "Do I need to submit a W-9?",
    "Do I need to submit a business plan?",
    "Is a business license required to apply?",
    "You may need a business license.",
    "A resale certificate is not required.",
    "Business plans are optional and not required.",
    "Required documents:",
    "- Business license",
    "- Resale certificate",
  ].join("\n");
  assert.deepEqual(extractRequiredDocuments(text), ["Business license", "Resale certificate"]);
});

test("a document in both an explicit list and prose is listed once", () => {
  const text = [
    "Submit a W-9 with your application.",
    "Submit a business plan with your application.",
    "Required documents:",
    "1. Signed W-9",
    "2. Business plan",
    "3. Commercial lease",
    "4. Written authorization for representatives",
  ].join("\n");
  assert.deepEqual(extractRequiredDocuments(text), [
    "Signed W-9",
    "Business plan",
    "Commercial lease",
    "Written authorization for representatives",
  ]);
});

test("a bulletless list under an explicit heading keeps the funder's sentences", () => {
  const text = [
    "Reimbursement Requirements",
    "Reimbursements are processed after all required documentation and approvals are completed. To receive reimbursement , the grantee will submit:",
    "Copies of receipts showing proof of payment.",
    "Release of Lien from all contractors that completed grant-funded work.",
    "All receipts must be submitted to GRDC staff within 120 days from the completion of construction.",
  ].join("\n");
  assert.deepEqual(extractRequiredDocuments(text), [
    "Copies of receipts showing proof of payment",
    "Release of Lien from all contractors that completed grant-funded work",
  ]);
});

test("a list stops before an eligibility rule and never reads it as a document", () => {
  const text = [
    "Step 3: Submit Your Application",
    "Include the following:",
    "Completed application and participation agreement",
    "Project description, sketches, and before photos",
    "Contractor bid (must include evidence of insurance/bonding)",
    "Proof of payment (choose one):",
    "A lien waiver from the contractor",
    "If self-performing work, only material costs are eligible",
  ].join("\n");
  assert.deepEqual(extractRequiredDocuments(text), [
    "Completed application and participation agreement",
    "Project description, sketches, and before photos",
    "Contractor bid (must include evidence of insurance/bonding)",
    "Proof of payment (choose one)",
    "Lien waiver from the contractor",
  ]);
});

test("prose asks are read only with required context and named files", () => {
  assert.deepEqual(
    extractRequiredDocuments(
      "If you are a tenant, you must include a copy of the lease and written approval from the owner. Only need Facade Grant Staff Team approval.",
    ),
    ["Written approval from the owner", "Copy of the lease"],
  );
  assert.deepEqual(
    extractRequiredDocuments(
      "At the six month mark and/or completion of the project, the business must submit an update on progress with proper documentation such as pictures, receipts, invoices and if necessary updated budget showing current expenditures.",
    ),
    ["Pictures", "Receipts", "Invoices"],
  );
  assert.deepEqual(
    extractRequiredDocuments(
      "Supporting documentation (P&L statements, sales tax reports, POS summaries, etc.) will be required.",
    ),
    ["P&L statements", "Sales tax reports"],
  );
});

test("reimbursement-stage paperwork is not listed as an application upload", () => {
  assert.deepEqual(
    extractRequiredDocuments(
      "Applicants must cover costs upfront (with proof of funds) and then submit invoices, receipts and any cancelled checks for reimbursement.",
    ),
    [],
  );
  assert.deepEqual(
    extractRequiredDocuments(
      "Reimbursement will be issued after project completion, inspection, and approval by the Town of Bath Façade Grant Committee. The applicant must submit copies of all paid invoices with receipts to the Town of Bath before receiving funds.",
    ),
    [],
  );
  assert.deepEqual(
    extractRequiredDocuments(
      "Submit invoices, receipts and any cancelled checks with your application.",
    ),
    ["Invoices", "Receipts", "Cancelled checks"],
  );
  assert.deepEqual(
    extractRequiredDocuments(
      "Must provide your most recent Balance Sheet and Profit & Loss Financial Documents. Awardees will be required to provide receipts or invoices for the funds allocated.",
    ),
    ["Balance Sheet"],
  );
});

test("documents the funder sends to the applicant are not applicant uploads", () => {
  assert.deepEqual(
    extractRequiredDocuments(
      "Submit your reimbursement request within 30 days after the activity ends. With your letter of approval, you will receive the required documents, including the STEP invoice template and instructions on the proof of activity and payment needed for reimbursement.",
    ),
    [],
  );
});

test("a title or hub line with only a business license mention yields nothing without an ask", () => {
  assert.deepEqual(
    extractRequiredDocuments(
      "Have an active City of Seattle Business License. Each business location, owner, or identifier (like EIN, SSN, UBI number, Business License number, home, and/or business address) can only submit one application.",
    ),
    [],
  );
});

test("ineligible-use lists, certification notes and requirement lists are read correctly", () => {
  const text = [
    "• Asbestos and other hazardous materials abatement Ineligible uses of funds include the following:",
    "• Permit fees, service fees and insurance",
    "• Landscaping",
    "Application Requirements",
    "Detailed description of project, including scope of work, cost estimate(s), rendering(s), proposed material(s), etc.",
    "Evidence of ownership or owner’s permission",
    "Current Conway Downtown Partnership member",
    "Note: Failure to submit the required documentation will result in non-reimbursement",
    "Reimbursement Requirements",
    "To receive your grant reimbursement you must present the following to the CDP:",
    "Current Conway Downtown Partnership member",
    "Proof of payment for project expenses including tools, materials, and labor",
    "Note: Failure to submit the required documentation will result in non-reimbursement",
  ].join("\n");
  const docs = extractRequiredDocuments(text);
  assert.equal(docs.includes("Permit fees, service fees and insurance"), false);
  assert.equal(docs.some((doc) => /Failure to submit/u.test(doc)), false);
  assert.ok(docs.includes("Evidence of ownership or owner’s permission"));
  assert.ok(
    docs.includes("Proof of payment for project expenses including tools, materials, and labor"),
  );
});

test("named forms on their own line and encoded punctuation are cleaned", () => {
  const text = [
    "Required documents:",
    "- SBA Form 413 Personal Financial Statement",
    "- SBA Form 912 Statement of Personal History",
    "- SBA Form 1624",
    "- Contractor&apos;s final invoice",
  ].join("\n");
  assert.deepEqual(extractRequiredDocuments(text), [
    "SBA Form 413 Personal Financial Statement",
    "SBA Form 912 Statement of Personal History",
    "SBA Form 1624",
    "Contractor's final invoice",
  ]);
});

test("a silent page returns nothing and the list is capped", () => {
  assert.deepEqual(extractRequiredDocuments(""), []);
  assert.deepEqual(
    extractRequiredDocuments(
      "For-profit small businesses may apply. Awards up to $5,000. Applications close March 15, 2027.",
    ),
    [],
  );
  const many = [
    "Required documents:",
    "- W-9",
    "- Business plan",
    "- Business license",
    "- Financial statements",
    "- Tax return",
    "- Lease agreement",
    "- Certificate of insurance",
    "- Vendor quote",
    "- Pitch deck",
    "- Photo ID",
    "- Resumes",
    "- Letters of support",
    "- Bank statement",
    "- Credit report",
    "- Budget worksheet",
  ].join("\n");
  assert.equal(extractRequiredDocuments(many).length, 12);
  assert.equal(extractRequiredDocuments(many, { max: 3 }).length, 3);
});
