# Calls behind the items of a workspace's menu

Orca's internal calls that read or change workspaces (`src/workspace-calls.ts`). What the host API and the CLI offer: `host-api.md`. The menu itself: `menu.md`; what it reads when it opens: `menu-state.md`; parents, deletion, sleep, the board's status, details and windows: `parent-links.md`, `deletion.md`, `sleep.md`, `board-status.md`, `edit-details.md`, `windows.md`. Everything here was tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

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

## Several workspaces

What the actions on a selection call (Orca 1.4.323, tried live 2026-12-26). The items: `menu.md`.

- One new window for all: one `window.claim` `{items: [<item>, …], target: "new-window"}` → `{ok: true, windowKey}`. The live try made one window. The item and the codes of a refusal: `windows.md`.
  - A child claimed together with its parent got no claim of its own: the window had a claim for the parent only, and the child follows it.
  - No fallback: `orca open --new-window` opens a window for each workspace.
- Back to the main window: `window.release` `{items, sourceWindowKey}` was refused with `invalid_target` when one of the items had no claim. So the worker releases one `item` per call (`moveToMainWindow`), asks `window.destinations` before each, and asks about a workspace that cannot leave once more after another has left.
- `Remove from Parent`: `orca worktree set --no-parent`, one command per workspace (`parent-links.md`). It has no call for several.

## Child worktree

`orca worktree create --repo id:<repo id> --name=<name> --parent-worktree id:<id> --base-branch <branch>`, tried live on Orca 1.4.323 on 2026-12-26: the child starts with the parent's commits, and in the `=` form a name that starts with `--` works.

- `<branch>` is the parent's `branch` in `worktree.list` without `refs/heads/`. Without `--base-branch` Orca takes the project's default base, so the worker omits it for:
  - A detached parent: `branch` is empty.
  - A branch without a commit: `git worktree list --porcelain` gives its head as 40 zeros (tried in an empty repository).
- The rest is read in the installed 1.4.323, 2026-12-26:
  - The child of a detached parent, or of a branch as in the next line, can lack the parent's commits. So the worker compares `head` of the answer with the parent's and warns when they differ (2026-12-27, not tried live).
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
- That lookup takes up to 25 s when `worktree.list` hangs (10 s, then 15 s for the command), so with the change after it a mute or a move to a window can pass the default 30 s of a panel request. Both requests get 120 s.
