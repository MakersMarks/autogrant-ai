import { describe, expect, it } from "vitest";
// The scanner is a plain node script, so it carries no type declarations.
// @ts-expect-error -- untyped .mjs module
import { readGrants } from "../../scripts/foundation-leads.mjs";

const xml = `
<ReturnTypeCd>990PF</ReturnTypeCd>
<GrantOrContributionPdDurYrGrp>
  <RecipientBusinessName><BusinessNameLine1Txt>ACME LLC</BusinessNameLine1Txt></RecipientBusinessName>
  <GrantOrContributionPurposeTxt>EQUIPMENT</GrantOrContributionPurposeTxt>
  <Amt>2500</Amt>
</GrantOrContributionPdDurYrGrp>
<GrantOrContributionPdDurYrGrp>
  <RecipientBusinessName><BusinessNameLine1Txt>BOYS AND GIRLS CLUB</BusinessNameLine1Txt></RecipientBusinessName>
  <RecipientFoundationStatusTxt>501(C)(3)</RecipientFoundationStatusTxt>
  <GrantOrContributionPurposeTxt>YOUTH</GrantOrContributionPurposeTxt>
  <Amt>10000</Amt>
</GrantOrContributionPdDurYrGrp>
`;

describe("990-PF grant list", () => {
  it("reads the recipient, purpose and amount", () => {
    const rows = readGrants(xml);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ recipient: "ACME LLC", amount: 2500, purpose: "EQUIPMENT" });
  });

  it("separates a business from a charity", () => {
    const rows = readGrants(xml);
    expect(rows[0].looksLikeBusiness).toBe(true);
    expect(rows[1].looksLikeBusiness).toBe(false);
  });

  it("gives nothing from a return with no grants", () => {
    expect(readGrants("<ReturnTypeCd>990PF</ReturnTypeCd>")).toEqual([]);
  });
});
