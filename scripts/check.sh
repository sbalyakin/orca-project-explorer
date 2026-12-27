#!/bin/sh
# Type check, node tests, the icon generator's tests and the scenarios in headless Chromium: the one command to run before a reload or a commit.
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

# Side by side, since they share nothing. Only what failed is printed: a passed case is a line of `ok`.
scenarios=$(mktemp -d) || exit 1
trap 'rm -rf "$scenarios"' EXIT
pids=
for name in tree drag menu reload; do
  { node "scripts/$name-scenario.mjs" >"$scenarios/$name" 2>&1; echo $? >"$scenarios/$name.exit"; } &
  pids="$pids $!"
done
wait $pids
failed=0
for name in tree drag menu reload; do
  [ "$(cat "$scenarios/$name.exit")" = 0 ] && continue
  failed=1
  printf '%s-scenario.mjs failed\n' "$name"
  grep -v '^ok ' "$scenarios/$name"
done
[ $failed = 0 ] || exit 1
printf 'scenarios: %s passed\n' "$(cat "$scenarios"/tree "$scenarios"/drag "$scenarios"/menu "$scenarios"/reload | grep -c '^ok ')"
