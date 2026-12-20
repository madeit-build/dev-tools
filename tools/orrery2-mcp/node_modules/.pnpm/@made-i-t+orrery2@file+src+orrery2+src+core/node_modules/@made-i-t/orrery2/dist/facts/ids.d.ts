import type { Id } from "./fact";
export declare const KINDS: readonly ["unit", "check", "vhost", "port", "datastore", "fleet", "host", "module", "identity"];
export type Kind = (typeof KINDS)[number];
export declare const fleetId: () => Id;
export declare const hostId: (name: string) => Id;
export declare const moduleId: (repoPath: string) => Id;
export declare const unitId: (host: string, unit: string) => Id;
export declare const checkId: (host: string, section: string, label: string) => Id;
export interface ParsedId {
    kind: Kind;
    host: string | null;
    name: string;
}
export declare function parseId(id: Id): ParsedId;
export declare function isId(value: unknown): value is Id;
//# sourceMappingURL=ids.d.ts.map