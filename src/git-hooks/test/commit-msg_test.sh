#!/usr/bin/env bash
# The Conventional Commits check: which messages it refuses, and what it says to whom.
# Every case is a real `git commit`, checked by the real cog.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
HOOKS="$(cd "$HERE/../hooks" && pwd -P)"
OURS="https://github.com/madeit-build/example.git"
SKIP="git commit --no-verify"
fails=0
ok() { printf 'ok: %s\n' "$1"; }
bad() { printf 'FAIL: %s\n' "$1"; sed 's/^/      | /' "$SCRATCH/out"; fails=$((fails + 1)); }

command -v cog >/dev/null || { echo "FAIL: these tests need cog (cocogitto) on PATH"; exit 1; }

SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
: >"$SCRATCH/out"

# Whoever runs this suite has their own git settings, and maybe an agent's marker.
unset MADEIT_AGENT GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
# The empty home is a case of its own: cog looks there for a name, and dies without one.
mkdir "$SCRATCH/home"
export HOME="$SCRATCH/home" XDG_CONFIG_HOME="$SCRATCH/home" GIT_CONFIG_GLOBAL="$SCRATCH/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name Test
git config --global user.email test@example.invalid
git config --global init.defaultBranch main
git config --global core.hooksPath "$HOOKS"

# repo <name> [origin url] -- a repository with one commit in it.
repo() {
  git init -q "$SCRATCH/$1"
  [ -z "${2:-}" ] || git -C "$SCRATCH/$1" remote add origin "$2"
  git -C "$SCRATCH/$1" commit -q --no-verify --allow-empty -m start
}
# commit <repo> <message> [NAME=value...]
commit() {
  local where="$SCRATCH/$1" message="$2"
  shift 2
  env "$@" git -C "$where" commit -q --allow-empty -m "$message" >"$SCRATCH/out" 2>&1
}
passes() { if commit "$2" "$3" "${@:4}" && [ ! -s "$SCRATCH/out" ]; then ok "$1"; else bad "$1"; fi; }
refuses() {
  local before after
  before="$(git -C "$SCRATCH/$2" rev-parse HEAD)"
  if commit "$2" "$3" "${@:4}"; then bad "$1"; return; fi
  after="$(git -C "$SCRATCH/$2" rev-parse HEAD)"
  if [ "$before" = "$after" ] && grep -q "Refusing to commit" "$SCRATCH/out"; then ok "$1"; else bad "$1"; fi
}
says() { if grep -qF -- "$2" "$SCRATCH/out"; then ok "$1"; else bad "$1"; fi; }
never_says() { if grep -qF -- "$2" "$SCRATCH/out"; then bad "$1"; else ok "$1"; fi; }

repo ours "$OURS"

for type in build chore ci docs feat fix perf refactor revert style test; do
  passes "the type $type" ours "$type: a change"
done
passes "a scope" ours "fix(git-hooks): a change"
passes "a breaking change" ours "feat(api)!: a change"
passes "a body and a footer" ours $'feat: a change\n\nWhy it matters.\n\nBREAKING CHANGE: the old way is gone'

refuses "a plain sentence" ours "added forge audit identity"
says "and it shows the message" "added forge audit identity"
says "and what the shape is" "type(scope): what changed"
says "and the types to pick from" "build, chore, ci, docs, feat, fix, perf, refactor, revert, style, test"
says "and tells a person how to skip it" "$SKIP"
refuses "a type we do not use" ours "feature: a change"
says "and it names the type" "\"feature\" is not one of the types"
refuses "no space after the colon" ours "feat:a change"
refuses "nothing after the colon" ours "feat: "

refuses "a plain sentence from an agent" ours "added a thing" MADEIT_AGENT=claude-code
says "which is told to fix the message" "Fix the message"
never_says "and is not shown how to skip it" "--no-verify"
refuses "an empty MADEIT_AGENT is a person's" ours "added a thing" MADEIT_AGENT=
says "and gets a person's answer" "$SKIP"
passes "a good message from an agent" ours "fix: a change" MADEIT_AGENT=claude-code

# The two commands the refusal offers have to work.
# offered <pattern> -- the command it printed that matches.
offered() { sed -n "s/^ *\\(git commit .*$1.*\\)\$/\\1/p" "$SCRATCH/out"; }
last() { git -C "$SCRATCH/ours" log -1 --format=%B; }
LONG=$'added a thing\n\nwith a long body'
refuses "a message with a body" ours "$LONG"
fix="$(offered "-e -F")"
as_it_is="$(offered "--no-verify")"
(cd "$SCRATCH/ours" && sh -c "$as_it_is --allow-empty -q") >"$SCRATCH/again" 2>&1
if [ "$(last)" = "$LONG" ]; then ok "the command to commit it as it is works"; else bad "the command to commit it as it is works"; fi
(cd "$SCRATCH/ours" && GIT_EDITOR="sed -i.bak '1s/^/feat: /'" sh -c "$fix --allow-empty -q") >"$SCRATCH/again" 2>&1
if [ "$(last)" = "feat: $LONG" ]; then ok "the command to fix it works"; else bad "the command to fix it works"; fi

