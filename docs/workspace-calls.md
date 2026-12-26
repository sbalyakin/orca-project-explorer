# Calls behind the items of a workspace's menu

Orca's internal calls that read or change one workspace (`src/workspace-calls.ts`). What the host API and the CLI offer: `host-api.md`. The menu itself: `menu.md`; sleep, the board's status, details and windows: `sleep.md`, `board-status.md`, `edit-details.md`, `windows.md`. Everything here was tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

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
- Details: `comment` in both lists, an empty text without one. `linkedIssue` and `linkedPR` only in `worktree.list`, a number or null. The worker leaves the links out for a `::workspace:` one too: the form offers no folder workspace any. The form and how it saves: `edit-details.md`.
- Naming error: `firstAgentMessageRenameError` in both lists, null or absent without one. None was seen on a live workspace: the field and its type are read from the bundle.
- Status: the board is `ui.get` → `ui.workspaceStatuses`, the workspace's own is `workspaceStatus` in both lists; see `board-status.md`.
- Windows: `window.destinations`, see `windows.md`. It is asked after the lists, since it needs their ids, and gets what they left of 130 ms, so a late answer costs only the window items.
- Applications of `Open in`: `open-in.md`.
- Descendants: from the parent links below. They need the links and every list the links lead to; without one of these the field is absent.
- Parents, the present and the possible: only for an `identity:` workspace. They need the links and both lists.
- The two lists and `ui.get` took 1 to 6 ms each with 29 worktrees (`ui.get` answers 60 KB). The calls run side by side, and a failed one leaves out only its own fields. A list is read only when it holds an asked workspace, its possible parents or, by the links, something under it. Only `worktree.list` has a command to fall back on (`orca worktree list`).

## Parent links

`orca worktree set --worktree <selector>` changes them (tried live with a worktree, a main checkout and a folder workspace as the parent):

- `--parent-worktree <selector>` sets or changes the parent (tried with `id:`; the plugin names a git worktree by `identity:`, which `--help` lists too), `--no-parent` removes the link. The `--help` allows neither on a folder workspace.
- A loop is refused: code `LINEAGE_PARENT_CYCLE`, message `Parent selector would create a lineage cycle.` Deleting a parent removes the link from its children.

Where a link is read:

- A parent that is a worktree: `parentWorktreeId` in `worktree.list`.
- A parent that is a folder workspace leaves that field null. The link is only in `worktree.lineageList` `{}` → `workspaceLineage`, keyed by the child's workspace key (`worktree:<id>`, `folder:<uuid>`), with `parentWorkspaceKey` inside.
- `lineage` beside it holds the links between two worktrees by the child's id. The rest is read in Orca 1.4.323's source, 2026-12-26:
  - `workspaceLineage` has both kinds of parent: `setWorktreeLineage` copies each link there. The plugin reads `lineage` only for a link without a copy.
  - `parentWorktreeId` is null also for a parent that is gone and in a loop; the records stay, and only they tell such a link from none.
  - `childInstanceId` (`worktreeInstanceId` in `lineage`) is the child's `instanceId`. Another one means an earlier worktree at the same path, and Orca ignores the record.
  - `parentInstanceId` (`parentWorktreeInstanceId`) is the parent's; compare it in both. Another one means that the parent is gone.
  - `crossStoreLineage` has parents in another Orca; the plugin does not read it.

## Pin

- `worktree.set` `{worktree, isPinned, noParent: false}` works and keeps the workspace's parent, for `::workspace:` ids too. The plugin sends `noParent: false` with every `worktree.set`.
- A folder workspace: `folderWorkspace.update` `{folderWorkspaceId: <uuid>, updates: {isPinned}}`. For one that is gone it answers `{folderWorkspace: null}` without an error (read in the bundle), so the worker refuses it itself.
- `orca worktree set` has no pin option, so there is no fallback and a refusal is shown as Orca words it.

## Mute

- `ui.setWorkspaceNotificationMuted` `{worktreeId, muted}` works for every kind, with the key of the table above. No command does it.
- It stores any key it is given and answers success (read in the bundle). An `identity:` id would be kept and mute nothing, so the worker first looks up the id in `worktree.list`.

## Deletion

`orca worktree rm --worktree <selector>` deletes one workspace, by any id of the table above.

- Tried live on 2026-12-26, Orca 1.4.323: a dirty child was refused with `Worktree has uncommitted or untracked changes.` and its files, then `--force` removed it. Its parent stayed. Deleting a folder workspace kept its files.
- An entry of a folder project with Git checkouts of its own loses them from disk (`orca worktree rm --help`, 1.4.323, 2026-12-26; not tried live). Without `--force` Orca refuses over uncommitted changes there, but not over ignored files.
  - They are in `taskFolderMembers` of `worktree.list`, `[{kind, checkoutPath, …}]`; only those with `kind: "git"` are deleted (read in the bundle). The plan marks such an entry with `hasCheckouts`, and the question names it.
- The refusal has the code `runtime_error`, so its text is the only sign. Only for these two does the panel offer `Force Delete` (`deleteFailureText`):
  - 1.4.323: that sentence, the path and the `git status --short` lines, each on its own line (read in the bundle). `…changes, and it contains submodules.` is another refusal: force would also delete unpushed work in them, so it is only shown.
  - 1.4.300 (2026-12-09): `Failed to delete worktree at <path>. <git status --short lines>`; the first line loses its leading space.
- A workspace kept over a checkout at its path answers `ok: true` with `replacementCheckoutAtPath: true` and exit code 1 (`worktree-removal-outcome.js`, 1.4.323, 2026-12-26): a refusal too.
- `removing: true` (exit code 0, same file, not seen live): not gone yet. `Delete with Descendants…` stops as after a timeout; `Delete` takes it as done.
- A command that ended without Orca's answer may still have deleted.
- `isMainWorktree` in `worktree.list` marks the main checkouts and the root of a folder project; all 29 entries had it (2026-12-26). A folder workspace has no such field.
- `--force` also goes on when Orca cannot prove that the sessions ended (`--help`, 1.4.323), so such a refusal gets no `Force Delete`.
- Time limits: the command gets 110 s, since a large worktree takes longer than the 15 s of other commands. The panel's request gets 120 s, the most Orca allows (`timeoutMs` in `plugins/types/orca-services.d.ts`, default 30 s, checked 2026-12-23).
  - The panel's limit must stay above the worker's, else the worker's reason is lost.
  - So one request deletes one workspace, also in `Delete with Descendants…` (`workspace.deleteStep`). The first one also reads the descendants again, and deletes only if 110 s are left.
  - Whether Orca goes on deleting after a timeout was not seen. So the tree is read again, without a `Force Delete`.
