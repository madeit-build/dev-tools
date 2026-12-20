#!/usr/bin/env bash
# Proves a built plugin works with nothing beside it: every tool it names
# starts from bin/, from a directory that is not the repository.
#
#   plugin/smoke.sh <built plugin directory>
set -uo pipefail

plugin="$(cd -- "${1:?usage: plugin/smoke.sh <built plugin directory>}" && pwd -P)"
repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
cd "$scratch" || exit 1

failed=0
ran=0
while read -r command _package _entry; do
  case "$command" in '' | '#'*) continue ;; esac
  ran=$((ran + 1))
  # A tool that starts prints something of its own. One that cannot find a
  # dependency dies in Node's loader, and that is what this catches.
  said=$("$plugin/bin/$command" --help 2>&1)
  if printf '%s' "$said" | grep -qE 'ERR_MODULE_NOT_FOUND|Cannot find (module|package)|MODULE_NOT_FOUND|No such file'; then
    echo "FAIL: $command does not start"
    printf '%s\n' "$said" | head -8 | sed 's/^/      | /'
    failed=1
  elif printf '%s' "$said" | grep -qF "$command"; then
    echo "ok:   $command starts and names itself"
  else
    echo "FAIL: $command said nothing of its own"
    printf '%s\n' "$said" | head -8 | sed 's/^/      | /'
    failed=1
  fi
done < "$repo/plugin/tools.txt"

if leaving=$(node "$repo/plugin/links.mjs" "$plugin"); then
  echo "ok:   every link stays inside the plugin"
else
  echo "FAIL: links that leave the plugin, or point at nothing:"
  printf '%s\n' "$leaving" | head -8 | sed 's/^/      | /'
  failed=1
fi

node "$repo/plugin/mcp-smoke.mjs" "$plugin" || failed=1

if [ "$ran" -eq 0 ]; then
  echo "FAIL: no tool was checked"
  exit 1
fi
exit "$failed"
