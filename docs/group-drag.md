# Dragging projects into, out of and inside groups

What a dropped project row does, and what is drawn while it is dragged. The groups themselves and their menus are in `groups.md`, the manual order in `sorting.md`. Groups date from 2026-12-09 and are Orca's own since 2026-12-29: a drop changes membership there, the places stay in the plugin. Not checked on the live panel.

## Any row drag

- Every row drag shows a compact chip (`.drag-chip`, icon and name only, content-sized) that follows the cursor, so it does not cover the target row's right-side hint.
- Drag runs on pointer events, not HTML5 drag-and-drop (see `platform-limits.md`), in `src/panel/drag.ts`: 4 px threshold, pointer capture on `.scroll`, target found by `elementFromPoint`, edge autoscroll in `autoscroll()`, `Escape` cancels, the click after a drop is swallowed. `scripts/drag-scenario.mjs` drives these drags in a headless browser.

## Into a group

- When `Group by` is `None` and no filter is active, project rows in `Projects` (ungrouped or grouped) are draggable in every `Sort by` mode: dropping a project onto a group row, directly below an expanded group row, or on the insertion line before/after a child project row inside a group (in `Projects` or in `Favorites`) adds it to that group.
  - On a child project row the whole row counts, by halves: its middle band highlighted the row until 2026-12-24, dropped at the user's request, since a project cannot go onto a project there.
  - The drop removes it from any previous group or individual favorite. It is placed at the drop position in `Manual`, and in every sort inside a group shown in `Favorites`, since that section is always ordered by hand (2026-12-10).

## A new group: a project dropped on a project

- Hovering the middle band (`dropBand` in `drag-drop.ts`) of another ungrouped project row in `Projects` highlights that row with `.drop-into` (no insertion line) and shows a right-side `Plus` + `New group` badge.
  - The badge is `.drop-hint`, `--orca-primary-foreground` on `--orca-ring`, text from `dropHint` in `drag-drop.ts`, hiding `.age` and `.slot` via `.drop-hinted` while shown.
  - A row highlighted for a drop into an existing group shows `Add to group` the same way, a drop with an insertion line shows no badge, user request 2026-12-24.
- Dropping opens the `New group` name field to create a group containing `[target, dragged]` at the target's position (replacing the target's slot in `manualOrder.flat` in `Manual`, removing the dragged project from any previous group, which is deleted when that empties it (`groups.md`, `Changes`); cancelling or an empty name changes nothing).
- Top and bottom edge bands keep reorder / remove-from-group behaviour, and dragging a project onto itself is a no-op.
- In `Favorites` the same drop on a project that is not in a group creates the group there, in the target's slot, in every `Group by` and `Sort by` (user request 2026-12-24; not checked on the live panel); the menu's `New group from project` still puts the group in `Projects`.
  - The two projects are also saved in `manualOrder.flat`, the target first, since a group there follows that order.
- In `Hidden`, and in `Projects` in `Folder` and `Status` modes, dropping a project on a project never creates a group.

## Out of a group, and the insertion line

- Dragging a grouped project onto the insertion line between ungrouped rows or empty `Projects` space removes it from its group (placed at the drop position in `Manual`).
- In non-`Manual` sorts these drops change membership only and do not write `manualOrder`; drops that would change nothing resolve to `none` and draw no insertion line.
- The insertion line's left indent is derived from the resolved drop action (`dropLineDepth` in `drag-drop.ts` + `rowLayout` in `layout.ts`), not from the hovered row: drops into a group (including directly below an expanded group row, in `Projects` or `Favorites`) draw at the group's children depth, and drops at top level draw at depth 0, so the line at the gap after a group's last child matches what the drop will do.

## Inside a group in `Favorites`

- Projects inside a group in `Favorites` (2026-12-16, user request) are draggable (`classifyDraggable`, `canReorder: false`, `data-container` stays the `fav:group:` key via `dragContainer`) in every `Group by` and `Sort by`. Not checked on the live panel.
  - Order: dropping on a sibling reorders them in `manualOrder.flat`, which a group in `Favorites` follows whatever `Sort by` says (2026-12-29; the plugin's own groups kept an order of their own before). So the order is the same in `Projects` under `Manual`.
  - Other drops: on another favorited group it moves there; in `Projects` nothing happens (it is not itself a favorite); on `Hidden` it is hidden and leaves the group.
