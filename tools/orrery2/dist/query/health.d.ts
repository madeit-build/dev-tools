import { type Id } from "../facts";
import { type Answer, type View } from "./view";
export type Status = "ok" | "warn" | "fail";
export interface HealthRow {
    check: Id;
    status: Status;
    inferred: boolean;
    at: string;
}
export declare function healthOf(v: View, unit: Id): {
    status: Status | null;
    checks: HealthRow[];
};
export interface RedCheck {
    check: Id;
    status: Status;
    about: Id[];
}
export interface RedGroup {
    shared: Id | null;
    section: string | null;
    sharedStatus: Status | null;
    checks: RedCheck[];
}
export declare function whyRed(v: View, host: string): Answer<RedGroup>;
export declare function dark(v: View, host: string): Answer<{
    unit: Id;
}>;
//# sourceMappingURL=health.d.ts.map