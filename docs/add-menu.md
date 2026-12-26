# The `+` menu (2026-11-18)

The menus of rows are in `menu.md`, the flyout rules used here in `submenus.md`.

The header `+` opens a two-item menu (`showAddMenu`, `row-menus.ts`): `Create new workspace` (Orca's own window, which picks the project itself) and `Create new tab`. The second replaces it with the workspace menu plus a project field above the agent search (`buildMainMenu({ project })`, list in `project-picker.ts`).

- The field's project is the open workspace's, else the selected row's, else none. With none, the terminal, open and agent items are off until one is picked.
- The target is the project's main checkout (`projectsOf` in `rows.ts`); linked worktrees are not listed (user decision). The list is a flyout like the model list, so it follows `placeFlyout` and has the same back arrow when it covers the menu.
- Checked live 2026-11-18: both menus open, the filter narrows the list, picking a project enables the items. No tab was launched during the check.
