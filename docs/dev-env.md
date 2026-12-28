# Dev loop, machine environment and releasing

Facts keep their original dates. The manifest, worker and panel facts stay in `platform.md`.

## Dev loop

- Orca reloads the plugin and restarts its worker when its files change; `orca plugin dev reload .` says so itself (checked 2026-11-19). So an edit needs no manual reload. Run it only to re-check approval or to force a reload.
- `orca plugin dev reload .` printed `already approved` and needed no `--approve` (checked 2026-11-19). On 2026-11-17 it asked for approval on every reload, so the fingerprint may still be needed after the capability set changes: it is in `error.data.approvalFingerprint`, and the call is `--approve <fingerprint>`. `plugin dev watch` streams logs and reloads until Ctrl-C.
- `orca plugin shot` takes the plugin key (`local.project-explorer`), not a path, and ignores `--act` for HTML panels. `--theme` needs a hidden window; `--height` and `--in-place` are editor-only.
- `orca plugin dev request . <name> --data '<json>' --json` calls a worker handler directly. Use it to test the worker without the UI.
- `orca plugin logs local.project-explorer` shows `[frame]` and worker errors. A blank panel is a module load failure until the log says otherwise.
- `scripts/panel.mjs` runs the panel without Orca: `openPanel({ theme, replies, storage })` returns a Playwright `page`; the header comment lists the rest. Reviewers used to write such a harness from scratch in every review (2026-12-24). It uses the colours of Orca's built-in themes (copied from its `main.css`, 1.4.321, 2026-12-25) and stand-in worker answers, so other themes and real calls still need the live panel.
- Live right-click and hover checks need computer use: pass `target: { scope: "app", pid, target_id }` and the `coordinate_token` from the latest screenshot. `pid` and `target_id` change when Orca restarts.
- A test run leaves tabs behind (`orca agent launch` opens real ones). Close them with `orca terminal close --terminal <handle> --tab`.

## Machine environment

- A GUI-started Orca has a thin `PATH` and does not read `~/.zshenv`. `src/catalog/run.ts` takes the app's own `orca` first, then searches `PATH`, `~/.local/bin`, `/opt/homebrew/bin` and the like; the same folders go on the `PATH` of the `orca` and `git` child processes.
- Which Orca to read (2026-11-19): the installed app is the source of truth, `/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/` (compiled but readable JS; `defaults read /Applications/Orca.app/Contents/Info CFBundleShortVersionString` gives the version, 1.4.321). The checkout `~/Space/Development/_external/orca` is for `.tsx` components and `build.py` only (checked 2026-12-22: `d672a08f449`; icon generation works from it as is, see `icons.md`). Run `git -C ~/Space/Development/_external/orca describe --tags` and compare it with the app's version before you trust a comparison; on `main` its `package.json` version lagged the app.
- Do not dig in the installed app by hand:
  - `scripts/orca-grep.sh <pattern>` searches `app.asar` and `app.asar.unpacked/out` and prints each match with its file and the text around it. The two hold different files: about half of the main process is only in `app.asar` (1.4.321, checked 2026-12-24).
  - `scripts/orca-call.cjs <method> [json]` calls an internal method of the running Orca (`session.tabs.listAll`, see `tabs.md`). It is the user's live app: call read-only methods only, and pipe the answer into something that prints key names or types, since it holds the user's tab titles and texts.
- Plugins get only 5 events (`PLUGIN_EVENT_NAMES`, same on 1.4.261; not rechecked on 1.4.263): no event for project add, rename, icon or colour. Orca's own `repos:changed` goes to its window only (checked 2026-11-17).

## Releasing

- Store images: `node scripts/screenshots.mjs` redraws the cover and all slides in `images/` without touching the running Orca; look at them before a commit. Orca lists at most 6 screenshots (`Screenshots, at most 6.` in the 1.4.321 bundle), so a new scene replaces an old one, in `orca-plugin.json` too.
  - No `theme` on them there: Orca shows a screenshot with one only under a light or dark theme, so half of the scenes would be missing (2026-12-25).
- The registry (`orca.dev/plugins/...`) reads the version from `orca-plugin.json`, not from the tag name. Bump `version` first, commit, then tag `v<version>` on that commit and push the tag (2026-12-10).
- A tag whose manifest still holds an already listed version is refused: `tag v0.1.11 moved: version 0.1.10 was first listed at commit 36f6810... publish a new version instead`. A listed version cannot be re-pointed; publish the next version. `v0.1.11` was lost this way and `0.1.12` replaced it (2026-12-10).
- A tag with a binary file other than an image or a web font is refused, and the plugin was missing from the list: `v1.0.0` had a tracked `.DS_Store` (`bundles binary files (.DS_Store)`), which `orca plugin validate .` does not report. The reason is on `https://orca.dev/plugins/sbalyakin/orca-project-explorer`; the site looks again every 30 minutes (2026-12-28).
- After that fix the site answered `Under review` with the category `code` for `v1.0.1`: an Orca maintainer reads the version before it is listed. Neither `plugin-authoring.md` nor `plugin-listing-policy.md` in Orca's repo says what triggers it (2026-12-28).
