import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
/** Which pane is ours, by id. Losing it only means a finished pane is not reused, so a damaged file reads as empty. */
export function fileMemory(path) {
    return {
        read: () => {
            try {
                const value = JSON.parse(readFileSync(path, "utf8"));
                if (typeof value !== "object" || value === null || Array.isArray(value))
                    return {};
                return Object.fromEntries(Object.entries(value).filter((pair) => typeof pair[1] === "string"));
            }
            catch {
                return {};
            }
        },
        write: (panes) => {
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, `${JSON.stringify(panes, null, 2)}\n`);
        },
    };
}
//# sourceMappingURL=memory.js.map