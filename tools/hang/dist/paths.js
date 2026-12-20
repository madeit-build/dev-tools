import { realpath } from "node:fs/promises";
import { glob } from "tinyglobby";
import { redactPaths } from "./redact.js";
/** True only if `candidate` resolves to `root` itself or something beneath it. */
export async function insideRoot(candidate, root) {
    try {
        const real = await realpath(candidate);
        return real === root || real.startsWith(`${root}/`);
    }
    catch {
        return false;
    }
}
export async function expand(patterns, root) {
    const matches = await glob(patterns, {
        cwd: root,
        absolute: true,
        dot: false,
    });
    const safe = [];
    for (const match of matches) {
        if (await insideRoot(match, root))
            safe.push(match);
        else
            process.stderr.write(`hang: refusing path outside the project root: ${redactPaths(match)}\n`);
    }
    return safe.sort();
}
//# sourceMappingURL=paths.js.map