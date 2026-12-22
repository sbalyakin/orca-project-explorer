# Calls that list, open, rename and close a tab

Moved out of `host-api.md` on 2026-12-22.

Checked live 2026-12-22, Orca 1.4.317. `session.tabs.*` is an internal, undocumented runtime RPC; how the worker reaches it and the shape of the list are in `tabs.md`. `worktree` below is `id:<snapshot's worktree value>`.

- List: `session.tabs.listAll` `{}`, 7 ms and 55 KB for 34 tabs. No live updates: `session.tabs.subscribeAll` on the local socket answers `method_not_supported` `requires a streaming transport`; the websocket transport needs a paired device (read from the CLI code, not tried).
- Open: `workspace.open`, then `session.tabs.activate` `{worktree, tabId}` (plus `leafId` for a terminal), no pause needed between them. The RPC alone does not switch the workspace. Its reply's `activeTabId` can still name the previous tab, so do not read it as failure; a missing tab rejects with `tab_not_found`.
- Rename: `orca chat rename --session <id> --name <text>`, `orca terminal rename --terminal <handle> --title <text>`. An empty title resets a terminal's name, so the plugin refuses a blank one.
- Close a chat or browser tab: `session.tabs.close` `{worktree, tabId, reason: 'user'}`. Without `reason` it answers `{closed: true, refused: true, refusalReason: 'missing-intent'}` and the tab stays, so test `refused`, not only `closed`.
- Close a terminal: `orca terminal close --terminal <handle> --tab`, all panes at once.
- Is something running in a terminal: internal `terminal.inspectProcess` `{terminal: <handle>}`, 1 to 36 ms, answers `{process: {foregroundProcess, hasChildProcesses, childProcessEvidence, idleShellProven, …}}`. Used by `tab.activity` before a close and by `tabs.load` for the running mark.
  - Seen live: a running program gave `childProcessEvidence: 'children'` and its name (`Python`); an empty shell gave `'no-children'`, `foregroundProcess: null`, `idleShellProven: true`.
  - Trust only `idleShellProven: true` as "safe to close", and only a program name or `childProcessEvidence: 'children'` as "running". `hasChildProcesses` proves neither: a failed check sets it either way (`childProcessEvidence: 'unverifiable'`, read in Orca's source), and a terminal with no live process rejects with `terminal_gone`.
  - A background job (`sleep 90 &`) gives `'children'` with `foregroundProcess: null`: busy, but without a name.
  - It answers for one pane, so a split terminal needs a call per pane.
