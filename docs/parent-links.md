# The link between a workspace and its parent

How it is set and read (`src/workspace-calls.ts`, `src/lineage.ts`). The menu items: `parent-menu.md`; how a child worktree is created: `workspace-calls.md`. Tried on the live Orca 1.4.323 on 2026-12-26, except what is marked as read in its source.

## Setting

`orca worktree set --worktree <selector>` changes it (tried live with a worktree, a main checkout and a folder workspace as the parent):

- `--parent-worktree <selector>` sets or changes the parent (tried with `id:`; the plugin names a git worktree by `identity:`, which `--help` lists too), `--no-parent` removes the link. The `--help` allows neither on a folder workspace.
- A loop is refused: code `LINEAGE_PARENT_CYCLE`, message `Parent selector would create a lineage cycle.` Deleting a parent removes the link from its children.

## In the tree

`readParents` gives each `tree.load` and `tree.status` the parents from `parentWorktreeId` alone, and `buildTree` nests by it (user request 2026-12-27). A parent of another project, a folder workspace, one that is gone or a loop leaves the worktree right under its project. A failed or slow (1 s) read keeps the last known parents.

- Before, all worktrees of a project were one flat list. A parent row does not fold the worktrees under it: its one fold mark is for its tabs, which start folded and would hide the worktrees too. Only the project folds them.
- A favorite worktree moves to `Favorites` alone; the ones under it take its place in the project.

## Reading

For the parents and the descendants in `workspace.menuState`:

- A parent that is a worktree: `parentWorktreeId` in `worktree.list`.
- A parent that is a folder workspace leaves that field null. The link is only in `worktree.lineageList` `{}` → `workspaceLineage`, keyed by the child's workspace key (`worktree:<id>`, `folder:<uuid>`), with `parentWorkspaceKey` inside.
- `lineage` beside it holds the links between two worktrees by the child's id. The rest is read in Orca 1.4.323's source, 2026-12-26:
  - `workspaceLineage` has both kinds of parent: `setWorktreeLineage` copies each link there. The plugin reads `lineage` only for a link without a copy.
  - `parentWorktreeId` is null also for a parent that is gone and in a loop; the records stay, and only they tell such a link from none.
  - `childInstanceId` (`worktreeInstanceId` in `lineage`) is the child's `instanceId`. Another one means an earlier worktree at the same path, and Orca ignores the record.
  - `parentInstanceId` (`parentWorktreeInstanceId`) is the parent's; compare it in both. Another one means that the parent is gone.
  - `crossStoreLineage` has parents in another Orca; the plugin does not read it.
