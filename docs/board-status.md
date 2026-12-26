# A workspace's status on Orca's board

What `Move to Status` reads and sends (`src/workspace-calls.ts`). The item: `menu.md`. A workspace's ids and the other calls: `workspace-calls.md`. Tried on the live Orca 1.4.323 on 2026-12-26 with throwaway workspaces, unless a line says otherwise.

- `ui.workspaceStatuses` is `[{id, label, color, icon}]` in board order. A board nobody changed answers Orca's four: `todo` (Todo), `in-progress` (In progress), `in-review` (In review), `completed` (Done).
- `orca worktree set --worktree <selector> --workspace-status <id>` works for every kind, `folder:<uuid>` included. The plugin asks nothing else: this is the supported way.
- Orca stores an id that is on no column too, and exits with 0. Its answer has only a warning, `UNKNOWN_WORKSPACE_STATUS` (read in the bundle). So the worker reads the board first and refuses such an id without a command.
- `workspaceStatus` is absent on a folder workspace until it is set. The status Orca then shows is read in the installed 1.4.323, 2026-12-26: `renderer/assets/I18nProvider-*.js`, the function with ``e.workspaceStatus&&…?e.workspaceStatus:t.some(e=>e.id===`in-progress`)``. Orca's own menu uses it (`worktree-context-menu-policy-*.js`). It answers:
  1. the stored status while the board has it;
  2. else `in-progress`, if the board has it;
  3. else the first column.
