export type BusinessStage = "pre_launch" | "early_business" | "established";

export type StageOption =
  | "Idea / Pre-Launch Founder"
  | "Early Business"
  | "Established Operating Business";

export const STAGE_OPTION_VALUES = [
  "Idea / Pre-Launch Founder",
  "Early Business",
  "Established Operating Business",
] as const;

/** True only for the stage-selector labels, never for a legal entity. */
export function isStageOptionValue(value: string | null | undefined): boolean {
  return (STAGE_OPTION_VALUES as readonly string[]).includes(value?.trim() ?? "");
}

/**
 * The app has two different concepts that used to be conflated:
 * a legal entity ("Sole Proprietor / Creator") and a lifecycle stage
 * ("Idea / Pre-Launch"). Only this helper decides which workspace stage a
 * saved lifecycle belongs to.
 */
export function businessStageFromLifecycle(
  lifecycle: string | null | undefined,
): BusinessStage | null {
  const value = lifecycle?.trim() ?? "";
  if (!value) return null;
  if (/pre.?launch|idea|not yet operating/iu.test(value)) {
    return "pre_launch";
  }
  if (
    /early.business|early.stage|new startup|under 1 year|1 year or less|one year or less|(?:within|up to) (?:1|one) year/iu.test(
      value,
    )
  )
    return "early_business";
  if (/established|operating|growth|scale|more than (?:1|one) year/iu.test(value))
    return "established";
  return null;
}

/** The value used by the workspace's stage selector. Never save this as entity_type. */
export function stageOptionForStage(stage: BusinessStage | null | undefined): StageOption {
  if (stage === "pre_launch") return "Idea / Pre-Launch Founder";
  if (stage === "early_business") return "Early Business";
  return "Established Operating Business";
}
