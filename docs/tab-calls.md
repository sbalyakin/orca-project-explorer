# Calls that list, open, rename and close a tab

Moved out of `host-api.md` on 2026-12-22.

Checked live 2026-12-22, Orca 1.4.317. `session.tabs.*` is an internal, undocumented runtime RPC; how the worker reaches it and the shape of the list are in `tabs.md`. `worktree` below is `id:<snapshot's worktree value>`.

- List: `session.tabs.listAll` `{}`, 7 ms and 55 KB for 34 tabs. No live updates: `session.tabs.subscribeAll` on the local socket answers `method_not_supported` `requires a streaming transport`; the websocket transport needs a paired device (read from the CLI code, not tried).
- Open: `workspace.open`, then `session.tabs.activate` `{worktree, tabId}` (plus `leafId` for a terminal), no pause needed between them. The RPC alone does not switch the workspace. Its reply's `activeTabId` can still name the previous tab, so do not read it as failure; a missing tab rejects with `tab_not_found`.
- Rename: `orca chat rename --session <id> --name=<text>`, `orca terminal rename --terminal <handle> --title=<text>` (why `=`: `launching.md`). An empty title resets a terminal's name, so the plugin refuses a blank one.
- Close a chat or browser tab: `session.tabs.close` `{worktree, tabId, reason: 'user'}`. Without `reason` it answers `{closed: true, refused: true, refusalReason: 'missing-intent'}` and the tab stays, so test `refused`, not only `closed`.
- Close a file: the same call. Checked live 2026-12-23 on a saved file. Orca's window does not ask about unsaved edits on this call and drops them (read in the 1.4.317 bundle, not tried), so check `isDirty` first. Without a window it refuses with `editor_tab_has_unsaved_draft` unless `force: true`.
- Close a pinned tab (checked live 2026-12-23): `session.tabs.close` on a file shows Orca's own `Close pinned tab?`, also with `force: true`, and answers only after the user does; a cancel rejects with `session_tab_close_canceled`. `orca terminal close` refuses at once with `terminal_tab_pinned`. So unpin first: `session.tabs.setTabProps` `{worktree, tabId, isPinned: false}`.
  - Accepted limit: after a failed close the tab is pinned again, but as the last of the pinned tabs, since Orca moves a tab to the end of the pinned run at each change of `isPinned` (read in the 1.4.317 bundle, 2026-12-23).
- Save a file's unsaved edits: no call. `markdown.saveTab` and `files.write` need the text, `markdown.readTab` returns the file on disk, and `commands.run` has no save or close (bundle, 2026-12-23).
  - The draft's text is in `profile-state.db`, table `profile_state_document_parts`, `part_key` `["openFilesByWorktree",…]`, field `dirtyDraftContent`, for `mode: 'edit'` only.
  - A `markdown` entry's `documentVersion` is `draft:<length>:<FNV-1a of the UTF-16 units, hex>` and matched the stored draft (one file, 2026-12-23), so a stale copy can be told. A `file` entry has no version, so there it cannot; not used for that reason.
- Close a terminal: `orca terminal close --terminal <handle> --tab`, all panes at once.
- Is something running in a terminal: internal `terminal.inspectProcess` `{terminal: <handle>}`, 1 to 36 ms, answers `{process: {foregroundProcess, hasChildProcesses, childProcessEvidence, idleShellProven, …}}`. Used by `tab.activity` before a close and by `tabs.load` for the running mark.
  - Seen live: a running program gave `childProcessEvidence: 'children'` and its name (`Python`); an empty shell gave `'no-children'`, `foregroundProcess: null`, `idleShellProven: true`.
  - Trust only `idleShellProven: true` as "safe to close", and only a program name or `childProcessEvidence: 'children'` as "running". `hasChildProcesses` proves neither: a failed check sets it either way (`childProcessEvidence: 'unverifiable'`, read in Orca's source), and a terminal with no live process rejects with `terminal_gone`.
  - A background job (`sleep 90 &`) gives `'children'` with `foregroundProcess: null`: busy, but without a name.
  - It answers for one pane, so a split terminal needs a call per pane.
