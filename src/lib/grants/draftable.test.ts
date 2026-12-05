import { describe, expect, it } from "vitest";
import { corporateRegistry } from "./sources/corporate-registry";
import { localRegistry } from "./sources/local-registry";
import { stateRegistry } from "./sources/state-registry";
import { grantApplicationUrl, isDraftableGrant } from "./draftable";

const registries = [
  ["corporate", corporateRegistry],
  ["state", stateRegistry],
  ["local", localRegistry],
] as const;

/**
 * Repayable records are kept in the registry as guard fixtures: the feed policy
 * rejects them before selection, and tests assert that rejection. Any other
 * undraftable record would reach a listing with nothing to draft against.
 */
const GUARD_FIXTURE_IDS = new Set(["ia-ieda-pocr", "ia-ieda-demonstration-fund"]);

describe("catalogue draftability", () => {
  for (const [name, registry] of registries) {
    it(`holds only draftable programs in the ${name} registry`, () => {
      const unexpected = registry
        .filter((grant) => !isDraftableGrant(grant) && !GUARD_FIXTURE_IDS.has(grant.id))
        .map((grant) => `${grant.id} (${grant.title})`);
      expect(unexpected, `Undraftable ${name} entries`).toEqual([]);
    });
  }

  it("keeps the known guard fixtures repayable, so the feed policy blocks them", () => {
    const all = [...corporateRegistry, ...stateRegistry, ...localRegistry];
    for (const id of GUARD_FIXTURE_IDS) {
      const grant = all.find((entry) => entry.id === id);
      expect(grant, `guard fixture ${id}`).toBeDefined();
      expect(grant?.requiresRepayment === true || grant?.isDilutive === true).toBe(true);
    }
  });

  it("reads the application URL in fallback order", () => {
    expect(
      grantApplicationUrl({
        officialApplicationUrl: "https://example.org/apply",
        directApplyUrl: "https://example.org/program",
      }),
    ).toBe("https://example.org/apply");
    expect(grantApplicationUrl({ directApplyUrl: "https://example.org/program" })).toBe(
      "https://example.org/program",
    );
    expect(grantApplicationUrl({ directApplyUrl: "javascript:alert(1)" })).toBe("");
    expect(grantApplicationUrl({})).toBe("");
  });

  it("rejects programs AutoGrant cannot carry to a package", () => {
    const complete = {
      title: "Example Small Business Grant",
      funderName: "Example Foundation",
      summaryText: "A non-dilutive grant for small businesses in Example County.",
      directApplyUrl: "https://example.org/apply",
    };
    expect(isDraftableGrant(complete)).toBe(true);
    expect(isDraftableGrant({ ...complete, directApplyUrl: undefined })).toBe(false);
    expect(isDraftableGrant({ ...complete, funderName: "" })).toBe(false);
    expect(isDraftableGrant({ ...complete, title: "  " })).toBe(false);
    expect(isDraftableGrant({ ...complete, summaryText: "" })).toBe(false);
    expect(isDraftableGrant({ ...complete, summaryText: "", prerequisites: [] })).toBe(false);
    // A short description is enough when the funder states what it requires.
    expect(
      isDraftableGrant({ ...complete, summaryText: "Microgrant.", prerequisites: ["Budget"] }),
    ).toBe(true);
    expect(isDraftableGrant({ ...complete, requiresRepayment: true })).toBe(false);
    expect(isDraftableGrant({ ...complete, isDilutive: true })).toBe(false);
  });
});
