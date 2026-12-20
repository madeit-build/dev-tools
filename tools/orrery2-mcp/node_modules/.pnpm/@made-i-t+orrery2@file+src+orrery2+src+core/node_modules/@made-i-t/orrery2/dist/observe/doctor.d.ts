import { type Fact } from "../facts";
export interface Observed {
    facts: Fact[];
    problems: string[];
}
export declare const NO_CHECKS = "the run holds no checks";
export interface Sink extends Observed {
    complete: boolean;
    unread: number;
}
export declare function readSink(text: string, host: string, at: string): Sink;
//# sourceMappingURL=doctor.d.ts.map