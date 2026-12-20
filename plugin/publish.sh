#!/usr/bin/env bash
# Puts a built plugin on the plugin-release branch, which is what the
# marketplace points at. Run by CI on a merge to main, never by hand.
#
#   plugin/publish.sh <built plugin directory> <source commit>
#
# The branch holds built output and nothing else, one commit per release.
# A merge that changes nothing the plugin ships makes no commit, so nobody
# is handed an update that is not one.
set -euo pipefail

built="$(cd -- "${1:?usage: plugin/publish.sh <built plugin directory> <source commit>}" && pwd -P)"
source_commit="${2:?the commit this was built from}"
branch=plugin-release
work="$(mktemp -d)"
trap 'git worktree remove --force "$work" 2>/dev/null || true' EXIT

# The whole ref, spelled out. A bare name is a pattern that also matches
# "somebody/plugin-release", which says the branch exists when it does not.
if git ls-remote --exit-code origin "refs/heads/$branch" >/dev/null; then
  git fetch --quiet origin "refs/heads/$branch"
  git worktree add --quiet --detach "$work" FETCH_HEAD
else
  git worktree add --quiet --orphan -b "$branch-first" "$work"
fi

# Replace everything: a file dropped from the plugin must leave the branch.
find "$work" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R "$built/." "$work/"

cd "$work"
# --force: a release ships node_modules and dist, which the repository's own
# ignore rules would leave out.
git add --all --force
if git diff --cached --quiet; then
  echo "nothing the plugin ships changed; no release"
  exit 0
fi
git -c user.name="plugin release" -c user.email="plugin-release@users.noreply.github.com" \
  commit --quiet -m "release: built from $source_commit"
git push --quiet origin "HEAD:refs/heads/$branch"
echo "released $(git rev-parse --short HEAD), built from $source_commit"
