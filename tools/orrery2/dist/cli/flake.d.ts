export type ChosenBy = "named" | "environment" | "directory";
export interface Choice {
    ref: string;
    by: ChosenBy;
}
export declare function filled(setting: string | undefined): string | null;
export declare function configuredFlake(argument: string | undefined, env: Record<string, string | undefined>): string | null;
export declare function chooseFlake(named: string | undefined, env: Record<string, string | undefined>): Choice;
export declare const flakeName: (choice: Choice) => string;
export declare const CHOSEN_BY: Record<ChosenBy, string>;
export declare const noFlake: (choice: Choice) => string;
export declare function noSnapshot(choice: Choice): string;
//# sourceMappingURL=flake.d.ts.map