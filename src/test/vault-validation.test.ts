import { describe, expect, it } from "vitest";
import { inferVaultSlotKey, resolveVaultSlotKey, validateVaultFile } from "@/lib/grants";

const PDF = "application/pdf";
describe("vault upload rules", () => {
  it("maps document filenames to matching evidence slots", () => {
    expect(inferVaultSlotKey("Business_Plan_Final.pdf")).toBe("business_plan");
    expect(inferVaultSlotKey("IRS_CP575_EIN.pdf")).toBe("ein");
    expect(inferVaultSlotKey("Drivers-License.jpg")).toBe("photo_id");
    expect(inferVaultSlotKey("Partner_Letter_of_Support.pdf")).toBe("support_letter");
    expect(inferVaultSlotKey("Founder_Resume.pdf")).toBe("founder_resume");
    expect(inferVaultSlotKey("Pilot_Milestone_Metrics.pdf")).toBe("milestone_metric");
    expect(resolveVaultSlotKey("chat-upload-old-id", "Founder Passport.pdf")).toBe("photo_id");
    expect(resolveVaultSlotKey("manually-selected-slot", "A different file.pdf")).toBe(
      "manually-selected-slot",
    );
    expect(resolveVaultSlotKey("financial_statement--a1b2c3d4", "A different file.pdf")).toBe(
      "financial_statement",
    );
  });

  it("accepts a PDF under 15MB", () =>
    expect(validateVaultFile({ name: "a.pdf", type: PDF, size: 1000 })).toBeNull());
  it("accepts a DOCX", () =>
    expect(
      validateVaultFile({
        name: "a.docx",
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: 1000,
      }),
    ).toBeNull());
  it("accepts TXT, MD, CSV, RTF, JPG, and PNG evidence", () => {
    expect(validateVaultFile({ name: "notes.txt", type: "text/plain", size: 1000 })).toBeNull();
    expect(validateVaultFile({ name: "notes.md", type: "text/markdown", size: 1000 })).toBeNull();
    expect(validateVaultFile({ name: "metrics.csv", type: "text/csv", size: 1000 })).toBeNull();
    expect(validateVaultFile({ name: "metrics.csv", type: "text/plain", size: 1000 })).toBeNull();
    expect(
      validateVaultFile({ name: "notes.rtf", type: "application/rtf", size: 1000 }),
    ).toBeNull();
    expect(validateVaultFile({ name: "photo.jpg", type: "image/jpeg", size: 1000 })).toBeNull();
    expect(validateVaultFile({ name: "photo.png", type: "image/png", size: 1000 })).toBeNull();
  });
  it("accepts a supported extension when the browser reports application/octet-stream", () => {
    expect(
      validateVaultFile({ name: "scan.pdf", type: "application/octet-stream", size: 1000 }),
    ).toBeNull();
    expect(
      validateVaultFile({ name: "financials.xlsx", type: "application/octet-stream", size: 1000 }),
    ).toBeNull();
  });
  it("accepts ODF and HTML documents", () => {
    expect(
      validateVaultFile({
        name: "narrative.odt",
        type: "application/vnd.oasis.opendocument.text",
        size: 1000,
      }),
    ).toBeNull();
    expect(
      validateVaultFile({
        name: "financials.ods",
        type: "application/vnd.oasis.opendocument.spreadsheet",
        size: 1000,
      }),
    ).toBeNull();
    expect(
      validateVaultFile({
        name: "pitch.odp",
        type: "application/vnd.oasis.opendocument.presentation",
        size: 1000,
      }),
    ).toBeNull();
    expect(
      validateVaultFile({ name: "saved-notice.html", type: "text/html", size: 1000 }),
    ).toBeNull();
  });
  it("accepts XLSX and PPTX office documents", () => {
    expect(
      validateVaultFile({
        name: "financials.xlsx",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        size: 1000,
      }),
    ).toBeNull();
    expect(
      validateVaultFile({
        name: "pitch.pptx",
        type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        size: 1000,
      }),
    ).toBeNull();
  });
  it("rejects a file whose extension does not match its claimed MIME type", () =>
    expect(
      validateVaultFile({
        name: "financials.xlsx",
        type: "application/pdf",
        size: 1000,
      }),
    ).toBeTypeOf("string"));
  it("rejects mismatched MIME types", () =>
    expect(validateVaultFile({ name: "a.pdf", type: "image/png", size: 1000 })).toBeTypeOf(
      "string",
    ));
  it("rejects .doc files", () =>
    expect(validateVaultFile({ name: "a.doc", type: "application/msword", size: 1000 })).toBeTypeOf(
      "string",
    ));
  it("rejects files over 15MB", () =>
    expect(validateVaultFile({ name: "a.pdf", type: PDF, size: 15 * 1024 * 1024 + 1 })).toMatch(
      /15MB/,
    ));
  it("rejects an empty file instead of storing an unreadable document", () => {
    expect(validateVaultFile({ name: "CP_575_G.pdf", type: PDF, size: 0 })).toMatch(/empty/i);
    expect(validateUpload({ name: "CP_575_G.pdf", type: PDF, size: 0 } as File).valid).toBe(false);
  });
});
import { validateVaultFile as validateUpload } from "@/lib/vault";
describe("main vault uploader", () => {
  const f = (type: string, size = 1000) =>
    ({
      type,
      size,
      name:
        type === "image/jpeg"
          ? "photo.jpg"
          : type === "image/png"
            ? "photo.png"
            : type === "text/csv"
              ? "metrics.csv"
              : "file",
    }) as File;
  it("accepts JPG and PNG photos of documents", () => {
    expect(validateUpload(f("image/jpeg")).valid).toBe(true);
    expect(validateUpload(f("image/png")).valid).toBe(true);
    expect(validateUpload(f("text/csv")).valid).toBe(true);
  });
  it("still rejects GIFs and files over 15MB", () => {
    expect(validateUpload(f("image/gif")).valid).toBe(false);
    expect(validateUpload(f("image/png", 15 * 1024 * 1024 + 1)).valid).toBe(false);
  });
});
