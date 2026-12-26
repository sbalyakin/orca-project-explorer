# Calls behind the items of a workspace's menu

Orca's internal calls that read or change one workspace (`src/workspace-calls.ts`). What the host API and the CLI offer: `host-api.md`. The menu itself: `menu.md`; parents, deletion, sleep, the board's status, details and windows: `parent-links.md`, `deletion.md`, `sleep.md`, `board-status.md`, `edit-details.md`, `windows.md`. Everything here was tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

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
- Descendants: from the parent links (`parent-links.md`). They need the links and every list the links lead to; without one of these the field is absent.
- Parents, the present and the possible: only for an `identity:` workspace. They need the links and both lists.
- The two lists and `ui.get` took 1 to 6 ms each with 29 worktrees (`ui.get` answers 60 KB). The calls run side by side, and a failed one leaves out only its own fields. A list is read only when it holds an asked workspace, its possible parents or, by the links, something under it. Only `worktree.list` has a command to fall back on (`orca worktree list`).

## Child worktree

`orca worktree create --repo id:<repo id> --name=<name> --parent-worktree id:<id> --base-branch <branch>`, tried live on Orca 1.4.323 on 2026-12-26: the child starts with the parent's commits, and in the `=` form a name that starts with `--` works.

- `<branch>` is the parent's `branch` in `worktree.list` without `refs/heads/`. Without `--base-branch` Orca takes the project's default base, so the worker omits it for:
  - A detached parent: `branch` is empty.
  - A branch without a commit: `git worktree list --porcelain` gives its head as 40 zeros (tried in an empty repository).
- The rest is read in the installed 1.4.323, 2026-12-26:
  - Limit (2026-12-27): a local `upstream/fix` beside a remote `upstream` with a branch `fix` gives the remote's commits, as Orca tries `refs/remotes/` first. A full `refs/heads/<branch>` should avoid it; try it live first.
  - The plugin passes no `--setup`, the same as `--setup inherit` (`setupDecision ?? "inherit"`): the project's own setting decides whether its setup runs. A project set to `ask` that has a setup script is refused: `Setup decision required for this repository`.
  - Without `--activate` Orca does not switch to the new worktree, so the panel opens it.
  - The answer has it in `result.worktree`, with `id` and `identity.key` as in `worktree.list`.
  - Orca may create it and leave something out: exit 0, and with `--json` only the answer tells it. The worker joins these into one `warning`; a failure would invite a second creation.
    - `result.warnings` `[{code, message}]`: the parent was not recorded (`LINEAGE_PARENT_CONTEXT_…`).
    - `result.warning`, one text: the setup in `orca.yaml` was skipped because it was not approved, a stale base, files that were not copied, the upstream.
    - `result.setupTrustMismatch` `{contentHash, scriptContent}`, without a text: the setup was skipped because it changed since it was approved. The worker words it itself.
  - The command waits 10 minutes, the plugin 120 s, the most a panel request may take. Orca may go on creating, so it is not repeated.

## Pin

- `worktree.set` `{worktree, isPinned, noParent: false}` works and keeps the workspace's parent, for `::workspace:` ids too. The plugin sends `noParent: false` with every `worktree.set`.
- A folder workspace: `folderWorkspace.update` `{folderWorkspaceId: <uuid>, updates: {isPinned}}`. For one that is gone it answers `{folderWorkspace: null}` without an error (read in the bundle), so the worker refuses it itself.
- `orca worktree set` has no pin option, so there is no fallback and a refusal is shown as Orca words it.

## Mute

- `ui.setWorkspaceNotificationMuted` `{worktreeId, muted}` works for every kind, with the key of the table above. No command does it.
- It stores any key it is given and answers success (read in the bundle). An `identity:` id would be kept and mute nothing, so the worker first looks up the id in `worktree.list`.
