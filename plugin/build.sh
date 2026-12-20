#!/usr/bin/env bash
# Builds the Claude Code plugin into a directory, ready to install or publish.
#
#   plugin/build.sh <output directory>
#
# An installed plugin is a copy of this directory and nothing else: no
# workspace around it, no install step. So each tool is deployed with the
# dependencies it runs on, and bin/ holds a launcher for each.
set -euo pipefail

out="${1:?usage: plugin/build.sh <output directory>}"
repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"

# Refused unless empty: this deletes nothing it did not make.
mkdir -p "$out"
if [ -n "$(ls -A "$out")" ]; then
  echo "refusing to build into $out: it is not empty" >&2
  exit 1
fi
out="$(cd -- "$out" && pwd -P)"

cp -R "$repo/plugin/.claude-plugin" "$out/"
cp "$repo/plugin/.mcp.json" "$out/"
mkdir -p "$out/bin" "$out/tools"

tools=0
while read -r command package entry; do
  case "$command" in '' | '#'*) continue ;; esac
  echo "== $command, from $package"
  (cd "$repo" && pnpm turbo run build --filter="$package")
  # --legacy: the workspace links its packages and does not inject them.
  (cd "$repo" && pnpm --filter "$package" deploy --prod --legacy "$out/tools/$command")
  # Every dependency shipped must be one the repository's lockfile names, at
  # that version: the lockfile is what was reviewed, and a release carries
  # nothing that was not.
  for shipped in "$out/tools/$command/node_modules/.pnpm"/*/; do
    name="$(basename "$shipped")"
    # "@scope+name@1.2.3_peer@4" is "@scope/name@1.2.3" in the lockfile. The
    # peer suffix comes off first, so only the package's own version decides
    # whether it is one of this workspace's and exempt.
    [ "$name" = node_modules ] && continue
    key="${name%%_*}"
    case "$key" in *@file+src+*) continue ;; esac
    case "$key" in @*) key="${key/+//}" ;; esac
    if ! grep -qE "^  '?${key//./\\.}'?:" "$repo/pnpm-lock.yaml"; then
      echo "$command ships $key, which pnpm-lock.yaml does not name" >&2
      exit 1
    fi
  done
  # What runs, and not what it was built from.
  rm -rf "$out/tools/$command/src" "$out/tools/$command"/tsconfig*.json
  # pnpm's own record of the install, which holds the time it ran. Nothing
  # reads it at run time, and with it two builds of one commit differ, so
  # every merge would cut a release whether or not anything changed.
  rm -f "$out/tools/$command/node_modules/.modules.yaml"
  # The dependencies' own command shims. Each holds the absolute path of the
  # directory it was built in, which is nowhere on the machine it is
  # installed to, and bin/ above is the only way in.
  find "$out/tools/$command/node_modules" -name .bin -type d -prune -exec rm -rf {} +
  # pnpm leaves a link for every package in the workspace, and most point
  # back into this repository, at packages the tool does not ship. They
  # resolve here and on no machine the plugin is installed to, where Claude
  # Code drops them and warns. A link that leaves the tool is removed.
  node "$repo/plugin/links.mjs" "$out/tools/$command" --delete
  if [ ! -f "$out/tools/$command/$entry" ]; then
    echo "$command: $entry is not in the deployed package" >&2
    exit 1
  fi
  printf '#!/bin/sh\nexec node "${0%%/*}/../tools/%s/%s" "$@"\n' "$command" "$entry" > "$out/bin/$command"
  chmod +x "$out/bin/$command"
  tools=$((tools + 1))
done < "$repo/plugin/tools.txt"

# A loop over an empty list is a plugin that ships nothing and says it built.
if [ "$tools" -eq 0 ]; then
  echo "plugin/tools.txt names no tool" >&2
  exit 1
fi
echo "built the plugin in $out, with $tools tools"
