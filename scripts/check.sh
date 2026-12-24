#!/bin/sh
# Type check, node tests and the icon generator's tests: the one command to run before a reload or a commit.
# Silent on success except the test summary. On failure prints the failed step's output, for node tests only the failures.
cd "$(dirname "$0")/.." || exit 1

run() {
  out=$("$@" 2>&1) || {
    printf '%s\n' "$out"
    exit 1
  }
}

# The passing tests are 45 KB. A test file that did not load is listed only as 'test failed', its error stands
# above the list: then, and when there is no list, everything is printed.
node_tests() {
  all=$(orca plugin test . 2>&1) && {
    printf '%s\n' "$all"
    return
  }
  failures=$(printf '%s\n' "$all" | LC_ALL=C sed -n '/^[^ ]* failing tests:$/,$p')
  if [ -z "$failures" ] || printf '%s\n' "$failures" | grep -q "^  'test failed'$"; then
    failures=$all
  fi
  printf '%s\n' "$failures"
  return 1
}

# `.orca/types` is not in git, so a fresh clone, worktree or review copy starts without it.
[ -d .orca/types ] || run orca plugin types .

# Pinned, so a new TypeScript release cannot block a commit. Captured, since npm prints update notices on success.
run npx --yes -p typescript@7.1.2 tsc -p .

run node_tests
printf '%s\n' "$out" | tail -3

# -B: Orca may reload the plugin when `__pycache__` changes in its folder.
run python3 -B -m unittest build_test
printf '%s\n' "$out" | tail -3
