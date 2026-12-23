# git-hooks

Git hooks that catch the mistakes agents make quietly. Plain POSIX `sh`, no
build. They lean on [`gh`](https://cli.github.com) and
[`cog`](https://docs.cocogitto.io), and stand aside when either is missing.

| Hook                                     | What it does                                         |
| ---------------------------------------- | ---------------------------------------------------- |
| [`hooks/commit-msg`](./hooks/commit-msg) | Refuses a message that is not a Conventional Commit. |
| [`hooks/pre-push`](./hooks/pre-push)     | Refuses to push a branch whose PR is already merged. |

[Enabling them](#enabling-it) is one git setting for both.

## commit-msg: Conventional Commits

Our history reads as `type(scope): what changed`. The hook keeps it that way:

```
  Refusing to commit: this message is not a Conventional Commit.

      added forge audit identity

  It has to look like this, with a space after the colon:

      type(scope): what changed
  ...
```

[`cog`](https://docs.cocogitto.io) decides what counts, so the format is not
ours to maintain. It is the package `cocogitto` in nixpkgs and in Homebrew.

It lives in `commit-msg` and not in `pre-commit`, because git has no message
yet when `pre-commit` runs.

- **Where it applies.** Only in repositories whose `origin` is
  `github.com/madeit-build`. Somebody else's repository, or one with no remote,
  hears nothing.
- **What it leaves alone.** Merges, `fixup!`, `squash!` and `amend!` commits, and
  the message `git revert` writes.
- **When it cannot check.** Without `cog`, or when `cog` itself breaks, the
  commit goes through with one line saying it was not checked.
- **Skipping it.** `git commit --no-verify`. An agent, meaning `MADEIT_AGENT` is
  set, is told to fix the message and is not shown this. Only the words change.

It cannot see a commit that GitHub writes. A squash merge takes its message from
the pull request, which is why the `pr-title` workflow checks titles.

The tests are real commits checked by the real `cog`, so running them needs it:

```bash
bash src/git-hooks/test/commit-msg_test.sh
```

## pre-push: merged-PR guard

An agent opens a PR, the PR gets merged, and the agent keeps committing to the
same branch. Nothing complains. The branch still exists, `git push` succeeds,
and GitHub accepts commits onto a merged PR's head branch without a word. The
PR is closed, so it never picks the commits up: the work is stranded off main
and stays that way until someone notices by eye. The expensive version is a
later branch cut from a main that silently lacks the work, quietly reverting it.

The hook asks `gh` whether the branch being pushed already has a merged PR, and
refuses the push if it does, naming the PR and what to do instead:

```
  Refusing to push: PR #10 for 'feat/box-chat-openwebui' is already MERGED.

  Commits pushed here will not reach the base branch. The merged PR will
  not pick them up, and this work will be silently left behind.

  Cut a fresh branch off an up-to-date main and move the work over:
  ...
```

### Enabling it

`core.hooksPath` points git at a directory of hooks. From this directory:

```bash
git config --global core.hooksPath "$(pwd)/hooks"
```

Drop `--global` to enable it for a single repo.

To scope it to one work area instead of the whole machine, give the work area a
`.gitconfig` that sets `core.hooksPath`, and conditionally include it from
`~/.gitconfig`:

```ini
[includeIf "gitdir/i:~/code/<work-area>/"]
  path = ~/code/<work-area>/.gitconfig
```

Two things worth knowing before setting this globally:

- `core.hooksPath` **replaces** the hooks directory, it does not add to it. A
  repo relying on its own `.git/hooks` stops running them. Point
  `core.hooksPath` at one directory and keep every hook there together.
- A tool that installs hooks by writing into `.git/hooks` (husky, pre-commit,
  lefthook) is silently disabled by it.

Verify it resolved, from inside a repo you expect it to cover:

```bash
git config --get core.hooksPath
```

### Overriding it

For the rare deliberate push to a merged branch:

```bash
ALLOW_MERGED_PR_PUSH=1 git push
```

`git push --no-verify` also works, but it skips every hook, not just this one.
The error message names the variable, so the escape hatch is discoverable at the
moment it is needed.

An agent gets a different ending. When `MADEIT_AGENT` is set, which the
agent-utilities plugin does, the message leaves the variable out and says to
leave a deliberate push to the owner. Only the words change: the override works
the same for both.

### It fails open

A global hook that breaks unrelated repos gets uninstalled, so this one is built
to be invisible wherever it does not apply. It exits 0 and stays silent when
there is no `gh`, no auth, no network, no remote, a non-GitHub remote, a
detached HEAD, or the branch is `main` or `master`. A false negative costs
nothing. A false positive blocks real work.

It only spends the `gh` call (roughly 600ms) when the remote looks like GitHub
and the branch could plausibly have a PR. Everything else bails in about 40ms.

Known gap: the check keys off the remote URL, so a URL rewritten by an
`insteadOf` rule to a host that does not look like GitHub skips the check. That
is the safe direction to be wrong in.
