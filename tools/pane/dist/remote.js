const FIELDS = "MESSAGE,MESSAGE_ID,JOB_TYPE,JOB_RESULT,INVOCATION_ID,_SYSTEMD_INVOCATION_ID,_PID";
export const HELLO = "connected";
const CURSOR = /^[A-Za-z0-9=;_-]+$/;
const RUNNING = new Set(["activating", "active", "reloading", "deactivating"]);
export function lookCommand(unit) {
    return `date +%s; systemctl show --timestamp=unix --property=ActiveState,InactiveExitTimestamp,InvocationID ${unit}`;
}
export function journalCommand(unit, from) {
    return `echo ${HELLO}; exec journalctl --follow --output=json --output-fields=${FIELDS} --unit=${unit} --lines=all ${startingAt(from)}`;
}
function startingAt(from) {
    if ("since" in from)
        return `--since=@${from.since}`;
    if (!CURSOR.test(from.after))
        throw new Error("the journal gave a cursor with characters no cursor has; not passing it to a shell");
    return `--after-cursor='${from.after}'`;
}
export function parseLook(output) {
    const [clock = "", ...lines] = output.split("\n");
    if (!/^\d+$/.test(clock))
        return undefined;
    const now = Number(clock);
    const property = (name) => lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1)
        ?? "";
    const since = /^@(\d+)$/.exec(property("InactiveExitTimestamp"))?.[1];
    const run = property("InvocationID");
    if (!RUNNING.has(property("ActiveState"))
        || run === ""
        || since === undefined)
        return { run: undefined, since: undefined, now };
    return { run, since: Number(since), now };
}
//# sourceMappingURL=remote.js.map