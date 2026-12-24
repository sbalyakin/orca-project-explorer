#!/bin/sh
# Searches the code of the installed Orca: `app.asar`, read as text, and the files under `app.asar.unpacked/out`.
#   scripts/orca-grep.sh <pattern>      a ripgrep regular expression, e.g. 'session\.tabs\.listAll'
# The bundles are minified into very long lines, so each match is printed as `file:text around it`, cut to 400 characters.
# Exits 1 when nothing matches, 2 when the search could not run.
MAX_BYTES=9000 # for each of the two places, so that a common word in app.asar does not hide the other one

fail() {
  printf '%s\n' "$1" >&2
  exit 2
}

[ -n "$1" ] || fail 'Usage: scripts/orca-grep.sh <pattern>'
command -v rg >/dev/null || fail 'ripgrep (rg) is not installed'
resources=${ORCA_APP_RESOURCES_PATH:-/Applications/Orca.app/Contents/Resources}
{ [ -f "$resources/app.asar" ] && [ -d "$resources/app.asar.unpacked/out" ]; } || fail "Orca's app is not in $resources"
cd "$resources" || exit 2

# A bad pattern makes rg say what is wrong and exit 2; no match in the empty input is 1. `-`: else rg searches the folder.
rg --no-config -e "$1" - </dev/null
[ $? -eq 1 ] || exit 2

search() {
  rg --no-config -uu --text --only-matching --with-filename --no-line-number --no-heading --color never --sort path \
    -e ".{0,80}(?:$1).{0,80}" "$2" |
    rg --no-config --text --only-matching --no-line-number --color never '^.{1,400}' |
    LC_ALL=C awk -v max="$MAX_BYTES" -v place="$2" '
      { size += length($0) + 1 }
      size > max { print "... output cut: more matches in " place ", use a narrower pattern"; exit }
      { print }'
}

found=$(search "$1" app.asar; search "$1" app.asar.unpacked/out)
if [ -z "$found" ]; then
  # The pipe hides rg's status: ask again, so that an unreadable file is not reported as "no match". rg has already said why.
  rg --no-config -uu --text -q -e "$1" app.asar app.asar.unpacked/out 2>/dev/null
  [ $? -eq 1 ] || fail "The search in $resources failed"
  printf 'No match for: %s\n' "$1" >&2
  exit 1
fi
printf '%s\n' "$found"
