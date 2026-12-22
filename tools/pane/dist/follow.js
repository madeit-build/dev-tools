import { parseEntry, printable } from "./journal.js";
const RETRY_MS = 3_000;
// A connection that ends sooner than this without a line of log is a refusal, not contact.
const HELD_MS = 5_000;
export async function followDeploys(watched, world, limits) {
    const { target, unit, from } = watched;
    const { say } = world;
    let lastContact = world.now();
    const outOfPatience = () => world.now() - lastContact >= limits.patienceMs;
    const lost = () => {
        say(`pane: gave up on reaching ${from}. That says nothing about the deploy itself. Try: pane doctor`);
        return "lost";
    };
    let look = await world.look();
    if (look === undefined)
        say(`pane: no answer from ${from} yet, still trying`);
    while (look === undefined) {
        if (outOfPatience())
            return lost();
        await world.sleep(RETRY_MS);
        look = await world.look();
    }
    lastContact = world.now();
    say(`pane: watching ${unit} on ${from}, ${look.run === undefined ? "not running yet, waiting for the next deploy" : "running now"}`);
    let run = look.run;
    let where = { since: look.since ?? look.now };
    let dropped = false;
    const show = (entry) => {
        if (run === undefined && entry.begins)
            run = entry.run;
        if (entry.run !== run)
            return undefined;
        if (entry.result === undefined) {
            say(printable(entry.text));
            return undefined;
        }
        run = undefined;
        if (entry.result === "done") {
            say(`pane: the ${target} deploy worked`);
            return "worked";
        }
        say(`pane: the ${target} deploy FAILED (${printable(entry.result)}). Still watching, so the next try shows here`);
        return undefined;
    };
    for (;;) {
        const began = world.now();
        let connected = false;
        for await (const line of world.stream(where)) {
            connected = true;
            if (dropped)
                say(`pane: connected again to ${from}`);
            dropped = false;
            const entry = parseEntry(line);
            if (entry === undefined)
                continue;
            lastContact = world.now();
            where = { after: entry.cursor };
            const outcome = show(entry);
            if (outcome !== undefined)
                return outcome;
        }
        if (connected && world.now() - began >= HELD_MS)
            lastContact = world.now();
        if (outOfPatience())
            return lost();
        if (!dropped)
            say(`pane: lost the connection to ${from}, trying again`);
        dropped = true;
        await world.sleep(RETRY_MS);
    }
}
//# sourceMappingURL=follow.js.map