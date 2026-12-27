# State for the menu (`workspace.menuState`)

What a workspace's menu reads from Orca when it opens (`readMenuState` in `src/workspace-calls.ts`). When the menu waits for it: `menu.md`. Ids: `workspace-calls.md`. Seen on the live Orca 1.4.323 on 2026-12-26, unless a line says otherwise.

- Pin: `isPinned` in both lists.
- Mute: `ui.get` → `ui.notificationsMutedByWorktree`, `{<key>: true}`. An unmuted workspace is absent, so an absent key means "not muted" only when the map itself came.
- Details: `comment` in both lists, an empty text without one. `linkedIssue` and `linkedPR` only in `worktree.list`, a number or null. The worker leaves the links out for a `::workspace:` one too: the form offers no folder workspace any. The form and how it saves: `edit-details.md`.
- Naming error: `firstAgentMessageRenameError` in both lists, null or absent without one. None was seen on a live workspace: the field and its type are read from the bundle.
- Status: the board is `ui.get` → `ui.workspaceStatuses`, the workspace's own is `workspaceStatus` in both lists; see `board-status.md`.
- Windows: `window.destinations`, see `windows.md`. It is asked after the lists, since it needs their ids, and gets what they left of 130 ms, so a late answer costs only the window items. With several workspaces selected, one late answer costs all their window items: a new window for the rest would silently leave that workspace behind.
- Applications of `Open in`: `open-in.md`.
- Descendants: from the parent links (`parent-links.md`). They need the links and every list the links lead to; without one of these the field is absent.
- `hasCheckouts`: from `taskFolderMembers`, see `deletion.md`. False when the workspace is listed without such members; absent when its list came late or failed, and then the question of `Delete` warns (`menu.md`).
- Parents, the present and the possible: only for an `identity:` workspace. They need the links and both lists.
- The two lists and `ui.get` took 1 to 6 ms each with 29 worktrees (`ui.get` answers 60 KB). The calls run side by side, and a failed one leaves out only its own fields. So does one that has not come 100 ms after the start (`READ_WAIT_MS`): the panel waits 150 ms for the whole state. Sleep with descendants reads the same lists without this limit, since it needs all of them. A list is read only when it holds an asked workspace, its possible parents or, by the links, something under it. Only `worktree.list` has a command to fall back on (`orca worktree list`).
