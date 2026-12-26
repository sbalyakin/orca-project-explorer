# The applications of `Open in`

No host method, command or internal call opens a folder in an outside application, so the worker runs the application's command itself (`src/open-in.ts`). Tried live with VS Code and a folder with spaces in its name on 2026-12-26, Orca 1.4.323; Orca's settings were not changed. The other menu items: `menu.md`.

## The submenu (user request 2026-12-26)

The applications of Orca's own settings, by label and in Orca's order.

- After the window items, in the group above `Open in Finder`, which stays a top-level item: the plugin had it there first. Orca keeps Finder inside its submenu, and has `Customize apps...` there, which is out of scope here.
- Absent without applications, when the list cannot be read, and on another host.
- The panel gets ids and labels and sends back an id with the workspace. The worker reads the command and the folder itself, so the panel cannot make it run anything else.
- An application that does not start or fails at once gives a message with its name.

## Where the list comes from

`openInApplications`: `[{id, label, command}]`.

- Internal `settings.get` does not return it in 1.4.323. The worker asks it first all the same, since a later version may.
- Else it is read from `profile-state.db`, table `profile_state_documents`, row `domain = 'settings'` (user agreement to a read-only read, 2026-12-26). `sqlite3 -readonly` alone can fail there: `theme-font.md`, `Sidebar colours`. `orca-data.json` is an old export: do not read it.

The menu waits for the list only 100 ms, less than the panel's 150 ms, so a slow read drops `Open in` and not the rest of the state; the plugin's log says so. The read runs beside the lists and the windows of the menu state (`workspace-calls.md`), so the waits do not add up. Opening waits as long as the read takes.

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
