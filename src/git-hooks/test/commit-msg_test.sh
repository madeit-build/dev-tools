#!/usr/bin/env bash
# The A-Level gate: a commit carries exactly one A-Level trailer, A0 to A3.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
HOOKS="$HERE/../hooks"
HOOK="$HOOKS/commit-msg"
fails=0
ok() { printf 'ok: %s\n' "$1"; }
bad() { printf 'FAIL: %s\n' "$1"; fails=$((fails + 1)); }

SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT

# A repository of its own, so nothing here reads or writes the one this file
# lives in, and no hook or identity of the machine's leaks in.
REPO="$SCRATCH/repo"
git init -q -b main "$REPO"
g() { git -C "$REPO" -c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false "$@"; }
g commit -q --allow-empty -m "root" --no-verify

# verdict <message> -- runs the hook on that message, prints its exit status.
verdict() {
  printf '%s' "$1" >"$SCRATCH/msg"
  (cd "$REPO" && "$HOOK" "$SCRATCH/msg" >"$SCRATCH/out" 2>&1)
  echo $?
}
passes() {
  if [ "$(verdict "$2")" = "0" ]; then ok "$1"; else bad "$1"; sed 's/^/      | /' "$SCRATCH/out"; fi
}
# Status 1 and the hook's own words: a hook that is missing or crashed also
# exits nonzero, and that is not a refusal.
refused() {
  if [ "$(verdict "$2")" = "1" ] && grep -q "A-Level" "$SCRATCH/out"; then ok "$1"; else bad "$1"; sed 's/^/      | /' "$SCRATCH/out"; fi
}

for level in A0 A1 A2 A3; do
  passes "a commit labeled $level goes ahead" "$(printf 'subject\n\nbody\n\nA-Level: %s\n' "$level")"
done
passes "the label sits among other trailers" "$(printf 'subject\n\nSigned-off-by: T <t@example.invalid>\nA-Level: A3\nRefs: #1\n')"
passes "the comments git adds below the message are not the message" \
  "$(printf 'subject\n\nA-Level: A2\n\n# Please enter the commit message for your changes.\n# On branch main\n')"
passes "a verbose commit's diff below the scissors is not the message" \
  "$(printf 'subject\n\nA-Level: A1\n# ------------------------ >8 ------------------------\n# Do not modify or remove the line above.\ndiff --git a/x b/x\n+A-Level: A9\n')"

refused "no label" "$(printf 'subject\n\nbody\n')"
refused "a level that does not exist" "$(printf 'subject\n\nA-Level: A4\n')"
refused "a lowercase level" "$(printf 'subject\n\nA-Level: a3\n')"
refused "a lowercase key" "$(printf 'subject\n\na-level: A3\n')"
refused "a level with something after it" "$(printf 'subject\n\nA-Level: A3 (mostly)\n')"
refused "two labels" "$(printf 'subject\n\nA-Level: A3\nA-Level: A1\n')"
refused "the words in the body, with no trailer" "$(printf 'subject\n\nThis is A-Level: A3 work.\n\nmore body\n')"
refused "a label on the subject line" "$(printf 'A-Level: A3\n')"
refused "an empty message" ""

# The refusal has to stand alone: its reader may be a session that started
# before the rule existed.
verdict "$(printf 'subject\n')" >/dev/null
said="$(cat "$SCRATCH/out")"
for want in "A-Level" "A0" "A1" "A2" "A3" '--trailer "A-Level: A3"' "last line"; do
  case "$said" in *"$want"*) ok "the refusal says: $want" ;; *) bad "the refusal does not say: $want" ;; esac
done
case "$said" in *"subject"*) bad "the refusal printed the message back" ;; *) ok "the refusal never prints the message back" ;; esac

# --- through git itself, with the hooks directory as git would use it ------
gh_() { g -c core.hooksPath="$HOOKS" "$@"; }
if gh_ commit -q --allow-empty -m "unlabeled" 2>/dev/null; then bad "git made an unlabeled commit"; else ok "git refuses an unlabeled commit"; fi
if gh_ commit -q --allow-empty -m "labeled" --trailer "A-Level: A3" 2>"$SCRATCH/err"; then ok "git makes a labeled commit"; else bad "git refused a labeled commit"; sed 's/^/      | /' "$SCRATCH/err"; fi
if [ "$(g log -1 --format='%(trailers:key=A-Level,valueonly)' | tr -d '\n')" = "A3" ]; then ok "git log reads the label back"; else bad "git log does not read the label back"; fi

# A merge writes its own message and authors nothing, so it is let through.
g checkout -q -b side
g commit -q --allow-empty -m "on side" --no-verify
g checkout -q main
g commit -q --allow-empty -m "on main" --no-verify
if gh_ merge -q --no-ff --no-edit side 2>"$SCRATCH/err"; then ok "a merge in progress is not gated"; else bad "a merge was refused"; sed 's/^/      | /' "$SCRATCH/err"; fi
if gh_ commit -q --allow-empty -m "after the merge" 2>/dev/null; then bad "the commit after a merge was let through unlabeled"; else ok "the commit after a merge is gated again"; fi

# Replaying commits that already exist authors nothing new either. History
# from before the rule is unlabeled, and stopping a rebase or a cherry-pick
# half way through it would be a gate nobody keeps installed.
g checkout -q -b old-work main~1
printf 'one\n' >"$REPO/file"; g add file; g commit -q -m "old, unlabeled" --no-verify
printf 'two\n' >"$REPO/file"; g commit -q -am "old, unlabeled, again" --no-verify
g checkout -q main
if gh_ cherry-pick old-work~1 >/dev/null 2>"$SCRATCH/err"; then ok "a cherry-pick of an unlabeled commit is not gated"; else bad "a cherry-pick was refused"; sed 's/^/      | /' "$SCRATCH/err"; g cherry-pick --abort 2>/dev/null; fi
printf 'mine\n' >"$REPO/other"; g add other; g commit -q -m "on main" --no-verify
g checkout -q old-work
if gh_ rebase -q main >/dev/null 2>"$SCRATCH/err"; then ok "a rebase of unlabeled commits is not gated"; else bad "a rebase was refused"; sed 's/^/      | /' "$SCRATCH/err"; g rebase --abort 2>/dev/null; fi
# A rebase that stops on a conflict commits through the hook when continued.
g checkout -q -b clash main
printf 'theirs\n' >"$REPO/file"; g commit -q -am "clashes" --no-verify
g checkout -q old-work
if gh_ rebase -q clash >/dev/null 2>&1; then bad "the conflict this case needs did not happen"; else
  printf 'resolved\n' >"$REPO/file"; g add file
  if GIT_EDITOR=true gh_ rebase --continue >/dev/null 2>"$SCRATCH/err"; then ok "continuing a rebase after a conflict is not gated"; else bad "continuing a rebase was refused"; sed 's/^/      | /' "$SCRATCH/err"; g rebase --abort 2>/dev/null; fi
fi
g checkout -q main 2>/dev/null
if gh_ commit -q --allow-empty -m "after the replays" 2>/dev/null; then bad "a commit after the replays was let through unlabeled"; else ok "a commit after the replays is gated again"; fi

[ "$fails" = "0" ] && echo "PASS: commit-msg A-Level gate"
exit "$fails"
