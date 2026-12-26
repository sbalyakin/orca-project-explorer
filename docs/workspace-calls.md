# Calls behind the items of a workspace's menu

Orca's internal calls that read or change one workspace (`src/workspace-calls.ts`). What the host API and the CLI offer: `host-api.md`. The menu itself: `menu.md`. Everything here was tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

## Ids

One workspace has up to three names, and each call takes its own:

| Workspace | Plugin host (`workspace.list`, the panel) | `worktree.list` `id`, key of the mutes |
|---|---|---|
| Git worktree, main checkout | `identity:<key>` | `<repo id>::<path>`; the key is in `identity.key` beside it |
| Workspace of a folder project | `<repo id>::<path>`, `<repo id>::<path>::workspace:<uuid>` | the same |
| Folder workspace | `folder:<uuid>` | not in `worktree.list`; the mute key is `folder:<uuid>` |

- `worktree.set` takes the selectors `identity:<key>` and `id:<repo id>::<path>`.
- Folder workspaces come from `folderWorkspace.list` → `folderWorkspaces`, where `id` is the bare uuid.
- `worktree.list` gives 200 rows unless asked for more (read in the bundle), so the worker sends a `limit`.

## State for the menu (`workspace.menuState`)

- Pin: `isPinned` in both lists.
- Mute: `ui.get` → `ui.notificationsMutedByWorktree`, `{<key>: true}`. An unmuted workspace is absent, so an absent key means "not muted" only when the map itself came.
- Naming error: `firstAgentMessageRenameError` in both lists, null or absent without one. None was seen on a live workspace: the field and its type are read from the bundle.
- Status: the board is `ui.get` → `ui.workspaceStatuses`, the workspace's own is `workspaceStatus` in both lists; see `Board status` below.
- Descendants: from the parent links below. They need the links and every list the links lead to; without one of these the field is absent.
- The two lists and `ui.get` took 1 to 6 ms each with 29 worktrees (`ui.get` answers 60 KB). The calls run side by side, and a failed one leaves out only its own fields. A list is read only when it holds an asked workspace or, by the links, something under one, so it cannot delay the menu for nothing. Only `worktree.list` has a command to fall back on (`orca worktree list`).

## Parent links

- A parent that is a worktree: `parentWorktreeId` in `worktree.list`.
- A parent that is a folder workspace leaves that field null. The link is only in `worktree.lineageList` `{}` → `workspaceLineage`, keyed by the child's workspace key (`worktree:<id>`, `folder:<uuid>`), with `parentWorkspaceKey` inside. `lineage` beside it holds the worktree parents.
- `childInstanceId` in such a record names the child's `instanceId`. Another one means an earlier worktree at the same path, and Orca ignores the record (read in its source, 2026-12-26), so the plugin does too.
- Orca refuses a loop, and deleting a parent removes the link from its children. `descendantsOf` (`src/lineage.ts`) ends on a loop anyway.

## Sleep

- `worktree.sleep` `{worktree}` works for every kind of workspace and took about 0.1 s with a terminal. No command does it.
- It answers `{worktreeId, chatFailed, receipts}`. The `stoppedSessionIds` in a receipt was empty although the terminal's process had stopped, so it proves nothing.
- `chatFailed: true` means Orca could not confirm that a chat stopped, while the terminals may have; the plugin tells it as a failure (read in Orca's source, not seen live).
- An unknown workspace is refused: `selector_not_found`.
- A slept terminal stays in `terminal.list` with `connected: false`, and its tab stays too, maybe with its handle. So open terminals are counted by `status.terminalCount` of the host's `workspace.list`, which has only live ones (read in Orca's source).
- One sleep has the 110 s of a deletion, not the 10 s of other calls: how long a slow stop takes was not seen.
  - A panel request can wait 120 s at most, less than two such sleeps. So a request begins another sleep only in its first 5 s (`START_WINDOW_MS`) and answers the rest as `left`; the panel asks again for those. At 0.1 s each, one request is enough for dozens.

## Pin

- `worktree.set` `{worktree, isPinned, noParent: false}` works and keeps the workspace's parent, for `::workspace:` ids too. The plugin sends `noParent: false` with every `worktree.set`.
- A folder workspace: `folderWorkspace.update` `{folderWorkspaceId: <uuid>, updates: {isPinned}}`. For one that is gone it answers `{folderWorkspace: null}` without an error (read in the bundle), so the worker refuses it itself.
- `orca worktree set` has no pin option, so there is no fallback and a refusal is shown as Orca words it.

## Mute

- `ui.setWorkspaceNotificationMuted` `{worktreeId, muted}` works for every kind, with the key of the table above. No command does it.
- It stores any key it is given and answers success (read in the bundle). An `identity:` id would be kept and mute nothing, so the worker first looks up the id in `worktree.list`.

## Board status

- `ui.workspaceStatuses` is `[{id, label, color, icon}]` in board order. A board nobody changed answers Orca's four: `todo` (Todo), `in-progress` (In progress), `in-review` (In review), `completed` (Done).
- `orca worktree set --worktree <selector> --workspace-status <id>` works for every kind, `folder:<uuid>` included. The plugin asks nothing else: this is the supported way.
- Orca stores an id that is on no column too, and exits with 0. Its answer has only a warning, `UNKNOWN_WORKSPACE_STATUS` (read in the bundle). So the worker reads the board first and refuses such an id without a command.
- `workspaceStatus` is absent on a folder workspace until it is set. The status Orca then shows is read in the installed 1.4.323, 2026-12-26: `renderer/assets/I18nProvider-*.js`, the function with ``e.workspaceStatus&&…?e.workspaceStatus:t.some(e=>e.id===`in-progress`)``. Orca's own menu uses it (`worktree-context-menu-policy-*.js`). It answers:
  1. the stored status while the board has it;
  2. else `in-progress`, if the board has it;
  3. else the first column.

## Open in

No host method, command or internal call opens a folder in an outside application, so the worker runs the application's command itself (`src/open-in.ts`; how: `open-in.md`). Tried live with VS Code and a folder with spaces in its name on 2026-12-26, Orca 1.4.323; Orca's settings were not changed.

The list, `openInApplications`: `[{id, label, command}]`.

- Internal `settings.get` does not return it in 1.4.323. The worker asks it first all the same, since a later version may.
- Else it is read from `profile-state.db`, table `profile_state_documents`, row `domain = 'settings'` (user agreement to a read-only read, 2026-12-26). `sqlite3 -readonly` alone can fail there: `theme-font.md`, `Sidebar colours`. `orca-data.json` is an old export: do not read it.

The menu waits for the list only 100 ms, less than the panel's 150 ms, so a slow read drops `Open in` and not the rest of the state; the plugin's log says so. Opening waits as long as the read takes.