# What git writes itself.
passes "a fixup" ours "fixup! feat: a change"
passes "a squash" ours "squash! feat: a change"
passes "an amend" ours "amend! feat: a change"
runs() {
  local name="$1"
  shift
  if "$@" >"$SCRATCH/out" 2>&1; then ok "$name"; else bad "$name"; fi
}
echo zero >"$SCRATCH/ours/undone"
git -C "$SCRATCH/ours" add undone
passes "a change to revert" ours "feat: a change to undo"
# git revert skips this hook. A revert finished by hand, as after a conflict, does not.
for name in "a revert" "a revert of a revert"; do
  git -C "$SCRATCH/ours" revert --no-commit HEAD
  runs "$name finished by hand" git -C "$SCRATCH/ours" commit -q --no-edit
done
git -C "$SCRATCH/ours" branch side
passes "a commit to merge into" ours "feat: on main"
git -C "$SCRATCH/ours" switch -q side
passes "a commit to merge" ours "feat: on side"
runs "git merge" git -C "$SCRATCH/ours" merge -q --no-edit main
passes "a second commit to merge" ours "feat: more on side"
git -C "$SCRATCH/ours" switch -q main
runs "git merge with words of its own" git -C "$SCRATCH/ours" merge -q -m "side comes home" side

# What an editor leaves in the file: comments, and with -v the whole diff.
echo one >"$SCRATCH/ours/file"
git -C "$SCRATCH/ours" add file
edit() { GIT_EDITOR="sh -c '{ echo \"$1\"; cat \"\$0\"; } >\"\$0.new\" && mv \"\$0.new\" \"\$0\"'" git -C "$SCRATCH/ours" commit -q -v >"$SCRATCH/out" 2>&1; }
if edit "added a file"; then bad "a plain sentence typed in an editor"; else ok "a plain sentence typed in an editor"; fi
never_says "and no comment is quoted as the message" "Please enter"
if edit "feat: a file"; then ok "a good message typed in an editor"; else bad "a good message typed in an editor"; fi
echo two >"$SCRATCH/ours/file"
git -C "$SCRATCH/ours" add file
edit "" && bad "leaving the editor with nothing typed"
says "leaving the editor with nothing typed calls the commit off" "Aborting commit due to empty commit message"
never_says "and not because of us" "Refusing to commit"
git -C "$SCRATCH/ours" commit -q -m "feat: two"
commit ours "" && bad "an empty message"
says "an empty message is left for git to refuse" "Aborting commit due to empty commit message"
never_says "without a word from us" "Refusing to commit"

# Where it does not apply it is silent.
repo ssh "git@github.com:madeit-build/example.git"
repo theirs "https://github.com/somebody/example.git"
repo lookalike "https://github.com/somebody/madeit-build.git"
repo lonely
refuses "our repository over SSH" ssh "added a thing"
passes "somebody else's repository" theirs "added a thing"
passes "somebody else's repository named after us" lookalike "added a thing"
passes "a repository with no origin" lonely "added a thing"

git -C "$SCRATCH/ours" worktree add -q "$SCRATCH/tree" -b tree
refuses "a worktree of our repository" tree "added a thing"

# The rules are the same in every repository of ours, whatever it holds.
repo odd "$OURS"
printf '[commit_types]\nwip = { changelog_title = "WIP" }\n' >"$SCRATCH/odd/cog.toml"
refuses "a type that only the repository's cog.toml allows" odd "wip: a change"

# Unable to check is not a reason to refuse, but it is never silent.
mkdir "$SCRATCH/bin" "$SCRATCH/broken"
ln -s "$(command -v git)" "$SCRATCH/bin/git"
for tool in sh sed head cat dirname; do ln -s "$(command -v "$tool")" "$SCRATCH/bin/$tool"; done
cp -R "$SCRATCH/bin/." "$SCRATCH/broken"
printf '#!/bin/sh\nexit 101\n' >"$SCRATCH/broken/cog"
chmod +x "$SCRATCH/broken/cog"
if commit ours "added a thing" PATH="$SCRATCH/bin"; then ok "without cog the commit goes through"; else bad "without cog the commit goes through"; fi
says "and it says the message was not checked" "not checked"
if commit ours "added a thing" PATH="$SCRATCH/broken"; then ok "with a broken cog the commit goes through"; else bad "with a broken cog the commit goes through"; fi
says "and it says so too" "not checked"
passes "without cog, somebody else's repository hears nothing" theirs "added a thing" PATH="$SCRATCH/bin"

[ "$fails" = "0" ] && echo "PASS: commit-msg Conventional Commits check"
exit "$fails"
