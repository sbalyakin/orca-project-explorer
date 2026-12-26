# How the applications of `Open in` are started

The worker runs the command itself (`src/open-in.ts`). Where the list comes from and the live try: `workspace-calls.md`, `Open in`. The menu item: `menu.md`.

## Orca on macOS

Read in `app.asar` 1.4.323, 2026-12-26, functions `ox`, `rx`, `f8`, `T8`, `ax`, `v8`:

- An absolute path is a program. One with spaces is too when it is in quotes or exists.
- Any other command with a space goes to `/bin/sh -c "<command> <quoted path>"`, as `open -a "Nimble Commander"`.
- Any other name is looked up on `PATH`, then in the bundles of VS Code, Cursor, Grok Build and Zed, in `/Applications` and `~/Applications`.
- `--new-window` goes before the folder for Cursor and Grok Build only, not for `code`.
- The process is detached and its output ignored. For the shell form, exit codes 126 and 127 within 1.5 s are a failure; for the others only a failed start is.

## What the plugin does otherwise

- The folder is never part of a shell's text: `/bin/sh -c '<command> "$1"' sh <folder>`.
- Any exit code but 0 within 1.5 s is a failure, in both forms. `open -a` with an application that is not installed ends with 1, and Orca says nothing then.
- `PATH` has the usual install folders added (`childEnv` in `src/catalog/run.ts`), as for `orca`.
- The program does not get what Orca sets for the plugin host alone (`HOST_ONLY` in `src/open-in.ts`; the names were read from the live host and the functions `el`, `nl`, 2026-12-26). VS Code hands its variables on to its terminals, where `GIT_TERMINAL_PROMPT=0` makes `git push` fail instead of asking for a login. After an Orca update compare the list again.
