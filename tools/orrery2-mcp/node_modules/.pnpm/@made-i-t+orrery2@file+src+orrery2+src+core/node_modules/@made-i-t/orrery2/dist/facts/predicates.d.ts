export declare const PREDICATES: {
    readonly is: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly on: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly platform: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly requires: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly requisite: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly "binds-to": {
        readonly object: "id";
        readonly relation: true;
    };
    readonly "part-of": {
        readonly object: "id";
        readonly relation: true;
    };
    readonly wants: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly after: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly starts: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly schedule: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly description: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly exec: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly "runs-as": {
        readonly object: "value";
        readonly relation: false;
    };
    readonly lifecycle: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly "restart-if-changed": {
        readonly object: "value";
        readonly relation: false;
    };
    readonly "stop-if-changed": {
        readonly object: "value";
        readonly relation: false;
    };
    readonly "reload-if-changed": {
        readonly object: "value";
        readonly relation: false;
    };
    readonly fingerprint: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly "declared-in": {
        readonly object: "id";
        readonly relation: true;
    };
    readonly skipped: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly health: {
        readonly object: "value";
        readonly relation: false;
    };
    readonly checks: {
        readonly object: "id";
        readonly relation: true;
    };
    readonly note: {
        readonly object: "value";
        readonly relation: false;
    };
};
export type Predicate = keyof typeof PREDICATES;
export declare const isRelation: (predicate: Predicate) => boolean;
//# sourceMappingURL=predicates.d.ts.map