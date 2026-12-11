import { describe, expect, it } from "vitest";

import { createPdf, type PackageDocument } from "@/lib/application-package";

const prose = [
  "Acme Bakery requests $10,000 from the Main Street Grant to buy a second oven and train one baker.",
  "Our neighborhood has one bakery for every 4,000 residents, and demand exceeds our current capacity by 30 percent.",
  "We will install the oven, cross-train two staff, and open four additional hours each week.",
  "The project will serve 2,000 more customers in the first year and add two part-time jobs.",
  "The $12,000 project cost includes the oven and installation, with $2,000 in owner equity.",
  "Acme is ready to start within 30 days, and the Main Street Grant's focus on neighborhood business growth matches this expansion.",
].join("\n\n");

describe("executive summary PDF", () => {
  it("uses Times, has one clean title, and adds no date or page footer", () => {
    const document: PackageDocument = {
      fileName: "Executive Summary.pdf",
      suppressTitleBlock: true,
      sections: [{ title: "Executive Summary", body: prose }],
    };

    const bytes = createPdf(document, {
      fontFamily: "times",
      fontSize: 11,
      margin: 72,
      pageNumbers: false,
    });
    const text = new TextDecoder().decode(bytes);

    expect(text).toContain("/BaseFont /Times-Roman");
    expect(text).toContain("(Executive Summary)");
    expect(text).not.toContain("Prepared");
    expect(text).not.toContain("Page 1 of 1");
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it("keeps a 500-word summary on one page", () => {
    const body = Array.from({ length: 500 }, (_, index) => `word${index % 20}`).join(" ");
    const bytes = createPdf(
      {
        fileName: "Executive Summary.pdf",
        suppressTitleBlock: true,
        sections: [{ title: "Executive Summary", body }],
      },
      { fontFamily: "times", fontSize: 11, margin: 72, pageNumbers: false },
    );
    const text = new TextDecoder().decode(bytes);

    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });
});
