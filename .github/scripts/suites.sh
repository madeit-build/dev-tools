#!/usr/bin/env bash
# The suites turbo does not run: bash and Python, found rather than listed.
# A hand-kept list of suites drifts, and a suite nobody runs is not a suite.
#
# Each suite runs unpiped and its own status is checked: a pipeline reports
# the last command's status, which would turn a failing suite green.
set -uo pipefail

failed=0
ran=0

run() {
  local label="$1"
  shift
  echo "== $label"
  ran=$((ran + 1))
  if ! "$@"; then
    echo "FAILED: $label"
    failed=1
  fi
}

while IFS= read -r suite; do
  run "$suite" bash "$suite"
done < <(git ls-files '*_test.sh' '*test_*.bash' | sort)

# A Python project is the nearest pyproject.toml above a test file, or the
# folder that holds its tests/ directory when there is none.
python_root() {
  local dir
  dir=$(dirname "$1")
  local at="$dir"
  while [ "$at" != "." ]; do
    if [ -f "$at/pyproject.toml" ]; then
      echo "$at"
      return
    fi
    at=$(dirname "$at")
  done
  if [ "$(basename "$dir")" = "tests" ]; then dirname "$dir"; else echo "$dir"; fi
}

while IFS= read -r root; do
  run "python: $root" bash -c 'cd "$1" && uv run --with pytest python -m pytest -q' _ "$root"
done < <(git ls-files '*test_*.py' | while IFS= read -r file; do python_root "$file"; done | sort -u)

# A loop over an empty list is a green run that proves nothing.
if [ "$ran" -eq 0 ]; then
  echo "no suite was found; discovery is broken"
  exit 1
fi
echo "$ran suites ran"
exit "$failed"
