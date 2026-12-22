export type Command =
  | { do: "open"; target: string }
  | { do: "watch"; target: string; thenClose: boolean }
  | { do: "doctor" }
  | { do: "help" }
  | { do: "usage"; why: string };

// fleet-deploy's own list. systemd would wait forever on a name that is not in it. The name also
// reaches a remote shell, so nothing outside this list may.
const HOSTS = ["box", "cerberus", "vik"];

export const USAGE = `pane: a Rex pane that follows a long job, beside the pane you are in

  pane deploy <host>         open a pane that follows <host>'s deploy
  pane watch deploy <host>   follow it right here, without a pane
  pane doctor                check what pane needs, likeliest problem first`;

export function readCommand(args: readonly string[]): Command {
  const [first, ...rest] = args;
  if (first === undefined) return { do: "usage", why: "say what to follow" };
  if (["--help", "-h", "help"].includes(first)) return { do: "help" };
  if (first === "doctor" && rest.length === 0) return { do: "doctor" };
  if (first === "deploy")
    return withHost(rest, (target) => ({ do: "open", target }));
  if (first === "watch" && rest[0] === "deploy") {
    const thenClose = rest.at(-1) === "--then-close";
    return withHost(rest.slice(1, thenClose ? -1 : undefined), (target) => ({
      do: "watch",
      target,
      thenClose,
    }));
  }
  return { do: "usage", why: "not something pane can follow" };
}

function withHost(
  args: readonly string[],
  build: (target: string) => Command,
): Command {
  const [host, ...extra] = args;
  if (host === undefined) return { do: "usage", why: "which host?" };
  if (extra.length > 0) return { do: "usage", why: "one host at a time" };
  if (!HOSTS.includes(host))
    return {
      do: "usage",
      why: `${host} is not a host we deploy. Those are: ${HOSTS.join(", ")}`,
    };
  return build(host);
}
