# The `Hidden` section

Moved here from `tree.md` on 2026-12-28; facts keep their dates. Rows are in `tree.md`, project groups in `groups.md`.

- Hidden projects section (2026-12-04): drawn below `Projects`, omitted when empty. Not checked on the live panel.
  - Whole projects only (no worktrees). Since 2026-12-28 a project is hidden by Orca's own flag: `project.list` marks it, `project.setHidden` changes it, so Orca's sidebar hides it too. `hidden:v1` keeps only the keys of hidden project groups: the groups are Orca's (2026-12-29), but Orca cannot hide one. Project keys left there by older versions are ignored (`src/panel/hidden.ts`).
  - No host event for a hidden project was found in Orca 1.4.324; the panel's timed read (`tree.status`, 5 s while visible) brings a change made in Orca.
  - Hiding in Orca saves nothing here: the project keeps its place in a group and in `Favorites` and returns there. `Hide` in the panel takes it out of both, once Orca has agreed, so a refusal loses nothing.
  - `Ungroup all projects` on a hidden group first hides each of its projects in Orca, then deletes the group there.
    - If a request fails, all of them are shown again, also the failed one (a request that ran out of time may have hidden it), and the group stays with its projects. A project absent from the tree that was hidden before stays hidden.
    - A project or the group shown by `Unhide` before Orca answers is shown again in Orca too. A second `Ungroup all projects` of the group before Orca answers does nothing.
    - The panel hides the projects it has drawn. The worker then hides the rest of the group (`hidden` of `group.ungroup`): every project that `project.list` does not mark hidden, absent from the tree or back in Orca since the last read. Hiding a project without workspaces was not tried live.
  - Hidden projects are removed from `Projects` and `Favorites` (hiding a favorited project removes it and its worktrees from `favorites:v1`).
  - Flat list sorted by project name (no Folder/Status grouping, no manual order); filter applies as in `Favorites`.
  - Collapsed by default on first run (`section:hidden` in `collapsed`), persisted with other collapsed keys. While collapsed, the header shows the strongest attention mark among hidden projects (`permission` > `failed` > `unread` > `working` > `monitoring`); none when expanded or idle.
  - `resolveReveal` does not expand `Hidden` or select a workspace belonging to a hidden project. Hide/Unhide via project row menu (`Hide` / `Unhide`) or drag-and-drop onto/out of `Hidden` (works even when `favoritesEnabled` is false).
