export interface Entry {
    readonly text: string;
    readonly run: string;
    readonly cursor: string;
    readonly begins: boolean;
    readonly result: string | undefined;
}
/** journald sends a message holding control characters as an array of bytes, and one over its size limit as null. */
export declare function messageText(message: unknown): string;
/** Colors survive. Anything else that could move the cursor, set a title or reach the clipboard does not. */
export declare function printable(text: string): string;
export declare function parseEntry(line: string): Entry | undefined;
//# sourceMappingURL=journal.d.ts.map