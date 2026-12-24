# Dev loop, machine environment and releasing

Moved out of `platform.md` on 2026-12-16; facts keep their original dates. The manifest, worker and panel facts stay in `platform.md`.

## Dev loop

- Orca reloads the plugin and restarts its worker when its files change; `orca plugin dev reload .` says so itself (checked 2026-11-19). So an edit needs no manual reload. Run it only to re-check approval or to force a reload.
- `orca plugin dev reload .` printed `already approved` and needed no `--approve` (checked 2026-11-19). On 2026-11-17 it asked for approval on every reload, so the fingerprint may still be needed after the capability set changes: it is in `error.data.approvalFingerprint`, and the call is `--approve <fingerprint>`. `plugin dev watch` streams logs and reloads until Ctrl-C.
- `orca plugin shot` takes the plugin key (`local.project-explorer`), not a path, and ignores `--act` for HTML panels. `--theme` needs a hidden window; `--height` and `--in-place` are editor-only.
- `orca plugin dev request . <name> --data '<json>' --json` calls a worker handler directly. Use it to test the worker without the UI.
- `orca plugin logs local.project-explorer` shows `[frame]` and worker errors. A blank panel is a module load failure until the log says otherwise.
- `scripts/panel.mjs` runs the panel without Orca: `openPanel({ theme, replies, storage })` returns a Playwright `page`; the header comment lists the rest. Reviewers used to write such a harness from scratch in every review (2026-12-24). It uses stand-in theme colours and worker answers, so Orca's real theme and calls still need the live panel.
- Live right-click and hover checks need computer use: pass `target: { scope: "app", pid, target_id }` and the `coordinate_token` from the latest screenshot. `pid` and `target_id` change when Orca restarts.
- A test run leaves tabs behind (`orca agent launch` opens real ones). Close them with `orca terminal close --terminal <handle> --tab`.

## Machine environment

- A GUI-started Orca has a thin `PATH` and does not read `~/.zshenv`. `src/catalog/run.ts` takes the app's own `orca` first, then searches `PATH`, `~/.local/bin`, `/opt/homebrew/bin` and the like; the same folders go on the `PATH` of the `orca` and `git` child processes.
- Which Orca to read (2026-11-19): the installed app is the source of truth, `/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/` (compiled but readable JS; `defaults read /Applications/Orca.app/Contents/Info CFBundleShortVersionString` gives the version, 1.4.263). The checkout `~/Space/Development/_external/orca` is for `.tsx` components and `build.py` only (checked 2026-12-22: `d672a08f449`; icon generation works from it as is, see `menu.md`). Run `git -C ~/Space/Development/_external/orca describe --tags` and compare it with the app's version before you trust a comparison; on `main` its `package.json` version lagged the app.
- Plugins get only 5 events (`PLUGIN_EVENT_NAMES`, same on 1.4.261; not rechecked on 1.4.263): no event for project add, rename, icon or colour. Orca's own `repos:changed` goes to its window only (checked 2026-11-17).

## Releasing

- The registry (`orca.dev/plugins/...`) reads the version from `orca-plugin.json`, not from the tag name. Bump `version` first, commit, then tag `v<version>` on that commit and push the tag (2026-12-10).
- A tag whose manifest still holds an already listed version is refused: `tag v0.1.11 moved: version 0.1.10 was first listed at commit 36f6810... publish a new version instead`. A listed version cannot be re-pointed; publish the next version. `v0.1.11` was lost this way and `0.1.12` replaced it (2026-12-10).
