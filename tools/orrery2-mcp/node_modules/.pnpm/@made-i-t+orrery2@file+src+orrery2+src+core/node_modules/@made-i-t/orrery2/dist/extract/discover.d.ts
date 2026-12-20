export type HostKind = "nixos" | "darwin";
export interface HostRef {
    name: string;
    kind: HostKind;
}
export type Evaluator = (flakeRef: string, attrPath: string, apply?: string) => Promise<string[] | null>;
export declare function discoverHosts(flakeRef: string, evaluate?: Evaluator): Promise<HostRef[]>;
//# sourceMappingURL=discover.d.ts.map