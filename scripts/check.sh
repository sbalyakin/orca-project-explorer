#!/bin/sh
# Type check, node tests and the icon generator's tests: the one command to run before a reload or a commit.
# Silent on success except the test summary; prints everything on failure.
cd "$(dirname "$0")/.." || exit 1

run() {
  out=$("$@" 2>&1) || {
    printf '%s\n' "$out"
    exit 1
  }
}

# `.orca/types` is not in git, so a fresh clone, worktree or review copy starts without it.
[ -d .orca/types ] || run orca plugin types .

# Pinned, so a new TypeScript release cannot block a commit. Captured, since npm prints update notices on success.
run npx --yes -p typescript@7.1.2 tsc -p .

run orca plugin test .
printf '%s\n' "$out" | tail -3

# -B: Orca may reload the plugin when `__pycache__` changes in its folder.
run python3 -B -m unittest build_test
printf '%s\n' "$out" | tail -3
