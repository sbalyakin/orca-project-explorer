# `Parent & Children` (user request 2026-12-26)

A submenu of a workspace's menu: `New Child Worktree…` (`menu.md`); `Set Parent Worktree…` or, with a parent, `Change Parent Worktree…`, `Open Parent Worktree` and `Remove from Parent`. Labels and order are Orca's. How a link is set and found: `parent-links.md`.

- Only on git worktrees and main checkouts, on this Mac. Orca gives no parent to a folder workspace or a workspace of a folder project; both can be a parent.
- A link to a parent that is gone counts as no parent, as in Orca, but `Remove from Parent` stays, so that the link can be removed.
- The list is the project picker (`project-picker.ts`) with its search and keys. It takes the place of the submenu, and `Left`, `Escape` or its back arrow return to the menu's item. `Enter` held down since the submenu picks nothing.
  - It leaves out the workspace itself, all under it, also in a loop, archived workspaces (Orca's own list does) and those on other hosts (`parentsFor` in `src/lineage.ts`). `Set…` is off when nothing is left, `Change…` when only the present parent is.
  - The present parent stays in it with a check, unlike in Orca; picking it only closes the menu.
  - Names are the tree's: a main checkout by its project, a worktree as `project / name`, since worktrees of different projects often share a name. A workspace that is not in the tree has Orca's name and a folder icon.
- The tree does not show parents. Only `Remove from Parent` removes a link: every other change of a workspace keeps it.
