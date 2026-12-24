# Orca plugin platform: what the host gives and takes

Facts about Orca's plugin system that the code does not show. The installed Orca is 1.4.263 (checked 2026-11-19). Facts dated 2026-11-17 were checked on 1.4.261 (Host API 1.10, `pluginApi: 1`); a dated fact is older than the app, so re-check it before you rely on it. Which methods the host offers and which need the CLI: `host-api.md`; the data the tree is built from: `host-data.md`.

## Limits that shaped the design

- No API for the left project list (row, `+`, `...` menu) and no modal windows. `sidebarCards` is reserved. A plugin draws only inside its own panel.
- Orca's own "Create worktree" window has no host method (only `workspace.create`, no UI; sources read 2026-11-17). The header `+` menu item "Create new workspace" opens it by sending the `workspace.create` shortcut with `orca computer hotkey --app com.stablyai.orca --key <chord>` (`src/newworktree.ts`). Fragile: needs the Accessibility permission.
  - The default is `Mod+N` (`window-shortcut-policy.js`). The chord comes from `~/.orca/keybindings.json`: `platforms.darwin` beats `keybindings`, values are string arrays, `[]` means unbound (format read from Orca's `parser.js`, 2026-11-17).
  - Checked 2026-11-17: from a shell with `CmdOrCtrl+N` the window opened with Orca in the background; on the live panel (by the user) `+` works with a rebound shortcut.
  - Pressing Create in that window opens Orca's left sidebar even if it was closed: Orca calls `setSidebarOpen(true)` itself (`revealPendingCreation` in `worktree-creation-flow.ts`; also in the 1.4.321 bundle, read 2026-12-24). Not the plugin's doing; no setting found that turns it off.
    - The host has only `sidebar.left.toggle`, no "close". The state is `sidebarOpen` in the `ui` row of `profile-state.db` (undocumented; how fast Orca writes it is not checked).
  - Punctuation: the CLI takes `CmdOrCtrl+,` and refuses `CmdOrCtrl+Comma` (`unsupported key`), so `KEYS` sends characters (checked 2026-11-17 for `,` only; the other characters in `KEYS` are not checked).
- In the desktop app the panel is an isolated `<webview>` guest (own WebContents and process), not a plain iframe; only browser clients get a `srcdoc` `<iframe>` (`components/plugins/frames/plugin-frame-element.tsx` in the `_external/orca` checkout, read 2026-12-15). Native HTML5 drag inside the panel lagged the cursor, worse under CPU load, while Orca's file explorer, with the same native drag and `setDragImage`, stayed smooth; a chip moved by the panel on pointer events stayed smooth under load (user, 2026-12-15). So row drag uses pointer events; do not go back to `draggable`/`dataTransfer`.
- The menu is a `div` inside the HTML panel. `contextmenu` from the iframe reaches the panel code (2026-11-17, checked on the live panel). A menu cannot leave the panel frame.
- A component panel (`ui: components`) does not fit: its `Tree` has no right-click.
- A plugin cannot open a browser tab (no method).
- No network from a plugin: requests outside the plugin's own files fail, so the panel cannot load remote favicons over the network. Images Orca hands over ready, as data URIs, work (`tabs.md`, `faviconUrl`). Files ship with the plugin (limits: 2000 files, 50 MiB).
- The model catalog Orca shows is internal (`agentSession.modelCatalog`). The plugin runs `orca agent models` instead (see `launching.md`).

## Panel and worker

- Manifest: `orca-plugin.json`. `id` must be kebab-case (`a-z`, `0-9`, dashes; no dots — Orca adds the `local.` or author prefix itself; checked 2026-11-19). `orca plugin validate .` checks the manifest; `orca plugin test .` does not. Panel `project-tree` is `ui: html` with entry `src/panel/index.html`, which loads `main.ts` as a module; Orca transpiles `.ts`, there is no build step. The worker (`main`) is `trusted-worker`.
- With a `.ts` entry Orca serves a bare page (`<div id="root">` plus the module), so the panel stays white until every module has loaded. `index.html` sets `--panel-bg` and the page background for the first paint (2026-11-17). It needs no `<!doctype html>`: Orca's shell (`buildPluginGuestShellHtml`) puts one before it, and the panel runs in standards mode (`document.compatMode` is `CSS1Compat`, checked 2026-11-17).
- Orca mounts a panel only while its tab is shown (`right-sidebar-panel-content.tsx`): every tab switch is a fresh document, module load and `tree.load` (checked 2026-11-17, Orca 1.4.261).
  - Since 0.1.10 the panel sets `"whenHidden": "keep"` (Orca 1.4.291+): the page usually survives a tab switch, keeping scroll and filter. It is only a hint (Orca keeps a few hidden pages and may close one), so the `tree:v1` cache stays. On becoming visible the page reloads via `visibilitychange` and `pointerenter` (`main.ts`).
  - The panel tab icon is an inline SVG path (Orca 1.4.274+): the `images/icon.svg` mark (the P and the pill) moved by (-20, -20) into one `path`, `viewBox` `0 0 216 216`, `mode: fill`; Orca draws it in the theme colour, so the pill's amber is lost. Orca takes one `<path>` only: change `icon.svg`, then redo the path by hand. Checked in the activity bar 2026-12-07.
- Orca stops an idle worker after 5 minutes (`PLUGIN_WORKER_IDLE_REAP_MS`). A cold `tree.load` measured 1.2-1.9 s while it waited for looks, 0.8 s since it does not (worker start alone; checked 2026-11-17); a warm one about 20 ms; modules load in about 90 ms. So the panel draws the last tree from `orca.storage` key `tree:v1` first (shown at about 105 ms, checked 2026-11-17). Panel `orca.storage` is served by Orca's main process, not the worker.
- Panel request limit (Orca 1.4.311, read in `app.asar` 2026-12-16): `maxMessages:120, perMs:1e4`, so 120 requests per 10 s per plugin. A refused call rejects with code `rate_limited`, text `too many panel requests`; an event subscription refused this way logs `[orca] cannot receive workspace.changed: too many panel requests` and is not retried.
  - A burst of reloads (an agent editing many files) hits it. On 2026-12-16 the panel then came up with default settings while `storage.json` still held them: one refused read made `start()`'s `Promise.all` drop all of them.
  - Now `loadSettings()` in `main.ts` retries each read (`retry` in `src/panel/retry.ts`, about 12 s, past the window). Until the settings are read the panel shows `Loading settings…` instead of rows, and the toolbar and header are `inert`, so nothing can save defaults over the real values. If the reads still fail it shows `Could not load settings: …` and a `Reload settings` button.
  - After a panel that looks reset, look at `plugins-data/local.project-explorer/storage.json` before assuming data loss.
- `orca.storage` limits: 256 KiB per value, 5 MiB total (`plugin-host-api-storage-schemas.ts`). Uploaded project images came at up to 216 KB each (tree 503 KB), so the panel shrinks them to 48 px on a canvas (`thumbs.ts`) before drawing and caching; the cached tree is 40 KB (2026-11-17).
- Timing the panel: `console.warn` from the frame shows in `orca plugin logs`; `orca plugin restart local.project-explorer` gives a cold worker; switching to another plugin's panel with `orca plugin open <key>` and back remounts ours.
- The panel imports only `orca`, `orca/*` and relative files. Worker bare imports resolve as Node, but there is no `node_modules`; `orca/worker` is types only.
- Panel and worker talk through `declare module 'orca'` interfaces (`PluginRequests`, `PluginPanelEvents`) in `src/protocol.ts`. Worker side: `orca.panels.handle` and `orca.panels.post`. Panel side: `orca.plugin.request` and `orca.plugin.on`.
- Worker answers must be plain JSON. A key set to `undefined` fails with `answered with a non-JSON value`: leave the key out. Handler literals need `as const` (`{ opened: true as const }`) to satisfy the declared type.
- Module names carry one dot at most. A file named `agent-icons.generated.ts` made the panel blank: `module './icons.ts' does not provide an export named 'icon'`. Orca does not append `.ts` to an import whose name already looks like it has an extension.
- Colours, theme tokens and the font (`theme.get`, `font.face`, Geist) are in `theme-font.md`.

## Capabilities in use

`workspace:read`, `workspace:write`, `terminal:send`, `agent:read`, `storage:own`. `agent:launch` is not requested: launching goes through the CLI (see `launching.md`). `engines.orca` is `>=1.4.300` for `orca agent models`, the source of the model lists (raised 2026-12-22, user decision); before that, `>=1.4.291` for the panel's `whenHidden: keep`, and `>=1.4.260` was set because `agents.list` with `workspaceId` needs host API 1.10 (`plugin-host-api.md`, checked 2026-12-07).

- Clipboard: a panel gets no permission, so `navigator.clipboard` is refused; `document.execCommand('copy')` works, only inside a user's click (Orca's `plugin-frame-session-policies.ts` and `docs/reference/plugin-isolated-frames.md`, read 2026-12-24).

## Dev loop, machine environment, releasing

Moved to `dev-env.md` on 2026-12-16.
