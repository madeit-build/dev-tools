#!/usr/bin/env bash
# The merged-PR guard: which pushes it refuses, and what it says to whom.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
HOOK="$HERE/../hooks/pre-push"
GITHUB="git@github.com:example/example.git"
SHA="1111111111111111111111111111111111111111"
NONE="0000000000000000000000000000000000000000"
OVERRIDE="ALLOW_MERGED_PR_PUSH"
fails=0
ok() { printf 'ok: %s\n' "$1"; }
bad() { printf 'FAIL: %s\n' "$1"; sed 's/^/      | /' "$SCRATCH/out"; fails=$((fails + 1)); }

SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT

# A gh that knows one merged pull request, #7, for the branch `merged`.
mkdir "$SCRATCH/bin"
cat >"$SCRATCH/bin/gh" <<'FAKE'
#!/bin/sh
case "$*" in *"--head merged "*) echo 7 ;; esac
FAKE
chmod +x "$SCRATCH/bin/gh"

# push <url> <local sha> <remote ref> [NAME=value...] -- prints the exit status.
# Neither variable is inherited: whoever runs this suite has their own.
push() {
  local url="$1" sha="$2" ref="$3"
  shift 3
  printf 'refs/heads/x %s %s %s\n' "$sha" "$ref" "$NONE" |
    env -u MADEIT_AGENT -u "$OVERRIDE" PATH="$SCRATCH/bin:$PATH" "$@" "$HOOK" origin "$url" >"$SCRATCH/out" 2>&1
  echo $?
}
passes() {
  local name="$1"
  shift
  if [ "$(push "$@")" = "0" ] && [ ! -s "$SCRATCH/out" ]; then ok "$name"; else bad "$name"; fi
}
refuses() {
  local name="$1"
  shift
  if [ "$(push "$@")" = "1" ] && grep -q "PR #7 for 'merged' is already MERGED" "$SCRATCH/out"; then ok "$name"; else bad "$name"; fi
}
says() { if grep -q -- "$2" "$SCRATCH/out"; then ok "$1"; else bad "$1"; fi; }
never_says() { if grep -q -- "$2" "$SCRATCH/out"; then bad "$1"; else ok "$1"; fi; }

passes "a branch with no merged PR" "$GITHUB" "$SHA" refs/heads/fresh
passes "deleting a merged branch" "$GITHUB" "$NONE" refs/heads/merged
passes "a tag" "$GITHUB" "$SHA" refs/tags/merged
passes "main" "$GITHUB" "$SHA" refs/heads/main
passes "a remote that is not GitHub" "ssh://git.example.invalid/x.git" "$SHA" refs/heads/merged

refuses "a merged branch is refused" "$GITHUB" "$SHA" refs/heads/merged
says "and a person is told how to push anyway" "$OVERRIDE=1 git push"
refuses "an empty MADEIT_AGENT is a person's" "$GITHUB" "$SHA" refs/heads/merged MADEIT_AGENT=
says "and gets a person's answer" "$OVERRIDE=1 git push"

refuses "a merged branch is refused to an agent" "$GITHUB" "$SHA" refs/heads/merged MADEIT_AGENT=claude-code
says "which is told to cut a fresh branch" "git switch -c"
says "and to leave a deliberate push to the owner" "leave it to the owner"
never_says "and is not handed the override" "$OVERRIDE"

# The variable changes the words and never what is allowed.
passes "the override works for a person" "$GITHUB" "$SHA" refs/heads/merged "$OVERRIDE=1"
passes "the override works the same with MADEIT_AGENT set" "$GITHUB" "$SHA" refs/heads/merged "$OVERRIDE=1" MADEIT_AGENT=claude-code

[ "$fails" = "0" ] && echo "PASS: pre-push merged-PR guard"
exit "$fails"
