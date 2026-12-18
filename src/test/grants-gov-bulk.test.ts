import { describe, expect, it } from "vitest";
import {
  isSmallBusinessOpportunity,
  parseBulkXml,
  parseRecord,
  staleGrantIds,
  toSiteGrant,
} from "../../scripts/grants-gov-bulk.mjs";

const TODAY = "2026-12-05";

const xml = `<Grants>
<OpportunitySynopsisDetail_1_0>
<OpportunityID>123</OpportunityID>
<OpportunityTitle>Rural Small Business Grant</OpportunityTitle>
<OpportunityNumber>USDA-2027-01</OpportunityNumber>
<AgencyName>USDA</AgencyName>
<PostingDate>2026-11-01</PostingDate>
<ClosingDate>2027-03-01</ClosingDate>
<AwardCeiling>50000</AwardCeiling>
<AwardFloor>5000</AwardFloor>
<FundingInstrumentType>G</FundingInstrumentType>
<EligibleApplicants>23</EligibleApplicants>
<Description>A grant for small businesses in rural counties.</Description>
</OpportunitySynopsisDetail_1_0>
<OpportunitySynopsisDetail_1_0>
<OpportunityID>456</OpportunityID>
<OpportunityTitle>Vehicle Procurement Contract</OpportunityTitle>
<AgencyName>GSA</AgencyName>
<ClosingDate>2027-01-15</ClosingDate>
<FundingInstrumentType>PC</FundingInstrumentType>
<EligibleApplicants>13</EligibleApplicants>
<Description>Procurement contract.</Description>
</OpportunitySynopsisDetail_1_0>
<OpportunityForecastDetail_1_0>
<OpportunityID>789</OpportunityID>
<OpportunityTitle>Loan Guarantee Program</OpportunityTitle>
<AgencyName>SBA</AgencyName>
<ClosingDate>2027-02-01</ClosingDate>
<FundingInstrumentType>G</FundingInstrumentType>
<EligibleApplicants>13</EligibleApplicants>
<Description>Low-interest loan guarantee for small businesses.</Description>
</OpportunityForecastDetail_1_0>
</Grants>`;

describe("Grants.gov bulk extract", () => {
  it("parses synopsis and forecast records with amounts and close dates", () => {
    const records = parseBulkXml(xml);
    expect(records).toHaveLength(3);
    const grant = records[0]!;
    expect(grant).toMatchObject({
      id: "123",
      title: "Rural Small Business Grant",
      agency: "USDA",
      closingDate: "2027-03-01",
      postingDate: "2026-11-01",
      awardCeiling: 50000,
      awardFloor: 5000,
      instrument: "G",
      eligibleCodes: ["23"],
    });
  });

  it("keeps small-business grants and drops contracts and loan programs", () => {
    const records = parseBulkXml(xml);
    expect(records.map((record) => record.id)).toEqual(["123", "456", "789"]);
    const kept = records
      .filter((record) => isSmallBusinessOpportunity(record, TODAY))
      .map((record) => record.id);
    expect(kept).toEqual(["123"]);
  });

  it("drops closed opportunities and government-only funding", () => {
    const closed = parseRecord(`
      <OpportunityID>1</OpportunityID><OpportunityTitle>Closed</OpportunityTitle>
      <ClosingDate>2026-01-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>13</EligibleApplicants>`);
    expect(isSmallBusinessOpportunity(closed!, TODAY)).toBe(false);

    const govOnly = parseRecord(`
      <OpportunityID>2</OpportunityID><OpportunityTitle>State agencies only</OpportunityTitle>
      <ClosingDate>2027-01-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>01</EligibleApplicants>`);
    expect(isSmallBusinessOpportunity(govOnly!, TODAY)).toBe(false);
  });

  it("keeps code 23 small-business notices and code 22 other for-profits", () => {
    const small = parseRecord(`
      <OpportunityID>4</OpportunityID><OpportunityTitle>Defense prototyping grant</OpportunityTitle>
      <AgencyName>Department of Defense</AgencyName>
      <ClosingDate>2027-02-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>23</EligibleApplicants>
      <Description>Prototype work for small businesses.</Description>`);
    expect(isSmallBusinessOpportunity(small!, TODAY)).toBe(true);
    expect(toSiteGrant(small!).eligible_entity_types).toEqual(["for_profit"]);

    const other = parseRecord(`
      <OpportunityID>5</OpportunityID><OpportunityTitle>Commercialization grant</OpportunityTitle>
      <ClosingDate>2027-02-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>22</EligibleApplicants>
      <Description>A grant for for-profit organizations.</Description>`);
    expect(isSmallBusinessOpportunity(other!, TODAY)).toBe(true);
  });

  it("keeps unrestricted funding only when the notice names business work", () => {
    const business = parseRecord(`
      <OpportunityID>6</OpportunityID><OpportunityTitle>Small business innovation challenge</OpportunityTitle>
      <ClosingDate>2027-02-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>99</EligibleApplicants>
      <Description>Open to any entity; small business teams may apply.</Description>`);
    expect(isSmallBusinessOpportunity(business!, TODAY)).toBe(true);

    const research = parseRecord(`
      <OpportunityID>7</OpportunityID><OpportunityTitle>University research consortium</OpportunityTitle>
      <ClosingDate>2027-02-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>99</EligibleApplicants>
      <Description>Open to any entity for basic research.</Description>`);
    expect(isSmallBusinessOpportunity(research!, TODAY)).toBe(false);
  });

  it("keeps a grant whose wording explicitly rules out loans", () => {
    const record = parseRecord(`
      <OpportunityID>3</OpportunityID><OpportunityTitle>Equipment Grant</OpportunityTitle>
      <ClosingDate>2027-01-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>13</EligibleApplicants>
      <Description>No loan or equity is required; this is a grant.</Description>`);
    expect(isSmallBusinessOpportunity(record!, TODAY)).toBe(true);
  });

  it("maps a kept record to a site_grants row the app can draft from", () => {
    const grant = parseBulkXml(xml)[0]!;
    const row = toSiteGrant(grant, "2026-12-05T00:00:00.000Z");
    expect(row.id).toBe("grantsgov-123");
    expect(row.pool_tier).toBe("federal");
    expect(row.eligible_entity_types).toEqual(["for_profit"]);
    expect(row.eligible_states).toEqual([]);
    expect(row.deadline).toBe("2027-03-01");
    expect(row.directory_only).toBe(false);
    expect(row.direct_apply_url).toContain("grants.gov/search-results-detail/123");
  });

  it("stores the state named by the notice instead of marking every row national", () => {
    const alaska = parseRecord(`
      <OpportunityID>9</OpportunityID>
      <OpportunityTitle>2026 Alaska Marine Education and Training Mini-Grant Program</OpportunityTitle>
      <ClosingDate>2028-05-01</ClosingDate><FundingInstrumentType>G</FundingInstrumentType>
      <EligibleApplicants>22</EligibleApplicants>
      <Description>Proposed projects must be conducted in Alaska.</Description>`);
    const row = toSiteGrant(alaska!, "2026-12-05T00:00:00.000Z");
    expect(row.eligible_states).toEqual(["AK"]);
    expect(row.geographic_restriction).toBe("state");
    expect(row.geographic_scope).toMatchObject({ level: "state_specific", allowedStates: ["AK"] });
  });

  it("finds old extract rows that must be removed", () => {
    expect(staleGrantIds(["grantsgov-1", "grantsgov-2", "grantsgov-3"], ["grantsgov-2"])).toEqual([
      "grantsgov-1",
      "grantsgov-3",
    ]);
  });
});
