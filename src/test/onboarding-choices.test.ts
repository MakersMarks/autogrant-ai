import { describe, expect, it } from "vitest";

import { LEGAL_ENTITY_OPTIONS } from "@/lib/legal-entity";
import {
  ENTITY_CHOICES,
  STAGE_CHOICES,
  lifecycleStageOptions,
  isChoiceTagged,
  toggleChoiceTag,
} from "@/lib/onboarding-choices";

describe("shared onboarding choices", () => {
  it("offers exactly the legal entity values the profile normalizer accepts", () => {
    expect(ENTITY_CHOICES.map((choice) => choice.value)).toEqual([...LEGAL_ENTITY_OPTIONS]);
  });

  it("keeps a lifecycle value saved by the older intake list selectable", () => {
    expect(lifecycleStageOptions("Idea / Pre-Launch")).toEqual(
      STAGE_CHOICES.map((choice) => choice.value),
    );
    expect(lifecycleStageOptions("Operating business")[0]).toBe("Operating business");
    expect(lifecycleStageOptions("")).toEqual(STAGE_CHOICES.map((choice) => choice.value));
  });

  it("toggles a choice together with its legacy alias in both directions", () => {
    expect(isChoiceTagged(["Women-Owned"], "Woman-Owned")).toBe(true);
    expect(toggleChoiceTag(["Women-Owned", "Existing Certification"], "Woman-Owned")).toEqual([
      "Existing Certification",
    ]);
    expect(toggleChoiceTag(["HubZone / Low-Income Area"], "SBA HUBZone")).toEqual([]);
    expect(toggleChoiceTag(["Women-Owned"], "Woman-Owned")).toEqual([]);
  });
});
