export declare const REPAYABLE_PROGRAM_IDS: ReadonlySet<string>;
export declare function isNonDilutiveText(text: string | undefined): boolean;
export declare function isNonDilutiveTitle(title: string): boolean;
export declare function isNonDilutiveProgramId(id: string): boolean;
export declare function isRepayableGrant(grant: { id: string; title: string }): boolean;
