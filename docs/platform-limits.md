# What a plugin cannot do in Orca, and what the plugin does instead

The limits that shaped the design. Facts dated 2026-11-17 were checked on Orca 1.4.261; a dated fact is older than the app, so re-check it before you rely on it. The manifest, the panel and the worker are in `platform.md`, the host methods in `host-api.md`.

- No API for the left project list (row, `+`, `...` menu) and no modal windows. `sidebarCards` is reserved. A plugin draws only inside its own panel.
- Orca's own "Create worktree" window has no host method (only `workspace.create`, no UI; sources read 2026-11-17). The header `+` menu item "Create new workspace" opens it by sending the `workspace.create` shortcut with `orca computer hotkey --app com.stablyai.orca --key <chord>` (`src/newworktree.ts`). Fragile: needs the Accessibility permission.
  - The default is `Mod+N` (`window-shortcut-policy.js`). The chord comes from `~/.orca/keybindings.json`: `platforms.darwin` beats `keybindings`, values are string arrays, `[]` means unbound (format read from Orca's `parser.js`, 2026-11-17).
  - Checked 2026-11-17: from a shell with `CmdOrCtrl+N` the window opened with Orca in the background; on the live panel (by the user) `+` works with a rebound shortcut.
  - Pressing Create in that window opens Orca's left sidebar even if it was closed: Orca calls `setSidebarOpen(true)` itself (`revealPendingCreation` in `worktree-creation-flow.ts`; also in the 1.4.321 bundle, read 2026-12-24). Not the plugin's doing; no setting found that turns it off.
    - The host has only `sidebar.left.toggle`, no "close". The state is `sidebarOpen` in the `ui` row of `profile-state.db` (undocumented; how fast Orca writes it is not checked).
  - Punctuation: the CLI takes `CmdOrCtrl+,` and refuses `CmdOrCtrl+Comma` (`unsupported key`), so `KEYS` sends characters (checked 2026-11-17 for `,` only; the other characters in `KEYS` are not checked).
- In the desktop app the panel is an isolated `<webview>` guest (own WebContents and process), not a plain iframe; only browser clients get a `srcdoc` `<iframe>` (`components/plugins/frames/plugin-frame-element.tsx` in the `~/Space/Development/_external/orca` checkout, read 2026-12-15). Native HTML5 drag inside the panel lagged the cursor, worse under CPU load, while Orca's file explorer, with the same native drag and `setDragImage`, stayed smooth; a chip moved by the panel on pointer events stayed smooth under load (user, 2026-12-15). So row drag uses pointer events; do not go back to `draggable`/`dataTransfer`.
- The menu is a `div` inside the HTML panel. `contextmenu` from the iframe reaches the panel code (2026-11-17, checked on the live panel). A menu cannot leave the panel frame.
- A component panel (`ui: components`) does not fit: its `Tree` has no right-click.
- A plugin cannot open a browser tab (no method).
- No network from a plugin: requests outside the plugin's own files fail, so the panel cannot load remote favicons over the network. Images Orca hands over ready, as data URIs, work (`tabs.md`, `faviconUrl`). Files ship with the plugin (limits: 2000 files, 50 MiB).
- The model catalog Orca shows is internal (`agentSession.modelCatalog`). The plugin runs `orca agent models` instead (see `launching.md`).
