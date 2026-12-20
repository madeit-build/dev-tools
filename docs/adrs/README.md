# Architecture decision records

One file per decision, named `YYYY-MM-DD-<topic>.md`, matching `docs/specs/`.

**An accepted ADR is immutable.** A changed decision gets a new ADR that
supersedes the old one. The old one gains a `Superseded by` line and nothing
else about it is edited.

An ADR is for a decision with alternatives that constrains work not yet
written. A design scoped to one tool belongs in `docs/specs/`.

State the measurement, not the intuition.

## Index

| ADR                                                                                                                           | Status   |
| ----------------------------------------------------------------------------------------------------------------------------- | -------- |
| [Anatomy of a shared package](2026-11-25-anatomy-of-a-shared-package.md)                                                      | Accepted |
| [Telemetry: the SDK encodes, we post](2026-12-16-telemetry-the-sdk-encodes-and-we-post.md)                                    | Accepted |
| [Arbiter: the refusal is ours, and fetch carries the request](2026-12-17-arbiter-the-refusal-is-ours-and-fetch-carries-it.md) | Accepted |
| [Log: the text scrub's rules are ours](2026-12-18-log-the-text-scrub-rules-are-ours.md)                                       | Accepted |
| [MCP servers: the plugin registers them, the machine fills the options](2026-12-20-mcp-servers-the-plugin-registers-them.md)  | Accepted |
