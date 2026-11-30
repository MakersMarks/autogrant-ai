export type LinkedApplication = { grantId: string; grantTitle: string };

/**
 * Resolves the tracker rows that share a grant id. Title lookup is deliberately many-to-one:
 * a grant can have more than one saved application, and showing only the first would mislabel it.
 */
export function linkedApplicationTitles(
  grantId: string | undefined,
  applications: readonly LinkedApplication[],
): string[] {
  if (!grantId) return [];
  return [
    ...new Set(
      applications
        .filter((application) => application.grantId === grantId)
        .map((application) => application.grantTitle),
    ),
  ];
}
