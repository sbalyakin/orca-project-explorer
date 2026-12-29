# Project groups

The groups of Orca's left sidebar, shown and changed in the panel since 2026-12-29 (the plugin had its own from 2026-12-09, see `decisions.md`). Facts keep their original dates. Not checked on the live panel. Dragging projects into, out of and inside groups is in `group-drag.md`, the `Hidden` section in `hidden.md`, the calls and their shapes in `host-api.md`.

## Reading

- The worker (`src/project-groups.ts`) reads `projectGroup.list` and the `projectGroupId` of `repo.list` with every tree. The tree carries `groups` and each project's `groupId`; the panel keeps none of it in its settings (`userGroups`, `groups.ts`). The timed read brings a change made in Orca, as for a hidden project.
- When either list fails or takes over 1 s, the tree comes with the last groups known, or without `groups`, and the worker logs `Could not read the project groups: …` once per run of failures. Each change made here, also a failed one, makes the worker forget the groups it knew: they would put a moved project back in its old group. Without `groups` the panel keeps the ones on screen, also in the tree it stores for its next start.
- A tree load changes nothing in Orca and cleans nothing saved: keys of groups that are gone stay in `favorites:v1`, `hidden:v1` and the manual order, and do no harm.
- The old `groups:v1` entry is neither read nor moved to Orca (user decision).
- Not used: `tabOrder`, `projectGroupOrder` and `isCollapsed` (order and folding are the plugin's own), `connectionId`, `createdFrom`. Orca's list leaves out its groups for chats without a project (bundle, 1.4.326).

## One flat list

- Groups inside groups are not supported (`decisions.md`): one whose `parentGroupId` names another is a top-level row with only its own projects. A group with none of its own in the tree is not drawn, whatever Orca has under it.
- The worker reads `parentGroupId` only for what Orca's deletion takes along (`Changes`): `ProjectGroup.inside` has the ids of the groups under a group.
- A project of a favorite or hidden group is drawn only in the group there, also when it is in the list by itself.

## Changes

- Requests: `project.setGroup`, `group.create`, `group.update`, `group.ungroup` (`src/protocol.ts`). The worker makes them one at a time. `saveSettings` in `main.ts` draws and saves only after Orca has answered, and no read replaces the groups on screen until then. A refusal goes under the tree, which is read again. A move into a group deleted in Orca meanwhile changes nothing and says `Orca no longer has this group`.
- A group that a person's move leaves is deleted only when it has no projects (absent and hidden ones count), no folder workspaces, no groups in it, and `parentPath` is null. If that deletion fails, the move stays and the message says so. A parent left empty by it stays: only the group the project left is looked at.
- `Ungroup all projects`: Orca deletes the groups under a group with it, and no call can move them out first, so the panel asks when there are any. Their projects stay, ungrouped; those of a hidden or a favorite one come back to `Projects`, and the question says so.
  - One `projectGroup.delete` does it all, so a refusal leaves the group as it was. Do not move the projects out one by one first: a failure midway left some of them ungrouped (2026-12-29). After a failed call the worker lists the groups again; a group that is gone counts as done.
  - Refused when the group, or one under it, has folder workspaces, also those of a project: Orca would delete or change them (`host-api.md`).
  - Refused too when Orca has a group under it that the person was not asked about, since the tree on screen can be older than Orca's groups: the request carries the ids asked about (`inside`). The tree is read again, so the next try asks.

## Look and order

- Colour: any hex set in Orca is drawn (3 digits too); none or an invalid one draws no colour. The plugin offers Orca's tab colours (`TAB_COLORS` in `src/tab-colors.ts`; 2026-12-24, user request). No picker, no automatic colour.
- Modes: shown in `Projects` only when `Group by` is `None`.
- Row (`userGroup: true`, key `group:<id>`): no left arrow cell in any `Folders` mode; Lucide `Folder` icon (`group` in `icons.ts`; closed folder whether open or folded), name, then a muted chevron (`.worktrees-mark`) right after the name, as on a project with worktrees. The right side has the latest `activeAt` of all its projects and worktrees (`latestActiveAt` in `rows.ts`), or the strongest mark of them when folded. No project count. Starts expanded; folding is kept in `collapsed`.
- Coloured look: the icon in the raw colour, the name in the contrast-shifted shade (`groupPaint`, `group-color.ts`). `view.ts` sets both inline (`--group-name-light`, `--group-name-dark`, class `.group-colored`), so the `.drag-chip`, a clone, keeps them; `html.dark` picks the shade. A colourless group keeps `#737373` and the normal text colour. The filter and the `Move to group` submenu ignore colours.
- Ordering in `None`: a group sorts as one item among the projects and groups beside it (`Manual` by its place in `manualOrder.flat`, `Name`, `Recent` by the freshest project in it, `Status` by the strongest mark); inside it the same rule applies. In `Favorites` a group's rows follow `manualOrder.flat`, then the name.

## Menus

- Project row, only in `Group by: None` (`projectGroupMenu` in `groups.ts`):
  - An ungrouped project gets `New group from project` (the group takes the project's slot in `Manual`) and `Move to group` (a submenu, see `submenus.md`).
  - `Move to group` lists all groups except the project's own, hidden ones (a move there would leave the project's favourite worktrees in `favorites`; 2026-12-10) and those with no shown project (2026-12-23, 2026-12-28). Omitted when none is left.
  - A grouped project gets `Remove from group` (it stays in the group's section) and `Move to group`.
- Group row: Favorites and Hide/Unhide, `Ungroup all projects` (its projects stay in `Projects`, `Hidden`, or `Favorites` at the group's slot), then `Rename` and `Group Color` (2026-12-24, user request). `Ungroup` is not first, since the first item has the focus. No New tab / New workspace.
- Favoriting or hiding a single project takes it out of its group. A project inside a favorited group has no star and no `Add to Favorites` (2026-12-23, user report); its worktrees keep both.

## The `New group` form (2026-12-10)

`buildEditForm` in `src/panel/menu.ts` with `color` set. A group's `Rename` is the same form without colours, as a tab's; its colour is picked in the menu.

- Opened by `New group from project` and the create-group drop onto a project row (title `New group`, button `Create`, `None` preselected).
- Below `Name`: a `Color` label and the swatches of the `Tab Color` row (`TAB_COLORS`, `None` first).
- A `radiogroup` with a roving tab stop on the selected swatch; Left/Right move the selection (wrapping). A click only selects; `Create` or Enter (also on a swatch) saves; Escape changes nothing.
- Tab / Shift+Tab cycle name field -> selected swatch -> `Create` (skipped while disabled) and never close the form. The forms without `color` close on Tab.
