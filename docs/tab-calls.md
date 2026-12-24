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
- Orca's own tab menu, what has a call (read in the 1.4.321 bundle, 2026-12-24; only `isPinned` and `color` were tried live): `session.tabs.setTabProps` also takes `viewMode` and `customTitle`; `session.tabs.move` and `session.tabs.updatePaneLayout` exist, their parameters were not read. Menu sources: `SortableTabContextMenu.tsx` (chat, terminal), `EditorFileTabContextMenu.tsx`, `BrowserTabContextMenu.tsx`.
- Tab colour (checked live 2026-12-24 on a terminal, Orca 1.4.321): `session.tabs.setTabProps` `{worktree, tabId, color}`, `null` clears it; the next `session.tabs.listAll` has the new value. The entry has no `color` when none is set. Orca takes any string of up to 64 characters, so both directions are checked here. A chat's colour goes the same way in Orca's code, not tried live.
- Orca's sidebar has its own menu for an agent row (read in the 1.4.321 bundle, 2026-12-24): `Open`, `Mark Read`/`Mark Unread`, `Copy ID`, `Continue in terminal` (chats only), `Workspace`. The checkout's `AgentRowMenuItems.tsx` lacks the read item; the bundle's `WorktreeContextMenuPopup-*.js` has it.
  - Read mark of one agent: internal `agentActivity.setRead` `{paneKeys, read, upToTimestamp?}`; unlike `orca worktree set --unread` it marks the agent, not the workspace. Checked live 2026-12-24 on a finished chat. It answers before the mark changes: `agentActivity.marks` followed 137 to 163 ms later.
  - `Continue in terminal`: no single call found; Orca's window runs it (`native-chat-cli-fork-run`).
- The agent's own session ID (`claude --resume <id>`), checked live 2026-12-24, Orca 1.4.321. It is not `orcaSessionId`, and neither `orca agent list` nor a chat's tab entry has it.
  - Chat: internal `agentSession.history` `{sessionId, direction: 'tail', limit: 1}` gives `providerSession.id`, 13 ms. Terminal: `agentStatus.providerSession.id` of its tab entry.
  - A terminal whose agent the user quit keeps `agentStatus` with the old ID, plus `resumeRetired: true`; an agent ended by a signal gets no such mark (read in Orca's source, 2026-12-24, not tried live).
  - Not `aiVault.listSessions`: it stops at 1000 sessions, and 4 of 25 open chats were missing.
- Save a file's unsaved edits: no call. `markdown.saveTab` and `files.write` need the text, `markdown.readTab` returns the file on disk, and `commands.run` has no save or close (bundle, 2026-12-23).
  - The draft's text is in `profile-state.db`, table `profile_state_document_parts`, `part_key` `["openFilesByWorktree",…]`, field `dirtyDraftContent`, for `mode: 'edit'` only.
  - A `markdown` entry's `documentVersion` is `draft:<length>:<FNV-1a of the UTF-16 units, hex>` and matched the stored draft (one file, 2026-12-23), so a stale copy can be told. A `file` entry has no version, so there it cannot; not used for that reason.
- Close a terminal: `orca terminal close --terminal <handle> --tab`, all panes at once.
- Is something running in a terminal: internal `terminal.inspectProcess` `{terminal: <handle>}`, 1 to 36 ms, answers `{process: {foregroundProcess, hasChildProcesses, childProcessEvidence, idleShellProven, …}}`. Used by `tab.activity` before a close and by `tabs.load` for the running mark.
  - Seen live: a running program gave `childProcessEvidence: 'children'` and its name (`Python`); an empty shell gave `'no-children'`, `foregroundProcess: null`, `idleShellProven: true`.
  - Trust only `idleShellProven: true` as "safe to close", and only a program name or `childProcessEvidence: 'children'` as "running". `hasChildProcesses` proves neither: a failed check sets it either way (`childProcessEvidence: 'unverifiable'`, read in Orca's source), and a terminal with no live process rejects with `terminal_gone`.
  - A background job (`sleep 90 &`) gives `'children'` with `foregroundProcess: null`: busy, but without a name.
  - It answers for one pane, so a split terminal needs a call per pane.
