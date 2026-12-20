# MCP servers: the plugin registers them, the machine fills the options

**Status:** accepted
**Date:** 2026-12-20

## Context

The dev-tools plugin ships `orrery2-mcp`, the first MCP server among our own
tools. A server on the agent's PATH is not a server the agent has: something
has to tell Claude Code to start it, and with what. More servers will follow,
so the first registration sets the pattern.

Orrery's server needs one value that differs by machine: the checkout of the
fleet's flake. It reads snapshots of that flake and nothing else, and a tool
cannot name another flake.

Measured on Claude Code 2.1.353, with a throwaway plugin installed into an
empty configuration directory:

- A plugin's `.mcp.json` is read by `claude plugin validate`, which lists the
  server and the environment it is given.
- `claude plugin install` succeeds with an option unset and with no prompt.
  It prints the option's name and takes `--config KEY=VALUE`.
- The documentation does not say what an unset option becomes in a server's
  environment.

## Decision

1. **The plugin that ships a server registers it**, in `plugin/.mcp.json`,
   started from `${CLAUDE_PLUGIN_ROOT}/bin`. Installing the plugin is the
   whole registration. No machine keeps a hand-written entry.
2. **A value that differs by machine is a plugin option** (`userConfig`),
   passed to the server in its environment. It is never a path written into
   the registration, and never a file in whatever project is open.
3. **An option is never required, and a server starts without it.** Its tools
   then answer with the name of the option to fill. An empty value, blanks
   and an unexpanded placeholder all count as unset.
4. **A secret is a `sensitive` option**, which Claude Code keeps in the
   machine's credential store. None exists yet.

Who is calling, what proves it, and what they may do:

- **Identity:** the Claude Code process of the account that installed the
  plugin, over stdio. Nothing listens on a socket.
- **Authentication:** none beyond the operating system's: only that account
  starts the server and holds its pipes.
- **Authorization:** set by the machine's owner through the option, and by
  the server, which only reads. An open project cannot change either.

## Alternatives

- **A project's own `.mcp.json`, with the flake as `.`** The server would
  exist only in sessions opened in the flake's repository, and questions
  about the fleet come up everywhere else. The project would also choose
  what the server reads, and each worktree is a different flake to orrery.
- **An environment variable in the user's settings, expanded by the
  registration.** It works, and it is a second place to configure a plugin
  that already has one. An unset variable also leaves a warning on every
  `claude mcp list`.
- **A required option.** A machine with no checkout of the flake would hold a
  half-configured plugin for the sake of one server among several tools.
- **Exit when unconfigured.** Claude Code marks the server failed in every
  session and does not retry. The agent learns nothing about why, where a
  tool's answer tells it what to ask its owner for.
- **`claude mcp add` on each machine.** The manual step the plugin exists to
  remove.

## Consequences

- The server's tools are named `mcp__plugin_dev-tools_orrery__<tool>`.
- Every session on a machine with the plugin starts the server. One that is
  not wanted is turned off in `/mcp`, and the plugin stays on.
- The plugin's smoke test starts each registered server with its options
  unfilled and asks for its tools, so a registration that cannot start does
  not release.
- A snapshot is still taken by somebody: `orrery2 snapshot <flake>`. The
  server says so when there is none.
