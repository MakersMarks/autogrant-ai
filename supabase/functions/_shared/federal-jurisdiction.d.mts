export type FederalGeographicScope = {
  level: "state_specific" | "local_county";
  allowedStates: string[];
  allowedCities?: string[];
  allowedCounties?: string[];
  restriction: "state" | "city" | "county";
  basis: string;
};

export type StoredGeographicScope = {
  level?: string;
  allowedStates?: string[];
  allowedCities?: string[];
  allowedCounties?: string[];
};

export declare const STATE_NAME_BY_CODE: Readonly<Record<string, string>>;
export declare const STATE_NAMES: Readonly<Record<string, string>>;
export declare function decodeText(value: string | null | undefined): string;
export declare function statesNamedInText(input: string | null | undefined): string[];
export declare function federalGeographicScope(input: {
  title?: string | null | undefined;
  summary?: string | null | undefined;
  eligibilityNotes?: string | null | undefined;
}): FederalGeographicScope | null;
export declare function mergeGeographicScopes(
  stored: StoredGeographicScope | null | undefined,
  derived: FederalGeographicScope | null | undefined,
): StoredGeographicScope | null;
