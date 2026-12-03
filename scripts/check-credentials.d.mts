export type CheckStatus = "pass" | "fail" | "warn" | "skip";
export type CredentialGroupId = "openrouter" | "lovable" | "supabase";

export interface CredentialCheck {
  name: string;
  status: CheckStatus;
  detail: string;
  /** A catalog check that passes without any credential. */
  public?: boolean;
}

export interface CredentialGroup {
  id: CredentialGroupId;
  title: string;
  credential: string;
  checks: CredentialCheck[];
}

export interface CredentialReport {
  groups: CredentialGroup[];
  summary: {
    /** Credential-only passes; public catalog checks are counted separately. */
    passed: number;
    credentialPassed: number;
    publicPassed: number;
    failed: number;
    warnings: number;
    skipped: number;
  };
}

export interface RunCredentialChecksOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  live?: boolean;
  groups?: CredentialGroupId[];
}

export interface LoadEnvOptions {
  env?: Record<string, string | undefined>;
  readFile?: (path: string) => Record<string, string>;
  cwd?: string;
}

export declare const OPENROUTER_BASE_URL: string;
export declare const LOVABLE_BASE_URL: string;
export declare const DEFAULT_DRAFT_MODEL: string;
export declare const DEFAULT_COPILOT_MODEL: string;
export declare const LOVABLE_FALLBACK_MODEL: string;

export declare function readEnvFile(path: string): Record<string, string>;
export declare function loadEnv(options?: LoadEnvOptions): Record<string, string>;
export declare function supabaseProjectRef(url: string): string | null;
export declare function jwtClaims(token: string): Record<string, unknown> | null;
export declare function supabaseKeyKind(
  key: string,
):
  | "missing"
  | "publishable"
  | "secret"
  | "legacy-anon"
  | "legacy-service-role"
  | "legacy-jwt"
  | "unknown";
export declare function normalizeSupabaseKeyPaste(key: string): {
  value: string;
  issues: string[];
};
export declare function supabaseAuthHeaders(key: string): Record<string, string>;
export declare function modelEntries(
  payload: unknown,
): Array<Record<string, unknown> & { id: string }>;
export declare function findModel(
  payload: unknown,
  id: string,
): (Record<string, unknown> & { id: string }) | null;
export declare function modelSupportsImage(entry: unknown): boolean;
export declare function modelContextWindow(entry: unknown): number | null;
export declare function runCredentialChecks(
  options?: RunCredentialChecksOptions,
): Promise<CredentialReport>;
export declare function formatCredentialReport(
  report: CredentialReport,
  options?: { sources?: string[] },
): string;
